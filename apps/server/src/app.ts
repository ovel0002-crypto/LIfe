import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { newId, type Profile, type Task } from "@life/core";
import { recordProgress } from "@life/today";
import { config } from "./config";
import { registerTamarin } from "./connectors/tamarin";
import type { DB } from "./db";
import { registerMcp } from "./mcp";
import { playbook } from "./playbook";
import { Store } from "./store";
import { runTool, todayFor, type ToolContext } from "./tools";

export interface Services {
  store: Store;
}

export function createServices(db: DB): Services {
  return { store: new Store(db) };
}

/**
 * The Life server: a small, AI-free home for your to-do list. Claude Duet reads and writes it
 * through the MCP connector (/mcp); the Life app uses the JSON API below.
 */
export async function buildApp(s: Services): Promise<FastifyInstance> {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" }, bodyLimit: 2 * 1024 * 1024 });
  await app.register(cors, { origin: true });

  // Single-user bearer auth for the app API.
  app.addHook("onRequest", async (req, reply) => {
    if (!config.apiToken || !req.url.startsWith("/api/")) return;
    if (req.url.startsWith("/api/health") || req.url.startsWith("/api/hooks/")) return;
    const header = req.headers.authorization?.replace(/^Bearer\s+/i, "");
    const q = (req.query as Record<string, string> | undefined)?.token;
    if (header !== config.apiToken && q !== config.apiToken) return reply.code(401).send({ error: "unauthorized" });
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof z.ZodError) return reply.code(400).send({ error: err.message });
    app.log.error(err);
    return reply.code((err as { statusCode?: number }).statusCode ?? 500).send({ error: (err as Error).message });
  });

  const you = (): ToolContext => ({ store: s.store, actor: "you", batchId: newId("you_") });
  const by = (reason: string) => ({ actor: "you" as const, reason, batchId: newId("you_") });
  /** Run a shared tool as you (the app), returning its JSON result. */
  const tool = async (name: string, input: unknown) => {
    const r = await runTool(name, input, you());
    if (r.isError) throw Object.assign(new Error(r.content), { statusCode: 400 });
    try {
      return JSON.parse(r.content);
    } catch {
      return { result: r.content };
    }
  };

  app.get("/api/health", async () => ({ ok: true }));

  // ---------------- Today ----------------
  app.get("/api/today", async (req) => todayFor(you(), (req.query as { date?: string }).date));

  // ---------------- Tasks ----------------
  app.get("/api/tasks", async () => s.store.list("task"));
  app.get("/api/tasks/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const task = await s.store.get("task", id);
    if (!task) return reply.code(404).send({ error: "not found" });
    const all = await s.store.list("task");
    return {
      task,
      project: task.projectId ? ((await s.store.get("project", task.projectId)) ?? null) : null,
      steps: all.filter((t) => t.parentId === id),
      parent: task.parentId ? (all.find((t) => t.id === task.parentId) ?? null) : null,
    };
  });
  app.post("/api/tasks", async (req) => {
    const b = req.body as Partial<Task>;
    return tool("add_task", { area: "personal", estimateMinutes: 30, ...b, source: "you" });
  });
  app.patch("/api/tasks/:id", async (req) => tool("update_task", { id: (req.params as { id: string }).id, ...(req.body as object) }));
  app.post("/api/tasks/:id/done", async (req) => {
    const { id } = req.params as { id: string };
    const t = await s.store.get("task", id);
    if (!t) return { ok: false };
    const c = await s.store.update("task", id, recordProgress(t, { minutesSpent: 0, finished: true }), by(`Done: ${t.title}`));
    return { ok: true, changeId: c?.id };
  });
  app.post("/api/tasks/:id/progress", async (req) => tool("log_progress", { id: (req.params as { id: string }).id, ...(req.body as object) }));
  app.post("/api/tasks/:id/defer", async (req) => tool("defer_task", { id: (req.params as { id: string }).id, until: (req.body as { until?: string })?.until ?? "tomorrow" }));
  /** Reorder: ids in the order you want them; Duet sees this as your priority. */
  app.post("/api/tasks/reorder", async (req) => {
    const { ids } = z.object({ ids: z.array(z.string()) }).parse(req.body);
    const batchId = newId("you_");
    for (const [i, id] of ids.entries()) await s.store.update("task", id, { manualRank: i }, { actor: "you", reason: "Reordered", batchId });
    return { ok: true };
  });

  // ---------------- Projects ----------------
  app.get("/api/projects", async () => s.store.list("project"));
  app.post("/api/projects", async (req) => tool("add_project", { area: "personal", ...(req.body as object) }));
  app.patch("/api/projects/:id", async (req) => tool("update_project", { id: (req.params as { id: string }).id, ...(req.body as object) }));

  // ---------------- Questions ----------------
  app.post("/api/questions/:id/answer", async (req) => {
    const { answer } = z.object({ answer: z.string() }).parse(req.body);
    return tool("answer_question", { id: (req.params as { id: string }).id, answer });
  });
  app.post("/api/questions/:id/dismiss", async (req) => tool("answer_question", { id: (req.params as { id: string }).id, dismiss: true }));

  // ---------------- Inbox (team Discord via Tamarin) ----------------
  app.get("/api/inbox", async () => (await s.store.list("inbox")).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100));
  app.post("/api/inbox/:id/handled", async (req) => tool("ack_inbox", { ids: [(req.params as { id: string }).id], outcome: "Handled in the app" }));

  // ---------------- History & undo ----------------
  app.get("/api/changes", async () => s.store.listChanges({ limit: 60 }));
  app.post("/api/changes/:id/revert", async (req) => ({ ok: await s.store.revert((req.params as { id: string }).id) }));
  app.post("/api/batches/:id/revert", async (req) => ({ reverted: await s.store.revertBatch((req.params as { id: string }).id) }));

  // ---------------- Profile (About me) ----------------
  app.get("/api/profile", async () => s.store.profile());
  app.patch("/api/profile", async (req) => s.store.setProfile(req.body as Partial<Profile>, by("Profile edited")));

  // ---------------- Duet connection ----------------
  app.get("/api/duet", async (req) => {
    const base = config.publicUrl ?? `${req.protocol}://${req.headers.host}`;
    const clients = (await s.store.getKv<Record<string, string>>("mcpClients")) ?? {};
    const lastSeen = Object.values(clients).sort().pop() ?? null;
    return {
      connectorUrl: `${base.replace(/\/$/, "")}/mcp`,
      headerName: "Authorization",
      headerValueHint: "Bearer <your LIFE_API_TOKEN>",
      tokenConfigured: Boolean(config.apiToken),
      lastSeen,
      clients,
      tamarin: { configured: Boolean(config.tamarinSecret), webhookUrl: `${base.replace(/\/$/, "")}/api/hooks/tamarin` },
    };
  });
  app.get("/api/playbook", async (_req, reply) => reply.type("text/markdown").send(playbook()));

  // ---------------- Duet connector + Tamarin webhook ----------------
  await registerMcp(app, s.store);
  await registerTamarin(app, s.store, () => config.tamarinSecret);

  // ---------------- Serve the PWA ----------------
  const appDir = resolve(config.appDir);
  if (existsSync(appDir)) {
    const { default: fstatic } = await import("@fastify/static");
    // wildcard + dotfiles: Expo's exported asset paths include pnpm's ".pnpm" directory.
    await app.register(fstatic, { root: appDir, wildcard: true, dotfiles: "allow" });
    app.setNotFoundHandler((req, reply) => {
      if (/^\/(api|assets|_expo|mcp)(\/|$)/.test(req.url)) return reply.code(404).send({ error: "not found" });
      return reply.sendFile("index.html");
    });
  }
  return app;
}
