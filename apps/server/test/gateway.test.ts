import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { io as connect, type Socket } from "socket.io-client";
import { type RoomEvent, type Rng, type TCharacter, type TRoomState, reduce } from "@4tl45/shared";
import { Auth } from "../src/auth.js";
import { loadPack } from "../src/content.js";
import { openDb } from "../src/db.js";
import { buildServer } from "../src/http.js";

// The live connection (ACC-01, 05, 06, 08) against a real server, with socket.io-client. Adapted from the
// legacy gateway suite, plus the Warden joining by room id (#55).

type Ack = { ok: boolean; code?: string; id?: string };
interface Joined {
  seatId: string;
  role: string;
  roomCode: string;
  resumeToken: string | null;
}
interface Sync {
  state: TRoomState;
  log: RoomEvent[];
  serverTime: number;
  logSize?: { bytes: number; budget: number };
}

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

async function setup(opts: { rng?: Rng; logBudget?: number } = {}) {
  const db = openDb(":memory:");
  const content = loadPack(fileURLToPath(new URL("../../../content-packs/generic", import.meta.url)));
  const app = await buildServer({ db, content, rng: opts.rng, logBudget: opts.logBudget, auth: { secret: "s", publicBaseUrl: "http://localhost" } });
  await app.listen({ port: 0, host: "127.0.0.1" });
  cleanup.push(() => app.close());
  const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const wardenCookie = async () => String((await app.inject("/api/auth/me")).headers["set-cookie"]).split(";")[0]!;
  const cookie = await wardenCookie();
  const room = (await app.inject({ method: "POST", url: "/api/rooms", headers: { cookie }, payload: { name: "MV KESTREL DRIFT", mode: "oneshot" } })).json() as {
    id: string;
    code: string;
  };
  return { app, db, url, cookie, room, wardenCookie };
}

/** A client that records everything it receives and folds the room's events, as the real store will. */
function client(url: string, cookie?: string) {
  const socket: Socket = connect(url, { transports: ["websocket"], forceNew: true, reconnection: false, extraHeaders: cookie ? { cookie } : undefined });
  cleanup.push(() => socket.disconnect());
  const got = { events: [] as RoomEvent[], kicked: null as null | { reason: string }, joined: null as Joined | null, sync: null as Sync | null, state: null as TRoomState | null };
  socket.on("room:joined", (j: Joined) => (got.joined = j));
  socket.on("state:full-sync", (s: Sync) => {
    got.sync = s;
    got.state = s.state;
  });
  socket.on("room:event", (e: RoomEvent) => {
    got.events.push(e);
    if (got.state) got.state = reduce(got.state, e);
  });
  socket.on("room:kicked", (k: { reason: string }) => (got.kicked = k));
  const emit = (name: string, payload?: unknown) => new Promise<Ack>((res) => socket.emit(name, payload, res));
  return { socket, got, emit };
}

const until = async (check: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 10));
  }
};
const facts = (c: ReturnType<typeof client>) => c.got.events.map((e) => e.fact.t);

describe("joining", () => {
  it("the Warden joins their own room by id; nobody else can, and a code never makes a Warden (#55)", async () => {
    const { url, cookie, room, wardenCookie } = await setup();
    const w = client(url, cookie);
    expect(await w.emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: true });
    expect(w.got.joined).toEqual({ seatId: "warden", role: "warden", roomCode: room.code, resumeToken: null });
    expect(w.got.sync!.state.seats).toEqual([{ id: "warden", displayName: "WARDEN", role: "warden", connected: true, characterId: null }]);

    expect(await client(url, await wardenCookie()).emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(await client(url).emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(await client(url, cookie).emit("room:join", { as: "warden", code: room.code })).toEqual({ ok: false, code: "BAD_PAYLOAD" });
    expect(await w.emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: false, code: "ALREADY_JOINED" });
  });

  it("players join with the code and a callsign; the table hears it; only the player gets their resume token", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const p = client(url);
    expect(await p.emit("room:join", { as: "player", code: room.code.toLowerCase(), displayName: " Sparrow " })).toEqual({ ok: true });
    expect(p.got.joined).toMatchObject({ role: "player", roomCode: room.code, resumeToken: expect.any(String) });
    await until(() => facts(w).includes("seat:joined"));
    const event = w.got.events.find((e) => e.fact.t === "seat:joined")!;
    expect(event.fact).toEqual({ t: "seat:joined", seat: { id: p.got.joined!.seatId, displayName: "Sparrow", role: "player", connected: true, characterId: null } });
    expect(JSON.stringify(w.got)).not.toContain(p.got.joined!.resumeToken!);

    const impostor = client(url);
    await impostor.emit("room:join", { as: "player", code: room.code, displayName: "warden" });
    expect(impostor.got.sync!.state.seats.find((s) => s.id === impostor.got.joined!.seatId)!.displayName).toBe("CREW");
    // Another player never sees Sparrow's token, in events or in their full sync (fog-of-war payload check).
    expect(JSON.stringify(impostor.got)).not.toContain(p.got.joined!.resumeToken!);
    expect(await client(url).emit("room:join", { as: "player", code: room.code })).toEqual({ ok: false, code: "CALLSIGN_REQUIRED" });
    expect(await client(url).emit("room:join", { as: "player", code: "ZZZZZZ", displayName: "X" })).toEqual({ ok: false, code: "NO_SUCH_VESSEL" });
  });

  it("a logout ends the Warden sockets it signed in: no intent, no event, no way back with the old cookie (external review F-15)", async () => {
    const { app, db, url, cookie, room } = await setup();
    const [a, b] = [client(url, cookie), client(url, cookie)];
    for (const w of [a, b]) expect(await w.emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: true });
    await app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie } });
    // An intent is refused and its socket closes (the console redials and hears FORBIDDEN).
    expect(await a.emit("notes:set", { notes: "after the logout" })).toEqual({ ok: false, code: "NOT_JOINED" });
    await until(() => !a.socket.connected);
    expect(db.prepare("SELECT COUNT(*) AS n FROM events WHERE fact LIKE '%notes:set%'").get()).toEqual({ n: 0 });
    // The next event closes the other socket without reaching it.
    const heard = b.got.events.length;
    await client(url).emit("room:join", { as: "player", code: room.code, displayName: "Ripley" });
    await until(() => !b.socket.connected);
    expect(b.got.events).toHaveLength(heard);
    expect(await client(url, cookie).emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: false, code: "FORBIDDEN" });
  });

  it("only the Warden's full sync says when the room was last active (the one-shot expiry)", async () => {
    const { url, cookie, room } = await setup();
    const p = client(url);
    await p.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" });
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const lastActiveAt = (w.got.sync as Sync & { lastActiveAt?: number }).lastActiveAt;
    expect(lastActiveAt).toBe(w.got.sync!.log.at(-1)!.ts);
    expect(p.got.sync).not.toHaveProperty("lastActiveAt");
  });

  it("refuses a 9th crew member", async () => {
    const { url, room } = await setup();
    for (let i = 0; i < 8; i++) expect((await client(url).emit("room:join", { as: "player", code: room.code, displayName: `C${i}` })).ok).toBe(true);
    expect(await client(url).emit("room:join", { as: "player", code: room.code, displayName: "C9" })).toEqual({ ok: false, code: "FULL" });
  });

  it("locks out an address after 12 failed joins, socket and REST check alike", async () => {
    const { app, url, room } = await setup();
    const c = client(url);
    for (let i = 0; i < 12; i++) await c.emit("room:join", { as: "player", code: "ZZZZZZ", displayName: "X" });
    expect(await c.emit("room:join", { as: "player", code: room.code, displayName: "X" })).toEqual({ ok: false, code: "RATE_LIMITED" });
    expect((await app.inject(`/api/rooms/${room.code}`)).statusCode).toBe(429);
  });
});

