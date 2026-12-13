import type { DayPlan, ISODate, OpenQuestion, Profile, Project, Source, Task } from "@life/core";
import { remainingMinutes } from "./progress";
import { endOfLocalDay, fmtMins, formatDay, formatTime, localDate, ms, startOfLocalDay } from "./time";

export interface TodayItem {
  key: string;
  kind: "task" | "event" | "question";
  taskId?: string;
  questionId?: string;
  title: string;
  minutes?: number;
  start?: string;
  end?: string;
  source: Source;
  area?: string;
  project?: string;
  /** One line: why this is on today's list. */
  why: string;
  /** e.g. "11:59pm", "5–10pm" */
  timeLabel?: string;
  locked?: boolean;
  progress?: number;
}

export interface TodayList {
  date: ISODate;
  /** Did Duet plan today yet? */
  planned: boolean;
  /** Duet's short brief for the day. */
  note?: string;
  mode?: DayPlan["mode"];
  /** The one thing to do right now (or next). */
  now?: TodayItem;
  must: TodayItem[];
  should: TodayItem[];
  could: TodayItem[];
  waiting: TodayItem[];
  /** Open questions that need your answer. */
  tentative: TodayItem[];
  stats: { plannedMinutes: number; doneToday: number; totalToday: number };
}

export interface TodayInput {
  now: string;
  tasks: Task[];
  plan?: DayPlan;
  profile: Pick<Profile, "timezone">;
  projects?: Project[];
  questions?: OpenQuestion[];
  maxCould?: number;
}

const active = (t: Task) => t.status === "todo" || t.status === "doing";

/**
 * Builds the Today list from Life's tasks plus the day Duet planned (`set_today_plan`).
 * Duet decides what goes on the day and when; this only arranges it into the list you work from.
 */
