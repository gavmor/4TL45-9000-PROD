import { describe, expect, it } from "vitest";
import type { TGameMap, TRoomState, TZone } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { MapFile } from "../src/map-intents.js";
import { metersBetween, rangeBand } from "../src/rules/range.js";
import { apply, baseState, codeOf, scripted, zone } from "./fixtures.js";

// MAP-02…04: zones on the deckplan, its grid scale and range bands, locked while a session is live unless forced; and
// reveals, in play. All the Warden's alone.

const MAP: TGameMap = {
  id: "m1",
  name: "DECK A",
  width: 512,
  height: 512,
  tileSize: 256,
  tiles: [],
  pxPerCell: 32,
  metersPerCell: 1,
  bands: { adjacent: 1, close: 10, long: 100 }
};
type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };
const SQUARE = [{ x: 10, y: 10 }, { x: 110.5, y: 10 }, { x: 110.5, y: 110 }, { x: 10, y: 110 }];

let ids = 0;
const run = (s: TRoomState, who: Who, name: IntentName, payload: unknown) =>
  runIntent({ state: s, ...who, rng: scripted(), newId: () => `z${++ids}`, now: 5, pack: null }, name, payload);
const after = (s: TRoomState, facts: Fact[]) => facts.reduce((st, f) => apply(st, f), s);
const deck = (extra: Fact[] = []) => baseState([{ t: "map:set", map: MAP }, ...extra]);
const live = (s: TRoomState) => apply(s, { t: "room:status", status: "live" });

describe("zones (MAP-02)", () => {
  it("the Warden traces a zone, renames and redraws it, and deletes it; a player can't, and a deckplan comes first", () => {
    const made = run(deck(), W, "zone:save", { name: "  Cargo Hold ", polygon: SQUARE });
    const z = (made[0] as Extract<Fact, { t: "zone:upserted" }>).zone;
    expect(z).toEqual({ id: z.id, mapId: "m1", name: "Cargo Hold", polygon: SQUARE, revealed: false, revealedAt: null, env: null });
    const s = after(deck(), made);
    expect(codeOf(() => run(s, P1, "zone:save", { name: "Mine", polygon: SQUARE }))).toBe("FORBIDDEN");
    expect(codeOf(() => run(s, P1, "zone:delete", { zoneId: z.id }))).toBe("FORBIDDEN");
    expect(codeOf(() => run(baseState(), W, "zone:save", { name: "Hold", polygon: SQUARE }))).toBe("NO_MAP");

    // Saved unchanged: nothing to log. Redrawn: the new shape, under the same id.
    expect(run(s, W, "zone:save", { zoneId: z.id, name: "Cargo Hold", polygon: SQUARE })).toEqual([]);
    const moved = SQUARE.map((p) => ({ x: p.x + 50, y: p.y }));
    expect(run(s, W, "zone:save", { zoneId: z.id, name: "Hold", polygon: moved })).toEqual([{ t: "zone:upserted", zone: { ...z, name: "Hold", polygon: moved } }]);
    expect(run(s, W, "zone:delete", { zoneId: z.id })).toEqual([{ t: "zone:removed", zoneId: z.id }]);
    for (const id of ["nope", "z-elsewhere"]) expect(codeOf(() => run(s, W, "zone:save", { zoneId: id, name: "X", polygon: SQUARE }))).toBe("NO_SUCH_ZONE");
    expect(codeOf(() => run(s, W, "zone:delete", { zoneId: "nope" }))).toBe("NO_SUCH_ZONE");
  });

  it("a zone is three to 64 points on the deckplan, named in 40 characters", () => {
    const save = (payload: object) => () => run(deck(), W, "zone:save", { name: "Hold", polygon: SQUARE, ...payload });
    expect(codeOf(save({ polygon: [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 0, y: 10 }] }))).toBe("OUT_OF_MAP");
    expect(codeOf(save({ polygon: [{ x: -1, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }] }))).toBe("OUT_OF_MAP");
    // The deckplan's far corner is still on it.
    expect(codeOf(save({ polygon: [{ x: 512, y: 512 }, { x: 500, y: 512 }, { x: 512, y: 500 }] }))).toBe("OK");
    for (const bad of [{ polygon: SQUARE.slice(0, 2) }, { polygon: Array(65).fill({ x: 1, y: 1 }) }, { name: "" }, { name: "N".repeat(41) }, { polygon: [{ x: Infinity, y: 0 }, ...SQUARE] }]) {
      expect(codeOf(save(bad))).toBe("ZodError");
    }
  });

  it("a live session locks the geometry unless the Warden forces it; a redrawn zone keeps its reveal and environment", () => {
    const env = { atmosphere: "toxic" as const, o2: 4, pressureKpa: null, tempC: null, radiation: null, gravityG: null, power: null, lights: null };
    const shown: TZone = { ...zone("z1", 10, 10, true), revealedAt: 3, env };
    const s = live(deck([{ t: "zone:upserted", zone: shown }]));
    expect(codeOf(() => run(s, W, "zone:save", { name: "New", polygon: SQUARE }))).toBe("GEOMETRY_LOCKED");
    expect(codeOf(() => run(s, W, "zone:save", { zoneId: "z1", name: "Renamed", polygon: shown.polygon }))).toBe("GEOMETRY_LOCKED");
    expect(codeOf(() => run(s, W, "zone:delete", { zoneId: "z1" }))).toBe("GEOMETRY_LOCKED");
    const forced = run(s, W, "zone:save", { zoneId: "z1", name: "Renamed", polygon: SQUARE, force: true });
    expect(forced).toEqual([{ t: "zone:upserted", zone: { ...shown, name: "Renamed", polygon: SQUARE } }]);
    expect(run(s, W, "zone:delete", { zoneId: "z1", force: true })).toEqual([{ t: "zone:removed", zoneId: "z1" }]);
    // Ended, setup is open again.
    expect(codeOf(() => run(apply(s, { t: "room:status", status: "ended" }), W, "zone:save", { name: "New", polygon: SQUARE }))).toBe("OK");
  });

  it("a deckplan holds at most 100 zones; the ones it has can still be redrawn", () => {
    const full = deck(Array.from({ length: 100 }, (_, i): Fact => ({ t: "zone:upserted", zone: zone(`z${i}`, 0, 0) })));
    expect(codeOf(() => run(full, W, "zone:save", { name: "One more", polygon: SQUARE }))).toBe("TOO_MANY_ZONES");
    expect(codeOf(() => run(full, W, "zone:save", { zoneId: "z0", name: "Redrawn", polygon: SQUARE }))).toBe("OK");
  });
});

