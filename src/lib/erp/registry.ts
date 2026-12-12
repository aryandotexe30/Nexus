import type { ModelDef, PluginDef } from "./types";
import base from "./plugins/base";
import contacts from "./plugins/contacts";
import products from "./plugins/products";

export const PLUGIN_LIST: PluginDef[] = [base, contacts, products];
export const PLUGINS: Record<string, PluginDef> = Object.fromEntries(PLUGIN_LIST.map((p) => [p.name, p]));
export const MODELS: Record<string, ModelDef> = {};
for (const p of PLUGIN_LIST) for (const m of p.models) MODELS[m.name] = m;

for (const p of PLUGIN_LIST) for (const d of p.depends) if (!PLUGINS[d]) throw new Error(`ERP plugin ${p.name} needs ${d}`);

export function installOrder(name: string, seen = new Set<string>()): string[] {
  if (seen.has(name)) return [];
  seen.add(name);
  const out: string[] = [];
  for (const d of PLUGINS[name].depends) out.push(...installOrder(d, seen));
  out.push(name);
  return out;
}
export const dependents = (name: string) => PLUGIN_LIST.filter((p) => p.depends.includes(name)).map((p) => p.name);
