import { DateTime } from "luxon";
import { z } from "zod";
import { newId, type DayPlan, type Project, type Task } from "@life/core";
import { buildToday, fmtMins, recordProgress, remainingMinutes } from "@life/today";
import { playbook } from "./playbook";
import type { Store } from "./store";

/**
 * Life's tools — what Claude Duet (via the custom connector) and the app use to read and change
 * your to-do list. Every mutation is one undoable batch.
 */
export interface ToolContext {
  store: Store;
  actor: "duet" | "you";
  batchId: string;
}

interface ToolDef<S extends z.ZodTypeAny> {
  name: string;
  description: string;
  schema: S;
  mutates: boolean;
  run(args: z.infer<S>, ctx: ToolContext): Promise<unknown>;
}
function tool<S extends z.ZodTypeAny>(def: ToolDef<S>): ToolDef<S> {
  return def;
}

const area = z.enum(["uni", "work", "social", "personal", "admin", "health"]);
const isoDT = z.string().describe("ISO-8601 datetime with timezone offset, e.g. 2026-11-28T23:55:00+11:00");
const source = z
  .enum(["you", "duet", "moodle", "gmail", "uni-gmail", "gcal", "notion", "discord", "instagram", "humanforce", "screenshot", "system"])
  .describe("Where this came from (e.g. 'gmail' for a payment reminder, 'moodle' for a deadline)");

const by = (ctx: ToolContext, reason: string) => ({ actor: ctx.actor, batchId: ctx.batchId, reason });

async function today(ctx: ToolContext, date?: string) {
  const profile = await ctx.store.profile();
  const now = date ? DateTime.fromISO(date, { zone: profile.timezone }).set({ hour: 12 }).toISO()! : new Date().toISOString();
  const localDate = DateTime.fromISO(now).setZone(profile.timezone).toISODate()!;
  const [tasks, projects, questions, plan] = await Promise.all([
    ctx.store.list("task"),
    ctx.store.list("project"),
    ctx.store.list("question"),
    ctx.store.get("dayplan", localDate),
  ]);
  return buildToday({ now, tasks, plan, profile, projects, questions });
}

function compactTask(t: Task, projects: Project[]) {
  return {
    id: t.id,
    title: t.title,
    area: t.area,
    status: t.status,
    left: fmtMins(remainingMinutes(t)),
    ...(t.due ? { due: t.due } : {}),
    ...(t.importance && t.importance !== 3 ? { importance: t.importance } : {}),
    ...(t.projectId ? { project: projects.find((p) => p.id === t.projectId)?.title ?? t.projectId } : {}),
    ...(t.progress ? { progress: `${Math.round(t.progress * 100)}%` } : {}),
    ...(t.waitingOn ? { waitingOn: t.waitingOn } : {}),
    ...(t.deferredUntil ? { deferredUntil: t.deferredUntil } : {}),
    ...(t.parentId ? { parentId: t.parentId } : {}),
    ...(t.sourceUrl ? { link: t.sourceUrl } : {}),
  };
}

