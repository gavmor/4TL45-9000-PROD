import { describe, expect, it } from "vitest";
import type { TGameMap, TRoomState, TToken } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { type Viewer, visibleFactFor, visibleHistoryFor, visibleStateFor, visibleTiles } from "../src/visibility.js";
import { apply, baseState, zone } from "./fixtures.js";

// Payload tests (PRD §0 rule 5): serialize what a player socket would receive and prove the secrets are absent.

const W: Viewer = { seatId: "w", role: "warden" };
const P1: Viewer = { seatId: "p1", role: "player" };
const P2: Viewer = { seatId: "p2", role: "player" };

const wire = (x: unknown) => JSON.stringify(x);
const factsTo = (s: TRoomState, f: Fact, v: Viewer) => visibleFactFor(f, v, apply(s, f));

const MAP: TGameMap = {
  id: "m1",
  name: "DECK A",
  width: 512,
  height: 512,
  tileSize: 256,
  tiles: [
    { col: 0, row: 0, url: "/t/a" },
    { col: 1, row: 0, url: "/t/b" },
    { col: 0, row: 1, url: "/t/c" },
    { col: 1, row: 1, url: "/t/d" }
  ],
  pxPerCell: 32,
  metersPerCell: 1,
  bands: { adjacent: 1, close: 10, long: 100 }
};

