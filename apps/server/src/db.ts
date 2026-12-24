import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// One SQLite file per instance (PRD #33, §10.10). v1's schema; later changes are new MIGRATIONS steps.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS wardens (id TEXT PRIMARY KEY, email TEXT UNIQUE, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, warden_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS magic_tokens (token TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at INTEGER NOT NULL,
  used_at INTEGER, requested_by TEXT);
CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, mode TEXT NOT NULL,
  status TEXT NOT NULL, kept INTEGER NOT NULL DEFAULT 0, session INTEGER NOT NULL DEFAULT 0,
  sessions_started INTEGER NOT NULL DEFAULT 0, warden_id TEXT NOT NULL,
  created_at INTEGER NOT NULL, last_active_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events (room_id TEXT NOT NULL, seq INTEGER NOT NULL, ts INTEGER NOT NULL, actor_id TEXT,
  session INTEGER NOT NULL DEFAULT 0, fact TEXT NOT NULL, PRIMARY KEY (room_id, seq));
CREATE INDEX IF NOT EXISTS events_room_session ON events (room_id, session, seq);
CREATE TABLE IF NOT EXISTS resume_tokens (token TEXT PRIMARY KEY, room_id TEXT NOT NULL, seat_id TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS resume_tokens_seat ON resume_tokens (room_id, seat_id);
CREATE INDEX IF NOT EXISTS rooms_warden ON rooms (warden_id);
CREATE TABLE IF NOT EXISTS news (
  slug TEXT PRIMARY KEY,
  title_en TEXT NOT NULL,
  title_es TEXT NOT NULL DEFAULT '',
  body_en TEXT NOT NULL,
  body_es TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('draft', 'published')),
  publish_at TEXT,
  updated_at TEXT NOT NULL
);`;

/**
 * Schema steps, in order (§10.10). The database counts the steps it has run in `PRAGMA user_version`, and each boot
 * runs the rest, one transaction each. Append only: a shipped step is never edited, reordered or removed. Step 1 is
 * v1's schema, idempotent, so a database made before versioning (user_version 0) takes it as a no-op.
 */
export const MIGRATIONS: readonly string[] = [SCHEMA];

/** Brings `db` up to `steps`; refuses a database a newer build has migrated, which this build can't read safely. */
export function migrate(db: DatabaseSync, steps: readonly string[] = MIGRATIONS): void {
  const { user_version: done } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  if (done > steps.length) {
    throw new Error(`database schema is version ${done}, newer than this build's ${steps.length}: run a newer image`);
  }
  for (let i = done; i < steps.length; i++) {
    inTransaction(db, () => {
      db.exec(steps[i]!);
      db.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
}

/** Runs `fn` in one write transaction: all of it lands, or none. */
export function inTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** Opens (and creates) the database. `":memory:"` for tests. */
export function openDb(file: string): DatabaseSync {
  if (file !== ":memory:") mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  migrate(db);
  return db;
}

/** ISO-8601 UTC to the second, the one format `publish_at`/`updated_at` use (string comparison relies on it). */
export const isoSecond = (ms: number) => new Date(ms).toISOString().slice(0, 19) + "Z";
