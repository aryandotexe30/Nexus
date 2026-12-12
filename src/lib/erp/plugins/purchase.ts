import { Ctx, definePlugin, F, Rec, UserError } from "../types";
import { moveStock } from "./products";

const p = definePlugin({ name: "purchase", label: "Purchasing", icon: "🛍️", depends: ["contacts", "products"], category: "Operations", description: "Supplier per product, purchase orders with expected dates, goods receipts, vendor bills and payments." });
const today = (off = 0) => new Date(Date.now() + off * 864e5).toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;

p.extend("products.product", { fields: [F.m2o("default_supplier_id", "Default supplier", "contacts.partner", { domain: [["is_supplier", "=", 1]] }), F.int("supplier_lead_days", "Supplier lead time (days)", { default: 7 })] });

const po = p.model({
  name: "purchase.order", label: "Purchase order", plural: "Purchase orders", icon: "📥", sequence: "PO", nameField: "number", stateField: "state", editableStates: ["draft"], order: "id desc",
  fields: [
    F.char("number", "PO no.", { readonly: true }), F.m2o("partner_id", "Supplier", "contacts.partner", { required: true, domain: [["is_supplier", "=", 1]] }), F.date("order_date", "Order date", { default: "today" }),
    F.date("expected_date", "Expected on", { compute: true, readonly: true }), F.char("origin", "Origin"),
    F.o2m("lines", "Items", "purchase.order.line", "order_id"),
    F.money("amount_untaxed", "Untaxed", { compute: true, readonly: true }), F.money("amount_tax", "GST", { compute: true, readonly: true }), F.money("amount_total", "Total", { compute: true, readonly: true }),
    F.select("state", "Status", [["draft", "Draft"], ["confirmed", "Confirmed"], ["received", "Received"], ["billed", "Billed"], ["cancelled", "Cancelled"]], { default: "draft", readonly: true }),
  ],
  listFields: ["number", "partner_id", "order_date", "expected_date", "amount_total", "state"],
  filters: [{ label: "Open", domain: [["state", "=", "confirmed"]] }],
  compute: async (c, r) => {
    const ls: Rec[] = r.lines || [];
    let lead = 0;
    for (const l of ls) { const pr = await c.orm.get("products.product", l.product_id, false).catch(() => null); lead = Math.max(lead, pr?.supplier_lead_days ?? pr?.lead_time_days ?? 7); }
    const u = ls.reduce((a, l) => a + (l.subtotal || 0), 0), t = ls.reduce((a, l) => a + (l.tax_amount || 0), 0);
    const base = new Date(r.order_date || today()); base.setDate(base.getDate() + lead);
    return { amount_untaxed: r2(u), amount_tax: r2(t), amount_total: r2(u + t), expected_date: base.toISOString().slice(0, 10) };
  },
});
p.model({
  name: "purchase.order.line", label: "PO line", parentField: "order_id",
  fields: [F.m2o("order_id", "PO", "purchase.order"), F.m2o("product_id", "Product", "products.product", { required: true }), F.float("qty", "Quantity", { default: 1 }), F.money("unit_cost", "Unit cost", { relatedDefault: "product_id.cost" }), F.float("tax_pct", "GST %", { default: 18 }), F.money("subtotal", "Subtotal", { compute: true, readonly: true }), F.money("tax_amount", "Tax", { compute: true, readonly: true, hidden: true })],
  listFields: ["product_id", "qty", "unit_cost", "tax_pct", "subtotal"],
  compute: (_c, r) => { const s = (r.qty || 0) * (r.unit_cost || 0); return { subtotal: r2(s), tax_amount: r2((s * (r.tax_pct || 0)) / 100) }; },
});
po.action("confirm", "Confirm", { states: ["draft"], to: "confirmed", style: "primary", handler: async (_c, r) => { if (!(r.lines || []).length) throw new UserError("Add items first"); } });
po.action("receive", "Receive goods", { states: ["confirmed"], to: "received", style: "primary", handler: async (c, r) => {
  const main = (await c.orm.rows("products.warehouse")).find((w: Rec) => w.kind === "main")?.id;
  for (const l of r.lines as Rec[]) { await moveStock(c, l.product_id, l.qty, null, main); await c.orm.write("products.product", l.product_id, { cost: l.unit_cost }, true); }
} });
po.action("create_bill", "Create vendor bill", { states: ["received"], to: "billed", handler: async (c, r) => {
  const partner = await c.orm.get("contacts.partner", r.partner_id, false);
  const b = await c.orm.create("purchase.bill", { partner_id: r.partner_id, order_id: r.id, bill_date: today(), due_date: today(partner.payment_terms_days || 30), amount_untaxed: r.amount_untaxed, amount_tax: r.amount_tax, amount_total: r.amount_total }, true);
  return { message: `Bill ${b.number} created`, open: { model: "purchase.bill", id: b.id } };
} });
po.action("cancel", "Cancel", { states: ["draft", "confirmed"], to: "cancelled", style: "danger" });

