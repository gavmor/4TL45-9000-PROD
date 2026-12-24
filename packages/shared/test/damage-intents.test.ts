import { describe, expect, it } from "vitest";
import packJson from "./bare-pack.js";
import type { TCharacter, TPrompt, TRoomState } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { ContentPack } from "../src/pack.js";
import type { Rng } from "../src/rules/index.js";
import { visibleFactFor, visibleHistoryFor, visibleStateFor } from "../src/visibility.js";
import { apply, baseState, codeOf, scripted } from "./fixtures.js";

// Damage, wounds and death through the intent contract (PRD §5.10, DMG-01…04). The wound and death tables here
// are made-up test tables: numbers only, no book text.

const T = (en: string) => ({ en });
const pack = ContentPack.parse({
  ...packJson,
  tables: {
    wounds: {
      gunshot: [
        { from: 0, to: 4, title: T("Test 0-4"), text: T("x"), effects: [{ type: "bleeding", amount: 1 }] },
        { from: 5, to: 9, title: T("Test 5-9"), text: T("x"), effects: [{ type: "deathSave", in: null }] }
      ]
    },
    death: [
      { from: 0, to: 4, title: T("Test 0-4"), text: T("x"), effects: [{ type: "status", value: "dead" }] },
      { from: 5, to: 9, title: T("Test 5-9"), text: T("x"), effects: [{ type: "status", value: "unconscious" }] }
    ]
  }
});

type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };
const P2: Who = { seatId: "p2", role: "player" };

let ids = 0;
function act(s: TRoomState, who: Who, name: IntentName, payload: unknown, rng: Rng = scripted()) {
  const facts = runIntent({ state: s, ...who, rng, newId: () => `d${++ids}`, now: 11, pack }, name, payload);
  return { facts, state: facts.reduce((st, f, i) => apply(st, f, 4000 + i), s) };
}
const patch = (s: TRoomState, p: object, characterId = "c1") => apply(s, { t: "character:patched", characterId, patch: p });
const char = (s: TRoomState, id = "c1") => s.characters.find((c) => c.id === id) as TCharacter;
const pending = (s: TRoomState, kind: TPrompt["kind"]) => s.prompts.filter((p) => p.kind === kind);
const applied = (facts: Fact[]) => facts.find((f) => f.t === "damage:applied") as Extract<Fact, { t: "damage:applied" }>;
const shoot = (amount: number, extra: object = {}) => ({ characterIds: ["c1"], amount, woundType: "gunshot", ...extra });
const VEST = { name: "Vest", ap: 7, dr: 0, destroyed: false };

