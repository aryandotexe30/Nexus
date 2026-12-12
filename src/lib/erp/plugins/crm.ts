import { Ctx, definePlugin, F, Rec, UserError } from "../types";
import { createTask } from "./base";

const p = definePlugin({ name: "crm", label: "CRM", icon: "🎯", depends: ["contacts", "products"], category: "Sales", description: "Lead generation, opportunity pipeline, opportunity conversion, customer visit recorder and customer registration." });
const today = () => new Date().toISOString().slice(0, 10);
const dt = () => new Date().toISOString().slice(0, 16);

// ---------- Leads
const SOURCES: [string, string][] = [["website", "Website"], ["referral", "Referral"], ["trade_show", "Trade show"], ["cold_call", "Cold call"], ["distributor", "Distributor"], ["marketplace", "TarasAI marketplace"], ["other", "Other"]];
const lead = p.model({
  name: "crm.lead", label: "Lead", plural: "Leads", icon: "🌱", stateField: "state", order: "score desc",
  fields: [
    F.char("name", "Lead", { required: true, track: true }), F.char("company_name", "Company"), F.char("contact_name", "Contact person"),
    F.char("email", "Email"), F.char("phone", "Phone"), F.select("source", "Source", SOURCES, { default: "website" }),
    F.money("estimated_value", "Estimated value", { default: 0 }), F.m2o("product_interest_id", "Product of interest", "products.product"),
    F.int("score", "Score", { compute: true, readonly: true }),
    F.select("state", "Status", [["new", "New"], ["contacted", "Contacted"], ["qualified", "Qualified"], ["converted", "Converted"], ["disqualified", "Disqualified"]], { default: "new", readonly: true }),
    F.char("lost_reason", "Reason", { readonly: true }), F.text("notes", "Notes"),
  ],
  listFields: ["name", "company_name", "source", "estimated_value", "score", "state"],
  searchFields: ["name", "company_name", "contact_name", "email"],
  filters: [{ label: "Open", domain: [["state", "in", ["new", "contacted", "qualified"]]] }, { label: "Hot (70+)", domain: [["score", ">=", 70]] }],
  form: [{ title: "Lead", fields: ["name", "company_name", "contact_name", "email", "phone"] }, { title: "Opportunity", fields: ["source", "estimated_value", "product_interest_id", "score", "state", "lost_reason"] }, { title: "Notes", fields: ["notes"] }],
  compute: (_c, r) => {
    let s = 10;
    if (r.email) s += 15; if (r.phone) s += 10; if (r.company_name) s += 10; if (r.product_interest_id) s += 10;
    s += ({ referral: 25, trade_show: 20, distributor: 20, marketplace: 18, website: 12, cold_call: 5, other: 0 } as any)[r.source] || 0;
    const v = r.estimated_value || 0; s += v >= 100000 ? 20 : v >= 25000 ? 12 : v >= 5000 ? 6 : 0;
    return { score: Math.min(100, s) };
  },
});
lead.action("contact", "Mark contacted", { states: ["new"], to: "contacted" });
lead.action("qualify", "Qualify", { states: ["new", "contacted"], to: "qualified", style: "primary" });
lead.action("disqualify", "Disqualify", { states: ["new", "contacted", "qualified"], to: "disqualified", params: [F.char("reason", "Reason", { required: true })], handler: async (c, r, pr) => { await c.orm.write("crm.lead", r.id, { lost_reason: pr.reason }, true); } });
lead.action("convert", "Convert to opportunity", {
  states: ["qualified"], to: "converted", style: "primary",
  handler: async (ctx, r) => {
    const company = r.company_name || r.name;
    const found = (await ctx.orm.rows("contacts.partner")).find((x: Rec) => String(x.name).toLowerCase() === company.toLowerCase());
    const partner = found || (await ctx.orm.create("contacts.partner", { name: company, is_customer: 1, email: r.email, phone: r.phone }, true));
    const opp = await ctx.orm.create("crm.opportunity", { name: r.name, partner_id: partner.id, product_id: r.product_interest_id, expected_value: r.estimated_value, lead_id: r.id }, true);
    return { message: `Opportunity created for ${company} (${found ? "existing" : "new"} customer)`, open: { model: "crm.opportunity", id: opp.id } };
  },
});

