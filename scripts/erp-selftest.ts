// Offline self-test for the ERP engine using an in-memory fake of the 4 ERP tables (no database needed).
import prisma from "../src/lib/prisma";
const store: any = { rec: [] as any[], msg: [] as any[], seq: {} as any, inst: [] as any[] };
let rid = 1;
const match = (r: any, w: any) => Object.entries(w).every(([k, v]: any) => (v && typeof v === "object" && "in" in v ? v.in.includes(r[k]) : r[k] === v));
const fake: any = {
  erpRecord: {
    findMany: async ({ where }: any) => store.rec.filter((r: any) => match(r, where)),
    findFirst: async ({ where }: any) => store.rec.find((r: any) => match(r, where)) ?? null,
    count: async ({ where }: any) => store.rec.filter((r: any) => match(r, where)).length,
    create: async ({ data }: any) => { const r = { id: rid++, createdAt: new Date(), updatedAt: new Date(), ...data }; store.rec.push(r); return r; },
    update: async ({ where, data }: any) => { const r = store.rec.find((x: any) => x.id === where.id); Object.assign(r, data); return r; },
    delete: async ({ where }: any) => { store.rec = store.rec.filter((x: any) => x.id !== where.id); },
    deleteMany: async ({ where }: any) => { store.rec = store.rec.filter((r: any) => !match(r, where)); },
  },
  erpMessage: { create: async ({ data }: any) => { store.msg.push(data); }, deleteMany: async () => {}, findMany: async () => [] },
  erpSequence: { upsert: async ({ where, create, update }: any) => { const k = where.ownerId_code.code; if (!store.seq[k]) store.seq[k] = { next: create.next }; else store.seq[k].next += 1; return store.seq[k]; } },
  notification: { create: async () => ({}) },
};
for (const k of Object.keys(fake)) Object.defineProperty(prisma, k, { value: fake[k], configurable: true });

import { makeCtx } from "../src/lib/erp/orm";
import { PLUGINS } from "../src/lib/erp/registry";

