import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { io as connect } from "socket.io-client";
import { openDb } from "../src/db.js";
import { buildServer } from "../src/http.js";
import { type Send, createTelemetry, parseDsn } from "../src/telemetry.js";

// Decision #20: telemetry is opt-in. These pin "unset means silent" and the shape
// of what leaves when a host does opt in.

function spy(): { send: Send; calls: { url: string; body: string; headers: Record<string, string> }[] } {
  const calls: { url: string; body: string; headers: Record<string, string> }[] = [];
  return { calls, send: async (url, init) => void calls.push({ url, body: init.body, headers: init.headers }) };
}

describe("telemetry", () => {
  it("makes zero outbound requests with its env vars unset", () => {
    const { send, calls } = spy();
    const t = createTelemetry({}, send);
    t.track("room_created", "w-1", { mode: "oneshot" });
    t.error(new Error("boom"));
    expect(calls).toHaveLength(0);
    expect(t.analytics).toBe(false);
    expect(t.errors).toBe(false);
  });

  it("sends an anonymous, person-less event when PostHog is configured", () => {
    const { send, calls } = spy();
    createTelemetry({ POSTHOG_KEY: "phc_test", POSTHOG_HOST: "https://eu.i.posthog.com/" }, send).track("feature_used", "w-1", {
      intent: "timer:start"
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://eu.i.posthog.com/i/v0/e/");
    const body = JSON.parse(calls[0]!.body);
    expect(body).toMatchObject({ api_key: "phc_test", event: "feature_used", distinct_id: "w-1" });
    expect(body.properties).toMatchObject({ intent: "timer:start", $process_person_profile: false });
  });

  it("sends a Sentry envelope with the exception when a DSN is configured", () => {
    const { send, calls } = spy();
    createTelemetry({ SENTRY_DSN: "https://pubkey@o1.ingest.sentry.io/99" }, send).error(new TypeError("bad map"), { intent: "zone:save" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://o1.ingest.sentry.io/api/99/envelope/");
    expect(calls[0]!.headers["x-sentry-auth"]).toContain("sentry_key=pubkey");
    const [header, item, payload] = calls[0]!.body.split("\n").map((l) => JSON.parse(l));
    expect(item).toEqual({ type: "event" });
    expect(payload.event_id).toBe(header.event_id);
    expect(payload.exception.values[0]).toMatchObject({ type: "TypeError", value: "bad map" });
    expect(payload.extra).toEqual({ intent: "zone:save" });
  });

  it("never lets a failing endpoint throw into the caller", async () => {
    const t = createTelemetry({ POSTHOG_KEY: "k" }, () => Promise.reject(new Error("offline")));
    expect(() => t.track("x", "y")).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
  });

  it("parses self-hosted DSNs with a path prefix and refuses nonsense", () => {
    expect(parseDsn("https://k@sentry.example.com/tools/sentry/7")).toEqual({
      url: "https://sentry.example.com/tools/sentry/api/7/envelope/",
      key: "k"
    });
    expect(parseDsn("not a dsn")).toBeNull();
    expect(parseDsn("https://sentry.example.com/7")).toBeNull();
  });
});

// OPS-02 on the server: what each sender hears, and from where.
const ON = { POSTHOG_KEY: "phc_test", SENTRY_DSN: "https://k@sentry.example.com/1" };
const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

async function server(env: Record<string, string> = ON) {
  const { send, calls } = spy();
  const db = openDb(":memory:");
  const app = await buildServer({ db, telemetry: createTelemetry(env, send), auth: { secret: "s", publicBaseUrl: "http://localhost" } });
  cleanup.push(() => app.close());
  const events = () => calls.filter((c) => c.url.includes("posthog")).map((c) => JSON.parse(c.body) as { event: string; distinct_id: string; properties: object });
  const reports = () => calls.filter((c) => c.url.includes("sentry")).map((c) => JSON.parse(c.body.split("\n")[2]!) as { exception: { values: { type: string; value: string }[] }; extra: object });
  return { app, db, calls, events, reports };
}

describe("telemetry on the server (OPS-02)", () => {
  it("counts a new room, and each intent once per room session, by the Warden's random id and nothing else", async () => {
    const { app, events } = await server();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const cookie = String((await app.inject("/api/auth/me")).headers["set-cookie"]).split(";")[0]!;
    const room = (await app.inject({ method: "POST", url: "/api/rooms", headers: { cookie }, payload: { name: "KESTREL", mode: "oneshot" } })).json() as { id: string; code: string };
    const socket = connect(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}`, { transports: ["websocket"], forceNew: true, extraHeaders: { cookie } });
    cleanup.push(() => socket.disconnect());
    const emit = (name: string, payload: unknown) => new Promise<{ ok: boolean }>((res) => socket.emit(name, payload, res));
    expect((await emit("room:join", { as: "warden", roomId: room.id })).ok).toBe(true);
    for (const notes of ["GHOST 1", "GHOST 2"]) expect((await emit("notes:set", { notes })).ok).toBe(true);
    expect((await emit("session:start", {})).ok).toBe(true);
    expect((await emit("notes:set", { notes: "GHOST 3" })).ok).toBe(true);
    // No safety intent counts, the Warden's answer included: its first use in a session would time the signal (SAF-01).
    const signalled = new Promise<string>((res) =>
      socket.on("room:event", (e: { fact: { t: string; signal?: { id: string } } }) => e.fact.t === "safety:signal" && res(e.fact.signal!.id))
    );
    const player = connect(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}`, { transports: ["websocket"], forceNew: true });
    cleanup.push(() => player.disconnect());
    const send = (name: string, payload: unknown) => new Promise<{ ok: boolean }>((res) => player.emit(name, payload, res));
    expect((await send("room:join", { as: "player", code: room.code, displayName: "ONE" })).ok).toBe(true);
    expect((await send("safety:signal", { kind: "x" })).ok).toBe(true);
    expect((await emit("safety:ack", { signalId: await signalled, ack: "skipped" })).ok).toBe(true);
    expect((await emit("safety:checkin", { open: true })).ok).toBe(true);

    expect(events().map((e) => [e.event, e.properties])).toEqual([
      ["room_created", { mode: "oneshot", $process_person_profile: false }],
      ["feature_used", { intent: "notes:set", $process_person_profile: false }],
      ["feature_used", { intent: "session:start", $process_person_profile: false }],
      ["feature_used", { intent: "notes:set", $process_person_profile: false }]
    ]);
    const ids = new Set(events().map((e) => e.distinct_id));
    expect(ids.size).toBe(1);
    expect([...ids][0]).toMatch(/^[0-9a-f-]{36}$/);
    // No room name, notes or code goes out.
    expect(JSON.stringify(events())).not.toMatch(/KESTREL|GHOST/);
  });

  it("relays a browser's crash while error reports are on, on its own budget; a server error too; a refusal never", async () => {
    const { app, db, reports } = await server();
    const crash = (payload: Record<string, unknown>) => app.inject({ method: "POST", url: "/api/client-error", payload });
    expect((await crash({ message: "x is undefined", stack: "TypeError: x is undefined\n    at draw (app.js:1:2)", path: "/warden" })).statusCode).toBe(204);
    expect(reports()).toEqual([expect.objectContaining({ exception: { values: [expect.objectContaining({ type: "ClientError", value: "x is undefined" })] }, extra: { surface: "client", path: "/warden" } })]);
    const room = "0b9c6a52-7d1e-4c3a-9f10-2a6b8c4d5e6f";
    await crash({ message: "typed by THE PLAYER", stack: "Error: typed by THE PLAYER\n    at draw (app.js:1:2)", path: `/crew` });
    await crash({ message: "y", path: `/warden/room/${room}/ops` });
    const [player, console] = reports().slice(1);
    expect(player!.exception.values[0]!.value).toBe("(a player's page: message withheld)");
    expect(JSON.stringify(player)).not.toContain("THE PLAYER");
    expect(console!.extra).toEqual({ surface: "client", path: "/warden/room/:id/ops" });
    expect((await crash({ message: 1 })).statusCode).toBe(204);
    for (let i = 0; i < 12; i++) await crash({ message: `loop ${i}` });
    // Ten a minute from this address, the three above included.
    expect(reports()).toHaveLength(10);

    expect((await app.inject({ method: "POST", url: "/api/rooms", payload: { name: "" } })).statusCode).toBeLessThan(500);
    expect(reports()).toHaveLength(10);
    db.close();
    expect((await app.inject("/api/auth/me")).statusCode).toBe(500);
    expect(reports().at(-1)!.extra).toEqual({ route: "/api/auth/me" });
  });

  it("with its env vars unset sends nothing, whatever happens, and /privacy says OFF", async () => {
    const { app, db, calls } = await server({});
    const cookie = String((await app.inject("/api/auth/me")).headers["set-cookie"]).split(";")[0]!;
    await app.inject({ method: "POST", url: "/api/rooms", headers: { cookie }, payload: { name: "A", mode: "oneshot" } });
    expect((await app.inject({ method: "POST", url: "/api/client-error", payload: { message: "boom" } })).statusCode).toBe(204);
    expect((await app.inject("/api/privacy")).json()).toEqual({ telemetry: false, source: false });
    db.close();
    await app.inject("/api/auth/me");
    expect(calls).toEqual([]);
  });
});
