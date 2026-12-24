import { describe, expect, it } from "vitest";
import type { TAdv, TCharacter, TOutcome, TRoomState } from "../src/entities.js";
import { type Fact, answeredBy } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import type { Rng } from "../src/rules/dice.js";
import { visibleFactFor, visibleHistoryFor, visibleStateFor } from "../src/visibility.js";
import { apply, baseState, codeOf, d100s, faces, scripted } from "./fixtures.js";

// Rolls through the intent contract (PRD §5.3–5.6, ROL-01…06): the server rolls, computes the target from the sheet
// and keeps the books. c1 belongs to p1, c2 to p2 (fixtures).

type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };
const P2: Who = { seatId: "p2", role: "player" };

let ids = 0;
function act(s: TRoomState, who: Who, name: IntentName, payload: unknown, rng: Rng = scripted()) {
  const facts = runIntent({ state: s, ...who, rng, newId: () => `r${++ids}`, now: 7, pack: null }, name, payload);
  return { facts, state: facts.reduce((st, f, i) => apply(st, f, 2000 + i), s) };
}
const rollOf = (facts: Fact[]) => (facts.find((f) => f.t === "roll:logged") as Extract<Fact, { t: "roll:logged" }>).roll;
const promptsOf = (facts: Fact[]) => facts.flatMap((f) => (f.t === "prompt:raised" ? [f.prompt] : []));
const patch = (s: TRoomState, p: object, characterId = "c1") => apply(s, { t: "character:patched", characterId, patch: p });
const c1 = (s: TRoomState) => s.characters.find((c) => c.id === "c1") as TCharacter;

