import { describe, expect, it } from "vitest";
import type { TGameMap, TPuzzle, TRoomState } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { PuzzleFile, sharePuzzle, unsharePuzzle } from "../src/puzzle-file.js";
import { RoomImport, roomImportFacts } from "../src/room-file.js";
import { apply, baseState, zone } from "./fixtures.js";
import { runIntent } from "../src/intents.js";
import { ContentPack } from "../src/pack.js";
import generic from "../../../content-packs/generic/pack.json" with { type: "json" };

// Issue #13, PUZ-11: a puzzle shared as a file and brought into another room. Map links go by name: the token it opens
// from, the door, zone and token its outcomes touch; the ones the other map lacks are listed, never guessed.

const MAP: TGameMap = { id: "m1", name: "DECK A", width: 512, height: 512, tileSize: 256, tiles: [], pxPerCell: 32, metersPerCell: 1, bands: { adjacent: 1, close: 10, long: 100 } };
const token = (id: string, label: string, extra: object = {}) => ({ id, mapId: "m1", kind: "prop" as const, glyph: "", icon: "obj.locker", label, x: 50, y: 50, hidden: false, characterId: null, locked: false, ...extra });
const NONE = { event: null, stress: 0, damage: null, wound: "blunt" as const, confirm: false, doors: [], zones: [], tokens: [] };
const PUZZLE: TPuzzle = {
  id: "pz",
  name: "VAULT",
  type: "keypad",
  keypad: { code: "4719", length: 4, feedback: "inPlace" },
  attempts: 3,
  lockout: "fail",
  timeMs: null,
  hints: 1,
  clue: { text: "Under the desk", image: null, answer: true },
  skills: null,
  outcomes: { solved: { ...NONE, doors: ["k2"], zones: ["z1"] }, failed: { ...NONE, stress: 2, tokens: ["k3"] } }
};
const fold = (s: TRoomState, facts: Fact[]) => facts.reduce((x, f) => apply(x, f), s);

/** A room with the vault's map: CARGO HOLD, the LOCKER it opens from, the HATCH door and a hidden CRATE. */
function room(id: string, labels = ["LOCKER", "HATCH", "CRATE"]) {
  return baseState([
    { t: "map:set", map: { ...MAP, id } },
    { t: "zone:upserted", zone: { ...zone("z1", 10, 10), name: "CARGO HOLD" } },
    { t: "token:placed", token: token("k1", labels[0]!, { puzzleId: "pz" }) },
    { t: "token:placed", token: token("k2", labels[1]!, { icon: "obj.door", door: { state: "closed", zoneId: "z1" } }) },
    { t: "token:placed", token: token("k3", labels[2]!, { hidden: true }) },
    { t: "puzzle:saved", puzzle: PUZZLE }
  ]);
}

describe("puzzles: the generic pack's examples (PUZ-11)", () => {
  it("one of each type in each language, each a puzzle the library takes as it is", () => {
    const pack = ContentPack.parse(generic);
    const examples = pack.puzzles ?? [];
    for (const locale of ["en", "es"] as const) expect(examples.filter((x) => x.locale === locale).map((x) => x.puzzle.type).sort()).toEqual(["dials", "keypad", "password", "wires"]);
    const s = baseState();
    for (const { puzzle } of examples) {
      const back = unsharePuzzle(s, puzzle, null);
      expect(back.missing).toEqual([]);
      const saved = runIntent({ state: s, seatId: "w", role: "warden", rng: () => 0, newId: () => "x", now: 1, pack: null }, "puzzle:save", back.puzzle);
      expect(saved[0]).toMatchObject({ t: "puzzle:saved", puzzle: { name: puzzle.name, type: puzzle.type } });
    }
  });
});

