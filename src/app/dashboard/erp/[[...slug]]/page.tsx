"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";

type Any = any;
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(new Date(d).getTime() + n * 864e5).toISOString().slice(0, 10);
const subst = (v: Any) => (v === "$today" ? today() : typeof v === "string" && /^\$today[+-]\d+$/.test(v) ? addDays(today(), Number(v.slice(6))) : v === "$month" ? today().slice(0, 8) + "01" : v);

async function api(path: string, method = "GET", body?: Any) {
  const res = await fetch("/api/erp/" + path, { method, headers: { "Content-Type": "application/json" }, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
const fmtMoney = (v: number) => Number(v).toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const fmt = (f: Any, v: Any, rec: Any) => {
  if (f.type === "bool") return v ? "✓" : "—";
  if (v == null || v === "") return "—";
  if (f.type === "money") return fmtMoney(v);
  if (f.type === "float") return Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (f.type === "select") return f.options?.find((o: Any) => o[0] === v)?.[1] ?? v;
  if (f.type === "m2o") return rec[f.name + "__name"] ?? `#${v}`;
  return String(v);
};
const TONE: Record<string, string> = { done: "bg-emerald-100 text-emerald-700", open: "bg-blue-100 text-blue-700", draft: "bg-slate-100 text-slate-600", cancelled: "bg-red-100 text-red-700" };
const inputCls = "w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm";
const btn = "rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50";
const btnPrimary = "rounded-lg bg-blue-600 text-white px-3 py-1.5 text-sm font-medium hover:bg-blue-700 disabled:opacity-50";

function Toast({ t }: { t: { msg: string; err?: boolean } | null }) {
  return t ? <div className={`fixed bottom-6 right-6 z-[90] max-w-sm rounded-xl px-4 py-3 text-sm text-white shadow-xl ${t.err ? "bg-red-600" : "bg-slate-900"}`}>{t.msg}</div> : null;
}

function Input({ f, value, onChange, names }: { f: Any; value: Any; onChange: (v: Any) => void; names?: Any[] }) {
  if (f.type === "text") return <textarea className={inputCls} rows={3} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
  if (f.type === "bool") return <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked ? 1 : 0)} />;
  if (f.type === "select") return <select className={inputCls} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>{!f.required && <option value="" />}{f.options.map((o: Any) => <option key={o[0]} value={o[0]}>{o[1]}</option>)}</select>;
  if (f.type === "m2o") return <select className={inputCls} value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}><option value="" />{(names || []).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</select>;
  const type = ["int", "float", "money"].includes(f.type) ? "number" : f.type === "date" ? "date" : f.type === "datetime" ? "datetime-local" : "text";
  return <input className={inputCls} type={type} step="any" value={value ?? ""} onChange={(e) => onChange(type === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value || null)} />;
}

function useNames(meta: Any, fields: Any[]) {
  const [names, setNames] = useState<Record<string, Any[]>>({});
  useEffect(() => {
    fields.filter((f) => f.type === "m2o").forEach((f) => {
      const dom = encodeURIComponent(JSON.stringify((f.domain || []).map(([a, o, v]: Any) => [a, o, subst(v)])));
      api(`m/${f.relation}/names?domain=${dom}`).then((n) => setNames((p) => ({ ...p, [f.name]: n }))).catch(() => {});
    });
  }, [fields]);
  return names;
}

function ParamDialog({ action, onRun, onClose }: { action: Any; onRun: (p: Any) => Promise<void>; onClose: () => void }) {
  const [vals, setVals] = useState<Any>(Object.fromEntries(action.params.map((p: Any) => [p.name, p.default ?? null])));
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const names = useNames(null, action.params);
  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/50 grid place-items-start justify-center pt-[10vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-[min(520px,94vw)] rounded-2xl bg-white dark:bg-slate-900 p-6 shadow-2xl">
        <h2 className="text-lg font-bold mb-3">{action.label}</h2>
        {action.confirm && <p className="text-sm mb-3 text-slate-600 dark:text-slate-300">{action.confirm}</p>}
        {action.params.map((p: Any) => <div key={p.name} className="mb-3"><label className="text-xs font-medium text-slate-500">{p.label}{p.required && " *"}</label><Input f={p} value={vals[p.name]} names={names[p.name]} onChange={(v) => setVals({ ...vals, [p.name]: v })} /></div>)}
        {err && <div className="mb-3 rounded-lg bg-red-50 text-red-700 text-sm p-2">{err}</div>}
        <div className="flex justify-end gap-2"><button className={btn} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} disabled={busy} onClick={async () => { setBusy(true); try { await onRun(vals); onClose(); } catch (e: Any) { setErr(e.message); setBusy(false); } }}>{action.label}</button></div>
      </div>
    </div>
  );
}

