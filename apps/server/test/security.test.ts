import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { io as connect } from "socket.io-client";
import { Auth } from "../src/auth.js";
import { loadPack } from "../src/content.js";
import { openDb } from "../src/db.js";
import { buildServer } from "../src/http.js";

// NFR-05's sweep: every endpoint in the source and every message the gateway parses itself, fed hostile input by the
// owner, a stranger and nobody, answers with a refusal (never a 5xx or SERVER_ERROR) and the baseline headers. The
// intents' own payloads are swept in packages/shared/test/intents.test.ts.

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

const src = fileURLToPath(new URL("../src/", import.meta.url));
// The same reading as scripts/flow-check.mjs, so a new endpoint is swept without anyone listing it here.
const endpoints = readdirSync(src)
  .filter((f) => f.endsWith(".ts"))
  .flatMap((f) => [...readFileSync(path.join(src, f), "utf8").matchAll(/app\.(get|post|put|patch|delete)(?:<(?:[^<>]|<[^<>]*>)*>)?\(\s*"([^"]+)"/g)])
  .map((m) => ({ method: m[1]!.toUpperCase() as "GET", url: m[2]! }))
  // What ends the session or the room goes last, so the rest is swept signed in and owned.
  .sort((a, b) => rank(a) - rank(b));
function rank(e: { method: string; url: string }) {
  return e.url === "/api/auth/logout" ? 3 : e.url === "/api/rooms/:id" && e.method === "DELETE" ? 2 : e.method === "DELETE" ? 1 : 0;
}

const json = { "content-type": "application/json" };
const bodies: { payload?: string | Buffer; headers?: Record<string, string> }[] = [
  {},
  { payload: "garbage", headers: { "content-type": "text/plain" } },
  { payload: "{not json", headers: json },
  { payload: "null", headers: json },
  { payload: "[]", headers: json },
  { payload: '{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}}}', headers: json },
  { payload: JSON.stringify({ name: {}, mode: 1, email: [], token: 7, slug: "../x", md: null, kind: "x", width: -1, height: 1e308, force: "yes" }), headers: json },
  { payload: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]), headers: { "content-type": "image/png" } },
  { payload: Buffer.from("ID3 not a song"), headers: { "content-type": "audio/mpeg" } }
];
const queries = ["", "?peek[]=1&token[]=x", "?token=%00&peek=" + "1".repeat(5000)];
const hostileParams = { id: "../..", mapId: "%00", col: "-1", row: "1e308", code: "x".repeat(2000), slug: "..%2F..", room: "..", file: "..%2F..%2Fpackage.json" };

