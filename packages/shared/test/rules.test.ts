import { describe, expect, it } from "vitest";
import pack from "./bare-pack.js";
import { DiceFormula, DiceOrInt, RollLog } from "../src/entities.js";
import { ContentPack } from "../src/pack.js";
import { d100s, faces, scripted } from "./fixtures.js";
import {
  afterCheck,
  applyClass,
  applyDamage,
  check,
  combineAdv,
  judge,
  panicCheck,
  parseFormula,
  restSave,
  rollMaxHealth,
  rollSaves,
  rollStats,
  rollCredits,
  rollFormula,
  rollFormulaAdv,
  skillPicksLeft,
  targetOf
} from "../src/rules/index.js";

// The Mothership 1e engine against PRD §5.15: every vector is a test here (#n), plus the edges around them.

const stress = (current: number, min = 2) => ({ current, min });
const classes = ContentPack.parse(pack).classes;
const cls = (id: string) => classes.find((c) => c.id === id)!;

describe("stat checks and saves (§5.3, §5.4)", () => {
  const roll = (target: number, value: number) => check(target, "none", scripted(...d100s(value))).outcome;

  it("#1 plain success: Str 35 + Trained 10 against 43; Stress unchanged", () => {
    const target = targetOf(35, "trained");
    expect(target).toBe(45);
    expect(roll(target, 43)).toBe("success");
    expect(afterCheck(stress(5), "success", "strength")).toEqual({ stress: stress(5), overflow: null, panicDue: false });
  });

  it("#2–#8: doubles, strictly under, 90–99, 00 and 99", () => {
    expect(roll(45, 44)).toBe("critSuccess"); // #2
    expect(roll(45, 55)).toBe("critFailure"); // #3
    expect(afterCheck(stress(5), "critFailure", "strength")).toEqual({ stress: stress(6), overflow: null, panicDue: true });
    expect(roll(45, 45)).toBe("failure"); // #4
    expect(afterCheck(stress(5), "failure", "strength").stress.current).toBe(6);
    expect(roll(95, 92)).toBe("failure"); // #5
    expect(roll(95, 88)).toBe("critSuccess"); // #6
    expect(judge(0, 0)).toBe("critSuccess"); // #7
    expect(judge(99, 150)).toBe("critFailure"); // #8
  });

  it("#9 advantage keeps the best result, not the lowest number (the PSG example)", () => {
    expect(check(14, "adv", scripted(...d100s(22, 56)))).toEqual({ dice: [22, 56], kept: 56, outcome: "failure" });
  });

  it("#10 advantage prefers the crit; #11 disadvantage prefers the crit fail", () => {
    expect(check(50, "adv", scripted(...d100s(44, 12)))).toMatchObject({ kept: 44, outcome: "critSuccess" });
    expect(check(50, "dis", scripted(...d100s(55, 70)))).toMatchObject({ kept: 55, outcome: "critFailure" });
  });

  it("#12 [+] and [-] cancel: one die, a straight roll", () => {
    const adv = combineAdv(true, true);
    expect(adv).toBe("none");
    const rng = scripted(...d100s(30, 31));
    expect(check(50, adv, rng).dice).toEqual([30]);
    expect(rng.left()).toBe(2);
    expect(combineAdv(true, false)).toBe("adv");
    expect(combineAdv(false, true)).toBe("dis");
  });

  it("scores over 99 still fail on 90–99 and still crit on doubles", () => {
    expect(roll(140, 95)).toBe("failure");
    expect(roll(140, 77)).toBe("critSuccess");
  });
});

describe("panic (§5.7)", () => {
  it("#13 holds on a d20 above Stress; #14 panics at or below it, entry = the die", () => {
    expect(panicCheck(4, "none", scripted(...faces(5)))).toEqual({ dice: [5], kept: 5, held: true, entry: null });
    expect(panicCheck(4, "none", scripted(...faces(4)))).toEqual({ dice: [4], kept: 4, held: false, entry: 4 });
  });

  it("#15 Teamster [+] keeps the higher d20; #16 a 20 against Stress 20 panics", () => {
    expect(panicCheck(12, "adv", scripted(...faces(9, 15)))).toMatchObject({ kept: 15, held: true });
    expect(panicCheck(20, "none", scripted(...faces(20)))).toMatchObject({ held: false, entry: 20 });
    expect(panicCheck(12, "dis", scripted(...faces(9, 15)))).toMatchObject({ kept: 9, held: false, entry: 9 });
  });
});

