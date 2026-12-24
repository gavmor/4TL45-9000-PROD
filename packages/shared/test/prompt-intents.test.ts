import { describe, expect, it } from "vitest";
import packJson from "./bare-pack.js";
import { RollLog, type TCharacter, type TPrompt, type TRoomState } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { ContentPack } from "../src/pack.js";
import { type Rng, applyEffects } from "../src/rules/index.js";
import { demandAdvantage } from "../src/roll-intents.js";
import { visibleFactFor, visibleHistoryFor, visibleStateFor } from "../src/visibility.js";
import { apply, baseState, codeOf, d100s, faces, scripted } from "./fixtures.js";

// The Warden's prompt queue (PRD §5.6–5.8, §5.13, PAN-01…05): panic checks, their effects, Stress overflow, trauma
// assists and High Score. The panic table here is a made-up test table: numbers only, no book text.

const T = (en: string) => ({ en });
const pack = ContentPack.parse({
  ...packJson,
  tables: {
    panic: [
      { from: 1, to: 4, title: T("Test 1-4"), text: T("x"), effects: [{ type: "stress", amount: 1 }, { type: "condition", name: T("Shaken") }, { type: "rolls", mode: "dis", scope: "speed", duration: "1h" }] },
      { from: 5, to: 20, title: T("Test 5-20"), text: T("x"), effects: [{ type: "minStress", amount: 1 }] }
    ]
  }
});

type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };

let ids = 0;
function act(s: TRoomState, who: Who, name: IntentName, payload: unknown, rng: Rng = scripted()) {
  const facts = runIntent({ state: s, ...who, rng, newId: () => `q${++ids}`, now: 9, pack }, name, payload);
  return { facts, state: facts.reduce((st, f, i) => apply(st, f, 3000 + i), s) };
}
const patch = (s: TRoomState, p: object, characterId = "c1") => apply(s, { t: "character:patched", characterId, patch: p });
const char = (s: TRoomState, id = "c1") => s.characters.find((c) => c.id === id) as TCharacter;
const pending = (s: TRoomState, kind?: TPrompt["kind"]) => s.prompts.filter((p) => !kind || p.kind === kind);
const live = (s: TRoomState) => apply(s, { t: "session:started", session: 1 });
/** c1 at `stress`, with a panic due raised by a critical failure (a Strength check of 55 under 45). */
function panicDue(stress: number, classId = "teamster") {
  const s = patch(live(baseState()), { stress: { current: stress, min: 2 }, classId, stats: { strength: 35, speed: 35, intellect: 30, combat: 33 } });
  return act(s, P1, "roll:check", { characterId: "c1", kind: "stat", key: "strength", skillId: "s1" }, scripted(...d100s(55))).state;
}
const confirm = (s: TRoomState, prompt: TPrompt, options: object = {}, rng: Rng = scripted()) => act(s, W, "prompt:resolve", { promptId: prompt.id, action: "confirm", ...options }, rng);