describe("characters", () => {
  it("a player gets their own full file and only the roster projection of others", () => {
    const s = visibleStateFor(baseState(), P1);
    const own = s.characters.find((c) => c.id === "c1")!;
    const other = s.characters.find((c) => c.id === "c2")!;
    expect("notes" in own && own.notes).toBe("SECRET NOTES");
    expect(wire(other)).not.toMatch(/SECRET|Zero-G|strength|credits/);
    expect(other).toMatchObject({ roster: true, name: "Crew c2", health: { current: 15, max: 15 } });
  });

  it("a Warden's overrides and traits reach their owner and never a crewmate (CRW-11)", () => {
    const patch = {
      traits: [{ id: "t1", name: "SECRET TRAIT", description: "", effect: "", cost: "", backstory: "", uses: null, used: 0 }],
      overrides: ["combat" as const],
      armor: { name: "Vest", ap: 7, dr: 0, destroyed: false, override: true },
      skills: [{ id: "k1", name: "Zero-G", tier: "master" as const, packRef: null, override: true }],
      inventory: [{ id: "i1", name: "Keycard", qty: 1, notes: "", glyph: "", icon: null, override: true }]
    };
    const s = apply(baseState(), { t: "character:patched", characterId: "c2", patch });
    const c2 = s.characters.find((c) => c.id === "c2")!;
    const marks = /SECRET TRAIT|traits|overrides|override/;
    expect(wire(visibleStateFor(s, P1).characters.find((c) => c.id === "c2"))).not.toMatch(marks);
    // Every way a sheet travels: patched, created, set, a seat change, and the history tail.
    for (const f of [
      { t: "character:patched", characterId: "c2", patch },
      { t: "character:created", character: c2 },
      { t: "character:set", character: c2 },
      { t: "character:assigned", characterId: "c2", seatId: "p2" }
    ] as Fact[]) {
      expect(wire(visibleFactFor(f, P1, apply(s, f), s))).not.toMatch(marks);
      expect(wire(visibleHistoryFor(f, P1, s))).not.toMatch(marks);
    }
    expect(visibleStateFor(s, P1).characters.find((c) => c.id === "c2")).toMatchObject({ armor: { ap: 7 } });
    expect(visibleStateFor(s, P2).characters.find((c) => c.id === "c2")).toMatchObject(patch);
  });

  it("CRW-09: a skill in training reaches its owner and never a crewmate", () => {
    const patch = { training: { skill: "SECRET HACKING", left: "3 WEEKS" } };
    const s = apply(baseState(), { t: "character:patched", characterId: "c2", patch });
    const c2 = s.characters.find((c) => c.id === "c2")!;
    for (const f of [{ t: "character:patched", characterId: "c2", patch }, { t: "character:set", character: c2 }] as Fact[]) {
      expect(wire(visibleFactFor(f, P1, apply(s, f), s))).not.toMatch(/SECRET HACKING|training/);
      expect(wire(visibleHistoryFor(f, P1, s))).not.toMatch(/SECRET HACKING|training/);
    }
    expect(wire(visibleStateFor(s, P1))).not.toMatch(/SECRET HACKING|training/);
    expect(visibleStateFor(s, P2).characters.find((c) => c.id === "c2")).toMatchObject(patch);
  });

  it("a patch to someone else's character reaches a player only as a projection", () => {
    const out = factsTo(baseState(), { t: "character:patched", characterId: "c2", patch: { notes: "NEW SECRET", credits: 5 } }, P1);
    expect(wire(out)).not.toMatch(/SECRET|credits/);
    expect(out[0]).toMatchObject({ t: "character:set", character: { roster: true } });
  });

  it("a change of status or Stress reaches a player as itself, for the LOG, and nothing else of the patch", () => {
    const out = factsTo(baseState(), { t: "character:patched", characterId: "c2", patch: { notes: "NEW SECRET", credits: 5, stress: { current: 7, min: 2 }, status: "dying" } }, P1);
    expect(wire(out)).not.toMatch(/SECRET|credits/);
    expect(out[0]).toEqual({ t: "character:patched", characterId: "c2", patch: { stress: { current: 7, min: 2 }, status: "dying" } });
    expect(out[1]).toMatchObject({ t: "character:set", character: { roster: true } });
    expect(factsTo(baseState(), { t: "character:status", characterId: "c2", status: "dead" }, P1)[0]).toEqual({ t: "character:status", characterId: "c2", status: "dead" });
    // A patch with neither is only the projection, as before.
    expect(factsTo(baseState(), { t: "character:patched", characterId: "c2", patch: { credits: 5 } }, P1).map((f) => f.t)).toEqual(["character:set"]);
  });

  it("an assignment hands the new owner the full file", () => {
    const out = factsTo(baseState(), { t: "character:assigned", characterId: "c2", seatId: "p1" }, P1);
    expect(wire(out)).toContain("SECRET NOTES");
    // The full sheet lands before the assignment, so the new owner never holds a roster-only character as its own.
    expect(out.map((f) => f.t)).toEqual(["character:set", "character:assigned"]);
    expect(out[0]).toMatchObject({ t: "character:set", character: { id: "c2", seatId: "p1", stats: expect.any(Object) } });
  });

  it("a private edit to a crewmate's sheet sends a player nothing, live or in the history tail; a card change still goes", () => {
    const s = baseState();
    const quiet: Fact = { t: "character:patched", characterId: "c2", patch: { notes: "NEW SECRET", credits: 5 } };
    expect(visibleFactFor(quiet, P1, apply(s, quiet), s)).toEqual([]);
    // Its owner gets the file, and the Warden the fact.
    expect(visibleFactFor(quiet, P2, apply(s, quiet), s)[0]).toMatchObject({ t: "character:set", character: { notes: "NEW SECRET" } });
    expect(visibleFactFor(quiet, W, apply(s, quiet), s)).toEqual([quiet]);
    const hurt: Fact = { t: "character:patched", characterId: "c2", patch: { health: { current: 3, max: 15 } } };
    expect(visibleFactFor(hurt, P1, apply(s, hurt), s)).toMatchObject([{ t: "character:set", character: { roster: true, health: { current: 3 } } }]);
    // The sync carries every sheet whole: a past snapshot would only say when, and by whom, a sheet changed.
    expect(visibleHistoryFor(quiet, P1, apply(s, quiet))).toEqual([]);
    expect(visibleHistoryFor(hurt, P2, apply(s, hurt))).toEqual([]);
    expect(visibleHistoryFor({ t: "character:status", characterId: "c2", status: "dead" }, P1, s)).toEqual([{ t: "character:status", characterId: "c2", status: "dead" }]);
  });
});

