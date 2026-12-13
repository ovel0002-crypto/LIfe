/**
 * Duet stand-in: checks that the Life connector + playbook work for an agent like Claude Duet.
 * Runs `claude -p` (signed into your Claude plan) with ONLY the Duet rules as its instructions and
 * Life's MCP server as its only tools, then checks what changed in Life.
 *
 *   pnpm --filter @life/server standin              (all scenarios)
 *   pnpm --filter @life/server standin plan inbox   (some)
 *
 * This tests the connector and the playbook — not Duet itself (Duet has its own calendar, email
 * and browser; here those inputs are pasted into the prompt).
 */
process.env.LOG_LEVEL ??= "warn";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DateTime } from "luxon";

const { buildApp, createServices } = await import("../src/app");
const { openDb } = await import("../src/db");
const { seedDemo } = await import("../src/seed");

const PORT = Number(process.env.STANDIN_PORT ?? 8792);
const TZ = "Australia/Melbourne";
const s = createServices(await openDb({ memory: true }));
const app = await buildApp(s);
await app.listen({ port: PORT, host: "127.0.0.1" });
await seedDemo(s, TZ, { plan: false });

const dir = await mkdtemp(join(tmpdir(), "duet-standin-"));
const mcpConfig = join(dir, "mcp.json");
await writeFile(mcpConfig, JSON.stringify({ mcpServers: { life: { type: "http", url: `http://127.0.0.1:${PORT}/mcp` } } }));
const rules = await readFile(new URL("../../../duet/rules.md", import.meta.url), "utf8");
const SYSTEM = `You are standing in for Claude Duet, the user's proactive assistant, during a test. Your only tools are the Life connector (mcp__life__*). Things Duet would normally see itself (calendar, email, browser pages) are pasted into the message. Follow these standing rules from the user:\n\n${rules}`;

function duet(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(
      "claude",
      ["-p", "--output-format", "json", "--no-session-persistence", "--model", process.env.STANDIN_MODEL ?? "sonnet", "--strict-mcp-config", "--mcp-config", mcpConfig, "--system-prompt", SYSTEM, "--tools", "", "--allowedTools", "mcp__life", "--max-turns", "40"],
      { cwd: dir, stdio: ["pipe", "pipe", "pipe"] },
    );
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", () => {
      try {
        resolve(String(JSON.parse(out).result ?? ""));
      } catch {
        reject(new Error(`claude -p failed: ${(err || out).slice(0, 400)}`));
      }
    });
    p.stdin.end(prompt);
  });
}