describe("structured effects (§5.7, §5.9)", () => {
  const c = baseState().characters[0] as TCharacter;
  const opts = { source: "panic" as const, label: "PANIC 4", newId: () => "k1" };

  it("changes only the fields an effect touches, and rolls the dice an amount needs", () => {
    const r = applyEffects(c, [{ type: "save", key: "sanity", amount: "-1d10" }, { type: "bleeding", amount: 2 }], scripted(...faces(7)), opts);
    expect(r.patch).toEqual({ saves: { ...c.saves, sanity: 23 }, bleeding: 2 });
    expect(r.rolls).toEqual([{ formula: "-1d10", dice: [7], total: -7 }]);
  });

  it("keeps Stress within its minimum and 20, and returns what overflows", () => {
    const at19 = { ...c, stress: { current: 19, min: 2 } };
    expect(applyEffects(at19, [{ type: "stress", amount: 3 }], scripted(), opts)).toMatchObject({ patch: { stress: { current: 20, min: 2 } }, overflow: 2 });
    expect(applyEffects(c, [{ type: "minStress", amount: 2 }], scripted(), opts).patch).toEqual({ stress: { current: 4, min: 4 } });
    expect(applyEffects(c, [{ type: "stress", amount: -5 }], scripted(), opts).patch).toEqual({ stress: { current: 2, min: 2 } });
    expect(applyEffects(c, [{ type: "maxHealth", amount: -5 }], scripted(), opts).patch).toEqual({ health: { current: 10, max: 10 } });
  });

  it("keeps Max Wounds within 1–10 and Max Health within 0–999, the sheet's bounds", () => {
    expect(applyEffects(c, [{ type: "maxWounds", amount: 20 }], scripted(), opts).patch.wounds).toEqual({ current: 0, max: 10 });
    expect(applyEffects(c, [{ type: "maxHealth", amount: 5000 }], scripted(), opts).patch.health).toEqual({ current: 15, max: 999 });
  });

  it("an entry that brings a dead character back obeys the seat rule (CRW-01)", () => {
    const dead = apply(live(baseState()), { t: "character:status", characterId: "c1", status: "dead" });
    const prompt: TPrompt = { id: "w1", kind: "woundEffects", characterId: "c1", reason: "gunshot", payload: { woundType: "gunshot", entry: 1, effects: [{ type: "status", value: "unconscious" }] }, sourceRollId: null, ts: 1 };
    const pendingWound = apply(dead, { t: "prompt:raised", prompt });
    const replaced = act(pendingWound, P1, "character:create", { name: "New" }).state;
    expect(codeOf(() => confirm(replaced, prompt))).toBe("SEAT_TAKEN");
    const back = confirm(pendingWound, prompt).state;
    expect([char(back).status, back.seats.find((x) => x.id === "p1")!.characterId]).toEqual(["unconscious", "c1"]);
  });

  it("a DEATH SAVE NOW on a dead character makes it dying: the same seat rule, so a seat never holds two (audit A09)", () => {
    const dead = apply(live(baseState()), { t: "character:status", characterId: "c1", status: "dead" });
    const prompt: TPrompt = { id: "w2", kind: "woundEffects", characterId: "c1", reason: "gunshot", payload: { woundType: "gunshot", entry: 9, effects: [{ type: "deathSave", in: null }] }, sourceRollId: null, ts: 1 };
    const pendingWound = apply(dead, { t: "prompt:raised", prompt });
    const replaced = act(pendingWound, P1, "character:create", { name: "New" });
    const before = replaced.state;
    expect(codeOf(() => confirm(before, prompt, {}, scripted(...faces(4))))).toBe("SEAT_TAKEN");
    // With the seat free: one hidden save, the character dying, and back on its seat.
    const back = confirm(pendingWound, prompt, {}, scripted(...faces(4))).state;
    expect([char(back).status, back.deathSaves.filter((d) => d.characterId === "c1").length, back.seats.find((x) => x.id === "p1")!.characterId]).toEqual(["dying", 1, "c1"]);
  });

  it("files reminders under the entry's condition, or under the label when it has none", () => {
    const dis = { type: "rolls" as const, mode: "dis" as const, scope: "speed", duration: "1h" };
    const named = applyEffects(c, [{ type: "condition", name: { en: "Shaken" } }, dis], scripted(), opts).patch.conditions!;
    expect(named.at(-1)).toEqual({ id: "k1", name: "Shaken", notes: "", source: "panic", effects: [dis] });
    expect(applyEffects(c, [dis], scripted(), opts).patch.conditions!.at(-1)).toMatchObject({ name: "PANIC 4", effects: [dis] });
    expect(applyEffects(c, [{ type: "status", value: "unconscious" }, { type: "deathSave", in: null }], scripted(), opts)).toMatchObject({ patch: { status: "unconscious" }, deathSave: true });
  });
});

