import { describe, expect, it } from "vitest";
import type { TPuzzleRun, TRoomState } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { puzzleClock } from "../src/puzzle-intents.js";
import { visibleFactFor, visibleHistoryFor, visibleStateFor } from "../src/visibility.js";
import { apply, baseState, codeOf, d100s, faces, scripted } from "./fixtures.js";

// Issue #13, phase 3: DIALS (PUZ-03), the skills (PUZ-09) and the outcomes (PUZ-10). p1 solves (character c1:
// Intellect 30), p2 watches, p3 stays out of every run.

type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };
const P2: Who = { seatId: "p2", role: "player" };
const P3: Who = { seatId: "p3", role: "player" };
let ids = 0;
let now = 1000;
const act = (s: TRoomState, who: Who, name: IntentName, payload: unknown, rng = scripted()) => {
  const facts = runIntent({ state: s, ...who, rng, newId: () => `z${++ids}`, now, pack: null }, name, payload);
  return { facts, state: facts.reduce((st, f) => apply(st, f), s) };
};
const sent = (facts: Fact[], who: Who, before: TRoomState) => {
  let s = before;
  return facts.flatMap((f) => {
    const after = apply(s, f);
    const out = visibleFactFor(f, who, after, s);
    s = after;
    return out;
  });
};
const runOf = (s: TRoomState): TPuzzleRun => s.puzzleRuns[0]!;
const MAP: Fact = { t: "map:set", map: { id: "m", name: "DECK", width: 512, height: 512, tileSize: 256, tiles: [], pxPerCell: 32, metersPerCell: 1, bands: { adjacent: 1, close: 10, long: 100 } } };
const DIALS = { name: "SAFE", type: "dials", dials: { dials: [{ target: 40, tolerance: 3 }, { target: 85, tolerance: 0 }] }, attempts: 3, lockout: "fail", timeMs: null, hints: 1 };
const KEYPAD = { name: "VAULT", type: "keypad", keypad: { code: "4719", length: 4, feedback: "inPlace" }, attempts: 2, lockout: "fail", timeMs: 60_000, hints: 1 };
const NONE = { event: null, stress: 0, damage: null, wound: "blunt", confirm: false, doors: [], zones: [], tokens: [] };

