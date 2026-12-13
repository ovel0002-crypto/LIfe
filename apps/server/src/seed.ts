/**
 * Demo data, as if Duet had already planned today:
 *   LIFE_DATA_DIR=./data-demo pnpm --filter @life/server seed
 * Everything is relative to "now", so it always looks current.
 */
import { DateTime } from "luxon";
import { newId, type DayPlan, type Project, type Task } from "@life/core";
import { createServices, type Services } from "./app";
import { openDb } from "./db";

export async function seedDemo(s: Services, timezone = process.env.TZ_DEMO ?? "Australia/Melbourne", opts: { plan?: boolean } = {}) {
  const sys = { actor: "system" as const, reason: "Demo data" };
  await s.store.setProfile(
    {
      timezone,
      about: "Monash engineering student. Works at Luna Park (F&B) mostly weekends. Units: FIT2004, MTH2010. Builds a robot arm; electronics lead for the team's injection moulder.",
    },
    sys,
  );
  const now = DateTime.now().setZone(timezone);
  const at = (days: number, h: number, m = 0) => now.plus({ days }).set({ hour: h, minute: m, second: 0, millisecond: 0 }).toISO()!;
  const created = now.minus({ days: 3 }).toISO()!;

  const projects: Project[] = [
    { id: "prj_robot", title: "Robot arm", area: "personal", status: "active", stage: "Stage 2: wiring", stages: ["Stage 1: design", "Stage 2: wiring", "Stage 3: firmware", "Stage 4: demo"], doneWhen: "It can pick up a cup" },
    { id: "prj_fit", title: "FIT2004 Algorithms", area: "uni", status: "active", stage: "Week 11" },
    { id: "prj_moulder", title: "Injection Moulder", area: "uni", status: "active", source: "notion" },
  ];
  for (const p of projects) await s.store.create("project", p, sys);

  const t = (p: Partial<Task> & { title: string }): Task => ({ id: newId("tsk_"), area: "uni", status: "todo", estimateMinutes: 60, source: "duet", createdAt: created, ...p });
  const quiz = t({ title: "Do Week 12 Quiz", projectId: "prj_fit", estimateMinutes: 45, due: at(0, 23, 59), source: "moodle", importance: 4 });
  const a2 = t({ title: "Finish FIT2004 Assignment 2", projectId: "prj_fit", status: "doing", progress: 0.3, estimateMinutes: 480, due: at(4, 23, 55), source: "moodle", importance: 4 });
  const solder = t({ title: "Solder the shoulder servo harness", area: "personal", projectId: "prj_robot", estimateMinutes: 90 });
  const afterpay = t({ title: "Pay Afterpay $93.04", area: "admin", estimateMinutes: 10, due: at(1, 9), source: "gmail", importance: 4 });
  const conveyor = t({ title: "Make conveyor belt drawings", projectId: "prj_moulder", estimateMinutes: 120, due: at(6, 17), source: "notion" });
  const reply = t({ title: "Reply to Jess about Saturday", area: "social", estimateMinutes: 5, source: "instagram" });
  const pcb = t({ title: "PCB order confirmation", projectId: "prj_moulder", status: "waiting", waitingOn: "Alex (Discord)", estimateMinutes: 15, source: "discord" });
  for (const x of [quiz, a2, solder, afterpay, conveyor, reply, pcb]) await s.store.create("task", x, sys);

  await s.store.create(
    "question",
    { id: newId("q_"), question: "What time is Jess's BBQ on Saturday?", context: "Affects your Saturday study block", source: "instagram", status: "open", createdAt: created },
    sys,
  );
  await s.store.create(
    "inbox",
    { id: newId("inb_"), source: "discord", from: "Alex", text: "@you can you check the heater band wiring before Thursday's build session?", channel: "moulder-electronics", at: now.minus({ hours: 2 }).toISO()!, aboutMe: true, status: "new" },
    sys,
  );

  if (opts.plan !== false) {
    const plan: DayPlan & { id: string } = {
      id: now.toISODate()!,
      date: now.toISODate()!,
      updatedAt: now.toISO()!,
      note: "Shift tonight, so the morning is for A2 and the quiz. Afterpay is due tomorrow.",
      items: [
        { kind: "event", title: "Luna Park · Cafe Cook (Food Cafe)", start: at(0, 17), end: at(0, 22), locked: true, why: "Shift" },
        { kind: "task", taskId: a2.id, start: at(0, 9, 30), end: at(0, 11), why: "Due Friday — keeping it on track" },
        { kind: "task", taskId: quiz.id, start: at(0, 12), end: at(0, 12, 45), why: "Closes tonight, before your shift" },
        { kind: "task", taskId: solder.id, start: at(0, 14), end: at(0, 15, 30), why: "You asked to focus on the robot arm" },
      ],
    };
    await s.store.upsert("dayplan", plan, sys);
  }
  return { tasks: 7, projects: projects.length };
}

if (process.argv[1]?.endsWith("seed.ts")) {
  const s = createServices(await openDb());
  const r = await seedDemo(s);
  console.log(`Seeded ${r.tasks} tasks, ${r.projects} projects and today's plan.`);
  process.exit(0);
}