describe("panic checks (§5.7, PAN-01…03)", () => {
  it("a critical failure raises one panic due; HOLD drops it and fires nothing", () => {
    const s = panicDue(4);
    expect(pending(s, "panic")).toHaveLength(1);
    // A second critical failure while it waits doesn't stack another.
    const again = act(s, P1, "roll:check", { characterId: "c1", kind: "stat", key: "strength", skillId: "s1" }, scripted(...d100s(55))).state;
    expect(pending(again, "panic")).toHaveLength(1);
    const held = act(s, W, "prompt:resolve", { promptId: pending(s)[0]!.id, action: "hold" });
    expect(held.facts).toEqual([{ t: "prompt:resolved", promptId: pending(s)[0]!.id }]);
    expect(codeOf(() => act(s, P1, "prompt:resolve", { promptId: pending(s)[0]!.id, action: "hold" }))).toBe("FORBIDDEN");
  });

  // #, Stress, d20 faces, Teamster [+], held, entry (PRD §5.15).
  const VECTORS: [number, number, number[], boolean, boolean, number | null][] = [
    [13, 4, [5], false, true, null],
    [14, 4, [4], false, false, 4],
    [15, 12, [9, 15], true, true, null],
    [16, 20, [20], false, false, 20]
  ];
  it.each(VECTORS)("vector %i: CONFIRM rolls the d20 against Stress, in the open", (_, stress, dice, teamster, held, entry) => {
    // The critical failure that raised it added 1 Stress: set the vector's Stress before the d20.
    const s = patch(panicDue(stress), { stress: { current: stress, min: 2 } });
    const { facts, state } = confirm(s, pending(s, "panic")[0]!, { teamster }, scripted(...faces(...dice)));
    const roll = (facts.find((f) => f.t === "roll:logged") as Extract<Fact, { t: "roll:logged" }>).roll;
    expect(roll).toMatchObject({ kind: "panic", dice, target: stress, visibility: "public", tableRef: entry === null ? null : { table: "panic", entry } });
    expect(pending(state, "panic").map((p) => p.payload.stage)).toEqual(held ? [] : ["effects"]);
  });

  it("the Teamster's [+] is once a session, and only a Teamster's", () => {
    const s = panicDue(12);
    const used = confirm(s, pending(s, "panic")[0]!, { teamster: true }, scripted(...faces(9, 15))).state;
    expect(char(used).traumaUsedInSession).toBe(1);
    const again = act(used, W, "panic:call", { characterIds: ["c1"] }).state;
    expect(codeOf(() => confirm(again, pending(again, "panic")[0]!, { teamster: true }))).toBe("TRAUMA_USED");
    const marine = panicDue(12, "marine");
    expect(codeOf(() => confirm(marine, pending(marine, "panic")[0]!, { teamster: true }))).toBe("NOT_TEAMSTER");
  });

  it("the Teamster's [+] on top of a granted [+] adds nothing, so it isn't spent", () => {
    const s = panicDue(12);
    const both = confirm(s, pending(s, "panic")[0]!, { advantage: "adv", teamster: true }, scripted(...faces(9, 15)));
    expect(both.facts.find((f) => f.t === "roll:logged")).toMatchObject({ roll: { advantage: "adv", kept: 15 } });
    expect(char(both.state).traumaUsedInSession).not.toBe(1);
  });

  it("a panic's effects wait for CONFIRM; ADJUST replaces them; an overflow asks which score pays", () => {
    const s = panicDue(3);
    const panicked = confirm(s, pending(s, "panic")[0]!, {}, scripted(...faces(2))).state;
    const effects = pending(panicked, "panic")[0]!;
    expect(effects.payload).toMatchObject({ stage: "effects", entry: 2 });
    const applied = confirm(panicked, effects).state;
    expect(char(applied).stress.current).toBe(5);
    expect(char(applied).conditions.at(-1)).toMatchObject({ name: "Shaken", source: "panic" });
    const adjusted = confirm(panicked, effects, { effects: [{ type: "stress", amount: 30 }] }).state;
    const overflow = pending(adjusted, "stressOverflow")[0]!;
    expect(overflow.payload).toEqual({ key: null, amount: 14 });
    expect(codeOf(() => confirm(adjusted, overflow))).toBe("PICK_A_SCORE");
    expect(char(confirm(adjusted, overflow, { key: "body" }).state).saves.body).toBe(18);
  });

  it("an adjusted condition needs a name: a nameless one would sit on the sheet and fail every later edit", () => {
    const s = panicDue(3);
    const panicked = confirm(s, pending(s, "panic")[0]!, {}, scripted(...faces(2))).state;
    const effects = pending(panicked, "panic")[0]!;
    expect(codeOf(() => confirm(panicked, effects, { effects: [{ type: "condition", name: { en: "  " } }] }))).toBe("ZodError");
    expect(char(confirm(panicked, effects, { effects: [{ type: "condition", name: { en: " Rattled " } }] }).state).conditions.at(-1)).toMatchObject({ name: "Rattled" });
  });

  it("the Warden calls one for some or all crew in play, with a reason; never twice for the same character", () => {
    const s = live(baseState());
    expect(codeOf(() => act(s, P1, "panic:call", { characterIds: "all" }))).toBe("FORBIDDEN");
    const called = act(s, W, "panic:call", { characterIds: "all", reason: "The airlock opens" }).state;
    expect(pending(called).map((p) => [p.characterId, p.reason, p.payload.note])).toEqual([["c1", "called", "The airlock opens"], ["c2", "called", "The airlock opens"]]);
    expect(pending(act(called, W, "panic:call", { characterIds: ["c1"] }).state)).toHaveLength(2);
    const dead = apply(apply(s, { t: "character:status", characterId: "c1", status: "dead" }), { t: "character:status", characterId: "c2", status: "dead" });
    expect(codeOf(() => act(dead, W, "panic:call", { characterIds: "all" }))).toBe("NO_CREW");
  });

  it("a called panic's long reason still makes a valid roll: the label is cut to 40", () => {
    const called = act(live(baseState()), W, "panic:call", { characterIds: ["c1"], reason: "R".repeat(120) }).state;
    const rolled = confirm(called, pending(called, "panic")[0]!, {}, scripted(...faces(15)));
    const roll = (rolled.facts.find((f) => f.t === "roll:logged") as Extract<Fact, { t: "roll:logged" }>).roll;
    expect(roll.label).toBe("R".repeat(40));
    expect(RollLog.safeParse(roll).success).toBe(true);
  });
});

