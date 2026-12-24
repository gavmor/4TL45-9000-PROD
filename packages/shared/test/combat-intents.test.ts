import { describe, expect, it } from "vitest";
import type { TCharacter, TRoomState } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { type Rng, applyEffects } from "../src/rules/index.js";
import { visibleFactFor } from "../src/visibility.js";
import { apply, baseState, codeOf, scripted } from "./fixtures.js";

// Encounters, recovery and ammo (PRD §5.11, DMG-05, DMG-06, CRW-06). c1 belongs to p1, c2 to p2 (fixtures).

type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };
const P2: Who = { seatId: "p2", role: "player" };

let ids = 0;
function act(s: TRoomState, who: Who, name: IntentName, payload: unknown, rng: Rng = scripted()) {
  const facts = runIntent({ state: s, ...who, rng, newId: () => `k${++ids}`, now: 13, pack: null }, name, payload);
  return { facts, state: facts.reduce((st, f, i) => apply(st, f, 6000 + i), s) };
}
const patch = (s: TRoomState, p: object, characterId = "c1") => apply(s, { t: "character:patched", characterId, patch: p });
const char = (s: TRoomState, id = "c1") => s.characters.find((c) => c.id === id) as TCharacter;
const RIFLE = { id: "w1", name: "Rifle", damage: "2d10", woundType: "gunshot", antiArmor: false, shots: 2, capacity: 5, spareMags: 1, range: "long", notes: "" };
const KNIFE = { ...RIFLE, id: "w2", name: "Knife", damage: "1d10", shots: null, capacity: null, spareMags: 0, range: "adjacent" };

describe("encounter rounds and bleeding (§5.11, DMG-05)", () => {
  it("the Warden runs the rounds; ADVANCE ROUND bleeds every bleeding character in play, straight to Health", () => {
    const s = patch(patch(baseState(), { bleeding: 2, armor: { name: "Vest", ap: 7, dr: 2, destroyed: false } }), { bleeding: 3, status: "dead" }, "c2");
    expect(codeOf(() => act(s, P1, "encounter:start", null))).toBe("FORBIDDEN");
    expect(codeOf(() => act(s, W, "encounter:advance", null))).toBe("NO_ENCOUNTER");
    const started = act(s, W, "encounter:start", null).state;
    expect(started.encounter).toEqual({ active: true, round: 1 });
    expect(codeOf(() => act(started, W, "encounter:start", null))).toBe("ENCOUNTER_ACTIVE");

    const { facts, state } = act(started, W, "encounter:advance", null);
    expect(state.encounter.round).toBe(2);
    // Bleeding passes DR and AP; the dead character doesn't bleed on.
    expect(facts.filter((f) => f.t === "damage:applied")).toEqual([expect.objectContaining({ characterId: "c1", amount: 2, woundType: "bleeding", dr: 0, toHealth: 2 })]);
    expect([char(state).health.current, char(state, "c2").health.current]).toEqual([13, 15]);
    expect(act(state, W, "encounter:end", null).state.encounter).toEqual({ active: false, round: 0 });
  });

  it("bleeding to 0 Health is a wound like any other: rolled in the open, its effects a prompt", () => {
    const s = act(patch(baseState(), { bleeding: 2, health: { current: 1, max: 15 } }), W, "encounter:start", null).state;
    const { facts, state } = act(s, W, "encounter:advance", null, scripted(4));
    expect(char(state)).toMatchObject({ wounds: { current: 1 }, health: { current: 14 } });
    expect(facts.find((f) => f.t === "roll:logged")).toMatchObject({ roll: { kind: "wound", tableRef: { table: "wounds:bleeding", entry: 4 } } });
    expect(state.prompts.map((p) => p.kind)).toEqual(["woundEffects"]);
  });
});

describe("a death save in N rounds (§5.10, §5.11)", () => {
  const opts = { source: "wound" as const, label: "Wound", newId: () => "n1" };
  it("a wound's \"in 1d10 rounds\" rolls the rounds now and logs them; \"now\" or an unreadable count rolls the save at once", () => {
    const c = baseState().characters[0] as TCharacter;
    const later = applyEffects(c, [{ type: "deathSave", in: "1d10 rounds" }], scripted(5), opts);
    expect(later).toMatchObject({ deathSave: false, patch: { deathSaveIn: 6 }, rolls: [{ formula: "1d10", total: 6 }] });
    expect(applyEffects(c, [{ type: "deathSave", in: "2 rounds" }], scripted(), opts).patch.deathSaveIn).toBe(2);
    expect(applyEffects(c, [{ type: "deathSave", in: null }], scripted(), opts)).toMatchObject({ deathSave: true, patch: {} });
    expect(applyEffects(c, [{ type: "deathSave", in: "soon" }], scripted(), opts).deathSave).toBe(true);
  });

  it("ADVANCE ROUND counts it down and rolls the hidden save at 0; a player's edit can't clear it", () => {
    const s = act(patch(baseState(), { deathSaveIn: 2 }), W, "encounter:start", null).state;
    expect(codeOf(() => act(s, P1, "character:update", { characterId: "c1", patch: { deathSaveIn: null } }))).toBe("ZodError");
    const one = act(s, W, "encounter:advance", null).state;
    expect(char(one).deathSaveIn).toBe(1);
    expect(one.deathSaves).toEqual([]);
    const zero = act(one, W, "encounter:advance", null, scripted(7)).state;
    expect(char(zero)).toMatchObject({ deathSaveIn: null, status: "dying" });
    expect(zero.deathSaves).toMatchObject([{ characterId: "c1", result: 7, revealed: false }]);
  });

  it("the same round's bleeding brings its own death save: the count ends without a second one", () => {
    const s = act(patch(baseState(), { deathSaveIn: 1, bleeding: 2, health: { current: 1, max: 15 }, wounds: { current: 1, max: 2 } }), W, "encounter:start", null).state;
    // A wound roll (4) and the bleeding's death save (7): the scripted dice run out if the count rolls a second.
    const { facts, state } = act(s, W, "encounter:advance", null, scripted(4, 7));
    expect(facts.filter((f) => f.t === "deathsave:rolled")).toHaveLength(1);
    expect(char(state).deathSaveIn).toBeNull();
  });
});

