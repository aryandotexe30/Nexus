import { Ctx, definePlugin, F, UserError } from "../types";

const p = definePlugin({ name: "products", label: "Inventory & Products", icon: "📦", depends: ["base"], category: "Operations", description: "Products, MTO/MTS policy, lead times, minimum stock, warehouses and stock movements." });

const KINDS: [string, string][] = [["raw", "Raw material"], ["semi", "Semi-finished"], ["finished", "Finished good"], ["packaging", "Packaging"], ["service", "Service"]];

p.model({ name: "products.category", label: "Category", plural: "Categories", icon: "🗂️", fields: [F.char("name", "Name", { required: true })], order: "name asc" });

p.model({
  name: "products.warehouse", label: "Warehouse", plural: "Warehouses", icon: "🏬",
  fields: [F.char("name", "Name", { required: true }), F.char("code", "Code", { required: true }),
    F.select("kind", "Type", [["main", "Main"], ["sample", "Sample stock"], ["transit", "In transit"], ["quarantine", "Quarantine"]], { default: "main" })],
  listFields: ["name", "code", "kind"],
});

p.model({
  name: "products.product", label: "Product", plural: "Products", icon: "🧪", order: "name asc",
  fields: [
    F.char("sku", "SKU", { required: true, unique: true }), F.char("name", "Name", { required: true, track: true }),
    F.m2o("category_id", "Category", "products.category"),
    F.select("kind", "Type", KINDS, { default: "finished" }),
    F.select("uom", "Unit", [["kg", "kg"], ["l", "litre"], ["pcs", "pcs"], ["m", "metre"], ["roll", "roll"]], { default: "kg" }),
    F.money("price", "Sales price", { default: 0 }), F.money("cost", "Cost", { default: 0 }),
    F.select("policy", "Fulfilment policy", [["undecided", "Undecided"], ["mts", "Make to stock"], ["mto", "Make to order"]], { default: "undecided", track: true }),
    F.int("lead_time_days", "Lead time (days)", { default: 7 }),
    F.float("min_stock", "Minimum stock", { default: 0 }), F.float("safety_stock", "Safety stock", { default: 0 }), F.float("reorder_qty", "Reorder qty", { default: 0 }),
    F.float("qty_on_hand", "On hand", { compute: true, readonly: true }), F.money("stock_value", "Stock value", { compute: true, readonly: true }),
    F.bool("active", "Active", { default: 1 }), F.text("description", "Description"),
  ],
  listFields: ["sku", "name", "kind", "policy", "price", "qty_on_hand", "min_stock"],
  searchFields: ["sku", "name"],
  filters: [{ label: "Finished goods", domain: [["kind", "=", "finished"]] }, { label: "Raw materials", domain: [["kind", "=", "raw"]] }],
  form: [
    { title: "Product", fields: ["sku", "name", "category_id", "kind", "uom", "active"] },
    { title: "Pricing", fields: ["price", "cost"] },
    { title: "Planning", fields: ["policy", "lead_time_days", "min_stock", "safety_stock", "reorder_qty"] },
    { title: "Stock", fields: ["qty_on_hand", "stock_value"] },
    { title: "Description", fields: ["description"] },
  ],
  compute: async (ctx, r) => {
    const lv = (await ctx.orm.rows("products.stock_level")).filter((l: any) => l.product_id === r.id);
    const qty = lv.reduce((a: number, l: any) => a + (l.qty || 0), 0);
    return { qty_on_hand: qty, stock_value: Math.round(qty * (r.cost || 0) * 100) / 100 };
  },
});

p.model({
  name: "products.stock_level", label: "Stock level", plural: "Stock levels", apiCreate: false,
  fields: [F.m2o("product_id", "Product", "products.product", { required: true }), F.m2o("warehouse_id", "Warehouse", "products.warehouse", { required: true }), F.float("qty", "Quantity", { default: 0 })],
  listFields: ["product_id", "warehouse_id", "qty"],
});

const move = p.model({
  name: "products.move", label: "Stock move", plural: "Stock moves", icon: "🔁", sequence: "MV", nameField: "number", stateField: "state", editableStates: ["draft"], order: "id desc",
  fields: [
    F.char("number", "Reference", { readonly: true }),
    F.select("kind", "Type", [["receipt", "Receipt"], ["delivery", "Delivery"], ["transfer", "Transfer"], ["adjustment", "Adjustment"]], { default: "adjustment" }),
    F.m2o("product_id", "Product", "products.product", { required: true }), F.float("qty", "Quantity", { required: true }),
    F.m2o("from_wh", "From", "products.warehouse"), F.m2o("to_wh", "To", "products.warehouse"),
    F.date("date", "Date", { default: "today" }), F.char("ref", "Note"),
    F.select("state", "Status", [["draft", "Draft"], ["done", "Done"], ["cancelled", "Cancelled"]], { default: "draft", readonly: true }),
  ],
  listFields: ["number", "kind", "product_id", "qty", "from_wh", "to_wh", "date", "state"],
  filters: [{ label: "Draft", domain: [["state", "=", "draft"]] }],
  form: [{ title: "Move", fields: ["number", "kind", "product_id", "qty", "from_wh", "to_wh", "date", "ref", "state"] }],
});
move.action("validate", "Validate", { states: ["draft"], style: "primary", handler: async (ctx, r) => { await moveStock(ctx, r.product_id, r.qty, r.from_wh, r.to_wh); return { message: "Stock updated" }; }, to: "done" });
move.action("cancel", "Cancel", { states: ["draft"], to: "cancelled" });

export async function stockQty(ctx: Ctx, productId: number, wh?: number) {
  return (await ctx.orm.rows("products.stock_level")).filter((l: any) => l.product_id === productId && (!wh || l.warehouse_id === wh)).reduce((a: number, l: any) => a + (l.qty || 0), 0);
}
async function bump(ctx: Ctx, productId: number, wh: number, delta: number) {
  const lv = (await ctx.orm.rows("products.stock_level")).find((l: any) => l.product_id === productId && l.warehouse_id === wh);
  if (lv) await ctx.orm.write("products.stock_level", lv.id, { qty: (lv.qty || 0) + delta }, true);
  else await ctx.orm.create("products.stock_level", { product_id: productId, warehouse_id: wh, qty: delta }, true);
}
export async function moveStock(ctx: Ctx, productId: number, qty: number, fromWh?: number | null, toWh?: number | null) {
  if (!(qty > 0)) throw new UserError("Quantity must be positive");
  if (!fromWh && !toWh) throw new UserError("Choose a source or a destination warehouse");
  if (fromWh) {
    const have = await stockQty(ctx, productId, fromWh);
    if (have < qty) throw new UserError(`Not enough stock: ${have} available, ${qty} needed`);
    await bump(ctx, productId, fromWh, -qty);
  }
  if (toWh) await bump(ctx, productId, toWh, qty);
  await ctx.orm.recompute(ctx.orm.M("products.product"), productId);
}

p.menu("Inventory", [
  { label: "Products", model: "products.product" }, { label: "Stock moves", model: "products.move" },
  { label: "Stock levels", model: "products.stock_level" }, { label: "Warehouses", model: "products.warehouse" }, { label: "Categories", model: "products.category" },
], "📦");

p.onInstall = async (ctx) => {
  for (const [code, name, kind] of [["MAIN", "Main warehouse", "main"], ["SMP", "Sample stock", "sample"], ["QC", "Quarantine", "quarantine"]]) {
    await ctx.orm.create("products.warehouse", { code, name, kind }, true);
  }
};
export default p;
