import { and, desc, eq, gte } from "drizzle-orm";
import {
  defaultProfile,
  inverseOf,
  makeChange,
  type Change,
  type DayPlan,
  type EntityType,
  type ID,
  type InboxItem,
  type OpenQuestion,
  type Profile,
  type Project,
  type Task,
} from "@life/core";
import type { DB } from "./db";
import { changes, entities, kv } from "./db/schema";

type EntityMap = {
  task: Task;
  project: Project;
  question: OpenQuestion;
  inbox: InboxItem;
  /** id = the local date, e.g. 2026-11-24 */
  dayplan: DayPlan & { id: string };
};
export type StoredType = keyof EntityMap;

export interface Actor {
  actor: Change["actor"];
  reason?: string;
  batchId?: string;
  /** "proposed" puts the change in the Review queue instead of applying it. */
  propose?: boolean;
}

/**
 * All reads/writes go through here. Every write produces a Change so anything Duet or you do
 * can be reviewed or undone ("undo that").
 */
export class Store {
  constructor(readonly db: DB) {}

  // ---------- entities ----------
  async list<T extends StoredType>(type: T): Promise<EntityMap[T][]> {
    const rows = await this.db.select().from(entities).where(eq(entities.type, type));
    return rows.map((r) => r.data as EntityMap[T]);
  }

  async get<T extends StoredType>(type: T, id: ID): Promise<EntityMap[T] | undefined> {
    const rows = await this.db
      .select()
      .from(entities)
      .where(and(eq(entities.type, type), eq(entities.id, `${type}:${id}`)));
    return rows[0]?.data as EntityMap[T] | undefined;
  }

  private async rawPut(type: string, id: ID, data: unknown) {
    const key = `${type}:${id}`;
    await this.db
      .insert(entities)
      .values({ id: key, type, data, updatedAt: new Date() })
      .onConflictDoUpdate({ target: entities.id, set: { data, updatedAt: new Date() } });
  }

  private async rawDelete(type: string, id: ID) {
    await this.db.delete(entities).where(eq(entities.id, `${type}:${id}`));
  }

  private async recordChange(c: Change) {
    await this.db.insert(changes).values({ id: c.id, at: new Date(c.at), batchId: c.batchId ?? null, status: c.status, data: c });
  }

  async create<T extends StoredType>(type: T, data: EntityMap[T], who: Actor): Promise<Change> {
    const c = makeChange({
      actor: who.actor,
      entityType: type as EntityType,
      entityId: data.id,
      op: "create",
      after: data,
      reason: who.reason,
      batchId: who.batchId,
      status: who.propose ? "proposed" : "applied",
    });
    if (!who.propose) await this.rawPut(type, data.id, data);
    await this.recordChange(c);
    return c;
  }

  /** Create or replace (used for day plans: one per date). */
  async upsert<T extends StoredType>(type: T, data: EntityMap[T], who: Actor): Promise<Change> {
    const before = await this.get(type, data.id);
    if (!before) return this.create(type, data, who);
    const c = makeChange({ actor: who.actor, entityType: type as EntityType, entityId: data.id, op: "update", before, after: data, reason: who.reason, batchId: who.batchId });
    await this.rawPut(type, data.id, data);
    await this.recordChange(c);
    return c;
  }

  async update<T extends StoredType>(type: T, id: ID, patch: Partial<EntityMap[T]>, who: Actor): Promise<Change | undefined> {
    const before = await this.get(type, id);
    if (!before) return undefined;
    // `null` in a patch clears the field.
    const after = Object.fromEntries(Object.entries({ ...before, ...patch, id }).filter(([, v]) => v !== null && v !== undefined)) as unknown as EntityMap[T];
    const c = makeChange({
      actor: who.actor,
      entityType: type as EntityType,
      entityId: id,
      op: "update",
      before,
      after,
      reason: who.reason,
      batchId: who.batchId,
      status: who.propose ? "proposed" : "applied",
    });
    if (!who.propose) await this.rawPut(type, id, after);
    await this.recordChange(c);
    return c;
  }

  async remove(type: StoredType, id: ID, who: Actor): Promise<Change | undefined> {
    const before = await this.get(type, id);
    if (!before) return undefined;
    const c = makeChange({ actor: who.actor, entityType: type as EntityType, entityId: id, op: "delete", before, reason: who.reason, batchId: who.batchId });
    await this.rawDelete(type, id);
    await this.recordChange(c);
    return c;
  }

