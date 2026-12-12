import { Ctx, definePlugin, F, Rec, UserError } from "../types";
import { moveStock, stockQty } from "./products";
import { createPurchaseOrders } from "./purchase";

const p = definePlugin({ name: "planning", label: "Planning & MRP", icon: "🧮", depends: ["products", "sales", "purchase"], category: "Operations", description: "Bills of materials, production orders, MRP runs, raw material planning, MTO/MTS SKU finalization, minimum stock levels and lead-time based ordering." });
const today = (off = 0) => new Date(Date.now() + off * 864e5).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(new Date(d).getTime() + n * 864e5).toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const sd = (a: number[]) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };

// ---------- BOM
p.model({ name: "planning.bom", label: "Bill of materials", plural: "Bills of materials", icon: "📋", order: "name asc",
  fields: [F.char("name", "Name", { required: true }), F.m2o("product_id", "Produces", "products.product", { required: true }), F.float("batch_qty", "Batch size", { default: 100, help: "Quantities below are for this batch size" }), F.o2m("lines", "Components", "planning.bom.line", "bom_id")],
  listFields: ["name", "product_id", "batch_qty"] });
p.model({ name: "planning.bom.line", label: "BOM line", parentField: "bom_id", fields: [F.m2o("bom_id", "BOM", "planning.bom"), F.m2o("component_id", "Component", "products.product", { required: true }), F.float("qty", "Quantity", { required: true })], listFields: ["component_id", "qty"] });

export const bomFor = async (c: Ctx, pid: number) => { const b = (await c.orm.rows("planning.bom")).find((x: Rec) => x.product_id === pid); return b ? await c.orm.get("planning.bom", b.id) : null; };
/** Multi-level explosion: returns raw demand per product id. */
async function explode(c: Ctx, pid: number, qty: number, out: Map<number, number>, depth = 0) {
  const b = depth < 6 ? await bomFor(c, pid) : null;
  if (!b) { out.set(pid, (out.get(pid) || 0) + qty); return; }
  for (const l of b.lines as Rec[]) await explode(c, l.component_id, (qty / (b.batch_qty || 1)) * l.qty, out, depth + 1);
}

// ---------- Production orders
const mo = p.model({
  name: "planning.mo", label: "Production order", plural: "Production orders", icon: "🏭", sequence: "MO", nameField: "number", stateField: "state", editableStates: ["draft"], order: "id desc",
  fields: [F.char("number", "MO no.", { readonly: true }), F.m2o("product_id", "Product", "products.product", { required: true }), F.float("qty", "Quantity", { required: true }), F.date("planned_start", "Start", { default: "today" }), F.date("planned_end", "Ready by", { compute: true, readonly: true }), F.char("origin", "Origin"),
    F.select("state", "Status", [["draft", "Draft"], ["confirmed", "Confirmed"], ["done", "Done"], ["cancelled", "Cancelled"]], { default: "draft", readonly: true })],
  listFields: ["number", "product_id", "qty", "planned_start", "planned_end", "state"], filters: [{ label: "Open", domain: [["state", "=", "confirmed"]] }],
  compute: async (c, r) => { const pr = r.product_id ? await c.orm.get("products.product", r.product_id, false) : null; return { planned_end: addDays(r.planned_start || today(), pr?.lead_time_days || 0) }; },
});
mo.action("confirm", "Confirm", { states: ["draft"], to: "confirmed", style: "primary", handler: async (c, r) => {
  const b = await bomFor(c, r.product_id); if (!b) throw new UserError("This product has no bill of materials");
  const short: string[] = [];
  for (const l of b.lines as Rec[]) { const need = (r.qty / b.batch_qty) * l.qty; const have = await stockQty(c, l.component_id); if (have < need) short.push(`${l.component_id__name} (short ${r2(need - have)})`); }
  return short.length ? { message: `Confirmed, but short of: ${short.join(", ")}` } : { message: "All components available" };
} });
mo.action("produce", "Produce", { states: ["confirmed"], to: "done", style: "primary", handler: async (c, r) => {
  const b = await bomFor(c, r.product_id); if (!b) throw new UserError("No bill of materials");
  const main = (await c.orm.rows("products.warehouse")).find((w: Rec) => w.kind === "main")?.id; let cost = 0;
  for (const l of b.lines as Rec[]) { const need = (r.qty / b.batch_qty) * l.qty; await moveStock(c, l.component_id, need, main, null); cost += need * ((await c.orm.get("products.product", l.component_id, false)).cost || 0); }
  await moveStock(c, r.product_id, r.qty, null, main);
  await c.orm.write("products.product", r.product_id, { cost: r2(cost / r.qty) }, true);
  return { message: `Produced ${r.qty}; unit cost ${r2(cost / r.qty)}` };
} });
mo.action("cancel", "Cancel", { states: ["draft", "confirmed"], to: "cancelled", style: "danger" });