describe("stat checks and saves (ROL-01)", () => {
  // #, Strength, with the Trained skill (+10), advantage, d100s, outcome, kept, Stress after (from 2).
  const VECTORS: [number, number, boolean, TAdv, number[], TOutcome, number, number][] = [
    [1, 35, true, "none", [43], "success", 43, 2],
    [2, 35, true, "none", [44], "critSuccess", 44, 2],
    [3, 35, true, "none", [55], "critFailure", 55, 3],
    [4, 35, true, "none", [45], "failure", 45, 3],
    [5, 85, true, "none", [92], "failure", 92, 3],
    [6, 85, true, "none", [88], "critSuccess", 88, 2],
    [7, 0, false, "none", [0], "critSuccess", 0, 2],
    [8, 85, true, "none", [99], "critFailure", 99, 3],
    [9, 14, false, "adv", [22, 56], "failure", 56, 3],
    [10, 50, false, "adv", [44, 12], "critSuccess", 44, 2],
    [11, 50, false, "dis", [55, 70], "critFailure", 55, 3],
    // #12: [+] and [-] cancel on the client (combineAdv), so the server gets a straight roll: one die.
    [12, 50, false, "none", [30], "success", 30, 2]
  ];

  it.each(VECTORS)("vector %i: the server judges it, keeps the books and raises a panic prompt on a crit fail", (_, str, skilled, adv, dice, outcome, kept, stress) => {
    const s = patch(baseState(), { stats: { ...c1(baseState()).stats, strength: str } });
    const payload = { characterId: "c1", kind: "stat", key: "strength", advantage: adv, ...(skilled ? { skillId: "s1" } : {}) };
    const { facts, state } = act(s, P1, "roll:check", payload, scripted(...d100s(...dice)));
    const roll = rollOf(facts);
    expect(roll).toMatchObject({ kind: "stat", key: "strength", target: str + (skilled ? 10 : 0), dice, kept, outcome, visibility: "public", seatId: "p1", characterId: "c1" });
    expect(roll.skill).toEqual(skilled ? { name: "Zero-G", bonus: 10 } : null);
    expect(c1(state).stress.current).toBe(stress);
    expect(promptsOf(facts)).toEqual(outcome === "critFailure" ? [expect.objectContaining({ kind: "panic", characterId: "c1", sourceRollId: roll.id })] : []);
  });

  it("never takes a target from the client, and the key must match the kind", () => {
    const s = baseState();
    expect(codeOf(() => act(s, P1, "roll:check", { characterId: "c1", kind: "stat", key: "strength", target: 99 }))).toBe("ZodError");
    expect(codeOf(() => act(s, P1, "roll:check", { characterId: "c1", kind: "stat", key: "fear" }))).toBe("ZodError");
    expect(codeOf(() => act(s, P1, "roll:check", { characterId: "c1", key: "strength" }))).toBe("BAD_PAYLOAD");
    expect(act(s, P1, "roll:check", { characterId: "c1", kind: "save", key: "fear" }, scripted(...d100s(10))).facts[0]).toMatchObject({ roll: { kind: "save", target: 35 } });
  });

  it("is rolled for your own character in play, with one of your own skills", () => {
    const s = baseState();
    const ask = { kind: "stat", key: "strength" };
    expect(codeOf(() => act(s, P2, "roll:check", { characterId: "c1", ...ask }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(s, P1, "roll:check", { characterId: "c1", ...ask, skillId: "s9" }))).toBe("NO_SUCH_SKILL");
    for (const status of ["creating", "dead", "retired"] as const) {
      expect(codeOf(() => act(apply(s, { t: "character:status", characterId: "c1", status }), P1, "roll:check", { characterId: "c1", ...ask }))).toBe("NOT_ACTIVE");
    }
  });

  it("past 20 Stress, asks the Warden which score pays for the overflow (§5.6)", () => {
    const s = patch(baseState(), { stress: { current: 20, min: 2 } });
    const { facts, state } = act(s, P1, "roll:check", { characterId: "c1", kind: "save", key: "body" }, scripted(...d100s(50)));
    expect(c1(state).stress.current).toBe(20);
    expect(facts.some((f) => f.t === "character:patched")).toBe(false);
    expect(promptsOf(facts)).toEqual([expect.objectContaining({ kind: "stressOverflow", payload: { key: "body", amount: 1 } })]);
  });
});

describe("who sees a roll (§10.8, ROL-03)", () => {
  it("players roll in the open; a hidden Warden roll reaches no player, live or in a sync (vector 32)", () => {
    const s = baseState();
    expect(codeOf(() => act(s, P1, "roll:free", { formula: "1d10", visibility: "warden" }))).toBe("FORBIDDEN");
    expect(rollOf(act(s, P1, "roll:free", { formula: "1d20", label: "luck" }, scripted(4)).facts)).toMatchObject({ visibility: "public", actorName: "ONE", total: 5 });

    const hidden = act(s, W, "roll:free", { formula: "1d10", label: "SECRET ROLL", visibility: "warden" }, scripted(6));
    expect(rollOf(hidden.facts)).toMatchObject({ visibility: "warden", actorName: "WARDEN", total: 7 });
    for (const v of [P1, P2]) {
      expect(visibleFactFor(hidden.facts[0]!, v, hidden.state)).toEqual([]);
      expect(JSON.stringify(visibleStateFor(hidden.state, v))).not.toContain("SECRET ROLL");
    }
    expect(visibleStateFor(hidden.state, W).rolls).toHaveLength(1);
  });

  it("a crew roll from a seat no longer listed is signed CREW, never WARDEN (E-01)", () => {
    const gone = apply(baseState(), { t: "seat:left", seatId: "p1" });
    expect(rollOf(act(gone, P1, "roll:free", { formula: "1d6" }, scripted(0)).facts)).toMatchObject({ actorName: "CREW", seatId: "p1" });
    expect(rollOf(act(baseState(), W, "roll:free", { formula: "1d6" }, scripted(0)).facts).actorName).toBe("WARDEN");
  });

  it("a Warden roll follows the room's default unless the Warden picks", () => {
    const s = apply(baseState(), { t: "room:settings", settings: { sheetLock: false, selfDamage: false, defaultRollVisibility: "warden" } });
    expect(rollOf(act(s, W, "roll:check", { characterId: "c1", kind: "save", key: "fear" }, scripted(...d100s(10))).facts).visibility).toBe("warden");
    expect(rollOf(act(s, W, "roll:check", { characterId: "c1", kind: "save", key: "fear", visibility: "public" }, scripted(...d100s(10))).facts).visibility).toBe("public");
    expect(rollOf(act(s, P1, "roll:check", { characterId: "c1", kind: "save", key: "fear" }, scripted(...d100s(10))).facts).visibility).toBe("public");
  });
});

describe("the Rest Save (ROL-05)", () => {
  it("rolls against the worst save: success relieves the ones digit, failure adds 1", () => {
    const s = patch(baseState(), { stress: { current: 12, min: 2 } });
    const ok = act(s, W, "roll:rest", { characterId: "c1", advantage: "adv" }, scripted(...d100s(21, 29)));
    expect(rollOf(ok.facts)).toMatchObject({ kind: "rest", key: "sanity", target: 30, kept: 29, outcome: "success" });
    expect(c1(ok.state).stress.current).toBe(3);
    const bad = act(s, P1, "roll:rest", { characterId: "c1" }, scripted(...d100s(50)));
    expect(c1(bad.state).stress.current).toBe(13);
    expect(codeOf(() => act(s, P2, "roll:rest", { characterId: "c1" }))).toBe("FORBIDDEN");
  });

  it("each roll records the Stress it changed on the sheet, not the dice's guess (external review F-28)", () => {
    // Vector 18: Stress 4, minimum 3, a 29 that holds relieves 1, not 9.
    const floor = patch(baseState(), { stress: { current: 4, min: 3 } });
    expect(rollOf(act(floor, W, "roll:rest", { characterId: "c1" }, scripted(...d100s(29))).facts).stress).toBe(-1);
    expect(rollOf(act(patch(baseState(), { stress: { current: 3, min: 3 } }), W, "roll:rest", { characterId: "c1" }, scripted(...d100s(29))).facts).stress).toBeNull();
    // A failure adds 1, except at 20, where the excess is an overflow prompt instead.
    expect(rollOf(act(baseState(), P1, "roll:check", { characterId: "c1", kind: "save", key: "fear" }, scripted(...d100s(50))).facts).stress).toBe(1);
    const at20 = act(patch(baseState(), { stress: { current: 20, min: 2 } }), P1, "roll:check", { characterId: "c1", kind: "save", key: "fear" }, scripted(...d100s(50)));
    expect(rollOf(at20.facts).stress).toBeNull();
    expect(promptsOf(at20.facts).map((p) => p.kind)).toEqual(["stressOverflow"]);
  });

  it("[+]/[-] are the Warden's call (§5.6): a player's own rolls straight, a demand can grant them", () => {
    const s = patch(baseState(), { stress: { current: 12, min: 2 } });
    for (const advantage of ["adv", "dis"]) expect(codeOf(() => act(s, P1, "roll:rest", { characterId: "c1", advantage }))).toBe("FORBIDDEN");
    const asked = act(s, W, "roll:demand", { seatIds: ["p1"], request: { kind: "rest", advantage: "adv" } }).state;
    const answer = act(asked, P1, "roll:rest", { characterId: "c1", demandId: asked.demands[0]!.id }, scripted(...d100s(21, 29)));
    expect(rollOf(answer.facts)).toMatchObject({ advantage: "adv", dice: [21, 29], kept: 29 });
  });
});

describe("damage and free dice (ROL-03, ROL-06)", () => {
  const RIFLE = { id: "w1", name: "Rifle", damage: "2d10", woundType: "gunshot", antiArmor: false, shots: 5, capacity: 5, spareMags: 2, range: "long", notes: "" };

  it("rolls a weapon's damage, or a typed formula; [+] keeps the higher total", () => {
    const s = patch(baseState(), { weapons: [RIFLE] });
    expect(rollOf(act(s, P1, "roll:damage", { characterId: "c1", weaponId: "w1" }, scripted(...faces(3, 4))).facts)).toMatchObject({ kind: "damage", label: "Rifle", formula: "2d10", total: 7 });
    expect(rollOf(act(s, P1, "roll:damage", { characterId: "c1", weaponId: "w1", label: " " }, scripted(...faces(3, 4))).facts).label).toBe("Rifle");
    const adv = rollOf(act(s, P1, "roll:damage", { characterId: "c1", weaponId: "w1", advantage: "adv" }, scripted(...faces(3, 4, 9, 9))).facts);
    expect(adv).toMatchObject({ dice: [3, 4, 9, 9], total: 18, advantage: "adv" });
    expect(rollOf(act(s, W, "roll:damage", { formula: "1d5+2", label: "Claws" }, scripted(...faces(5))).facts)).toMatchObject({ characterId: null, actorName: "WARDEN", total: 7 });
  });

  it("needs a weapon the character has, or a formula; a player rolls for their own character", () => {
    const s = baseState();
    expect(codeOf(() => act(s, P1, "roll:damage", { characterId: "c1", weaponId: "w9" }))).toBe("NO_SUCH_WEAPON");
    expect(codeOf(() => act(s, P1, "roll:damage", { characterId: "c1" }))).toBe("BAD_PAYLOAD");
    expect(codeOf(() => act(s, P1, "roll:damage", { formula: "1d10" }))).toBe("BAD_PAYLOAD");
    expect(codeOf(() => act(s, P1, "roll:damage", { characterId: "c1", formula: "20d10" }))).toBe("ZodError");
  });
});

describe("Stress by hand (§5.6)", () => {
  it("the Warden's +1 at 20 raises the overflow prompt; −1 stops at the minimum; players can't", () => {
    const at20 = patch(baseState(), { stress: { current: 20, min: 2 } });
    const up = act(at20, W, "stress:add", { characterId: "c1", amount: 1 });
    expect(c1(up.state).stress.current).toBe(20);
    expect(promptsOf(up.facts)).toMatchObject([{ kind: "stressOverflow", characterId: "c1", payload: { key: null, amount: 1 } }]);
    // Twice: one prompt, the amounts summed.
    expect(act(up.state, W, "stress:add", { characterId: "c1", amount: 1 }).state.prompts.map((p) => p.payload.amount)).toEqual([2]);
    const low = patch(baseState(), { stress: { current: 3, min: 2 } });
    expect(c1(act(low, W, "stress:add", { characterId: "c1", amount: -5 }).state).stress.current).toBe(2);
    expect(codeOf(() => act(low, P1, "stress:add", { characterId: "c1", amount: 1 }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(low, W, "stress:add", { characterId: "c1", amount: 0 }))).toBe("ZodError");
  });

  it("several at once are ONE intent: all of them land, or none (the command line's /stress all, deep review R-019)", () => {
    const s = baseState();
    const was = s.characters.map((c) => (c as TCharacter).stress.current);
    const both = act(s, W, "stress:add", { characterIds: ["c1", "c2"], amount: 2 });
    expect(both.state.characters.map((c) => (c as TCharacter).stress.current)).toEqual(was.map((n) => n + 2));
    // One gone: refused whole, nobody's Stress moves.
    const dead = apply(s, { t: "character:status", characterId: "c2", status: "dead" });
    expect(codeOf(() => act(dead, W, "stress:add", { characterIds: ["c1", "c2"], amount: 2 }))).toBe("NOT_ACTIVE");
    expect(codeOf(() => act(s, W, "stress:add", { characterId: "c1", characterIds: ["c2"], amount: 1 }))).toBe("ZodError");
  });
});

describe("demands (ROL-04)", () => {
  const fearSave = { kind: "save", key: "fear", skillAllowed: false, advantage: "dis", label: "THE THING" };

  it("the Warden asks the crew in play; each seat answers once, with the demand's roll", () => {
    const s = baseState();
    expect(codeOf(() => act(s, P1, "roll:demand", { seatIds: "all", request: fearSave }))).toBe("FORBIDDEN");
    const issued = act(s, W, "roll:demand", { seatIds: "all", request: fearSave });
    const demand = issued.state.demands[0]!;
    expect(demand).toMatchObject({ seatIds: ["p1", "p2"], request: fearSave, doneBy: [] });

    const answer = { characterId: "c1", demandId: demand.id };
    expect(codeOf(() => act(issued.state, P1, "roll:check", { ...answer, skillId: "s1" }))).toBe("SKILL_NOT_ALLOWED");
    const done = act(issued.state, P1, "roll:check", answer, scripted(...d100s(10, 20)));
    expect(rollOf(done.facts)).toMatchObject({ kind: "save", key: "fear", advantage: "dis", label: "THE THING", demandId: demand.id, dice: [10, 20] });
    expect(done.state.demands[0]!.doneBy).toEqual(["p1"]);
    expect(codeOf(() => act(done.state, P1, "roll:check", answer))).toBe("ALREADY_ROLLED");
    // The Warden can roll it for a player: it counts for that character's seat.
    expect(act(done.state, W, "roll:check", { characterId: "c2", demandId: demand.id }, scripted(...d100s(10, 20))).state.demands[0]!.doneBy).toEqual(["p1", "p2"]);
  });

  it("Android: the crew close to one roll the Fear Save at [-] on top, so a granted [+] cancels out (§5.8, PAN-05)", () => {
    const issued = act(baseState(), W, "roll:demand", { seatIds: "all", request: { ...fearSave, advantage: "adv" }, disSeatIds: ["p2", "nobody"] });
    const demand = issued.state.demands[0]!;
    expect(demand.disSeatIds).toEqual(["p2"]);
    const p1 = act(issued.state, P1, "roll:check", { characterId: "c1", demandId: demand.id }, scripted(...d100s(10, 20)));
    expect(rollOf(p1.facts)).toMatchObject({ advantage: "adv", dice: [10, 20] });
    const p2 = act(p1.state, P2, "roll:check", { characterId: "c2", demandId: demand.id }, scripted(...d100s(10)));
    expect(rollOf(p2.facts)).toMatchObject({ advantage: "none", dice: [10] });
    // With nobody close, the demand is as it always was.
    expect(act(baseState(), W, "roll:demand", { seatIds: "all", request: fearSave, disSeatIds: [] }).state.demands[0]).not.toHaveProperty("disSeatIds");
  });

  it("is answered only by the seats asked, with the kind of roll asked", () => {
    const s = baseState();
    const rest = act(s, W, "roll:demand", { seatIds: ["p2"], request: { kind: "rest" } }).state;
    const id = rest.demands[0]!.id;
    expect(codeOf(() => act(rest, P1, "roll:rest", { characterId: "c1", demandId: id }))).toBe("NOT_DEMANDED");
    expect(codeOf(() => act(rest, P2, "roll:check", { characterId: "c2", demandId: id }))).toBe("NO_SUCH_DEMAND");
    expect(act(rest, P2, "roll:rest", { characterId: "c2", demandId: id }, scripted(...d100s(10))).state.demands[0]!.doneBy).toEqual(["p2"]);
    // Only the asked seat sees it (§10.8).
    expect(visibleStateFor(rest, P1).demands).toEqual([]);
    expect(visibleStateFor(rest, P2).demands).toHaveLength(1);
  });

  it("a public roll names its demand only to the seats asked; a cleared demand stays gone in a fresh sync (§10.8)", () => {
    const asked = act(baseState(), W, "roll:demand", { seatIds: ["p1"], request: fearSave }).state;
    const demand = asked.demands[0]!;
    const answer = act(asked, P1, "roll:check", { characterId: "c1", demandId: demand.id }, scripted(...d100s(10, 20)));
    const fact = answer.facts.find((f) => f.t === "roll:logged")!;
    // p1 was asked: the roll keeps the link. p2 wasn't: the same public roll, without it.
    expect(visibleFactFor(fact, P1, answer.state)).toEqual([fact]);
    expect(visibleFactFor(fact, P2, answer.state)).toEqual([{ t: "roll:logged", roll: { ...rollOf(answer.facts), demandId: null } }]);
    expect(visibleStateFor(answer.state, P1).rolls.map((r) => r.demandId)).toEqual([demand.id]);
    expect(visibleStateFor(answer.state, P2)).toMatchObject({ rolls: [{ demandId: null, label: "THE THING" }], demands: [] });

    // START SESSION clears it: replayed in a fresh sync's history, the old demand doesn't come back.
    const issued: Fact = { t: "demand:issued", demand };
    expect(visibleHistoryFor(issued, P1, answer.state)).toEqual([issued]);
    expect(visibleHistoryFor(issued, P1, apply(answer.state, { t: "session:started", session: 1 }))).toEqual([]);
  });

  it("never drops a pending demand: past 50 a new one is refused; answered or orphaned ones are trimmed first (F-07)", () => {
    let s = baseState();
    const ids: string[] = [];
    for (let i = 0; i < 50; i++) {
      s = act(s, W, "roll:demand", { seatIds: ["p1"], request: fearSave }).state;
      ids.push(s.demands.at(-1)!.id);
    }
    expect(codeOf(() => act(s, W, "roll:demand", { seatIds: ["p1"], request: fearSave }))).toBe("QUEUE_FULL");
    s = act(s, P1, "roll:check", { characterId: "c1", demandId: ids[0] }, scripted(...d100s(10, 20))).state;
    s = act(s, W, "roll:demand", { seatIds: ["p1"], request: fearSave }).state;
    expect(s.demands).toHaveLength(50);
    expect(s.demands.some((d) => d.id === ids[0])).toBe(false);
    expect(act(s, P1, "roll:check", { characterId: "c1", demandId: ids[1] }, scripted(...d100s(10, 20))).facts.some((f) => f.t === "demand:resolved")).toBe(true);
    // A demand whose only asked seat has left counts as answered.
    const orphan = act(baseState(), W, "roll:demand", { seatIds: ["p2"], request: fearSave }).state;
    expect(answeredBy(orphan.demands[0]!, apply(orphan, { t: "seat:left", seatId: "p2" }).seats)).toBe(true);
  });

  it("names only seats with a character in play, and a new session starts with none pending", () => {
    const s = apply(baseState(), { t: "character:status", characterId: "c2", status: "dead" });
    expect(codeOf(() => act(s, W, "roll:demand", { seatIds: ["p2"], request: fearSave }))).toBe("NOT_ACTIVE");
    expect(act(s, W, "roll:demand", { seatIds: "all", request: fearSave }).state.demands[0]!.seatIds).toEqual(["p1"]);
    expect(codeOf(() => act(apply(s, { t: "character:status", characterId: "c1", status: "dead" }), W, "roll:demand", { seatIds: "all", request: fearSave }))).toBe("NO_CREW");
    const pending = act(s, W, "roll:demand", { seatIds: "all", request: fearSave }).state;
    expect(apply(pending, { t: "session:started", session: 1 }).demands).toEqual([]);
  });
});
