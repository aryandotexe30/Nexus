import { Ctx, definePlugin, F, Rec, UserError } from "../types";
import { moveStock, stockQty } from "./products";

const p = definePlugin({ name: "sales", label: "Sales & Invoicing", icon: "🧾", depends: ["contacts", "products"], category: "Sales", description: "Quotations, orders with credit check and lead-time promise dates, delivery, invoices, payments and sales forecasts." });
const today = (off = 0) => new Date(Date.now() + off * 864e5).toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;

// ---------- Orders
const order = p.model({
  name: "sales.order", label: "Sales order", plural: "Quotations & orders", icon: "🛒", sequence: "SO", nameField: "number", stateField: "state", editableStates: ["draft"], order: "id desc",
  fields: [
    F.char("number", "Order no.", { readonly: true }), F.m2o("partner_id", "Customer", "contacts.partner", { required: true, domain: [["is_customer", "=", 1]] }),
    F.m2o("opportunity_id", "Opportunity", "crm.opportunity", { requires: "crm" }), F.date("order_date", "Order date", { default: "today" }), F.date("delivery_date", "Requested delivery"),
    F.date("commitment_date", "We promise by", { readonly: true }), F.char("customer_po", "Customer PO no."),
    F.o2m("lines", "Order lines", "sales.order.line", "order_id"),
    F.money("amount_untaxed", "Untaxed", { compute: true, readonly: true }), F.money("amount_tax", "GST", { compute: true, readonly: true }), F.money("amount_total", "Total", { compute: true, readonly: true }),
    F.select("state", "Status", [["draft", "Quotation"], ["confirmed", "Confirmed"], ["delivered", "Delivered"], ["invoiced", "Invoiced"], ["cancelled", "Cancelled"]], { default: "draft", readonly: true }),
  ],
  listFields: ["number", "partner_id", "order_date", "commitment_date", "amount_total", "state"],
  filters: [{ label: "To deliver", domain: [["state", "=", "confirmed"]] }, { label: "Quotations", domain: [["state", "=", "draft"]] }],
  compute: (_c, r) => { const ls: Rec[] = r.lines || []; const u = ls.reduce((a, l) => a + (l.subtotal || 0), 0), t = ls.reduce((a, l) => a + (l.tax_amount || 0), 0); return { amount_untaxed: r2(u), amount_tax: r2(t), amount_total: r2(u + t) }; },
});
p.model({
  name: "sales.order.line", label: "Order line", parentField: "order_id",
  fields: [F.m2o("order_id", "Order", "sales.order"), F.m2o("product_id", "Product", "products.product", { required: true }), F.float("qty", "Quantity", { default: 1 }),
    F.money("unit_price", "Unit price", { relatedDefault: "product_id.price" }), F.float("tax_pct", "GST %", { default: 18 }), F.money("subtotal", "Subtotal", { compute: true, readonly: true }), F.money("tax_amount", "Tax", { compute: true, readonly: true, hidden: true }),
    F.select("fulfilment", "Fulfilment", [["stock", "From stock"], ["make", "Make / buy"]], { readonly: true }), F.date("promise_date", "Promise date", { readonly: true })],
  listFields: ["product_id", "qty", "unit_price", "tax_pct", "subtotal", "fulfilment", "promise_date"],
  compute: (_c, r) => { const s = (r.qty || 0) * (r.unit_price || 0); return { subtotal: r2(s), tax_amount: r2((s * (r.tax_pct || 0)) / 100) }; },
});
export async function openReceivable(c: Ctx, partnerId: number) {
  return (await c.orm.rows("sales.invoice")).filter((i: Rec) => i.partner_id === partnerId && i.state === "posted").reduce((a: number, i: Rec) => a + (i.amount_due || 0), 0);
}
order.action("confirm", "Confirm order", { states: ["draft"], to: "confirmed", style: "primary", params: [F.bool("override", "Override credit limit (managers)")], handler: async (c, r, pr) => {
  if (!(r.lines || []).length) throw new UserError("Add at least one line first");
  const partner = await c.orm.get("contacts.partner", r.partner_id, false);
  const exposure = (await openReceivable(c, r.partner_id)) + r.amount_total;
  if (partner.credit_limit > 0 && exposure > partner.credit_limit && !(pr.override && c.env.role !== "user")) throw new UserError(`Credit limit exceeded: ${r2(exposure)} against a limit of ${partner.credit_limit}. A manager can override.`);
  let promise = today();
  for (const l of r.lines as Rec[]) {
    const prod = await c.orm.get("products.product", l.product_id, false);
    const have = await stockQty(c, l.product_id);
    const inStock = have >= l.qty;
    const d = today(inStock ? 1 : prod.lead_time_days || 7);
    await c.orm.write("sales.order.line", l.id, { fulfilment: inStock ? "stock" : "make", promise_date: d }, true);
    if (d > promise) promise = d;
  }
  await c.orm.write("sales.order", r.id, { commitment_date: promise }, true);
  if (r.opportunity_id) { const o = await c.orm.get("crm.opportunity", r.opportunity_id, false).catch(() => null); if (o && o.stage !== "won") await c.orm.write("crm.opportunity", o.id, { stage: "won" }, true); }
  return { message: `Promised for ${promise}` };
} });
order.action("deliver", "Deliver", { states: ["confirmed"], to: "delivered", style: "primary", handler: async (c, r) => {
  const main = (await c.orm.rows("products.warehouse")).find((w: Rec) => w.kind === "main")?.id;
  for (const l of r.lines as Rec[]) await moveStock(c, l.product_id, l.qty, main, null);
} });
order.action("create_invoice", "Create invoice", { states: ["delivered"], to: "invoiced", style: "primary", handler: async (c, r) => {
  const partner = await c.orm.get("contacts.partner", r.partner_id, false);
  const inv = await c.orm.create("sales.invoice", { partner_id: r.partner_id, order_id: r.id, invoice_date: today(), due_date: today(partner.payment_terms_days || 30), amount_untaxed: r.amount_untaxed, amount_tax: r.amount_tax, amount_total: r.amount_total }, true);
  return { message: `Invoice ${inv.number} created`, open: { model: "sales.invoice", id: inv.id } };
} });
order.action("cancel", "Cancel", { states: ["draft", "confirmed"], to: "cancelled", style: "danger" });
order.action("reset", "Back to quotation", { states: ["cancelled"], to: "draft" });