// ---------- Analytics from sales history
async function usage(c: Ctx, days = 90) {
  const since = today(-days); const orders = new Map<number, Rec>((await c.orm.rows("sales.order")).filter((o: Rec) => ["confirmed", "delivered", "invoiced"].includes(o.state) && o.order_date >= since).map((o: Rec) => [o.id, o]));
  const weeks = Math.ceil(days / 7); const per = new Map<number, number[]>();
  for (const l of await c.orm.rows("sales.order.line")) { const o = orders.get(l.order_id); if (!o) continue; const w = Math.min(weeks - 1, Math.floor((Date.parse(today()) - Date.parse(o.order_date)) / 864e5 / 7)); const arr = per.get(l.product_id) || new Array(weeks).fill(0); arr[w] += l.qty || 0; per.set(l.product_id, arr); }
  const out = new Map<number, { total: number; daily: number; dailySd: number; cv: number }>();
  for (const [pid, arr] of per) { const m = mean(arr), s = sd(arr); out.set(pid, { total: arr.reduce((a, b) => a + b, 0), daily: arr.reduce((a, b) => a + b, 0) / days, dailySd: s / Math.sqrt(7), cv: m ? s / m : 9 }); }
  return out;
}
async function skuAnalysis(c: Ctx): Promise<Rec[]> {
  const u = await usage(c); const prods: Rec[] = (await c.orm.rows("products.product")).filter((x: Rec) => x.kind === "finished" || x.kind === "semi");
  const rows: Rec[] = prods.map((pr: Rec) => { const x = u.get(pr.id); return { id: pr.id, product: `[${pr.sku}] ${pr.name}`, value: r2((x?.total || 0) * (pr.price || pr.cost || 0)), cv: x ? r2(x.cv) : 9, current: pr.policy }; }).sort((a, b) => b.value - a.value);
  const tot = rows.reduce((a, r) => a + r.value, 0) || 1; let cum = 0;
  return rows.map((r) => { cum += r.value; const abc = cum - r.value < tot * 0.8 ? "A" : cum - r.value < tot * 0.95 ? "B" : "C"; const xyz = r.cv < 0.5 ? "X" : r.cv < 1 ? "Y" : "Z"; const mts = r.value > 0 && (abc !== "C" && xyz !== "Z"); return { ...r, class: abc + xyz, suggested: mts ? "mts" : "mto" }; });
}
const Z: any = { 90: 1.28, 95: 1.65, 97: 1.88, 99: 2.33 };
async function minStock(c: Ctx, service = 95) {
  const u = await usage(c); const z = Z[service] ?? 1.65;
  return (await c.orm.rows("products.product")).filter((x: Rec) => x.kind !== "service" && u.has(x.id) || x.kind === "finished").map((pr: Rec) => {
    const x = u.get(pr.id) || { daily: 0, dailySd: 0 }; const lt = pr.lead_time_days || 7; const safety = z * x.dailySd * Math.sqrt(lt);
    return { id: pr.id, product: `[${pr.sku}] ${pr.name}`, daily: r2(x.daily), lead: lt, safety: Math.ceil(safety), min: Math.ceil(x.daily * lt + safety), current_min: pr.min_stock || 0 };
  });
}
async function incoming(c: Ctx) {
  const m = new Map<number, number>(); const add = (k: number, v: number) => m.set(k, (m.get(k) || 0) + v);
  const pos = new Set((await c.orm.rows("purchase.order")).filter((o: Rec) => o.state === "confirmed").map((o: Rec) => o.id));
  for (const l of await c.orm.rows("purchase.order.line")) if (pos.has(l.order_id)) add(l.product_id, l.qty);
  for (const o of await c.orm.rows("planning.mo")) if (o.state === "confirmed") add(o.product_id, o.qty);
  return m;
}
async function committed(c: Ctx) {
  const m = new Map<number, number>(); const os = new Set((await c.orm.rows("sales.order")).filter((o: Rec) => o.state === "confirmed").map((o: Rec) => o.id));
  for (const l of await c.orm.rows("sales.order.line")) if (os.has(l.order_id)) m.set(l.product_id, (m.get(l.product_id) || 0) + l.qty);
  return m;
}
async function replenishment(c: Ctx) {
  const inc = await incoming(c), com = await committed(c), out: Rec[] = [];
  for (const pr of await c.orm.rows("products.product")) {
    if (!(pr.min_stock > 0) || pr.policy === "mto") continue;
    const proj = (pr.qty_on_hand || 0) + (inc.get(pr.id) || 0) - (com.get(pr.id) || 0);
    if (proj >= pr.min_stock) continue;
    const lt = pr.kind === "raw" || pr.kind === "packaging" ? pr.supplier_lead_days ?? pr.lead_time_days ?? 7 : pr.lead_time_days || 7;
    const qty = r2(Math.max(pr.reorder_qty || 0, pr.min_stock * 2 - proj));
    const hasBom = !!(await bomFor(c, pr.id));
    out.push({ id: pr.id, product: `[${pr.sku}] ${pr.name}`, source: hasBom ? "produce" : "purchase", on_hand: pr.qty_on_hand || 0, incoming: inc.get(pr.id) || 0, committed: com.get(pr.id) || 0, projected: r2(proj), min: pr.min_stock, lead: lt, qty, status: lt <= 0 ? "order_now" : "late", order_by: today() });
  }
  return out;
}