function ListView({ meta, model, toast }: { meta: Any; model: string; toast: (m: string, e?: boolean) => void }) {
  const m = meta.models[model]; const router = useRouter();
  const [rows, setRows] = useState<Any[]>([]); const [total, setTotal] = useState(0); const [q, setQ] = useState(""); const [filter, setFilter] = useState<number | null>(null);
  const [kanban, setKanban] = useState(false);
  const load = useCallback(() => {
    const domain = filter != null ? m.filters[filter].domain.map(([a, o, v]: Any) => [a, o, subst(v)]) : [];
    api(`m/${model}?q=${encodeURIComponent(q)}&domain=${encodeURIComponent(JSON.stringify(domain))}&limit=${m.kanban ? 500 : 80}`).then((r) => { setRows(r.rows); setTotal(r.total); }).catch((e) => toast(e.message, true));
  }, [model, q, filter, m, toast]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  const cols = m.listFields.map((n: string) => m.fields.find((f: Any) => f.name === n)).filter(Boolean);
  const gf = m.kanban && m.fields.find((f: Any) => f.name === m.kanban.groupBy);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <h1 className="text-2xl font-bold mr-auto">{m.plural}</h1>
        {m.kanban && <button className={btn} onClick={() => setKanban(!kanban)}>{kanban ? "☰ List" : "▦ Kanban"}</button>}
        {m.apiCreate && <Link href={`/dashboard/erp/m/${model}/new`} className={btnPrimary}>+ New</Link>}
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input className={inputCls + " !w-64"} placeholder={`Search ${m.plural.toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} />
        {m.filters.map((f: Any, i: number) => <button key={i} onClick={() => setFilter(filter === i ? null : i)} className={`rounded-full border px-3 py-1 text-xs ${filter === i ? "bg-blue-50 border-blue-500 text-blue-700" : "border-slate-200"}`}>{f.label}</button>)}
        <span className="text-xs text-slate-400">{total} record{total === 1 ? "" : "s"}</span>
      </div>
      {kanban && gf ? (
        <div className="grid auto-cols-[260px] grid-flow-col gap-3 overflow-x-auto pb-2">
          {gf.options.map(([k, l]: Any) => (
            <div key={k} className="rounded-xl bg-slate-100 dark:bg-slate-800/60 p-3 min-h-[300px]"
              onDragOver={(e) => e.preventDefault()}
              onDrop={async (e) => { const id = e.dataTransfer.getData("id"); try { await api(`m/${model}/${id}`, "PUT", { [gf.name]: k }); load(); } catch (err: Any) { toast(err.message, true); } }}>
              <div className="text-sm font-semibold mb-2">{l} <span className="text-slate-400">{rows.filter((r) => r[gf.name] === k).length}</span></div>
              {rows.filter((r) => r[gf.name] === k).map((r) => <div key={r.id} draggable onDragStart={(e) => e.dataTransfer.setData("id", String(r.id))} onClick={() => router.push(`/dashboard/erp/m/${model}/${r.id}`)} className="mb-2 cursor-pointer rounded-lg border border-slate-200 bg-white dark:bg-slate-900 p-3 text-sm shadow-sm"><b>{r._display}</b></div>)}
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60">
          <table className="w-full text-sm"><thead><tr className="text-left text-xs text-slate-500">{cols.map((f: Any) => <th key={f.name} className="px-4 py-3 font-medium">{f.label}</th>)}</tr></thead>
            <tbody>{rows.map((r) => <tr key={r.id} onClick={() => router.push(`/dashboard/erp/m/${model}/${r.id}`)} className="cursor-pointer border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50">
              {cols.map((f: Any, i: number) => <td key={f.name} className="px-4 py-2.5">{f.name === m.stateField ? <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[r[f.name]] || "bg-amber-100 text-amber-700"}`}>{fmt(f, r[f.name], r)}</span> : i === 0 ? <b>{fmt(f, r[f.name], r)}</b> : fmt(f, r[f.name], r)}</td>)}</tr>)}
              {!rows.length && <tr><td colSpan={cols.length} className="px-4 py-10 text-center text-slate-400">Nothing here yet.</td></tr>}</tbody></table>
        </div>
      )}
    </div>
  );
}

