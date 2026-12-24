import { DEFAULT_SETTINGS, type TCharacter, type TRoom, type TRoomState, type TZone } from "../src/entities.js";
import { type Fact, type RoomEvent, reduce, replay } from "../src/facts.js";
import { IntentError } from "../src/intent-error.js";
import type { Rng } from "../src/rules/dice.js";

export const ROOM: TRoom = {
  id: "r1",
  code: "7QX4KD",
  name: "USCSS Tessellate",
  mode: "oneshot",
  status: "lobby",
  kept: false,
  session: 0,
  createdAt: 1,
  lastActiveAt: 1,
  settings: { ...DEFAULT_SETTINGS }
};

export function character(id: string, seatId: string | null): TCharacter {
  return {
    id,
    seatId,
    claimable: false,
    status: "active",
    name: `Crew ${id}`,
    pronouns: "they",
    classId: "teamster",
    stats: { strength: 40, speed: 35, intellect: 30, combat: 33 },
    saves: { sanity: 30, fear: 35, body: 32 },
    health: { current: 15, max: 15 },
    wounds: { current: 0, max: 2 },
    stress: { current: 2, min: 2 },
    armor: null,
    bleeding: 0,
    skills: [{ id: "s1", name: "Zero-G", tier: "trained", packRef: null }],
    weapons: [],
    inventory: [],
    conditions: [],
    credits: 120,
    trinket: "SECRET TRINKET",
    patch: "",
    highScore: 0,
    traumaUsedInSession: null,
    notes: "SECRET NOTES"
  };
}

export const zone = (id: string, x: number, y: number, revealed = false): TZone => ({
  id,
  mapId: "m1",
  name: `ZONE ${id}`,
  polygon: [{ x, y }, { x: x + 100, y }, { x: x + 100, y: y + 100 }, { x, y: y + 100 }],
  revealed,
  revealedAt: null,
  env: null
});

export const ev = (seq: number, fact: Fact): RoomEvent => ({ seq, ts: 1000 + seq, actorId: null, fact });

/** A lobby with the Warden (w) and two players (p1, p2), each with a character. */
const BASE: Fact[] = [
  { t: "seat:joined", seat: { id: "w", displayName: "WARDEN", role: "warden", connected: true, characterId: null } },
  { t: "seat:joined", seat: { id: "p1", displayName: "ONE", role: "player", connected: true, characterId: null } },
  { t: "seat:joined", seat: { id: "p2", displayName: "TWO", role: "player", connected: true, characterId: null } },
  { t: "character:created", character: character("c1", null) },
  { t: "character:created", character: character("c2", null) },
  { t: "character:assigned", characterId: "c1", seatId: "p1" },
  { t: "character:assigned", characterId: "c2", seatId: "p2" }
];

export function baseState(extra: Fact[] = []): TRoomState {
  return replay(ROOM, [...BASE, ...extra].map((f, i) => ev(i + 1, f)));
}

/** The same table as a room's log, from its `room:created`: what a restore reads (REP-05, REP-03). */
export const baseLog = (extra: Fact[] = []): RoomEvent[] => [{ t: "room:created", room: ROOM } as Fact, ...BASE, ...extra].map((f, i) => ev(i + 1, f));

export const apply = (s: TRoomState, f: Fact, seq = 999): TRoomState => reduce(s, ev(seq, f));

/** An RNG that hands out exactly these values (each already in [0, max)), and fails loudly if asked for more. */
export function scripted(...values: number[]): Rng & { left: () => number } {
  const queue = [...values];
  const rng = ((max: number) => {
    if (!queue.length) throw new Error("the scripted RNG ran out");
    const v = queue.shift()!;
    if (v < 0 || v >= max) throw new Error(`scripted ${v} is outside [0, ${max})`);
    return v;
  }) as Rng & { left: () => number };
  rng.left = () => queue.length;
  return rng;
}
/** d100 rolls as tens and ones digits. */
export const d100s = (...rolls: number[]) => rolls.flatMap((r) => [Math.floor(r / 10), r % 10]);
/** Dice with faces from 1: the RNG returns face − 1. */
export const faces = (...f: number[]) => f.map((x) => x - 1);

/** What an intent answers: "OK", its IntentError code, or the error name (ZodError: the gateway sends BAD_PAYLOAD). */
export function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return e instanceof IntentError ? e.code : (e as Error).name;
  }
  return "OK";
}

