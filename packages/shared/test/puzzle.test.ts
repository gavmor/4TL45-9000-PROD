import { describe, expect, it } from "vitest";
import type { TPuzzleRun, TRoomState } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { puzzleClock as clockOf } from "../src/puzzle-intents.js";
import { visibleFactFor, visibleHistoryFor, visibleStateFor } from "../src/visibility.js";
import { apply, baseState, codeOf, scripted } from "./fixtures.js";

// Issue #13 (PUZ-01…08): KEYPAD (phase 1), PASSWORD, WIRES and the clue card (phase 2). p1 and p2 are the crew (fixtures); a third seat, p3, stays out of every run.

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
/** What one viewer's sockets get of these facts, judged as the gateway does. */
const sent = (facts: Fact[], who: Who, before: TRoomState) => {
  let s = before;
  return facts.flatMap((f) => {
    const after = apply(s, f);
    const out = visibleFactFor(f, who, after, s);
    s = after;
    return out;
  });
};
const KEYPAD = { name: "VAULT", type: "keypad", keypad: { code: "4719", length: 4, feedback: "inPlace" }, attempts: 3, lockout: "fail", timeMs: 60_000, hints: 2 };
const MAP: Fact = { t: "map:set", map: { id: "m", name: "DECK", width: 512, height: 512, tileSize: 256, tiles: [], pxPerCell: 32, metersPerCell: 1, bands: { adjacent: 1, close: 10, long: 100 } } };