describe("privacy on the wire", () => {
  it("never sends the Warden's account id to anyone: actors are seats, or nobody", async () => {
    const { url, db, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const p = client(url);
    await p.emit("room:join", { as: "player", code: room.code, displayName: "P" });
    await w.emit("room:keep", { kept: true });
    await until(() => facts(p).includes("room:kept"));
    expect(p.got.sync!.log[0]).toMatchObject({ actorId: null, fact: { t: "room:created" } });
    for (const { id } of db.prepare("SELECT id FROM wardens").all() as { id: string }[]) {
      expect(JSON.stringify(p.got)).not.toContain(id);
      expect(JSON.stringify(w.got)).not.toContain(id);
    }
  });
});

describe("staying in the room", () => {
  it("a dropped player resumes the same seat and ends with exactly the table's state (M2 exit test)", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const a = client(url);
    const b = client(url);
    await a.emit("room:join", { as: "player", code: room.code, displayName: "A" });
    await b.emit("room:join", { as: "player", code: room.code, displayName: "B" });
    const { seatId, resumeToken } = a.got.joined!;

    a.socket.disconnect();
    await until(() => b.got.state!.seats.find((s) => s.id === seatId)?.connected === false);
    await w.emit("room:settings", { sheetLock: true, selfDamage: false, defaultRollVisibility: "warden" });

    const back = client(url);
    expect(await back.emit("room:join", { as: "player", code: room.code, resumeToken })).toEqual({ ok: true });
    expect(back.got.joined).toMatchObject({ seatId, resumeToken });
    await until(() => b.got.state!.seats.find((s) => s.id === seatId)?.connected === true);
    expect(back.got.state).toEqual(b.got.state);
    expect(back.got.state!.room.settings.sheetLock).toBe(true);
    expect(back.got.state!.seats.filter((s) => s.role === "player")).toHaveLength(2);
  });

  it("leaving detaches first, frees the seat and kills the resume token", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const p = client(url);
    await p.emit("room:join", { as: "player", code: room.code, displayName: "P" });
    expect(await p.emit("room:leave")).toEqual({ ok: true });
    await until(() => facts(w).includes("seat:left"));
    expect(await p.emit("room:keep", { kept: true })).toEqual({ ok: false, code: "NOT_JOINED" });
    expect(await client(url).emit("room:join", { as: "player", code: room.code, resumeToken: p.got.joined!.resumeToken })).toEqual({ ok: false, code: "CALLSIGN_REQUIRED" });
  });

  it("kick: the seat goes, the token dies, the address is banned for the room; the Warden never is", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const p = client(url);
    await p.emit("room:join", { as: "player", code: room.code, displayName: "TROLL" });
    const { seatId, resumeToken } = p.got.joined!;
    expect(await p.emit("room:kick", { seatId })).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(await w.emit("room:kick", { seatId: "warden" })).toEqual({ ok: false, code: "NO_SUCH_SEAT" });

    expect(await w.emit("room:kick", { seatId })).toEqual({ ok: true });
    await until(() => p.got.kicked !== null && !p.socket.connected);
    expect(p.got.kicked).toEqual({ reason: "KICKED" });
    expect(w.got.state!.seats.some((s) => s.id === seatId)).toBe(false);
    expect(await client(url).emit("room:join", { as: "player", code: room.code, resumeToken })).toEqual({ ok: false, code: "KICKED" });
    expect(await client(url).emit("room:join", { as: "player", code: room.code, displayName: "TROLL2" })).toEqual({ ok: false, code: "KICKED" });
    // Same address (127.0.0.1) as the troll, and still let in.
    w.socket.disconnect();
    expect(await client(url, cookie).emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: true });
  });

  it("a seat kicked while offline still bans its last address (external review F-04)", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const p = client(url);
    await p.emit("room:join", { as: "player", code: room.code, displayName: "TROLL" });
    const { seatId } = p.got.joined!;
    p.socket.disconnect();
    await until(() => w.got.state!.seats.find((s) => s.id === seatId)?.connected === false);
    expect(await w.emit("room:kick", { seatId })).toEqual({ ok: true });
    expect(await client(url).emit("room:join", { as: "player", code: room.code, displayName: "TROLL2" })).toEqual({ ok: false, code: "KICKED" });
  });

  it("a seat whose code was regenerated while it was away comes back by its token, and learns the new code (external review F-03)", async () => {
    const { app, url, cookie, room } = await setup();
    const p = client(url);
    await p.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" });
    const { seatId, resumeToken } = p.got.joined!;
    p.socket.disconnect();
    const fresh = (await app.inject({ method: "POST", url: `/api/rooms/${room.id}/code`, headers: { cookie } })).json() as { code: string };
    expect(fresh.code).not.toBe(room.code);

    const back = client(url);
    expect(await back.emit("room:join", { as: "player", code: room.code, resumeToken })).toEqual({ ok: true });
    expect(back.got.joined).toMatchObject({ seatId, roomCode: fresh.code });
    expect(back.got.state!.seats.filter((s) => s.role === "player")).toHaveLength(1);
    // Without a live token the old code is still unknown, and a made-up token gets nothing.
    expect(await client(url).emit("room:join", { as: "player", code: room.code, displayName: "NEW" })).toEqual({ ok: false, code: "NO_SUCH_VESSEL" });
    expect(await client(url).emit("room:join", { as: "player", code: room.code, resumeToken: "not-a-token", displayName: "NEW" })).toEqual({ ok: false, code: "NO_SUCH_VESSEL" });
  });
});

