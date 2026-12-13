import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { newId, type InboxItem } from "@life/core";
import type { Store } from "../store";

/**
 * Team Discord via Tamarin (monashautomation/discordbot). An admin adds an Outgoing Webhook in
 * Tamarin's dashboard pointing at https://LIFE_DOMAIN/api/hooks/tamarin with a shared secret.
 * Tamarin signs each POST with `X-Signature: sha256=<hex HMAC of body>`.
 * Relevant messages land in Life's inbox; Duet reads them with get_inbox and turns asks into tasks.
 */
export interface TamarinMessage {
  event: string;
  message_id: string;
  channel_id: string;
  guild_id?: string;
  author: { id: string; username: string; display_name?: string };
  content: string;
  timestamp?: string;
  jump_url?: string;
  // Present once the proposed Tamarin change is merged:
  mentions?: string[];
  reference_author_id?: string | null;
  channel_name?: string;
}

export function verifySignature(rawBody: string, header: string | undefined, secret: string): boolean {
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const got = header.slice(7);
  if (got.length !== expected.length || !/^[0-9a-f]+$/i.test(got)) return false;
  return timingSafeEqual(Buffer.from(got, "hex"), Buffer.from(expected, "hex"));
}

const TEAM_ASK = /\b(can you|could you|would you|pls|please|todo|to-do|action item|assigned|by (mon|tue|wed|thu|fri|sat|sun|tomorrow|tonight|next week)|deadline|due|who can|we need)\b/i;

/** Is this message about the user? Structured mentions when Tamarin sends them, else the text. */
export function relevance(m: TamarinMessage, me: { userId: string; names: string[] }): { keep: boolean; aboutMe: boolean } {
  if (m.author.id === me.userId) {
    // The user's own promises ("I'll do the CAD by Friday") are worth tracking.
    const promise = /\b(i('|’)ll|i will|i can|on it|will do)\b/i.test(m.content);
    return { keep: promise, aboutMe: promise };
  }
  const mentioned =
    Boolean(m.mentions?.includes(me.userId)) ||
    m.reference_author_id === me.userId ||
    m.content.includes(`<@${me.userId}>`) ||
    m.content.includes(`<@!${me.userId}>`);
  const named = me.names.some((n) => n && new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(m.content));
  if (mentioned || named) return { keep: true, aboutMe: true };
  return { keep: TEAM_ASK.test(m.content) && /\b(everyone|team|all|we need|who can)\b/i.test(m.content), aboutMe: false };
}

export async function acceptTamarin(store: Store, m: TamarinMessage): Promise<"kept" | "ignored"> {
  const me = (await store.profile()).discord;
  if (!me?.userId) return "ignored";
  if (!["message", "message_edit"].includes(m.event)) return "ignored";
  if (me.channels.length && !me.channels.includes(m.channel_id)) return "ignored";
  const r = relevance(m, me);
  if (!r.keep) return "ignored";
  const item: InboxItem = {
    id: newId("inb_"),
    source: "discord",
    from: m.author.id === me.userId ? `${m.author.display_name ?? m.author.username} (you)` : m.author.display_name ?? m.author.username,
    text: m.content.replace(new RegExp(`<@!?${me.userId}>`, "g"), "@you") + (m.event === "message_edit" ? " [edited]" : ""),
    channel: m.channel_name ?? m.channel_id,
    url: m.jump_url,
    at: m.timestamp ?? new Date().toISOString(),
    aboutMe: r.aboutMe,
    status: "new",
  };
  await store.create("inbox", item, { actor: "system", reason: "From team Discord" });
  return "kept";
}

/** Registers POST /api/hooks/tamarin with its own raw-body JSON parser (needed for the HMAC). */
export async function registerTamarin(app: FastifyInstance, store: Store, secret: () => string | undefined) {
  await app.register(async (sub) => {
    sub.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
      (req as { rawBody?: string }).rawBody = body as string;
      try {
        done(null, JSON.parse(body as string));
      } catch (e) {
        done(e as Error, undefined);
      }
    });
    sub.post("/api/hooks/tamarin", async (req, reply) => {
      const key = secret();
      if (!key) return reply.code(503).send({ error: "TAMARIN_WEBHOOK_SECRET not set" });
      const raw = (req as { rawBody?: string }).rawBody ?? "";
      if (!verifySignature(raw, req.headers["x-signature"] as string | undefined, key)) return reply.code(401).send({ error: "bad signature" });
      return { ok: true, result: await acceptTamarin(store, req.body as TamarinMessage) };
    });
  });
}
