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
})();