function FormView({ meta, model, id, toast }: { meta: Any; model: string; id: string; toast: (m: string, e?: boolean) => void }) {
  const m = meta.models[model]; const router = useRouter(); const isNew = id === "new";
  const [rec, setRec] = useState<Any>(null); const [vals, setVals] = useState<Any>({}); const [dialog, setDialog] = useState<Any>(null); const [note, setNote] = useState("");
  const load = useCallback(() => {
    if (isNew) { const d: Any = {}; m.fields.forEach((f: Any) => { if (f.default != null) d[f.name] = f.default === "today" ? today() : f.default; }); setRec({}); setVals(d); return; }
    api(`m/${model}/${id}`).then((r) => { setRec(r); setVals({}); }).catch((e) => toast(e.message, true));
  }, [model, id, isNew, m, toast]);
  useEffect(load, [load]);
  const names = useNames(meta, m.fields);
  const locked = rec?._locked;
  const sections = useMemo(() => {
    const placed = new Set(m.form.flatMap((s: Any) => s.fields));
    const rest = m.fields.filter((f: Any) => !placed.has(f.name) && f.type !== "o2m" && !f.hidden && f.name !== m.parentField).map((f: Any) => f.name);
    return [...m.form.filter((s: Any) => s.fields.length), ...(rest.length ? [{ title: "Other", fields: rest }] : [])];
  }, [m]);
  if (!rec) return <p className="text-slate-400">Loading…</p>;
  const cur = (f: Any) => (f.name in vals ? vals[f.name] : rec[f.name]);
  const save = async () => {
    try {
      if (isNew) { const r = await api(`m/${model}`, "POST", vals); toast(`${m.label} created`); router.push(`/dashboard/erp/m/${model}/${r.id}`); }
      else { await api(`m/${model}/${id}`, "PUT", vals); toast("Saved"); load(); }
    } catch (e: Any) { toast(e.message, true); }
  };
  const run = (a: Any) => async (params: Any) => {
    if (Object.keys(vals).length && !locked) await api(`m/${model}/${id}`, "PUT", vals);
    const r = await api(`m/${model}/${id}/action/${a.name}`, "POST", params);
    toast(r.message || `${a.label} ✓`); if (r.open) router.push(`/dashboard/erp/m/${r.open.model}/${r.open.id}`); else load();
  };
  const idx = m.states?.findIndex(([k]: Any) => k === rec[m.stateField]);
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <div>
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <div className="mr-auto"><Link href={`/dashboard/erp/m/${model}`} className="text-xs text-slate-400">{m.plural}</Link><h1 className="text-2xl font-bold">{isNew ? `New ${m.label.toLowerCase()}` : rec._display}</h1></div>
          {!locked && <button className={isNew ? btnPrimary : btn} onClick={save}>{isNew ? "Create" : "Save"}</button>}
          {(rec._actions || []).map((a: Any) => <button key={a.name} className={a.style === "primary" ? btnPrimary : btn} onClick={() => (a.params.length || a.confirm ? setDialog(a) : run(a)({}).catch((e) => toast(e.message, true)))}>{a.label}</button>)}
          {!isNew && !locked && <button className={btn + " text-red-600"} onClick={async () => { if (!confirm("Delete this record?")) return; try { await api(`m/${model}/${id}`, "DELETE"); router.push(`/dashboard/erp/m/${model}`); } catch (e: Any) { toast(e.message, true); } }}>🗑</button>}
        </div>
        {m.states && !isNew && <div className="mb-4 flex flex-wrap gap-1">{m.states.map(([k, l]: Any, i: number) => <span key={k} className={`rounded-full px-3 py-1 text-xs font-semibold ${i === idx ? "bg-blue-600 text-white" : i < idx ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-400"}`}>{l}</span>)}</div>}
        {locked && <div className="mb-4 rounded-lg bg-amber-50 text-amber-700 text-sm px-3 py-2">🔒 This record can no longer be edited. Use the buttons above to move it on.</div>}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 p-5 space-y-6">
          {sections.map((s: Any) => <div key={s.title}><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-3">{s.title}</h3>
            <div className="grid gap-4 sm:grid-cols-2">{s.fields.map((n: string) => { const f = m.fields.find((x: Any) => x.name === n); if (!f) return null; const ed = !locked && !f.readonly && !f.compute;
              return <div key={n} className={f.type === "text" ? "sm:col-span-2" : ""}><label className="text-xs font-medium text-slate-500">{f.label}{f.required && ed && " *"}</label>
                {ed ? <Input f={f} value={cur(f)} names={names[n]} onChange={(v) => setVals({ ...vals, [n]: v })} /> : <div className="py-2 text-sm border-b border-dashed border-slate-200">{fmt(f, rec[n], rec)}</div>}</div>; })}</div></div>)}
        </div>
      </div>
      <div>{!isNew && <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 p-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">Notes & history</h3>
        <textarea className={inputCls} rows={2} placeholder="Add a note…" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className={btn + " mt-2"} onClick={async () => { try { await api(`m/${model}/${id}/messages`, "POST", { body: note }); setNote(""); load(); } catch (e: Any) { toast(e.message, true); } }}>Add note</button>
        <div className="mt-3 space-y-2">{(rec._messages || []).map((x: Any) => <div key={x.id} className="border-t border-slate-100 pt-2 text-sm"><span className="whitespace-pre-wrap">{x.kind === "action" ? "⚡ " : x.kind === "note" ? "💬 " : ""}{x.body}</span><div className="text-[11px] text-slate-400">{x.user_name} · {new Date(x.created_at).toLocaleString()}</div></div>)}</div></div>}</div>
      {dialog && <ParamDialog action={dialog} onClose={() => setDialog(null)} onRun={run(dialog)} />}
    </div>
  );
}

