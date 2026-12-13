import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { newId } from "@life/core";
import { config } from "./config";
import { rules } from "./playbook";
import type { Store } from "./store";
import { runTool, tools } from "./tools";

/**
 * Life as a custom connector for Claude Duet (also works in claude.ai, Claude Desktop and Claude Code).
 *
 * Auth: `Authorization: Bearer <LIFE_API_TOKEN>` (Duet: Add custom connector → Request headers), or
 * the URL form `/mcp/<LIFE_API_TOKEN>` for setups that only take a URL. Every tool call is one
 * undoable batch, made as actor "duet".
 */
function authorised(req: FastifyRequest): boolean {
  const fromPath = (req.params as { token?: string } | undefined)?.token;
  const fromHeader = req.headers.authorization?.replace(/^Bearer\s+/i, "");
  const token = fromPath ?? fromHeader;
  if (!config.apiToken) {
    // Dev without a token: only allow loopback callers.
    return req.ip === "127.0.0.1" || req.ip === "::1" || req.ip === "::ffff:127.0.0.1";
  }
  return token === config.apiToken;
}

function buildServer(store: Store) {
  const server = new McpServer({ name: "life", version: "1.0.0" }, { instructions: rules() });
  for (const t of tools) {
    server.registerTool(t.name, { description: t.description, inputSchema: t.schema }, async (args: unknown) => {
      const r = await runTool(t.name, args, { store, actor: "duet", batchId: newId("duet_") });
      return { content: [{ type: "text" as const, text: r.content }], isError: r.isError };
    });
  }
  return server;
}

export async function registerMcp(app: FastifyInstance, store: Store) {
  const handle = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!authorised(req)) return reply.code(401).send({ error: "unauthorized" });
    const body = req.body as { method?: string; params?: { clientInfo?: { name?: string } } } | undefined;
    if (body?.method === "initialize") {
      const seen = (await store.getKv<Record<string, string>>("mcpClients")) ?? {};
      await store.setKv("mcpClients", { ...seen, [body.params?.clientInfo?.name ?? "unknown"]: new Date().toISOString() });
    }
    // Stateless: a fresh server + transport per request.
    const server = buildServer(store);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    reply.hijack();
    reply.raw.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req.raw, reply.raw, req.body);
  };
  for (const url of ["/mcp", "/mcp/:token"]) {
    app.post(url, handle);
    app.get(url, async (_req, reply) => reply.code(405).send({ error: "Use POST (stateless Streamable HTTP)" }));
    app.delete(url, async (_req, reply) => reply.code(405).send({ error: "stateless" }));
  }
}
