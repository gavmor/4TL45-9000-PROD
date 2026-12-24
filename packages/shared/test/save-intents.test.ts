import { describe, expect, it } from "vitest";
import type { TGameMap, TRoomState } from "../src/entities.js";
import type { Fact, RoomEvent } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { stateAt } from "../src/replay.js";
import { restored } from "../src/save-intents.js";
import { type Viewer, visibleFactFor, visibleHistoryFor, visibleStateFor } from "../src/visibility.js";
import { apply, baseLog, baseState, codeOf, scripted, zone } from "./fixtures.js";

// REP-05 (issue #2): save points. A save is a fact in the room's own log; RESTORE, between sessions, brings back the
// crew and their seats, the map with its zones and tokens, the environment, the channels, pending prompts and the
// encounter, on today's seats; the Warden's alone, and a player's table rebuilt through the fog.

const W: Viewer = { seatId: "w", role: "warden" };
const P1: Viewer = { seatId: "p1", role: "player" };
const MAP: TGameMap = { id: "m1", name: "DECK A", width: 512, height: 512, tileSize: 256, tiles: [{ col: 0, row: 0, url: "/t/a" }], pxPerCell: 32, metersPerCell: 1, bands: { adjacent: 1, close: 10, long: 100 } };

let ids = 0;
/** `log`: the room's log, which a restore reads; the room is that log replayed to its end. */
const run = (s: TRoomState, who: Viewer, name: IntentName, payload: unknown, log?: RoomEvent[]) =>
  runIntent({ state: s, ...who, rng: scripted(), newId: () => `s${++ids}`, now: 7, pack: null, log: log && (() => log) }, name, payload);
const SAVE: Fact = { t: "save:marked", save: { id: "sv", name: "S", at: 1, session: 0 } };
/** A room's log and the room at its end. */
const played = (facts: Fact[]) => {
  const log = baseLog(facts);
  return { log, now: stateAt(log, log.at(-1)!.seq) };
};