describe("Warden-only data", () => {
  it("notes, prompts, suggestions and hidden rolls never reach a player", () => {
    const s = baseState([
      { t: "notes:set", notes: "THE ANDROID IS LYING" },
      { t: "prompt:raised", prompt: { id: "pr", kind: "panic", characterId: "c1", reason: "PROMPT REASON", payload: {}, sourceRollId: null, ts: 1 } },
      { t: "safety:suggested", suggestion: { id: "sg", kind: "veil", text: "SUGGESTED VEIL", ts: 1 } },
      {
        t: "roll:logged",
        roll: {
          id: "hid", seatId: "w", characterId: null, actorName: "WARDEN", kind: "free", key: null, label: "HIDDEN ROLL", skill: null,
          formula: "1d100", dice: [42], kept: null, target: null, advantage: "none", total: 42, outcome: null, tableRef: null,
          visibility: "warden", demandId: null, ts: 1
        }
      }
    ]);
    expect(wire(visibleStateFor(s, P1))).not.toMatch(/ANDROID IS LYING|PROMPT REASON|SUGGESTED VEIL|HIDDEN ROLL/);
    expect(wire(visibleStateFor(s, W))).toMatch(/ANDROID IS LYING/);
    for (const f of [
      { t: "notes:set", notes: "X" },
      { t: "prompt:resolved", promptId: "pr" },
      { t: "safety:suggested", suggestion: { id: "s2", kind: "line", text: "L", ts: 1 } }
    ] as Fact[]) {
      expect(factsTo(s, f, P1)).toEqual([]);
    }
  });

  it("a death save result is absent until CHECK VITALS reveals it", () => {
    const rolled: Fact = { t: "deathsave:rolled", deathSave: { characterId: "c1", result: 7, revealed: false, ts: 1 } };
    const s = apply(baseState(), rolled);
    expect(factsTo(baseState(), rolled, P1)).toEqual([{ t: "deathsave:hidden", characterId: "c1" }]);
    expect(visibleStateFor(s, P1).deathSaves).toEqual([]);
    const out = factsTo(s, { t: "deathsave:revealed", characterId: "c1" }, P2);
    expect(out).toEqual([{ t: "deathsave:rolled", deathSave: { characterId: "c1", result: 7, revealed: true, ts: 1 } }]);
  });

  it("a new hidden death save takes the old revealed one off a connected player's state, as a fresh sync would", () => {
    const facts: Fact[] = [
      { t: "deathsave:rolled", deathSave: { characterId: "c1", result: 3, revealed: false, ts: 1 } },
      { t: "deathsave:revealed", characterId: "c1" },
      { t: "deathsave:rolled", deathSave: { characterId: "c1", result: 8, revealed: false, ts: 2 } }
    ];
    // The player's live state: the projection they joined with, then each event as it reaches them.
    let server = baseState();
    let player = visibleStateFor(server, P1);
    const sent: Fact[] = [];
    for (const f of facts) {
      server = apply(server, f);
      for (const g of visibleFactFor(f, P1, server)) {
        sent.push(g);
        player = apply(player, g);
      }
    }
    expect(player.deathSaves).toEqual(visibleStateFor(server, P1).deathSaves);
    expect(player.deathSaves).toEqual([]);
    expect(wire(sent)).not.toContain('"result":8');
  });

  it("a demand reaches only the seats it targets", () => {
    const f: Fact = {
      t: "demand:issued",
      demand: { id: "d", seatIds: ["p2"], request: { kind: "save", key: "fear", skillAllowed: false, advantage: "none", label: "FEAR" }, doneBy: [], ts: 1 }
    };
    expect(factsTo(baseState(), f, P1)).toEqual([]);
    expect(factsTo(baseState(), f, P2)).toEqual([f]);
    // Its answer too: a seat never asked doesn't learn the demand's id or who answered it.
    const asked = apply(baseState(), f);
    expect(factsTo(asked, { t: "demand:resolved", demandId: "d", seatId: "p2" }, P1)).toEqual([]);
    expect(factsTo(asked, { t: "demand:resolved", demandId: "d", seatId: "p2" }, P2)).toEqual([{ t: "demand:resolved", demandId: "d", seatId: "p2" }]);
  });
});

