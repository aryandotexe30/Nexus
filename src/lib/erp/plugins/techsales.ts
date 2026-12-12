import { Ctx, definePlugin, F, Rec, UserError } from "../types";
import { moveStock } from "./products";

const p = definePlugin({ name: "techsales", label: "Technical Sales", icon: "🧪", depends: ["crm", "products"], category: "Sales", description: "Sample requests and approval, customer sample testing, technical document submission and price submission." });
const ORDER = ["prospecting", "sampling", "technical", "pricing", "won"];

async function advance(c: Ctx, oppId: number | null, stage: string, why: string) {
  if (!oppId) return;
  const o = await c.orm.get("crm.opportunity", oppId, false).catch(() => null);
  if (!o || ORDER.indexOf(stage) <= ORDER.indexOf(o.stage) || ["won", "lost"].includes(o.stage)) return;
  await c.orm.write("crm.opportunity", oppId, { stage }, true);
  await c.log("crm.opportunity", oppId, `Moved to ${stage}: ${why}`, "action");
}
const whByKind = async (c: Ctx, kind: string) => (await c.orm.rows("products.warehouse")).find((w: Rec) => w.kind === kind)?.id as number | undefined;

// ---------- Sample requests
const sample = p.model({
  name: "techsales.sample", label: "Sample request", plural: "Sample requests", icon: "🧫", sequence: "SR", nameField: "number", stateField: "state", editableStates: ["draft"], order: "id desc",
  fields: [
    F.char("number", "Request no.", { readonly: true }), F.m2o("partner_id", "Customer", "contacts.partner", { required: true }), F.m2o("opportunity_id", "Opportunity", "crm.opportunity"),
    F.m2o("product_id", "Product", "products.product", { required: true }), F.float("qty", "Sample quantity", { required: true }), F.char("application", "Intended application"),
    F.date("required_date", "Needed by"), F.money("sample_value", "Sample value", { compute: true, readonly: true }),
    F.char("courier", "Courier", { readonly: true }), F.char("tracking_no", "Tracking no.", { readonly: true }),
    F.select("state", "Status", [["draft", "Draft"], ["submitted", "Waiting approval"], ["approved", "Approved"], ["rejected", "Rejected"], ["dispatched", "At customer"], ["testing", "In testing"], ["passed", "Passed"], ["failed", "Failed"]], { default: "draft", readonly: true }),
  ],
  listFields: ["number", "partner_id", "product_id", "qty", "sample_value", "state"],
  filters: [{ label: "Waiting approval", domain: [["state", "=", "submitted"]] }, { label: "At customer", domain: [["state", "in", ["dispatched", "testing"]]] }],
  compute: async (c, r) => { const pr = r.product_id ? await c.orm.get("products.product", r.product_id, false) : null; return { sample_value: Math.round((r.qty || 0) * (pr?.cost || pr?.price || 0) * 100) / 100 }; },
});
sample.action("submit", "Submit for approval", { states: ["draft"], style: "primary", handler: async (c, r) => {
  const limit = Number(c.setting("sample_auto_approve_value", 200));
  if (r.sample_value <= limit) { await c.orm.write("techsales.sample", r.id, { state: "approved" }, true); return { message: `Auto-approved: value ${r.sample_value} is within the ${limit} limit` }; }
  await c.orm.write("techsales.sample", r.id, { state: "submitted" }, true);
  await c.notify(`Sample request ${r.number} for ${r.partner_id__name} needs approval`, "/dashboard/erp/m/techsales.sample/" + r.id);
  return { message: "Sent to managers for approval" };
} });
sample.action("approve", "Approve", { states: ["submitted"], to: "approved", role: "manager", style: "primary" });
sample.action("reject", "Reject", { states: ["submitted"], to: "rejected", role: "manager", style: "danger" });
sample.action("dispatch", "Dispatch to customer", { states: ["approved"], to: "dispatched", style: "primary", params: [F.char("courier", "Courier"), F.char("tracking_no", "Tracking no.")], handler: async (c, r, pr) => {
  const from = (await whByKind(c, "sample")) ; const main = await whByKind(c, "main");
  const src = from && (await c.orm.rows("products.stock_level")).some((l: Rec) => l.product_id === r.product_id && l.warehouse_id === from && l.qty >= r.qty) ? from : main;
  await moveStock(c, r.product_id, r.qty, src, null);
  await c.orm.write("techsales.sample", r.id, { courier: pr.courier, tracking_no: pr.tracking_no }, true);
  await advance(c, r.opportunity_id, "sampling", `sample ${r.number} dispatched`);
} });
sample.action("start_test", "Start customer test", { states: ["dispatched"], to: "testing", handler: async (c, r) => {
  const t = await c.orm.create("techsales.test", { sample_id: r.id, partner_id: r.partner_id, product_id: r.product_id, opportunity_id: r.opportunity_id }, true);
  await advance(c, r.opportunity_id, "technical", `testing started for ${r.number}`);
  return { message: `Test ${t.number} opened`, open: { model: "techsales.test", id: t.id } };
} });