describe("a map file's zones (MAP-12)", () => {
  const shapes = [{ name: " Cargo ", polygon: SQUARE }, { name: "Lab", polygon: SQUARE.map((q) => ({ x: q.x + 200, y: q.y })) }];

  it("arrive in one intent, hidden, on the deckplan; one off it, or past 100, refuses them all", () => {
    expect(codeOf(() => run(baseState(), W, "zones:import", { zones: shapes }))).toBe("NO_MAP");
    expect(codeOf(() => run(deck(), P1, "zones:import", { zones: shapes }))).toBe("FORBIDDEN");
    const facts = run(deck(), W, "zones:import", { zones: shapes });
    expect(after(deck(), facts).zones.map((z) => [z.name, z.mapId, z.revealed, z.env])).toEqual([["Cargo", "m1", false, null], ["Lab", "m1", false, null]]);
    const off = [...shapes, { name: "Outside", polygon: [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 0, y: 10 }] }];
    expect(codeOf(() => run(deck(), W, "zones:import", { zones: off }))).toBe("OUT_OF_MAP");
    const most = deck(Array.from({ length: 99 }, (_, i): Fact => ({ t: "zone:upserted", zone: zone(`z${i}`, 0, 0) })));
    expect(codeOf(() => run(most, W, "zones:import", { zones: shapes }))).toBe("TOO_MANY_ZONES");
    expect(codeOf(() => run(live(deck()), W, "zones:import", { zones: shapes }))).toBe("GEOMETRY_LOCKED");
    expect(run(live(deck()), W, "zones:import", { zones: shapes, force: true })).toHaveLength(2);
  });

  const objects = [{ label: " Hatch ", icon: "obj.door", x: 40, y: 50, rot: 90 }, { label: "Crate", glyph: "C", x: 1, y: 2, hidden: true }];

  it("MAP-14: its objects come in the same intent, as props on the deckplan, turned as they were; one bad refuses them all", () => {
    const facts = run(deck(), W, "zones:import", { zones: [], objects });
    expect(after(deck(), facts).tokens.map((k) => [k.mapId, k.kind, k.label, k.icon, k.glyph, k.x, k.y, k.rot, k.hidden, k.characterId, k.locked])).toEqual([
      ["m1", "prop", "Hatch", "obj.door", "", 40, 50, 90, false, null, false],
      ["m1", "prop", "Crate", null, "C", 1, 2, undefined, true, null, false]
    ]);
    expect(run(deck(), W, "zones:import", { zones: shapes, objects })).toHaveLength(4);
    expect(codeOf(() => run(deck(), W, "zones:import", { zones: [], objects: [{ ...objects[0], x: 513 }] }))).toBe("OUT_OF_MAP");
    // Off the deckplan's top or left edge too (deep review R-018).
    expect(codeOf(() => run(deck(), W, "zones:import", { zones: [], objects: [{ ...objects[0], x: -1 }] }))).toBe("OUT_OF_MAP");
    for (const bad of [{ rot: 45 }, { kind: "monster" }, { characterId: "c1" }, { label: "" }]) {
      expect(codeOf(() => run(deck(), W, "zones:import", { zones: [], objects: [{ ...objects[0], ...bad }] }))).toBe("ZodError");
    }
    const token = (i: number): Fact => ({ t: "token:placed", token: { id: `k${i}`, mapId: "m1", kind: "npc", glyph: "", icon: null, label: "N", x: 1, y: 1, hidden: false, characterId: null, locked: false } });
    expect(codeOf(() => run(deck(Array.from({ length: 99 }, (_, i) => token(i))), W, "zones:import", { zones: [], objects }))).toBe("TOO_MANY_TOKENS");
  });

  it("MAP-15: a door names the zone behind it by its place in the file, and comes back with that zone's new id", () => {
    const facts = run(deck(), W, "zones:import", { zones: shapes, objects: [{ label: "Hatch", icon: "obj.door", x: 1, y: 1, door: { state: "locked", zone: 1 } }] });
    const lab = (facts[1] as Extract<Fact, { t: "zone:upserted" }>).zone.id;
    expect((facts[2] as Extract<Fact, { t: "token:placed" }>).token.door).toEqual({ state: "locked", zoneId: lab });
    expect(codeOf(() => run(deck(), W, "zones:import", { zones: shapes, objects: [{ label: "Hatch", x: 1, y: 1, door: { state: "open", zone: 2 } }] }))).toBe("NO_SUCH_ZONE");
  });

  it("the file itself: what an export writes parses, and anything else is refused", () => {
    const file = { format: "4tl45-map", version: 1, name: "deck-a.png", width: 512, height: 512, pxPerCell: 32, metersPerCell: 1, bands: MAP.bands, zones: shapes, image: "data:image/png;base64,AAAA" };
    expect(MapFile.parse(file).zones[0]!.name).toBe("Cargo");
    expect(MapFile.parse({ ...file, objects }).objects![0]).toEqual({ label: "Hatch", glyph: "", icon: "obj.door", x: 40, y: 50, rot: 90, hidden: false });
    for (const bad of [{ ...file, format: "other" }, { ...file, image: "data:image/svg+xml;base64,AAAA" }, { ...file, width: 9000 }]) {
      expect(MapFile.safeParse(bad).success).toBe(false);
    }
    // PRD #84: a field this version doesn't know (a later one's, or anything else) is dropped, never read.
    expect("tokens" in MapFile.parse({ ...file, tokens: [] })).toBe(false);
  });
});