describe("a player asks for a panic check (PAN-07)", () => {
  const P2: Who = { seatId: "p2", role: "player" };
  const stressed = () => patch(live(baseState()), { stress: { current: 9, min: 2 } });
  const request = (s: TRoomState, who: Who = P1, characterId = "c1") => act(s, who, "panic:request", { characterId });

  it("raises one request for their own character in play, never two, and none while a panic is due", () => {
    const s = request(stressed()).state;
    expect(pending(s).map((p) => [p.kind, p.characterId])).toEqual([["panicRequest", "c1"]]);
    expect(request(s).facts).toEqual([]);
    expect(codeOf(() => request(s, P2))).toBe("FORBIDDEN");
    const called = act(stressed(), W, "panic:call", { characterIds: ["c1"] }).state;
    expect(request(called).facts).toEqual([]);
    expect(codeOf(() => request(apply(stressed(), { t: "character:status", characterId: "c1", status: "dead" })))).toBe("NOT_ACTIVE");
  });

  it("HOLD drops it with nothing rolled; CONFIRM rolls d20 against Stress in the open, and answers a called one too", () => {
    const s = act(request(stressed()).state, W, "panic:call", { characterIds: ["c1"] }).state;
    expect(pending(s)).toHaveLength(2);
    const held = act(s, W, "prompt:resolve", { promptId: pending(s, "panicRequest")[0]!.id, action: "hold" });
    expect(held.facts.some((f) => f.t === "roll:logged")).toBe(false);
    expect(pending(held.state).map((p) => p.kind)).toEqual(["panic"]);
    const rolled = confirm(s, pending(s, "panicRequest")[0]!, { advantage: "adv" }, scripted(...faces(3, 15)));
    const roll = (rolled.facts.find((f) => f.t === "roll:logged") as Extract<Fact, { t: "roll:logged" }>).roll;
    expect([roll.kind, roll.target, roll.kept, roll.outcome, roll.visibility]).toEqual(["panic", 9, 15, "success", "public"]);
    expect(pending(rolled.state)).toEqual([]);
  });

  it("only its player sees it: in the state, raised and answered, never in the history", () => {
    const before = stressed();
    const r = request(before);
    const raised = r.facts[0]!;
    expect(visibleStateFor(r.state, P1).prompts.map((p) => p.kind)).toEqual(["panicRequest"]);
    expect(visibleStateFor(r.state, P2).prompts).toEqual([]);
    expect([visibleFactFor(raised, P1, r.state, before), visibleFactFor(raised, P2, r.state, before)]).toEqual([[raised], []]);
    expect(visibleHistoryFor(raised, P1, r.state)).toEqual([]);
    const held = act(r.state, W, "prompt:resolve", { promptId: pending(r.state)[0]!.id, action: "hold" });
    const done = held.facts[0]!;
    expect([visibleFactFor(done, P1, held.state, r.state), visibleFactFor(done, P2, held.state, r.state)]).toEqual([[done], []]);
    expect(visibleHistoryFor(done, P1, held.state)).toEqual([]);
    // A called panic's end still says nothing to anyone.
    const called = act(before, W, "panic:call", { characterIds: ["c1"] });
    const answered = confirm(called.state, pending(called.state)[0]!, {}, scripted(...faces(15)));
    const end = answered.facts.find((f) => f.t === "prompt:resolved")!;
    expect(visibleFactFor(end, P1, answered.state, called.state)).toEqual([]);
  });
});