describe("save points (REP-05)", () => {
  it("the Warden names one, 20 at most, and deletes one; a player can't; nothing of them reaches a player", () => {
    const [f] = run(baseState(), W, "save:mark", { name: " Before the airlock " });
    expect(f).toEqual({ t: "save:marked", save: { id: expect.any(String), name: "Before the airlock", at: 7, session: 0 } });
    const s = apply(baseState(), f!);
    expect(run(s, W, "save:delete", { saveId: s.saves[0]!.id })).toEqual([{ t: "save:removed", saveId: s.saves[0]!.id }]);
    expect(codeOf(() => run(s, W, "save:delete", { saveId: "nope" }))).toBe("NO_SUCH_SAVE");
    expect(codeOf(() => run(s, P1, "save:mark", { name: "Mine" }))).toBe("FORBIDDEN");
    expect(codeOf(() => run(s, W, "save:mark", { name: "" }))).toBe("ZodError");
    const full = Array.from({ length: 20 }, (_, i): Fact => ({ t: "save:marked", save: { id: `x${i}`, name: "S", at: 1, session: 0 } })).reduce(apply, baseState());
    expect(codeOf(() => run(full, W, "save:mark", { name: "One more" }))).toBe("TOO_MANY_SAVES");
    expect(visibleStateFor(s, P1).saves).toEqual([]);
    expect(visibleFactFor(f!, P1, s, baseState())).toEqual([]);
  });

  it("a restore is the table at the save, on today's seats: a seat gone frees its character, a channel loses it", () => {
    const then = baseState([
      { t: "map:set", map: MAP },
      { t: "channel:upserted", channel: { id: "ch", name: "ENGINEERING", memberIds: ["p1", "p2"], open: true } },
      { t: "save:marked", save: { id: "sv", name: "S", at: 1, session: 0 } }
    ]);
    // Since: p2 left (c2 back to the roster), the map went, a new player p3 sat down with c3 (unknown at the save).
    const now = [
      { t: "seat:left", seatId: "p2", displayName: "TWO" },
      { t: "map:set", map: { ...MAP, id: "m2", name: "DECK B" } },
      { t: "seat:joined", seat: { id: "p3", displayName: "THREE", role: "player", connected: true, characterId: null } }
    ].reduce<TRoomState>((s, f) => apply(s, f as Fact), then);
    const parts = restored(now, then);
    expect(parts.map?.id).toBe("m1");
    expect(parts.seats.map((x) => [x.id, x.characterId])).toEqual([["w", null], ["p1", "c1"], ["p3", null]]);
    expect(parts.characters.map((c) => [c.id, c.seatId])).toEqual([["c1", "p1"], ["c2", null]]);
    expect(parts.channels[0]!.memberIds).toEqual(["p1"]);
  });

  it("RESTORE: between sessions only, from a save the room has; the saves, notes and seats stay", () => {
    const { log, now } = played([{ t: "map:set", map: MAP }, SAVE, { t: "map:set", map: { ...MAP, id: "m2" } }, { t: "notes:set", notes: "kept" }]);
    const [f] = run(now, W, "save:restore", { saveId: "sv" }, log);
    const after = apply(now, f!);
    expect(after.map?.id).toBe("m1");
    expect(after.saves).toEqual(now.saves);
    expect(after.notes).toEqual(now.notes);
    expect(after.seats).toEqual(now.seats);
    expect(codeOf(() => run(now, W, "save:restore", { saveId: "nope" }, log))).toBe("NO_SUCH_SAVE");
    expect(codeOf(() => run(apply(now, { t: "session:started", session: 1 }), W, "save:restore", { saveId: "sv" }, log))).toBe("ALREADY_LIVE");
    expect(codeOf(() => run(now, P1, "save:restore", { saveId: "sv" }, log))).toBe("FORBIDDEN");
  });

  it("an unknown save is refused before the whole log is read (deep review R-004)", () => {
    const { now } = played([SAVE]);
    const unread = () => {
      throw new Error("the log was read");
    };
    const ctx = { state: now, ...W, rng: scripted(), newId: () => `s${++ids}`, now: 7, pack: null, log: unread };
    expect(codeOf(() => runIntent(ctx, "save:restore", { saveId: "nope" }))).toBe("NO_SUCH_SAVE");
  });

  it("REP-03 RESUME FROM HERE: a moment of an ended session restores like a save and names where it came from; the Warden's alone", () => {
    // Session 1 on deck A, a zone traced in it; deck B since it ended.
    const { log, now } = played([{ t: "map:set", map: MAP }, { t: "session:started", session: 1 }, { t: "zone:upserted", zone: zone("z1", 10, 10) }, { t: "session:ended", session: 1 }, { t: "map:set", map: { ...MAP, id: "m2" } }]);
    const start = log.find((e) => e.fact.t === "session:started")!;
    const moment = log.find((e) => e.fact.t === "zone:upserted")!;
    const [f] = run(now, W, "save:restore", { seq: moment.seq }, log);
    expect(f).toEqual({ t: "state:restored", saveId: "", from: { session: 1, at: moment.ts - start.ts }, parts: restored(now, stateAt(log, moment.seq)) });
    expect(apply(now, f!).map?.id).toBe("m1");
    // A moment outside every ended session (deck B, after it) is none.
    expect(codeOf(() => run(now, W, "save:restore", { seq: log.at(-1)!.seq }, log))).toBe("NO_SUCH_MOMENT");
    expect(codeOf(() => run(apply(now, { t: "session:started", session: 2 }), W, "save:restore", { seq: moment.seq }, log))).toBe("ALREADY_LIVE");
    expect(codeOf(() => run(now, P1, "save:restore", { seq: moment.seq }, log))).toBe("FORBIDDEN");
    expect(codeOf(() => run(now, W, "save:restore", { seq: 0 }, log))).toBe("ZodError");
    expect(codeOf(() => run(now, W, "save:restore", { seq: moment.seq, saveId: "sv" }, log))).toBe("ZodError");
    // A player's copy names neither the save nor the moment.
    const [sent] = visibleFactFor(f!, P1, apply(now, f!), now);
    expect(sent).toMatchObject({ t: "state:restored", saveId: "" });
    expect(sent).not.toHaveProperty("from");
  });

  it("a player's copy of a restore is their own projection: no hidden zone, tile or token, no save; the history replays none", () => {
    const { log, now } = played([
      { t: "map:set", map: MAP },
      { t: "zone:upserted", zone: zone("z1", 10, 10) },
      { t: "token:placed", token: { id: "lurker", mapId: "m1", kind: "monster", glyph: "", icon: null, label: "LURKER", x: 50, y: 50, hidden: true, characterId: null, locked: false } },
      { t: "save:marked", save: { id: "sv", name: "BEFORE THE LURKER", at: 1, session: 0 } },
      { t: "map:set", map: { ...MAP, id: "m2" } }
    ]);
    const [f] = run(now, W, "save:restore", { saveId: "sv" }, log);
    const after = apply(now, f!);
    const [sent] = visibleFactFor(f!, P1, after, now);
    expect(sent).toMatchObject({ t: "state:restored", saveId: "" });
    expect(JSON.stringify(sent)).not.toMatch(/LURKER|ZONE z1|\/t\/a|"sv"/);
    // Folded into the player's state, it is exactly what a fresh sync would give them.
    const theirs = apply(visibleStateFor(now, P1), sent!);
    expect(theirs).toEqual(visibleStateFor(after, P1));
    expect(visibleHistoryFor(f!, P1, after)).toEqual([]);
    expect(visibleFactFor(f!, W, after, now)).toEqual([f]);
  });

  it("a channel the restore gives back brings its messages to the player, and one it takes away takes them (leak audit)", () => {
    const msg = (id: string, channelId: string, body: string): Fact => ({ t: "comms:sent", message: { id, channelId, toSeatId: null, fromSeatId: "w", fromName: "WARDEN", body, sentAt: 1 } });
    const { log, now } = played([
      { t: "channel:upserted", channel: { id: "eng", name: "ENGINEERING", memberIds: ["p1"], open: true } },
      { t: "channel:upserted", channel: { id: "med", name: "MEDBAY", memberIds: ["p2"], open: true } },
      SAVE,
      // Since the save, p1 moved from ENGINEERING to MEDBAY, and both channels talked.
      { t: "channel:upserted", channel: { id: "eng", name: "ENGINEERING", memberIds: [], open: true } },
      { t: "channel:upserted", channel: { id: "med", name: "MEDBAY", memberIds: ["p1", "p2"], open: true } },
      msg("m1", "eng", "REACTOR NOMINAL"),
      msg("m2", "med", "PATIENT STABLE")
    ]);
    const [f] = run(now, W, "save:restore", { saveId: "sv" }, log);
    const after = apply(now, f!);
    expect(after.messages).toEqual(now.messages);
    const theirs = apply(visibleStateFor(now, P1), visibleFactFor(f!, P1, after, now)[0]!);
    expect(theirs).toEqual(visibleStateFor(after, P1));
    expect(theirs.messages.map((m) => m.body)).toEqual(["REACTOR NOMINAL"]);
  });
});