describe("hostile input (NFR-05)", () => {
  it("every endpoint answers it with a refusal and the baseline headers, whoever asks", async () => {
    const db = openDb(":memory:");
    const content = loadPack(fileURLToPath(new URL("../../../content-packs/generic", import.meta.url)));
    const uploadDir = mkdtempSync(path.join(tmpdir(), "atl45-security-"));
    const app = await buildServer({ db, content, uploadDir, auth: { secret: "s", publicBaseUrl: "http://localhost", adminEmail: "admin@example.com" } });
    const auth = new Auth(db, "s");
    const as = (email: string) => ({ cookie: `atl45_sid=${auth.startSession(auth.createWarden(email).id)}` });
    // The admin owns the room, so one identity reaches every handler's own checks.
    const owner = as("admin@example.com");
    const stranger = as("other@example.com");
    const room = (await app.inject({ method: "POST", url: "/api/rooms", headers: owner, payload: { name: "MV KESTREL DRIFT", mode: "oneshot" } })).json() as { id: string; code: string };
    const map = (await app.inject({ method: "POST", url: `/api/rooms/${room.id}/maps`, headers: owner, payload: { name: "DECK", width: 600, height: 400 } })).json() as { mapId: string };
    expect(map.mapId).toBeTruthy();
    const params = { id: room.id, mapId: map.mapId, col: "0", row: "0", code: room.code, slug: "x", room: room.id, file: "x.png" };
    // A broken %-escape goes in raw: the router refuses it before any hook runs.
    const broken = Object.fromEntries(Object.keys(params).map((k) => [k, "%E0%A4%A"]));
    const fill = (url: string, p: Record<string, string>) =>
      url.replace(/:(\w+)/g, (_, k: string) => (p === broken ? broken[k]! : encodeURIComponent(p[k] ?? "x")));

    expect(endpoints.length).toBeGreaterThan(25);
    const failures: string[] = [];
    for (const e of endpoints)
      for (const [who, headers] of [["owner", owner], ["stranger", stranger], ["nobody", {}]] as const)
        for (const p of [params, hostileParams, broken])
          for (const extra of e.method === "GET" ? queries.map((q) => ({ q })) : bodies) {
            const q = "q" in extra ? extra.q : "";
            const body = "q" in extra ? {} : extra;
            const res = await app.inject({ method: e.method, url: fill(e.url, p) + q, payload: body.payload, headers: { ...headers, ...body.headers } });
            const ok =
              res.statusCode < 500 &&
              res.headers["x-content-type-options"] === "nosniff" &&
              res.headers["x-frame-options"] === "DENY" &&
              res.headers["referrer-policy"] === "same-origin";
            if (!ok) failures.push(`${e.method} ${e.url} as ${who} (${String(body.payload ?? q).slice(0, 30)}): ${res.statusCode}`);
          }
    expect(failures).toEqual([]);
    expect(({} as { polluted?: number }).polluted).toBeUndefined();
    expect((await app.inject("/healthz")).statusCode).toBe(200);
    await app.close();
  });

  it("every message the gateway parses itself answers it with a refusal, never SERVER_ERROR", async () => {
    const db = openDb(":memory:");
    const app = await buildServer({ db, auth: { secret: "s", publicBaseUrl: "http://localhost" } });
    await app.listen({ port: 0, host: "127.0.0.1" });
    cleanup.push(() => app.close());
    const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const cookie = String((await app.inject("/api/auth/me")).headers["set-cookie"]).split(";")[0]!;
    const room = (await app.inject({ method: "POST", url: "/api/rooms", headers: { cookie }, payload: { name: "MV KESTREL DRIFT", mode: "oneshot" } })).json() as { id: string; code: string };
    const socket = (c?: string) => {
      const s = connect(url, { transports: ["websocket"], forceNew: true, reconnection: false, extraHeaders: c ? { cookie: c } : undefined });
      cleanup.push(() => s.disconnect());
      return (name: string, payload?: unknown) => new Promise<{ ok: boolean; code?: string }>((res) => s.emit(name, payload, res));
    };
    const warden = socket(cookie);
    expect((await warden("room:join", { as: "warden", roomId: room.id })).ok).toBe(true);
    const player = socket();
    expect((await player("room:join", { as: "player", code: room.code, displayName: "ONE" })).ok).toBe(true);
    const stranger = socket();

    const hostile: unknown[] = [undefined, null, 0, "x", [], {}, { as: "warden", roomId: {}, code: ["7QX4KD"], displayName: "x".repeat(5000), resumeToken: 1 }];
    const got: string[] = [];
    // room:leave last: a valid one ({} or nothing) leaves, and every later message would only hear NOT_JOINED.
    for (const emit of [warden, player, stranger])
      for (const name of ["room:join", "state:resync", "net:ping", "session:start", "room:leave"])
        for (const raw of hostile) {
          const ack = await emit(name, raw);
          if (!ack.ok && !/^[A-Z_]+$/.test(String(ack.code))) got.push(`${name} ${JSON.stringify(raw)}: ${JSON.stringify(ack)}`);
          if (ack.code === "SERVER_ERROR") got.push(`${name} ${JSON.stringify(raw)}: SERVER_ERROR`);
        }
    expect(got).toEqual([]);
    expect((await app.inject("/healthz")).statusCode).toBe(200);
  });
});

describe("the session cookie (NFR-05)", () => {
  it("is Secure only where the instance is served over https", async () => {
    const minted = async (publicBaseUrl: string) =>
      String((await (await buildServer({ db: openDb(":memory:"), auth: { secret: "s", publicBaseUrl } })).inject("/api/auth/me")).headers["set-cookie"]);
    expect(await minted("https://ship.example")).toMatch(/; HttpOnly; SameSite=Lax; .*; Secure$/);
    expect(await minted("http://localhost:8080")).toMatch(/; HttpOnly; SameSite=Lax; Max-Age=\d+$/);
  });
});

describe("no secrets in the client (NFR-05)", () => {
  it("reads no environment but the build's own flags, so nothing set on the server can reach the bundle", () => {
    const client = fileURLToPath(new URL("../../client/", import.meta.url));
    const files = readdirSync(path.join(client, "src"), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
    const env = files.flatMap((f) => [...readFileSync(path.join(client, "src", f), "utf8").matchAll(/import\.meta\.env\.(\w+)|process\.env/g)].map((m) => `${f}: ${m[0]}`));
    expect(env.filter((m) => !/import\.meta\.env\.(PROD|DEV|MODE|BASE_URL|SSR)$/.test(m))).toEqual([]);
    // Vite exposes only VITE_-prefixed variables; a wider prefix would hand the client the server's secrets.
    expect(readFileSync(path.join(client, "vite.config.ts"), "utf8")).not.toMatch(/envPrefix|loadEnv/);
  });
});