// ---------- Customer sample tests
const test = p.model({
  name: "techsales.test", label: "Customer sample test", plural: "Customer sample tests", icon: "🔬", sequence: "ST", nameField: "number", stateField: "state", order: "id desc",
  fields: [
    F.char("number", "Test no.", { readonly: true }), F.m2o("sample_id", "Sample", "techsales.sample", { required: true, readonly: true }), F.m2o("partner_id", "Customer", "contacts.partner", { readonly: true }),
    F.m2o("product_id", "Product", "products.product", { readonly: true }), F.m2o("opportunity_id", "Opportunity", "crm.opportunity", { readonly: true }), F.char("test_method", "Test method / standard"),
    F.o2m("lines", "Test results", "techsales.test.line", "test_id"), F.select("result", "Overall result", [["pass", "Pass"], ["conditional", "Conditional"], ["fail", "Fail"]], { readonly: true }), F.text("feedback", "Customer feedback", { readonly: true }),
    F.select("state", "Status", [["in_progress", "In progress"], ["done", "Completed"]], { default: "in_progress", readonly: true }),
  ],
  listFields: ["number", "partner_id", "product_id", "result", "state"],
});
p.model({ name: "techsales.test.line", label: "Test line", parentField: "test_id", fields: [F.m2o("test_id", "Test", "techsales.test"), F.char("parameter", "Parameter", { required: true }), F.char("target", "Target"), F.char("result", "Result"), F.bool("passed", "Passed")], listFields: ["parameter", "target", "result", "passed"] });
test.action("complete", "Complete test", { states: ["in_progress"], to: "done", style: "primary", params: [F.select("result", "Overall result", [["pass", "Pass"], ["conditional", "Conditional"], ["fail", "Fail"]], { required: true }), F.text("feedback", "Customer feedback")],
  handler: async (c, r, pr) => {
    await c.orm.write("techsales.test", r.id, { result: pr.result, feedback: pr.feedback }, true);
    await c.orm.write("techsales.sample", r.sample_id, { state: pr.result === "fail" ? "failed" : "passed" }, true);
    if (pr.result !== "fail") await advance(c, r.opportunity_id, "pricing", `test ${r.number} ${pr.result}ed`.replace("passed", "passed"));
  } });

// ---------- Technical documents
p.model({
  name: "techsales.document", label: "Technical document", plural: "Technical documents", icon: "📄", sequence: "TD", nameField: "number", stateField: "state", order: "id desc",
  fields: [
    F.char("number", "Reference", { readonly: true }), F.select("doc_type", "Type", [["tds", "Technical data sheet"], ["sds", "Safety data sheet"], ["coa", "Certificate of analysis"], ["msds", "MSDS"], ["spec", "Specification"], ["other", "Other"]], { default: "tds" }),
    F.char("title", "Title", { required: true }), F.m2o("product_id", "Product", "products.product"), F.m2o("partner_id", "Customer", "contacts.partner"), F.m2o("opportunity_id", "Opportunity", "crm.opportunity"),
    F.char("version", "Version", { default: "1.0" }), F.date("valid_until", "Valid until"), F.char("link", "File link (Drive / URL)"),
    F.select("via", "Sent via", [["email", "Email"], ["portal", "Portal"], ["courier", "Courier"]], { readonly: true }), F.date("submitted_on", "Submitted on", { readonly: true }),
    F.select("state", "Status", [["draft", "Draft"], ["submitted", "Submitted"], ["acknowledged", "Acknowledged"], ["revision", "Revision requested"]], { default: "draft", readonly: true }),
  ],
  listFields: ["number", "doc_type", "title", "partner_id", "version", "state"],
})
  .action("submit", "Submit to customer", { states: ["draft", "revision"], to: "submitted", style: "primary", params: [F.select("via", "Send via", [["email", "Email"], ["portal", "Portal"], ["courier", "Courier"]], { default: "email" })],
    handler: async (c, r, pr) => { if (!r.link) throw new UserError("Add the file link before submitting"); await c.orm.write("techsales.document", r.id, { via: pr.via, submitted_on: new Date().toISOString().slice(0, 10) }, true); } })
  .action("acknowledge", "Customer acknowledged", { states: ["submitted"], to: "acknowledged" })
  .action("request_revision", "Revision requested", { states: ["submitted", "acknowledged"], to: "revision", style: "danger" });