function ReportView({ meta, plugin, name, toast }: { meta: Any; plugin: string; name: string; toast: (m: string, e?: boolean) => void }) {
  const def = (meta.reports[plugin] || []).find((r: Any) => r.name === name);
  const [params, setParams] = useState<Any>({}); const [data, setData] = useState<Any>(null); const [dialog, setDialog] = useState<Any>(null);
  const load = useCallback((p: Any) => { setData(null); api(`reports/${plugin}/${name}?${new URLSearchParams(Object.entries(p).filter(([, v]) => v != null && v !== "") as Any).toString()}`).then(setData).catch((e) => toast(e.message, true)); }, [plugin, name, toast]);
  useEffect(() => { const d: Any = {}; (def?.params || []).forEach((p: Any) => { if (p.default != null) d[p.name] = p.default; }); setParams(d); load(d); }, [def, load]);
  if (!def) return <p>Report not available.</p>;
  const money = (c: Any, v: Any) => (v == null ? "" : c.type === "money" ? fmtMoney(v) : c.type === "number" ? Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 }) : c.type === "badge" ? <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${/late|fail|out/i.test(String(v)) ? "bg-red-100 text-red-700" : /order_now|mto/i.test(String(v)) ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-700"}`}>{String(v)}</span> : String(v));
  const max = data?.chart ? Math.max(1, ...data.rows.map((r: Any) => Math.abs(r[data.chart.value] || 0))) : 1;
  return (<div><h1 className="text-2xl font-bold mb-1">{def.label}</h1>{data?.description && <p className="text-sm text-slate-500 mb-3">{data.description}</p>}
    {def.params.length > 0 && <div className="mb-4 flex flex-wrap items-end gap-3">{def.params.map((p: Any) => <div key={p.name}><label className="text-xs text-slate-500">{p.label}</label><Input f={p} value={params[p.name]} onChange={(v) => setParams({ ...params, [p.name]: v })} /></div>)}<button className={btn} onClick={() => load(params)}>Run</button></div>}
    {data?.note && <div className="mb-3 rounded-lg bg-blue-50 text-blue-800 text-sm px-3 py-2">{data.note}</div>}
    {(data?.actions || []).length > 0 && <div className="mb-3 flex gap-2">{data.actions.map((a: Any) => <button key={a.action} className={btnPrimary} onClick={() => setDialog(a)}>{a.label}</button>)}</div>}
    {data?.chart && <div className="mb-4 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">{data.rows.slice(0, 15).map((r: Any, i: number) => <div key={i} className="grid grid-cols-[180px_1fr_110px] items-center gap-3 text-sm"><span className="truncate">{r[data.chart.label]}</span><div className="h-4 rounded bg-slate-100"><div className="h-4 rounded bg-blue-500" style={{ width: `${(Math.abs(r[data.chart.value] || 0) / max) * 100}%` }} /></div><span className="text-right">{fmtMoney(r[data.chart.value] || 0)}</span></div>)}</div>}
    <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60">{!data ? <p className="p-6 text-slate-400">Loading…</p> : <table className="w-full text-sm"><thead><tr className="text-left text-xs text-slate-500">{data.columns.map((c: Any) => <th key={c.key} className="px-4 py-3 font-medium">{c.label}</th>)}</tr></thead>
      <tbody>{data.rows.map((r: Any, i: number) => <tr key={i} className={`border-t border-slate-100 dark:border-slate-800 ${r._strong ? "font-bold" : ""}`}>{data.columns.map((c: Any) => <td key={c.key} className={`px-4 py-2.5 ${["money", "number"].includes(c.type) ? "text-right tabular-nums" : ""}`}>{c.link && r.id ? <Link className="text-blue-600" href={`/dashboard/erp/m/${c.link}/${r.id}`}>{money(c, r[c.key])}</Link> : money(c, r[c.key])}</td>)}</tr>)}
        {!data.rows.length && <tr><td colSpan={data.columns.length} className="px-4 py-10 text-center text-slate-400">No data yet.</td></tr>}</tbody>
      {data.totals && <tfoot><tr className="border-t-2 font-bold">{data.columns.map((c: Any, i: number) => <td key={c.key} className="px-4 py-2.5 text-right">{c.key in data.totals ? money(c, data.totals[c.key]) : i === 0 ? "Total" : ""}</td>)}</tr></tfoot>}</table>}</div>
    {dialog && <ParamDialog action={{ label: dialog.label, confirm: dialog.confirm, params: [] }} onClose={() => setDialog(null)} onRun={async () => { const r = await api(`plugins/${plugin}/action/${dialog.action}`, "POST", params); toast(r.message || "Done"); load(params); }} />}
  </div>);
}