// ---------- Opportunities
const STAGES: [string, string][] = [["prospecting", "Prospecting"], ["sampling", "Sampling"], ["technical", "Technical evaluation"], ["pricing", "Pricing"], ["won", "Won"], ["lost", "Lost"]];
const PROB: any = { prospecting: 10, sampling: 25, technical: 50, pricing: 75, won: 100, lost: 0 };
const opp = p.model({
  name: "crm.opportunity", label: "Opportunity", plural: "Opportunities", icon: "💼", stateField: "stage", order: "id desc",
  fields: [
    F.char("name", "Opportunity", { required: true, track: true }), F.m2o("partner_id", "Customer", "contacts.partner", { required: true }),
    F.m2o("product_id", "Product", "products.product"), F.float("expected_qty", "Expected quantity"),
    F.money("expected_value", "Expected value", { default: 0, track: true }), F.date("expected_close", "Expected close"),
    F.select("stage", "Stage", STAGES, { default: "prospecting", track: true, readonly: true }),
    F.int("probability", "Probability %", { compute: true, readonly: true }), F.money("weighted_value", "Weighted value", { compute: true, readonly: true }),
    F.m2o("lead_id", "From lead", "crm.lead", { readonly: true }), F.char("lost_reason", "Lost reason", { readonly: true }), F.text("notes", "Notes"),
  ],
  listFields: ["name", "partner_id", "stage", "expected_value", "probability", "expected_close"],
  kanban: { groupBy: "stage", sum: "expected_value" },
  filters: [{ label: "Open", domain: [["stage", "not in", ["won", "lost"]]] }, { label: "Closing in 30 days", domain: [["expected_close", "<=", "$today+30"]] }],
  compute: (_c, r) => ({ probability: PROB[r.stage] ?? 0, weighted_value: Math.round((r.expected_value || 0) * (PROB[r.stage] ?? 0)) / 100 }),
  form: [{ title: "Deal", fields: ["name", "partner_id", "product_id", "expected_qty", "expected_value", "expected_close"] }, { title: "Status", fields: ["stage", "probability", "weighted_value", "lead_id", "lost_reason"] }, { title: "Notes", fields: ["notes"] }],
});
opp.action("mark_won", "Mark won", { states: ["prospecting", "sampling", "technical", "pricing"], to: "won", style: "primary" });
opp.action("mark_lost", "Mark lost", { states: ["prospecting", "sampling", "technical", "pricing"], to: "lost", params: [F.char("reason", "Why was it lost?", { required: true })], handler: async (c, r, pr) => { await c.orm.write("crm.opportunity", r.id, { lost_reason: pr.reason }, true); } });
opp.action("reopen", "Reopen", { states: ["won", "lost"], to: "prospecting" });

// ---------- Customer visits
const visit = p.model({
  name: "crm.visit", label: "Customer visit", plural: "Customer visits", icon: "📍", sequence: "VIS", nameField: "number", stateField: "state", order: "id desc",
  fields: [
    F.char("number", "Visit no.", { readonly: true }), F.m2o("partner_id", "Customer", "contacts.partner", { required: true }), F.m2o("opportunity_id", "Opportunity", "crm.opportunity"),
    F.datetime("planned_at", "Planned for", { required: true }),
    F.select("purpose", "Purpose", [["intro", "Introduction"], ["technical", "Technical discussion"], ["sample", "Sample follow-up"], ["negotiation", "Negotiation"], ["collection", "Payment collection"], ["service", "After-sales"]], { default: "intro" }),
    F.text("attendees", "People met"), F.char("location", "Location", { readonly: true }), F.float("latitude", "Latitude", { readonly: true }), F.float("longitude", "Longitude", { readonly: true }),
    F.datetime("checked_in_at", "Checked in", { readonly: true }), F.text("discussion", "What was discussed", { readonly: true }),
    F.select("outcome", "Outcome", [["positive", "Positive"], ["neutral", "Neutral"], ["negative", "Negative"]], { readonly: true }), F.char("next_action", "Next action", { readonly: true }),
    F.select("state", "Status", [["planned", "Planned"], ["in_progress", "In progress"], ["done", "Done"], ["cancelled", "Cancelled"]], { default: "planned", readonly: true }),
  ],
  listFields: ["number", "partner_id", "purpose", "planned_at", "outcome", "state"],
  filters: [{ label: "Planned", domain: [["state", "=", "planned"]] }],
});
visit.action("check_in", "Check in", { states: ["planned"], to: "in_progress", style: "primary", params: [F.char("location", "Where are you?"), F.float("latitude", "Latitude", { hidden: true }), F.float("longitude", "Longitude", { hidden: true })],
  handler: async (c, r, pr) => { await c.orm.write("crm.visit", r.id, { location: pr.location, latitude: pr.latitude, longitude: pr.longitude, checked_in_at: dt() }, true); } });