describe("two tabs on one seat (external review F-03, F-14)", () => {
  it("leaving from one tab closes the others: none keeps reading the room or acting off the roster", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const a = client(url);
    await a.emit("room:join", { as: "player", code: room.code, displayName: "Ripley" });
    const b = client(url);
    expect(await b.emit("room:join", { as: "player", code: room.code, resumeToken: a.got.joined!.resumeToken })).toEqual({ ok: true });
    expect(b.got.joined!.seatId).toBe(a.got.joined!.seatId);

    expect(await a.emit("room:leave")).toEqual({ ok: true });
    await until(() => b.got.kicked !== null && !b.socket.connected);
    expect(b.got.kicked).toEqual({ reason: "LEFT" });
    await until(() => w.got.state!.seats.length === 1);
    const heard = w.got.events.length;
    // Nothing more from that seat: the Warden's room stays as it was.
    await new Promise((r) => setTimeout(r, 50));
    expect(w.got.events).toHaveLength(heard);
  });

  it("a seat holds at most four sockets: a fifth replaces the oldest, so tabs can't multiply the per-socket limits", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const first = client(url);
    await first.emit("room:join", { as: "player", code: room.code, displayName: "Ripley" });
    const token = first.got.joined!.resumeToken;
    const more = [client(url), client(url), client(url), client(url)];
    for (const c of more) expect(await c.emit("room:join", { as: "player", code: room.code, resumeToken: token })).toEqual({ ok: true });
    await until(() => first.got.kicked !== null && !first.socket.connected);
    expect(first.got.kicked).toEqual({ reason: "REPLACED" });
    // The seat itself stays: the newer tabs are on it, and nobody heard it drop.
    expect(more.every((c) => c.socket.connected)).toBe(true);
    expect(await more[3]!.emit("state:resync")).toEqual({ ok: true });
    expect(w.got.state!.seats.find((x) => x.id === first.got.joined!.seatId)?.connected).toBe(true);
  });

  it("state:resync is acknowledged like any intent, and only for a socket still in the room", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    expect(await w.emit("state:resync")).toEqual({ ok: false, code: "NOT_JOINED" });
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const syncs = w.got.sync;
    expect(await w.emit("state:resync")).toEqual({ ok: true });
    expect(w.got.sync).not.toBe(syncs);
  });

  it("net:ping answers at once, in a room or not, and sends no state (the crew CONFIG's latency, SET-01)", async () => {
    const { url } = await setup();
    const c = client(url);
    expect(await c.emit("net:ping")).toEqual({ ok: true });
    expect(c.got.sync).toBeFalsy();
  });
});

describe("a kick ban and a shared address", () => {
  it("stops new seats from the kicked address, but a player already seated there can still resume", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const friend = client(url);
    await friend.emit("room:join", { as: "player", code: room.code, displayName: "FRIEND" });
    const troll = client(url);
    await troll.emit("room:join", { as: "player", code: room.code, displayName: "TROLL" });
    await w.emit("room:kick", { seatId: troll.got.joined!.seatId });
    await until(() => troll.got.kicked !== null);

    // Everyone here is 127.0.0.1, like a table on one home network behind one public IP.
    const { seatId, resumeToken } = friend.got.joined!;
    friend.socket.disconnect();
    await until(() => w.got.state!.seats.find((s) => s.id === seatId)?.connected === false);
    const back = client(url);
    expect(await back.emit("room:join", { as: "player", code: room.code, resumeToken })).toEqual({ ok: true });
    expect(back.got.joined!.seatId).toBe(seatId);
    expect(await client(url).emit("room:join", { as: "player", code: room.code, displayName: "NEWCOMER" })).toEqual({ ok: false, code: "KICKED" });
  });
});

describe("the Warden's room controls", () => {
  it("sessions, settings and KEEP are the Warden's; everyone hears them", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const p = client(url);
    await p.emit("room:join", { as: "player", code: room.code, displayName: "P" });
    expect(await p.emit("session:start")).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(await p.emit("room:settings", { sheetLock: true, selfDamage: true, defaultRollVisibility: "public" })).toEqual({ ok: false, code: "FORBIDDEN" });

    expect(await w.emit("session:end")).toEqual({ ok: false, code: "NOT_LIVE" });
    expect(await w.emit("session:start")).toEqual({ ok: true });
    await until(() => facts(p).includes("room:settings"));
    expect(p.got.state!.room.settings.sheetLock).toBe(true); // CRW-03: START SESSION locks the sheets
    expect(await w.emit("session:start")).toEqual({ ok: false, code: "ALREADY_LIVE" });
    expect(await w.emit("session:end", { keep: true })).toEqual({ ok: true });
    await until(() => facts(p).includes("room:kept"));
    expect(p.got.state!.room).toMatchObject({ session: 1, status: "ended", kept: true });
    expect(await w.emit("room:settings", { sheetLock: "yes" })).toEqual({ ok: false, code: "BAD_PAYLOAD" });
  });

  it("the Warden's notes, every one of them, reach only the Warden, live and in a sync, and outlast a session (NOT-01, NOT-03)", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const p = client(url);
    await p.emit("room:join", { as: "player", code: room.code, displayName: "P" });
    expect(await p.emit("notes:set", { notes: "mine" })).toEqual({ ok: false, code: "FORBIDDEN" });

    expect(await w.emit("session:start")).toEqual({ ok: true });
    expect(await w.emit("notes:set", { notes: "THE ANDROID IS LYING" })).toEqual({ ok: true });
    // A second note, named: the ack names it, as a screen follows it.
    const added = await w.emit("note:add", { name: "ROSS IN B1" });
    expect(added).toEqual({ ok: true, id: expect.any(String) });
    expect(await w.emit("notes:set", { noteId: (added as { id: string }).id, notes: "HE RESET THE SWITCH" })).toEqual({ ok: true });
    await until(() => JSON.stringify(w.got.state!.notes).includes("HE RESET"));
    expect(w.got.state!.notes).toEqual([{ id: "main", name: "", text: "THE ANDROID IS LYING" }, { id: (added as { id: string }).id, name: "ROSS IN B1", text: "HE RESET THE SWITCH" }]);
    expect(await w.emit("session:end")).toEqual({ ok: true });
    await until(() => facts(p).includes("session:ended"));
    for (const secret of ["ANDROID", "ROSS IN B1", "HE RESET"]) expect(JSON.stringify(p.got.events)).not.toContain(secret);

    // A fresh sync: the player's has no notes; the Warden's, after the session, still does.
    const p2 = client(url);
    await p2.emit("room:join", { as: "player", code: room.code, displayName: "Q" });
    await until(() => p2.got.sync !== null);
    for (const secret of ["ANDROID", "ROSS IN B1", "HE RESET"]) expect(JSON.stringify(p2.got.sync)).not.toContain(secret);
    w.socket.disconnect();
    const w2 = client(url, cookie);
    await w2.emit("room:join", { as: "warden", roomId: room.id });
    await until(() => w2.got.sync !== null);
    expect(w2.got.state!.notes.map((n) => n.text)).toEqual(["THE ANDROID IS LYING", "HE RESET THE SWITCH"]);
  });

  it("numbers a player's events on their own, so a gap never counts the Warden's hidden work; the Warden keeps the room's (PRD #78)", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const p = client(url);
    await p.emit("room:join", { as: "player", code: room.code, displayName: "P" });
    await until(() => p.got.sync !== null);
    // Two public changes with the Warden's notes, hidden from the table, saved between them.
    const lists = async (line: string) => expect(await w.emit("safety:lists", { lines: [line], veils: [] })).toEqual({ ok: true });
    await lists("SPIDERS");
    for (const notes of ["ONE", "TWO", "THREE"]) expect(await w.emit("notes:set", { notes })).toEqual({ ok: true });
    await lists("DROWNING");
    await until(() => p.got.events.filter((e) => e.fact.t === "safety:lists").length === 2 && w.got.events.filter((e) => e.fact.t === "safety:lists").length === 2);
    const run = (seqs: number[]) => [...new Set(seqs)].every((n, i, all) => n === all[0]! + i);
    const listed = (c: ReturnType<typeof client>) => c.got.events.filter((e) => e.fact.t === "safety:lists").map((e) => e.seq);
    // The player's numbers run on from their sync's with no gap; the Warden's skip the three notes saves.
    const synced = Math.max(0, ...p.got.sync!.log.map((e) => e.seq));
    expect(p.got.events[0]!.seq).toBe(synced + 1);
    expect(run(p.got.events.map((e) => e.seq))).toBe(true);
    expect(listed(p)[1]! - listed(p)[0]!).toBe(1);
    expect(listed(w)[1]! - listed(w)[0]!).toBe(4);
    // A resync numbers the player's history 1, 2, 3… again, the hidden events left out.
    p.got.sync = null;
    expect(await p.emit("state:resync")).toEqual({ ok: true });
    await until(() => p.got.sync !== null);
    const history = p.got.sync!.log.map((e) => e.seq);
    expect(history[0]).toBe(1);
    expect(run(history)).toBe(true);
    const again = p.got.sync!.log.filter((e) => e.fact.t === "safety:lists").map((e) => e.seq);
    expect(again[1]! - again[0]!).toBe(1);
  });

  it("REST changes reach the sockets: a new code, then a deleted room", async () => {
    const { app, url, cookie, room } = await setup();
    const p = client(url);
    await p.emit("room:join", { as: "player", code: room.code, displayName: "P" });
    const fresh = (await app.inject({ method: "POST", url: `/api/rooms/${room.id}/code`, headers: { cookie } })).json().code as string;
    await until(() => p.got.state!.room.code === fresh);
    expect(await client(url).emit("room:join", { as: "player", code: room.code, displayName: "LATE" })).toEqual({ ok: false, code: "NO_SUCH_VESSEL" });

    await app.inject({ method: "DELETE", url: `/api/rooms/${room.id}`, headers: { cookie } });
    await until(() => p.got.kicked !== null);
    expect(p.got.kicked).toEqual({ reason: "ROOM_DELETED" });
  });
});

