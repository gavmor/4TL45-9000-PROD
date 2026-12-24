#!/usr/bin/env node
// NFR-03 (`pnpm load`, PRD §10.14): 10 rooms × 6 clients, p95 event propagation under 500 ms. Adapted from the legacy
// load test. Boots the *built* server, the artifact the image ships, unless LOAD_URL points at a running one. Each
// room seats its Warden (by room id, #55) and five players (by code); every player rolls on a jittered interval and
// every socket in the room times the broadcast of each roll back to its send. One process, one clock, no skew.
//
//   pnpm build && pnpm load            LOAD_ROOMS / LOAD_CLIENTS / LOAD_SECONDS /
//   LOAD_URL=https://… pnpm load       LOAD_INTERVAL_MS tune it; exits 1 on a miss.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { boot, freePort, seat } from "./harness.mjs";

const ROOMS = Number(process.env.LOAD_ROOMS ?? 10);
const CLIENTS = Number(process.env.LOAD_CLIENTS ?? 6); // per room, the Warden included
const SECONDS = Number(process.env.LOAD_SECONDS ?? 30);
// A roll a second per player stays well inside the per-socket budget (60 intents in 10 s).
const INTERVAL_MS = Number(process.env.LOAD_INTERVAL_MS ?? 1000);
const P95_BUDGET_MS = 500;

async function bootServer() {
  if (process.env.LOAD_URL) return { url: process.env.LOAD_URL.replace(/\/$/, ""), stop: async () => {} };
  const data = mkdtempSync(path.join(tmpdir(), "atl45-load-"));
  const server = await boot(await freePort(), { DATABASE_PATH: path.join(data, "load.db"), UPLOAD_DIR: path.join(data, "up"), SESSION_SECRET: "load-test" });
  return { url: server.url, stop: async () => (await server.stop(), rmSync(data, { recursive: true, force: true })) };
}

const { url, stop } = await bootServer();
const sentAt = new Map();
const latencies = [];
const sockets = [];
const crews = [];
let sent = 0;

try {
  const me = await fetch(`${url}/api/auth/me`);
  const cookie = String(me.headers.get("set-cookie")).split(";")[0];

  for (let r = 0; r < ROOMS; r += 1) {
    const res = await fetch(`${url}/api/rooms`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: `LOAD ${r}`, mode: "oneshot" })
    });
    if (res.status !== 201) throw new Error(`room ${r}: ${res.status} ${await res.text()}`);
    const room = await res.json();
    const warden = await seat(url, { as: "warden", roomId: room.id }, cookie);
    const crew = [];
    for (let c = 1; c < CLIENTS; c += 1) crew.push(await seat(url, { as: "player", code: room.code, displayName: `L${r}-${c}` }));
    for (const { socket } of [warden, ...crew]) {
      sockets.push(socket);
      socket.on("room:event", (e) => {
        const t0 = e.fact?.t === "roll:logged" ? sentAt.get(e.fact.roll.label) : undefined;
        if (t0 !== undefined) latencies.push(performance.now() - t0);
      });
    }
    await warden.emit("session:start", {});
    crews.push({ r, crew });
  }

  // Everyone is seated before anyone rolls, so the window measures load, not joins.
  const loops = [];
  for (const { r, crew } of crews) {
    crew.forEach(({ socket }, c) => {
      let n = 0;
      const tick = () => {
        const label = `L:${r}:${c}:${n++}`;
        sentAt.set(label, performance.now());
        sent += 1;
        socket.emit("roll:free", { formula: "1d10", label, visibility: "public" });
      };
      // Jittered, so ROOMS × CLIENTS terminals don't fire in lockstep.
      loops.push(setInterval(tick, INTERVAL_MS * (0.8 + Math.random() * 0.4)));
    });
  }

  console.log(`4TL45-9000 load test: ${ROOMS} rooms × ${CLIENTS} clients, ${SECONDS} s, a roll per player every ~${INTERVAL_MS} ms`);
  await new Promise((r) => setTimeout(r, SECONDS * 1000));
  loops.forEach(clearInterval);
  await new Promise((r) => setTimeout(r, 2000)); // stragglers

  const expected = sent * CLIENTS;
  const sorted = latencies.sort((a, b) => a - b);
  const p = (q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : NaN);
  const ms = (v) => `${v.toFixed(1)} ms`;
  console.log(`  sent ${sent} rolls → ${expected} deliveries expected, ${sorted.length} received (${expected - sorted.length} missing)`);
  console.log(`  propagation  p50 ${ms(p(0.5))} · p95 ${ms(p(0.95))} · p99 ${ms(p(0.99))} · max ${ms(sorted.at(-1) ?? NaN)}`);
  const pass = sorted.length === expected && p(0.95) < P95_BUDGET_MS;
  console.log(pass ? `  PASS: p95 under ${P95_BUDGET_MS} ms, nothing lost` : `  FAIL: the budget is p95 < ${P95_BUDGET_MS} ms with every delivery`);
  process.exitCode = pass ? 0 : 1;
} finally {
  for (const s of sockets) s.disconnect();
  await stop();
}