describe("the queue never drops a pending prompt (PAN-01, external review F-05, F-10)", () => {
  const woundPrompt = (i: number): Fact => ({
    t: "prompt:raised",
    prompt: { id: `w${i}`, kind: "woundEffects", characterId: "c1", reason: "gunshot", payload: { woundType: "gunshot", entry: 1, effects: [] }, sourceRollId: null, ts: 1 }
  });

  it("past 100 effects prompts the Warden's action is refused whole; one-per-character prompts still come", () => {
    let s = live(baseState());
    for (let i = 0; i < 100; i++) s = apply(s, woundPrompt(i));
    const hurt = patch(s, { health: { current: 5, max: 15 } }, "c2");
    expect(codeOf(() => act(hurt, W, "damage:apply", { characterIds: ["c2"], amount: 5, woundType: "gunshot" }, scripted(2)))).toBe("QUEUE_FULL");
    // A player's critical failure still raises its panic due, and nothing pending is lost.
    const s2 = patch(s, { stats: { strength: 35, speed: 35, intellect: 30, combat: 33 } });
    const failed = act(s2, P1, "roll:check", { characterId: "c1", kind: "stat", key: "strength", skillId: "s1" }, scripted(...d100s(55))).state;
    expect(failed.prompts).toHaveLength(101);
    expect(failed.prompts[0]!.id).toBe("w0");
    // The reducer itself never trims pending prompts.
    for (let i = 100; i < 150; i++) s = apply(s, woundPrompt(i));
    expect(s.prompts).toHaveLength(150);
  });

  it("a 21st condition is refused, and the entry waits for the Warden to make room", () => {
    const full = Array.from({ length: 20 }, (_, i) => ({ id: `old${i}`, name: `old${i}`, notes: "", source: "warden" as const, effects: [] }));
    const prompt: TPrompt = { id: "e1", kind: "panic", characterId: "c1", reason: "panicked", payload: { stage: "effects", entry: 2, effects: [{ type: "condition", name: { en: "Shaken" } }] }, sourceRollId: null, ts: 1 };
    const s = apply(patch(live(baseState()), { conditions: full }), { t: "prompt:raised", prompt });
    expect(codeOf(() => confirm(s, prompt))).toBe("TOO_MANY_CONDITIONS");
    expect(char(confirm(patch(s, { conditions: full.slice(1) }), prompt).state).conditions).toHaveLength(20);
  });

  it("gear past a sheet's bounds, or with no name, is refused whole and the entry waits (external review F-20)", () => {
    const item = (en: string) => ({ type: "item" as const, name: { en }, qty: 1 });
    const gun = (en: string) => ({ type: "weapon" as const, name: { en }, damage: "1d10", woundType: "gunshot" as const, antiArmor: false, capacity: null, range: null, shots: null, spareMags: 0 });
    const prompt: TPrompt = { id: "e1", kind: "panic", characterId: "c1", reason: "panicked", payload: { stage: "effects", entry: 2, effects: [item("Flare")] }, sourceRollId: null, ts: 1 };
    const items = Array.from({ length: 60 }, (_, i) => ({ id: `i${i}`, name: `item ${i}`, qty: 1, notes: "", glyph: "", icon: null }));
    const weapons = Array.from({ length: 12 }, (_, i) => ({ id: `w${i}`, name: `gun ${i}`, damage: "1d5", woundType: "blunt" as const, antiArmor: false, shots: null, capacity: null, spareMags: 0, range: null, notes: "" }));
    const s = apply(patch(live(baseState()), { inventory: items, weapons }), { t: "prompt:raised", prompt });
    // A 61st item or a 13th weapon would leave a sheet that every later edit fails to save.
    expect(codeOf(() => confirm(s, prompt))).toBe("IMPOSSIBLE_SHEET");
    expect(codeOf(() => confirm(s, prompt, { effects: [gun("Flare gun")] }))).toBe("IMPOSSIBLE_SHEET");
    expect(pending(s).map((p) => p.id)).toEqual(["e1"]);
    // With room on the sheet it lands; a nameless item or weapon never parses.
    const roomy = patch(s, { inventory: items.slice(1), weapons: weapons.slice(1) });
    expect(char(confirm(roomy, prompt).state).inventory.at(-1)).toMatchObject({ name: "Flare" });
    expect(char(confirm(roomy, prompt, { effects: [gun(" Flare gun ")] }).state).weapons.at(-1)).toMatchObject({ name: "Flare gun" });
    expect(codeOf(() => confirm(roomy, prompt, { effects: [item(" ")] }))).toBe("ZodError");
    expect(codeOf(() => confirm(roomy, prompt, { effects: [gun("")] }))).toBe("ZodError");
  });

  it("an amount past ±999 never parses: two huge ones once summed to Infinity, which the log stores as null (external review F-21)", () => {
    const s = panicDue(3);
    const panicked = confirm(s, pending(s, "panic")[0]!, {}, scripted(...faces(2))).state;
    const effects = pending(panicked, "panic")[0]!;
    expect(codeOf(() => confirm(panicked, effects, { effects: [{ type: "stress", amount: 1e308 }, { type: "stress", amount: 1e308 }] }))).toBe("ZodError");
    expect(pending(confirm(panicked, effects, { effects: [{ type: "stress", amount: 999 }] }).state, "stressOverflow")[0]!.payload).toEqual({ key: null, amount: 983 });
  });
});