describe("manual recovery (DMG-06)", () => {
  it("restores Health (by an amount, or to full), removes a Wound, stops the bleeding, each with a LOG fact", () => {
    const s = patch(baseState(), { health: { current: 4, max: 15 }, wounds: { current: 1, max: 2 }, bleeding: 3 });
    const healed = act(s, P1, "character:recover", { characterId: "c1", kind: "health", amount: 5 });
    expect(healed.facts[0]).toEqual({ t: "recovery:applied", characterId: "c1", kind: "health", amount: 5 });
    expect(char(healed.state).health.current).toBe(9);
    expect(char(act(s, W, "character:recover", { characterId: "c1", kind: "health" }).state).health.current).toBe(15);
    expect(char(act(s, W, "character:recover", { characterId: "c1", kind: "wound" }).state).wounds.current).toBe(0);
    expect(char(act(s, W, "character:recover", { characterId: "c1", kind: "bleeding" }).state).bleeding).toBe(0);
  });

  it("is refused with nothing to recover, and on someone else's character; the table sees it", () => {
    const s = baseState();
    expect(codeOf(() => act(s, W, "character:recover", { characterId: "c1", kind: "health" }))).toBe("NOTHING_TO_RECOVER");
    expect(codeOf(() => act(s, W, "character:recover", { characterId: "c1", kind: "wound" }))).toBe("NOTHING_TO_RECOVER");
    const hurt = patch(s, { bleeding: 1 });
    expect(codeOf(() => act(hurt, P2, "character:recover", { characterId: "c1", kind: "bleeding" }))).toBe("FORBIDDEN");
    const fact = act(hurt, W, "character:recover", { characterId: "c1", kind: "bleeding" }).facts[0]!;
    expect(visibleFactFor(fact, P2, hurt)).toEqual([fact]);
  });
});

describe("FIRE and RELOAD (CRW-06)", () => {
  it("empties a magazine exactly once per FIRE, then refuses; a melee weapon is used, never counted", () => {
    let s = patch(baseState(), { weapons: [RIFLE, KNIFE] });
    s = act(s, P1, "weapon:fire", { characterId: "c1", weaponId: "w1" }).state;
    s = act(s, P1, "weapon:fire", { characterId: "c1", weaponId: "w1" }).state;
    expect(char(s).weapons[0]!.shots).toBe(0);
    expect(codeOf(() => act(s, P1, "weapon:fire", { characterId: "c1", weaponId: "w1" }))).toBe("EMPTY");
    const stab = act(s, P1, "weapon:fire", { characterId: "c1", weaponId: "w2" });
    expect(stab.facts).toEqual([expect.objectContaining({ t: "roll:logged", roll: expect.objectContaining({ kind: "fire", label: "Knife" }) })]);
    expect(codeOf(() => act(s, P1, "weapon:fire", { characterId: "c1", weaponId: "w9" }))).toBe("NO_SUCH_WEAPON");
    expect(codeOf(() => act(s, P2, "weapon:fire", { characterId: "c1", weaponId: "w2" }))).toBe("FORBIDDEN");
  });

  it("RELOAD spends a spare magazine to fill the weapon; nothing to reload, nothing spent", () => {
    const s = patch(baseState(), { weapons: [{ ...RIFLE, shots: 0 }, KNIFE] });
    const r = act(s, P1, "weapon:reload", { characterId: "c1", weaponId: "w1" }).state;
    expect(char(r).weapons[0]).toMatchObject({ shots: 5, spareMags: 0 });
    expect(codeOf(() => act(r, P1, "weapon:reload", { characterId: "c1", weaponId: "w1" }))).toBe("ALREADY_FULL");
    const spent = patch(r, { weapons: [{ ...RIFLE, shots: 1, spareMags: 0 }, KNIFE] });
    expect(codeOf(() => act(spent, P1, "weapon:reload", { characterId: "c1", weaponId: "w1" }))).toBe("NO_MAGAZINES");
    expect(codeOf(() => act(spent, P1, "weapon:reload", { characterId: "c1", weaponId: "w2" }))).toBe("NOT_RELOADABLE");
  });

  it("the table sees the shot in the LOG, never the weapons list or the shots left (CRW-05)", () => {
    const s = patch(baseState(), { weapons: [RIFLE] });
    const { facts, state } = act(s, P1, "weapon:fire", { characterId: "c1", weaponId: "w1" });
    const seen: Fact[] = facts.flatMap((f) => visibleFactFor(f, P2, state));
    expect(seen.find((f) => f.t === "roll:logged")).toMatchObject({ roll: { kind: "fire", label: "Rifle", total: 0, dice: [] } });
    expect(JSON.stringify(seen)).not.toContain('"weapons"');
    expect(JSON.stringify(seen)).not.toContain('"shots"');
  });
});
