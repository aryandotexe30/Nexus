import { Ctx, definePlugin, F, Rec, UserError } from "../types";

const p = definePlugin({ name: "accounting", label: "Accounting", icon: "📒", depends: ["base"], category: "Finance", description: "Chart of accounts and double-entry journal. Invoices, payments, deliveries and bills post automatically." });
const today = () => new Date().toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;
const TYPES: [string, string][] = [["asset", "Asset"], ["liability", "Liability"], ["equity", "Equity"], ["income", "Income"], ["expense", "Expense"]];

p.model({ name: "accounting.account", label: "Account", plural: "Chart of accounts", icon: "🗒️", nameField: "name", order: "code asc",
  fields: [F.char("code", "Code", { required: true, unique: true }), F.char("name", "Name", { required: true }), F.select("type", "Type", TYPES, { required: true }), F.char("key", "System key", { readonly: true })],
  listFields: ["code", "name", "type", "key"] });

const entry = p.model({
  name: "accounting.entry", label: "Journal entry", plural: "Journal entries", icon: "📓", sequence: "JE", nameField: "number", stateField: "state", editableStates: ["draft"], order: "id desc",
  fields: [F.char("number", "Entry no.", { readonly: true }), F.date("date", "Date", { default: "today" }), F.char("ref", "Reference"), F.char("memo", "Memo"), F.char("source", "Source", { readonly: true }),
    F.o2m("lines", "Lines", "accounting.entry.line", "entry_id"), F.money("total", "Total debit", { compute: true, readonly: true }),
    F.select("state", "Status", [["draft", "Draft"], ["posted", "Posted"]], { default: "draft", readonly: true })],
  listFields: ["number", "date", "ref", "memo", "total", "state"],
  compute: (_c, r) => ({ total: r2((r.lines || []).reduce((a: number, l: Rec) => a + (l.debit || 0), 0)) }),
});
p.model({ name: "accounting.entry.line", label: "Entry line", parentField: "entry_id", nameField: "id",
  fields: [F.m2o("entry_id", "Entry", "accounting.entry"), F.m2o("account_id", "Account", "accounting.account", { required: true }), F.m2o("partner_id", "Partner", "contacts.partner", { requires: "contacts" }), F.char("label", "Label"), F.money("debit", "Debit", { default: 0 }), F.money("credit", "Credit", { default: 0 })],
  listFields: ["account_id", "label", "debit", "credit"] });
entry.action("post", "Post", { states: ["draft"], to: "posted", style: "primary", handler: async (_c, r) => {
  const ls: Rec[] = r.lines || []; const d = ls.reduce((a, l) => a + (l.debit || 0), 0), cr = ls.reduce((a, l) => a + (l.credit || 0), 0);
  if (!ls.length) throw new UserError("Add lines first"); if (Math.abs(d - cr) > 0.005) throw new UserError(`Entry isn't balanced: debit ${r2(d)} vs credit ${r2(cr)}`);
} });

/** Book a balanced, posted entry using account keys. */
export async function book(c: Ctx, date: string, ref: string, memo: string, lines: [string, number, number, number?, string?][], source = "") {
  const accts = await c.orm.rows("accounting.account");
  const mapped = lines.filter((l) => l[1] || l[2]).map(([key, debit, credit, partner, label]) => {
    const a = accts.find((x: Rec) => x.key === key); if (!a) throw new UserError(`Account '${key}' is missing from the chart of accounts`);
    return { account_id: a.id, debit: r2(debit), credit: r2(credit), partner_id: partner, label };
  });
  const e = await c.orm.create("accounting.entry", { date, ref, memo, source, lines: mapped }, true);
  await c.orm.write("accounting.entry", e.id, { state: "posted" }, true);
  return e;
}
const cost = async (c: Ctx, pid: number) => (await c.orm.get("products.product", pid, false).catch(() => null))?.cost || 0;

p.on("sales.invoice.action.post", async (c, r) => { await book(c, r.invoice_date || today(), r.number, `Invoice ${r.number}`, [["ar", r.amount_total, 0, r.partner_id], ["revenue", 0, r.amount_untaxed], ["tax_out", 0, r.amount_tax]], "sales.invoice"); });
p.on("sales.payment.created", async (c, r) => { await book(c, r.date || today(), `PAY-${r.id}`, "Customer payment", [["bank", r.amount, 0], ["ar", 0, r.amount, r.partner_id]], "sales.payment"); });
p.on("sales.order.action.deliver", async (c, r) => {
  let v = 0; for (const l of (r.lines || []) as Rec[]) v += (l.qty || 0) * (await cost(c, l.product_id));
  await book(c, today(), r.number, `Cost of goods delivered for ${r.number}`, [["cogs", v, 0], ["inventory", 0, v]], "sales.order");
});
p.on("purchase.bill.action.post", async (c, r) => { await book(c, r.bill_date || today(), r.number, `Vendor bill ${r.number}`, [["inventory", r.amount_untaxed, 0], ["tax_in", r.amount_tax, 0], ["ap", 0, r.amount_total, r.partner_id]], "purchase.bill"); });
p.on("purchase.payment.created", async (c, r) => { await book(c, r.date || today(), `SPAY-${r.id}`, "Supplier payment", [["ap", r.amount, 0, r.partner_id], ["bank", 0, r.amount]], "purchase.payment"); });