// ---------- MRP run
const run = p.model({
  name: "planning.run", label: "Planning run", plural: "Planning runs", icon: "🗓️", sequence: "MRP", nameField: "number", stateField: "state", order: "id desc",
  fields: [F.char("number", "Run no.", { readonly: true }), F.int("horizon_days", "Look ahead (days)", { default: 60 }), F.o2m("lines", "Plan", "planning.run.line", "run_id", { readonly: true }), F.int("produce_count", "To produce", { compute: true, readonly: true }), F.int("purchase_count", "To buy", { compute: true, readonly: true }), F.int("late_count", "Late", { compute: true, readonly: true }),
    F.select("state", "Status", [["draft", "Draft"], ["computed", "Computed"], ["released", "Released"]], { default: "draft", readonly: true })],
  listFields: ["number", "horizon_days", "produce_count", "purchase_count", "late_count", "state"],
  compute: (_c, r) => { const ls: Rec[] = r.lines || []; return { produce_count: ls.filter((l) => l.kind === "produce").length, purchase_count: ls.filter((l) => l.kind === "purchase").length, late_count: ls.filter((l) => l.status === "late").length }; },
});
p.model({ name: "planning.run.line", label: "Plan line", parentField: "run_id", nameField: "id",
  fields: [F.m2o("run_id", "Run", "planning.run"), F.select("kind", "Action", [["produce", "Produce"], ["purchase", "Purchase"]]), F.m2o("product_id", "Product", "products.product"), F.m2o("supplier_id", "Supplier", "contacts.partner"), F.float("needed", "Needed"), F.float("suggested", "Suggested qty"), F.date("need_date", "Needed by"), F.date("order_by", "Order by"), F.select("status", "Status", [["planned", "Planned"], ["order_now", "Order now"], ["late", "Late"]]), F.char("reason", "Why")],
  listFields: ["kind", "product_id", "suggested", "order_by", "status", "reason"] });