function Dashboard({ meta }: { meta: Any }) {
  const [w, setW] = useState<Any[]>([]);
  useEffect(() => { api("dashboard").then(setW).catch(() => {}); }, [meta]);
  const toneCls: Any = { bad: "text-red-600", warn: "text-amber-600", good: "text-emerald-600" };
  return <div className="space-y-4 mb-8">{w.map((x) => <div key={x.title} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 p-4"><h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-3">{x.icon} {x.title}</h3>
    <div className="grid gap-3 grid-cols-2 md:grid-cols-4">{x.kpis.map((k: Any) => { const inner = <><div className="text-xs text-slate-500">{k.label}</div><div className={`text-xl font-bold tabular-nums ${k.value && k.tone ? toneCls[k.tone] : ""}`}>{k.fmt === "money" ? fmtMoney(k.value) : Number(k.value).toLocaleString()}</div></>; return k.link ? <Link key={k.label} href={k.link} className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 hover:ring-1 ring-blue-400">{inner}</Link> : <div key={k.label} className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">{inner}</div>; })}</div></div>)}</div>;
}

function AppsView({ toast, onChange }: { toast: (m: string, e?: boolean) => void; onChange: () => void }) {
  const [apps, setApps] = useState<Any[]>([]);
  const load = () => api("plugins").then(setApps).catch((e) => toast(e.message, true));
  useEffect(() => { load(); }, []);
  const act = async (n: string, what: string) => { try { await api(`plugins/${n}/${what}`, "POST"); toast(what === "install" ? "Installed" : "Uninstalled"); load(); onChange(); } catch (e: Any) { toast(e.message, true); } };
  return (<div><h1 className="text-2xl font-bold mb-1">ERP Apps</h1><p className="text-sm text-slate-500 mb-5">Install only the parts of the ERP your company needs.</p>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{apps.map((a) => <div key={a.name} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 p-5 flex flex-col gap-2">
      <div className="text-3xl">{a.icon}</div><h2 className="font-bold">{a.label}</h2><p className="text-sm text-slate-500">{a.description}</p>
      {a.depends.length > 0 && <p className="text-xs text-slate-400">Requires: {a.depends.join(", ")}</p>}
      <div className="mt-auto pt-2 flex items-center justify-between">{a.installed ? <span className="text-xs font-semibold text-emerald-600">Installed</span> : <span className="text-xs text-slate-400">Not installed</span>}
        {!a.core && (a.installed ? <button className={btn + " text-red-600"} onClick={() => act(a.name, "uninstall")}>Uninstall</button> : <button className={btnPrimary} onClick={() => act(a.name, "install")}>Install</button>)}</div></div>)}</div></div>);
}

