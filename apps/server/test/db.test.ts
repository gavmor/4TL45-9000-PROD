import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MIGRATIONS, migrate, openDb } from "../src/db.js";

// Schema migrations (PRD §10.10): user_version counts the steps run; each runs once, all or none.

const version = (db: DatabaseSync) => (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
const columns = (db: DatabaseSync, table: string) =>
  (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);

describe("migrate", () => {
  it("brings a new database to the latest version", () => {
    expect(version(openDb(":memory:"))).toBe(MIGRATIONS.length);
  });

  it("adopts a database made before versioning, keeping its rows", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(MIGRATIONS[0]!);
    db.exec("INSERT INTO wardens (id, email, created_at) VALUES ('w1', 'a@b.c', 1)");
    migrate(db);
    expect(version(db)).toBe(MIGRATIONS.length);
    expect(db.prepare("SELECT id FROM wardens").all()).toEqual([{ id: "w1" }]);
  });

  it("runs a new step once, on the next boot only", () => {
    const db = openDb(":memory:");
    const steps = [...MIGRATIONS, "ALTER TABLE rooms ADD COLUMN extra INTEGER NOT NULL DEFAULT 0;"];
    migrate(db, steps);
    migrate(db, steps); // a second ADD COLUMN would throw
    expect(version(db)).toBe(steps.length);
    expect(columns(db, "rooms")).toContain("extra");
  });

  it("rolls a failing step back whole and leaves the version where it was", () => {
    const db = openDb(":memory:");
    const steps = [...MIGRATIONS, "ALTER TABLE rooms ADD COLUMN half INTEGER; SELECT * FROM no_such_table;"];
    expect(() => migrate(db, steps)).toThrow(/no_such_table/);
    expect(version(db)).toBe(MIGRATIONS.length);
    expect(columns(db, "rooms")).not.toContain("half");
  });

  it("refuses a database a newer build has migrated", () => {
    const db = openDb(":memory:");
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);
    expect(() => migrate(db)).toThrow(/newer than this build/);
  });
});
