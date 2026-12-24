import { describe, expect, it } from "vitest";
import type { TCharacter, TGameMap, TRoomState } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { RoomFile, RoomImport, roomImportFacts } from "../src/room-file.js";
import { apply, baseState, codeOf, zone } from "./fixtures.js";

// REP-06 (issue #2): a room as one file, and its import into a new room: the characters (new ids, on no seat), the
// map's grid, bands, zones and objects through the Warden's own intents, the notes, and the channels with no members.

const MAP: TGameMap = { id: "m1", name: "DECK A", width: 512, height: 512, tileSize: 256, tiles: [], pxPerCell: 32, metersPerCell: 1, bands: { adjacent: 1, close: 10, long: 100 } };
let ids = 0;
const newId = () => `n${++ids}`;
const fold = (s: TRoomState, facts: Fact[]) => facts.reduce((x, f) => apply(x, f), s);

/** A played room, and its file as EXPORT ROOM writes it (the image aside). */
function exported() {
  const room = baseState([
    { t: "map:set", map: { ...MAP, pxPerCell: 24, bands: { adjacent: 2, close: 12, long: 120 } } },
    { t: "zone:upserted", zone: { ...zone("z1", 10, 10), name: "CARGO HOLD" } },
    { t: "token:placed", token: { id: "k1", mapId: "m1", kind: "prop", glyph: "", icon: "obj.door", label: "HATCH", x: 50, y: 112, hidden: false, characterId: null, locked: false, rot: 90, door: { state: "locked", zoneId: "z1" } } },
    { t: "notes:set", notes: "The twist" },
    { t: "note:named", noteId: "n2nd", name: "NPCS" },
    { t: "notes:set", notes: "Dr Vance", noteId: "n2nd" },
    { t: "channel:upserted", channel: { id: "ch", name: "ENGINEERING", memberIds: ["p1"], open: true } }
  ]);
  const file = {
    characters: room.characters as TCharacter[],
    notes: room.notes.map(({ name, text }) => ({ name, text })),
    channels: room.channels.map(({ name, open }) => ({ name, open })),
    map: { pxPerCell: 24, metersPerCell: 1, bands: { adjacent: 2, close: 12, long: 120 }, zones: [{ name: "CARGO HOLD", polygon: zone("z1", 10, 10).polygon }], objects: [{ label: "HATCH", glyph: "", icon: "obj.door", x: 50, y: 112, rot: 90 as const, hidden: false, door: { state: "locked" as const, zone: 0 } }] }
  };
  return { room, file };
}