describe("the Rest Save (§5.6)", () => {
  const saves = (worst: number) => ({ sanity: 40, fear: worst, body: 50 });

  it("#17 success lowers Stress by the ones digit; it rolls against the worst save", () => {
    const r = restSave(saves(30), stress(12), "none", scripted(...d100s(24)));
    expect(r).toMatchObject({ key: "fear", target: 30, panicDue: false });
    expect(r.stress.current).toBe(8);
  });

  it("#18 never below the minimum; #19 a ones digit of 0 relieves nothing", () => {
    expect(restSave(saves(30), stress(4, 3), "none", scripted(...d100s(29))).stress).toEqual(stress(3, 3));
    expect(restSave(saves(30), stress(12), "none", scripted(...d100s(20))).stress.current).toBe(12);
  });

  it("#20 failure is +1 Stress; #21 a critical failure also makes a panic due", () => {
    expect(restSave(saves(30), stress(12), "none", scripted(...d100s(35)))).toMatchObject({ stress: stress(13), panicDue: false });
    expect(restSave(saves(14), stress(12), "none", scripted(...d100s(22)))).toMatchObject({ stress: stress(13), panicDue: true });
  });

  it("[+] and [-] tell two dice of the same rank apart by the Stress they relieve (OQ-20)", () => {
    // 21 and 29 against 30: both plain successes. [+] keeps 29 (relieves 9), [-] keeps 21 (relieves 1).
    expect(restSave(saves(30), stress(12), "adv", scripted(...d100s(21, 29)))).toMatchObject({ roll: { kept: 29 }, stress: stress(3) });
    expect(restSave(saves(30), stress(12), "dis", scripted(...d100s(29, 21)))).toMatchObject({ roll: { kept: 21 }, stress: stress(11) });
    // Rank still comes first (§5.4): a critical success (22) beats a plain success (29) under [+].
    expect(restSave(saves(30), stress(12), "adv", scripted(...d100s(29, 22)))).toMatchObject({ roll: { kept: 22, outcome: "critSuccess" }, stress: stress(10) });
  });

  it("#22 Stress 20 and a failed Fear Save: Stress stays 20, overflow takes 1 from Fear (a prompt)", () => {
    expect(afterCheck(stress(20), "failure", "fear")).toEqual({ stress: stress(20), overflow: { key: "fear", amount: 1 }, panicDue: false });
  });
});