describe("puzzles: sharing (PUZ-11)", () => {
  it("a file holds the puzzle with its links by name, and comes back the same puzzle in a room with those names", () => {
    const from = room("m1");
    const shared = sharePuzzle(from, PUZZLE, null);
    expect(shared).toMatchObject({ name: "VAULT", opensFrom: ["LOCKER"], outcomes: { solved: { doors: ["HATCH"], zones: ["CARGO HOLD"] }, failed: { tokens: ["CRATE"] } } });
    expect(shared).not.toHaveProperty("id");
    const file = PuzzleFile.parse(JSON.parse(JSON.stringify({ format: "4tl45-puzzles", version: 1, puzzles: [shared] })));
    // Elsewhere the same names have other ids; the case of a name doesn't matter.
    const to = { ...room("m2", ["locker", "HATCH", "CRATE"]), puzzles: [] };
    const relabel = { ...to, tokens: to.tokens.map((k) => ({ ...k, id: `x${k.id}`, puzzleId: null })), zones: to.zones.map((z) => ({ ...z, id: "xz1" })) };
    const back = unsharePuzzle(relabel, file.puzzles[0]!, null);
    expect(back.missing).toEqual([]);
    expect(back.opensFrom).toEqual(["xk1"]);
    expect(back.puzzle).toEqual({ ...PUZZLE, id: undefined, outcomes: { solved: { ...NONE, doors: ["xk2"], zones: ["xz1"] }, failed: { ...NONE, stress: 2, tokens: ["xk3"] } } } as unknown as Omit<TPuzzle, "id">);
  });

  it("a name the map lacks is dropped and listed; a bad file is refused whole", () => {
    const shared = sharePuzzle(room("m1"), PUZZLE, null);
    const bare = baseState([{ t: "map:set", map: MAP }, { t: "token:placed", token: token("k1", "LOCKER") }]);
    const back = unsharePuzzle(bare, shared, null);
    expect(back.missing).toEqual(["HATCH", "CARGO HOLD", "CRATE"]);
    expect(back.opensFrom).toEqual(["k1"]);
    expect(back.puzzle.outcomes).toMatchObject({ solved: { doors: [], zones: [] }, failed: { tokens: [] } });
    const file = { format: "4tl45-puzzles", version: 1, puzzles: [shared] };
    expect(PuzzleFile.safeParse({ ...file, puzzles: [{ ...shared, type: "sudoku" }] }).success).toBe(false);
    expect(PuzzleFile.safeParse({ ...file, puzzles: Array.from({ length: 51 }, () => shared) }).success).toBe(false);
    expect(PuzzleFile.safeParse({ ...file, puzzles: [{ ...shared, clue: { text: "", answer: false, image: { name: "x.png", alt: "", data: "data:text/html;base64,PGI+" } } }] }).success).toBe(false);
    expect(PuzzleFile.safeParse({ ...file, format: "4tl45-room" }).success).toBe(false);
  });

  it("EXPORT ROOM's library comes back with the room: saved, linked to its locker by name", () => {
    const shared = sharePuzzle(room("m1"), PUZZLE, null);
    let ids = 0;
    const fresh = baseState([{ t: "map:set", map: { ...MAP, id: "m9" } }]);
    const file = RoomImport.parse({
      characters: [],
      notes: [],
      channels: [],
      map: { pxPerCell: 32, metersPerCell: 1, bands: MAP.bands, zones: [{ name: "CARGO HOLD", polygon: zone("z1", 10, 10).polygon }], objects: [{ label: "LOCKER", glyph: "", icon: "obj.locker", x: 50, y: 50, rot: 0, hidden: false }, { label: "HATCH", glyph: "", icon: "obj.door", x: 60, y: 60, rot: 0, hidden: false, door: { state: "closed", zone: 0 } }] },
      puzzles: [shared]
    });
    const after = fold(fresh, roomImportFacts(fresh, file, () => `n${++ids}`, 5));
    const [p] = after.puzzles;
    expect(p).toMatchObject({ name: "VAULT", keypad: { code: "4719" } });
    const locker = after.tokens.find((k) => k.label === "LOCKER")!;
    const hatch = after.tokens.find((k) => k.label === "HATCH")!;
    expect(locker.puzzleId).toBe(p!.id);
    expect(p!.outcomes).toMatchObject({ solved: { doors: [hatch.id], zones: [after.zones[0]!.id] }, failed: { tokens: [] } });
    // A picture still as data never reaches the server's store; one of another room's uploads is refused whole.
    const clue = { text: "x", answer: false };
    const asData = RoomImport.parse({ ...file, puzzles: [{ ...shared, clue: { ...clue, image: { name: "n.png", alt: "", data: "data:image/png;base64,iVBORw0KGgo=" } } }] });
    expect(fold(fresh, roomImportFacts(fresh, asData, () => `d${++ids}`, 5)).puzzles[0]!.clue).toEqual({ ...clue, image: null });
    const foreign = { kind: "image", name: "n.png", alt: "", url: "/uploads/other-room/00000000-0000-4000-8000-000000000000.mail.png", bytes: 9 };
    expect(() => roomImportFacts(fresh, RoomImport.parse({ ...file, puzzles: [{ ...shared, clue: { ...clue, image: foreign } }] }), () => `f${++ids}`, 5)).toThrow("BAD_PUZZLE");
  });

  it("a link on a shelved deck is joined on that deck; the shelf keeps its order; a name on no deck is listed (audit A07)", () => {
    const shared = sharePuzzle(room("m1"), PUZZLE, null);
    let ids = 0;
    const setup = (objects: object[]) => ({ pxPerCell: 32, metersPerCell: 1, bands: MAP.bands, zones: [{ name: "CARGO HOLD", polygon: zone("z1", 10, 10).polygon }], objects });
    const hatch = { label: "HATCH", glyph: "", icon: "obj.door", x: 60, y: 60, rot: 0, hidden: false, door: { state: "closed", zone: 0 } };
    const locker = { label: "LOCKER", glyph: "", icon: "obj.locker", x: 50, y: 50, rot: 0, hidden: false };
    // Uploaded as IMPORT ROOM does: two decks on the shelf, then the room's own in view.
    const fresh = baseState([{ t: "map:set", map: { ...MAP, id: "a" } }, { t: "deck:shelved" }, { t: "map:set", map: { ...MAP, id: "b" } }, { t: "deck:shelved" }, { t: "map:set", map: { ...MAP, id: "own" } }]);
    const file = RoomImport.parse({ characters: [], notes: [], channels: [], map: setup([hatch]), decks: [setup([]), setup([locker])], puzzles: [shared] });
    const missing: string[] = [];
    const after = fold(fresh, roomImportFacts(fresh, file, () => `n${++ids}`, 5, missing));
    const [p] = after.puzzles;
    expect([after.map!.id, after.decks.map((d) => d.map.id)]).toEqual(["own", ["a", "b"]]);
    expect(after.decks[1]!.tokens.find((k) => k.label === "LOCKER")!.puzzleId).toBe(p!.id);
    expect(missing).toEqual(["CRATE"]);
    // A room whose decks were all on the shelf comes back that way.
    const bare = baseState([{ t: "map:set", map: { ...MAP, id: "a" } }, { t: "deck:shelved" }, { t: "map:set", map: { ...MAP, id: "b" } }, { t: "deck:shelved" }]);
    const shelved = fold(bare, roomImportFacts(bare, RoomImport.parse({ ...file, map: null }), () => `s${++ids}`, 5));
    expect([shelved.map, shelved.decks.map((d) => d.map.id)]).toEqual([null, ["a", "b"]]);
    expect(shelved.decks[1]!.tokens.find((k) => k.label === "LOCKER")!.puzzleId).toBe(shelved.puzzles[0]!.id);
  });
});