describe("characters on the wire (CRW-01…03, CRW-05)", () => {
  it("the server rolls creation in the open, applies the pack's class, and hides the sheet from the other players", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const [a, b] = [client(url), client(url)];
    await a.emit("room:join", { as: "player", code: room.code, displayName: "Ripley" });
    await b.emit("room:join", { as: "player", code: room.code, displayName: "Parker" });
    await until(() => a.got.state?.seats.length === 3);

    const made = await a.emit("character:create", { name: "Ellen" });
    await until(() => a.got.state!.characters.length === 1);
    const id = a.got.state!.characters[0]!.id;
    // The ack names what it made, so the screen that asked follows its own character, never another's (external review F-19).
    expect(made).toEqual({ ok: true, id });
    for (const step of ["stats", "saves"]) expect(await a.emit("character:creation-roll", { characterId: id, step })).toEqual({ ok: true, id: expect.any(String) });
    // Rolled by the server, seen by the whole table (§5.12).
    await until(() => b.got.state!.rolls.filter((r) => r.kind === "creation").length === 7);
    expect(await b.emit("character:creation-roll", { characterId: id, step: "health" })).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(await a.emit("character:creation-class", { characterId: id, classId: "teamster" })).toEqual({ ok: true });
    expect(await a.emit("character:creation-roll", { characterId: id, step: "health" })).toEqual({ ok: true, id: expect.any(String) });
    expect(await a.emit("character:update", { characterId: id, patch: { notes: "SECRET PLAN" } })).toEqual({ ok: true });
    expect(await a.emit("character:commit", { characterId: id })).toEqual({ ok: true });
    await until(() => a.got.state!.characters[0]!.status === "active");
    const mine = a.got.state!.characters[0] as TCharacter; // the owner gets the full sheet
    expect(mine).toMatchObject({ classId: "teamster", wounds: { max: 2 }, notes: "SECRET PLAN" });
    expect(mine.stats.strength).toBeGreaterThanOrEqual(32); // 2d10+25 +5
    expect(mine.health.max).toBeGreaterThanOrEqual(11);

    // CRW-05: the other player's copy, live and on a full sync, is the roster projection only.
    for (const seen of [JSON.stringify(b.got.state), JSON.stringify(b.got.events)]) {
      expect(seen).not.toContain("SECRET PLAN");
      expect(seen).not.toContain('"stats"');
    }
    const late = client(url);
    await late.emit("room:join", { as: "player", code: room.code, displayName: "Lambert" });
    await until(() => late.got.sync !== null);
    expect(JSON.stringify(late.got.sync)).not.toContain("SECRET PLAN");
    expect(JSON.stringify(w.got.state)).toContain("SECRET PLAN");

    // Once the session starts, the core of the sheet is the Warden's.
    await w.emit("session:start");
    await until(() => a.got.state!.room.settings.sheetLock);
    expect(await a.emit("character:update", { characterId: id, patch: { stats: { ...mine.stats, strength: 99 } } })).toEqual({ ok: false, code: "LOCKED" });
    expect(await a.emit("character:update", { characterId: id, patch: { stress: { current: 4, min: 2 } } })).toEqual({ ok: true });
    expect(await w.emit("character:update", { characterId: id, patch: { stats: { ...mine.stats, strength: 99 } } })).toEqual({ ok: true });
  });

  it("a crewmate's private edit sends the other players nothing: an unchanged card would say when, and who", async () => {
    const { url, room, w, p, id } = await crewInPlay();
    const other = client(url);
    await other.emit("room:join", { as: "player", code: room.code, displayName: "Parker" });
    await until(() => other.got.state?.characters.length === 1);
    const heard = other.got.events.length;
    expect(await w.emit("character:update", { characterId: id, patch: { notes: "SECRET" } })).toEqual({ ok: true });
    await until(() => (p.got.state!.characters[0] as TCharacter).notes === "SECRET");
    expect(await w.emit("character:update", { characterId: id, patch: { name: "Ellen R" } })).toEqual({ ok: true });
    await until(() => other.got.state!.characters[0]!.name === "Ellen R");
    expect(other.got.events.slice(heard).map((e) => e.fact.t)).toEqual(["character:set"]);
  });
});

