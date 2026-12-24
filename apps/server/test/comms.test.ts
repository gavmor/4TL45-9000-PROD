import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { io as connect, type Socket } from "socket.io-client";
import type { RoomEvent, TRoomState } from "@4tl45/shared";
import { loadPack } from "../src/content.js";
import { openDb } from "../src/db.js";
import { buildServer } from "../src/http.js";

// COM-01…03 over the real gateway: each player's wire, live and in a fresh sync, carries only their channels and
// their private lines; the Warden's carries everything. M5's scoped-delivery test (its browser half comes with the
// COMMS screens).

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

async function setup() {
  const db = openDb(":memory:");
  const content = loadPack(fileURLToPath(new URL("../../../content-packs/generic", import.meta.url)));
  const app = await buildServer({ db, content, auth: { secret: "s", publicBaseUrl: "http://localhost" } });
  await app.listen({ port: 0, host: "127.0.0.1" });
  cleanup.push(() => app.close());
  const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const cookie = String((await app.inject("/api/auth/me")).headers["set-cookie"]).split(";")[0]!;
  const room = (await app.inject({ method: "POST", url: "/api/rooms", headers: { cookie }, payload: { name: "CHATTER", mode: "oneshot" } })).json() as { id: string; code: string };
  return { url, cookie, room };
}

/** A socket that keeps every room event and full sync it receives, raw (what reached it on the wire). */
function client(url: string, cookie?: string) {
  const socket: Socket = connect(url, { transports: ["websocket"], forceNew: true, reconnection: false, extraHeaders: cookie ? { cookie } : undefined });
  cleanup.push(() => socket.disconnect());
  const got = { wire: [] as string[], seatId: "", state: null as TRoomState | null };
  socket.on("room:joined", (j: { seatId: string }) => (got.seatId = j.seatId));
  socket.on("state:full-sync", (s: { state: TRoomState }) => {
    got.wire.push(JSON.stringify(s));
    got.state = s.state;
  });
  socket.on("room:event", (e: RoomEvent) => got.wire.push(JSON.stringify(e)));
  const emit = (name: string, payload?: unknown) => new Promise<{ ok: boolean; code?: string; id?: string }>((res) => socket.emit(name, payload, res));
  return { got, emit };
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 300 && !check(); i += 1) await new Promise((r) => setTimeout(r, 10));
  expect(check()).toBe(true);
};

describe("comms over the socket (COM-01…03)", () => {
  it("a channel and its messages reach its members only; a private line its two ends; a newcomer's sync carries neither", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    expect(await w.emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: true });
    const [a, b] = [client(url), client(url)];
    expect(await a.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" })).toEqual({ ok: true });
    expect(await b.emit("room:join", { as: "player", code: room.code, displayName: "KAI" })).toEqual({ ok: true });
    await until(() => !!a.got.seatId && !!b.got.seatId);
    const wardenSeat = w.got.state!.seats.find((s) => s.role === "warden")!.id;

    // ENGINEERING holds MOTH alone; its ack names it.
    const open = await w.emit("comms:channel-open", { name: "ENGINEERING", memberIds: [a.got.seatId] });
    expect(open).toMatchObject({ ok: true, id: expect.any(String) });
    expect(await a.emit("comms:message", { channelId: open.id, body: "Coolant readings are off." })).toMatchObject({ ok: true });
    expect(await b.emit("comms:message", { channelId: open.id, body: "KAI KNOCKING" })).toEqual({ ok: false, code: "NO_SUCH_CHANNEL" });
    // Private lines, both ways.
    expect(await b.emit("comms:message", { toSeatId: wardenSeat, body: "KAI ASKS QUIETLY" })).toMatchObject({ ok: true });
    expect(await w.emit("comms:message", { toSeatId: b.got.seatId, body: "WARDEN ANSWERS KAI" })).toMatchObject({ ok: true });
    expect(await a.emit("comms:message", { toSeatId: b.got.seatId, body: "psst" })).toEqual({ ok: false, code: "NO_SUCH_SEAT" });

    await until(() => ["Coolant readings are off.", "KAI ASKS QUIETLY", "WARDEN ANSWERS KAI"].every((x) => w.got.wire.join().includes(x)));
    await until(() => a.got.wire.join().includes("Coolant readings are off.") && b.got.wire.join().includes("WARDEN ANSWERS KAI"));
    // MOTH has ENGINEERING and none of KAI's line; KAI has their line and nothing of ENGINEERING, not even its name.
    expect(a.got.wire.join()).not.toMatch(/KAI ASKS QUIETLY|WARDEN ANSWERS KAI/);
    expect(b.got.wire.join()).toContain("KAI ASKS QUIETLY");
    expect(b.got.wire.join()).not.toMatch(/ENGINEERING|Coolant readings/);

    // A player who joins now gets neither in their sync; the Warden's sync has it all.
    const c = client(url);
    expect(await c.emit("room:join", { as: "player", code: room.code, displayName: "LATE" })).toEqual({ ok: true });
    await until(() => !!c.got.state);
    expect(c.got.wire.join()).not.toMatch(/ENGINEERING|Coolant readings|KAI ASKS QUIETLY|WARDEN ANSWERS KAI/);
    const w2 = client(url, cookie);
    expect(await w2.emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: true });
    await until(() => !!w2.got.state);
    expect(w2.got.state!.channels.map((x) => x.name)).toEqual(["ENGINEERING"]);
    expect(w2.got.state!.messages.map((m) => m.body)).toEqual(["Coolant readings are off.", "KAI ASKS QUIETLY", "WARDEN ANSWERS KAI"]);

    // Players can't open or close channels.
    expect(await a.emit("comms:channel-close", { channelId: open.id })).toEqual({ ok: false, code: "FORBIDDEN" });
  });
});