visit.action("complete", "Complete visit", { states: ["planned", "in_progress"], to: "done", style: "primary",
  params: [F.text("discussion", "What was discussed?", { required: true }), F.select("outcome", "Outcome", [["positive", "Positive"], ["neutral", "Neutral"], ["negative", "Negative"]], { required: true, default: "neutral" }), F.char("next_action", "Next action"), F.date("next_action_date", "By when")],
  handler: async (c, r, pr) => {
    await c.orm.write("crm.visit", r.id, { discussion: pr.discussion, outcome: pr.outcome, next_action: pr.next_action }, true);
    await c.log("contacts.partner", r.partner_id, `Visit ${r.number}: ${pr.discussion}`, "note");
    if (r.opportunity_id) await c.log("crm.opportunity", r.opportunity_id, `Visit ${r.number}: ${pr.discussion}`, "note");
    if (pr.next_action) await createTask(c, `${pr.next_action} — ${r.partner_id__name}`, { dueDays: pr.next_action_date ? Math.max(0, Math.round((+new Date(pr.next_action_date) - Date.now()) / 864e5)) : 3, resName: r.number });
  } });
visit.action("cancel", "Cancel", { states: ["planned"], to: "cancelled" });

// ---------- Customer registration
const reg = p.model({
  name: "crm.registration", label: "Customer registration", plural: "Customer registrations", icon: "🪪", sequence: "REG", nameField: "number", stateField: "state", editableStates: ["draft"], order: "id desc",
  fields: [
    F.char("number", "Reference", { readonly: true }), F.char("company_name", "Company", { required: true }), F.char("tax_id", "GST number"), F.char("email", "Email"), F.char("phone", "Phone"),
    F.char("city", "City"), F.char("country", "Country", { default: "India" }), F.char("contact_name", "Contact person"),
    F.money("requested_credit_limit", "Requested credit limit", { default: 0 }), F.int("payment_terms_days", "Payment terms (days)", { default: 30 }),
    F.m2o("partner_id", "Customer record", "contacts.partner", { readonly: true }),
    F.select("state", "Status", [["draft", "Draft"], ["submitted", "Submitted"], ["review", "In review"], ["approved", "Approved"], ["rejected", "Rejected"]], { default: "draft", readonly: true }),
  ],
  listFields: ["number", "company_name", "country", "requested_credit_limit", "state"],
});
reg.action("submit", "Submit", { states: ["draft"], to: "submitted", style: "primary", handler: async (c, r) => {
  const miss = [!r.tax_id && "GST number", !r.email && "email", !r.country && "country"].filter(Boolean);
  if (miss.length) throw new UserError(`Please fill in: ${miss.join(", ")}`);
  await c.notify(`Customer registration ${r.number} for ${r.company_name} needs review`, "/dashboard/erp/m/crm.registration/" + r.id);
} });
reg.action("review", "Start review", { states: ["submitted"], to: "review", role: "manager" });
reg.action("approve", "Approve", { states: ["submitted", "review"], to: "approved", role: "manager", style: "primary", params: [F.money("credit_limit", "Approved credit limit")],
  handler: async (c, r, pr) => {
    const partner = await c.orm.create("contacts.partner", { name: r.company_name, is_customer: 1, email: r.email, phone: r.phone, city: r.city, country: r.country, tax_id: r.tax_id, credit_limit: pr.credit_limit ?? r.requested_credit_limit, payment_terms_days: r.payment_terms_days }, true);
    await c.orm.write("crm.registration", r.id, { partner_id: partner.id }, true);
    return { message: `Customer ${r.company_name} created` , open: { model: "contacts.partner", id: partner.id } };
  } });
reg.action("reject", "Reject", { states: ["submitted", "review"], to: "rejected", role: "manager", style: "danger" });

p.extend("contacts.partner", { fields: [] });
p.menu("CRM", [{ label: "Leads", model: "crm.lead" }, { label: "Opportunities", model: "crm.opportunity" }, { label: "Customer visits", model: "crm.visit" }, { label: "Customer registration", model: "crm.registration" }], "🎯");
export default p;