/** A table with the Warden and one player whose character the Warden has put in play. */
async function crewInPlay(opts: { rng?: Rng } = {}) {
  const ctx = await setup(opts);
  const w = client(ctx.url, ctx.cookie);
  await w.emit("room:join", { as: "warden", roomId: ctx.room.id });
  const p = client(ctx.url);
  await p.emit("room:join", { as: "player", code: ctx.room.code, displayName: "Ripley" });
  await until(() => w.got.state?.seats.length === 2);
  await w.emit("character:create", { name: "Ellen", seatId: p.got.joined!.seatId });
  await until(() => w.got.state!.characters.length === 1);
  const id = w.got.state!.characters[0]!.id;
  await w.emit("character:update", { characterId: id, patch: { skills: [{ id: "s1", name: "Zero-G", tier: "trained", packRef: null }] } });
  await w.emit("character:status", { characterId: id, status: "active" });
  await until(() => p.got.state!.characters[0]?.status === "active");
  return { ...ctx, w, p, id };
}
const d100s = (...rolls: number[]) => rolls.flatMap((r) => [Math.floor(r / 10), r % 10]);

describe("rolls on the wire (ROL-01, ROL-03, ROL-04)", () => {
  it("vectors 1–12 pass through the socket: the server computes the target and never takes one", async () => {
    const queue: number[] = [];
    const rng: Rng = () => {
      const v = queue.shift();
      if (v === undefined) throw new Error("unscripted die");
      return v;
    };
    const { w, p, id } = await crewInPlay({ rng });
    const stats = (w.got.state!.characters[0] as TCharacter).stats;
    // #, Strength, Trained skill, advantage, d100s, kept, outcome (PRD §5.15).
    const VECTORS: [number, number, boolean, string, number[], number, string][] = [
      [1, 35, true, "none", [43], 43, "success"],
      [2, 35, true, "none", [44], 44, "critSuccess"],
      [3, 35, true, "none", [55], 55, "critFailure"],
      [4, 35, true, "none", [45], 45, "failure"],
      [5, 85, true, "none", [92], 92, "failure"],
      [6, 85, true, "none", [88], 88, "critSuccess"],
      [7, 0, false, "none", [0], 0, "critSuccess"],
      [8, 85, true, "none", [99], 99, "critFailure"],
      [9, 14, false, "adv", [22, 56], 56, "failure"],
      [10, 50, false, "adv", [44, 12], 44, "critSuccess"],
      [11, 50, false, "dis", [55, 70], 55, "critFailure"],
      [12, 50, false, "none", [30], 30, "success"]
    ];
    for (const [n, strength, skilled, advantage, dice, kept, outcome] of VECTORS) {
      await w.emit("character:update", { characterId: id, patch: { stats: { ...stats, strength }, stress: { current: 2, min: 2 } } });
      queue.push(...d100s(...dice));
      const ask = { characterId: id, kind: "stat", key: "strength", advantage, ...(skilled ? { skillId: "s1" } : {}) };
      const ack = await p.emit("roll:check", ask);
      await until(() => p.got.state!.rolls.length === n);
      // The ack names the roll it logged, so the crew terminal's result card follows it.
      expect(ack, `vector ${n}`).toEqual({ ok: true, id: p.got.state!.rolls.at(-1)!.id });
      expect(p.got.state!.rolls.at(-1), `vector ${n}`).toMatchObject({ target: strength + (skilled ? 10 : 0), dice, kept, outcome });
      const failed = outcome === "failure" || outcome === "critFailure";
      expect(p.got.state!.characters[0]!.stress.current, `vector ${n}`).toBe(failed ? 3 : 2);
    }
    expect(await p.emit("roll:check", { characterId: id, kind: "stat", key: "strength", target: 99 })).toEqual({ ok: false, code: "BAD_PAYLOAD" });
    expect(queue).toEqual([]);
  });

  it("a hidden Warden roll never reaches a player; a demand survives a reconnect and is answered once", async () => {
    const { url, room, w, p, id } = await crewInPlay();
    expect(await w.emit("roll:free", { formula: "1d10", label: "SECRET ROLL", visibility: "warden" })).toEqual({ ok: true });
    const fear = { kind: "save", key: "fear", skillAllowed: false, advantage: "none", label: "THE THING" };
    const asked = await w.emit("roll:demand", { seatIds: "all", request: fear });
    await until(() => p.got.state!.demands.length === 1);
    expect(asked).toEqual({ ok: true, id: p.got.state!.demands[0]!.id });
    expect(w.got.state!.rolls.map((r) => r.label)).toContain("SECRET ROLL");
    expect(JSON.stringify(p.got.events)).not.toContain("SECRET ROLL");

    // ROL-04: demand → reload → still pending.
    const token = p.got.joined!.resumeToken!;
    p.socket.disconnect();
    const back = client(url);
    expect(await back.emit("room:join", { as: "player", code: room.code, resumeToken: token })).toEqual({ ok: true });
    await until(() => back.got.sync !== null);
    expect(JSON.stringify(back.got.sync)).not.toContain("SECRET ROLL");
    const demand = back.got.sync!.state.demands[0]!;
    expect(demand).toMatchObject({ request: fear, doneBy: [] });
    expect(await back.emit("roll:check", { characterId: id, demandId: demand.id })).toEqual({ ok: true, id: expect.any(String) });
    await until(() => w.got.state!.demands[0]!.doneBy.length === 1);
    expect(await back.emit("roll:check", { characterId: id, demandId: demand.id })).toEqual({ ok: false, code: "ALREADY_ROLLED" });
    expect(await back.emit("roll:demand", { seatIds: "all", request: fear })).toEqual({ ok: false, code: "FORBIDDEN" });
  });
});