export default function ErpPage() {
  const slug: string[] = (useParams() as Any).slug || [];
  const [meta, setMeta] = useState<Any>(null); const [t, setT] = useState<Any>(null);
  const toast = useCallback((msg: string, err?: boolean) => { setT({ msg, err }); setTimeout(() => setT(null), err ? 6000 : 3500); }, []);
  const loadMeta = useCallback(() => { api("meta").then(setMeta).catch((e) => toast(e.message, true)); }, [toast]);
  useEffect(loadMeta, [loadMeta]);
  if (!meta) return <div className="p-8 text-slate-400">Loading ERP…<Toast t={t} /></div>;
  let view: React.ReactNode;
  if (slug[0] === "apps") view = <AppsView toast={toast} onChange={loadMeta} />;
  else if (slug[0] === "m" && slug[2]) view = <FormView key={slug[1] + slug[2]} meta={meta} model={slug[1]} id={slug[2]} toast={toast} />;
  else if (slug[0] === "m") view = meta.models[slug[1]] ? <ListView key={slug[1]} meta={meta} model={slug[1]} toast={toast} /> : <p>This screen belongs to an app that isn't installed.</p>;
  else if (slug[0] === "r" && slug[2]) view = <ReportView key={slug[1] + slug[2]} meta={meta} plugin={slug[1]} name={slug[2]} toast={toast} />;
  else view = <div><h1 className="text-2xl font-bold mb-1">TarasAI ERP</h1><p className="text-sm text-slate-500 mb-5">Your company at a glance.</p><Dashboard meta={meta} />
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{meta.menus.flatMap((g: Any) => g.items.filter((i: Any) => i.model).map((i: Any) => <Link key={i.model} href={`/dashboard/erp/m/${i.model}`} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 p-5 hover:border-blue-500"><div className="text-2xl">{g.icon}</div><b>{i.label}</b><div className="text-xs text-slate-400">{g.label}</div></Link>))}</div></div>;
  return (
    <div className="flex gap-6 p-6 md:p-8">
      <nav className="hidden lg:block w-52 shrink-0 text-sm">
        <Link href="/dashboard/erp" className="block px-3 py-1.5 font-semibold">ERP home</Link>
        {meta.menus.map((g: Any) => <div key={g.plugin + g.label} className="mt-3"><div className="px-3 text-xs font-semibold uppercase tracking-wide text-slate-400">{g.icon} {g.label}</div>
          {g.items.map((i: Any) => <Link key={i.model || i.report} href={i.model ? `/dashboard/erp/m/${i.model}` : `/dashboard/erp/r/${i.report.replace(".", "/")}`} className={`block rounded-lg px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 ${(i.model && slug[1] === i.model) || (i.report && slug[0] === "r" && i.report === slug[1] + "." + slug[2]) ? "bg-slate-100 dark:bg-slate-800 font-semibold" : ""}`}>{i.label}</Link>)}</div>)}
        <Link href="/dashboard/erp/apps" className="mt-4 block rounded-lg px-3 py-1.5 border border-dashed border-slate-300">🧩 Apps</Link>
      </nav>
      <div className="min-w-0 flex-1">{view}</div><Toast t={t} />
    </div>
  );
}
