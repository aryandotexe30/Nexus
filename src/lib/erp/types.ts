// TarasAI ERP — declarative plugin framework (TypeScript port of the Python engine).
export type FieldType = "char" | "text" | "int" | "float" | "money" | "date" | "datetime" | "bool" | "select" | "m2o" | "o2m";
export class UserError extends Error {}

export interface Field {
  type: FieldType; name: string; label: string;
  required?: boolean; readonly?: boolean; default?: any; options?: [string, string][];
  relation?: string; inverse?: string; help?: string; track?: boolean; compute?: boolean;
  domain?: any[]; unique?: boolean; hidden?: boolean; relatedDefault?: string; requires?: string;
}
type Opts = Partial<Omit<Field, "type" | "name" | "label">>;
const mk = (type: FieldType) => (name: string, label: string, o: Opts = {}): Field => ({ type, name, label, ...o });
export const F = {
  char: mk("char"), text: mk("text"), int: mk("int"), float: mk("float"), money: mk("money"),
  date: mk("date"), datetime: mk("datetime"), bool: mk("bool"),
  select: (name: string, label: string, options: [string, string][], o: Opts = {}): Field => ({ type: "select", name, label, options, ...o }),
  m2o: (name: string, label: string, relation: string, o: Opts = {}): Field => ({ type: "m2o", name, label, relation, ...o }),
  o2m: (name: string, label: string, relation: string, inverse: string, o: Opts = {}): Field => ({ type: "o2m", name, label, relation, inverse, ...o }),
};

export interface Env { ownerId: string; userId: string; userName: string; role: "user" | "manager" | "admin"; installed: Set<string>; }
export interface Rec { [k: string]: any }

export interface ActionDef {
  name: string; label: string; plugin?: string;
  states?: string[]; to?: string; role?: "user" | "manager" | "admin";
  params?: Field[]; style?: "primary" | "danger" | "default"; confirm?: string;
  handler?: (ctx: Ctx, rec: Rec, params: any) => Promise<any | void> | any | void;
}
export interface ModelDef {
  plugin: string; name: string; label: string; plural?: string; fields: Field[];
  nameField?: string; sequence?: string; listFields?: string[]; form?: { title: string; fields: string[] }[];
  stateField?: string; kanban?: { groupBy: string; fields?: string[]; sum?: string };
  filters?: { label: string; domain: any[] }[]; order?: string; searchFields?: string[];
  compute?: (ctx: Ctx, rec: Rec) => Promise<Record<string, any>> | Record<string, any>;
  editableStates?: string[]; parentField?: string; related?: { label: string; model: string; field: string }[];
  apiCreate?: boolean; deleteRole?: "user" | "manager" | "admin"; icon?: string;
  actions: ActionDef[];
  action(name: string, label: string, o?: Partial<ActionDef>): ModelDef;
}
export interface Ctx { env: Env; orm: any; emit: (event: string, rec: Rec, kw?: any) => Promise<void>; notify: (msg: string, link?: string) => Promise<void>; log: (model: string, id: number, body: string, kind?: string) => Promise<void>; setting: (k: string, d?: any) => any; }

export interface ReportCol { key: string; label: string; type?: string; link?: string }
export interface ReportOut { columns: ReportCol[]; rows: Rec[]; totals?: Rec; note?: string; actions?: { action: string; label: string; role?: string; confirm?: string }[]; chart?: { label: string; value: string } }
export interface ReportDef { name: string; label: string; description?: string; params?: Field[]; fn: (ctx: Ctx, params: any) => Promise<ReportOut> }
export interface Kpi { label: string; value: number; fmt?: "money"; link?: string; tone?: "bad" | "warn" | "good" }
export interface PluginDef {
  reports: ReportDef[]; dashboards: { title: string; fn: (ctx: Ctx) => Promise<Kpi[]> }[]; pluginActions: Record<string, { role?: string; fn: (ctx: Ctx, body: any) => Promise<any> }>;
  report(name: string, label: string, fn: ReportDef["fn"], o?: { description?: string; params?: Field[] }): void;
  dashboard(title: string, fn: (ctx: Ctx) => Promise<Kpi[]>): void;
  pluginAction(name: string, fn: (ctx: Ctx, body: any) => Promise<any>, role?: string): void;
  name: string; label: string; depends: string[]; category: string; icon: string; description: string; version: string; core: boolean;
  models: ModelDef[]; extensions: { model: string; fields: Field[]; actions: Omit<ActionDef, 'plugin'>[] }[]; menus: { label: string; icon: string; items: { label: string; model?: string; report?: string }[] }[];
  hooks: Record<string, ((ctx: Ctx, rec: Rec, kw: any) => Promise<void>)[]>;
  onInstall?: (ctx: Ctx) => Promise<void>;
  model(def: Omit<ModelDef, "plugin" | "actions" | "action">): ModelDef;
  extend(model: string, e: { fields?: Field[]; actions?: Omit<ActionDef, 'plugin'>[] }): void;
  on(event: string, fn: (ctx: Ctx, rec: Rec, kw: any) => Promise<void>): void;
  menu(label: string, items: { label: string; model?: string; report?: string }[], icon?: string): void;
}
export function definePlugin(p: Partial<PluginDef> & { name: string; label: string }): PluginDef {
  const plugin: PluginDef = {
    depends: [], category: "Operations", icon: "📦", description: "", version: "1.0", core: false,
    models: [], extensions: [], reports: [], dashboards: [], pluginActions: {}, menus: [], hooks: {}, ...p,
    model(def) {
      const m: ModelDef = {
        ...def, plugin: plugin.name, actions: [],
        action(name, label, o = {}) { m.actions.push({ name, label, plugin: plugin.name, ...o }); return m; },
      };
      plugin.models.push(m);
      return m;
    },
    report(name, label, fn, o = {}) { plugin.reports.push({ name, label, fn, ...o }); },
    dashboard(title, fn) { plugin.dashboards.push({ title, fn }); },
    pluginAction(name, fn, role) { plugin.pluginActions[name] = { fn, role }; },
    extend(model, e) { plugin.extensions.push({ model, fields: e.fields || [], actions: e.actions || [] }); },
    on(event, fn) { (plugin.hooks[event] ||= []).push(fn); },
    menu(label, items, icon = "📦") { plugin.menus.push({ label, icon, items }); },
  };
  return plugin;
}
