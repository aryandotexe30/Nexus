import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import prisma from "@/lib/prisma";
import { MODELS, PLUGINS, PLUGIN_LIST, dependents, installOrder } from "@/lib/erp/registry";
import { makeCtx, modelMeta } from "@/lib/erp/orm";
import { Env, UserError } from "@/lib/erp/types";

export const dynamic = "force-dynamic";

async function getEnv(): Promise<Env> {
  const session: any = await getServerSession(authOptions);
  if (!session?.user?.id) throw Object.assign(new Error("Please sign in"), { status: 401 });
  const ownerId = session.user.id as string;
  let rows = await prisma.erpInstall.findMany({ where: { ownerId, active: true } });
  if (!rows.some((r) => r.plugin === "base")) {
    await prisma.erpInstall.upsert({ where: { ownerId_plugin: { ownerId, plugin: "base" } }, create: { ownerId, plugin: "base" }, update: { active: true } });
    rows = await prisma.erpInstall.findMany({ where: { ownerId, active: true } });
  }
  return { ownerId, userId: ownerId, userName: session.user.companyName || session.user.name || session.user.email || "You", role: "admin", installed: new Set(rows.map((r) => r.plugin)) };
}

async function install(env: Env, name: string) {
  const done: string[] = [];
  for (const n of installOrder(name)) {
    if (env.installed.has(n)) continue;
    await prisma.erpInstall.upsert({ where: { ownerId_plugin: { ownerId: env.ownerId, plugin: n } }, create: { ownerId: env.ownerId, plugin: n }, update: { active: true } });
    const first = (await prisma.erpRecord.count({ where: { ownerId: env.ownerId, model: { in: PLUGINS[n].models.map((m) => m.name) } } })) === 0;
    env.installed.add(n);
    if (first && PLUGINS[n].onInstall) await PLUGINS[n].onInstall!(makeCtx(env));
    done.push(n);
  }
  return done;
}

async function handle(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  try {
    const path = (await params).path;
    const method = req.method;
    const url = new URL(req.url);
    const env = await getEnv();
    const ctx = makeCtx(env);
    const orm = ctx.orm;
    const body = method === "GET" || method === "DELETE" ? {} : await req.json().catch(() => ({}));
    const J = (d: any, status = 200) => NextResponse.json(d, { status });

    if (path[0] === "meta") {
      const models: any = {};
      for (const m of Object.values(MODELS)) if (env.installed.has(m.plugin)) models[m.name] = modelMeta(m, env.installed);
      const menus = PLUGIN_LIST.filter((p) => env.installed.has(p.name)).flatMap((p) => p.menus.map((mn) => ({ ...mn, plugin: p.name })));
      const reports: any = {};
      for (const pl of PLUGIN_LIST) if (env.installed.has(pl.name) && pl.reports.length) reports[pl.name] = pl.reports.map((r) => ({ name: r.name, label: r.label, params: r.params || [] }));
      return J({ installed: [...env.installed], models, menus, reports, user: { id: env.userId, name: env.userName, role: env.role } });
    }
    if (path[0] === "reports" && path.length === 3) {
      const pl = PLUGINS[path[1]]; const rep = pl?.reports.find((r) => r.name === path[2]);
      if (!pl || !rep || !env.installed.has(pl.name)) throw new UserError("Report not available");
      const params = Object.fromEntries(url.searchParams.entries());
      return J({ title: rep.label, description: rep.description, ...(await rep.fn(ctx, params)) });
    }
    if (path[0] === "dashboard") {
      const out: any[] = [];
      for (const pl of PLUGIN_LIST) if (env.installed.has(pl.name)) for (const d of pl.dashboards) { try { out.push({ title: d.title, icon: pl.icon, kpis: await d.fn(ctx) }); } catch (e) { console.error("[erp dashboard]", pl.name, e); } }
      return J(out);
    }
    if (path[0] === "plugins" && path[2] === "action" && method === "POST") {
      const pl = PLUGINS[path[1]]; const act = pl?.pluginActions[path[3]];
      if (!pl || !act || !env.installed.has(pl.name)) throw new UserError("Unknown action");
      return J(await act.fn(ctx, body));
    }
    if (path[0] === "plugins") {
      if (path.length === 1) return J(PLUGIN_LIST.map((p) => ({ name: p.name, label: p.label, icon: p.icon, description: p.description, category: p.category, depends: p.depends, core: p.core, version: p.version, installed: env.installed.has(p.name), models: p.models.filter((m) => !m.parentField).map((m) => m.plural || m.label + "s") })));
      const name = path[1], act = path[2];
      if (!PLUGINS[name]) throw new UserError("Unknown app");
      if (act === "install") return J({ installed: await install(env, name) });
      if (act === "uninstall") {
        if (PLUGINS[name].core) throw new UserError("Core apps can't be uninstalled");
        const blockers = dependents(name).filter((d) => env.installed.has(d));
        if (blockers.length) throw new UserError(`Uninstall these first: ${blockers.map((b) => PLUGINS[b].label).join(", ")}`);
        await prisma.erpInstall.updateMany({ where: { ownerId: env.ownerId, plugin: name }, data: { active: false } });
        return J({ ok: true });
      }
    }
    if (path[0] === "m") {
      const model = path[1];
      if (path.length === 2 && method === "GET") {
        const dom = url.searchParams.get("domain");
        return J(await orm.search(model, { q: url.searchParams.get("q") || "", domain: dom ? JSON.parse(dom) : [], order: url.searchParams.get("order") || undefined, limit: Number(url.searchParams.get("limit")) || 80, offset: Number(url.searchParams.get("offset")) || 0 }));
      }
      if (path.length === 2 && method === "POST") return J(await orm.create(model, body), 201);
      if (path[2] === "names") {
        const dom = url.searchParams.get("domain");
        const { rows } = await orm.search(model, { q: url.searchParams.get("q") || "", domain: dom ? JSON.parse(dom) : [], limit: 500 });
        return J(rows.map((r: any) => ({ id: r.id, name: r._display })));
      }
      const id = Number(path[2]);
      const m = orm.M(model);
      if (path.length === 3) {
        if (method === "GET") {
          const r = await orm.get(model, id, url.searchParams.get("light") !== "1");
          const msgs = await prisma.erpMessage.findMany({ where: { ownerId: env.ownerId, model, resId: id }, orderBy: { id: "desc" }, take: 60 });
          return J({ ...r, _actions: orm.availableActions(m, r), _locked: orm.locked(m, r), _messages: msgs.map((x) => ({ ...x, created_at: x.createdAt, user_name: x.userName })), _attachments: [] });
        }
        if (method === "PUT") return J(await orm.write(model, id, body));
        if (method === "DELETE") { await orm.remove(model, id); return J({ ok: true }); }
      }
      if (path[3] === "action" && method === "POST") return J(await orm.doAction(model, id, path[4], body));
      if (path[3] === "messages" && method === "POST") {
        if (!String(body.body || "").trim()) throw new UserError("Write something first");
        await orm.get(model, id, false);
        await ctx.log(model, id, String(body.body).slice(0, 4000), "note");
        return J({ ok: true });
      }
    }
    return J({ error: "Not found" }, 404);
  } catch (e: any) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e?.status) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[erp]", e);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