/** A room with p3 seated, a KEYPAD in the library (z1) and a run of it armed for p1, p2 watching. */
function armed(over: Record<string, unknown> = {}) {
  ids = 0;
  now = 1000;
  const s0 = baseState([{ t: "seat:joined", seat: { id: "p3", displayName: "THREE", role: "player", connected: true, characterId: null } }]);
  const lib = act(s0, W, "puzzle:save", { ...KEYPAD, ...over }).state;
  const arm = act(lib, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p1", watcherSeatIds: ["p2", "p1"] });
  return { lib, ...arm, run: () => arm.state.puzzleRuns[0]! };
}
const runOf = (s: TRoomState): TPuzzleRun => s.puzzleRuns[0]!;
/** The server's clock tick at `at`, as the gateway runs it (actor none). */
const puzzleClock = (s: TRoomState, at: number, rng = scripted()) => clockOf({ state: s, seatId: "", role: "warden", rng, newId: () => `c${++ids}`, now: at, pack: null });
const ALL = [P1, P2, P3];

describe("puzzles: library and ARM (PUZ-01, PUZ-04)", () => {
  it("the Warden saves, edits and deletes templates; a player can't; a bad one is refused", () => {
    const { lib } = armed();
    expect(lib.puzzles).toEqual([{ id: "z1", ...KEYPAD, clue: null }]);
    expect(act(lib, W, "puzzle:save", { ...KEYPAD, id: "z1", name: "VAULT B" }).state.puzzles[0]!.name).toBe("VAULT B");
    expect(act(lib, W, "puzzle:delete", { puzzleId: "z1" }).state.puzzles).toEqual([]);
    expect(codeOf(() => act(lib, P1, "puzzle:save", KEYPAD))).toBe("FORBIDDEN");
    expect(codeOf(() => act(lib, W, "puzzle:save", { ...KEYPAD, id: "nope" }))).toBe("NO_SUCH_PUZZLE");
    expect(codeOf(() => act(lib, W, "puzzle:save", { ...KEYPAD, keypad: { ...KEYPAD.keypad, code: "12ab" } }))).toBe("ZodError");
    expect(codeOf(() => act(lib, W, "puzzle:save", { ...KEYPAD, type: "sudoku" }))).toBe("ZodError");
    expect(codeOf(() => act(lib, W, "puzzle:save", { ...KEYPAD, attempts: 21 }))).toBe("ZodError");
  });

  it("ARM copies the template for one solver and their watchers; a busy solver, an unknown seat or a full room is refused", () => {
    const { lib, state, facts } = armed();
    expect(facts).toEqual([{ t: "puzzle:run", cause: "armed", run: expect.objectContaining({ id: "z2", solverSeatId: "p1", watcherSeatIds: ["p2"], secret: { code: "4719" }, attempts: 3, clock: { endsAt: 61_000, remainingMs: 60_000, durationMs: 60_000 } }) }]);
    // The template never changes; a run keeps its copy when the template goes.
    expect(act(state, W, "puzzle:delete", { puzzleId: "z1" }).state.puzzleRuns).toHaveLength(1);
    expect(codeOf(() => act(state, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p1" }))).toBe("SOLVER_BUSY");
    expect(codeOf(() => act(lib, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "w" }))).toBe("NO_SUCH_SEAT");
    expect(codeOf(() => act(lib, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p1", watcherSeatIds: ["ghost"] }))).toBe("NO_SUCH_SEAT");
    expect(codeOf(() => act(lib, P1, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p1" }))).toBe("FORBIDDEN");
    // This run's own tries, clock and hints, and a random code drawn by the server's dice.
    const own = act(lib, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p2", attempts: null, timeMs: null, hints: 0, random: true }, scripted(0, 0, 7, 3));
    expect(runOf(own.state)).toMatchObject({ secret: { code: "0073" }, attempts: null, clock: null, hintsLeft: 0 });
    let full = lib;
    for (const seat of ["p1", "p2", "p3"]) full = act(full, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: seat }).state;
    full = { ...full, puzzleRuns: [...full.puzzleRuns, { ...runOf(full), id: "x", solverSeatId: "elsewhere" }] };
    expect(codeOf(() => act({ ...full, seats: [...full.seats, { ...full.seats[1]!, id: "p4" }] }, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p4" }))).toBe("TOO_MANY_RUNS");
  });
});

describe("puzzles: KEYPAD moves (PUZ-02, PUZ-03)", () => {
  it("only the solver moves; each try says how many digits are in place; the right code solves it", () => {
    const { state } = armed();
    const wrong = act(state, P1, "puzzle:move", { runId: "z2", input: "4710" });
    expect(runOf(wrong.state)).toMatchObject({ used: 1, moves: [{ input: "4710", ok: false, inPlace: 3 }], result: null });
    expect(codeOf(() => act(state, P2, "puzzle:move", { runId: "z2", input: "4719" }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(state, P3, "puzzle:move", { runId: "z2", input: "4719" }))).toBe("NO_SUCH_RUN");
    expect(codeOf(() => act(state, W, "puzzle:move", { runId: "z2", input: "4719" }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(state, P1, "puzzle:move", { runId: "z2", input: "471" }))).toBe("BAD_MOVE");
    const right = act(wrong.state, P1, "puzzle:move", { runId: "z2", input: "4719" });
    expect(right.facts).toEqual([{ t: "puzzle:run", cause: "ended", run: expect.objectContaining({ result: "solved", endedAt: 1000 }) }]);
    expect(codeOf(() => act(right.state, P1, "puzzle:move", { runId: "z2", input: "4719" }))).toBe("ENDED");
  });

  it("out of tries it fails, or locks for a while and gives the tries back; feedback off says nothing", () => {
    let s = armed().state;
    for (const input of ["0000", "1111", "2222"]) s = act(s, P1, "puzzle:move", { runId: "z2", input }).state;
    expect(runOf(s).result).toBe("failed");
    let l = armed({ lockout: 30, keypad: { code: "4719", length: 4, feedback: "none" } }).state;
    for (const input of ["0000", "1111", "2222"]) l = act(l, P1, "puzzle:move", { runId: "z2", input }).state;
    expect(runOf(l)).toMatchObject({ result: null, used: 0, lockedUntil: 31_000 });
    expect(runOf(l).moves.map((m) => m.inPlace)).toEqual([null, null, null]);
    expect(codeOf(() => act(l, P1, "puzzle:move", { runId: "z2", input: "4719" }))).toBe("LOCKED");
    now = 31_000;
    expect(runOf(act(l, P1, "puzzle:move", { runId: "z2", input: "4719" }).state).result).toBe("solved");
  });
});

describe("puzzles: the Warden's controls and the clock (PUZ-06, PUZ-08)", () => {
  it("HINT shows a digit; ±TIME, PAUSE and RESUME move the clock; FORCE OPEN, FORCE FAIL and CLOSE end it", () => {
    const { state } = armed();
    const h = act(state, W, "puzzle:control", { runId: "z2", action: "hint" }).state;
    expect(runOf(h)).toMatchObject({ hintsLeft: 1, revealed: [{ at: 0, digit: "4" }] });
    const h2 = act(h, W, "puzzle:control", { runId: "z2", action: "hint" }).state;
    expect(codeOf(() => act(h2, W, "puzzle:control", { runId: "z2", action: "hint" }))).toBe("NO_HINTS");
    now = 11_000;
    const paused = act(state, W, "puzzle:control", { runId: "z2", action: "pause" }).state;
    expect(runOf(paused)).toMatchObject({ paused: true, clock: { remainingMs: 50_000 } });
    expect(codeOf(() => act(paused, P1, "puzzle:move", { runId: "z2", input: "4719" }))).toBe("PAUSED");
    now = 100_000;
    const resumed = act(paused, W, "puzzle:control", { runId: "z2", action: "resume" }).state;
    expect(runOf(resumed).clock).toMatchObject({ endsAt: 150_000, remainingMs: 50_000 });
    expect(runOf(act(resumed, W, "puzzle:control", { runId: "z2", action: "time", byMs: -20_000 }).state).clock!.endsAt).toBe(130_000);
    expect(runOf(act(resumed, W, "puzzle:control", { runId: "z2", action: "open" }).state).result).toBe("solved");
    expect(runOf(act(resumed, W, "puzzle:control", { runId: "z2", action: "fail" }).state).result).toBe("failed");
    const closed = act(resumed, W, "puzzle:control", { runId: "z2", action: "close" });
    expect(closed.facts).toEqual([{ t: "puzzle:removed", runId: "z2" }]);
    expect(codeOf(() => act(resumed, P1, "puzzle:control", { runId: "z2", action: "open" }))).toBe("FORBIDDEN");
  });

  it("the clock stops while the solver is offline, goes on when they're back, and ends the run at 0:00", () => {
    const { state } = armed();
    expect(puzzleClock(state, 2000)).toEqual([]);
    const off = apply(state, { t: "seat:connection", seatId: "p1", connected: false });
    const [stop] = puzzleClock(off, 21_000);
    expect(stop).toMatchObject({ cause: "clock", run: { offline: true, clock: { remainingMs: 40_000 } } });
    const s = apply(apply(off, stop!), { t: "seat:connection", seatId: "p1", connected: true });
    expect(puzzleClock(apply(off, stop!), 500_000)).toEqual([]);
    const [back] = puzzleClock(s, 500_000);
    expect(back).toMatchObject({ run: { offline: false, clock: { endsAt: 540_000 } } });
    const [out] = puzzleClock(apply(s, back!), 540_000);
    expect(out).toMatchObject({ cause: "ended", run: { result: "timeout" } });
    now = 540_000;
    expect(codeOf(() => act(apply(s, back!), P1, "puzzle:move", { runId: "z2", input: "4719" }))).toBe("TIME_UP");
  });
});

describe("puzzles: the answer never reaches a phone (PUZ-02, PUZ-04)", () => {
  it("no template, no code, no run for a non-participant, live or in a resync", () => {
    const { lib, state, facts } = armed();
    const hinted = act(state, W, "puzzle:control", { runId: "z2", action: "hint" });
    const moved = act(hinted.state, P1, "puzzle:move", { runId: "z2", input: "4710" });
    const everything = [...facts, ...hinted.facts, ...moved.facts];
    for (const who of ALL) {
      const live = JSON.stringify([sent(act(baseState(), W, "puzzle:save", KEYPAD).facts, who, baseState()), sent(everything, who, lib)]);
      const sync = JSON.stringify(visibleStateFor(moved.state, who));
      const history = JSON.stringify(everything.flatMap((f) => visibleHistoryFor(f, who, moved.state)));
      // The hint's digit is the solver's to see; the code's other digits never are.
      for (const wire of [live, sync, history]) {
        expect(wire).not.toContain("4719");
        expect(wire).not.toContain('"secret":{');
        expect(wire).not.toContain('"keypad":{');
      }
    }
    // The solver and the watcher have the run, without its answer; p3 never learns it exists.
    expect(visibleStateFor(moved.state, P1).puzzleRuns).toEqual([{ ...runOf(moved.state), secret: null, clueSeatIds: [], clue: null }]);
    expect(visibleStateFor(moved.state, P2).puzzleRuns).toHaveLength(1);
    expect(visibleStateFor(moved.state, P3).puzzleRuns).toEqual([]);
    expect(sent(everything, P3, lib)).toEqual([]);
    expect(everything.flatMap((f) => visibleHistoryFor(f, P3, moved.state))).toEqual([]);
    expect(visibleStateFor(moved.state, P1).puzzles).toEqual([]);
    expect(sent(act(moved.state, W, "puzzle:control", { runId: "z2", action: "close" }).facts, P3, moved.state)).toEqual([]);
    expect(sent(act(moved.state, W, "puzzle:control", { runId: "z2", action: "close" }).facts, P2, moved.state)).toEqual([{ t: "puzzle:removed", runId: "z2" }]);
  });
});

describe("puzzles: ACCESS from the map (PUZ-05)", () => {
  /** A locker on the map linked to the KEYPAD, and a hidden one linked too. */
  function linked() {
    const { lib } = armed();
    let s = apply(lib, MAP);
    s = act(s, W, "token:place", { kind: "prop", label: "LOCKER", icon: "obj.locker", x: 10, y: 10, puzzleId: "z1" }).state;
    s = act(s, W, "token:place", { kind: "prop", label: "SAFE", x: 20, y: 20, hidden: true, puzzleId: "z1" }).state;
    return s;
  }
  it("a player sees a lock on the token, never the puzzle; the link is the Warden's; a non-prop or unknown puzzle is refused", () => {
    const s = linked();
    const [locker] = visibleStateFor(s, P1).tokens;
    expect(locker).toMatchObject({ label: "LOCKER", access: true });
    expect(JSON.stringify(visibleStateFor(s, P1).tokens)).not.toContain("z1");
    expect(visibleStateFor(s, W).tokens[0]).toMatchObject({ puzzleId: "z1" });
    expect(codeOf(() => act(s, W, "token:place", { kind: "crew", label: "X", x: 1, y: 1, puzzleId: "z1" }))).toBe("NO_SUCH_PUZZLE");
    expect(codeOf(() => act(s, W, "token:place", { kind: "npc", label: "X", x: 1, y: 1, puzzleId: "z1" }))).toBe("NO_SUCH_PUZZLE");
    // Any other token can have one: a monster (a turret to hack) shows the lock and takes ACCESS.
    const turret = act(s, W, "token:place", { kind: "monster", label: "TURRET", x: 30, y: 30, puzzleId: "z1" }).state;
    expect(visibleStateFor(turret, P1).tokens.find((k) => k.label === "TURRET")).toMatchObject({ access: true });
    expect(act(turret, P1, "puzzle:access", { tokenId: "z5" }).facts).toHaveLength(1);
    // A kind changed to one that can't have it keeps no link.
    expect(codeOf(() => act(turret, W, "token:update", { tokenId: "z5", kind: "npc" }))).toBe("NO_SUCH_PUZZLE");
    expect(codeOf(() => act(s, W, "token:update", { tokenId: "z3", puzzleId: "nope" }))).toBe("NO_SUCH_PUZZLE");
    // Unlinked: the lock leaves the phone as the whole token; deleted, the puzzle takes its locks with it.
    const off = act(s, W, "token:update", { tokenId: "z3", puzzleId: null });
    expect(sent(off.facts, P1, s)).toEqual([{ t: "token:placed", token: expect.not.objectContaining({ access: true }) }]);
    const gone = act(s, W, "puzzle:delete", { puzzleId: "z1" });
    expect(sent(gone.facts, P1, s)).toEqual([{ t: "token:placed", token: expect.not.objectContaining({ access: true }) }]);
    expect(visibleStateFor(gone.state, P1).tokens[0]!.access).toBeUndefined();
  });

  it("ACCESS asks the Warden; ARM answers it with the asker solving, DENY says no; only the asker hears either", () => {
    const s = linked();
    const ask = act(s, P1, "puzzle:access", { tokenId: "z3" });
    expect(ask.facts).toEqual([{ t: "puzzle:requested", request: { id: "z5", seatId: "p1", tokenId: "z3", ts: 1000 } }]);
    expect(sent(ask.facts, P2, s)).toEqual([]);
    expect(sent(ask.facts, P1, s)).toEqual(ask.facts);
    expect(codeOf(() => act(ask.state, P1, "puzzle:access", { tokenId: "z3" }))).toBe("ALREADY_ASKED");
    // A hidden token, or one without a puzzle, is no lock.
    expect(codeOf(() => act(s, P2, "puzzle:access", { tokenId: "z4" }))).toBe("NO_SUCH_TOKEN");
    expect(codeOf(() => act(s, W, "puzzle:access", { tokenId: "z3" }))).toBe("FORBIDDEN");
    const arm = act(ask.state, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p1", requestId: "z5" });
    expect(arm.facts[1]).toEqual({ t: "puzzle:answered", requestId: "z5", armed: true });
    expect(arm.state.puzzleRequests).toEqual([]);
    // The run lands before the answer: a phone between the two must never read the request as denied.
    expect(sent(arm.facts, P1, ask.state).map((f) => f.t)).toEqual(["puzzle:run", "puzzle:answered"]);
    // Armed for someone else: to the asker, a denial, and no run of theirs.
    const other = act(ask.state, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p2", requestId: "z5" });
    expect(sent(other.facts, P1, ask.state)).toEqual([{ t: "puzzle:answered", requestId: "z5", armed: false }]);
    const deny = act(ask.state, W, "puzzle:deny", { requestId: "z5" });
    expect(sent(deny.facts, P1, ask.state)).toEqual([{ t: "puzzle:answered", requestId: "z5", armed: false }]);
    expect(sent(deny.facts, P2, ask.state)).toEqual([]);
    expect(ask.facts.flatMap((f) => visibleHistoryFor(f, P1, deny.state))).toEqual([]);
  });
});

const PASSWORD = { name: "TERMINAL", type: "password", password: { words: ["ORBIT", "PLANT", "CRANE", "GHOST", "VAULT", "SPINE"], password: "CRANE" }, attempts: 4, lockout: "fail", timeMs: null, hints: 3 };
const WIRES = { name: "CHARGE", type: "wires", wires: { wires: ["red", "blue", "yellow", "red"], cut: [2, 0], ordered: true, wrong: "try" }, attempts: 2, lockout: "fail", timeMs: 60_000, hints: 1 };

describe("puzzles: PASSWORD (PUZ-03)", () => {
  it("a word on screen, as long as the password; each guess says how many letters are in place; out of tries it fails", () => {
    const { state } = armed(PASSWORD);
    expect(runOf(state)).toMatchObject({ type: "password", view: { length: 5, words: PASSWORD.password.words }, secret: { code: "CRANE" }, struck: [] });
    const g = act(state, P1, "puzzle:move", { runId: "z2", input: "PLANT" });
    expect(runOf(g.state).moves).toEqual([{ ts: 1000, input: "PLANT", ok: false, inPlace: 2 }]);
    expect(codeOf(() => act(state, P1, "puzzle:move", { runId: "z2", input: "BLAST" }))).toBe("BAD_MOVE");
    expect(runOf(act(g.state, P1, "puzzle:move", { runId: "z2", input: "CRANE" }).state).result).toBe("solved");
    let s = state;
    for (const input of ["ORBIT", "PLANT", "GHOST", "VAULT"]) s = act(s, P1, "puzzle:move", { runId: "z2", input }).state;
    expect(runOf(s).result).toBe("failed");
  });

  it("HINT strikes a wrong word never guessed; a struck word can't be tried; RANDOM draws the password; a bad list is refused", () => {
    const { state } = armed(PASSWORD);
    const g = act(state, P1, "puzzle:move", { runId: "z2", input: "ORBIT" }).state;
    // The duds left are PLANT, GHOST, VAULT, SPINE (1, 3, 4, 5); the dice pick the second of them.
    const h = act(g, W, "puzzle:control", { runId: "z2", action: "hint" }, scripted(1)).state;
    expect(runOf(h)).toMatchObject({ struck: [3], hintsLeft: 2 });
    expect(codeOf(() => act(h, P1, "puzzle:move", { runId: "z2", input: "GHOST" }))).toBe("BAD_MOVE");
    let all = h;
    for (const pick of [0, 0]) all = act(all, W, "puzzle:control", { runId: "z2", action: "hint" }, scripted(pick)).state;
    expect(runOf(all).struck).toEqual([3, 1, 4]);
    const { lib } = armed(PASSWORD);
    expect(runOf(act(lib, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p2", random: true }, scripted(5)).state).secret).toEqual({ code: "SPINE" });
    const pw = (password: object) => () => act(lib, W, "puzzle:save", { ...PASSWORD, password: { ...PASSWORD.password, ...password } });
    expect(codeOf(pw({ words: ["ORBIT", "PLANT", "CRANE", "GHOST", "VAULT", "SPINES"] }))).toBe("BAD_PUZZLE");
    expect(codeOf(pw({ words: ["ORBIT", "ORBIT", "CRANE", "GHOST", "VAULT", "SPINE"] }))).toBe("BAD_PUZZLE");
    expect(codeOf(pw({ password: "BLAST" }))).toBe("BAD_PUZZLE");
    expect(codeOf(pw({ words: ["orbit", "PLANT", "CRANE", "GHOST", "VAULT", "SPINE"] }))).toBe("ZodError");
    // Spanish words count by letter, accents and Ñ included.
    expect(pw({ words: ["ÑANDÚ", "PLANT", "CRANE", "GHOST", "VAULT", "SPINE"], password: null })().state.puzzles).toHaveLength(2);
  });
});

describe("puzzles: WIRES (PUZ-03)", () => {
  it("in order: the right wires solve it; a wrong cut stays cut and costs a try; HINT names the next wire", () => {
    const { state } = armed(WIRES);
    expect(runOf(state)).toMatchObject({ view: { length: 4, wires: WIRES.wires.wires, wrong: "try" }, secret: { code: "20", ordered: true }, attempts: 2 });
    const h = act(state, W, "puzzle:control", { runId: "z2", action: "hint" }).state;
    expect(runOf(h).revealed).toEqual([{ at: 0, digit: "2" }]);
    // Wire 0 is one to cut, but not yet: a wrong cut, and it stays cut.
    const early = act(state, P1, "puzzle:move", { runId: "z2", input: "0" }).state;
    expect(runOf(early)).toMatchObject({ used: 1, moves: [{ input: "0", ok: false, inPlace: null }], result: null });
    expect(codeOf(() => act(early, P1, "puzzle:move", { runId: "z2", input: "0" }))).toBe("BAD_MOVE");
    expect(codeOf(() => act(early, P1, "puzzle:move", { runId: "z2", input: "4" }))).toBe("BAD_MOVE");
    // Then wire 2: wire 0 is already cut, so that's every wire to cut.
    expect(runOf(act(early, P1, "puzzle:move", { runId: "z2", input: "2" }).state).result).toBe("solved");
    const right = act(act(state, P1, "puzzle:move", { runId: "z2", input: "2" }).state, P1, "puzzle:move", { runId: "z2", input: "0" }).state;
    expect(runOf(right)).toMatchObject({ result: "solved", used: 0 });
    let out = act(state, P1, "puzzle:move", { runId: "z2", input: "1" }).state;
    out = act(out, P1, "puzzle:move", { runId: "z2", input: "3" }).state;
    expect(runOf(out).result).toBe("failed");
  });

  it("a wrong cut fails it, or takes seconds off the clock (to a TIME UP at 0:00); any order when it doesn't count", () => {
    const fail = armed({ ...WIRES, wires: { ...WIRES.wires, wrong: "fail" } }).state;
    expect(runOf(fail).attempts).toBeNull();
    expect(runOf(act(fail, P1, "puzzle:move", { runId: "z2", input: "3" }).state).result).toBe("failed");
    const timed = armed({ ...WIRES, wires: { ...WIRES.wires, wrong: 45 } }).state;
    const one = act(timed, P1, "puzzle:move", { runId: "z2", input: "3" }).state;
    expect(runOf(one)).toMatchObject({ result: null, clock: { endsAt: 16_000, remainingMs: 15_000 } });
    expect(runOf(act(one, P1, "puzzle:move", { runId: "z2", input: "1" }).state).result).toBe("timeout");
    const any = armed({ ...WIRES, wires: { ...WIRES.wires, ordered: false } }).state;
    expect(runOf(act(act(any, P1, "puzzle:move", { runId: "z2", input: "0" }).state, P1, "puzzle:move", { runId: "z2", input: "2" }).state).result).toBe("solved");
    const { lib } = armed(WIRES);
    expect(codeOf(() => act(lib, W, "puzzle:save", { ...WIRES, wires: { ...WIRES.wires, cut: [4] } }))).toBe("BAD_PUZZLE");
    expect(codeOf(() => act(lib, W, "puzzle:save", { ...WIRES, wires: { ...WIRES.wires, cut: [1, 1] } }))).toBe("BAD_PUZZLE");
    expect(codeOf(() => act(lib, W, "puzzle:save", { ...WIRES, wires: undefined }))).toBe("BAD_PUZZLE");
  });
});

describe("puzzles: the clue card (PUZ-07)", () => {
  it("reaches its holders alone, with this run's answer when asked; a holder who doesn't play gets the card, not the moves", () => {
    const { lib: plainLib } = armed();
    const IMAGE = { kind: "image", name: "clue.png", alt: "A note", url: `/uploads/${plainLib.room.id}/00000000-0000-4000-8000-000000000000.mail.png`, bytes: 10 };
    const lib = act(plainLib, W, "puzzle:save", { ...KEYPAD, id: "z1", clue: { text: "Under the desk.", image: IMAGE, answer: true } }).state;
    const arm = act(lib, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p1", watcherSeatIds: ["p2"], clueSeatIds: ["p3"], random: true }, scripted(1, 2, 3, 4));
    const run = runOf(arm.state);
    expect(run).toMatchObject({ clueSeatIds: ["p3"], clue: { text: "Under the desk.", image: IMAGE, answer: "1234" } });
    const moved = act(arm.state, P1, "puzzle:move", { runId: run.id, input: "0000" });
    const [holder] = visibleStateFor(moved.state, P3).puzzleRuns;
    expect(holder).toMatchObject({ clue: run.clue, clueSeatIds: [], secret: null, moves: [], view: { length: 4, feedback: "inPlace" } });
    expect(sent([...arm.facts, ...moved.facts], P3, lib).map((f) => f.t)).toEqual(["puzzle:run", "puzzle:run"]);
    for (const who of [P1, P2]) {
      const wire = JSON.stringify([visibleStateFor(moved.state, who), sent([...arm.facts, ...moved.facts], who, lib), arm.facts.flatMap((f) => visibleHistoryFor(f, who, moved.state))]);
      expect(wire).not.toContain("Under the desk");
      expect(wire).not.toContain("1234");
      expect(wire).not.toContain('"clueSeatIds":["p3"]');
    }
    // No answer on the card unless asked; a picture not of this room's uploads is refused.
    const plain = act(act(plainLib, W, "puzzle:save", { ...KEYPAD, id: "z1", clue: { text: "x", image: null, answer: false } }).state, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p1", clueSeatIds: ["p2"] });
    expect(runOf(plain.state).clue).toEqual({ text: "x", image: null, answer: null });
    expect(codeOf(() => act(lib, W, "puzzle:save", { ...KEYPAD, clue: { text: "", image: { ...IMAGE, url: "https://evil.example/x.png" }, answer: false } }))).toBe("BAD_PUZZLE");
    expect(codeOf(() => act(lib, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p1", clueSeatIds: ["w"] }))).toBe("NO_SUCH_SEAT");
    // A replayed move gives a holder who doesn't play no moves.
    expect(moved.facts.flatMap((f) => visibleHistoryFor(f, P3, moved.state))).toEqual([{ t: "puzzle:run", cause: "move", run: expect.objectContaining({ moves: [], secret: null }) }]);
  });

  it("PASSWORD and WIRES: no answer on any phone, live, in a sync or replayed; a solver who holds the card has it there alone", () => {
    for (const template of [PASSWORD, WIRES]) {
      const { lib } = armed();
      const saved = act(lib, W, "puzzle:save", { ...template, id: "z1" }).state;
      const arm = act(saved, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p1", watcherSeatIds: ["p2"] }, scripted(0));
      const runId = runOf(arm.state).id;
      const hint = act(arm.state, W, "puzzle:control", { runId, action: "hint" }, scripted(0));
      const move = act(hint.state, P1, "puzzle:move", { runId, input: template === PASSWORD ? "PLANT" : "3" });
      const all = [...arm.facts, ...hint.facts, ...move.facts];
      for (const who of ALL) {
        const wire = JSON.stringify([visibleStateFor(move.state, who), sent(all, who, saved), all.flatMap((f) => visibleHistoryFor(f, who, move.state))]);
        expect(wire).not.toContain('"secret":{');
        expect(wire).not.toContain('"ordered"');
        expect(wire).not.toContain('"cut":');
        expect(wire).not.toContain('"password":{');
      }
      expect(sent(all, P3, saved)).toEqual([]);
    }
    const both = act(armed({ ...PASSWORD, clue: { text: "", image: null, answer: true } }).lib, W, "puzzle:arm", { puzzleId: "z1", solverSeatId: "p2", clueSeatIds: ["p2"] });
    expect(visibleStateFor(both.state, P2).puzzleRuns[0]).toMatchObject({ secret: null, clue: { answer: "CRANE" }, clueSeatIds: [] });
  });
});
