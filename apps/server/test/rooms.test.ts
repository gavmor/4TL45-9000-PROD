import { describe, expect, it } from "vitest";
import { type IntentName, type RoomEvent, type TGameMap, type TToken, runIntent, stateAt } from "@4tl45/shared";
import { openDb } from "../src/db.js";
import { RoomStore } from "../src/rooms.js";
import { addRoom } from "./fixtures.js";

// The RoomStore (PRD §10.4, §10.10; ACC-04, ACC-05, ACC-07), adapted from the legacy store tests.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const seat = (id: string, role: "warden" | "player" = "player") => ({ id, displayName: id.toUpperCase(), role, connected: true, characterId: null });

describe("RoomStore", () => {
  it("creates a room in the lobby at session 0, logged as room:created, and rebuilds it identically from the log", () => {
    const db = openDb(":memory:");
    const store = new RoomStore(db);
    const room = store.create("w1", "MV KESTREL DRIFT", "campaign");
    expect(room).toMatchObject({ status: "lobby", session: 0, kept: false, mode: "campaign" });
    expect(room.code).toMatch(/^[A-Z0-9]{6}$/);
    store.append(room.id, { t: "seat:joined", seat: seat("s1") }, "s1");
    store.append(room.id, { t: "room:renamed", name: "MV SPARROW" }, "w1");

    const cold = new RoomStore(db).state(room.id);
    const warm = store.state(room.id)!;
    // Identical, but for who is online: nobody is attached to a store that just started.
    expect(cold).toEqual({ ...warm, seats: [{ ...seat("s1"), connected: false, lastSeenAt: null }] });
    expect(cold?.room.name).toBe("MV SPARROW");
    expect(store.events(room.id).map((e) => e.fact.t)).toEqual(["room:created", "seat:joined", "room:renamed"]);
  });

  it("REP-05: a save point brings the table back as it was, on today's seats, keeping the log; a cold rebuild agrees", () => {
    const db = openDb(":memory:");
    const store = new RoomStore(db);
    const room = store.create("w1", "A", "campaign");
    let n = 0;
    const run = (name: IntentName, payload: unknown) =>
      store.appendAll(room.id, runIntent({ state: store.state(room.id)!, seatId: "w1", role: "warden", rng: () => 0, newId: () => `id${++n}`, now: 5, pack: null, log: () => store.events(room.id) }, name, payload), "w1");
    const map: TGameMap = { id: "m1", name: "DECK A", width: 512, height: 512, tileSize: 256, tiles: [], pxPerCell: 32, metersPerCell: 1, bands: { adjacent: 1, close: 10, long: 100 } };
    const crate: TToken = { id: "crate", mapId: "m1", kind: "prop", glyph: "", icon: "item.crate", label: "CRATE", x: 10, y: 10, hidden: false, characterId: null, locked: false };
    store.append(room.id, { t: "seat:joined", seat: seat("s1") }, "s1");
    store.append(room.id, { t: "map:set", map }, "w1");
    store.append(room.id, { t: "token:placed", token: crate }, "w1");
    run("save:mark", { name: " Before the airlock " });
    const save = store.state(room.id)!.saves[0]!;
    expect(save).toEqual({ id: "id1", name: "Before the airlock", at: 5, session: 0 });
    const was = store.state(room.id)!;

    // Play goes on: the crate moves, another token arrives, a new player sits down.
    store.append(room.id, { t: "token:moved", tokenId: "crate", x: 300, y: 300 }, "w1");
    store.append(room.id, { t: "token:placed", token: { ...crate, id: "thing", kind: "monster" } }, "w1");
    store.append(room.id, { t: "seat:joined", seat: seat("s2") }, "s2");
    run("save:restore", { saveId: save.id });
    const now = store.state(room.id)!;
    expect(now.tokens).toEqual(was.tokens);
    expect(now.map).toEqual(was.map);
    expect(now.seats.map((x) => x.id)).toEqual(["s1", "s2"]);
    expect(now.saves).toEqual([save]);
    expect(store.events(room.id).map((e) => e.fact.t).slice(-2)).toEqual(["seat:joined", "state:restored"]);
    expect(new RoomStore(db).state(room.id)!.tokens).toEqual(was.tokens);
    // REP-01: the stored log, replayed to its end, is the live room (its restore included).
    const log = store.events(room.id);
    expect(stateAt(log, log.at(-1)!.seq)).toEqual(store.state(room.id));

    // Between sessions only; an unknown save is refused.
    store.append(room.id, { t: "session:started", session: 1 }, "w1");
    expect(() => run("save:restore", { saveId: save.id })).toThrow("ALREADY_LIVE");
    store.append(room.id, { t: "session:ended", session: 1 }, "w1");
    expect(() => run("save:restore", { saveId: "nope" })).toThrow("NO_SUCH_SAVE");
  });

  it("REP-03: RESUME FROM HERE brings the table back to a moment of an ended session, as its replay shows it, and names it", () => {
    const db = openDb(":memory:");
    const store = new RoomStore(db);
    const room = store.create("w1", "A", "campaign");
    let n = 0;
    const run = (name: IntentName, payload: unknown) =>
      store.appendAll(room.id, runIntent({ state: store.state(room.id)!, seatId: "w1", role: "warden", rng: () => 0, newId: () => `id${++n}`, now: 5, pack: null, log: () => store.events(room.id) }, name, payload), "w1");
    const map: TGameMap = { id: "m1", name: "DECK A", width: 512, height: 512, tileSize: 256, tiles: [], pxPerCell: 32, metersPerCell: 1, bands: { adjacent: 1, close: 10, long: 100 } };
    const crate: TToken = { id: "crate", mapId: "m1", kind: "prop", glyph: "", icon: "item.crate", label: "CRATE", x: 10, y: 10, hidden: false, characterId: null, locked: false };
    store.append(room.id, { t: "seat:joined", seat: seat("s1") }, "s1");
    store.append(room.id, { t: "map:set", map }, "w1");
    store.append(room.id, { t: "session:started", session: 1 }, "w1");
    store.append(room.id, { t: "token:placed", token: crate }, "w1");
    const moment = store.events(room.id).at(-1)!;
    const was = store.state(room.id)!;
    store.append(room.id, { t: "token:moved", tokenId: "crate", x: 300, y: 300 }, "w1");
    // While session 1 runs, its moments can't be resumed: the session isn't over, and a live room is refused anyway.
    expect(() => run("save:restore", { seq: moment.seq })).toThrow("ALREADY_LIVE");
    store.append(room.id, { t: "session:ended", session: 1 }, "w1");
    store.append(room.id, { t: "token:placed", token: { ...crate, id: "thing", kind: "monster" } }, "w1");

    run("save:restore", { seq: moment.seq });
    const now = store.state(room.id)!;
    expect(now.tokens).toEqual(was.tokens);
    const [last] = store.events(room.id).slice(-1);
    expect(last!.fact).toMatchObject({ t: "state:restored", saveId: "", from: { session: 1, at: moment.ts - store.events(room.id).find((e) => e.fact.t === "session:started")!.ts } });
    // A cold rebuild and the replay agree with the live room.
    expect(new RoomStore(db).state(room.id)!.tokens).toEqual(was.tokens);
    const log = store.events(room.id);
    expect(stateAt(log, log.at(-1)!.seq)).toEqual(now);
    // A moment outside any ended session is none: the lobby before it, or past the log.
    expect(() => run("save:restore", { seq: 2 })).toThrow("NO_SUCH_MOMENT");
    expect(() => run("save:restore", { seq: log.at(-1)!.seq + 5 })).toThrow("NO_SUCH_MOMENT");
  });

  it("the history tail is the table's events: the Warden's notes saves (one per autosave) never crowd them out", () => {
    const db = openDb(":memory:");
    const store = new RoomStore(db);
    const room = store.create("w1", "A", "oneshot");
    store.append(room.id, { t: "room:renamed", name: "MV SPARROW" }, "w1");
    for (let i = 0; i < 250; i++) store.append(room.id, { t: "notes:set", notes: `draft ${i}` }, "w1");
    const tail = store.tail(room.id, 200);
    expect(tail.map((e) => e.fact.t)).toEqual(["room:created", "room:renamed"]);
    // The notes themselves live on in the state.
    expect(store.state(room.id)!.notes).toEqual([{ id: "main", name: "", text: "draft 249" }]);
  });

  it("after a restart, a seat that never got its disconnect reads offline until its player rejoins", () => {
    const db = openDb(":memory:");
    const store = new RoomStore(db);
    const room = store.create("w1", "A", "oneshot");
    store.append(room.id, { t: "seat:joined", seat: seat("s1") }, "s1");
    store.append(room.id, { t: "seat:joined", seat: seat("s2") }, "s2");
    store.append(room.id, { t: "seat:connection", seatId: "s2", connected: false }, "s2");
    // The process dies here: s1's disconnect is never logged.
    const restarted = new RoomStore(db).state(room.id)!;
    expect(restarted.seats.map((s) => [s.id, s.connected])).toEqual([["s1", false], ["s2", false]]);
    expect(restarted.seats[0]!.lastSeenAt).toBeNull();
    expect(restarted.seats[1]!.lastSeenAt).toBe(store.state(room.id)!.seats[1]!.lastSeenAt);
  });

  it("regenerates the code: the old one dies at once, the row and the listeners see the new one", () => {
    const store = new RoomStore(openDb(":memory:"));
    const heard: RoomEvent[] = [];
    store.onEvent((_, e) => heard.push(e));
    const room = store.create("w1", "A", "oneshot");
    store.regenerateCode(room.id);
    const code = store.state(room.id)!.room.code;
    expect(code).not.toBe(room.code);
    expect(store.idByCode(room.code)).toBeNull();
    expect(store.idByCode(code)).toBe(room.id);
    expect(heard.map((e) => e.fact.t)).toEqual(["room:created", "room:code"]);
  });

  it("numbers sessions 1, 2… and logs each event under its session", () => {
    const db = openDb(":memory:");
    const store = new RoomStore(db);
    const { id } = store.create("w1", "A", "campaign");
    expect(store.startSession(id)?.fact).toEqual({ t: "session:started", session: 1 });
    expect(store.startSession(id)).toBeNull(); // already live
    store.append(id, { t: "session:ended", session: 1 }, null);
    store.startSession(id);
    expect(new RoomStore(db).state(id)?.room).toMatchObject({ session: 2, status: "live" });
    const sessions = db.prepare("SELECT session, COUNT(*) AS n FROM events WHERE room_id = ? GROUP BY session").all(id);
    // Session 1: started, SHEET LOCK on (CRW-03), ended. Session 2 finds the sheets already locked.
    expect(sessions).toEqual([{ session: 0, n: 1 }, { session: 1, n: 3 }, { session: 2, n: 1 }]);
    expect(store.state(id)?.room.settings.sheetLock).toBe(true);
  });

  it("writes an intent's facts all together or not at all, and broadcasts only what was stored", () => {
    const db = openDb(":memory:");
    const store = new RoomStore(db);
    const { id } = store.create("w1", "A", "campaign");
    const heard: RoomEvent[] = [];
    store.onEvent((_, e) => heard.push(e));
    // The second write of START SESSION (the sheet lock) fails, as a full disk would.
    db.exec(`CREATE TRIGGER fail BEFORE INSERT ON events WHEN NEW.fact LIKE '%"room:settings"%' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
    expect(() => store.startSession(id)).toThrow("disk full");
    expect(heard).toEqual([]);
    expect(store.state(id)?.room).toMatchObject({ status: "lobby", session: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM events WHERE room_id = ?").get(id)).toEqual({ n: 1 });
    expect(db.prepare("SELECT status FROM rooms WHERE id = ?").get(id)).toEqual({ status: "lobby" });

    db.exec("DROP TRIGGER fail");
    store.startSession(id);
    expect(heard.map((e) => [e.seq, e.fact.t])).toEqual([[2, "session:started"], [3, "room:settings"]]);
    expect(new RoomStore(db).state(id)).toEqual(store.state(id));
  });

  it("writes the activity mark with the facts: if it fails, nothing is stored and nobody hears (external review F-04)", () => {
    const db = openDb(":memory:");
    const { id } = new RoomStore(db).create("w1", "A", "campaign");
    // A fresh store has no recent activity mark, so its first append writes one.
    const store = new RoomStore(db);
    const heard: RoomEvent[] = [];
    store.onEvent((_, e) => heard.push(e));
    db.exec("CREATE TRIGGER fail BEFORE UPDATE OF last_active_at ON rooms BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    expect(() => store.append(id, { t: "room:renamed", name: "B" }, null)).toThrow("disk full");
    expect(db.prepare("SELECT COUNT(*) AS n FROM events WHERE room_id = ?").get(id)).toEqual({ n: 1 });
    expect([heard.length, store.state(id)?.room.name]).toEqual([0, "A"]);
    db.exec("DROP TRIGGER fail");
    store.append(id, { t: "room:renamed", name: "B" }, null);
    expect(heard.map((e) => e.seq)).toEqual([2]);
  });

  it("lists a Warden's rooms with crew counts and the one-shot expiry", () => {
    const store = new RoomStore(openDb(":memory:"));
    const one = store.create("w1", "ONE", "oneshot");
    const camp = store.create("w1", "CAMP", "campaign");
    store.create("w2", "SOMEONE ELSE'S", "campaign");
    store.append(one.id, { t: "seat:joined", seat: seat("ww", "warden") }, "ww");
    store.append(one.id, { t: "seat:joined", seat: seat("p1") }, "p1");
    const list = store.listForWarden("w1");
    expect(list.map((r) => r.name).sort()).toEqual(["CAMP", "ONE"]);
    const o = list.find((r) => r.id === one.id)!;
    expect(o.crew).toBe(1);
    expect(o.expiresAt).toBe(o.lastActiveAt + DAY);
    expect(list.find((r) => r.id === camp.id)!.expiresAt).toBeNull();
  });

  it("expires unkept one-shots after 24 h idle, but never kept, live or campaign rooms", () => {
    const db = openDb(":memory:");
    const store = new RoomStore(db);
    const idle = store.create("w1", "IDLE", "oneshot");
    const kept = store.create("w1", "KEPT", "oneshot");
    const live = store.create("w1", "LIVE", "oneshot");
    const camp = store.create("w1", "CAMP", "campaign");
    store.append(kept.id, { t: "room:kept", kept: true }, "w1");
    store.startSession(live.id);
    const later = Date.now() + DAY + 60_000;
    expect(store.expireOneShots(later)).toEqual([idle.id]);
    expect(store.state(idle.id)).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS n FROM events WHERE room_id = ?").get(idle.id)).toEqual({ n: 0 });
    // KEEP reached the row, so a cold store (which reads only the row for expiry) spares it too.
    expect(new RoomStore(db).expireOneShots(later)).toEqual([]);
    expect(store.listForWarden("w1", later).map((r) => r.id).sort()).toEqual([kept.id, live.id, camp.id].sort());
  });

  it("forgets a room nobody is in after an hour idle and rebuilds it the same from the log; never one with someone online", () => {
    const db = openDb(":memory:");
    const store = new RoomStore(db);
    const idle = store.create("w1", "A", "campaign");
    store.append(idle.id, { t: "seat:joined", seat: seat("s1") }, "s1");
    store.append(idle.id, { t: "seat:connection", seatId: "s1", connected: false }, "s1");
    const busy = store.create("w1", "B", "campaign");
    store.append(busy.id, { t: "seat:joined", seat: seat("s2") }, "s2");
    const before = store.state(idle.id)!;
    // The idle room's own clock: the busy one's last event may come a millisecond later.
    const at = store.lastActivity(idle.id)!;

    expect(store.evictIdle(at + HOUR - 1)).toEqual([]);
    expect(store.evictIdle(at + 10 * HOUR)).toEqual([idle.id]);
    const rebuilt = store.state(idle.id);
    expect(rebuilt).not.toBe(before);
    expect(rebuilt).toEqual(before);
    // The log goes on where it was.
    store.append(idle.id, { t: "room:renamed", name: "C" }, "w1");
    expect(store.events(idle.id).map((e) => e.seq)).toEqual([1, 2, 3, 4]);
    expect(store.state(busy.id)?.seats[0]?.connected).toBe(true);
  });

  it("counts its log's size as it grows, the same after a cold rebuild, and knows when it is past its budget (PRD #71)", () => {
    const db = openDb(":memory:");
    const store = new RoomStore(db, 2000);
    const room = store.create("w1", "A", "campaign");
    // UTF-8 bytes of each stored fact, read from the rows themselves (audit A14: not characters, not UTF-16 units).
    const sum = () => (db.prepare("SELECT fact FROM events WHERE room_id = ?").all(room.id) as { fact: string }[]).reduce((n, r) => n + Buffer.byteLength(r.fact), 0);
    expect(store.logBytes(room.id)).toBe(sum());
    store.appendAll(room.id, [{ t: "notes:set", notes: "x".repeat(900) }, { t: "room:renamed", name: "Bahía" }], "w1");
    expect(store.logBytes(room.id)).toBe(sum());
    expect(store.logFull(room.id)).toBe(false);
    // 900 rockets: 3 600 bytes, 1 800 UTF-16 units, 900 characters. Full, warm or rebuilt cold.
    store.append(room.id, { t: "notes:set", notes: "\u{1F680}".repeat(900) }, "w1");
    expect(store.logBytes(room.id)).toBe(sum());
    expect(store.logFull(room.id)).toBe(true);
    expect(new RoomStore(db, 2000).logBytes(room.id)).toBe(store.logBytes(room.id));
    expect(store.logBytes("gone")).toBeNull();
  });

  it("opens a room seeded with a fixed code (the e2e and demo fixture) like any other", () => {
    const db = openDb(":memory:");
    const id = addRoom(db, { code: "R7KQ2M", name: "MV KESTREL DRIFT" });
    expect(new RoomStore(db).state(id)?.room).toMatchObject({ code: "R7KQ2M", name: "MV KESTREL DRIFT", status: "lobby" });
  });

  it("deletes a room with its log and resume tokens", () => {
    const db = openDb(":memory:");
    const store = new RoomStore(db);
    const { id } = store.create("w1", "A", "campaign");
    db.prepare("INSERT INTO resume_tokens (token, room_id, seat_id) VALUES ('t', ?, 's')").run(id);
    store.delete(id);
    expect(store.state(id)).toBeNull();
    expect(store.append(id, { t: "room:renamed", name: "B" }, null)).toBeNull();
    expect(db.prepare("SELECT (SELECT COUNT(*) FROM events) + (SELECT COUNT(*) FROM resume_tokens) + (SELECT COUNT(*) FROM rooms) AS n").get()).toEqual({ n: 0 });
  });
});