describe("a room file (REP-06)", () => {
  it("imports into a new room as the room it came from: new ids, no seats, member-less channels, the door on its zone", () => {
    const { room, file } = exported();
    const fresh = baseState([{ t: "map:set", map: { ...MAP, id: "m9" } }]);
    const after = fold(fresh, roomImportFacts(fresh, RoomImport.parse(file), newId, 5));
    const added = after.characters.slice(fresh.characters.length) as TCharacter[];
    expect(added.map((c) => [c.name, c.seatId])).toEqual((room.characters as TCharacter[]).map((c) => [c.name, null]));
    expect(added.map((c) => c.stats)).toEqual((room.characters as TCharacter[]).map((c) => c.stats));
    expect(added.every((c) => !room.characters.some((x) => x.id === c.id))).toBe(true);
    expect(after.map).toMatchObject({ id: "m9", pxPerCell: 24, bands: { adjacent: 2, close: 12, long: 120 } });
    expect(after.zones.map((z) => [z.name, z.polygon, z.revealed])).toEqual([["CARGO HOLD", zone("z1", 10, 10).polygon, false]]);
    expect(after.tokens.map((k) => [k.label, k.rot, k.door])).toEqual([["HATCH", 90, { state: "locked", zoneId: after.zones[0]!.id }]]);
    expect(after.notes.map((n) => [n.name, n.text])).toEqual([["", "The twist"], ["NPCS", "Dr Vance"]]);
    expect(after.channels.map((c) => [c.name, c.memberIds, c.open])).toEqual([["ENGINEERING", [], true]]);
  });

  it("a sheet's once-a-session trauma mark stays in its old room: the new room numbers sessions afresh (audit A13)", () => {
    const { file } = exported();
    const used = { ...file, map: null, characters: file.characters.map((c) => ({ ...c, traumaUsedInSession: 1 })) };
    const after = fold(baseState(), roomImportFacts(baseState(), RoomImport.parse(used), newId, 5));
    expect(after.characters.slice(baseState().characters.length).map((c) => (c as TCharacter).traumaUsedInSession)).toEqual(file.characters.map(() => null));
  });

  // MAP-10: the shelved decks travel too. Their images are uploaded and shelved first, in the file's order.
  it("imports the shelved decks onto the shelf, each with its own setup, and leaves the room's own deck active", () => {
    const { file } = exported();
    const lower = { pxPerCell: 16, metersPerCell: 2, bands: { adjacent: 1, close: 5, long: 50 }, zones: [{ name: "REACTOR", polygon: zone("z2", 20, 20).polygon }], objects: [] };
    const uploaded = baseState([{ t: "map:set", map: { ...MAP, id: "low" } }, { t: "deck:shelved" }, { t: "map:set", map: { ...MAP, id: "m9" } }]);
    const after = fold(uploaded, roomImportFacts(uploaded, RoomImport.parse({ ...file, decks: [lower] }), newId, 5));
    expect(after.map).toMatchObject({ id: "m9", pxPerCell: 24 });
    expect(after.zones.map((z) => z.name)).toEqual(["CARGO HOLD"]);
    expect(after.decks.map((d) => [d.map.id, d.map.pxPerCell, d.map.metersPerCell, d.zones.map((z) => z.name)])).toEqual([["low", 16, 2, ["REACTOR"]]]);
    // A room whose every deck was on the shelf comes back the same way; a deck with no image uploaded is refused.
    const bare = baseState([{ t: "map:set", map: { ...MAP, id: "low" } }, { t: "deck:shelved" }]);
    const shelved = fold(bare, roomImportFacts(bare, RoomImport.parse({ ...file, map: null, decks: [lower] }), newId, 5));
    expect([shelved.map, shelved.decks.map((d) => d.zones.length)]).toEqual([null, [1]]);
    expect(codeOf(() => roomImportFacts(baseState(), RoomImport.parse({ ...file, map: null, decks: [lower] }), newId, 5))).toBe("NO_MAP");
  });

  it("a map in the file needs the deckplan uploaded first; a room without one imports the rest", () => {
    const { file } = exported();
    expect(codeOf(() => roomImportFacts(baseState(), RoomImport.parse(file), newId, 5))).toBe("NO_MAP");
    const after = fold(baseState(), roomImportFacts(baseState(), RoomImport.parse({ ...file, map: null }), newId, 5));
    expect(after.map).toBeNull();
    expect(after.channels).toHaveLength(1);
  });

  it("the file: what an export writes parses; anything else, or a bad sheet, is refused", () => {
    const { file } = exported();
    const whole = { format: "4tl45-room", version: 1, name: "MV KESTREL", mode: "campaign", ...file, map: null };
    expect(RoomFile.parse(whole).name).toBe("MV KESTREL");
    const sheet = file.characters[0]!;
    for (const bad of [{ ...whole, format: "4tl45-map" }, { ...whole, mode: "raid" }, { ...whole, characters: [{ ...sheet, stats: { ...sheet.stats, strength: 999 } }] }]) {
      expect(RoomFile.safeParse(bad).success).toBe(false);
    }
    // PRD #84: a field this version doesn't know is dropped, never read; what the server takes stays strict.
    expect("seats" in RoomFile.parse({ ...whole, seats: [] })).toBe(false);
    expect(RoomImport.safeParse({ ...file, seats: [] }).success).toBe(false);
    // A roster of any size comes back whole: the room never capped it (audit A06).
    const crowd = Array.from({ length: 61 }, (_, i) => ({ ...sheet, id: `c${i}`, name: `Crew ${i}` }));
    expect(RoomFile.parse({ ...whole, characters: crowd }).characters).toHaveLength(61);
  });
});