  // ---------- changes: history & undo ----------
  async listChanges(opts: { status?: Change["status"]; limit?: number; since?: Date } = {}): Promise<Change[]> {
    const conds = [];
    if (opts.status) conds.push(eq(changes.status, opts.status));
    if (opts.since) conds.push(gte(changes.at, opts.since));
    const rows = await this.db
      .select()
      .from(changes)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(changes.at))
      .limit(opts.limit ?? 100);
    return rows.map((r) => r.data as Change);
  }

  async getChange(id: ID): Promise<Change | undefined> {
    const rows = await this.db.select().from(changes).where(eq(changes.id, id));
    return rows[0]?.data as Change | undefined;
  }

  private async setChangeStatus(c: Change, status: Change["status"]) {
    await this.db.update(changes).set({ status, data: { ...c, status } }).where(eq(changes.id, c.id));
  }

  private async applyRaw(op: Change["op"], type: string, id: ID, after: unknown) {
    if (type === "profile") {
      await this.setKv("profile", after);
      return;
    }
    if (op === "delete") await this.rawDelete(type, id);
    else await this.rawPut(type, id, after);
  }

  /** Undo an applied change by applying its inverse. */
  async revert(id: ID): Promise<boolean> {
    const c = await this.getChange(id);
    if (!c || c.status !== "applied") return false;
    const inv = inverseOf(c);
    await this.applyRaw(inv.op, c.entityType, c.entityId, inv.after);
    await this.setChangeStatus(c, "reverted");
    return true;
  }

  /** Undo a whole batch (one Duet tool call or one app action), newest first. */
  async revertBatch(batchId: ID): Promise<number> {
    const rows = await this.db.select().from(changes).where(eq(changes.batchId, batchId)).orderBy(desc(changes.at));
    let n = 0;
    for (const r of rows) if (await this.revert(r.id)) n++;
    return n;
  }

  /**
   * Duet's last "turn": its most recent changes, grouped while they were made within `gapMs` of
   * each other (one agent turn makes several tool calls in quick succession). Used for "undo that".
   */
  async lastTurn(actor: Change["actor"], gapMs = 90_000): Promise<{ batchIds: string[]; reasons: string[] }> {
    const recent = (await this.listChanges({ status: "applied", limit: 200 })).filter((c) => c.actor === actor && c.batchId);
    const batchIds: string[] = [];
    const reasons: string[] = [];
    let prev: number | undefined;
    for (const c of recent) {
      const t = Date.parse(c.at);
      if (prev !== undefined && prev - t > gapMs) break;
      if (!batchIds.includes(c.batchId!)) {
        batchIds.push(c.batchId!);
        if (c.reason) reasons.push(c.reason);
      }
      prev = t;
    }
    return { batchIds, reasons };
  }

  /** Most recent batch made by an actor. */
  async lastBatch(actor: Change["actor"]): Promise<{ batchId: string; reason?: string } | undefined> {
    const recent = await this.listChanges({ status: "applied", limit: 50 });
    const c = recent.find((x) => x.actor === actor && x.batchId);
    return c ? { batchId: c.batchId!, reason: c.reason } : undefined;
  }

  async accept(id: ID): Promise<Change | undefined> {
    const c = await this.getChange(id);
    if (!c || c.status !== "proposed") return undefined;
    await this.applyRaw(c.op, c.entityType, c.entityId, c.after);
    await this.setChangeStatus(c, "applied");
    return { ...c, status: "applied" };
  }

  async reject(id: ID): Promise<void> {
    const c = await this.getChange(id);
    if (c?.status === "proposed") await this.setChangeStatus(c, "rejected");
  }

  // ---------- key/value ----------
  async getKv<T>(key: string): Promise<T | undefined> {
    const rows = await this.db.select().from(kv).where(eq(kv.key, key));
    return rows[0]?.value as T | undefined;
  }

  async setKv(key: string, value: unknown) {
    await this.db
      .insert(kv)
      .values({ key, value: value as object, updatedAt: new Date() })
      .onConflictDoUpdate({ target: kv.key, set: { value: value as object, updatedAt: new Date() } });
  }

  // ---------- profile ----------
  async profile(): Promise<Profile> {
    const p = await this.getKv<Partial<Profile>>("profile");
    return { ...defaultProfile, ...p, emailImportance: { ...defaultProfile.emailImportance, ...(p?.emailImportance ?? {}) } };
  }

  async setProfile(patch: Partial<Profile>, who: Actor): Promise<Profile> {
    const before = await this.profile();
    const after = { ...before, ...patch, emailImportance: { ...before.emailImportance, ...(patch.emailImportance ?? {}) } };
    await this.setKv("profile", after);
    await this.recordChange(
      makeChange({ actor: who.actor, entityType: "profile", entityId: "profile", op: "update", before, after, reason: who.reason, batchId: who.batchId }),
    );
    return after;
  }
}
