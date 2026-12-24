import { describe, expect, it } from "vitest";
import type { TGameMap, TRoomState } from "../src/entities.js";
import { type Fact, type RoomEvent, emptyState, reduce } from "../src/facts.js";
import { momentOf, sessionsOf, stateAt } from "../src/replay.js";
import { ROOM, character, zone } from "./fixtures.js";

// REP-01/REP-02's property tests, over seeded random logs (a failing seed replays exactly): the room at any cursor is
// the live room's own reducer over the log; session N starts from what the sessions before it built; the archive's
// sessions match the log; and the replay touches nothing it reads.

const MAP: TGameMap = { id: "m1", name: "DECK A", width: 512, height: 512, tileSize: 256, tiles: [], pxPerCell: 32, metersPerCell: 1, bands: { adjacent: 1, close: 10, long: 100 } };

/** mulberry32: small, seeded, uniform enough for picking facts. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A room's log: its setup, then 1–3 sessions of random play between prep, the last one perhaps still running. */
function randomLog(seed: number) {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  const int = (n: number) => Math.floor(r() * n);
  const play = (): Fact =>
    pick([
      (): Fact => ({ t: "character:patched", characterId: pick(["c1", "c2"]), patch: { stress: { current: 2 + int(10), min: 2 } } }),
      (): Fact => ({ t: "token:moved", tokenId: "k1", x: int(500), y: int(500) }),
      (): Fact => ({ t: "zones:revealed", zoneIds: [pick(["z1", "z2"])], revealed: r() < 0.6, at: 0 }),
      (): Fact => ({ t: "encounter:round", round: 1 + int(5) }),
      (): Fact => ({ t: "character:status", characterId: pick(["c1", "c2"]), status: pick(["active", "dead"] as const) })
    ])();
  const facts: Fact[] = [
    { t: "room:created", room: ROOM },
    ...(["w", "p1", "p2"] as const).map((id): Fact => ({ t: "seat:joined", seat: { id, displayName: id.toUpperCase(), role: id === "w" ? "warden" : "player", connected: true, characterId: null } })),
    { t: "character:created", character: character("c1", null) },
    { t: "character:created", character: character("c2", null) },
    { t: "character:assigned", characterId: "c1", seatId: "p1" },
    { t: "map:set", map: MAP },
    { t: "zone:upserted", zone: zone("z1", 10, 10) },
    { t: "zone:upserted", zone: zone("z2", 300, 300) },
    { t: "token:placed", token: { id: "k1", mapId: "m1", kind: "crew", glyph: "", icon: null, label: "K1", x: 10, y: 10, hidden: false, characterId: "c1", locked: false } }
  ];
  const played: { n: number; events: number; deaths: string[]; ended: boolean }[] = [];
  const sessions = 1 + int(3);
  for (let n = 1; n <= sessions; n++) {
    for (let i = int(4); i > 0; i--) facts.push(play());
    facts.push({ t: "session:started", session: n });
    const s = { n, events: 0, deaths: [] as string[], ended: false };
    for (let i = 5 + int(20); i > 0; i--) {
      const f = play();
      facts.push(f);
      s.events++;
      if (f.t === "character:status" && f.status === "dead") s.deaths.push(f.characterId);
    }
    if (n < sessions || r() < 0.5) {
      facts.push({ t: "session:ended", session: n });
      Object.assign(s, { events: s.events + 1, ended: true });
    }
    played.push(s);
  }
  const log: RoomEvent[] = facts.map((fact, i) => ({ seq: i + 1, ts: 1000 + i * 1000, actorId: null, fact }));
  return { log, played };
}

const SEEDS = Array.from({ length: 50 }, (_, i) => i + 1);
/** The live room: every event folded in as it arrived, as the store does. */
const live = (log: RoomEvent[]) => log.reduce(reduce, emptyState(ROOM));
const deepFreeze = <T>(x: T): T => {
  if (x && typeof x === "object" && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x)) deepFreeze(v);
  }
  return x;
};

describe("the replay (REP-01) and the archive (REP-02), over random logs", () => {
  it("replayed to its last event, a log is the live room", () => {
    for (const seed of SEEDS) {
      const { log } = randomLog(seed);
      expect(stateAt(log, log.at(-1)!.seq), `seed ${seed}`).toEqual(live(log));
    }
  });

  it("session N starts from what the sessions before it built: its start, folded over its events to any cursor, is the room there", () => {
    for (const seed of SEEDS) {
      const { log } = randomLog(seed);
      for (const s of sessionsOf(log)) {
        const start = stateAt(log, s.from);
        const own = log.filter((e) => e.seq > s.from && (s.to === null || e.seq <= s.to));
        let at: TRoomState = start;
        for (const e of own) {
          at = reduce(at, e);
          expect(at, `seed ${seed}, session ${s.n}, seq ${e.seq}`).toEqual(stateAt(log, e.seq));
        }
      }
    }
  });

  it("the archive: each session's number, bounds, events and deaths, the one still running open", () => {
    for (const seed of SEEDS) {
      const { log, played } = randomLog(seed);
      const sessions = sessionsOf(log);
      expect(sessions.map((s) => [s.n, s.events, s.deaths, s.to !== null]), `seed ${seed}`).toEqual(played.map((s) => [s.n, s.events, s.deaths, s.ended]));
      for (const s of sessions) {
        expect(log.find((e) => e.seq === s.from)?.fact).toEqual({ t: "session:started", session: s.n });
        if (s.to !== null) expect(log.find((e) => e.seq === s.to)?.fact).toEqual({ t: "session:ended", session: s.n });
        expect(s.endedAt === null ? null : s.endedAt - s.startedAt).toBe(s.to === null ? null : (s.to - s.from) * 1000);
      }
    }
  });

  it("REP-03: a moment is an event of an ended session, the room there, its session and the time into it; any other is none", () => {
    for (const seed of SEEDS) {
      const { log } = randomLog(seed);
      const sessions = sessionsOf(log);
      for (const e of log) {
        const held = sessions.find((s) => s.to !== null && s.from <= e.seq && e.seq <= s.to);
        const m = momentOf(log, e.seq);
        if (!held) expect(m, `seed ${seed}, seq ${e.seq}`).toBeNull();
        else expect(m, `seed ${seed}, seq ${e.seq}`).toEqual({ state: stateAt(log, e.seq), session: held.n, at: e.ts - held.startedAt });
      }
      expect(momentOf(log, log.at(-1)!.seq + 1)).toBeNull();
    }
  });

  it("pure: a frozen log comes through untouched, the live room with it", () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const { log } = randomLog(seed);
      const before = JSON.stringify(log);
      deepFreeze(log);
      const room = deepFreeze(live(log));
      for (const s of sessionsOf(log)) stateAt(log, s.from);
      expect(JSON.stringify(log)).toBe(before);
      expect(stateAt(log, log.at(-1)!.seq)).toEqual(room);
    }
  });
});