describe("the prompt queue on the wire (PAN-01, PAN-02)", () => {
  it("a critical failure raises a prompt only the Warden sees, that survives a reload; HOLD fires nothing, CONFIRM rolls in the open", async () => {
    const queue: number[] = [];
    const rng: Rng = () => {
      const v = queue.shift();
      if (v === undefined) throw new Error("unscripted die");
      return v;
    };
    const { url, cookie, room, w, p, id } = await crewInPlay({ rng });
    const stats = (w.got.state!.characters[0] as TCharacter).stats;
    await w.emit("character:update", { characterId: id, patch: { stats: { ...stats, strength: 35 } } });
    const critFail = async () => {
      queue.push(...d100s(55));
      expect(await p.emit("roll:check", { characterId: id, kind: "stat", key: "strength", skillId: "s1" })).toEqual({ ok: true, id: expect.any(String) });
    };
    await critFail();
    await until(() => w.got.state!.prompts.length === 1);
    expect(p.got.state!.prompts).toEqual([]);
    expect(JSON.stringify(p.got.events)).not.toContain("prompt:raised");

    // HOLD: the prompt goes, nothing is rolled.
    const rolls = w.got.state!.rolls.length;
    expect(await w.emit("prompt:resolve", { promptId: w.got.state!.prompts[0]!.id, action: "hold" })).toEqual({ ok: true });
    await until(() => w.got.state!.prompts.length === 0);
    expect(w.got.state!.rolls).toHaveLength(rolls);

    // Another one waits through a Warden reload, then CONFIRM rolls the d20 where the table sees it.
    await critFail();
    await until(() => w.got.state!.prompts.length === 1);
    w.socket.disconnect();
    const back = client(url, cookie);
    await back.emit("room:join", { as: "warden", roomId: room.id });
    await until(() => back.got.sync !== null);
    const prompt = back.got.sync!.state.prompts[0]!;
    expect(prompt).toMatchObject({ kind: "panic", reason: "critFailure", characterId: id });
    queue.push(19); // d20: 20, over any Stress: held
    expect(await back.emit("prompt:resolve", { promptId: prompt.id, action: "confirm" })).toEqual({ ok: true, id: expect.any(String) });
    await until(() => p.got.state!.rolls.some((r) => r.kind === "panic"));
    expect(p.got.state!.rolls.find((r) => r.kind === "panic")).toMatchObject({ dice: [20], outcome: "success", characterId: id });
    expect(await p.emit("panic:call", { characterIds: "all" })).toEqual({ ok: false, code: "FORBIDDEN" });

    // PAN-07: a player's request reaches the queue and that player, no one else, live or in a sync.
    const other = client(url);
    await other.emit("room:join", { as: "player", code: room.code, displayName: "Parker" });
    await until(() => other.got.sync !== null);
    expect(await p.emit("panic:request", { characterId: id })).toMatchObject({ ok: true });
    await until(() => back.got.state!.prompts.length === 1 && p.got.state!.prompts.length === 1);
    expect(p.got.state!.prompts[0]).toMatchObject({ kind: "panicRequest", characterId: id });
    const late = client(url);
    await late.emit("room:join", { as: "player", code: room.code, displayName: "Lambert" });
    await until(() => late.got.sync !== null);
    expect([other.got.state!.prompts, late.got.sync!.state.prompts]).toEqual([[], []]);
    expect(JSON.stringify([other.got.events, late.got.sync])).not.toContain("panicRequest");
    expect(await back.emit("prompt:resolve", { promptId: back.got.state!.prompts[0]!.id, action: "hold" })).toEqual({ ok: true });
    await until(() => p.got.state!.prompts.length === 0);
  });
});

describe("damage and death on the wire (DMG-01, DMG-04)", () => {
  it("a death save stays out of every player payload, live or in a sync, until someone checks vitals", async () => {
    const queue: number[] = [];
    const rng: Rng = () => {
      const v = queue.shift();
      if (v === undefined) throw new Error("unscripted die");
      return v;
    };
    const { url, room, w, p, id } = await crewInPlay({ rng });
    await w.emit("character:update", { characterId: id, patch: { health: { current: 5, max: 15 }, wounds: { current: 1, max: 2 } } });
    queue.push(2, 7); // the wound roll, then the death save: 7
    expect(await w.emit("damage:apply", { characterIds: [id], amount: 5, woundType: "gunshot" })).toEqual({ ok: true, id: expect.any(String) });
    await until(() => p.got.state!.characters[0]?.status === "dying");
    expect(w.got.state!.deathSaves).toEqual([expect.objectContaining({ characterId: id, result: 7, revealed: false })]);
    expect(p.got.state!.deathSaves).toEqual([]);
    // Players hear only that the last save no longer stands: never a result, nor the hidden record (external review F-22).
    expect(p.got.events.filter((e) => e.fact.t.startsWith("deathsave")).map((e) => e.fact)).toEqual([{ t: "deathsave:hidden", characterId: id }]);
    expect(JSON.stringify(p.got.events)).not.toContain('"result"');
    const late = client(url);
    await late.emit("room:join", { as: "player", code: room.code, displayName: "Parker" });
    await until(() => late.got.sync !== null);
    expect(late.got.sync!.state.deathSaves).toEqual([]);
    expect(JSON.stringify(late.got.sync)).not.toContain('"result"');

    // CHECK VITALS, from any crew: now the table sees it.
    expect(await late.emit("vitals:check", { characterId: id })).toEqual({ ok: true });
    await until(() => p.got.state!.deathSaves.length === 1);
    expect(p.got.state!.deathSaves[0]).toMatchObject({ result: 7, revealed: true });
    expect(w.got.state!.prompts.map((x) => x.kind)).toContain("deathSave");
  });
});

describe("safety on the wire (SAF-01, SAF-04)", () => {
  it("a signal reaches the Warden with no actor and no seat ID, and its event row holds none either", async () => {
    const { url, cookie, room, db } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const p = client(url);
    await p.emit("room:join", { as: "player", code: room.code, displayName: "Ripley" });
    const seatId = p.got.joined!.seatId;

    expect(await p.emit("safety:signal", { kind: "x", note: "skip it" })).toEqual({ ok: true });
    await until(() => w.got.events.some((e) => e.fact.t === "safety:signal"));
    const event = w.got.events.find((e) => e.fact.t === "safety:signal")!;
    expect(event.actorId).toBeNull();
    expect(JSON.stringify(event)).not.toContain(seatId);
    const rows = db.prepare("SELECT actor_id AS actor, fact FROM events WHERE room_id = ? AND fact LIKE '%safety:%'").all(room.id) as { actor: string | null; fact: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.actor).toBeNull();
    expect(rows[0]!.fact).not.toContain(seatId);
    // The other player hears nothing until the Warden acknowledges it.
    expect(p.got.events.some((e) => e.fact.t === "safety:signal")).toBe(false);

    // A few a minute per socket, kept in memory.
    expect(await p.emit("safety:signal", { kind: "pause" })).toEqual({ ok: true });
    expect(await p.emit("safety:suggest", { kind: "line", text: "rats" })).toEqual({ ok: true });
    expect(await p.emit("safety:signal", { kind: "x" })).toEqual({ ok: false, code: "RATE_LIMITED" });
    // Every safety row so far (two signals and a suggestion) is stored with no actor and no seat (leak audit 2026-10-17).
    const all = db.prepare("SELECT actor_id AS actor, fact FROM events WHERE room_id = ? AND fact LIKE '%safety:%'").all(room.id) as { actor: string | null; fact: string }[];
    expect(all.map((r) => JSON.parse(r.fact).t)).toEqual(["safety:signal", "safety:signal", "safety:suggested"]);
    for (const r of all) {
      expect(r.actor).toBeNull();
      expect(r.fact).not.toContain(seatId);
    }
  });

  it("a seat answers a check-in once; the Warden sees the tally, the table only that it's open", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const p = client(url);
    await p.emit("room:join", { as: "player", code: room.code, displayName: "Ripley" });
    expect(await w.emit("safety:checkin", { open: true })).toEqual({ ok: true });
    await until(() => p.got.state?.safety.checkin != null);
    const checkinId = p.got.state!.safety.checkin!.id;
    expect(await p.emit("safety:reply", { checkinId, level: "amber" })).toEqual({ ok: true });
    expect(await p.emit("safety:reply", { checkinId, level: "green" })).toEqual({ ok: false, code: "ALREADY_ANSWERED" });
    await until(() => w.got.state!.safety.checkin?.amber === 1);
    expect(p.got.state!.safety.checkin).toMatchObject({ green: 0, amber: 0, red: 0 });
  });
});

