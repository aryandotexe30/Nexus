import { Ctx, definePlugin, F } from "../types";

const p = definePlugin({ name: "base", label: "Core", icon: "⚙️", core: true, category: "Core", description: "To-dos, notes, history and notifications for every record." });

p.model({
  name: "base.task", label: "To-do", plural: "To-dos", nameField: "title", icon: "✅", stateField: "state",
  fields: [
    F.char("title", "Task", { required: true }),
    F.select("priority", "Priority", [["low", "Low"], ["normal", "Normal"], ["high", "High"]], { default: "normal" }),
    F.date("due_date", "Due date"),
    F.select("state", "Status", [["open", "Open"], ["done", "Done"]], { default: "open", readonly: true }),
    F.char("res_name", "Related to", { readonly: true }),
    F.text("note", "Notes"),
  ],
  listFields: ["title", "priority", "due_date", "state", "res_name"],
  filters: [{ label: "Open", domain: [["state", "=", "open"]] }, { label: "Due today", domain: [["state", "=", "open"], ["due_date", "<=", "$today"]] }],
  form: [{ title: "Task", fields: ["title", "priority", "due_date", "state", "res_name", "note"] }],
})
  .action("done", "Mark done", { states: ["open"], to: "done", style: "primary" })
  .action("reopen", "Reopen", { states: ["done"], to: "open" });

p.menu("Workspace", [{ label: "To-dos", model: "base.task" }], "⚙️");
export default p;

export async function createTask(ctx: Ctx, title: string, o: { dueDays?: number; resName?: string; note?: string; priority?: string } = {}) {
  const due = new Date(Date.now() + (o.dueDays ?? 1) * 864e5).toISOString().slice(0, 10);
  return ctx.orm.create("base.task", { title, due_date: due, res_name: o.resName, note: o.note, priority: o.priority || "normal" }, true);
}