run.action("compute", "Compute plan", { states: ["draft", "computed"], to: "computed", style: "primary", handler: async (c, r) => {
  for (const l of r.lines as Rec[]) await c.orm.remove("planning.run.line", l.id).catch(() => {});
  const inc = await incoming(c), com = await committed(c); const fc = new Map<number, number>();
  const horizon = today(r.horizon_days);
  for (const f of await c.orm.rows("sales.forecast")) if (f.month <= horizon && f.month >= today().slice(0, 8) + "01") fc.set(f.product_id, (fc.get(f.product_id) || 0) + f.qty);
  const lines: any[] = []; const raw = new Map<number, number>(); const reasons = new Map<number, string>();
  for (const pr of await c.orm.rows("products.product")) {
    if (pr.kind === "raw" || pr.kind === "packaging" || pr.kind === "service") continue;
    const dem = (com.get(pr.id) || 0) + (pr.policy === "mto" ? 0 : fc.get(pr.id) || 0) + (pr.min_stock || 0);
    const net = dem - (pr.qty_on_hand || 0) - (inc.get(pr.id) || 0);
    if (net <= 0.0001) continue;
    const why = [com.get(pr.id) ? "sales orders" : "", fc.get(pr.id) && pr.policy !== "mto" ? "forecast" : "", pr.min_stock ? "minimum stock" : ""].filter(Boolean).join(", ");
    const needDate = today(Math.min(r.horizon_days, 7)); const orderBy = addDays(needDate, -(pr.lead_time_days || 0));
    lines.push({ kind: "produce", product_id: pr.id, needed: r2(dem), suggested: r2(net), need_date: needDate, order_by: orderBy, status: orderBy < today() ? "late" : orderBy === today() ? "order_now" : "planned", reason: why });
    await explode(c, pr.id, net, raw); reasons.set(pr.id, why);
  }
  for (const [pid, qty] of raw) {
    const pr = await c.orm.get("products.product", pid, false); if (!["raw", "packaging"].includes(pr.kind)) continue;
    const net = qty + (pr.min_stock || 0) - (pr.qty_on_hand || 0) - (inc.get(pid) || 0); if (net <= 0.0001) continue;
    const lt = pr.supplier_lead_days ?? pr.lead_time_days ?? 7; const needDate = today(Math.min(r.horizon_days, 7)); const orderBy = addDays(needDate, -lt);
    lines.push({ kind: "purchase", product_id: pid, supplier_id: pr.default_supplier_id, needed: r2(qty), suggested: r2(Math.max(net, pr.reorder_qty || 0)), need_date: needDate, order_by: orderBy, status: orderBy < today() ? "late" : orderBy === today() ? "order_now" : "planned", reason: "raw material for production plan" });
  }
  await c.orm.write("planning.run", r.id, { lines }, true);
  return { message: `${lines.length} planning lines` };
} });
run.action("release", "Release (create orders)", { states: ["computed"], to: "released", style: "primary", confirm: "Create production orders and purchase orders from this plan?", handler: async (c, r) => {
  let mos = 0; const buys: { product_id: number; qty: number }[] = [];
  for (const l of r.lines as Rec[]) { if (l.kind === "produce") { if (await bomFor(c, l.product_id)) { const m = await c.orm.create("planning.mo", { product_id: l.product_id, qty: l.suggested, origin: r.number }, true); await c.orm.doAction("planning.mo", m.id, "confirm"); mos++; } } else buys.push({ product_id: l.product_id, qty: l.suggested }); }
  const { orders, skipped } = await createPurchaseOrders(c, buys, r.number);
  return { message: `${mos} production orders, ${orders.length} purchase orders${skipped.length ? `; no supplier set for ${skipped.join(", ")}` : ""}` };
} });