describe("ship events on the wire (ATM-01)", () => {
  it("a preset and a custom event reach their crew in under 500 ms and are logged; a targeted one reaches no one else", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const [p1, p2] = [client(url), client(url)];
    await p1.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" });
    await p2.emit("room:join", { as: "player", code: room.code, displayName: "WREN" });
    await until(() => p1.got.joined !== null && p2.got.joined !== null);
    const moth = p1.got.joined!.seatId;
    const fired = (c: ReturnType<typeof client>) => c.got.events.flatMap((e) => (e.fact.t === "event:fired" ? [e.fact.event] : []));

    const sent = Date.now();
    const alarm = await w.emit("event:broadcast", { templateKey: "alarm", headline: "ALARM", subline: "All crew to stations", mode: "takeover", severity: "warn", soundId: "alarm" });
    expect(alarm).toEqual({ ok: true, id: expect.any(String) });
    await until(() => fired(p1).length === 1 && fired(p2).length === 1);
    expect(Date.now() - sent).toBeLessThan(500);

    const whisper = await w.emit("event:broadcast", { templateKey: "custom", headline: "SOMETHING MOVED", mode: "ticker", severity: "danger", target: [moth] });
    await until(() => fired(p1).length === 2);
    expect(fired(p1)[1]).toMatchObject({ id: whisper.id, headline: "SOMETHING MOVED", target: [moth] });
    // Something every player hears, sent after: had the whisper gone to WREN, it would be there by then.
    expect(await w.emit("room:settings", { selfDamage: true })).toEqual({ ok: true });
    await until(() => facts(p2).includes("room:settings"));
    expect(JSON.stringify(p2.got.events)).not.toContain("SOMETHING MOVED");
    expect(await p1.emit("event:broadcast", { templateKey: "custom", headline: "MINE", mode: "ticker", severity: "warn" })).toEqual({ ok: false, code: "FORBIDDEN" });

    // Logged: a fresh sync's LOG tail and state carry both to MOTH, only the alarm to WREN.
    for (const [c, n] of [[p1, 2], [p2, 1]] as const) {
      c.got.sync = null;
      expect(await c.emit("state:resync")).toEqual({ ok: true });
      await until(() => c.got.sync !== null);
      expect(c.got.sync!.log.filter((e) => e.fact.t === "event:fired")).toHaveLength(n);
      expect(c.got.sync!.state.events).toHaveLength(n);
    }
  });
});

describe("countdowns on the wire (ATM-03)", () => {
  it("a self-destruct countdown survives a reconnect, on the server's clock; a Warden-only one never reaches a player", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    await w.emit("room:join", { as: "warden", roomId: room.id });
    const p = client(url);
    await p.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" });
    const { resumeToken } = p.got.joined!;

    const boom = (await w.emit("timer:start", { label: "SELF DESTRUCT", durationMs: 600_000, visibility: "all" })).id!;
    const secret = (await w.emit("timer:start", { label: "THE THING WAKES", durationMs: 300_000, visibility: "warden" })).id!;
    expect(await w.emit("timer:extend", { timerId: secret, byMs: 60_000 })).toEqual({ ok: true });
    expect(await w.emit("timer:stop", { timerId: secret })).toEqual({ ok: true });
    expect(await p.emit("timer:start", { label: "MINE", durationMs: 60_000, visibility: "all" })).toEqual({ ok: false, code: "FORBIDDEN" });
    await until(() => p.got.state!.timers.some((t) => t.id === boom));

    // The phone drops and comes back by its token: the countdown is as the server holds it, and the sync's clock says
    // how much is left.
    p.socket.disconnect();
    const back = client(url);
    expect(await back.emit("room:join", { as: "player", code: room.code, resumeToken })).toEqual({ ok: true });
    await until(() => back.got.sync !== null);
    const { state, serverTime } = back.got.sync!;
    expect(state.timers).toEqual(w.got.state!.timers.filter((t) => t.id === boom));
    expect(state.timers[0]!.endsAt - serverTime).toBeGreaterThan(590_000);
    expect(state.timers[0]!.endsAt - serverTime).toBeLessThanOrEqual(600_000);
    expect(JSON.stringify([p.got.events, back.got.sync])).not.toMatch(new RegExp(`${secret}|THE THING WAKES`));
  });
});