// ---------- Invoices & payments
const inv = p.model({
  name: "sales.invoice", label: "Invoice", plural: "Invoices", icon: "🧾", sequence: "INV", nameField: "number", stateField: "state", editableStates: ["draft"], apiCreate: false, order: "id desc",
  fields: [
    F.char("number", "Invoice no.", { readonly: true }), F.m2o("partner_id", "Customer", "contacts.partner", { required: true, readonly: true }), F.m2o("order_id", "Order", "sales.order", { readonly: true }),
    F.date("invoice_date", "Invoice date", { default: "today" }), F.date("due_date", "Due date"),
    F.money("amount_untaxed", "Untaxed", { readonly: true }), F.money("amount_tax", "GST", { readonly: true }), F.money("amount_total", "Total", { readonly: true }),
    F.money("amount_paid", "Paid", { readonly: true, default: 0 }), F.money("amount_due", "Amount due", { compute: true, readonly: true }),
    F.select("state", "Status", [["draft", "Draft"], ["posted", "Posted"], ["paid", "Paid"], ["cancelled", "Cancelled"]], { default: "draft", readonly: true }),
  ],
  listFields: ["number", "partner_id", "invoice_date", "due_date", "amount_total", "amount_due", "state"],
  filters: [{ label: "Unpaid", domain: [["state", "=", "posted"]] }, { label: "Overdue", domain: [["state", "=", "posted"], ["due_date", "<", "$today"]] }],
  compute: (_c, r) => ({ amount_due: r2((r.amount_total || 0) - (r.amount_paid || 0)) }),
});
inv.action("post", "Post invoice", { states: ["draft"], to: "posted", style: "primary" });
inv.action("register_payment", "Register payment", { states: ["posted"], style: "primary", params: [F.money("amount", "Amount", { required: true }), F.date("date", "Date", { default: "today" }), F.select("method", "Method", [["bank", "Bank transfer"], ["upi", "UPI"], ["cheque", "Cheque"], ["cash", "Cash"]], { default: "bank" })],
  handler: async (c, r, pr) => {
    if (!(pr.amount > 0)) throw new UserError("Amount must be positive");
    if (pr.amount > r.amount_due + 0.005) throw new UserError(`Amount is more than the ${r.amount_due} due`);
    await c.orm.create("sales.payment", { invoice_id: r.id, partner_id: r.partner_id, amount: pr.amount, date: pr.date || today(), method: pr.method }, true);
    const paid = r2((r.amount_paid || 0) + pr.amount);
    await c.orm.write("sales.invoice", r.id, { amount_paid: paid, ...(r.amount_total - paid < 0.005 ? { state: "paid" } : {}) }, true);
    return { message: `Payment of ${pr.amount} recorded` };
  } });