// ---------- Price submission
const price = p.model({
  name: "techsales.price", label: "Price submission", plural: "Price submissions", icon: "🏷️", sequence: "PS", nameField: "number", stateField: "state", editableStates: ["draft"], order: "id desc",
  fields: [
    F.char("number", "Submission no.", { readonly: true }), F.m2o("partner_id", "Customer", "contacts.partner", { required: true }), F.m2o("opportunity_id", "Opportunity", "crm.opportunity"),
    F.date("valid_until", "Valid until"), F.select("incoterm", "Incoterm", [["exw", "EXW"], ["fob", "FOB"], ["cif", "CIF"], ["dap", "DAP"]], { default: "exw" }), F.int("payment_terms_days", "Payment terms (days)", { default: 30 }),
    F.o2m("lines", "Priced items", "techsales.price.line", "price_id"),
    F.money("total", "Total (at quoted qty)", { compute: true, readonly: true }), F.float("max_discount", "Max discount %", { compute: true, readonly: true }), F.float("min_margin", "Lowest margin %", { compute: true, readonly: true }),
    F.select("state", "Status", [["draft", "Draft"], ["pending", "Waiting approval"], ["approved", "Approved"], ["submitted", "Submitted to customer"], ["accepted", "Accepted"], ["rejected", "Rejected"]], { default: "draft", readonly: true }),
  ],
  listFields: ["number", "partner_id", "total", "max_discount", "min_margin", "state"],
  filters: [{ label: "Waiting approval", domain: [["state", "=", "pending"]] }],
  compute: (_c, r) => { const ls: Rec[] = r.lines || []; return { total: ls.reduce((a, l) => a + (l.subtotal || 0), 0), max_discount: Math.max(0, ...ls.map((l) => l.discount_pct || 0)), min_margin: ls.length ? Math.min(...ls.map((l) => l.margin_pct ?? 100)) : 0 }; },
});
p.model({
  name: "techsales.price.line", label: "Price line", parentField: "price_id",
  fields: [F.m2o("price_id", "Submission", "techsales.price"), F.m2o("product_id", "Product", "products.product", { required: true }), F.float("qty", "Quantity", { default: 1 }),
    F.money("list_price", "List price", { relatedDefault: "product_id.price" }), F.money("cost", "Cost", { relatedDefault: "product_id.cost", readonly: true }), F.money("offered_price", "Offered price", { required: true }),
    F.float("discount_pct", "Discount %", { compute: true, readonly: true }), F.float("margin_pct", "Margin %", { compute: true, readonly: true }), F.money("subtotal", "Subtotal", { compute: true, readonly: true })],
  listFields: ["product_id", "qty", "list_price", "offered_price", "discount_pct", "margin_pct", "subtotal"],
  compute: (_c, r) => ({ discount_pct: r.list_price ? Math.round(((r.list_price - r.offered_price) / r.list_price) * 1000) / 10 : 0, margin_pct: r.offered_price ? Math.round(((r.offered_price - (r.cost || 0)) / r.offered_price) * 1000) / 10 : 0, subtotal: Math.round((r.qty || 0) * (r.offered_price || 0) * 100) / 100 }),
});
price.action("request_approval", "Request approval", { states: ["draft"], style: "primary", handler: async (c, r) => {
  const maxD = Number(c.setting("price_discount_approval_pct", 10)), minM = Number(c.setting("price_min_margin_pct", 15));
  if (!(r.lines || []).length) throw new UserError("Add at least one item first");
  if (r.max_discount <= maxD && r.min_margin >= minM) { await c.orm.write("techsales.price", r.id, { state: "approved" }, true); return { message: `Auto-approved: discount ≤ ${maxD}% and margin ≥ ${minM}%` }; }
  await c.orm.write("techsales.price", r.id, { state: "pending" }, true);
  await c.notify(`Price submission ${r.number} needs approval (discount ${r.max_discount}%, margin ${r.min_margin}%)`, "/dashboard/erp/m/techsales.price/" + r.id);
  return { message: "Needs manager approval (discount or margin outside policy)" };
} });
price.action("approve", "Approve", { states: ["pending"], to: "approved", role: "manager", style: "primary" });
price.action("send_back", "Send back to draft", { states: ["pending", "approved"], to: "draft", role: "manager" });
price.action("submit", "Submit to customer", { states: ["approved"], to: "submitted", style: "primary", handler: async (c, r) => advance(c, r.opportunity_id, "pricing", `price ${r.number} submitted`) });
price.action("accept", "Customer accepted", { states: ["submitted"], to: "accepted", style: "primary", handler: async (c, r) => advance(c, r.opportunity_id, "won", `price ${r.number} accepted`) });
price.action("reject", "Customer rejected", { states: ["submitted"], to: "rejected", style: "danger" });

p.menu("Technical sales", [{ label: "Sample requests", model: "techsales.sample" }, { label: "Customer sample tests", model: "techsales.test" }, { label: "Technical documents", model: "techsales.document" }, { label: "Price submissions", model: "techsales.price" }], "🧪");
export default p;
