import { describe, expect, it } from "vitest";
import type { TGameMap, TRoomState, TToken } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { restored } from "../src/save-intents.js";
import { type Viewer, visibleFactFor, visibleHistoryFor, visibleStateFor } from "../src/visibility.js";
import { apply, baseState, codeOf, scripted, zone } from "./fixtures.js";

// MAP-10 (PRD #69): several decks per room, one active. NEW DECK shelves the active one as it is; SWITCH TO swaps a
// shelved one in; every token stays with its deck; a player only ever gets the active deck, through its fog.

const W: Viewer = { seatId: "w", role: "warden" };
const P1: Viewer = { seatId: "p1", role: "player" };
const MAP: TGameMap = { id: "m1", name: "DECK A", width: 512, height: 512, tileSize: 256, tiles: [{ col: 0, row: 0, url: "/t/a" }], pxPerCell: 32, metersPerCell: 1, bands: { adjacent: 1, close: 10, long: 100 } };
const B: TGameMap = { ...MAP, id: "m2", name: "DECK B", tiles: [{ col: 0, row: 0, url: "/t/b" }] };
const token = (id: string, mapId: string, over: Partial<TToken> = {}): TToken => ({ id, mapId, kind: "crew", glyph: "", icon: null, label: id.toUpperCase(), x: 10, y: 10, hidden: false, characterId: null, locked: false, ...over });

let ids = 0;
const run = (s: TRoomState, who: Viewer, name: IntentName, payload: unknown) => runIntent({ state: s, ...who, rng: scripted(), newId: () => `d${++ids}`, now: 7, pack: null }, name, payload);
const step = (s: TRoomState, f: Fact) => apply(s, f);

/** Deck A with a revealed zone and MOTH's token, shelved; deck B active with a hidden zone and a hidden monster. */
function twoDecks() {
  const a = [
    { t: "map:set", map: MAP },
    { t: "zone:upserted", zone: zone("za", 10, 10, true) },
    { t: "token:placed", token: token("moth", "m1") },
    { t: "deck:shelved" },
    { t: "map:set", map: B },
    { t: "zone:upserted", zone: { ...zone("zb", 10, 10), mapId: "m2", name: "SECRET HOLD" } },
    { t: "token:placed", token: token("lurker", "m2", { kind: "monster", label: "LURKER", hidden: true }) }
  ] as Fact[];
  return a.reduce(step, baseState());
}

describe("decks (MAP-10)", () => {
  it("NEW DECK shelves the active deck as it is, leaving the slot empty; the Warden's alone; at most 10", () => {
    const s = ([{ t: "map:set", map: MAP }, { t: "zone:upserted", zone: zone("za", 10, 10, true) }, { t: "token:placed", token: token("moth", "m1") }] as Fact[]).reduce(step, baseState());
    const [f] = run(s, W, "deck:shelve", null);
    expect(f).toEqual({ t: "deck:shelved" });
    const after = apply(s, f!);
    expect(after.map).toBeNull();
    expect(after.zones).toEqual([]);
    expect(after.tokens).toEqual([]);
    expect(after.decks).toEqual([{ map: MAP, zones: s.zones, tokens: s.tokens }]);
    expect(codeOf(() => run(after, W, "deck:shelve", {}))).toBe("NO_MAP");
    expect(codeOf(() => run(s, P1, "deck:shelve", null))).toBe("FORBIDDEN");
    const full = Array.from({ length: 10 }, (_, i): Fact[] => [{ t: "map:set", map: { ...MAP, id: `m${i + 10}` } }, { t: "deck:shelved" }]).flat().reduce(step, baseState());
    expect(codeOf(() => run(apply(full, { t: "map:set", map: MAP }), W, "deck:shelve", null))).toBe("TOO_MANY_DECKS");
  });

  it("SWITCH TO swaps decks, every token staying with its own, and works while a session is live", () => {
    const s = apply(twoDecks(), { t: "session:started", session: 1 });
    const [f] = run(s, W, "deck:switch", { deckId: "m1" });
    const after = apply(s, f!);
    expect(after.map?.id).toBe("m1");
    expect(after.zones.map((z) => z.id)).toEqual(["za"]);
    expect(after.tokens.map((k) => k.id)).toEqual(["moth"]);
    expect(after.decks.map((d) => [d.map.id, d.zones.map((z) => z.id), d.tokens.map((k) => k.id)])).toEqual([["m2", ["zb"], ["lurker"]]]);
    // And back: as it was left.
    const back = apply(after, run(after, W, "deck:switch", { deckId: "m2" })[0]!);
    expect(back.map).toEqual(s.map);
    expect(back.zones).toEqual(s.zones);
    expect(back.tokens).toEqual(s.tokens);
    expect(codeOf(() => run(s, W, "deck:switch", { deckId: "m2" }))).toBe("NO_SUCH_DECK");
    expect(codeOf(() => run(s, P1, "deck:switch", { deckId: "m1" }))).toBe("FORBIDDEN");
  });

  it("DELETE removes a shelved deck, never the active one", () => {
    const s = twoDecks();
    const after = apply(s, run(s, W, "deck:delete", { deckId: "m1" })[0]!);
    expect(after.decks).toEqual([]);
    expect(after.map?.id).toBe("m2");
    expect(codeOf(() => run(s, W, "deck:delete", { deckId: "m2" }))).toBe("NO_SUCH_DECK");
  });

  it("a player never gets a shelved deck; a switch rebuilds their table through the fog, as a fresh sync would", () => {
    const s = twoDecks();
    expect(visibleStateFor(s, P1).decks).toEqual([]);
    expect(JSON.stringify(visibleStateFor(s, P1))).not.toMatch(/DECK A|\/t\/a|"moth"/);
    for (const deckId of ["m1"]) {
      const f: Fact = { t: "deck:switched", deckId };
      const after = apply(s, f);
      const [sent] = visibleFactFor(f, P1, after, s);
      expect(sent).toMatchObject({ t: "state:restored", saveId: "" });
      expect(apply(visibleStateFor(s, P1), sent!)).toEqual(visibleStateFor(after, P1));
      // The deck it shelved, with its hidden zone and monster, isn't in it.
      expect(JSON.stringify(sent)).not.toMatch(/SECRET HOLD|LURKER|\/t\/b|decks/);
      expect(visibleHistoryFor(f, P1, after)).toEqual([]);
    }
    // Shelving reaches them as an empty table; a deletion, not at all.
    const shelved: Fact = { t: "deck:shelved" };
    const empty = apply(s, shelved);
    const [sent] = visibleFactFor(shelved, P1, empty, s);
    expect(apply(visibleStateFor(s, P1), sent!)).toEqual(visibleStateFor(empty, P1));
    expect(visibleFactFor({ t: "deck:removed", deckId: "m1" }, P1, s, s)).toEqual([]);
    expect(visibleFactFor({ t: "deck:switched", deckId: "m1" }, W, s, s)).toEqual([{ t: "deck:switched", deckId: "m1" }]);
  });

  it("a save point restores the decks as they were (REP-05), and a restore that changes only the decks tells a player nothing", () => {
    const then = twoDecks();
    const now = apply(then, { t: "deck:removed", deckId: "m1" });
    const f: Fact = { t: "state:restored", saveId: "sv", parts: restored(now, then) };
    const after = apply(now, f);
    expect(after.decks).toEqual(then.decks);
    // The shelved deck (MOTH's token, DECK A's tiles) came back, but nothing of it is a player's: no copy, not even an empty one.
    expect(visibleFactFor(f, P1, after, now)).toEqual([]);
    expect(visibleFactFor(f, W, after, now)).toEqual([f]);
  });
});