describe("grid scale and range bands (MAP-03)", () => {
  it("the Warden sets the grid's scale and the bands' thresholds; a player can't; saved unchanged, nothing is logged", () => {
    const s = deck();
    expect(run(s, W, "map:grid", { pxPerCell: 24, metersPerCell: 1.5 })).toEqual([{ t: "map:grid", pxPerCell: 24, metersPerCell: 1.5 }]);
    expect(run(s, W, "map:grid", { pxPerCell: 32, metersPerCell: 1 })).toEqual([]);
    expect(run(s, W, "map:bands", { adjacent: 2, close: 15, long: 150 })).toEqual([{ t: "map:bands", bands: { adjacent: 2, close: 15, long: 150 } }]);
    expect(run(s, W, "map:bands", { adjacent: 1, close: 10, long: 100 })).toEqual([]);
    expect(codeOf(() => run(s, P1, "map:grid", { pxPerCell: 24, metersPerCell: 1 }))).toBe("FORBIDDEN");
    expect(codeOf(() => run(s, P1, "map:bands", { adjacent: 2, close: 15, long: 150 }))).toBe("FORBIDDEN");
    expect(codeOf(() => run(baseState(), W, "map:grid", { pxPerCell: 24, metersPerCell: 1 }))).toBe("NO_MAP");
    expect(codeOf(() => run(baseState(), W, "map:bands", { adjacent: 2, close: 15, long: 150 }))).toBe("NO_MAP");
  });

  it("a grid cell is 4 px or more and a band a rising distance; a live session locks both unless forced", () => {
    for (const grid of [{ pxPerCell: 3, metersPerCell: 1 }, { pxPerCell: 24, metersPerCell: 0 }, { pxPerCell: 24, metersPerCell: -1 }]) {
      expect(codeOf(() => run(deck(), W, "map:grid", grid))).toBe("ZodError");
    }
    for (const bands of [{ adjacent: 10, close: 10, long: 100 }, { adjacent: 1, close: 200, long: 100 }]) expect(codeOf(() => run(deck(), W, "map:bands", bands))).toBe("BAD_BANDS");
    expect(codeOf(() => run(deck(), W, "map:bands", { adjacent: 0, close: 10, long: 100 }))).toBe("ZodError");
    const s = live(deck());
    expect(codeOf(() => run(s, W, "map:grid", { pxPerCell: 24, metersPerCell: 1 }))).toBe("GEOMETRY_LOCKED");
    expect(codeOf(() => run(s, W, "map:bands", { adjacent: 2, close: 15, long: 150 }))).toBe("GEOMETRY_LOCKED");
    expect(codeOf(() => run(s, W, "map:grid", { pxPerCell: 24, metersPerCell: 1, force: true }))).toBe("OK");
    expect(codeOf(() => run(s, W, "map:bands", { adjacent: 2, close: 15, long: 150, force: true }))).toBe("OK");
  });

  it("a distance's band: Adjacent below its threshold, Close and Long up to theirs, Extreme beyond; metres from the grid", () => {
    const bands = { adjacent: 1, close: 10, long: 100 };
    expect([0, 0.99, 1, 10, 10.01, 100, 100.5].map((m) => rangeBand(m, bands))).toEqual(["adjacent", "adjacent", "close", "close", "long", "long", "extreme"]);
    // Three 32 px cells of 1.5 m; a 3-4-5 diagonal at 10 px a metre.
    expect(metersBetween({ pxPerCell: 32, metersPerCell: 1.5 }, { x: 0, y: 0 }, { x: 96, y: 0 })).toBe(4.5);
    expect(metersBetween({ pxPerCell: 10, metersPerCell: 1 }, { x: 0, y: 0 }, { x: 30, y: 40 })).toBe(5);
  });
});

