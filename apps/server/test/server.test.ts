import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { DateTime } from "luxon";
import { buildApp, createServices, type Services } from "../src/app";
import { relevance } from "../src/connectors/tamarin";
import { config } from "../src/config";
import { openDb } from "../src/db";

let s: Services;
let app: FastifyInstance;
let base: string;
const TZ = "Australia/Melbourne";
const auth = { authorization: "Bearer test-token" };

beforeAll(async () => {
  (config as { apiToken?: string }).apiToken = "test-token";
  (config as { tamarinSecret?: string }).tamarinSecret = "whsec";
  s = createServices(await openDb({ memory: true }));
  await s.store.setProfile({ timezone: TZ, discord: { userId: "42", names: ["oscar"], channels: [] } }, { actor: "system" });
  app = await buildApp(s);
  await app.listen({ port: 0, host: "127.0.0.1" });
  base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
});
afterAll(async () => {
  await app.close();
  (config as { apiToken?: string }).apiToken = undefined;
});

async function duet(url = `${base}/mcp`, headers: Record<string, string> = auth) {
  const client = new Client({ name: "claude-duet-test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }));
  return client;
}
const json = (r: unknown) => JSON.parse((r as { content: { text: string }[] }).content[0].text);

describe("Life connector for Claude Duet", () => {
  it("rejects calls without the token", async () => {
    const r = await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(r.status).toBe(401);
  });

  it("exposes the Duet tool set and sends the short rules as server instructions", async () => {
    const c = await duet();
    const names = (await c.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(
      [
        "add_project", "add_task", "ack_inbox", "answer_question", "ask_question", "break_down_task", "complete_task", "defer_task",
        "get_inbox", "get_playbook", "get_profile", "get_today", "list_projects", "list_questions", "list_tasks", "log_progress",
        "set_today_plan", "undo_last", "update_profile", "update_project", "update_task",
      ].sort(),
    );
    expect(c.getInstructions()).toMatch(/Life is my to-do list/);
    const pb = await c.callTool({ name: "get_playbook", arguments: {} });
    expect((pb as { content: { text: string }[] }).content[0].text).toMatch(/# Life playbook for Claude Duet/);
    await c.close();
  });

  it("works with the secret-path URL form", async () => {
    const c = await duet(`${base}/mcp/test-token`, {});
    expect((await c.listTools()).tools.length).toBeGreaterThan(10);
    await c.close();
  });

  it("Duet plans the day: add tasks → set_today_plan → the app's Today list matches", async () => {
    const c = await duet();
    const now = DateTime.now().setZone(TZ);
    const at = (h: number, m = 0) => now.set({ hour: h, minute: m, second: 0, millisecond: 0 }).toISO()!;
    const pay = json(await c.callTool({ name: "add_task", arguments: { title: "Pay Afterpay $93.04", area: "admin", estimateMinutes: 10, due: now.endOf("day").toISO(), importance: 4, source: "gmail" } }));
    const a2 = json(await c.callTool({ name: "add_task", arguments: { title: "Draft A2 intro", area: "uni", estimateMinutes: 90, due: now.plus({ days: 5 }).toISO() } }));
    const plan = json(
      await c.callTool({
        name: "set_today_plan",
        arguments: {
          note: "Shift tonight",
          items: [
            { kind: "event", title: "Luna Park · Cafe Cook", start: at(23, 0), end: at(23, 59), locked: true },
            { kind: "task", taskId: a2.id, start: at(9), end: at(10, 30), why: "Starting early" },
          ],
        },
      }),
    );
    expect(plan).toMatchObject({ ok: true, items: 2 });
    const today = await (await fetch(`${base}/api/today`, { headers: auth })).json();
    expect(today.planned).toBe(true);
    expect(today.note).toBe("Shift tonight");
    expect(today.must.map((i: { title: string }) => i.title)).toEqual(expect.arrayContaining(["Pay Afterpay $93.04", "Luna Park · Cafe Cook"]));
    expect(today.should[0]).toMatchObject({ taskId: a2.id, why: "Starting early" });
    // Duet sees the same list.
    const seen = json(await c.callTool({ name: "get_today", arguments: {} }));
    expect(seen.must.map((i: { id?: string }) => i.id)).toContain(pay.id);
    await c.close();
  });

  it("a task item without a taskId is refused, and bad input is a tool error, not a crash", async () => {
    const c = await duet();
    expect(json(await c.callTool({ name: "set_today_plan", arguments: { items: [{ kind: "task" }] } }))).toMatchObject({ ok: false });
    const bad = await c.callTool({ name: "add_task", arguments: { title: "x" } });
    expect((bad as { isError?: boolean }).isError).toBe(true);
    await c.close();
  });

  it("undo_last reverts Duet's last turn; the app's changes stay", async () => {
    const c = await duet();
    const t = json(await c.callTool({ name: "add_task", arguments: { title: "Buy socks", area: "admin", estimateMinutes: 10 } }));
    await fetch(`${base}/api/tasks`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ title: "Call Mum", estimateMinutes: 15 }) });
    const r = json(await c.callTool({ name: "undo_last", arguments: {} }));
    expect(r.ok).toBe(true);
    expect(r.reverted).toBeGreaterThanOrEqual(1);
    const titles = (await s.store.list("task")).map((x) => x.title);
    expect(titles).not.toContain("Buy socks");
    expect(titles).toContain("Call Mum");
    expect(await s.store.get("task", t.id)).toBeUndefined();
    await c.close();
  });

  it("breakdown, progress and completing the last step finishes the parent", async () => {
    const c = await duet();
    const p = json(await c.callTool({ name: "add_task", arguments: { title: "Write lab report", area: "uni", estimateMinutes: 240 } }));
    const { stepIds } = json(await c.callTool({ name: "break_down_task", arguments: { id: p.id, steps: [{ title: "Open the template (10 min starter)", estimateMinutes: 10 }, { title: "Write methods", estimateMinutes: 60 }] } }));
    expect(json(await c.callTool({ name: "log_progress", arguments: { id: stepIds[1], minutesSpent: 30, fractionDone: 0.5 } }))).toMatchObject({ ok: true });
    for (const id of stepIds) await c.callTool({ name: "complete_task", arguments: { id } });
    expect((await s.store.get("task", p.id))!.status).toBe("done");
    await c.close();
  });

  it("profile: Duet updates 'about me' and the app can edit it too", async () => {
    const c = await duet();
    await c.callTool({ name: "update_profile", arguments: { about: "Works weekends at Luna Park.", bestFocus: "morning", emailImportance: { personal: false } } });
    const p = await (await fetch(`${base}/api/profile`, { headers: auth })).json();
    expect(p).toMatchObject({ about: "Works weekends at Luna Park.", emailImportance: { personal: false, payments: true } });
    expect(json(await c.callTool({ name: "get_profile", arguments: {} })).discord).toBeUndefined();
    await c.close();
  });

  it("Settings shows the connector URL to paste into Duet", async () => {
    const d = await (await fetch(`${base}/api/duet`, { headers: auth })).json();
    expect(d.connectorUrl).toMatch(/\/mcp$/);
    expect(d.lastSeen).toBeTruthy();
    expect(d.tamarin.webhookUrl).toMatch(/\/api\/hooks\/tamarin$/);
  });
});

describe("Team Discord via Tamarin → Life inbox → Duet", () => {
  const post = (payload: object, sig?: string) => {
    const body = JSON.stringify(payload);
    return fetch(`${base}/api/hooks/tamarin`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-signature": sig ?? `sha256=${createHmac("sha256", "whsec").update(body).digest("hex")}` },
      body,
    });
  };
  const msg = (content: string, extra: object = {}) => ({ event: "message", message_id: "m", channel_id: "c1", author: { id: "7", username: "alex" }, content, ...extra });

  it("checks the signature and keeps only messages about you", async () => {
    expect((await post(msg("hi"), "sha256=deadbeef")).status).toBe(401);
    expect(await (await post(msg("lol nice"))).json()).toMatchObject({ result: "ignored" });
    expect(await (await post(msg("<@42> can you finish the conveyor CAD by Friday?"))).json()).toMatchObject({ result: "kept" });
    expect(await (await post(msg("sounds good", { reference_author_id: "42" }))).json()).toMatchObject({ result: "kept" });
    const c = await duet();
    const inbox = json(await c.callTool({ name: "get_inbox", arguments: {} }));
    expect(inbox.map((i: { text: string }) => i.text)).toContain("@you can you finish the conveyor CAD by Friday?");
    expect(json(await c.callTool({ name: "ack_inbox", arguments: { ids: inbox.map((i: { id: string }) => i.id), outcome: "added task" } }))).toMatchObject({ handled: inbox.length });
    expect(json(await c.callTool({ name: "get_inbox", arguments: {} }))).toHaveLength(0);
    await c.close();
  });

  it("relevance rules", () => {
    const me = { userId: "42", names: ["oscar"] };
    const m = (content: string, author = "7") => ({ event: "message", message_id: "", channel_id: "", author: { id: author, username: "x" }, content });
    expect(relevance(m("Oscar we need the governance docs read"), me)).toEqual({ keep: true, aboutMe: true });
    expect(relevance(m("team we need someone to book the lab by tomorrow"), me)).toEqual({ keep: true, aboutMe: false });
    expect(relevance(m("I'll do the wiring tonight", "42"), me)).toEqual({ keep: true, aboutMe: true });
    expect(relevance(m("gm"), me).keep).toBe(false);
  });
});