describe("the log budget (PRD #71)", () => {
  it("only the Warden learns the log's size; past the budget a live session plays on, but no new one starts and nothing is imported", async () => {
    const { app, url, cookie, room } = await setup({ logBudget: 8000 });
    const warden = client(url, cookie);
    expect((await warden.emit("room:join", { as: "warden", roomId: room.id })).ok).toBe(true);
    const player = client(url);
    expect((await player.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" })).ok).toBe(true);
    await until(() => !!warden.got.sync && !!player.got.sync);
    expect(warden.got.sync!.logSize).toMatchObject({ budget: 8000 });
    expect(warden.got.sync!.logSize!.bytes).toBeGreaterThan(0);
    expect(player.got.sync).not.toHaveProperty("logSize");

    expect((await warden.emit("session:start", {})).ok).toBe(true);
    for (const c of "abcd") expect((await warden.emit("notes:set", { notes: c.repeat(2000) })).ok).toBe(true);
    // Full, mid-session: play goes on, and the session ends as ever.
    expect(await warden.emit("roll:free", { formula: "1d10" })).toMatchObject({ ok: true });
    expect((await warden.emit("session:end", { survivors: [] })).ok).toBe(true);
    expect(await warden.emit("session:start", {})).toEqual({ ok: false, code: "LOG_FULL" });
    const imported = await app.inject({ method: "POST", url: `/api/rooms/${room.id}/import`, headers: { cookie }, payload: { characters: [], notes: [], channels: [] } });
    expect([imported.statusCode, imported.json()]).toEqual([409, { code: "LOG_FULL" }]);
    // Anyone else learns nothing of the room: the route's own 404.
    const stranger = await app.inject({ method: "POST", url: `/api/rooms/${room.id}/import`, payload: { characters: [], notes: [], channels: [] } });
    expect([stranger.statusCode, stranger.json()]).toEqual([404, { code: "NOT_FOUND" }]);
  });
});

describe("DELETE ACCOUNT (PRD #61, #72)", () => {
  it("takes the Warden's rooms (their players told), every session and link; a wrong email takes nothing; news stays", async () => {
    const { app, db, url } = await setup();
    const auth = new Auth(db, "s");
    const w = auth.createWarden("moth@example.com");
    const [cookie, other] = [`atl45_sid=${auth.startSession(w.id)}`, `atl45_sid=${auth.startSession(w.id)}`];
    const make = async (name: string) => (await app.inject({ method: "POST", url: "/api/rooms", headers: { cookie }, payload: { name, mode: "campaign" } })).json() as { id: string; code: string };
    const [a, b] = [await make("A"), await make("B")];
    auth.issueMagicToken("moth@example.com", w.id);
    db.prepare("INSERT INTO news (slug, title_en, body_en, author, status, updated_at) VALUES ('hello', 'Hello', 'Hi', 'MOTH', 'published', '2026-10-23T00:00:00Z')").run();
    const player = client(url);
    expect((await player.emit("room:join", { as: "player", code: a!.code, displayName: "ONE" })).ok).toBe(true);
    const gone = () => app.inject({ method: "DELETE", url: "/api/account", headers: { cookie }, payload: { email: "MOTH@example.com " } });
    // What is the Warden's (setup made another Warden's room, which stays).
    const n = (sql: string, ...args: string[]) => (db.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).get(...args) as { n: number }).n;
    const left = () => [
      n("rooms WHERE warden_id = ?", w.id),
      n("events WHERE room_id IN (?, ?)", a!.id, b!.id),
      n("sessions WHERE warden_id = ?", w.id),
      n("magic_tokens WHERE email = ?", w.email!),
      n("wardens WHERE id = ?", w.id),
      n("news")
    ];

    const wrong = await app.inject({ method: "DELETE", url: "/api/account", headers: { cookie }, payload: { email: "someone@example.com" } });
    expect([wrong.statusCode, wrong.json()]).toEqual([400, { code: "EMAIL_MISMATCH" }]);
    expect(left()[0]).toBe(2);

    const done = await gone();
    expect(done.json()).toEqual({ ok: true, rooms: 2 });
    expect(done.headers["set-cookie"]).toMatch(/^atl45_sid=; .*Max-Age=0/);
    await until(() => player.got.kicked?.reason === "ROOM_DELETED");
    expect(left()).toEqual([0, 0, 0, 0, 0, 1]);
    expect(n("rooms")).toBe(1);
    // The other browser is signed out too, and peeking mints nobody.
    expect((await app.inject({ url: "/api/auth/me?peek=1", headers: { cookie: other } })).json()).toEqual({ warden: null });
    const wardens = n("wardens");
    expect((await gone()).statusCode).toBe(401);
    expect(n("wardens")).toBe(wardens);
  });

  it("an anonymous Warden deletes its rooms and itself with no email to type", async () => {
    const { app, db, cookie } = await setup();
    const res = await app.inject({ method: "DELETE", url: "/api/account", headers: { cookie }, payload: {} });
    expect(res.json()).toEqual({ ok: true, rooms: 1 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM wardens UNION ALL SELECT COUNT(*) FROM rooms").all()).toEqual([{ n: 0 }, { n: 0 }]);
  });
});

describe("failures stay contained", () => {
  it("a database failure during a join is answered, not a crash", async () => {
    const { app, db, url, room } = await setup();
    db.close();
    expect(await client(url).emit("room:join", { as: "player", code: room.code, displayName: "X" })).toEqual({ ok: false, code: "SERVER_ERROR" });
    expect((await app.inject("/healthz")).statusCode).toBe(200);
  });
});

describe("guards", () => {
  it("survives a non-function ack, refuses intents before a join, and stops a flood", async () => {
    const { app, url } = await setup();
    const c = client(url);
    c.socket.emit("room:leave", {}, 1);
    c.socket.emit("room:join", "garbage", "not a function");
    expect((await app.inject("/healthz")).statusCode).toBe(200);
    expect(await c.emit("room:keep", { kept: true })).toEqual({ ok: false, code: "NOT_JOINED" });
    for (let i = 0; i < 58; i++) await c.emit("room:keep", { kept: true });
    expect(await c.emit("room:keep", { kept: true })).toEqual({ ok: false, code: "RATE_LIMITED" });
  });

  it("the intent budget is the seat's: its new socket doesn't start afresh, another seat's isn't touched (deep review R-005)", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    expect((await w.emit("room:join", { as: "warden", roomId: room.id })).ok).toBe(true);
    const a = client(url);
    expect((await a.emit("room:join", { as: "player", code: room.code, displayName: "ONE" })).ok).toBe(true);
    const token = a.got.joined!.resumeToken!;
    // The join came before the seat existed (by socket); 60 by the seat, then refused.
    const msg = { toSeatId: "warden", body: "x" };
    for (let i = 0; i < 60; i++) expect((await a.emit("comms:message", msg)).ok).toBe(true);
    expect(await a.emit("comms:message", msg)).toEqual({ ok: false, code: "RATE_LIMITED" });
    // A second socket of the same seat: its join is its own, its first intent is the seat's.
    const b = client(url);
    expect((await b.emit("room:join", { as: "player", code: room.code, resumeToken: token })).ok).toBe(true);
    expect(await b.emit("comms:message", msg)).toEqual({ ok: false, code: "RATE_LIMITED" });
    // An anonymous intent counts by socket, never by the seat it would name (SAF-01).
    expect((await a.emit("safety:signal", { kind: "x" })).ok).toBe(true);
    // Another seat's budget is its own.
    const c = client(url);
    expect((await c.emit("room:join", { as: "player", code: room.code, displayName: "TWO" })).ok).toBe(true);
    expect((await c.emit("comms:message", msg)).ok).toBe(true);
  });

  it("a restore reads the whole log, so a room takes 10 a minute; an unknown save never reads it (deep review R-004)", async () => {
    const { url, cookie, room } = await setup();
    const w = client(url, cookie);
    expect((await w.emit("room:join", { as: "warden", roomId: room.id })).ok).toBe(true);
    const bogus = { saveId: "00000000-0000-4000-8000-000000000000" };
    for (let i = 0; i < 10; i++) expect(await w.emit("save:restore", bogus)).toEqual({ ok: false, code: "NO_SUCH_SAVE" });
    expect(await w.emit("save:restore", bogus)).toEqual({ ok: false, code: "RATE_LIMITED" });
  });
});