p.onInstall = async (c) => {
  for (const [code, name, type, key] of [["1000", "Bank", "asset", "bank"], ["1100", "Accounts receivable", "asset", "ar"], ["1200", "Inventory", "asset", "inventory"], ["1300", "GST input credit", "asset", "tax_in"], ["2000", "Accounts payable", "liability", "ap"], ["2100", "GST payable", "liability", "tax_out"], ["3000", "Owner's equity", "equity", "equity"], ["4000", "Sales revenue", "income", "revenue"], ["5000", "Cost of goods sold", "expense", "cogs"], ["6000", "Operating expenses", "expense", "expense"]])
    await c.orm.create("accounting.account", { code, name, type, key }, true);
};

async function balances(c: Ctx, upTo?: string) {
  const posted = new Map((await c.orm.rows("accounting.entry")).filter((e: Rec) => e.state === "posted" && (!upTo || e.date <= upTo)).map((e: Rec) => [e.id, e]));
  const accts = await c.orm.rows("accounting.account"); const out = new Map<number, { d: number; c: number }>(accts.map((a: Rec) => [a.id, { d: 0, c: 0 }]));
  for (const l of await c.orm.rows("accounting.entry.line")) if (posted.has(l.entry_id)) { const b = out.get(l.account_id)!; if (b) { b.d += l.debit || 0; b.c += l.credit || 0; } }
  return { accts, out };
}
const asOf = [F.date("date", "As of")];
p.report("trial_balance", "Trial balance", async (c, pr) => {
  const { accts, out } = await balances(c, pr.date);
  const rows: Rec[] = accts.map((a: Rec) => { const b = out.get(a.id)!; return { code: a.code, account: a.name, debit: r2(b.d), credit: r2(b.c) }; }).filter((r: Rec) => r.debit || r.credit);
  const t = { debit: r2(rows.reduce((a, r) => a + r.debit, 0)), credit: r2(rows.reduce((a, r) => a + r.credit, 0)) };
  return { columns: [{ key: "code", label: "Code" }, { key: "account", label: "Account" }, { key: "debit", label: "Debit", type: "money" }, { key: "credit", label: "Credit", type: "money" }], rows, totals: t, note: t.debit === t.credit ? "Books are balanced ✓" : "Books are out of balance" };
}, { params: asOf });
p.report("pnl", "Profit & loss", async (c, pr) => {
  const { accts, out } = await balances(c, pr.date);
  const rows: Rec[] = []; let inc = 0, exp = 0;
  for (const a of accts) { const b = out.get(a.id)!; if (a.type === "income") { const v = b.c - b.d; inc += v; rows.push({ line: a.name, amount: r2(v) }); } if (a.type === "expense") { const v = b.d - b.c; exp += v; rows.push({ line: a.name, amount: r2(-v) }); } }
  rows.push({ line: "Net profit", amount: r2(inc - exp), _strong: true });
  return { columns: [{ key: "line", label: "" }, { key: "amount", label: "Amount", type: "money" }], rows };
}, { params: asOf });
p.report("balance_sheet", "Balance sheet", async (c, pr) => {
  const { accts, out } = await balances(c, pr.date); const rows: Rec[] = []; let a1 = 0, l1 = 0, e1 = 0, profit = 0;
  for (const a of accts) { const b = out.get(a.id)!; if (a.type === "income") profit += b.c - b.d; if (a.type === "expense") profit -= b.d - b.c; }
  for (const a of accts) { const b = out.get(a.id)!; if (a.type === "asset") { a1 += b.d - b.c; rows.push({ line: a.name, amount: r2(b.d - b.c) }); } }
  rows.push({ line: "Total assets", amount: r2(a1), _strong: true });
  for (const a of accts) { const b = out.get(a.id)!; if (a.type === "liability") { l1 += b.c - b.d; rows.push({ line: a.name, amount: r2(b.c - b.d) }); } if (a.type === "equity") { e1 += b.c - b.d; rows.push({ line: a.name, amount: r2(b.c - b.d) }); } }
  rows.push({ line: "Retained profit", amount: r2(profit) }); rows.push({ line: "Total liabilities & equity", amount: r2(l1 + e1 + profit), _strong: true });
  return { columns: [{ key: "line", label: "" }, { key: "amount", label: "Amount", type: "money" }], rows };
}, { params: asOf });
p.dashboard("Finance", async (c) => {
  const { accts, out } = await balances(c); const bal = (k: string, side: "d" | "c") => { const a = accts.find((x: Rec) => x.key === k); const b = a && out.get(a.id); return b ? (side === "d" ? b.d - b.c : b.c - b.d) : 0; };
  let profit = 0; for (const a of accts) { const b = out.get(a.id)!; if (a.type === "income") profit += b.c - b.d; if (a.type === "expense") profit -= b.d - b.c; }
  return [{ label: "Bank balance", value: r2(bal("bank", "d")), fmt: "money" }, { label: "Receivable", value: r2(bal("ar", "d")), fmt: "money" }, { label: "Payable", value: r2(bal("ap", "c")), fmt: "money" }, { label: "Net profit", value: r2(profit), fmt: "money", tone: profit < 0 ? "bad" : "good" }];
});
p.menu("Accounting", [{ label: "Journal entries", model: "accounting.entry" }, { label: "Chart of accounts", model: "accounting.account" }, { label: "Trial balance", report: "accounting.trial_balance" }, { label: "Profit & loss", report: "accounting.pnl" }, { label: "Balance sheet", report: "accounting.balance_sheet" }], "📒");
export default p;