inv.action("cancel", "Cancel", { states: ["draft", "posted"], to: "cancelled", style: "danger" });
p.model({
  name: "sales.payment", label: "Payment", plural: "Payments", icon: "💰", apiCreate: false, nameField: "id", order: "id desc",
  fields: [F.m2o("invoice_id", "Invoice", "sales.invoice", { readonly: true }), F.m2o("partner_id", "Customer", "contacts.partner", { readonly: true }), F.money("amount", "Amount", { readonly: true }), F.date("date", "Date", { readonly: true }), F.select("method", "Method", [["bank", "Bank transfer"], ["upi", "UPI"], ["cheque", "Cheque"], ["cash", "Cash"]], { readonly: true })],
  listFields: ["invoice_id", "partner_id", "amount", "date", "method"],
});

// ---------- Forecast
p.model({
  name: "sales.forecast", label: "Sales forecast", plural: "Sales forecasts", icon: "📈", nameField: "id", order: "month asc",
  fields: [F.date("month", "Month", { required: true, help: "Any date in the month; saved as the 1st" }), F.m2o("product_id", "Product", "products.product", { required: true }), F.float("qty", "Forecast quantity", { required: true }),
    F.select("confidence", "Confidence", [["firm", "Firm"], ["likely", "Likely"], ["stretch", "Stretch"]], { default: "likely" })],
  listFields: ["month", "product_id", "qty", "confidence"],
  compute: (_c, r) => ({ month: String(r.month).slice(0, 8) + "01" }),
});

// ---------- Extensions: sales buttons on CRM / technical sales
p.extend("crm.opportunity", { fields: [F.m2o("quotation_id", "Quotation", "sales.order", { readonly: true })], actions: [{
  name: "create_quotation", label: "Create quotation", states: ["prospecting", "sampling", "technical", "pricing"],
  handler: async (c, r) => {
    const price = (await c.orm.rows("techsales.price")).find((x: Rec) => x.opportunity_id === r.id && ["approved", "submitted", "accepted"].includes(x.state));
    const lines = price ? (price.lines || (await c.orm.get("techsales.price", price.id)).lines).map((l: Rec) => ({ product_id: l.product_id, qty: l.qty, unit_price: l.offered_price })) : r.product_id ? [{ product_id: r.product_id, qty: r.expected_qty || 1 }] : [];
    const so = await c.orm.create("sales.order", { partner_id: r.partner_id, opportunity_id: r.id, lines }, true);
    await c.orm.write("crm.opportunity", r.id, { quotation_id: so.id }, true);
    return { message: `Quotation ${so.number} created`, open: { model: "sales.order", id: so.id } };
  } }] });
p.extend("techsales.price", { fields: [F.m2o("sales_order_id", "Sales order", "sales.order", { readonly: true })], actions: [{
  name: "create_order", label: "Create sales order", states: ["approved", "submitted", "accepted"],
  handler: async (c, r) => {
    const so = await c.orm.create("sales.order", { partner_id: r.partner_id, opportunity_id: r.opportunity_id, lines: (r.lines as Rec[]).map((l) => ({ product_id: l.product_id, qty: l.qty, unit_price: l.offered_price })) }, true);
    await c.orm.write("techsales.price", r.id, { sales_order_id: so.id }, true);
    return { message: `Sales order ${so.number} created`, open: { model: "sales.order", id: so.id } };
  } }] });

p.menu("Sales", [{ label: "Quotations & orders", model: "sales.order" }, { label: "Invoices", model: "sales.invoice" }, { label: "Payments", model: "sales.payment" }, { label: "Sales forecasts", model: "sales.forecast" }], "🧾");
export default p;
