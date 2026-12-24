import { describe, expect, it } from "vitest";
import type { TGameMap, TRoomState, TToken } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { visibleFactFor, visibleStateFor } from "../src/visibility.js";
import { apply, baseState, codeOf, scripted, zone } from "./fixtures.js";

// MAP-06: tokens on the deckplan. The Warden places, changes, locks, hides and removes them; the Warden moves any, a
// player their own character's while it is unlocked, and never one they can't see.

const MAP: TGameMap = { id: "m1", name: "DECK A", width: 512, height: 512, tileSize: 256, tiles: [], pxPerCell: 32, metersPerCell: 1, bands: { adjacent: 1, close: 10, long: 100 } };
type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };
const P2: Who = { seatId: "p2", role: "player" };

let ids = 0;
const run = (s: TRoomState, who: Who, name: IntentName, payload: unknown) =>
  runIntent({ state: s, ...who, rng: scripted(), newId: () => `k${++ids}`, now: 5, pack: null }, name, payload);
const token = (id: string, more: Partial<TToken> = {}): TToken => ({ id, mapId: "m1", kind: "crew", glyph: "", icon: null, label: id.toUpperCase(), x: 10, y: 10, hidden: false, characterId: null, locked: false, ...more });
/** A deckplan with c1's token (p1's character), c2's, and a hidden monster. */
const deck = () =>
  baseState([
    { t: "map:set", map: MAP },
    { t: "token:placed", token: token("mine", { characterId: "c1" }) },
    { t: "token:placed", token: token("theirs", { characterId: "c2" }) },
    { t: "token:placed", token: token("lurker", { kind: "monster", hidden: true }) }
  ]);