describe("Stress overflow (§5.6, vector 22)", () => {
  it("each failure at 20 adds to one pending prompt for that score; CONFIRM takes it off", () => {
    const s = patch(live(baseState()), { stress: { current: 20, min: 2 } });
    const once = act(s, P1, "roll:check", { characterId: "c1", kind: "save", key: "fear" }, scripted(...d100s(50))).state;
    expect(pending(once, "stressOverflow").map((p) => p.payload)).toEqual([{ key: "fear", amount: 1 }]);
    const twice = act(once, P1, "roll:check", { characterId: "c1", kind: "save", key: "fear" }, scripted(...d100s(50))).state;
    expect(pending(twice, "stressOverflow").map((p) => p.payload)).toEqual([{ key: "fear", amount: 2 }]);
    expect(char(confirm(once, pending(once, "stressOverflow")[0]!).state).saves.fear).toBe(34);
    // ADJUST: the Warden picks another score.
    expect(char(confirm(once, pending(once, "stressOverflow")[0]!, { key: "speed" }).state).stats.speed).toBe(34);
  });
});

describe("trauma assists (§5.8, PAN-05): one per class", () => {
  it("Marine: a panic offers Fear Saves to the crew close by, as a demand", () => {
    const s = panicDue(3, "marine");
    const panicked = confirm(s, pending(s, "panic")[0]!, {}, scripted(...faces(2))).state;
    const trauma = pending(panicked, "trauma")[0]!;
    expect(trauma.payload).toEqual({ trauma: "marine" });
    const { state } = confirm(panicked, trauma, { seatIds: ["p2", "p1"] });
    expect(state.demands[0]).toMatchObject({ seatIds: ["p2"], request: { kind: "save", key: "fear" } });
    expect(demandAdvantage(state.demands[0]!, "p2")).toBe("none");
  });

  it("Marine: crew also close to an Android roll that Fear Save at [-] (§5.8, deep review R-007)", () => {
    const s = panicDue(3, "marine");
    const panicked = confirm(s, pending(s, "panic")[0]!, {}, scripted(...faces(2))).state;
    // p3 isn't asked, so its [-] goes nowhere.
    const { state } = confirm(panicked, pending(panicked, "trauma")[0]!, { seatIds: ["p2"], disSeatIds: ["p2", "p3"] });
    const d = state.demands[0]!;
    expect([d.disSeatIds, demandAdvantage(d, "p2")]).toEqual([["p2"], "dis"]);
  });

  it("Marine: past 50 pending demands the assist is refused whole and waits, as a demand from the drawer is (external review F-23)", () => {
    const s = panicDue(3, "marine");
    const panicked = confirm(s, pending(s, "panic")[0]!, {}, scripted(...faces(2))).state;
    const trauma = pending(panicked, "trauma")[0]!;
    const request = { kind: "save" as const, key: "fear", skillAllowed: false, advantage: "none" as const, label: "" };
    let full = panicked;
    for (let i = 0; i < 50; i++) full = apply(full, { t: "demand:issued", demand: { id: `d${i}`, seatIds: ["p2"], request, doneBy: [], ts: 1 } });
    expect(codeOf(() => confirm(full, trauma, { seatIds: ["p2"] }))).toBe("QUEUE_FULL");
    // One answered leaves 49 pending: the assist's demand fits, and the prompt resolves.
    const { state } = confirm(apply(full, { t: "demand:resolved", demandId: "d0", seatId: "p2" }), trauma, { seatIds: ["p2"] });
    expect(state.demands.at(-1)).toMatchObject({ seatIds: ["p2"], request: { key: "fear" }, ts: 9 });
    expect(pending(state, "trauma")).toEqual([]);
  });

  it("Scientist: a failed Sanity Save offers +1 Stress to the crew close by", () => {
    const s = patch(live(baseState()), { classId: "scientist" });
    const failed = act(s, P1, "roll:check", { characterId: "c1", kind: "save", key: "sanity" }, scripted(...d100s(50))).state;
    const trauma = pending(failed, "trauma")[0]!;
    expect(trauma.payload).toEqual({ trauma: "scientist" });
    const { state } = confirm(failed, trauma, { characterIds: ["c2", "c1"] });
    expect([char(state, "c1").stress.current, char(state, "c2").stress.current]).toEqual([3, 3]);
  });

  it("Scientist: a failed Rest Save rolled with Sanity counts as a failed Sanity Save (OQ-23)", () => {
    const s = patch(live(baseState()), { classId: "scientist" });
    // The fixture's worst save is Sanity (30).
    expect(pending(act(s, P1, "roll:rest", { characterId: "c1" }, scripted(...d100s(50))).state, "trauma").map((p) => p.payload)).toEqual([{ trauma: "scientist" }]);
    const bodyWorst = patch(s, { saves: { sanity: 40, fear: 35, body: 20 } });
    expect(pending(act(bodyWorst, P1, "roll:rest", { characterId: "c1" }, scripted(...d100s(50))).state, "trauma")).toEqual([]);
  });

  it("Android and Teamster raise no prompt of their own: [-] is a demand option, [+] a panic option", () => {
    for (const classId of ["android", "teamster"]) {
      const s = patch(live(baseState()), { classId });
      const failed = act(s, P1, "roll:check", { characterId: "c1", kind: "save", key: "sanity" }, scripted(...d100s(50))).state;
      expect(pending(failed, "trauma")).toEqual([]);
      const panicked = panicDue(3, classId);
      expect(pending(confirm(panicked, pending(panicked, "panic")[0]!, {}, scripted(...faces(2))).state, "trauma")).toEqual([]);
    }
  });
});

