/**
 * Builds the Life plugin for Claude Duet: a skill with the playbook, plus (optionally) the Life
 * connector. Upload the resulting zip in Claude → Customize → Plugins.
 *
 *   node duet/build-plugin.mjs                                   # skill only (add the connector yourself)
 *   LIFE_PUBLIC_URL=https://life.example.com LIFE_API_TOKEN=… node duet/build-plugin.mjs   # skill + connector
 *
 * The zip with a connector contains your token: keep it private, don't commit it (duet/dist is gitignored).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "dist", "life-plugin");
rmSync(join(here, "dist"), { recursive: true, force: true });
mkdirSync(join(out, ".claude-plugin"), { recursive: true });
mkdirSync(join(out, "skills", "life-planner"), { recursive: true });

writeFileSync(
  join(out, ".claude-plugin", "plugin.json"),
  JSON.stringify(
    {
      name: "life",
      version: "1.0.0",
      description: "Life: the user's to-do list, projects and day plan, and the playbook for running their week (planning, calendar locks, email importance, Moodle/Humanforce/Instagram reading, routines, onboarding).",
    },
    null,
    2,
  ),
);

const playbook = readFileSync(join(here, "playbook.md"), "utf8");
writeFileSync(
  join(out, "skills", "life-planner", "SKILL.md"),
  `---
name: life-planner
description: Use whenever planning the user's day or week, handling their to-dos, projects, deadlines, shifts, bills, bookings, Moodle, Humanforce, Instagram or team Discord, running a Life routine (daily plan, close-out, weekly admin hour), or onboarding / "Tune Life". Life (the connector) is their to-do list; Google Calendar is their time.
---

${playbook}
`,
);

const url = process.env.LIFE_PUBLIC_URL;
const token = process.env.LIFE_API_TOKEN;
if (url && token) {
  writeFileSync(
    join(out, ".mcp.json"),
    JSON.stringify({ mcpServers: { life: { type: "http", url: `${url.replace(/\/$/, "")}/mcp`, headers: { Authorization: `Bearer ${token}` } } } }, null, 2),
  );
}

execFileSync("zip", ["-qr", "../life-plugin.zip", "."], { cwd: out });
console.log(`Built ${join(here, "dist", "life-plugin.zip")} (${url && token ? "skill + Life connector" : "skill only — add the Life connector in Customize → Connectors"})`);