describe("damage (§5.10)", () => {
  const body = (health: [number, number], wounds: [number, number] = [0, 2], armor: { ap: number; dr: number } | null = null) => ({
    health: { current: health[0], max: health[1] },
    wounds: { current: wounds[0], max: wounds[1] },
    armor: armor && { ...armor, destroyed: false }
  });
  const hit = (amount: number, extra: Partial<Parameters<typeof applyDamage>[1]> = {}) => ({ amount, antiArmor: false, cover: null, mode: "normal" as const, ...extra });

  it("#23 armor holds below its AP; #24 breaks at or above it and passes the rest", () => {
    expect(applyDamage(body([15, 15], [0, 2], { ap: 7, dr: 0 }), hit(5), scripted())).toMatchObject({ stoppedBy: "armor", toHealth: 0, armorDestroyed: false, health: { current: 15 } });
    expect(applyDamage(body([15, 15], [0, 2], { ap: 7, dr: 0 }), hit(10), scripted())).toMatchObject({ armorDestroyed: true, toHealth: 3, health: { current: 12 }, armor: { destroyed: true } });
  });

  it("#25 anti-armor destroys the armor and passes the full damage", () => {
    expect(applyDamage(body([15, 15], [0, 2], { ap: 7, dr: 0 }), hit(10, { antiArmor: true }), scripted())).toMatchObject({ armorDestroyed: true, toHealth: 10, health: { current: 5 } });
  });

  it("#26 heavy cover: 22 − DR 5 = 17 < AP 20, stopped", () => {
    expect(applyDamage(body([15, 15]), hit(22, { cover: { ap: 20, dr: 5 } }), scripted())).toMatchObject({ dr: 5, stoppedBy: "cover", toHealth: 0 });
    expect(applyDamage(body([15, 15]), hit(27, { cover: { ap: 20, dr: 5 } }), scripted())).toMatchObject({ coverDestroyed: true, toHealth: 2 });
  });

  it("DR applies first, even against anti-armor and with the armor already destroyed", () => {
    const destroyed = { ...body([15, 15]), armor: { ap: 7, dr: 2, destroyed: true } };
    expect(applyDamage(destroyed, hit(6, { antiArmor: true }), scripted())).toMatchObject({ dr: 2, toHealth: 4, health: { current: 11 } });
  });

  it("#27 a wound with carryover; #28 exactly zero", () => {
    expect(applyDamage(body([5, 15]), hit(8), scripted(4))).toMatchObject({ woundRolls: [4], wounds: { current: 1 }, health: { current: 12 }, deathSave: null });
    expect(applyDamage(body([5, 15]), hit(5), scripted(7))).toMatchObject({ woundRolls: [7], wounds: { current: 1 }, health: { current: 15 } });
  });

  it("a carryover of a whole Health bar or more takes another wound", () => {
    // 5 − 24 = −19: a wound, 10 − 19 = −9: another wound, 10 − 9 = 1.
    expect(applyDamage(body([5, 10], [0, 3]), hit(24), scripted(1, 2))).toMatchObject({ woundRolls: [1, 2], wounds: { current: 2 }, health: { current: 1 } });
    // A carryover of exactly the bar (5 − 25 → −20, then −10, then 0) is a third wound: the last one, so a death save.
    expect(applyDamage(body([5, 10], [0, 3]), hit(25), scripted(1, 2, 3, 9))).toMatchObject({ woundRolls: [1, 2, 3], wounds: { current: 3 }, deathSave: 9 });
  });

  it("#29 the last wound rolls a hidden death save", () => {
    expect(applyDamage(body([3, 15], [1, 2]), hit(3), scripted(6, 8))).toMatchObject({ woundRolls: [6], wounds: { current: 2 }, deathSave: 8, health: { current: 15 } });
  });

  it("anti-armor breaks cover too and passes everything; cover can break while the armor still holds", () => {
    expect(applyDamage(body([15, 15]), hit(10, { antiArmor: true, cover: { ap: 20, dr: 0 } }), scripted())).toMatchObject({ coverDestroyed: true, toHealth: 10, health: { current: 5 } });
    // 15 ≥ cover AP 10: the cover breaks and 5 go on, which is under the armor's AP 7.
    expect(applyDamage(body([15, 15], [0, 2], { ap: 7, dr: 0 }), hit(15, { cover: { ap: 10, dr: 0 } }), scripted())).toMatchObject({
      coverDestroyed: true,
      stoppedBy: "armor",
      armorDestroyed: false,
      toHealth: 0
    });
  });

  it("a character already at max Wounds takes no new wound and no second death save", () => {
    expect(applyDamage(body([4, 15], [2, 2]), hit(10), scripted())).toMatchObject({ toHealth: 10, health: { current: 0 }, wounds: { current: 2 }, woundRolls: [], deathSave: null });
    expect(applyDamage(body([4, 15], [2, 2]), hit(1, { mode: "wounds" }), scripted())).toMatchObject({ wounds: { current: 2 }, woundRolls: [], deathSave: null });
  });

  it("bleeding bypasses DR and AP; a direct wound skips Health", () => {
    expect(applyDamage(body([10, 15], [0, 2], { ap: 7, dr: 3 }), hit(2, { mode: "bypass" }), scripted())).toMatchObject({ dr: 0, toHealth: 2, health: { current: 8 }, armorDestroyed: false });
    expect(applyDamage(body([10, 15], [0, 2], { ap: 7, dr: 3 }), hit(1, { mode: "wounds" }), scripted(3))).toMatchObject({ woundRolls: [3], wounds: { current: 1 }, health: { current: 10 } });
    expect(applyDamage(body([10, 15], [1, 2]), hit(3, { mode: "wounds" }), scripted(3, 5))).toMatchObject({ woundRolls: [3], wounds: { current: 2 }, deathSave: 5 });
  });
});

