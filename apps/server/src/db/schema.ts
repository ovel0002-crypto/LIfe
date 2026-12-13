import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Single-user system: domain objects live in one typed-JSON table so that every entity
 * can share one generic Change/undo mechanism. Hot fields are indexed via `type`.
 */
export const entities = pgTable(
  "entities",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    data: jsonb("data").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("entities_type_idx").on(t.type)],
);

export const changes = pgTable(
  "changes",
  {
    id: text("id").primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull(),
    batchId: text("batch_id"),
    status: text("status").notNull(),
    data: jsonb("data").notNull(),
  },
  (t) => [index("changes_batch_idx").on(t.batchId), index("changes_at_idx").on(t.at)],
);

export const kv = pgTable("kv", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const bootstrapSql = `
CREATE TABLE IF NOT EXISTS entities (id text PRIMARY KEY, type text NOT NULL, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS entities_type_idx ON entities(type);
CREATE TABLE IF NOT EXISTS changes (id text PRIMARY KEY, at timestamptz NOT NULL, batch_id text, status text NOT NULL, data jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS changes_batch_idx ON changes(batch_id);
CREATE INDEX IF NOT EXISTS changes_at_idx ON changes(at);
CREATE TABLE IF NOT EXISTS kv (key text PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
`;