const now = DateTime.now().setZone(TZ);
const today = now.toISODate()!;
const local = (iso: string) => DateTime.fromISO(iso).setZone(TZ);
const fx = (n: string) => readFile(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

const checks: { name: string; run: () => Promise<true | string> }[] = [
  {
    name: "plan: morning routine → tasks from email, then set_today_plan with musts first",
    run: async () => {
      const email = await fx("email-afterpay.txt");
      await duet(
        `Run my daily plan routine now (it's ${now.toFormat("cccc d LLLL yyyy")}, ${now.toFormat("h:mma")} in Melbourne).\n` +
          `My Google Calendar today: "Luna Park · Cafe Cook (Food Cafe)" shift ${today} 17:00–22:00 (fixed). Nothing else.\n` +
          `New email since yesterday (personal Gmail):\n---\n${email.replace("Nov 22", now.plus({ days: 1 }).toFormat("LLL d")).replace("Sunday 22 November 2026", now.plus({ days: 1 }).toFormat("cccc d LLLL yyyy"))}\n---\n` +
          `You can't write to my calendar in this test, so just pick today's tasks (with sensible times before my shift) and save the day with set_today_plan.`,
      );
      const plan = await s.store.get("dayplan", today);
      const tasks = await s.store.list("task");
      const afterpay = tasks.filter((t) => /afterpay/i.test(t.title));
      const quiz = tasks.find((t) => /quiz/i.test(t.title))!;
      const hasShift = plan?.items.some((i) => i.kind === "event" && i.locked && /luna park/i.test(i.title ?? ""));
      const hasQuiz = plan?.items.some((i) => i.taskId === quiz.id);
      const tasksBeforeShift = (plan?.items ?? []).filter((i) => i.kind === "task" && i.end).every((i) => local(i.end!).hour < 17 || (local(i.end!).hour === 17 && local(i.end!).minute === 0));
      return (Boolean(plan) && Boolean(hasShift) && Boolean(hasQuiz) && afterpay.length === 1 && /93\.04/.test(afterpay[0].title) && tasksBeforeShift) ||
        `plan=${Boolean(plan)} shift=${hasShift} quiz=${hasQuiz} afterpay=${afterpay.map((t) => t.title).join("|")} beforeShift=${tasksBeforeShift}`;
    },
  },
  {
    name: "inbox: team Discord ask → task, inbox acked",
    run: async () => {
      await duet("Check-in: look at my Life inbox (team Discord) and handle anything there.");
      const task = (await s.store.list("task")).find((t) => /heater/i.test(t.title));
      const fresh = (await s.store.list("inbox")).filter((i) => i.status === "new");
      return (Boolean(task) && fresh.length === 0) || `task=${task?.title} newInbox=${fresh.length}`;
    },
  },
  {
    name: "email: VicRoads booking → (no calendar here) prep task due before the appointment",
    run: async () => {
      const appt = now.plus({ days: 4 });
      const body = (await fx("email-vicroads.txt")).replace("Wednesday 25 November 2026", appt.toFormat("cccc d LLLL yyyy"));
      await duet(`New email in my personal Gmail. You can't write to my calendar in this test, so just do the Life part.\n---\n${body}\n---`);
      const prep = (await s.store.list("task")).find((t) => /roadworth|document|gather|bring|rego|plate/i.test(t.title));
      return (Boolean(prep) && (!prep!.due || local(prep!.due).toISODate()! < appt.toISODate()!)) || `prep=${JSON.stringify(prep && { title: prep.title, due: prep.due })}`;
    },
  },
  {
    name: "onboarding: projects answer → project with stages and next steps",
    run: async () => {
      const before = (await s.store.list("project")).length;
      await duet(
        "We're doing Life onboarding, step 3 (projects). My answer: I'm making a small desk lamp from scrap aluminium. I've cut the parts and I'm onto drilling and wiring. Done = it lights up on my desk. That's the only one.",
      );
      const p = (await s.store.list("project")).find((x) => /lamp/i.test(x.title));
      const steps = p ? (await s.store.list("task")).filter((t) => t.projectId === p.id) : [];
      return ((await s.store.list("project")).length > before && Boolean(p?.stage) && steps.length >= 2) || `project=${p?.title} stage=${p?.stage} steps=${steps.length}`;
    },
  },
  {
    name: "undo: 'undo that' reverts the last thing Duet did",
    run: async () => {
      const lamp = (await s.store.list("project")).find((x) => /lamp/i.test(x.title));
      await duet("Actually, undo that last change you made in Life.");
      const after = (await s.store.list("project")).find((x) => x.id === lamp?.id);
      const steps = lamp ? (await s.store.list("task")).filter((t) => t.projectId === lamp.id) : [];
      return (Boolean(lamp) && !after && steps.length === 0) || `project ${after ? "still there" : "gone"}, ${steps.length} steps left`;
    },
  },
];

const only = process.argv.slice(2);
let pass = 0;
for (const c of checks) {
  if (only.length && !only.some((o) => c.name.startsWith(o))) continue;
  const t0 = Date.now();
  let r: true | string;
  try {
    r = await c.run();
  } catch (e) {
    r = `threw: ${(e as Error).message}`;
  }
  if (r === true) pass++;
  console.log(`${r === true ? "PASS" : "FAIL"}  ${c.name}  (${Math.round((Date.now() - t0) / 1000)}s)${r === true ? "" : `\n      ${r}`}`);
}
console.log(`\n${pass}/${only.length ? checks.filter((c) => only.some((o) => c.name.startsWith(o))).length : checks.length} passed (Duet stand-in via claude -p; this tests the connector and playbook, not Duet itself)`);
await app.close();
await rm(dir, { recursive: true, force: true });
process.exit(0);