const ok = (c: any, m: string) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) process.exitCode = 1; };
(async () => {
  const env: any = { ownerId: "u1", userId: "u1", userName: "Test Co", role: "admin", installed: new Set(["base", "contacts", "products"]) };
  const ctx = makeCtx(env); const orm = ctx.orm;
  await PLUGINS.products.onInstall!(ctx);
  const whs = (await orm.search("products.warehouse")).rows;
  ok(whs.length === 3, "install hook created 3 warehouses");
  const prod = await orm.create("products.product", { sku: "EP-200", name: "Epoxy primer", kind: "finished", price: 9.5, cost: 4.6 });
  ok(prod.qty_on_hand === 0, "product created with computed qty 0");
  let dup = ""; try { await orm.create("products.product", { sku: "EP-200", name: "dup" }); } catch (e: any) { dup = e.message; }
  ok(/already exists/.test(dup), "duplicate SKU rejected: " + dup);
  let req = ""; try { await orm.create("contacts.partner", {}); } catch (e: any) { req = e.message; }
  ok(/required/.test(req), "required field enforced: " + req);
  const main = whs.find((w: any) => w.code === "MAIN");
  const mv = await orm.create("products.move", { kind: "receipt", product_id: prod.id, qty: 500, to_wh: main.id });
  ok(mv.number === "MV-00001" && mv.state === "draft", "stock move numbered " + mv.number);
  await orm.doAction("products.move", mv.id, "validate");
  ok((await orm.get("products.product", prod.id)).qty_on_hand === 500, "validating the move put 500 on hand");
  const out = await orm.create("products.move", { kind: "delivery", product_id: prod.id, qty: 900, from_wh: main.id });
  let short = ""; try { await orm.doAction("products.move", out.id, "validate"); } catch (e: any) { short = e.message; }
  ok(/Not enough stock/.test(short), "over-delivery blocked: " + short);
  const done = await orm.get("products.move", mv.id);
  let lock = ""; try { await orm.write("products.move", mv.id, { qty: 1 }); } catch (e: any) { lock = e.message; }
  ok(done.state === "done" && /can't be edited/.test(lock), "validated move is locked");
  ok((await orm.get("products.product", prod.id)).stock_value === 2300, "stock value = 500 × cost 4.6 = 2300");
  const other = makeCtx({ ...env, ownerId: "u2" }).orm;
  ok((await other.search("products.product")).total === 0, "another company sees none of this data");
  let hidden = ""; try { await orm.search("crm.lead"); } catch (e: any) { hidden = e.message; }
  ok(/isn't available/.test(hidden), "uninstalled app hidden: " + hidden);

  // ---- Purchasing, accounting, planning (own workspace so numbers are exact)
  const G: any = { ownerId: "u4", userId: "u4", userName: "Plant Co", role: "admin", installed: new Set(Object.keys(PLUGINS)) };
  const g = makeCtx(G), q = g.orm;
  for (const k of ["products", "accounting"]) await PLUGINS[k].onInstall!(g);
  const gm = (await q.search("products.warehouse")).rows.find((w: any) => w.kind === "main");
  const sup = await q.create("contacts.partner", { name: "ResinChem", is_supplier: 1, is_customer: 0 });
  const cus = await q.create("contacts.partner", { name: "Harbor Steel", credit_limit: 0 });
  const resin = await q.create("products.product", { sku: "RM-EPX", name: "Epoxy resin", kind: "raw", cost: 3, default_supplier_id: sup.id, supplier_lead_days: 12, lead_time_days: 14 });
  const coat = await q.create("products.product", { sku: "EP-200", name: "Epoxy primer", kind: "finished", price: 10, cost: 0, lead_time_days: 5 });
  await q.create("planning.bom", { name: "EP-200 batch", product_id: coat.id, batch_qty: 100, lines: [{ component_id: resin.id, qty: 40 }] });
  const po1 = await q.create("purchase.order", { partner_id: sup.id, lines: [{ product_id: resin.id, qty: 1000, unit_cost: 3.2 }] });
  ok(po1.amount_untaxed === 3200 && po1.amount_total === 3776, "purchase order totals with GST: " + po1.amount_total);
  await q.doAction("purchase.order", po1.id, "confirm"); await q.doAction("purchase.order", po1.id, "receive");
  ok((await q.get("products.product", resin.id)).qty_on_hand === 1000 && (await q.get("products.product", resin.id)).cost === 3.2, "receipt added stock and updated cost");
  const bl = await q.doAction("purchase.order", po1.id, "create_bill"); await q.doAction("purchase.bill", bl.open.id, "post");
  const tb0 = await PLUGINS.accounting.reports.find((r) => r.name === "trial_balance")!.fn(g, {});
  ok(tb0.totals!.debit === tb0.totals!.credit && tb0.totals!.debit === 3776, "bill posted: ledger balanced at " + tb0.totals!.debit);
  await q.doAction("purchase.bill", bl.open.id, "pay", { amount: 3776 });
  const pnl0 = await PLUGINS.accounting.reports.find((r) => r.name === "balance_sheet")!.fn(g, {});
  ok(pnl0.rows.some((r: any) => r.line === "Bank" && r.amount === -3776), "supplier payment reduced bank");
  const mo1 = await q.create("planning.mo", { product_id: coat.id, qty: 500 });
  const cm = await q.doAction("planning.mo", mo1.id, "confirm"); ok(/All components available/.test(cm.message), "production order confirmed with components in stock");
  await q.doAction("planning.mo", mo1.id, "produce");
  const cp = await q.get("products.product", coat.id), rp = await q.get("products.product", resin.id);
  ok(cp.qty_on_hand === 500 && rp.qty_on_hand === 800 && cp.cost === 1.28, `production consumed 200 resin, made 500 primer at unit cost ${cp.cost}`);
  const so9 = await q.create("sales.order", { partner_id: cus.id, lines: [{ product_id: coat.id, qty: 300 }] });
  await q.doAction("sales.order", so9.id, "confirm"); await q.doAction("sales.order", so9.id, "deliver");
  const iv9 = await q.doAction("sales.order", so9.id, "create_invoice"); await q.doAction("sales.invoice", iv9.open.id, "post");
  const tb1 = await PLUGINS.accounting.reports.find((r) => r.name === "trial_balance")!.fn(g, {});
  ok(tb1.totals!.debit === tb1.totals!.credit, "invoice + delivery posted automatically, ledger still balanced at " + tb1.totals!.debit);
  const pl = await PLUGINS.accounting.reports.find((r) => r.name === "pnl")!.fn(g, {});
  ok(pl.rows.find((r: any) => r.line === "Net profit").amount === 3000 - 384, "profit = revenue 3000 − COGS 384");
  await q.write("products.product", coat.id, { min_stock: 600 }); await q.write("products.product", resin.id, { min_stock: 900 });
  const rep = await PLUGINS.planning.reports.find((r) => r.name === "replenish")!.fn(g, {});
  ok(rep.rows.some((r: any) => /EP-200/.test(r.product) && r.source === "produce"), "replenishment flags primer to produce (below minimum)");
  const sku = await PLUGINS.planning.reports.find((r) => r.name === "sku")!.fn(g, {});
  ok(sku.rows.length >= 1 && sku.rows[0].class.length === 2, "SKU finalization classified: " + sku.rows[0].class + " → " + sku.rows[0].suggested);
  const run = await q.create("planning.run", { horizon_days: 30 }); await q.doAction("planning.run", run.id, "compute");
  const rr = await q.get("planning.run", run.id); ok(rr.state === "computed" && rr.lines.length > 0, "MRP run produced " + rr.lines.length + " plan lines");
  const rel = await q.doAction("planning.run", run.id, "release"); ok(/production orders/.test(rel.message), "MRP release: " + rel.message);
  for (const pl2 of Object.values(PLUGINS)) for (const d of pl2.dashboards) await d.fn(g);
  ok(true, "all dashboard widgets computed");

  // ---- Lead-to-cash across CRM, Technical sales, Sales
  const E: any = { ownerId: "u3", userId: "u3", userName: "Flow Co", role: "admin", installed: new Set(Object.keys(PLUGINS)) };
  const c = makeCtx(E), o = c.orm;
  await PLUGINS.products.onInstall!(c); await PLUGINS.accounting.onInstall!(c);
  const mainW = (await o.search("products.warehouse")).rows.find((w: any) => w.kind === "main");
  const pr = await o.create("products.product", { sku: "PU-500", name: "PU topcoat", kind: "finished", price: 12, cost: 6, lead_time_days: 6 });
  await o.doAction("products.move", (await o.create("products.move", { kind: "receipt", product_id: pr.id, qty: 100, to_wh: mainW.id })).id, "validate");
  const lead = await o.create("crm.lead", { name: "Bridge coating", company_name: "Delta Works", email: "a@delta.example", source: "referral", estimated_value: 60000, product_interest_id: pr.id });
  ok(lead.score >= 70, "lead scored hot: " + lead.score);
  await o.doAction("crm.lead", lead.id, "contact"); await o.doAction("crm.lead", lead.id, "qualify");
  const cv = await o.doAction("crm.lead", lead.id, "convert");
  const opp = await o.get("crm.opportunity", cv.open.id);
  ok(opp.stage === "prospecting" && opp.probability === 10 && opp.weighted_value === 6000, "converted to opportunity, weighted value " + opp.weighted_value);
  const sm = await o.create("techsales.sample", { partner_id: opp.partner_id, opportunity_id: opp.id, product_id: pr.id, qty: 5 });
  const sub = await o.doAction("techsales.sample", sm.id, "submit");
  ok(/Auto-approved/.test(sub.message), "small sample auto-approved");
  await o.doAction("techsales.sample", sm.id, "dispatch", { courier: "DHL" });
  ok((await o.get("crm.opportunity", opp.id)).stage === "sampling", "dispatch moved opportunity to sampling");
  const st = await o.doAction("techsales.sample", sm.id, "start_test");
  await o.doAction("techsales.test", st.open.id, "complete", { result: "pass" });
  ok((await o.get("crm.opportunity", opp.id)).stage === "pricing", "passed test moved opportunity to pricing");
  const ps = await o.create("techsales.price", { partner_id: opp.partner_id, opportunity_id: opp.id, lines: [{ product_id: pr.id, qty: 40, offered_price: 9.6 }] });
  ok(ps.max_discount === 20 && ps.total === 384, `price discount ${ps.max_discount}% total ${ps.total}`);
  const ra = await o.doAction("techsales.price", ps.id, "request_approval");
  ok(/manager approval/.test(ra.message), "deep discount needs approval");
  await o.doAction("techsales.price", ps.id, "approve"); await o.doAction("techsales.price", ps.id, "submit"); await o.doAction("techsales.price", ps.id, "accept");
  ok((await o.get("crm.opportunity", opp.id)).stage === "won", "accepted price won the deal");
  const so = await o.doAction("techsales.price", ps.id, "create_order");
  let sord = await o.get("sales.order", so.open.id);
  ok(sord.amount_untaxed === 384 && sord.amount_tax === 69.12 && sord.amount_total === 453.12, "order totals with 18% GST: " + sord.amount_total);
  await o.write("contacts.partner", opp.partner_id, { credit_limit: 100 });
  let cr = ""; try { await o.doAction("sales.order", sord.id, "confirm"); } catch (e: any) { cr = e.message; }
  ok(/Credit limit exceeded/.test(cr), "credit limit blocks confirmation");
  await o.write("contacts.partner", opp.partner_id, { credit_limit: 5000 });
  const cf = await o.doAction("sales.order", sord.id, "confirm");
  ok(/Promised for/.test(cf.message), cf.message);
  await o.doAction("sales.order", sord.id, "deliver");
  ok((await o.get("products.product", pr.id)).qty_on_hand === 100 - 5 - 40, "delivery reduced stock to 55");
  const ivr = await o.doAction("sales.order", sord.id, "create_invoice");
  await o.doAction("sales.invoice", ivr.open.id, "post");
  let over = ""; try { await o.doAction("sales.invoice", ivr.open.id, "register_payment", { amount: 9999 }); } catch (e: any) { over = e.message; }
  ok(/more than/.test(over), "overpayment blocked");
  await o.doAction("sales.invoice", ivr.open.id, "register_payment", { amount: 453.12 });
  const fin = await o.get("sales.invoice", ivr.open.id);
  ok(fin.state === "paid" && fin.amount_due === 0, "invoice paid in full");
})();