describe("APPLY DAMAGE (DMG-01, vectors 23–29)", () => {
  it("armor holds below its AP, breaks at it, and anti-armor passes everything (23–25)", () => {
    const s = patch(baseState(), { armor: VEST });
    const held = act(s, W, "damage:apply", shoot(5));
    expect(applied(held.facts)).toMatchObject({ stoppedBy: "armor", toHealth: 0, armorDestroyed: false });
    expect(char(held.state).health.current).toBe(15);
    const broke = act(s, W, "damage:apply", shoot(10)).state;
    expect([char(broke).armor!.destroyed, char(broke).health.current]).toEqual([true, 12]);
    const aa = act(s, W, "damage:apply", shoot(10, { antiArmor: true })).state;
    expect([char(aa).armor!.destroyed, char(aa).health.current]).toEqual([true, 5]);
  });

  it("heavy cover stops what its DR leaves under its AP (26)", () => {
    const { facts, state } = act(baseState(), W, "damage:apply", shoot(22, { cover: { ap: 20, dr: 5 } }));
    expect(applied(facts)).toMatchObject({ dr: 5, stoppedBy: "cover", toHealth: 0 });
    expect(char(state).health.current).toBe(15);
  });

  it("reaching 0 Health is a wound, in the open, with the carryover kept (27, 28)", () => {
    const s = patch(baseState(), { health: { current: 5, max: 15 } });
    const carry = act(s, W, "damage:apply", shoot(8), scripted(2));
    expect(char(carry.state)).toMatchObject({ health: { current: 12 }, wounds: { current: 1 } });
    const roll = (carry.facts.find((f) => f.t === "roll:logged") as Extract<Fact, { t: "roll:logged" }>).roll;
    expect(roll).toMatchObject({ kind: "wound", dice: [2], tableRef: { table: "wounds:gunshot", entry: 2 }, visibility: "public" });
    expect(char(act(s, W, "damage:apply", shoot(5), scripted(2)).state)).toMatchObject({ health: { current: 15 }, wounds: { current: 1 } });
  });

  it("the last wound rolls a hidden death save: the character is dying, and no player sees the result (29, DMG-04)", () => {
    const s = patch(baseState(), { health: { current: 5, max: 15 }, wounds: { current: 1, max: 2 } });
    const { facts, state } = act(s, W, "damage:apply", shoot(5), scripted(2, 7));
    expect(char(state)).toMatchObject({ wounds: { current: 2, max: 2 }, status: "dying" });
    expect(state.deathSaves).toEqual([{ characterId: "c1", result: 7, revealed: false, ts: 11 }]);
    const rolled = facts.find((f) => f.t === "deathsave:rolled")!;
    for (const v of [P1, P2]) {
      // Players learn only that the character's last save no longer stands.
      expect(visibleFactFor(rolled, v, state)).toEqual([{ t: "deathsave:hidden", characterId: "c1" }]);
      expect(visibleHistoryFor(rolled, v, state)).toEqual([{ t: "deathsave:hidden", characterId: "c1" }]);
      expect(visibleStateFor(state, v).deathSaves).toEqual([]);
    }
  });

  it("rolls a formula once for every target, takes an amount or a formula, and bleeding skips armor", () => {
    const s = patch(baseState(), { armor: VEST });
    const blast = act(s, W, "damage:apply", { characterIds: ["c1", "c2"], formula: "1d10", woundType: "fire" }, scripted(8));
    expect(blast.facts.filter((f) => f.t === "damage:applied").map((f) => (f as Extract<Fact, { t: "damage:applied" }>).amount)).toEqual([9, 9]);
    expect([char(blast.state, "c1").health.current, char(blast.state, "c2").health.current]).toEqual([13, 6]);
    expect(codeOf(() => act(s, W, "damage:apply", { characterIds: ["c1"], woundType: "fire" }))).toBe("BAD_PAYLOAD");
    expect(codeOf(() => act(s, W, "damage:apply", { ...shoot(3), formula: "1d10" }))).toBe("BAD_PAYLOAD");
    expect(char(act(s, W, "damage:apply", shoot(3, { mode: "bypass", woundType: "bleeding" })).state).health.current).toBe(12);
    expect(char(act(s, W, "damage:apply", shoot(1, { mode: "wounds" }), scripted(0)).state)).toMatchObject({ wounds: { current: 1 }, armor: VEST });
  });

  it("players damage only themselves, and only when the room allows it", () => {
    const s = baseState();
    expect(codeOf(() => act(s, P1, "damage:apply", shoot(3)))).toBe("FORBIDDEN");
    const allowed = apply(s, { t: "room:settings", settings: { sheetLock: false, selfDamage: true, defaultRollVisibility: "public" } });
    expect(char(act(allowed, P1, "damage:apply", shoot(3)).state).health.current).toBe(12);
    expect(codeOf(() => act(allowed, P1, "damage:apply", { ...shoot(3), characterIds: ["c2"] }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(apply(s, { t: "character:status", characterId: "c1", status: "dead" }), W, "damage:apply", shoot(3)))).toBe("NOT_ACTIVE");
  });
});

describe("the bounds that keep one hit finite (external review F-02)", () => {
  it("a sheet holds at most 10 Wounds and 999 Health, so even a zero Max Health takes at most 10 wounds from one hit", () => {
    const s = baseState();
    expect(codeOf(() => act(s, W, "character:update", { characterId: "c1", patch: { wounds: { current: 0, max: 11 } } }))).toBe("ZodError");
    expect(codeOf(() => act(s, W, "character:update", { characterId: "c1", patch: { health: { current: 0, max: 1000 } } }))).toBe("ZodError");
    const empty = act(s, W, "character:update", { characterId: "c1", patch: { health: { current: 0, max: 0 }, wounds: { current: 0, max: 10 } } }).state;
    const { facts, state } = act(empty, W, "damage:apply", shoot(1), () => 0);
    expect(char(state).wounds).toEqual({ current: 10, max: 10 });
    expect(facts.filter((f) => f.t === "roll:logged")).toHaveLength(10);
  });
});

describe("wound effects and CHECK VITALS (DMG-03, DMG-04)", () => {
  it("a wound's entry waits as a prompt; CONFIRM applies it, and a death save in it rolls hidden", () => {
    const s = patch(baseState(), { health: { current: 5, max: 15 } });
    const bled = act(s, W, "damage:apply", shoot(5), scripted(2)).state;
    const wound = pending(bled, "woundEffects")[0]!;
    expect(wound.payload).toEqual({ woundType: "gunshot", entry: 2, effects: [{ type: "bleeding", amount: 1 }] });
    expect(char(act(bled, W, "prompt:resolve", { promptId: wound.id, action: "confirm" }).state).bleeding).toBe(1);
    // ADJUST: the Warden's own effects instead.
    expect(char(act(bled, W, "prompt:resolve", { promptId: wound.id, action: "confirm", effects: [] }).state).bleeding).toBe(0);

    const grave = act(s, W, "damage:apply", shoot(5), scripted(6)).state;
    const fatal = act(grave, W, "prompt:resolve", { promptId: pending(grave, "woundEffects")[0]!.id, action: "confirm" }, scripted(3)).state;
    expect(char(fatal).status).toBe("dying");
    expect(fatal.deathSaves).toMatchObject([{ characterId: "c1", result: 3, revealed: false }]);
  });

  it("an old reveal, replayed in a fresh sync, never carries a newer hidden death save (external review F-01)", () => {
    let s = patch(baseState(), { health: { current: 5, max: 15 }, wounds: { current: 1, max: 2 } });
    s = act(s, W, "damage:apply", shoot(5), scripted(2, 3)).state;
    const first = act(s, P2, "vitals:check", { characterId: "c1" });
    const oldReveal = first.facts[0]!;
    // Healed and back on their feet, then down again: a new hidden save, 8.
    s = act(first.state, W, "character:update", { characterId: "c1", patch: { health: { current: 5, max: 15 }, wounds: { current: 1, max: 2 } } }).state;
    s = act(s, W, "character:status", { characterId: "c1", status: "active" }).state;
    s = act(s, W, "damage:apply", shoot(5), scripted(4, 8)).state;
    expect(s.deathSaves).toMatchObject([{ result: 8, revealed: false }]);
    for (const v of [P1, P2]) expect(visibleHistoryFor(oldReveal, v, s)).toEqual([]);
    // Once checked, the history may show it: it is the table's now.
    const second = act(s, P1, "vitals:check", { characterId: "c1" }).state;
    expect(visibleHistoryFor(oldReveal, P2, second)).toEqual([{ t: "deathsave:rolled", deathSave: expect.objectContaining({ result: 8, revealed: true }) }]);
  });

  it("any crew checks vitals: the result is revealed to all, and its outcome waits for the Warden", () => {
    const s = patch(baseState(), { health: { current: 5, max: 15 }, wounds: { current: 1, max: 2 } });
    const dying = act(s, W, "damage:apply", shoot(5), scripted(2, 3)).state;
    expect(codeOf(() => act(dying, P2, "vitals:check", { characterId: "c2" }))).toBe("NO_DEATH_SAVE");
    const checked = act(dying, P2, "vitals:check", { characterId: "c1" });
    const revealed = checked.facts[0]!;
    expect(visibleFactFor(revealed, P1, checked.state)).toEqual([{ t: "deathsave:rolled", deathSave: { characterId: "c1", result: 3, revealed: true, ts: 11 } }]);
    const outcome = pending(checked.state, "deathSave")[0]!;
    expect(outcome.payload).toEqual({ result: 3, effects: [{ type: "status", value: "dead" }] });
    expect(visibleStateFor(checked.state, P1).prompts).toEqual([]);
    expect(char(act(checked.state, W, "prompt:resolve", { promptId: outcome.id, action: "confirm" }).state).status).toBe("dead");
    expect(codeOf(() => act(checked.state, P2, "vitals:check", { characterId: "c1" }))).toBe("NO_DEATH_SAVE");
  });
});
