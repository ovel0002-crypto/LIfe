import { describe, expect, it } from "vitest";
import type { DayPlan, Task } from "@life/core";
import { buildToday, recordProgress, remainingMinutes } from "../src";

const profile = { timezone: "Australia/Melbourne" };
const NOW = "2026-11-24T10:30:00+11:00"; // Tue 24 Nov, 10:30am Melbourne

let n = 0;
const task = (p: Partial<Task>): Task => ({
  id: p.id ?? `t${++n}`,
  title: p.title ?? `Task ${n}`,
  area: p.area ?? "uni",
  status: p.status ?? "todo",
  estimateMinutes: p.estimateMinutes ?? 60,
  source: p.source ?? "you",
  createdAt: "2026-11-20T09:00:00+11:00",
  ...p,
});

describe("Today list from Duet's day plan", () => {
  const quiz = task({ id: "quiz", title: "Do Week 12 Quiz", due: "2026-11-24T23:59:00+11:00", source: "moodle", estimateMinutes: 45 });
  const a2 = task({ id: "a2", title: "Write A2 intro", due: "2026-11-30T23:55:00+11:00" });
  const solder = task({ id: "solder", title: "Solder servo harness", area: "personal", estimateMinutes: 90 });
  const bill = task({ id: "bill", title: "Pay phone bill", area: "admin", estimateMinutes: 10 });
  const pcb = task({ id: "pcb", title: "PCB order", status: "waiting", waitingOn: "Alex" });
  const tasks = [quiz, a2, solder, bill, pcb];
  const plan: DayPlan = {
    date: "2026-11-24",
    updatedAt: NOW,
    note: "Shift tonight — get A2 moving this morning",
    items: [
      { kind: "event", title: "Luna Park · Cafe Cook", start: "2026-11-24T17:00:00+11:00", end: "2026-11-24T22:00:00+11:00", locked: true, why: "Shift" },
      { kind: "task", taskId: "a2", start: "2026-11-24T10:00:00+11:00", end: "2026-11-24T11:30:00+11:00", why: "Due Monday — starting early" },
      { kind: "task", taskId: "solder", why: "You asked to focus on the robot arm" },
    ],
  };

  it("puts locked events and deadlines in Must, Duet's picks in Should, in Duet's order", () => {
    const t = buildToday({ now: NOW, tasks, plan, profile });
    expect(t.planned).toBe(true);
    expect(t.note).toMatch(/Shift tonight/);
    expect(t.must.map((i) => i.title)).toEqual(["Luna Park · Cafe Cook", "Do Week 12 Quiz"]);
    expect(t.should.map((i) => i.taskId)).toEqual(["a2", "solder"]);
    expect(t.should[0]).toMatchObject({ timeLabel: "10:00am · 1h 30m", why: "Due Monday — starting early" });
    expect(t.could.map((i) => i.taskId)).toContain("bill");
    expect(t.waiting.map((i) => i.taskId)).toEqual(["pcb"]);
  });

  it("the Now card is the block happening right now", () => {
    const t = buildToday({ now: NOW, tasks, plan, profile });
    expect(t.now).toMatchObject({ taskId: "a2", timeLabel: "now until 11:30am" });
  });

  it("a stale plan from yesterday is ignored and the list still shows what's pressing", () => {
    const t = buildToday({ now: NOW, tasks, plan: { ...plan, date: "2026-11-23" }, profile });
    expect(t.planned).toBe(false);
    expect(t.should.map((i) => i.taskId)).toContain("a2");
    expect(t.should[0].why).toMatch(/hasn't planned/);
  });

  it("done tasks drop out and count toward today's progress", () => {
    const done = { ...a2, status: "done" as const, completedAt: "2026-11-24T10:20:00+11:00" };
    const t = buildToday({ now: NOW, tasks: [quiz, done, solder, bill, pcb], plan, profile });
    expect(t.should.map((i) => i.taskId)).toEqual(["solder"]);
    expect(t.stats.doneToday).toBe(1);
  });

  it("open questions show under Up in the air", () => {
    const t = buildToday({
      now: NOW,
      tasks,
      plan,
      profile,
      questions: [{ id: "q1", question: "What time is Jess's BBQ?", source: "instagram", status: "open", createdAt: NOW }],
    });
    expect(t.tentative[0]).toMatchObject({ kind: "question", title: "What time is Jess's BBQ?" });
  });
});

describe("partial progress", () => {
  it("re-estimates without collapsing work that was already partly done", () => {
    const a = task({ estimateMinutes: 480, progress: 0.3 });
    expect(remainingMinutes(recordProgress(a, { minutesSpent: 30, fractionDone: 0.5 }))).toBe(240);
    const fresh = task({ estimateMinutes: 90 });
    expect(remainingMinutes(recordProgress(fresh, { minutesSpent: 60, fractionDone: 0.5 }))).toBe(53);
    expect(recordProgress(fresh, { minutesSpent: 20, finished: true }).status).toBe("done");
  });
});