describe("High Score (§5.13)", () => {
  it("END SESSION gives every seated character in play +1, or the survivors the Warden names", () => {
    const s = apply(live(baseState()), { t: "character:status", characterId: "c2", status: "dead" });
    const ended = act(s, W, "session:end", null).state;
    expect([char(ended, "c1").highScore, char(ended, "c2").highScore]).toEqual([1, 0]);
    expect(act(s, W, "session:end", { survivors: [] }).facts).toEqual([{ t: "session:ended", session: 1 }]);
    expect(codeOf(() => act(s, W, "session:end", { survivors: ["c2"] }))).toBe("NOT_ACTIVE");
  });
});

describe("who sees prompts (§10.8)", () => {
  it("the queue is the Warden's: no prompt reaches a player, and the panic roll itself is public", () => {
    const s = panicDue(4);
    const raised = { t: "prompt:raised", prompt: pending(s)[0]! } as Fact;
    expect(visibleFactFor(raised, P1, s)).toEqual([]);
    expect(visibleStateFor(s, P1).prompts).toEqual([]);
    const rolled = confirm(s, pending(s)[0]!, {}, scripted(...faces(4)));
    expect(visibleFactFor(rolled.facts[0]!, P1, rolled.state)).toEqual([rolled.facts[0]]);
  });
});