// ---------- Reports
p.report("sku", "MTO / MTS SKU finalization", async (c) => {
  const rows = await skuAnalysis(c);
  return { columns: [{ key: "product", label: "Product" }, { key: "value", label: "90-day sales", type: "money" }, { key: "cv", label: "Variability", type: "number" }, { key: "class", label: "Class", type: "badge" }, { key: "current", label: "Current policy", type: "badge" }, { key: "suggested", label: "Suggested", type: "badge" }], rows,
    note: "ABC = importance by sales value. XYZ = how steady demand is. Steady, important items → make to stock; erratic or low-value items → make to order.", actions: [{ action: "apply_policies", label: "Apply suggested policies", role: "manager", confirm: "Set every product's policy to the suggestion?" }] };
});
p.pluginAction("apply_policies", async (c) => { let n = 0; for (const r of await skuAnalysis(c)) if (r.current !== r.suggested) { await c.orm.write("products.product", r.id, { policy: r.suggested }, true); n++; } return { message: `${n} products updated` }; }, "manager");
p.report("minstock", "Minimum stock levels", async (c, pr) => {
  const rows = await minStock(c, Number(pr.service) || 95);
  return { columns: [{ key: "product", label: "Product" }, { key: "daily", label: "Daily use", type: "number" }, { key: "lead", label: "Lead time (d)", type: "number" }, { key: "safety", label: "Safety stock", type: "number" }, { key: "min", label: "Suggested minimum", type: "number" }, { key: "current_min", label: "Current minimum", type: "number" }], rows, note: "Minimum = daily use × lead time + safety stock for the chosen service level.", actions: [{ action: "apply_min_stock", label: "Apply suggested minimums", role: "manager", confirm: "Update minimum and safety stock on every product?" }] };
}, { params: [F.select("service", "Service level %", [["90", "90"], ["95", "95"], ["97", "97"], ["99", "99"]], { default: "95" })] });
p.pluginAction("apply_min_stock", async (c, body) => { let n = 0; for (const r of await minStock(c, Number(body.service) || 95)) { await c.orm.write("products.product", r.id, { min_stock: r.min, safety_stock: r.safety }, true); n++; } return { message: `${n} products updated` }; }, "manager");
p.report("replenish", "Lead-time based replenishment", async (c) => {
  const rows = await replenishment(c);
  return { columns: [{ key: "product", label: "Product", link: "products.product" }, { key: "source", label: "Supply", type: "badge" }, { key: "on_hand", label: "On hand", type: "number" }, { key: "incoming", label: "Incoming", type: "number" }, { key: "committed", label: "Committed", type: "number" }, { key: "projected", label: "Projected", type: "number" }, { key: "min", label: "Min", type: "number" }, { key: "lead", label: "Lead (d)", type: "number" }, { key: "qty", label: "Order qty", type: "number" }, { key: "status", label: "Status", type: "badge" }], rows,
    note: "Items whose projected stock (on hand + incoming − committed) falls below minimum, with the quantity to order given the supplier or production lead time.", actions: [{ action: "replenish_now", label: "Create orders for late / order-now items", role: "manager", confirm: "Create production and purchase orders now?" }] };
});
p.pluginAction("replenish_now", async (c) => {
  const rows = await replenishment(c); let mos = 0; const buys: { product_id: number; qty: number }[] = [];
  for (const r of rows) { if (r.source === "produce") { const m = await c.orm.create("planning.mo", { product_id: r.id, qty: r.qty, origin: "Replenishment" }, true); await c.orm.doAction("planning.mo", m.id, "confirm"); mos++; } else buys.push({ product_id: r.id, qty: r.qty }); }
  const { orders, skipped } = await createPurchaseOrders(c, buys, "Replenishment");
  return { message: `${mos} production orders, ${orders.length} purchase orders${skipped.length ? `; no supplier for ${skipped.join(", ")}` : ""}` };
}, "manager");
p.report("demand", "Forecast vs actual demand", async (c) => {
  const f = new Map<string, number>(); const a = new Map<string, number>();
  for (const x of await c.orm.rows("sales.forecast")) { const k = `${x.month}|${x.product_id}`; f.set(k, (f.get(k) || 0) + x.qty); }
  const os = new Map<number, Rec>((await c.orm.rows("sales.order")).filter((o: Rec) => o.state !== "draft" && o.state !== "cancelled").map((o: Rec) => [o.id, o]));
  for (const l of await c.orm.rows("sales.order.line")) { const o = os.get(l.order_id); if (!o) continue; const k = `${String(o.order_date).slice(0, 8)}01|${l.product_id}`; a.set(k, (a.get(k) || 0) + l.qty); }
  const rows: Rec[] = []; for (const k of new Set([...f.keys(), ...a.keys()])) { const [month, pid] = k.split("|"); const pr = await c.orm.get("products.product", Number(pid), false).catch(() => null); rows.push({ month, product: pr?.name || pid, forecast: f.get(k) || 0, actual: a.get(k) || 0, gap: (a.get(k) || 0) - (f.get(k) || 0) }); }
  rows.sort((x, y) => (x.month < y.month ? 1 : -1));
  return { columns: [{ key: "month", label: "Month", type: "date" }, { key: "product", label: "Product" }, { key: "forecast", label: "Forecast", type: "number" }, { key: "actual", label: "Actual", type: "number" }, { key: "gap", label: "Difference", type: "number" }], rows };
});
p.dashboard("Planning", async (c) => { const r = await replenishment(c); return [{ label: "Items to order now", value: r.filter((x) => x.status === "order_now").length, tone: "warn", link: "/dashboard/erp/r/planning/replenish" }, { label: "Items already late", value: r.filter((x) => x.status === "late").length, tone: "bad" }, { label: "Open production orders", value: (await c.orm.rows("planning.mo")).filter((m: Rec) => m.state === "confirmed").length }]; });
p.menu("Planning", [{ label: "Planning runs", model: "planning.run" }, { label: "Production orders", model: "planning.mo" }, { label: "Bills of materials", model: "planning.bom" }, { label: "MTO / MTS finalization", report: "planning.sku" }, { label: "Minimum stock levels", report: "planning.minstock" }, { label: "Lead-time replenishment", report: "planning.replenish" }, { label: "Forecast vs actual", report: "planning.demand" }], "🧮");
export default p;