describe("reveals (MAP-04)", () => {
  it("the Warden reveals or hides any number of zones in one intent, only those it changes; in play, never locked", () => {
    const s = live(deck([{ t: "zone:upserted", zone: zone("z1", 0, 0) }, { t: "zone:upserted", zone: zone("z2", 200, 0) }, { t: "zone:upserted", zone: zone("z3", 0, 200, true) }]));
    expect(run(s, W, "zones:reveal", { zoneIds: ["z1", "z2", "z3", "z1"], revealed: true })).toEqual([{ t: "zones:revealed", zoneIds: ["z1", "z2"], revealed: true, at: 5 }]);
    expect(run(s, W, "zones:reveal", { zoneIds: ["z3"], revealed: false })).toEqual([{ t: "zones:revealed", zoneIds: ["z3"], revealed: false, at: 5 }]);
    // Nothing to change: no fact, so no player sees a zone ping twice.
    expect(run(s, W, "zones:reveal", { zoneIds: ["z1", "z2"], revealed: false })).toEqual([]);
    expect(codeOf(() => run(s, P1, "zones:reveal", { zoneIds: ["z1"], revealed: true }))).toBe("FORBIDDEN");
    expect(codeOf(() => run(s, W, "zones:reveal", { zoneIds: ["z1", "nope"], revealed: true }))).toBe("NO_SUCH_ZONE");
    expect(codeOf(() => run(s, W, "zones:reveal", { zoneIds: [], revealed: true }))).toBe("ZodError");
  });
});
