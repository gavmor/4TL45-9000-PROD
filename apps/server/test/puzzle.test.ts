import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { io as connect, type Socket } from "socket.io-client";
import type { RoomEvent, TRoomState } from "@4tl45/shared";
import { openDb } from "../src/db.js";
import { buildServer } from "../src/http.js";

// Issue #13 (PUZ-02, PUZ-04, PUZ-08) against the real server: a run's answer reaches no socket but the Warden's, a
// player outside it hears nothing of it, and the server's clock pauses it while its solver is offline and ends it at 0:00.

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

function client(url: string, headers?: Record<string, string>) {
  const socket: Socket = connect(url, { transports: ["websocket"], forceNew: true, reconnection: false, extraHeaders: headers });
  cleanup.push(() => socket.disconnect());
  const wire: string[] = [];
  const events: RoomEvent[] = [];
  const state = { now: null as TRoomState | null };
  socket.on("room:event", (e: RoomEvent) => (wire.push(JSON.stringify(e)), events.push(e)));
  socket.on("state:full-sync", (s: { state: TRoomState }) => (wire.push(JSON.stringify(s)), (state.now = s.state)));
  const joined = { seatId: "", resumeToken: "" };
  socket.on("room:joined", (j: { seatId: string; resumeToken?: string }) => Object.assign(joined, j));
  const emit = (name: string, payload?: unknown) => new Promise<{ ok: boolean; code?: string; id?: string }>((res) => socket.emit(name, payload, res));
  return { socket, wire, events, emit, joined };
}
const until = async (check: () => boolean) => {
  for (let i = 0; i < 400 && !check(); i += 1) await new Promise((r) => setTimeout(r, 10));
  expect(check()).toBe(true);
};
type Run = { result: string | null; offline: boolean };
const lastRun = (c: ReturnType<typeof client>) => c.events.flatMap((e) => (e.fact.t === "puzzle:run" ? [e.fact.run as Run] : [])).at(-1);

describe("puzzles on the wire (issue #13)", () => {
  it("only the solver and watchers hear a run, never its code; the clock pauses offline and ends it at 0:00", async () => {
    const app = await buildServer({ db: openDb(":memory:"), auth: { secret: "s", publicBaseUrl: "http://localhost" } });
    cleanup.push(() => app.close());
    const cookie = String((await app.inject("/api/auth/me")).headers["set-cookie"]).split(";")[0]!;
    const room = (await app.inject({ method: "POST", url: "/api/rooms", headers: { cookie }, payload: { name: "VAULT ROOM", mode: "oneshot" } })).json() as { id: string; code: string };
    await app.listen({ port: 0, host: "127.0.0.1" });
    const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const w = client(base, { cookie });
    const [p1, p2, p3] = [client(base), client(base), client(base)];
    await w.emit("room:join", { as: "warden", roomId: room.id });
    for (const [p, name] of [[p1, "MOTH"], [p2, "KAI"], [p3, "VEX"]] as const) await p.emit("room:join", { as: "player", code: room.code, displayName: name });
    await until(() => [p1, p2, p3].every((p) => p.joined.seatId !== ""));

    const saved = await w.emit("puzzle:save", { name: "VAULT", type: "keypad", keypad: { code: "4719", length: 4, feedback: "inPlace" }, attempts: null, lockout: "fail", timeMs: 10_000, hints: 1 });
    expect(saved).toMatchObject({ ok: true, id: expect.any(String) });
    const armed = await w.emit("puzzle:arm", { puzzleId: saved.id, solverSeatId: p1.joined.seatId, watcherSeatIds: [p2.joined.seatId] });
    expect(armed).toMatchObject({ ok: true, id: expect.any(String) });
    await until(() => p2.wire.some((x) => x.includes("puzzle:run")));
    expect(await p1.emit("puzzle:move", { runId: armed.id, input: "4710" })).toEqual({ ok: true });
    expect(await p2.emit("puzzle:move", { runId: armed.id, input: "4719" })).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(await p3.emit("puzzle:move", { runId: armed.id, input: "4719" })).toEqual({ ok: false, code: "NO_SUCH_RUN" });
    await w.emit("puzzle:control", { runId: armed.id, action: "hint" });
    await until(() => p1.wire.some((x) => x.includes('"revealed":[{')));

    // The solver drops: the clock stops on the server within a second, and goes on when they're back.
    p1.socket.disconnect();
    await until(() => lastRun(w)?.offline === true);
    const back = client(base);
    expect(await back.emit("room:join", { as: "player", code: room.code, resumeToken: p1.joined.resumeToken })).toMatchObject({ ok: true });
    await until(() => lastRun(w)?.offline === false);
    await w.emit("puzzle:control", { runId: armed.id, action: "fail" });
    await until(() => lastRun(p2)?.result === "failed");

    for (const p of [p1, p2, p3, back]) expect(p.wire.join()).not.toContain("4719");
    expect(p3.wire.join()).not.toMatch(/puzzle:|"VAULT"|"puzzleRuns":\[\{/);
    expect(w.wire.join()).toContain("4719");
  });

  it("the clock ends a run at 0:00 with no move", async () => {
    const app = await buildServer({ db: openDb(":memory:"), auth: { secret: "s", publicBaseUrl: "http://localhost" } });
    cleanup.push(() => app.close());
    const cookie = String((await app.inject("/api/auth/me")).headers["set-cookie"]).split(";")[0]!;
    const room = (await app.inject({ method: "POST", url: "/api/rooms", headers: { cookie }, payload: { name: "BOMB ROOM", mode: "oneshot" } })).json() as { id: string; code: string };
    await app.listen({ port: 0, host: "127.0.0.1" });
    const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const w = client(base, { cookie });
    const p1 = client(base);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    await p1.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" });
    await until(() => p1.joined.seatId !== "");
    const saved = await w.emit("puzzle:save", { name: "BOMB", type: "keypad", keypad: { code: null, length: 4, feedback: "none" }, attempts: 3, lockout: "fail", timeMs: 10_000, hints: 0 });
    const armed = await w.emit("puzzle:arm", { puzzleId: saved.id, solverSeatId: p1.joined.seatId });
    await w.emit("puzzle:control", { runId: armed.id, action: "time", byMs: -9_800 });
    await until(() => lastRun(p1)?.result === "timeout");
    expect(await p1.emit("puzzle:move", { runId: armed.id, input: "0000" })).toEqual({ ok: false, code: "ENDED" });
  });
});
