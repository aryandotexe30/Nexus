import prisma from "@/lib/prisma";
import { MODELS, PLUGINS } from "./registry";
import { Ctx, Env, Field, ModelDef, Rec, UserError } from "./types";

const RANK = { user: 1, manager: 2, admin: 3 } as const;
const today = (off = 0) => new Date(Date.now() + off * 864e5).toISOString().slice(0, 10);
const isoNow = () => new Date().toISOString().slice(0, 19);
const SKIP = new Set(["id", "_display"]);

export function visibleFields(m: ModelDef, installed: Set<string>) {
  return m.fields.filter((f) => !f.requires || installed.has(f.requires));
}
export function modelMeta(m: ModelDef, installed: Set<string>) {
  const fields = visibleFields(m, installed);
  const names = new Set(fields.map((f) => f.name));
  const stateF = m.stateField ? m.fields.find((f) => f.name === m.stateField) : undefined;
  return {
    name: m.name, label: m.label, plural: m.plural || m.label + "s", plugin: m.plugin, nameField: m.nameField || "name",
    sequence: m.sequence, icon: m.icon, fields: fields.map((f) => ({ ...f, default: typeof f.default === "function" ? null : f.default })),
    listFields: (m.listFields || fields.slice(0, 6).map((f) => f.name)).filter((n) => names.has(n)),
    form: (m.form || []).map((s) => ({ title: s.title, fields: s.fields.filter((n) => names.has(n)) })),
    stateField: m.stateField, states: stateF?.options, kanban: m.kanban, filters: m.filters || [],
    apiCreate: m.apiCreate !== false, editableStates: m.editableStates, parentField: m.parentField,
    actions: m.actions.filter((a) => installed.has(a.plugin!)).map((a) => ({ name: a.name, label: a.label, states: a.states, role: a.role, params: a.params || [], style: a.style, confirm: a.confirm })),
  };
}

export function makeCtx(env: Env, settings: Record<string, any> = {}): Ctx {
  const orm = new Orm(env, settings);
  return orm.ctx;
}