export const tools = [
  tool({
    name: "get_playbook",
    description: "Read how to run the user's life with Life: rules for planning, locks, email importance, browsing, routines and tone. Read this before planning a day or running a routine.",
    schema: z.object({}),
    mutates: false,
    async run() {
      return playbook();
    },
  }),
  tool({
    name: "get_today",
    description:
      "The user's to-do list for a day (default today) exactly as the Life app shows it: now/next, must (locked events + deadlines), should (your plan), could (quick wins), waiting, and open questions. Also tells you whether you've planned the day yet.",
    schema: z.object({ date: z.string().optional().describe("YYYY-MM-DD, default today") }),
    mutates: false,
    async run(a, ctx) {
      const t = await today(ctx, a.date);
      const brief = (items: typeof t.must) => items.map((i) => ({ title: i.title, id: i.taskId, when: i.timeLabel, why: i.why }));
      return { date: t.date, planned: t.planned, note: t.note, now: t.now?.title, must: brief(t.must), should: brief(t.should), could: brief(t.could), waiting: brief(t.waiting), questions: brief(t.tentative), stats: t.stats };
    },
  }),
  tool({
    name: "list_tasks",
    description: "Search the user's tasks. All filters optional. Use before adding a task to avoid duplicates.",
    schema: z.object({
      status: z.enum(["todo", "doing", "waiting", "done", "dropped", "open"]).optional().describe("'open' = todo|doing|waiting (default)"),
      area: area.optional(),
      projectId: z.string().optional(),
      search: z.string().optional().describe("Case-insensitive text in title or notes"),
      dueBefore: isoDT.optional(),
    }),
    mutates: false,
    async run(a, ctx) {
      const [all, projects] = await Promise.all([ctx.store.list("task"), ctx.store.list("project")]);
      const status = a.status ?? "open";
      let tasks = status === "open" ? all.filter((t) => ["todo", "doing", "waiting"].includes(t.status)) : all.filter((t) => t.status === status);
      if (a.area) tasks = tasks.filter((t) => t.area === a.area);
      if (a.projectId) tasks = tasks.filter((t) => t.projectId === a.projectId);
      if (a.search) {
        const q = a.search.toLowerCase();
        tasks = tasks.filter((t) => t.title.toLowerCase().includes(q) || (t.notes ?? "").toLowerCase().includes(q));
      }
      if (a.dueBefore) tasks = tasks.filter((t) => t.due && Date.parse(t.due) <= Date.parse(a.dueBefore!));
      return tasks.slice(0, 80).map((t) => compactTask(t, projects));
    },
  }),
  tool({
    name: "add_task",
    description:
      "Add a to-do for the user. Title = a concrete next action starting with a verb ('Pay Afterpay $93.04', 'Draft intro for FIT2004 A2'), sized 10–90 min. Use status 'waiting' + waitingOn for things someone else owes the user. Check list_tasks first so you update instead of duplicating.",
    schema: z.object({
      title: z.string(),
      area,
      estimateMinutes: z.number().int().min(5).max(6000),
      due: isoDT.optional(),
      projectId: z.string().optional(),
      importance: z.number().int().min(1).max(5).optional().describe("3 normal, 4 important, 5 urgent/overdue money or legal"),
      energy: z.enum(["low", "medium", "high"]).optional(),
      doneWhen: z.string().optional(),
      mustToday: z.boolean().optional().describe("The user said this has to happen today"),
      status: z.enum(["todo", "waiting"]).optional(),
      waitingOn: z.string().optional(),
      source: source.optional(),
      sourceUrl: z.string().optional(),
      notes: z.string().optional(),
    }),
    mutates: true,
    async run(a, ctx) {
      const tz = (await ctx.store.profile()).timezone;
      const { mustToday, ...rest } = a;
      const t: Task = {
        id: newId("tsk_"),
        ...rest,
        source: a.source ?? "duet",
        status: a.status ?? "todo",
        createdAt: new Date().toISOString(),
        ...(mustToday ? { mustToday: DateTime.now().setZone(tz).toISODate()! } : {}),
      };
      await ctx.store.create("task", t, by(ctx, `Added "${t.title}"`));
      return { ok: true, id: t.id };
    },
  }),
  tool({
    name: "update_task",
    description: "Change a task (title, due, estimate, importance, status, project, waitingOn, notes, manual order). null clears a field.",
    schema: z.object({
      id: z.string(),
      title: z.string().optional(),
      area: area.optional(),
      estimateMinutes: z.number().int().min(5).max(6000).optional(),
      remainingMinutes: z.number().int().min(0).optional(),
      due: isoDT.nullable().optional(),
      deferredUntil: isoDT.nullable().optional(),
      projectId: z.string().nullable().optional(),
      importance: z.number().int().min(1).max(5).optional(),
      energy: z.enum(["low", "medium", "high"]).optional(),
      status: z.enum(["todo", "doing", "waiting", "done", "dropped"]).optional(),
      waitingOn: z.string().nullable().optional(),
      doneWhen: z.string().optional(),
      manualRank: z.number().nullable().optional(),
      notes: z.string().optional(),
    }),
    mutates: true,
    async run({ id, ...patch }, ctx) {
      const extra = patch.status === "done" ? { completedAt: new Date().toISOString() } : {};
      const c = await ctx.store.update("task", id, { ...patch, ...extra } as Partial<Task>, by(ctx, "Updated task"));
      return c ? { ok: true } : { ok: false, error: "No task with that id" };
    },
  }),
  tool({
    name: "complete_task",
    description: "Mark a task done. Optionally record how long it actually took.",
    schema: z.object({ id: z.string(), minutesSpent: z.number().int().min(0).optional() }),
    mutates: true,
    async run(a, ctx) {
      const t = await ctx.store.get("task", a.id);
      if (!t) return { ok: false, error: "No task with that id" };
      await ctx.store.update("task", a.id, recordProgress(t, { minutesSpent: a.minutesSpent ?? 0, finished: true }), by(ctx, `Done: ${t.title}`));
      // Finishing the last step finishes the parent.
      if (t.parentId) {
        const siblings = (await ctx.store.list("task")).filter((x) => x.parentId === t.parentId);
        if (siblings.every((x) => x.status === "done" || x.status === "dropped")) {
          await ctx.store.update("task", t.parentId, { status: "done", completedAt: new Date().toISOString() }, by(ctx, "All steps done"));
        }
      }
      return { ok: true };
    },
  }),
  tool({
    name: "log_progress",
    description: "Record partial progress ('did 30 min', 'about half done'). Remaining time is re-estimated.",
    schema: z.object({ id: z.string(), minutesSpent: z.number().int().min(0), fractionDone: z.number().min(0).max(1).optional() }),
    mutates: true,
    async run(a, ctx) {
      const t = await ctx.store.get("task", a.id);
      if (!t) return { ok: false, error: "No task with that id" };
      const next = recordProgress(t, a);
      await ctx.store.update("task", a.id, next, by(ctx, `Progress on ${t.title}`));
      return { ok: true, remaining: fmtMins(remainingMinutes(next)) };
    },
  }),
  tool({
    name: "defer_task",
    description: "Push a task off today's list until a date ('not today', 'next week'). Nothing is lost.",
    schema: z.object({ id: z.string(), until: z.union([z.enum(["tomorrow", "next-week"]), isoDT]) }),
    mutates: true,
    async run(a, ctx) {
      const tz = (await ctx.store.profile()).timezone;
      const base = DateTime.now().setZone(tz).startOf("day");
      const until = a.until === "tomorrow" ? base.plus({ days: 1 }).toISO()! : a.until === "next-week" ? base.plus({ weeks: 1 }).startOf("week").toISO()! : a.until;
      const c = await ctx.store.update("task", a.id, { deferredUntil: until }, by(ctx, `Deferred until ${until}`));
      return c ? { ok: true, until } : { ok: false, error: "No task with that id" };
    },
  }),
  tool({
    name: "break_down_task",
    description:
      "Split a task into concrete steps of 25–90 minutes, each with a clear 'done when'. If the user is stuck starting, make the first step a 10-minute starter. Steps inherit area, project and due date.",
    schema: z.object({
      id: z.string(),
      steps: z.array(z.object({ title: z.string(), estimateMinutes: z.number().int().min(5).max(240), doneWhen: z.string().optional() })).min(2).max(12),
    }),
    mutates: true,
    async run(a, ctx) {
      const parent = await ctx.store.get("task", a.id);
      if (!parent) return { ok: false, error: "No task with that id" };
      const ids: string[] = [];
      for (const [i, s] of a.steps.entries()) {
        const child: Task = {
          id: newId("tsk_"),
          title: s.title,
          area: parent.area,
          projectId: parent.projectId,
          parentId: parent.id,
          status: "todo",
          estimateMinutes: s.estimateMinutes,
          doneWhen: s.doneWhen,
          due: parent.due,
          importance: parent.importance,
          source: parent.source,
          sourceUrl: parent.sourceUrl,
          manualRank: parent.manualRank !== undefined ? parent.manualRank + i / 100 : undefined,
          createdAt: new Date().toISOString(),
        };
        await ctx.store.create("task", child, by(ctx, `Step of "${parent.title}"`));
        ids.push(child.id);
      }
      await ctx.store.update("task", parent.id, { remainingMinutes: 0, status: "doing" }, by(ctx, "Broken down"));
      return { ok: true, stepIds: ids };
    },
  }),
  tool({
    name: "list_projects",
    description: "The user's projects with their stage and open steps.",
    schema: z.object({ includeDone: z.boolean().optional() }),
    mutates: false,
    async run(a, ctx) {
      const [projects, tasks] = await Promise.all([ctx.store.list("project"), ctx.store.list("task")]);
      return projects
        .filter((p) => a.includeDone || p.status !== "done")
        .map((p) => ({
          ...p,
          openSteps: tasks.filter((t) => t.projectId === p.id && ["todo", "doing", "waiting"].includes(t.status)).map((t) => ({ id: t.id, title: t.title })),
        }));
    },
  }),
  tool({
    name: "add_project",
    description: "Add a project (personal project, uni unit, team project). Give stages and the current stage when known.",
    schema: z.object({ title: z.string(), area, stage: z.string().optional(), stages: z.array(z.string()).optional(), doneWhen: z.string().optional(), notes: z.string().optional() }),
    mutates: true,
    async run(a, ctx) {
      const p: Project = { id: newId("prj_"), ...a, status: "active", source: "duet" };
      await ctx.store.create("project", p, by(ctx, `Added project ${p.title}`));
      return { ok: true, id: p.id };
    },
  }),
  tool({
    name: "update_project",
    description: "Update a project's stage, stages, status (active/paused/done) or notes.",
    schema: z.object({ id: z.string(), title: z.string().optional(), stage: z.string().optional(), stages: z.array(z.string()).optional(), status: z.enum(["active", "paused", "done"]).optional(), doneWhen: z.string().optional(), notes: z.string().optional() }),
    mutates: true,
    async run({ id, ...patch }, ctx) {
      const c = await ctx.store.update("project", id, patch, by(ctx, "Updated project"));
      return c ? { ok: true } : { ok: false, error: "No project with that id" };
    },
  }),
  tool({
    name: "set_today_plan",
    description:
      "Save the day you planned so the Life app shows it. items = the day in order: tasks you picked (with the time block you put in the calendar, if any) and locked events that matter (shifts, classes, appointments). Replaces any earlier plan for that date. Call it after planning the day and whenever the plan changes.",
    schema: z.object({
      date: z.string().optional().describe("YYYY-MM-DD, default today"),
      items: z
        .array(
          z.object({
            kind: z.enum(["task", "event"]),
            taskId: z.string().optional().describe("Required for kind=task"),
            title: z.string().optional().describe("Required for kind=event"),
            start: isoDT.optional(),
            end: isoDT.optional(),
            locked: z.boolean().optional().describe("Events that can't move: shifts, exams, appointments"),
            why: z.string().optional().describe("One short line: why it's on today"),
          }),
        )
        .max(40),
      note: z.string().optional().describe("One or two sentences: the shape of the day"),
      mode: z.enum(["normal", "low-energy", "sick", "busy", "free"]).optional(),
    }),
    mutates: true,
    async run(a, ctx) {
      const tz = (await ctx.store.profile()).timezone;
      const date = a.date ?? DateTime.now().setZone(tz).toISODate()!;
      const missing = a.items.filter((i) => i.kind === "task" && !i.taskId).length;
      if (missing) return { ok: false, error: "Every task item needs a taskId (add the task first with add_task)" };
      const plan: DayPlan & { id: string } = { id: date, date, items: a.items, note: a.note, mode: a.mode, updatedAt: new Date().toISOString() };
      await ctx.store.upsert("dayplan", plan, by(ctx, `Planned ${date}`));
      return { ok: true, date, items: a.items.length };
    },
  }),
  tool({
    name: "ask_question",
    description: "Record something you need the user to answer (e.g. 'What time is Jess's BBQ?'). Shows under 'Up in the air' in the app. Use instead of guessing.",
    schema: z.object({ question: z.string(), context: z.string().optional(), relevantBy: isoDT.optional(), options: z.array(z.string()).optional(), source: source.optional() }),
    mutates: true,
    async run(a, ctx) {
      const q = { id: newId("q_"), ...a, source: a.source ?? "duet", status: "open" as const, createdAt: new Date().toISOString() };
      await ctx.store.create("question", q, by(ctx, "Question"));
      return { ok: true, id: q.id };
    },
  }),
  tool({
    name: "answer_question",
    description: "Mark an open question answered or dismissed (then act on the answer with other tools).",
    schema: z.object({ id: z.string(), answer: z.string().optional(), dismiss: z.boolean().optional() }),
    mutates: true,
    async run(a, ctx) {
      const c = await ctx.store.update("question", a.id, { status: a.dismiss ? "dismissed" : "answered", answer: a.answer }, by(ctx, "Answered"));
      return c ? { ok: true } : { ok: false, error: "No question with that id" };
    },
  }),
  tool({
    name: "list_questions",
    description: "Open questions the user hasn't answered yet (answers they typed in the app show as answered).",
    schema: z.object({ includeAnswered: z.boolean().optional() }),
    mutates: false,
    async run(a, ctx) {
      return (await ctx.store.list("question")).filter((q) => a.includeAnswered || q.status === "open");
    },
  }),
  tool({
    name: "get_inbox",
    description:
      "New messages for you to look at — the user's team Discord, forwarded by their team bot Tamarin (only messages that mention them, reply to them or use their name). Turn asks into tasks, then ack_inbox.",
    schema: z.object({ includeHandled: z.boolean().optional() }),
    mutates: false,
    async run(a, ctx) {
      const items = (await ctx.store.list("inbox")).filter((i) => a.includeHandled || i.status === "new");
      return items.sort((x, y) => x.at.localeCompare(y.at));
    },
  }),
  tool({
    name: "ack_inbox",
    description: "Mark inbox messages as handled, with a short note of what you did ('added task', 'nothing to do').",
    schema: z.object({ ids: z.array(z.string()).min(1), outcome: z.string() }),
    mutates: true,
    async run(a, ctx) {
      let n = 0;
      for (const id of a.ids) if (await ctx.store.update("inbox", id, { status: "handled", outcome: a.outcome }, by(ctx, "Inbox handled"))) n++;
      return { ok: true, handled: n };
    },
  }),
  tool({
    name: "get_profile",
    description: "How the user likes to work: day hours, quiet hours, best focus time, how full to plan, check-in style, which emails matter, and free-text 'about me'.",
    schema: z.object({}),
    mutates: false,
    async run(_a, ctx) {
      const { discord: _d, ...p } = await ctx.store.profile();
      return p;
    },
  }),
  tool({
    name: "update_profile",
    description: "Update how the user likes to work (after onboarding, 'Tune Life', or when they tell you). 'about' is free text you maintain: work pattern, units, routines, people. Keep it concise and current.",
    schema: z.object({
      timezone: z.string().optional(),
      dayStart: z.string().optional().describe("HH:mm"),
      dayEnd: z.string().optional(),
      quietStart: z.string().optional(),
      quietEnd: z.string().optional(),
      capacityRatio: z.number().min(0.3).max(0.9).optional(),
      bestFocus: z.enum(["morning", "afternoon", "evening"]).optional(),
      checkinStyle: z.enum(["gentle", "direct", "quiet"]).optional(),
      emailImportance: z.object({ payments: z.boolean(), calendar: z.boolean(), personal: z.boolean(), uni: z.boolean(), asks: z.boolean() }).partial().optional(),
      about: z.string().max(4000).optional(),
    }),
    mutates: true,
    async run(a, ctx) {
      const p = await ctx.store.setProfile(a as never, by(ctx, "Profile updated"));
      return { ok: true, profile: { ...p, discord: undefined } };
    },
  }),
  tool({
    name: "undo_last",
    description: "Undo what you (Duet) last did in Life ('undo that') — everything from your most recent turn, e.g. a project and the steps you added with it.",
    schema: z.object({}),
    mutates: true,
    async run(_a, ctx) {
      const turn = await ctx.store.lastTurn("duet");
      if (!turn.batchIds.length) return { ok: false, error: "Nothing to undo" };
      let reverted = 0;
      for (const b of turn.batchIds) reverted += await ctx.store.revertBatch(b);
      return { ok: true, reverted, what: turn.reasons };
    },
  }),
];

export type AnyTool = (typeof tools)[number];

/** Validate input against the tool's schema and run it. Errors come back as tool errors, not crashes. */
export async function runTool(name: string, input: unknown, ctx: ToolContext): Promise<{ content: string; isError: boolean }> {
  const t = tools.find((x) => x.name === name);
  if (!t) return { content: `Unknown tool ${name}`, isError: true };
  const parsed = (t.schema as z.ZodTypeAny).safeParse(input ?? {});
  if (!parsed.success) return { content: `Invalid input: ${parsed.error.message}`, isError: true };
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const out = await (t.run as any)(parsed.data, ctx);
    return { content: typeof out === "string" ? out : JSON.stringify(out), isError: false };
  } catch (e) {
    return { content: `Error: ${(e as Error).message}`, isError: true };
  }
}

export { today as todayFor };