describe("tokens (MAP-06)", () => {
  it("the Warden places a token on the deckplan, visible and unlocked unless said; a player can't", () => {
    const [f] = run(deck(), W, "token:place", { kind: "monster", label: " Thing ", icon: "map.token_monster", x: 100, y: 200.5, hidden: true });
    expect(f).toEqual({ t: "token:placed", token: { id: expect.any(String), mapId: "m1", kind: "monster", label: "Thing", glyph: "", icon: "map.token_monster", characterId: null, x: 100, y: 200.5, hidden: true, locked: false } });
    // A library id may carry digits (env.o2, roll.d100).
    expect(codeOf(() => run(deck(), W, "token:place", { kind: "prop", label: "Tank", icon: "env.o2", x: 1, y: 1 }))).toBe("OK");
    expect(codeOf(() => run(deck(), P1, "token:place", { kind: "crew", label: "Me", x: 1, y: 1 }))).toBe("FORBIDDEN");
    expect(codeOf(() => run(baseState(), W, "token:place", { kind: "prop", label: "Crate", x: 1, y: 1 }))).toBe("NO_MAP");
    expect(codeOf(() => run(deck(), W, "token:place", { kind: "prop", label: "Crate", x: 513, y: 1 }))).toBe("OUT_OF_MAP");
    expect(codeOf(() => run(deck(), W, "token:place", { kind: "crew", label: "Ghost", characterId: "nobody", x: 1, y: 1 }))).toBe("NO_SUCH_CHARACTER");
    for (const bad of [{ label: "" }, { label: "L".repeat(25) }, { glyph: "ABC" }, { icon: "<svg>" }, { kind: "boss" }]) {
      expect(codeOf(() => run(deck(), W, "token:place", { kind: "prop", label: "Crate", x: 1, y: 1, ...bad }))).toBe("ZodError");
    }
    const full = Array.from({ length: 97 }, (_, i): Fact => ({ t: "token:placed", token: token(`t${i}`) })).reduce((s, f) => apply(s, f), deck());
    expect(codeOf(() => run(full, W, "token:place", { kind: "prop", label: "One more", x: 1, y: 1 }))).toBe("TOO_MANY_TOKENS");
  });

  it("MAP-14: the Warden turns a token in 90° steps, and only in them", () => {
    expect(run(deck(), W, "token:update", { tokenId: "mine", rot: 90 })).toEqual([{ t: "token:updated", tokenId: "mine", patch: { rot: 90 } }]);
    expect(apply(deck(), run(deck(), W, "token:update", { tokenId: "mine", rot: 270 })[0]!).tokens[0]!.rot).toBe(270);
    expect(codeOf(() => run(deck(), W, "token:update", { tokenId: "mine", rot: 45 }))).toBe("ZodError");
    expect(codeOf(() => run(deck(), P1, "token:update", { tokenId: "mine", rot: 90 }))).toBe("FORBIDDEN");
  });

  it("MAP-15: a door is OPEN, CLOSED or LOCKED; OPEN reveals the zone behind it in the same intent, once", () => {
    const s = apply(deck(), { t: "zone:upserted", zone: zone("vault", 100, 100) });
    const [placed] = run(s, W, "token:place", { kind: "prop", label: "HATCH", icon: "obj.door", x: 100, y: 99, door: { state: "closed", zoneId: "vault" } });
    const id = (placed as Extract<Fact, { t: "token:placed" }>).token.id;
    const shut = apply(s, placed!);
    const set = (state: string, zoneId: string | null = "vault", from = shut, who = W) => run(from, who, "token:update", { tokenId: id, door: { state, zoneId } });
    expect(set("locked")).toEqual([{ t: "token:updated", tokenId: id, patch: { door: { state: "locked", zoneId: "vault" } } }]);
    expect(set("open")).toEqual([
      { t: "token:updated", tokenId: id, patch: { door: { state: "open", zoneId: "vault" } } },
      { t: "zones:revealed", zoneIds: ["vault"], revealed: true, at: 5 }
    ]);
    // Saved as it is: nothing, and no reveal. A zone already revealed: OPEN changes the door only.
    expect(set("closed")).toEqual([]);
    expect(set("open", "vault", apply(shut, { t: "zones:revealed", zoneIds: ["vault"], revealed: true, at: 1 }))).toHaveLength(1);
    expect(codeOf(() => set("open", "nowhere"))).toBe("NO_SUCH_ZONE");
    // Its zone deleted, the door names none and opens again; it once refused every change (deep review R-011).
    const gone = apply(shut, { t: "zone:removed", zoneId: "vault" });
    expect(gone.tokens.find((k) => k.id === id)!.door).toEqual({ state: "closed", zoneId: null });
    expect(codeOf(() => set("open", null, gone))).toBe("OK");
    expect(codeOf(() => set("ajar"))).toBe("ZodError");
    expect(codeOf(() => set("open", "vault", shut, P1))).toBe("FORBIDDEN");

    // As the gateway sends it to a player: every fact judged against the state before the intent and after it all.
    // The door's change (no zone), then the vault's reveal, its tiles and the prop inside it; never the vault's id on a door.
    const stocked = apply(shut, { t: "token:placed", token: token("locker", { kind: "prop", icon: "obj.locker", x: 150, y: 150 }) });
    const facts = set("open", "vault", stocked);
    const after = facts.reduce(apply, stocked);
    const sent = facts.flatMap((f) => visibleFactFor(f, { seatId: "p1", role: "player" }, after, stocked));
    expect(sent.map((f) => f.t)).toEqual(["token:updated", "zones:shown", "map:tiles", "token:placed"]);
    expect(sent[0]).toEqual({ t: "token:updated", tokenId: id, patch: { door: { state: "open", zoneId: null } } });
    expect(sent[3]).toMatchObject({ token: { id: "locker" } });
    expect(JSON.stringify(sent.filter((f) => f.t.startsWith("token:")))).not.toContain("vault");
  });

  it("issue #11: a crew token reveals the hidden zone it enters, unless hidden or NO VISION; the zone stays revealed", () => {
    const s = [zone("bay", 100, 100), zone("hold", 300, 300), zone("lit", 300, 100, true)].reduce((st, z) => apply(st, { t: "zone:upserted", zone: z }), deck());
    const into = (from: TRoomState, who: Who, tokenId: string, x = 150, y = 150) => run(from, who, "token:move", { tokenId, x, y });
    const reveal = (...zoneIds: string[]) => ({ t: "zones:revealed", zoneIds, revealed: true, at: 5 });
    expect(into(s, P1, "mine")).toEqual([{ t: "token:moved", tokenId: "mine", x: 150, y: 150 }, reveal("bay")]);
    expect(into(s, W, "theirs")).toHaveLength(2);
    // Already revealed, or only a hidden monster, or a crew member with NO VISION: the move alone.
    expect(into(s, W, "mine", 350, 150)).toHaveLength(1);
    expect(into(s, W, "lurker")).toHaveLength(1);
    const blind = apply(s, run(s, W, "token:update", { tokenId: "mine", blind: true })[0]!);
    expect(blind.tokens.find((k) => k.id === "mine")!.blind).toBe(true);
    expect(into(blind, P1, "mine")).toHaveLength(1);
    // Placed straight into a zone, or given back its sight or its visibility where it stands: the zone opens then.
    expect(run(s, W, "token:place", { kind: "crew", label: "NEW", x: 350, y: 350 })[1]).toEqual(reveal("hold"));
    const there = into(blind, P1, "mine").reduce(apply, blind);
    expect(run(there, W, "token:update", { tokenId: "mine", blind: false })[1]).toEqual(reveal("bay"));
    const hidden = apply(there, { t: "token:hidden", tokenId: "mine", hidden: true });
    expect(run(apply(hidden, { t: "token:updated", tokenId: "mine", patch: { blind: false } }), W, "token:hide", { tokenId: "mine", hidden: false })[1]).toEqual(reveal("bay"));
    // Walked out again: the zone stays revealed.
    const seen = into(s, P1, "mine").reduce(apply, s);
    expect(into(seen, P1, "mine", 10, 10)).toHaveLength(1);
    expect(seen.zones.find((z) => z.id === "bay")!.revealed).toBe(true);
    // NO VISION is the Warden's to set.
    expect(codeOf(() => run(s, P1, "token:update", { tokenId: "mine", blind: true }))).toBe("FORBIDDEN");
    // A player is sent the reveal as any other: the zone, its tiles.
    const facts = into(s, P1, "mine");
    const after = facts.reduce(apply, s);
    expect(facts.flatMap((f) => visibleFactFor(f, P2, after, s)).map((f) => f.t)).toEqual(["token:moved", "zones:shown", "map:tiles"]);
    // NO VISION is the Warden's fog control: no player hears it turned on, or finds it on a token (leak audit).
    const off = run(s, W, "token:update", { tokenId: "mine", blind: true });
    const dark = off.reduce(apply, s);
    expect(off.flatMap((f) => visibleFactFor(f, P1, dark, s))).toEqual([]);
    const both = run(dark, W, "token:update", { tokenId: "mine", label: "OKA", blind: false });
    expect(both.flatMap((f) => visibleFactFor(f, P1, both.reduce(apply, dark), dark))[0]).toEqual({ t: "token:updated", tokenId: "mine", patch: { label: "OKA" } });
    expect(JSON.stringify(visibleStateFor(dark, P1).tokens)).not.toContain("blind");
  });

  it("the Warden changes, locks, hides and removes tokens; only what changes is logged; LOCK ALL CREW is one intent", () => {
    const s = deck();
    expect(run(s, W, "token:update", { tokenId: "mine", label: "MINE", kind: "npc" })).toEqual([{ t: "token:updated", tokenId: "mine", patch: { kind: "npc" } }]);
    expect(run(s, W, "token:update", { tokenId: "mine", label: "MINE" })).toEqual([]);
    expect(run(s, W, "token:lock", { tokenIds: ["mine", "theirs"], locked: true })).toEqual([
      { t: "token:locked", tokenId: "mine", locked: true },
      { t: "token:locked", tokenId: "theirs", locked: true }
    ]);
    expect(run(s, W, "token:lock", { tokenIds: ["mine"], locked: false })).toEqual([]);
    expect(run(s, W, "token:hide", { tokenId: "lurker", hidden: false })).toEqual([{ t: "token:hidden", tokenId: "lurker", hidden: false }]);
    expect(run(s, W, "token:hide", { tokenId: "lurker", hidden: true })).toEqual([]);
    expect(run(s, W, "token:remove", { tokenId: "lurker" })).toEqual([{ t: "token:removed", tokenId: "lurker" }]);
    for (const [name, payload] of [["token:update", { tokenId: "nope", label: "X" }], ["token:lock", { tokenIds: ["mine", "nope"], locked: true }], ["token:hide", { tokenId: "nope", hidden: true }], ["token:remove", { tokenId: "nope" }]] as const) {
      expect(codeOf(() => run(s, W, name, payload))).toBe("NO_SUCH_TOKEN");
      expect(codeOf(() => run(s, P1, name, payload))).toBe("FORBIDDEN");
    }
  });

  it("the Warden moves any token; a player only their own, unlocked, and a hidden one is no token to them", () => {
    const s = deck();
    expect(run(s, W, "token:move", { tokenId: "lurker", x: 300, y: 300 })).toEqual([{ t: "token:moved", tokenId: "lurker", x: 300, y: 300 }]);
    expect(run(s, P1, "token:move", { tokenId: "mine", x: 40.5, y: 60 })).toEqual([{ t: "token:moved", tokenId: "mine", x: 40.5, y: 60 }]);
    expect(run(s, P1, "token:move", { tokenId: "mine", x: 10, y: 10 })).toEqual([]);
    expect(codeOf(() => run(s, P1, "token:move", { tokenId: "theirs", x: 40, y: 60 }))).toBe("FORBIDDEN");
    expect(codeOf(() => run(s, P2, "token:move", { tokenId: "mine", x: 40, y: 60 }))).toBe("FORBIDDEN");
    expect(codeOf(() => run(s, P1, "token:move", { tokenId: "lurker", x: 40, y: 60 }))).toBe("NO_SUCH_TOKEN");
    expect(codeOf(() => run(s, P1, "token:move", { tokenId: "mine", x: -1, y: 60 }))).toBe("OUT_OF_MAP");
    const locked = apply(s, { t: "token:locked", tokenId: "mine", locked: true });
    expect(codeOf(() => run(locked, P1, "token:move", { tokenId: "mine", x: 40, y: 60 }))).toBe("LOCKED");
    expect(codeOf(() => run(locked, W, "token:move", { tokenId: "mine", x: 40, y: 60 }))).toBe("OK");
    // Their own, hidden by the Warden: as gone as any other hidden token.
    expect(codeOf(() => run(apply(s, { t: "token:hidden", tokenId: "mine", hidden: true }), P1, "token:move", { tokenId: "mine", x: 40, y: 60 }))).toBe("NO_SUCH_TOKEN");
  });
});