class Orm {
  ctx: Ctx;
  constructor(public env: Env, public settings: Record<string, any>) {
    this.ctx = {
      env, orm: this,
      emit: (e, r, kw = {}) => this.emit(e, r, kw),
      notify: async (msg, link) => { await prisma.notification.create({ data: { userId: env.ownerId, type: "ERP", title: "TarasAI ERP", message: msg, link: link || "/dashboard/erp" } }).catch(() => {}); },
      log: (model, id, body, kind = "system") => this.log(model, id, body, kind),
      setting: (k, d) => (this.settings[k] ?? d),
    };
  }
  M(name: string): ModelDef {
    const m = MODELS[name];
    if (!m || !this.env.installed.has(m.plugin)) throw new UserError(`'${name}' isn't available in this workspace`);
    return m;
  }
  async emit(event: string, rec: Rec, kw: any) {
    for (const p of Object.values(PLUGINS)) {
      if (!this.env.installed.has(p.name)) continue;
      for (const fn of [...(p.hooks[event] || []), ...(p.hooks["*"] || [])]) await fn(this.ctx, rec, { event, ...kw });
    }
  }
  async log(model: string, resId: number, body: string, kind = "system") {
    await prisma.erpMessage.create({ data: { ownerId: this.env.ownerId, model, resId, kind, body, userName: this.env.userName } });
  }
  async seq(code: string) {
    const r = await prisma.erpSequence.upsert({ where: { ownerId_code: { ownerId: this.env.ownerId, code } }, create: { ownerId: this.env.ownerId, code, next: 2 }, update: { next: { increment: 1 } } });
    const n = r.next - 1 || 1;
    return `${code}-${String(n).padStart(5, "0")}`;
  }
  rows(model: string): Promise<Rec[]> {
    return prisma.erpRecord.findMany({ where: { ownerId: this.env.ownerId, model }, orderBy: { id: "asc" } })
      .then((rs) => rs.map((r) => ({ ...(r.data as any), id: r.id, _created: r.createdAt })));
  }
  display(m: ModelDef, r: Rec) {
    if (m.name === "products.product") return `[${r.sku}] ${r.name}`;
    return String(r[m.nameField || "name"] ?? `#${r.id}`);
  }
  match(r: Rec, [f, op, v]: any[]) {
    const x = r[f];
    switch (op) {
      case "=": return x == v || (v === false && !x); case "!=": return x != v;
      case ">": return x > v; case ">=": return x >= v; case "<": return x < v; case "<=": return x <= v;
      case "like": return String(x ?? "").toLowerCase().includes(String(v).toLowerCase());
      case "in": return (v as any[]).includes(x); case "not in": return !(v as any[]).includes(x);
    }
    return true;
  }
  async decorate(m: ModelDef, rows: Rec[]) {
    const cache: Record<string, Record<number, string>> = {};
    for (const f of m.fields.filter((f) => f.type === "m2o")) {
      const ids = new Set(rows.map((r) => r[f.name]).filter(Boolean));
      if (!ids.size) continue;
      const rel = MODELS[f.relation!];
      if (!rel) continue;
      cache[f.relation!] ||= Object.fromEntries((await this.rows(f.relation!)).map((r) => [r.id, this.display(rel, r)]));
      for (const r of rows) if (r[f.name]) r[f.name + "__name"] = cache[f.relation!][r[f.name]];
    }
    for (const r of rows) r._display = this.display(m, r);
    return rows;
  }
  async search(model: string, o: { domain?: any[]; q?: string; order?: string; limit?: number; offset?: number } = {}) {
    const m = this.M(model);
    let rows = await this.rows(model);
    for (const d of o.domain || []) rows = rows.filter((r) => this.match(r, d));
    if (o.q) {
      const q = o.q.toLowerCase(), sf = m.searchFields || [m.nameField || "name"];
      rows = rows.filter((r) => sf.some((f) => String(r[f] ?? "").toLowerCase().includes(q)));
    }
    const [of, dir] = (o.order || m.order || "id desc").split(" ");
    rows.sort((a, b) => ((a[of] ?? "") > (b[of] ?? "") ? 1 : (a[of] ?? "") < (b[of] ?? "") ? -1 : 0) * (dir === "desc" ? -1 : 1));
    const total = rows.length;
    rows = rows.slice(o.offset || 0, (o.offset || 0) + (o.limit || 80));
    return { rows: await this.decorate(m, rows), total };
  }
  async get(model: string, id: number, lines = true): Promise<Rec> {
    const m = this.M(model);
    const rec = await prisma.erpRecord.findFirst({ where: { id, ownerId: this.env.ownerId, model } });
    if (!rec) throw new UserError(`${m.label} not found`);
    const r: Rec = { ...(rec.data as any), id: rec.id };
    await this.decorate(m, [r]);
    if (lines) for (const f of m.fields.filter((f) => f.type === "o2m")) {
      const child = this.M(f.relation!);
      r[f.name] = await this.decorate(child, (await this.rows(f.relation!)).filter((c) => c[f.inverse!] === id));
    }
    return r;
  }
  locked(m: ModelDef, r: Rec) { return !!(m.editableStates && m.stateField && !m.editableStates.includes(r[m.stateField])); }
  coerce(f: Field, v: any) {
    if (v === "" || v === undefined) v = null;
    if (v === null) return null;
    switch (f.type) {
      case "int": case "m2o": { const n = Number(v); if (!Number.isFinite(n)) throw new UserError(`${f.label}: not a number`); return Math.trunc(n); }
      case "float": case "money": { const n = Number(v); if (!Number.isFinite(n)) throw new UserError(`${f.label}: not a number`); return n; }
      case "bool": return v ? 1 : 0;
      case "select": if (Array.isArray(f.options) && !f.options.some(([k]) => k === v)) throw new UserError(`${f.label}: '${v}' isn't a valid choice`); return v;
      default: return String(v);
    }
  }
  async clean(m: ModelDef, vals: any, partial: boolean, system: boolean, old?: Rec) {
    const out: any = {};
    for (const f of visibleFields(m, this.env.installed)) {
      if (f.type === "o2m") continue;
      const settable = system || (!f.readonly && !f.compute);
      if (f.name in vals && settable) out[f.name] = this.coerce(f, vals[f.name]);
      else if (!partial && settable && f.default !== undefined) {
        const d = typeof f.default === "function" ? f.default(this.ctx) : f.default;
        out[f.name] = d === "today" ? today() : d === "now" ? isoNow() : d === "user" ? this.env.userName : d;
      } else if (!partial && f.name in vals === false && f.default !== undefined && !settable) out[f.name] = f.default;
      if (!partial && f.relatedDefault && out[f.name] == null) {
        const [link, attr] = f.relatedDefault.split(".");
        if (vals[link]) { const rel = await this.get(m.fields.find((x) => x.name === link)!.relation!, Number(vals[link]), false).catch(() => null); if (rel) out[f.name] = rel[attr]; }
      }
      if (f.type === "m2o" && out[f.name] != null) {
        const ok = await prisma.erpRecord.count({ where: { id: out[f.name], ownerId: this.env.ownerId, model: f.relation! } });
        if (!ok) throw new UserError(`${f.label}: record not found`);
      }
      if (f.required && !(m.sequence && f.name === (m.nameField || "name")) && !partial && (out[f.name] == null || out[f.name] === "") && !(f.name in out && f.readonly)) throw new UserError(`${f.label} is required`);
      if (f.required && partial && f.name in out && (out[f.name] == null || out[f.name] === "")) throw new UserError(`${f.label} is required`);
      if (f.unique && out[f.name] != null) {
        const dup = (await this.rows(m.name)).find((r) => r[f.name] === out[f.name] && r.id !== old?.id);
        if (dup) throw new UserError(`${f.label} '${out[f.name]}' already exists`);
      }
    }
    return out;
  }
  async syncLines(m: ModelDef, parentId: number, vals: any, system: boolean) {
    for (const f of m.fields.filter((f) => f.type === "o2m" && f.name in vals && (system || !f.readonly))) {
      const keep = new Set<number>();
      const existing = (await this.rows(f.relation!)).filter((c) => c[f.inverse!] === parentId);
      for (const line of vals[f.name] as any[]) {
        if (line.id && existing.some((e) => e.id === Number(line.id))) { await this.write(f.relation!, Number(line.id), line, system, true); keep.add(Number(line.id)); }
        else { const c = await this.create(f.relation!, { ...line, [f.inverse!]: parentId }, system, true); keep.add(c.id); }
      }
      for (const e of existing) if (!keep.has(e.id)) await prisma.erpRecord.delete({ where: { id: e.id } });
    }
  }
  async recompute(m: ModelDef, id: number) {
    if (!m.compute) return;
    const row = await prisma.erpRecord.findFirst({ where: { id, ownerId: this.env.ownerId } });
    if (!row) return;
    const r = await this.get(m.name, id);
    const extra = await m.compute(this.ctx, r);
    await prisma.erpRecord.update({ where: { id }, data: { data: { ...(row.data as any), ...extra } } });
  }
  async create(model: string, vals: any, system = false, child = false): Promise<Rec> {
    const m = this.M(model);
    if (!system && !child && m.apiCreate === false) throw new UserError(`${m.label} can't be created directly`);
    const data = await this.clean(m, vals, false, system);
    if (m.sequence) data[m.nameField || "name"] = await this.seq(m.sequence);
    if (m.parentField && vals[m.parentField]) data[m.parentField] = Number(vals[m.parentField]);
    const row = await prisma.erpRecord.create({ data: { ownerId: this.env.ownerId, model, data, createdBy: this.env.userId } });
    await this.syncLines(m, row.id, vals, system);
    await this.recompute(m, row.id);
    if (m.parentField && data[m.parentField]) { const pm = Object.values(MODELS).find((x) => x.fields.some((f) => f.type === "o2m" && f.relation === m.name)); if (pm) await this.recompute(pm, data[m.parentField]); }
    const rec = await this.get(model, row.id);
    if (!m.parentField) { await this.log(model, row.id, `${m.label} created`); await this.emit(`${model}.created`, rec, {}); }
    return rec;
  }
  async write(model: string, id: number, vals: any, system = false, child = false): Promise<Rec> {
    const m = this.M(model);
    const cur = await this.get(model, id, false);
    if (!system && !child && this.locked(m, cur)) throw new UserError(`This ${m.label.toLowerCase()} is ${cur[m.stateField!]} and can't be edited`);
    const data = await this.clean(m, vals, true, system, cur);
    const row = await prisma.erpRecord.findFirst({ where: { id, ownerId: this.env.ownerId } });
    const { id: _i, _display, _created, ...plain } = cur as any;
    const stored = { ...(row!.data as any) };
    await prisma.erpRecord.update({ where: { id }, data: { data: { ...stored, ...data } } });
    await this.syncLines(m, id, vals, system);
    await this.recompute(m, id);
    const parentLink = m.parentField && (data[m.parentField] ?? cur[m.parentField]);
    if (parentLink) { const pm = Object.values(MODELS).find((x) => x.fields.some((f) => f.type === "o2m" && f.relation === m.name)); if (pm) await this.recompute(pm, parentLink); }
    const rec = await this.get(model, id);
    const changes: any = {};
    for (const k of Object.keys(data)) if (data[k] !== cur[k]) changes[k] = [cur[k], data[k]];
    for (const [k, [a, b]] of Object.entries<any>(changes)) { const f = m.fields.find((x) => x.name === k); if (f?.track) await this.log(model, id, `${f.label}: ${a ?? "—"} → ${b ?? "—"}`); }
    if (Object.keys(changes).length && !m.parentField) await this.emit(`${model}.updated`, rec, { changes });
    return rec;
  }
  async remove(model: string, id: number) {
    const m = this.M(model);
    const r = await this.get(model, id, false);
    if (RANK[this.env.role] < RANK[m.deleteRole || "manager"]) throw new UserError(`Only ${m.deleteRole || "manager"}s can delete ${m.plural || m.label + "s"}`);
    if (this.locked(m, r)) throw new UserError(`This ${m.label.toLowerCase()} is ${r[m.stateField!]} and can't be deleted`);
    for (const f of m.fields.filter((f) => f.type === "o2m")) {
      const kids = (await this.rows(f.relation!)).filter((c) => c[f.inverse!] === id);
      await prisma.erpRecord.deleteMany({ where: { id: { in: kids.map((k) => k.id) }, ownerId: this.env.ownerId } });
    }
    await prisma.erpRecord.delete({ where: { id } });
    await prisma.erpMessage.deleteMany({ where: { ownerId: this.env.ownerId, model, resId: id } });
    await this.emit(`${model}.deleted`, r, {});
  }
  availableActions(m: ModelDef, r: Rec) {
    return m.actions.filter((a) => this.env.installed.has(a.plugin!) && (!a.states || a.states.includes(r[m.stateField!])) && RANK[this.env.role] >= RANK[a.role || "user"])
      .map((a) => ({ name: a.name, label: a.label, params: a.params || [], style: a.style, confirm: a.confirm }));
  }
  async doAction(model: string, id: number, name: string, params: any = {}) {
    const m = this.M(model);
    const a = m.actions.find((x) => x.name === name && this.env.installed.has(x.plugin!));
    if (!a) throw new UserError(`Unknown action '${name}'`);
    let r = await this.get(model, id);
    if (a.states && !a.states.includes(r[m.stateField!])) throw new UserError(`'${a.label}' isn't available while ${r[m.stateField!]}`);
    if (RANK[this.env.role] < RANK[a.role || "user"]) throw new UserError(`Only ${a.role}s can '${a.label}'`);
    const p: any = {};
    for (const f of a.params || []) { const v = this.coerce(f, params[f.name] ?? f.default); if (f.required && v == null) throw new UserError(`${f.label} is required`); p[f.name] = v; }
    const before = r[m.stateField!];
    const res = (await a.handler?.(this.ctx, r, p)) || {};
    r = await this.get(model, id);
    if (a.to && r[m.stateField!] === before) r = await this.write(model, id, { [m.stateField!]: a.to }, true);
    await this.log(model, id, `${a.label}${before !== r[m.stateField!] ? `: ${before} → ${r[m.stateField!]}` : ""}${res.message ? ` — ${res.message}` : ""}`, "action");
    await this.emit(`${model}.action.${name}`, r, { params: p });
    return { record: r, message: res.message, open: res.open };
  }
}