describe("map, zones and tokens", () => {
  const withMap = () => baseState([{ t: "map:set", map: MAP }, { t: "zone:upserted", zone: zone("z1", 10, 10) }, { t: "zone:upserted", zone: zone("z2", 300, 300) }]);

  it("hidden zones, their names and their tiles never reach a player", () => {
    const s = visibleStateFor(withMap(), P1);
    expect(s.zones).toEqual([]);
    expect(s.map?.tiles).toEqual([]);
    expect(wire(s)).not.toMatch(/ZONE z|\/t\//);
  });

  it("the deckplan's name reaches a player only once one of its zones is revealed (OQ-30)", () => {
    // Before: neither the sync, nor the deckplan's own map:set, nor a sync replaying it carries the name.
    expect(visibleStateFor(withMap(), P1).map?.name).toBe("");
    expect(wire(visibleStateFor(withMap(), P1))).not.toContain("DECK A");
    expect(wire(factsTo(baseState(), { t: "map:set", map: MAP }, P1))).not.toContain("DECK A");
    expect(wire(visibleHistoryFor({ t: "map:set", map: MAP }, P1, withMap()))).not.toContain("DECK A");
    // The first reveal brings it with the tiles; the Warden always has it.
    const out = factsTo(withMap(), { t: "zones:revealed", zoneIds: ["z1"], revealed: true, at: 5 }, P1);
    expect(out.find((f) => f.t === "map:tiles")).toMatchObject({ name: "DECK A" });
    expect(visibleStateFor(apply(withMap(), { t: "zones:revealed", zoneIds: ["z1"], revealed: true, at: 5 }), P1).map?.name).toBe("DECK A");
    expect(visibleStateFor(withMap(), W).map?.name).toBe("DECK A");
  });

  it("a bulk reveal carries only the revealed geometry and the tiles it touches", () => {
    const out = factsTo(withMap(), { t: "zones:revealed", zoneIds: ["z1"], revealed: true, at: 5 }, P1);
    expect(wire(out)).toContain("ZONE z1");
    expect(wire(out)).not.toContain("ZONE z2");
    // A reveal says so (the LOG's line); a redraw of a revealed zone, below, doesn't.
    expect(out[0]).toMatchObject({ t: "zones:shown", revealed: true });
    expect(out.find((f) => f.t === "map:tiles")).toEqual({ t: "map:tiles", tiles: [{ col: 0, row: 0, url: "/t/a" }], name: "DECK A" });
  });

  it("a hidden zone's tracing, redrawing or deletion sends a player nothing; a revealed one's redraw sends its new shape and tiles (MAP-02)", () => {
    const s = withMap();
    const quiet: Fact[] = [{ t: "zone:upserted", zone: { ...zone("z2", 300, 300), name: "SECRET LAB" } }, { t: "zone:upserted", zone: zone("z9", 50, 50) }, { t: "zone:removed", zoneId: "z2" }];
    for (const f of quiet) expect(visibleFactFor(f, P1, apply(s, f), s)).toEqual([]);
    const open = apply(s, { t: "zones:revealed", zoneIds: ["z1"], revealed: true, at: 5 });
    const redrawn: Fact = { t: "zone:upserted", zone: { ...zone("z1", 300, 10, true), revealedAt: 5 } };
    const out = visibleFactFor(redrawn, P1, apply(open, redrawn), open);
    expect(out[0]).toEqual({ t: "zones:shown", zones: [(redrawn as Extract<Fact, { t: "zone:upserted" }>).zone] });
    expect(out.find((f) => f.t === "map:tiles")).toEqual({ t: "map:tiles", tiles: [{ col: 1, row: 0, url: "/t/b" }], name: "DECK A" });
    const gone: Fact = { t: "zone:removed", zoneId: "z1" };
    expect(visibleFactFor(gone, P1, apply(open, gone), open)).toEqual([gone, { t: "map:tiles", tiles: [], name: "" }]);
  });

  it("a hidden token's removal sends a player nothing; a visible one's is taken off their map (MAP-06)", () => {
    const base = { mapId: "m1", kind: "monster" as const, glyph: "", icon: null, label: "THING", x: 10, y: 10, characterId: null, locked: false };
    const s = baseState([{ t: "map:set", map: MAP }, { t: "token:placed", token: { ...base, id: "lurker", hidden: true } }, { t: "token:placed", token: { ...base, id: "crate", hidden: false } }]);
    const hidden: Fact = { t: "token:removed", tokenId: "lurker" };
    const shown: Fact = { t: "token:removed", tokenId: "crate" };
    expect(visibleFactFor(hidden, P1, apply(s, hidden), s)).toEqual([]);
    expect(visibleFactFor(shown, P1, apply(s, shown), s)).toEqual([shown]);
  });

  it("tiles use the polygon, not its bounding box", () => {
    // An L along the top and left edges: its bounding box covers all four tiles, the polygon misses tile d.
    const ell = { ...zone("z3", 0, 0, true), polygon: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 20 }, { x: 20, y: 20 }, { x: 20, y: 500 }, { x: 0, y: 500 }] };
    expect(visibleTiles(MAP, [ell]).map((t) => t.url)).toEqual(["/t/a", "/t/b", "/t/c"]);
  });

  it("a wall on a tile edge only touches the tile beyond it: that tile stays hidden (deep review R-001)", () => {
    const rect = (x1: number, y1: number, x2: number, y2: number) => ({ ...zone("z4", 0, 0, true), polygon: [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }] });
    const urls = (x1: number, y1: number, x2: number, y2: number) => visibleTiles(MAP, [rect(x1, y1, x2, y2)]).map((t) => t.url);
    // Exactly tile a: b, c and d share only an edge or a corner with it.
    expect(urls(0, 0, 256, 256)).toEqual(["/t/a"]);
    // A room whose east wall is the tile edge.
    expect(urls(64, 32, 256, 96)).toEqual(["/t/a"]);
    // One that really crosses into every tile still reveals them all.
    expect(urls(200, 200, 300, 300)).toEqual(["/t/a", "/t/b", "/t/c", "/t/d"]);
  });

  it("a hidden zone's environment readings are dropped", () => {
    const f: Fact = { t: "env:set", zoneId: "z2", env: { atmosphere: "toxic", o2: 4, pressureKpa: null, tempC: null, radiation: 9, gravityG: null, power: null, lights: null } };
    expect(factsTo(withMap(), f, P1)).toEqual([]);
  });

  it("hidden tokens and their moves never reach a player; history never replays moves", () => {
    const monster = { id: "k1", mapId: "m1", kind: "monster" as const, glyph: "M", icon: null, label: "THE THING", x: 5, y: 5, hidden: true, characterId: null, locked: false };
    const s = apply(withMap(), { t: "token:placed", token: monster });
    expect(wire(visibleStateFor(s, P1))).not.toContain("THE THING");
    expect(factsTo(withMap(), { t: "token:placed", token: monster }, P1)).toEqual([]);
    expect(factsTo(s, { t: "token:moved", tokenId: "k1", x: 9, y: 9 }, P1)).toEqual([]);
    const shown = apply(s, { t: "token:hidden", tokenId: "k1", hidden: false });
    expect(visibleHistoryFor({ t: "token:moved", tokenId: "k1", x: 9, y: 9 }, P1, shown)).toEqual([]);
    expect(factsTo(shown, { t: "token:hidden", tokenId: "k1", hidden: true }, P1)).toEqual([{ t: "token:removed", tokenId: "k1" }]);
    // A hidden token's relabel and lock reach no player either, live or replayed.
    for (const f of [{ t: "token:updated", tokenId: "k1", patch: { label: "THE THING TOO" } }, { t: "token:locked", tokenId: "k1", locked: true }] as Fact[]) {
      expect(factsTo(s, f, P1)).toEqual([]);
      expect(visibleHistoryFor(f, P1, s)).toEqual([]);
    }
  });

  it("a deckplan replaced since never replays to a player (its name and size); today's does, with its revealed tiles", () => {
    const old: Fact = { t: "map:set", map: { ...MAP, id: "m0", name: "ALIEN HIVE" } };
    const now = withMap();
    expect(visibleHistoryFor(old, P1, now)).toEqual([]);
    expect(visibleHistoryFor(old, W, now)).toEqual([old]);
    expect(visibleHistoryFor({ t: "map:set", map: MAP }, P1, now)).toHaveLength(1);
  });

  it("a re-imaged deckplan's first map:set replays as today's map: its first file's name and tiles never (deep review R-003)", () => {
    const first: Fact = { t: "map:set", map: { ...MAP, name: "monster-positions.png", tiles: MAP.tiles.map((x) => ({ ...x, url: `/old${x.url}` })) } };
    const now = baseState([
      first,
      { t: "zone:upserted", zone: zone("z1", 10, 10) },
      { t: "map:tiles", tiles: [], name: "monster-positions.png" },
      { t: "map:tiles", tiles: MAP.tiles, name: "deck.png" },
      { t: "zones:revealed", zoneIds: ["z1"], revealed: true, at: 5 }
    ] as Fact[]);
    const replayed = wire(visibleHistoryFor(first, P1, now));
    expect(replayed).not.toMatch(/monster-positions|\/old\//);
    expect(replayed).toContain("deck.png");
    expect(visibleHistoryFor(first, P1, now)).toEqual([{ t: "map:set", map: visibleStateFor(now, P1).map }]);
  });

  it("an old reveal of a zone hidden today is dropped from the history tail", () => {
    const now = apply(withMap(), { t: "zones:revealed", zoneIds: ["z1"], revealed: false, at: 9 });
    expect(visibleHistoryFor({ t: "zones:revealed", zoneIds: ["z1"], revealed: true, at: 5 }, P1, now)).toEqual([]);
  });

  it("the history tail replays no removal: a past one can't tell a hidden token's or zone's (MAP-04, MAP-06)", () => {
    const lurker = { id: "k1", mapId: "m1", kind: "monster" as const, glyph: "", icon: null, label: "THING", x: 5, y: 5, hidden: true, characterId: null, locked: false };
    // A monster hidden to the end, then removed; one shown once and hidden again; a zone revealed, then hidden; one deleted.
    const past: Fact[] = [
      { t: "token:placed", token: lurker },
      { t: "token:removed", tokenId: "k1" },
      { t: "token:placed", token: { ...lurker, id: "k2" } },
      { t: "token:hidden", tokenId: "k2", hidden: false },
      { t: "token:hidden", tokenId: "k2", hidden: true },
      { t: "zones:revealed", zoneIds: ["z1"], revealed: true, at: 5 },
      { t: "zones:revealed", zoneIds: ["z1"], revealed: false, at: 6 },
      { t: "zone:removed", zoneId: "z2" }
    ];
    const now = past.reduce((s, f) => apply(s, f), withMap());
    expect(wire(past.flatMap((f) => visibleHistoryFor(f, P1, now)))).not.toMatch(/"(k1|k2|z1|z2)"/);
    expect(past.flatMap((f) => visibleHistoryFor(f, W, now))).toEqual(past);
  });
});