/** A room with p3 seated, the map, and `template` armed for p1 with p2 watching (the template z1, the run z2). */
function armed(template: object, s0: TRoomState = baseState()) {
  ids = 0;
  now = 1000;
  const s1 = apply(s0.map ? s0 : apply(s0, MAP), { t: "seat:joined", seat: { id: "p3", displayName: "THREE", role: "player", connected: true, characterId: null } });
  const lib = act(s1, W, "puzzle:save", template).state;
  const arm = act(lib, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p1", watcherSeatIds: ["p2"] });
  return { lib, ...arm };
}

describe("puzzles: DIALS (PUZ-03)", () => {
  it("a dial let go answers only its band, free; TRY counts and says how many are set; HINT sets one on its target", () => {
    const { state } = armed(DIALS);
    expect(runOf(state)).toMatchObject({ view: { length: 2 }, turned: [{ value: 50, band: "hot" }, { value: 50, band: "cold" }], secret: { code: "40 · 85" } });
    const near = act(state, P1, "puzzle:feel", { runId: "z2", dial: 0, value: 42 }).state;
    expect(runOf(near)).toMatchObject({ used: 0, moves: [], lockedUntil: 31_000, turned: [{ value: 42, band: "set" }, { value: 50, band: "cold" }] });
    // The device settles 30 s after each turn: no sweeping a dial until it says SET (Andrés 2026-11-22).
    now = 30_999;
    expect(codeOf(() => act(near, P1, "puzzle:feel", { runId: "z2", dial: 1, value: 78 }))).toBe("LOCKED");
    expect(codeOf(() => act(near, P1, "puzzle:move", { runId: "z2", input: "42,50" }))).toBe("LOCKED");
    now = 31_000;
    const hot = act(near, P1, "puzzle:feel", { runId: "z2", dial: 1, value: 78 }).state;
    now = 61_000;
    expect(runOf(hot).turned![1]).toEqual({ value: 78, band: "hot" });
    expect(codeOf(() => act(state, P2, "puzzle:feel", { runId: "z2", dial: 0, value: 40 }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(state, P1, "puzzle:feel", { runId: "z2", dial: 2, value: 40 }))).toBe("BAD_MOVE");
    const tryOne = act(hot, P1, "puzzle:move", { runId: "z2", input: "42,78" }).state;
    expect(runOf(tryOne)).toMatchObject({ used: 1, moves: [{ input: "42,78", ok: false, inPlace: 1 }], result: null });
    expect(codeOf(() => act(hot, P1, "puzzle:move", { runId: "z2", input: "42" }))).toBe("BAD_MOVE");
    expect(codeOf(() => act(hot, P1, "puzzle:move", { runId: "z2", input: "42,101" }))).toBe("BAD_MOVE");
    expect(runOf(act(tryOne, P1, "puzzle:move", { runId: "z2", input: "37,85" }).state).result).toBe("solved");
    const hint = act(state, W, "puzzle:control", { runId: "z2", action: "hint" }).state;
    expect(runOf(hint)).toMatchObject({ revealed: [{ at: 0, digit: "40" }], turned: [{ value: 40, band: "set" }, { value: 50, band: "cold" }] });
    // No target on any phone: only the bands.
    for (const who of [P1, P2, P3]) expect(JSON.stringify(visibleStateFor(hot, who))).not.toMatch(/"target"|"tolerance"|"40 · 85"/);
    // A clue holder who doesn't play never follows the dials (leak audit).
    const clued = act(armed(DIALS).lib, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p1", clueSeatIds: ["p3"] }).state;
    expect(visibleStateFor(clued, P3).puzzleRuns[0]).toMatchObject({ turned: [], moves: [] });
  });
});

describe("puzzles: the skills (PUZ-09)", () => {
  // c1 has the catalog skill "hacking", Expert (+15): Intellect 30 + 15 = 45.
  const skilled = () => apply(baseState(), { t: "character:patched", characterId: "c1", patch: { skills: [{ id: "k1", name: "Hacking", tier: "expert", packRef: "hacking" }] } });
  const SKILLS = { stat: "intellect", skillIds: ["hacking"], hint: "try", instead: true, help: "try" };

  it("a helping skill gives +1 try at ARM; a solver without one gets nothing", () => {
    expect(runOf(armed({ ...KEYPAD, skills: SKILLS }, skilled()).state)).toMatchObject({ attempts: 3, helped: { skill: "Hacking", by: "try" } });
    expect(runOf(armed({ ...KEYPAD, skills: SKILLS }).state)).toMatchObject({ attempts: 2, helped: null });
    expect(runOf(armed({ ...KEYPAD, skills: { ...SKILLS, help: 30 } }, skilled()).state).clock).toMatchObject({ remainingMs: 90_000 });
    expect(runOf(armed({ ...KEYPAD, skills: { ...SKILLS, help: "hint" } }, skilled()).state).hintsLeft).toBe(2);
  });

  it("ROLL FOR A HINT: a check with the best skill; a success gives a hint, a failure costs what the puzzle says; once a run", () => {
    const { state } = armed({ ...KEYPAD, skills: SKILLS }, skilled());
    const win = act(state, P1, "puzzle:roll", { runId: "z2", action: "hint" }, scripted(...d100s(12)));
    expect(win.facts[0]).toMatchObject({ t: "roll:logged", roll: { kind: "stat", key: "intellect", target: 45, skill: { name: "Hacking", bonus: 15 }, outcome: "success" } });
    expect(runOf(win.state)).toMatchObject({ revealed: [{ at: 0, digit: "4" }], hintsLeft: 1, rolls: [{ action: "hint", ok: true }] });
    expect(codeOf(() => act(win.state, P1, "puzzle:roll", { runId: "z2", action: "hint" }))).toBe("ALREADY_ROLLED");
    // A failure: +1 Stress, as any check (§5.6), and a try gone.
    const lose = act(state, P1, "puzzle:roll", { runId: "z2", action: "hint" }, scripted(...d100s(71)));
    expect(runOf(lose.state)).toMatchObject({ used: 1, revealed: [], rolls: [{ action: "hint", ok: false }] });
    expect(lose.state.characters.find((c) => c.id === "c1")!.stress.current).toBe(3);
    expect(codeOf(() => act(state, P2, "puzzle:roll", { runId: "z2", action: "hint" }))).toBe("FORBIDDEN");
    // The roll is the Warden's: another player learns nothing of it, nor of the puzzle (leak audit).
    expect(sent(win.facts, P3, state).filter((f) => f.t === "roll:logged")).toEqual([]);
    expect(codeOf(() => act(armed(KEYPAD).state, P1, "puzzle:roll", { runId: "z2", action: "hint" }))).toBe("NO_SKILL_ROLL");
  });

  it("the best of two helping skills; a hint's failure free or in seconds; a critical failure raises the panic prompt", () => {
    const two = apply(baseState(), { t: "character:patched", characterId: "c1", patch: { skills: [{ id: "k1", name: "Hacking", tier: "trained", packRef: "hacking" }, { id: "k2", name: "Computers", tier: "master", packRef: "computers" }] } });
    const best = act(armed({ ...KEYPAD, skills: { ...SKILLS, skillIds: ["hacking", "computers"], help: null } }, two).state, P1, "puzzle:roll", { runId: "z2", action: "hint" }, scripted(...d100s(12)));
    expect(best.facts[0]).toMatchObject({ roll: { skill: { name: "Computers", bonus: 20 }, target: 50 } });
    const free = act(armed({ ...KEYPAD, skills: { ...SKILLS, hint: "free", help: null } }, skilled()).state, P1, "puzzle:roll", { runId: "z2", action: "hint" }, scripted(...d100s(71)));
    expect(runOf(free.state)).toMatchObject({ used: 0, clock: { remainingMs: 60_000 } });
    const secs = act(armed({ ...KEYPAD, skills: { ...SKILLS, hint: 20, help: null } }, skilled()).state, P1, "puzzle:roll", { runId: "z2", action: "hint" }, scripted(...d100s(71)));
    expect(runOf(secs.state)).toMatchObject({ used: 0, clock: { remainingMs: 40_000 } });
    const crit = act(armed({ ...KEYPAD, skills: { ...SKILLS, help: null } }, skilled()).state, P1, "puzzle:roll", { runId: "z2", action: "hint" }, scripted(...d100s(99)));
    expect(crit.facts).toContainEqual(expect.objectContaining({ t: "prompt:raised", prompt: expect.objectContaining({ kind: "panic", characterId: "c1" }) }));
  });

  it("ROLL INSTEAD: a success solves it; a failure costs a try (here the last, so it fails)", () => {
    const { state } = armed({ ...KEYPAD, attempts: 1, skills: { ...SKILLS, help: null } }, skilled());
    expect(runOf(act(state, P1, "puzzle:roll", { runId: "z2", action: "instead" }, scripted(...d100s(5))).state).result).toBe("solved");
    expect(runOf(act(state, P1, "puzzle:roll", { runId: "z2", action: "instead" }, scripted(...d100s(88))).state).result).toBe("failed");
  });

  it("a failed ROLL INSTEAD that ends the run: the check's +1 Stress and the outcome's +2 both land (audit A10)", () => {
    const outcomes = { solved: NONE, failed: { ...NONE, stress: 2 } };
    const { state } = armed({ ...KEYPAD, attempts: 1, outcomes, skills: { ...SKILLS, help: null } }, skilled());
    expect(act(state, P1, "puzzle:roll", { runId: "z2", action: "instead" }, scripted(...d100s(88))).state.characters.find((c) => c.id === "c1")!.stress.current).toBe(5);
    // From 19: the check makes 20, the outcome's 2 overflow into one prompt of 2 (§5.6).
    const at19 = apply(skilled(), { t: "character:patched", characterId: "c1", patch: { stress: { current: 19, min: 2 } } });
    const over = act(armed({ ...KEYPAD, attempts: 1, outcomes, skills: { ...SKILLS, help: null } }, at19).state, P1, "puzzle:roll", { runId: "z2", action: "instead" }, scripted(...d100s(88)));
    expect(over.state.characters.find((c) => c.id === "c1")!.stress.current).toBe(20);
    // (88 is a double, a critical failure: its panic prompt comes too.)
    const prompts = over.facts.flatMap((f) => (f.t === "prompt:raised" && f.prompt.kind === "stressOverflow" ? [f.prompt] : []));
    expect(prompts).toEqual([expect.objectContaining({ payload: expect.objectContaining({ amount: 2 }) })]);
  });
});

describe("puzzles: the outcomes (PUZ-10)", () => {
  /** A hidden zone behind a closed door, a hidden crate, and the puzzle's outcomes pointing at them. */
  function room() {
    ids = 100;
    let s = apply(baseState(), MAP);
    s = act(s, W, "zone:save", { name: "VAULT", polygon: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }] }).state;
    const zoneId = s.zones[0]!.id;
    s = act(s, W, "token:place", { kind: "prop", label: "HATCH", icon: "obj.door", x: 150, y: 50, door: { state: "closed", zoneId } }).state;
    s = act(s, W, "token:place", { kind: "prop", label: "CRATE", x: 200, y: 200, hidden: true }).state;
    return { s, zoneId, door: s.tokens[0]!.id, crate: s.tokens[1]!.id };
  }
  const EVENT = { templateKey: "alarm", headline: "VAULT OPEN", subline: "", body: "", mode: "ticker", severity: "warn", soundId: "ping", to: "run" };

  it("solved: the event to the run's crew, the door opened (its zone revealed), the crate shown; Stress at once", () => {
    const { s, zoneId, door, crate } = room();
    const outcomes = { solved: { ...NONE, event: EVENT, stress: 1, doors: [door], tokens: [crate] }, failed: NONE };
    const { state } = armed({ ...KEYPAD, outcomes }, s);
    const done = act(state, P1, "puzzle:move", { runId: "z2", input: "4719" });
    expect(done.facts.map((f) => f.t)).toEqual(["puzzle:run", "event:fired", "character:patched", "token:updated", "zones:revealed", "token:hidden"]);
    expect(done.facts[1]).toMatchObject({ event: { headline: "VAULT OPEN", target: ["p1", "p2"] } });
    expect(done.state.zones.find((z) => z.id === zoneId)!.revealed).toBe(true);
    expect(done.state.tokens.find((k) => k.id === door)!.door!.state).toBe("open");
    expect(done.state.characters.find((c) => c.id === "c1")!.stress.current).toBe(3);
  });

  it("failed or out of time: damage dice through the engine, held for CONFIRM; SKIP drops it; the clock's end has its outcome too", () => {
    const outcomes = { solved: NONE, failed: { ...NONE, stress: 2, damage: "1d10", wound: "fire", confirm: true } };
    const { state } = armed({ ...KEYPAD, outcomes });
    let s = state;
    for (const input of ["0000", "1111"]) s = act(s, P1, "puzzle:move", { runId: "z2", input }).state;
    expect(runOf(s)).toMatchObject({ result: "failed", pending: { characterId: "c1", stress: 2, damage: "1d10", wound: "fire" } });
    const health = s.characters.find((c) => c.id === "c1")!.health.current;
    const ok = act(s, W, "puzzle:control", { runId: "z2", action: "confirm" }, scripted(...faces(6)));
    expect(ok.facts.map((f) => f.t)).toEqual(["puzzle:run", "character:patched", "roll:logged", "damage:applied", "character:patched"]);
    expect(ok.state.characters.find((c) => c.id === "c1")!.health.current).toBe(health - 6);
    expect(runOf(ok.state).pending).toBeNull();
    expect(codeOf(() => act(ok.state, W, "puzzle:control", { runId: "z2", action: "confirm" }))).toBe("NOTHING_PENDING");
    expect(act(s, W, "puzzle:control", { runId: "z2", action: "skip" }).facts.map((f) => f.t)).toEqual(["puzzle:run"]);
    // The clock's TIME UP takes the failed outcome.
    const timed = puzzleClock({ state, seatId: "", role: "warden", rng: scripted(), newId: () => "t1", now: 61_000, pack: null });
    expect(timed[0]).toMatchObject({ cause: "ended", run: { result: "timeout", pending: { stress: 2 } } });
  });

  it("an outcome waiting for CONFIRM outlives the list's trim; a list of nothing else refuses ARM until one is answered (audit A11)", () => {
    const outcomes = { solved: NONE, failed: { ...NONE, stress: 2, confirm: true } };
    const { state } = armed({ ...KEYPAD, outcomes });
    const fail = (s: TRoomState, runId: string) => ["0000", "1111"].reduce((x, input) => act(x, P1, "puzzle:move", { runId, input }).state, s);
    const arm = (s: TRoomState) => {
      const a = act(s, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p1" });
      return { state: a.state, runId: (a.facts.find((f) => f.t === "puzzle:run") as Extract<Fact, { t: "puzzle:run" }>).run.id };
    };
    // Run 1 fails and waits; twelve more are solved, so the list trims past its 12.
    let s = fail(state, "z2");
    for (let i = 0; i < 12; i++) {
      const next = arm(s);
      s = act(next.state, P1, "puzzle:move", { runId: next.runId, input: "4719" }).state;
    }
    expect(s.puzzleRuns).toHaveLength(12);
    expect(act(s, W, "puzzle:control", { runId: "z2", action: "confirm" }).facts.map((f) => f.t)).toContain("character:patched");
    // Twelve that all wait: ARM is refused; one answered makes room.
    let full = fail(state, "z2");
    for (let i = 0; i < 11; i++) {
      const next = arm(full);
      full = fail(next.state, next.runId);
    }
    expect(full.puzzleRuns.filter((r) => r.pending)).toHaveLength(12);
    expect(codeOf(() => arm(full))).toBe("PENDING_FULL");
    const skipped = act(full, W, "puzzle:control", { runId: "z2", action: "skip" }).state;
    expect(arm(skipped).state.puzzleRuns.some((r) => r.id === "z2")).toBe(false);
  });

  it("no phone gets the outcomes or what waits for CONFIRM, live, in a sync or replayed", () => {
    const { s, door } = room();
    const outcomes = { solved: { ...NONE, event: { ...EVENT, headline: "SECRET HEADLINE" }, doors: [door] }, failed: { ...NONE, stress: 5, confirm: true } };
    const { lib, state, facts } = armed({ ...KEYPAD, outcomes }, s);
    let f = state;
    for (const input of ["0000", "1111"]) f = act(f, P1, "puzzle:move", { runId: "z2", input }).state;
    for (const who of [P1, P2, P3]) {
      const wire = JSON.stringify([sent(facts, who, lib), visibleStateFor(f, who), facts.flatMap((x) => visibleHistoryFor(x, who, f))]);
      expect(wire).not.toContain("SECRET HEADLINE");
      expect(wire).not.toMatch(/"outcomes":\{|"pending":\{/);
    }
    expect(visibleStateFor(f, W).puzzleRuns[0]).toMatchObject({ pending: { stress: 5 } });
  });
});

describe("puzzles: GIVE UP", () => {
  it("the solver asks, even locked out; the Warden refuses (they may ask again) or lets go: ABANDONED, with no outcome", () => {
    const outcomes = { solved: NONE, failed: { ...NONE, stress: 2 } };
    const { state } = armed({ ...KEYPAD, outcomes });
    expect(codeOf(() => act(state, P2, "puzzle:quit", { runId: "z2" }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(state, W, "puzzle:control", { runId: "z2", action: "quit" }))).toBe("NOT_ASKED");
    const paused = act(state, W, "puzzle:control", { runId: "z2", action: "pause" }).state;
    const asked = act(paused, P1, "puzzle:quit", { runId: "z2" });
    expect(asked.facts).toEqual([expect.objectContaining({ cause: "quit", run: expect.objectContaining({ quit: "asked", result: null }) })]);
    expect(codeOf(() => act(asked.state, P1, "puzzle:quit", { runId: "z2" }))).toBe("ALREADY_ASKED");
    // The watcher hears it too; it's their run.
    expect(sent(asked.facts, P2, paused)).toHaveLength(1);
    const refused = act(asked.state, W, "puzzle:control", { runId: "z2", action: "stay" });
    expect(refused.facts[0]).toMatchObject({ cause: "refused", run: { quit: "refused", result: null } });
    const again = act(refused.state, P1, "puzzle:quit", { runId: "z2" }).state;
    const stress = again.characters.find((c) => c.id === "c1")!.stress.current;
    const gone = act(again, W, "puzzle:control", { runId: "z2", action: "quit" });
    expect(gone.facts.map((f) => f.t)).toEqual(["puzzle:run"]);
    expect(runOf(gone.state)).toMatchObject({ result: "abandoned", quit: null });
    expect(gone.state.characters.find((c) => c.id === "c1")!.stress.current).toBe(stress);
    // An end of any other kind takes a waiting GIVE UP with it.
    expect(runOf(act(again, W, "puzzle:control", { runId: "z2", action: "fail" }).state)).toMatchObject({ result: "failed", quit: null });
  });
});
