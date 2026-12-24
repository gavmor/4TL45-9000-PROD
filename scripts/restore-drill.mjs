#!/usr/bin/env node
// NFR-04 (`pnpm drill`, PRD §10.14): prove a lost database comes back from its Litestream replica. Adapted from the
// legacy drill. Boots the built server with Litestream beside it (a file replica: the same replication code as S3,
// minus the transport), writes a room, kills the server hard, deletes the whole data directory, restores, boots again
// on the restored file and checks the room, the Warden's notes, the crew and every roll through the real API.
//
//   pnpm build && LITESTREAM=/path/to/litestream pnpm drill      (or litestream on PATH)

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { boot, freePort, seat } from "./harness.mjs";

const LITESTREAM = process.env.LITESTREAM ?? "litestream";
const ROLLS = 12;
const work = mkdtempSync(path.join(tmpdir(), "atl45-drill-"));
const slash = (p) => p.split(path.sep).join("/");
const dbPath = slash(path.join(work, "data", "4tl45.db"));
const config = path.join(work, "litestream.yml");
writeFileSync(config, `dbs:\n  - path: ${dbPath}\n    replica:\n      path: ${slash(path.join(work, "replica"))}\n      sync-interval: 1s\n`);
mkdirSync(path.dirname(dbPath), { recursive: true });

const port = await freePort();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (msg) => console.log(`  · ${msg}`);
// The same secret both boots, so the Warden's cookie survives the restore.
const bootServer = () => boot(port, { DATABASE_PATH: dbPath, UPLOAD_DIR: path.join(work, "data", "uploads"), SESSION_SECRET: "restore-drill" });

function start(cmd, args) {
  const child = spawn(cmd, args, { stdio: ["ignore", "ignore", "inherit"] });
  const exited = new Promise((r) => child.once("exit", r));
  return { stop: async () => (child.kill(), await exited) };
}

const check = (ok, what) => {
  if (!ok) throw new Error(`restore drill failed: ${what}`);
  step(`${what} ✓`);
};

let failed = false;
console.log(`4TL45-9000 restore drill: ${spawnSync(LITESTREAM, ["version"], { encoding: "utf8" }).stdout?.trim() || "litestream not found"}`);
try {
  let server = await bootServer();
  const litestream = start(LITESTREAM, ["replicate", "-config", config]);
  step("server and litestream up");

  const { url } = server;
  const me = await fetch(`${url}/api/auth/me`);
  const cookie = String(me.headers.get("set-cookie")).split(";")[0];
  const room = await (
    await fetch(`${url}/api/rooms`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ name: "DRILL", mode: "campaign" }) })
  ).json();
  const marker = `DRILL ${Date.now().toString(36).toUpperCase()}`;
  const warden = await seat(url, { as: "warden", roomId: room.id }, cookie);
  const hale = await seat(url, { as: "player", code: room.code, displayName: "HALE" });
  await warden.emit("session:start", {});
  await warden.emit("notes:set", { notes: marker });
  for (let i = 0; i < ROLLS; i += 1) await hale.emit("roll:free", { formula: "1d10", label: `DRILL ${i}`, visibility: "public" });
  hale.socket.disconnect();
  warden.socket.disconnect();
  step(`wrote room ${room.code}: crew, notes and ${ROLLS} rolls`);

  await wait(4000); // a few sync intervals: nothing older than this may be lost
  await server.stop(); // a kill, not a clean shutdown
  await litestream.stop();
  rmSync(path.dirname(dbPath), { recursive: true, force: true });
  step("server killed, data directory deleted");

  const t0 = performance.now();
  const restore = spawnSync(LITESTREAM, ["restore", "-config", config, dbPath], { encoding: "utf8" });
  // Windows can't fsync a directory, and Litestream 0.5 reports that *after* the restored file is complete and renamed
  // into place. Only that, only on Windows, is survivable, and only if the file then passes SQLite's integrity check.
  const windowsDirSync = process.platform === "win32" && /sync restore output dir: .*Access is denied/.test(restore.stderr) && existsSync(dbPath);
  if (restore.status !== 0 && !windowsDirSync) throw new Error(`litestream restore failed:\n${restore.stderr}`);
  step(`restored from the replica in ${Math.round(performance.now() - t0)} ms${windowsDirSync ? " (windows: directory fsync skipped)" : ""}`);
  const restored = new DatabaseSync(dbPath, { readOnly: true });
  check(restored.prepare("PRAGMA integrity_check").get().integrity_check === "ok", "the restored file passes integrity_check");
  restored.close();

  server = await bootServer();
  const { rooms } = await (await fetch(`${url}/api/rooms`, { headers: { cookie } })).json();
  check(rooms.some((r) => r.id === room.id && r.code === room.code), "the Warden's room is listed under the same cookie");
  const back = await seat(url, { as: "warden", roomId: room.id }, cookie);
  check(back.state.notes.some((n) => n.text === marker), "the Warden's notes are intact");
  check(back.state.seats.some((s) => s.displayName === "HALE"), "the crew member is aboard");
  check(back.state.rolls.filter((r) => r.label.startsWith("DRILL ")).length === ROLLS, `all ${ROLLS} rolls are in the log`);
  back.socket.disconnect();
  await server.stop();
  console.log("  PASS: the room came back whole from its replica");
} catch (err) {
  failed = true;
  console.error(`  FAIL: ${err instanceof Error ? err.message : err}`);
} finally {
  rmSync(work, { recursive: true, force: true });
  process.exitCode = failed ? 1 : 0;
}