describe("doors and props in the fog (MAP-15, OQ-36)", () => {
  const prop = (id: string, x: number, y: number, more: Partial<TToken> = {}): TToken =>
    ({ id, mapId: "m1", kind: "prop", glyph: "", icon: "obj.console", label: id.toUpperCase(), x, y, hidden: false, characterId: null, locked: false, ...more });
  const door = prop("hatch", 50, 110, { icon: "obj.door", door: { state: "closed", zoneId: "z1" } });
  const crate = prop("crate", 200, 200, { icon: "item.crate" });
  // z1 (10…110) is hidden, with a console inside; a door stands on its wall; a crate is out in the open; a monster
  // inside keeps its own hidden flag.
  const room = () =>
    baseState([
      { t: "map:set", map: MAP },
      { t: "zone:upserted", zone: zone("z1", 10, 10) },
      { t: "token:placed", token: prop("console", 50, 50) },
      { t: "token:placed", token: door },
      { t: "token:placed", token: crate },
      { t: "token:placed", token: { ...prop("thing", 60, 60), kind: "monster", icon: null } }
    ]);
  const step = (s: TRoomState, f: Fact) => visibleFactFor(f, P1, apply(s, f), s);

  it("a prop inside a hidden zone, and a door's zone, reach no player: not in the sync, nor in its placing", () => {
    const s = visibleStateFor(room(), P1);
    expect(s.tokens.map((k) => k.id)).toEqual(["hatch", "crate", "thing"]);
    expect(s.tokens[0]!.door).toEqual({ state: "closed", zoneId: null });
    expect(wire(s)).not.toMatch(/CONSOLE|"z1"/);
    expect(step(room(), { t: "token:placed", token: prop("locker", 20, 20, { icon: "obj.locker" }) })).toEqual([]);
    expect(visibleStateFor(room(), W).tokens).toHaveLength(4);
  });

  it("the zone's reveal brings the props inside, whole; hiding it again takes them back", () => {
    const open: Fact = { t: "zones:revealed", zoneIds: ["z1"], revealed: true, at: 5 };
    expect(step(room(), open).filter((f) => f.t.startsWith("token:"))).toEqual([{ t: "token:placed", token: prop("console", 50, 50) }]);
    const shut: Fact = { t: "zones:revealed", zoneIds: ["z1"], revealed: false, at: 6 };
    expect(step(apply(room(), open), shut).filter((f) => f.t.startsWith("token:"))).toEqual([{ t: "token:removed", tokenId: "console" }]);
  });

  it("a prop moved into the fog leaves the phones and one moved out arrives; nothing of it goes out while inside", () => {
    const into: Fact = { t: "token:moved", tokenId: "crate", x: 30, y: 30 };
    expect(step(room(), into)).toEqual([{ t: "token:removed", tokenId: "crate" }]);
    const inside = apply(room(), into);
    for (const f of [{ t: "token:moved", tokenId: "crate", x: 40, y: 40 }, { t: "token:updated", tokenId: "crate", patch: { label: "AMMO" } }, { t: "token:removed", tokenId: "crate" }, { t: "token:hidden", tokenId: "crate", hidden: true }] as Fact[]) {
      expect(step(inside, f)).toEqual([]);
    }
    expect(step(inside, { t: "token:moved", tokenId: "crate", x: 200, y: 200 })).toEqual([{ t: "token:placed", token: crate }]);
  });

  it("a zone traced around a prop takes it off the phones; the zone's deletion gives it back", () => {
    const traced: Fact = { t: "zone:upserted", zone: zone("z5", 150, 150) };
    expect(step(room(), traced)).toEqual([{ t: "token:removed", tokenId: "crate" }]);
    expect(step(apply(room(), traced), { t: "zone:removed", zoneId: "z5" })).toEqual([{ t: "token:placed", token: crate }]);
  });

  it("a door's state reaches the table, its zone never; the Warden's copy keeps it", () => {
    const f: Fact = { t: "token:updated", tokenId: "hatch", patch: { door: { state: "locked", zoneId: "z1" } } };
    expect(step(room(), f)).toEqual([{ t: "token:updated", tokenId: "hatch", patch: { door: { state: "locked", zoneId: null } } }]);
    expect(visibleFactFor(f, W, apply(room(), f), room())).toEqual([f]);
    // Re-pointed to another zone, the door looks the same to a player: nothing goes out, not even that it changed.
    const repointed: Fact = { t: "token:updated", tokenId: "hatch", patch: { door: { state: "closed", zoneId: "z9" } } };
    expect(step(room(), repointed)).toEqual([]);
  });

  it("the history replays no prop in the fog, nor a door's zone: a past placing is judged against today", () => {
    expect(visibleHistoryFor({ t: "token:placed", token: prop("console", 50, 50) }, P1, room())).toEqual([]);
    expect(wire(visibleHistoryFor({ t: "token:placed", token: door }, P1, room()))).not.toContain('"z1"');
  });
});