const bill = p.model({
  name: "purchase.bill", label: "Vendor bill", plural: "Vendor bills", icon: "🧾", sequence: "BILL", nameField: "number", stateField: "state", editableStates: ["draft"], apiCreate: false, order: "id desc",
  fields: [F.char("number", "Bill no.", { readonly: true }), F.m2o("partner_id", "Supplier", "contacts.partner", { readonly: true }), F.m2o("order_id", "PO", "purchase.order", { readonly: true }), F.date("bill_date", "Bill date", { default: "today" }), F.date("due_date", "Due date"),
    F.money("amount_untaxed", "Untaxed", { readonly: true }), F.money("amount_tax", "GST", { readonly: true }), F.money("amount_total", "Total", { readonly: true }), F.money("amount_paid", "Paid", { readonly: true, default: 0 }), F.money("amount_due", "Amount due", { compute: true, readonly: true }),
    F.select("state", "Status", [["draft", "Draft"], ["posted", "Posted"], ["paid", "Paid"]], { default: "draft", readonly: true })],
  listFields: ["number", "partner_id", "bill_date", "due_date", "amount_total", "amount_due", "state"],
  filters: [{ label: "To pay", domain: [["state", "=", "posted"]] }],
  compute: (_c, r) => ({ amount_due: r2((r.amount_total || 0) - (r.amount_paid || 0)) }),
});
bill.action("post", "Post bill", { states: ["draft"], to: "posted", style: "primary" });
bill.action("pay", "Pay", { states: ["posted"], style: "primary", params: [F.money("amount", "Amount", { required: true }), F.date("date", "Date", { default: "today" })], handler: async (c, r, pr) => {
  if (!(pr.amount > 0) || pr.amount > r.amount_due + 0.005) throw new UserError(`Amount must be between 0 and ${r.amount_due}`);
  await c.orm.create("purchase.payment", { bill_id: r.id, partner_id: r.partner_id, amount: pr.amount, date: pr.date || today() }, true);
  const paid = r2((r.amount_paid || 0) + pr.amount);
  await c.orm.write("purchase.bill", r.id, { amount_paid: paid, ...(r.amount_total - paid < 0.005 ? { state: "paid" } : {}) }, true);
} });
p.model({ name: "purchase.payment", label: "Supplier payment", plural: "Supplier payments", icon: "💸", apiCreate: false, nameField: "id", fields: [F.m2o("bill_id", "Bill", "purchase.bill", { readonly: true }), F.m2o("partner_id", "Supplier", "contacts.partner", { readonly: true }), F.money("amount", "Amount", { readonly: true }), F.date("date", "Date", { readonly: true })], listFields: ["bill_id", "partner_id", "amount", "date"] });

// Helper used by planning: group items by default supplier and create draft POs.
export async function createPurchaseOrders(c: Ctx, items: { product_id: number; qty: number }[], origin: string) {
  const bySup = new Map<number, { product_id: number; qty: number }[]>(); const skipped: string[] = [];
  for (const it of items) {
    const pr = await c.orm.get("products.product", it.product_id, false);
    if (!pr.default_supplier_id) { skipped.push(pr.name); continue; }
    (bySup.get(pr.default_supplier_id) || bySup.set(pr.default_supplier_id, []).get(pr.default_supplier_id)!).push(it);
  }
  const orders: Rec[] = [];
  for (const [sup, its] of bySup) orders.push(await c.orm.create("purchase.order", { partner_id: sup, origin, lines: its.map((i) => ({ product_id: i.product_id, qty: i.qty })) }, true));
  return { orders, skipped };
}

p.report("open", "Open purchase orders", async (c) => {
  const rows: Rec[] = (await c.orm.search("purchase.order", { domain: [["state", "=", "confirmed"]], limit: 500 })).rows.map((r: Rec) => ({ ...r, late: r.expected_date < today() ? "Late" : "On time" }));
  return { columns: [{ key: "number", label: "PO", link: "purchase.order" }, { key: "partner_id__name", label: "Supplier" }, { key: "expected_date", label: "Expected", type: "date" }, { key: "late", label: "Status", type: "badge" }, { key: "amount_total", label: "Total", type: "money" }], rows, totals: { amount_total: rows.reduce((a, r) => a + (r.amount_total || 0), 0) } };
});
p.report("by_supplier", "Spend by supplier", async (c) => {
  const m = new Map<string, number>();
  for (const r of await c.orm.rows("purchase.order")) if (["confirmed", "received", "billed"].includes(r.state)) { const n = (await c.orm.get("contacts.partner", r.partner_id, false)).name; m.set(n, (m.get(n) || 0) + (r.amount_total || 0)); }
  const rows: { supplier: string; spend: number }[] = [...m].map(([supplier, spend]) => ({ supplier, spend })).sort((a, b) => b.spend - a.spend);
  return { columns: [{ key: "supplier", label: "Supplier" }, { key: "spend", label: "Spend", type: "money" }], rows, chart: { label: "supplier", value: "spend" }, totals: { spend: rows.reduce((a, r) => a + r.spend, 0) } };
});
p.dashboard("Purchasing", async (c) => {
  const pos: Rec[] = await c.orm.rows("purchase.order"), bills: Rec[] = await c.orm.rows("purchase.bill");
  const open = pos.filter((x) => x.state === "confirmed");
  return [{ label: "On order", value: open.reduce((a, x) => a + (x.amount_total || 0), 0), fmt: "money", link: "/dashboard/erp/r/purchase/open" }, { label: "Late receipts", value: open.filter((x) => x.expected_date < today()).length, tone: "bad" }, { label: "Bills to pay", value: bills.filter((b) => b.state === "posted").reduce((a, b) => a + (b.amount_due || 0), 0), fmt: "money" }];
});
p.menu("Purchasing", [{ label: "Purchase orders", model: "purchase.order" }, { label: "Vendor bills", model: "purchase.bill" }, { label: "Supplier payments", model: "purchase.payment" }, { label: "Open POs", report: "purchase.open" }, { label: "Spend by supplier", report: "purchase.by_supplier" }], "🛍️");
export default p;