export function buildToday(input: TodayInput): TodayList {
  const zone = input.profile.timezone;
  const now = ms(input.now);
  const date = localDate(now, zone);
  const dayStart = startOfLocalDay(now, zone);
  const dayEnd = endOfLocalDay(now, zone);
  const plan = input.plan?.date === date ? input.plan : undefined;
  const byId = new Map(input.tasks.map((t) => [t.id, t]));
  const projectName = (id?: string) => input.projects?.find((p) => p.id === id)?.title;
  const used = new Set<string>();

  const taskItem = (t: Task, extra: Partial<TodayItem> = {}): TodayItem => ({
    key: `t:${t.id}`,
    kind: "task",
    taskId: t.id,
    title: t.title,
    minutes: remainingMinutes(t),
    source: t.source,
    area: t.area,
    project: projectName(t.projectId),
    why: "",
    progress: t.progress,
    ...extra,
  });
  const span = (s?: string, e?: string) =>
    s ? (e ? `${formatTime(ms(s), zone)}–${formatTime(ms(e), zone)}` : formatTime(ms(s), zone)) : undefined;

  // ---- Must: locked events Duet put on the day + deadlines today + things you marked as must ----
  const must: TodayItem[] = [];
  for (const [i, p] of (plan?.items ?? []).entries()) {
    if (p.kind !== "event" || !p.locked) continue;
    if (p.end && ms(p.end) < now) continue; // finished events drop off
    must.push({ key: `e:${i}`, kind: "event", title: p.title ?? "Event", start: p.start, end: p.end, source: "gcal", why: p.why ?? "Locked in", timeLabel: span(p.start, p.end), locked: true });
  }
  for (const t of input.tasks) {
    if (!active(t)) continue;
    const dueToday = t.due && ms(t.due) <= dayEnd;
    if (!dueToday && t.mustToday !== date) continue;
    const overdue = t.due && ms(t.due) < now;
    must.push(
      taskItem(t, {
        start: t.due,
        timeLabel: t.due ? (overdue ? "overdue" : `due ${formatTime(ms(t.due), zone)}`) : undefined,
        why: overdue ? `Was due ${formatDay(ms(t.due!), zone, now)} — still worth doing?` : t.mustToday === date ? "You marked this as a must today" : `Due today ${formatTime(ms(t.due!), zone)}`,
      }),
    );
    used.add(t.id);
  }
  must.sort((a, b) => (a.start ? ms(a.start) : Infinity) - (b.start ? ms(b.start) : Infinity));

  // ---- Should: Duet's picks, in Duet's order (your manual reorder wins) ----
  const should: TodayItem[] = [];
  for (const p of plan?.items ?? []) {
    if (p.kind !== "task" || !p.taskId) continue;
    const t = byId.get(p.taskId);
    if (!t || !active(t) || used.has(t.id)) continue;
    const blockMinutes = p.start && p.end ? Math.round((ms(p.end) - ms(p.start)) / 60_000) : undefined;
    should.push(
      taskItem(t, {
        start: p.start,
        end: p.end,
        minutes: blockMinutes ?? remainingMinutes(t),
        timeLabel: p.start ? `${formatTime(ms(p.start), zone)}${blockMinutes ? ` · ${fmtMins(blockMinutes)}` : ""}` : undefined,
        why: p.why ?? "Planned for today",
      }),
    );
    used.add(t.id);
  }
  if (!plan) {
    // Not planned yet: show the most pressing work so the list is never empty.
    const pressing = input.tasks
      .filter((t) => active(t) && !used.has(t.id) && (!t.deferredUntil || ms(t.deferredUntil) <= dayEnd))
      .filter((t) => t.due && ms(t.due) - now < 7 * 86_400_000)
      .sort((a, b) => ms(a.due!) - ms(b.due!))
      .slice(0, 3);
    for (const t of pressing) {
      should.push(taskItem(t, { why: `Due ${formatDay(ms(t.due!), zone, now)} — Duet hasn't planned today yet` }));
      used.add(t.id);
    }
  }
  if (should.some((i) => byId.get(i.taskId!)?.manualRank !== undefined)) {
    should.sort((a, b) => (byId.get(a.taskId!)?.manualRank ?? 1e9) - (byId.get(b.taskId!)?.manualRank ?? 1e9));
  }

  // ---- Could: quick wins and no-deadline things that are fine to do today ----
  const could = input.tasks
    .filter((t) => active(t) && !used.has(t.id))
    .filter((t) => !t.deferredUntil || ms(t.deferredUntil) <= dayEnd)
    .map((t) => ({ t, rem: remainingMinutes(t) }))
    .filter(({ t, rem }) => rem > 0 && (rem <= 60 || !t.due))
    .sort((a, b) => (a.rem <= 20 ? 0 : 1) - (b.rem <= 20 ? 0 : 1) || (b.t.importance ?? 3) - (a.t.importance ?? 3) || a.rem - b.rem)
    .slice(0, input.maxCould ?? 5)
    .map(({ t, rem }) => taskItem(t, { why: rem <= 20 ? `Quick win — about ${fmtMins(rem)}` : "If you have spare energy" }));

  const waiting = input.tasks
    .filter((t) => t.status === "waiting")
    .map((t) => taskItem(t, { why: t.waitingOn ? `Waiting on ${t.waitingOn}` : "Waiting on someone" }));

  const tentative: TodayItem[] = (input.questions ?? [])
    .filter((q) => q.status === "open")
    .map((q) => ({ key: `q:${q.id}`, kind: "question" as const, questionId: q.id, title: q.question, source: q.source, why: q.context ?? "Need your answer to plan around it" }));

  // ---- Now / Next ----
  const timed = [...must, ...should].filter((i) => i.start && i.end).sort((a, b) => ms(a.start!) - ms(b.start!));
  const current = timed.find((i) => ms(i.start!) <= now && ms(i.end!) > now);
  const next = timed.find((i) => ms(i.start!) > now);
  let nowItem: TodayItem | undefined;
  if (current) nowItem = { ...current, timeLabel: `now until ${formatTime(ms(current.end!), zone)}` };
  else if (next && next.kind === "task") nowItem = { ...next, timeLabel: `next at ${formatTime(ms(next.start!), zone)}` };
  else nowItem = must.find((i) => i.kind === "task") ?? should[0] ?? could[0];

  const doneToday = input.tasks.filter((t) => t.completedAt && ms(t.completedAt) >= dayStart && ms(t.completedAt) <= dayEnd).length;
  return {
    date,
    planned: Boolean(plan),
    note: plan?.note,
    mode: plan?.mode,
    now: nowItem,
    must,
    should,
    could,
    waiting,
    tentative,
    stats: {
      plannedMinutes: should.reduce((s, i) => s + (i.minutes ?? 0), 0),
      doneToday,
      totalToday: doneToday + must.filter((i) => i.kind === "task").length + should.length,
    },
  };
}