describe("character creation (§5.12)", () => {
  const base = { stats: { strength: 30, speed: 40, intellect: 35, combat: 45 }, saves: { sanity: 20, fear: 25, body: 15 } };

  it("#30 Teamster: all stats +5, all saves +10, Max Wounds 2", () => {
    expect(applyClass(base, cls("teamster"), [])).toEqual({
      stats: { strength: 35, speed: 45, intellect: 40, combat: 50 },
      saves: { sanity: 30, fear: 35, body: 25 },
      maxWounds: 2
    });
  });

  it("#31 Android picking Speed: Intellect +20, Speed −10, Fear +60, Max Wounds 3", () => {
    const a = applyClass(base, cls("android"), ["speed"]);
    expect(a).toMatchObject({ stats: { intellect: 55, speed: 30, strength: 30 }, saves: { fear: 85 }, maxWounds: 3 });
  });

  it("refuses a pick the class doesn't offer, a missing one, or one too many", () => {
    // The Android takes its -10 on any one stat, Intellect included, as the book words it (Andrés, 2026-11-16).
    expect(() => applyClass(base, cls("android"), ["intellect"])).not.toThrow();
    expect(() => applyClass(base, cls("android"), ["speed", "combat"])).toThrow();
    expect(() => applyClass(base, cls("android"), [])).toThrow();
    expect(() => applyClass(base, cls("marine"), ["speed"])).toThrow();
  });

  it("rolls 2d10+25 stats, 2d10+10 saves, 1d10+10 Health, and 2d10 × 10 or × 100 credits", () => {
    const rng = scripted(...faces(1, 1, 10, 10, 5, 5, 2, 3, 1, 1, 10, 10, 4, 6, 7));
    const [s, v, h] = [rollStats(rng), rollSaves(rng), rollMaxHealth(rng)];
    const c = { stats: s.stats, saves: v.saves, maxHealth: h.total, rolls: [...s.rolls, ...v.rolls, h] };
    expect(c.stats).toEqual({ strength: 27, speed: 45, intellect: 35, combat: 30 });
    expect(c.saves).toEqual({ sanity: 12, fear: 30, body: 20 });
    expect(c.maxHealth).toBe(17);
    expect(c.rolls).toHaveLength(8);
    expect(rollCredits(scripted(...faces(3, 4)), false).total).toBe(70);
    expect(rollCredits(scripted(...faces(3, 4)), true).total).toBe(700);
  });

  it("counts the skill picks left: open slots plus the closest bonus option, -1 past every option", () => {
    // Marine: two fixed skills (unnamed in the generic pack), then 1 expert or 2 trained.
    expect(skillPicksLeft(cls("marine"), [])).toBe(3);
    expect(skillPicksLeft(cls("marine"), ["trained", "trained", "expert"])).toBe(0);
    expect(skillPicksLeft(cls("marine"), ["trained", "trained", "trained"])).toBe(1);
    expect(skillPicksLeft(cls("marine"), ["trained", "trained", "trained", "trained"])).toBe(0);
    expect(skillPicksLeft(cls("marine"), ["expert", "expert"])).toBe(-1);
    // Scientist: one each of master, expert and trained, plus 1 trained.
    expect(skillPicksLeft(cls("scientist"), ["master", "expert", "trained"])).toBe(1);
    expect(skillPicksLeft(cls("scientist"), ["master", "master"])).toBe(-1);
  });
});

describe("the schemas only hold what the engine can roll", () => {
  it("DiceFormula and DiceOrInt follow the engine's parser; a roll log fits 10 dice rolled twice", () => {
    for (const ok of ["2d10x10", "d20", " 1d5+2 "]) expect(DiceFormula.safeParse(ok).success).toBe(true);
    for (const bad of ["20d10", "1d1", "2d101", "banana"]) expect(DiceFormula.safeParse(bad).success).toBe(false);
    for (const ok of [3, "-1d10", "2d5"]) expect(DiceOrInt.safeParse(ok).success).toBe(true);
    for (const bad of ["-20d10", "1d1", "1d10+2"]) expect(DiceOrInt.safeParse(bad).success).toBe(false);
    const log = { id: "r", seatId: null, characterId: null, actorName: "W", kind: "damage", key: null, label: "", skill: null, formula: "10d10", kept: null, target: null, advantage: "adv", total: 60, outcome: null, tableRef: null, visibility: "public", demandId: null, ts: 1 };
    expect(RollLog.safeParse({ ...log, dice: Array(20).fill(5) }).success).toBe(true);
    expect(RollLog.safeParse({ ...log, dice: Array(21).fill(5) }).success).toBe(false);
  });
});

describe("dice formulas (§5.2)", () => {
  it("parses NdM, NdM±K and NdM×K, and refuses the rest", () => {
    expect(parseFormula("2d10x10")).toEqual({ count: 2, sides: 10, plus: 0, times: 10 });
    expect(parseFormula("d20")).toEqual({ count: 1, sides: 20, plus: 0, times: 1 });
    expect(parseFormula("1d5-2")).toEqual({ count: 1, sides: 5, plus: -2, times: 1 });
    for (const bad of ["d1", "11d10", "2d101", "2d10+1x2", "banana"]) expect(parseFormula(bad)).toBeNull();
  });

  it("totals never go negative, and [+] keeps the higher total", () => {
    expect(rollFormula(parseFormula("1d5-3")!, scripted(0)).total).toBe(0);
    expect(rollFormulaAdv(parseFormula("1d10")!, "adv", scripted(...faces(3, 8)))).toMatchObject({ dice: [8], total: 8 });
    expect(rollFormulaAdv(parseFormula("1d10")!, "dis", scripted(...faces(3, 8)))).toMatchObject({ dice: [3], total: 3 });
  });

  it("a formula's d100 reads 00–99 like a check (two d10s), while a d10 stays 1–10 for damage", () => {
    expect(rollFormula(parseFormula("d100")!, scripted(...d100s(0))).total).toBe(0);
    expect(rollFormula(parseFormula("d100")!, scripted(...d100s(99))).total).toBe(99);
    expect(rollFormula(parseFormula("d10")!, scripted(...faces(10))).total).toBe(10);
  });
});