describe("comms, events, timers, safety", () => {
  const s = baseState([
    { t: "channel:upserted", channel: { id: "ch1", name: "SECRET CHANNEL", memberIds: ["p2"], open: true } },
    { t: "comms:sent", message: { id: "m1", channelId: null, toSeatId: "p2", fromSeatId: "w", fromName: "WARDEN", body: "PRIVATE TO TWO", sentAt: 1 } },
    { t: "event:fired", event: { id: "e1", templateKey: "custom", headline: "ONLY TWO SEES", subline: "", body: "", mode: "ticker", severity: "warn", soundId: null, target: ["p2"], ts: 1 } },
    { t: "timer:started", timer: { id: "t1", label: "SELF DESTRUCT", endsAt: 9, remainingMs: 9, durationMs: 9, visibility: "warden", state: "running" } },
    { t: "safety:signal", signal: { id: "x1", kind: "x", note: "SIGNAL NOTE", ts: 1, ack: null } }
  ]);

  it("non-members never learn a channel's name; private lines and targeted events stay private", () => {
    expect(wire(visibleStateFor(s, P1))).not.toMatch(/SECRET CHANNEL|PRIVATE TO TWO|ONLY TWO SEES|SELF DESTRUCT|SIGNAL NOTE/);
    expect(wire(visibleStateFor(s, P2))).toMatch(/SECRET CHANNEL[\s\S]*PRIVATE TO TWO[\s\S]*ONLY TWO SEES/);
  });

  it("a channel a viewer was never in sends them nothing when it opens, changes or closes, not even its id (deep review R-002)", () => {
    const live = (f: Fact, v: Viewer) => visibleFactFor(f, v, apply(s, f), s);
    const opened: Fact = { t: "channel:upserted", channel: { id: "ch2", name: "MUTINY", memberIds: ["p2"], open: true } };
    const renamed: Fact = { t: "channel:upserted", channel: { id: "ch1", name: "RENAMED", memberIds: ["p2"], open: true } };
    const closed: Fact = { t: "channel:upserted", channel: { id: "ch1", name: "SECRET CHANNEL", memberIds: ["p2"], open: false } };
    expect([opened, renamed, closed].map((f) => live(f, P1))).toEqual([[], [], []]);
    expect(live(renamed, P2)).toEqual([renamed]);
    // A member taken out still has it taken back.
    const both = apply(s, { t: "channel:upserted", channel: { id: "ch1", name: "SECRET CHANNEL", memberIds: ["p1", "p2"], open: true } });
    const out: Fact = { t: "channel:upserted", channel: { id: "ch1", name: "SECRET CHANNEL", memberIds: ["p2"], open: true } };
    expect(visibleFactFor(out, P1, apply(both, out), both)).toEqual([{ t: "channel:removed", channelId: "ch1" }]);
  });

  it("an event to chosen crew names only the viewer among them; one to everyone goes as it is (ATM-01)", () => {
    const base = { templateKey: "custom", subline: "", body: "", mode: "takeover" as const, severity: "danger" as const, soundId: null, ts: 2 };
    const pair: Fact = { t: "event:fired", event: { ...base, id: "e2", headline: "YOU TWO", target: ["p1", "p2"] } };
    expect(factsTo(s, pair, P1)).toEqual([{ t: "event:fired", event: { ...base, id: "e2", headline: "YOU TWO", target: ["p1"] } }]);
    expect(visibleStateFor(apply(s, pair), P2).events.find((e) => e.id === "e2")?.target).toEqual(["p2"]);
    expect(factsTo(s, pair, W)).toEqual([pair]);
    const all: Fact = { t: "event:fired", event: { ...base, id: "e3", headline: "EVERYONE", target: "all" } };
    expect(factsTo(s, all, P1)).toEqual([all]);
  });

  it("a Warden-only countdown, its pauses and its stop reach no player, live or replayed; an open one's do (ATM-03)", () => {
    // Its start, with its label and length, too.
    const fresh: Fact = { t: "timer:started", timer: { id: "t9", label: "SECRET CLOCK", endsAt: 9, remainingMs: 9, durationMs: 9, visibility: "warden", state: "running" } };
    expect(factsTo(s, fresh, P1)).toEqual([]);
    expect(visibleHistoryFor(fresh, P1, apply(s, fresh))).toEqual([]);
    const hidden: Fact[] = [
      { t: "timer:updated", timerId: "t1", state: "paused", endsAt: 9, remainingMs: 5 },
      { t: "timer:stopped", timerId: "t1", visibility: "warden" }
    ];
    let now = s;
    for (const f of hidden) {
      expect(visibleFactFor(f, P1, apply(now, f), now)).toEqual([]);
      now = apply(now, f);
    }
    for (const f of hidden) expect(visibleHistoryFor(f, P1, now)).toEqual([]);
    const open: Fact = { t: "timer:stopped", timerId: "t2", visibility: "all" };
    expect(visibleHistoryFor(open, P1, now)).toEqual([open]);
  });

  it("a past channel in the history tail is judged by today's members, not those it had then", () => {
    // Then P1 was a member of SECRET CHANNEL; today only P2 is (s above).
    const old: Fact = { t: "channel:upserted", channel: { id: "ch1", name: "SECRET CHANNEL", memberIds: ["p1", "p2"], open: true } };
    expect(visibleHistoryFor(old, P1, s)).toEqual([]);
    expect(visibleHistoryFor(old, P2, s)).toEqual([{ t: "channel:upserted", channel: s.channels[0] }]);
    // Gone today: nobody gets it back from history.
    expect(visibleHistoryFor(old, P2, { ...s, channels: [] })).toEqual([]);
    expect(visibleHistoryFor(old, W, s)).toEqual([old]);
  });

  it("a safety signal carries no sender, and players see only its acknowledgement", () => {
    expect(Object.keys(s.safety.signals[0]!)).toEqual(["id", "kind", "note", "ts", "ack"]);
    expect(factsTo(s, { t: "safety:signal", signal: { id: "x2", kind: "pause", note: "N", ts: 2, ack: null } }, P1)).toEqual([]);
    const out = factsTo(s, { t: "safety:ack", signalId: "x1", ack: "skipped" }, P1);
    // Without its note, nor the moment it was tapped (who had a phone in hand then): ts 0.
    expect(out).toEqual([{ t: "safety:signal", signal: { id: "x1", kind: "x", note: "", ts: 0, ack: "skipped" } }]);
    // A fresh sync after the answer keeps the signal and drops its note, which is the Warden's alone, and its time.
    const acked = apply(s, { t: "safety:ack", signalId: "x1", ack: "skipped" });
    expect(visibleStateFor(acked, P1).safety.signals).toEqual([{ id: "x1", kind: "x", note: "", ts: 0, ack: "skipped" }]);
    expect(visibleStateFor(acked, W).safety.signals[0]!.ts).toBe(1);
  });
});
