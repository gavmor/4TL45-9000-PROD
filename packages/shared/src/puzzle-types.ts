import { LIMITS, type TPuzzle, type TPuzzleRun, type TRoomState } from "./entities.js";
import { ownUpload } from "./comms-intents.js";
import type { Rng } from "./rules/dice.js";
import { IntentError } from "./intent-error.js";

// The types of puzzle (issue #13, PUZ-03): for each, how a template is checked when saved (`settled`), what a run of it
// looks like and its answer (`deal`), what a HINT gives (`hinted`) and how a try is judged (`judged`). The run's clock
// and its tries are shared by every type. Everything here is pure; puzzle-intents.ts is who may do what.

const PUZ = LIMITS.puzzle;
type Run = TPuzzleRun;
type Dial = NonNullable<TPuzzle["dials"]>["dials"][number];

const running = (r: Run) => r.result === null && !r.paused && !r.offline;
/** What a run's clock has left at `now`. */
export const clockLeft = (r: Run, now: number) => (!r.clock ? null : running(r) ? Math.max(0, r.clock.endsAt - now) : r.clock.remainingMs);
/** The run with `patch`, its clock stopped or started to match: stopped holds what was left, started counts from now. */
export function step(r: Run, patch: Partial<Run>, now: number): Run {
  const next = { ...r, ...patch };
  if (!r.clock) return next;
  const left = clockLeft(r, now)!;
  return { ...next, clock: { ...r.clock, remainingMs: left, endsAt: now + left } };
}
/** The run ended; a GIVE UP still waiting goes with it. */
export const end = (r: Run, result: NonNullable<Run["result"]>, now: number) => step(r, { result, endedAt: now, ...(r.quit ? { quit: null } : {}) }, now);
/** What waits for the Warden's word: each ACCESS asked and each GIVE UP (the console's badges). */
export const asks = (s: TRoomState) => s.puzzleRequests.length + s.puzzleRuns.filter((r) => r.result === null && r.quit === "asked").length;
/** The clock moved by `byMs` (more time, or less), between 0:00 and 99:59; at 0:00 the run is out of time. */
export function shifted(r: Run, byMs: number, now: number): Run {
  if (!r.clock) return r;
  const left = Math.max(0, Math.min(PUZ.timeMs, clockLeft(r, now)! + byMs));
  const next = { ...r, clock: { ...r.clock, remainingMs: left, endsAt: now + left } };
  return left === 0 && r.result === null ? end(next, "timeout", now) : next;
}

/** A try that counts: solved, another, or out of tries: FAIL, or locked a while with the tries back. */
export function tried(r: Run, ok: boolean, now: number): Run {
  const used = r.used + 1;
  if (ok) return end({ ...r, used }, "solved", now);
  if (r.attempts === null || used < r.attempts) return { ...r, used, lockedUntil: null };
  if (r.lockout === "fail") return end({ ...r, used }, "failed", now);
  return { ...r, used: 0, lockedUntil: now + r.lockout * 1000 };
}

/** WIRES: the places cut so far, in order (every move is one cut, and a run has at most six). */
export const wiresCut = (r: Run) => r.moves.map((m) => Number(m.input));

/** DIALS: how close a dial is, in words: SET within its tolerance, then HOT, WARM and COLD further off. */
export function bandOf(value: number, d: Dial) {
  const off = Math.abs(value - d.target) - d.tolerance;
  return off <= 0 ? ("set" as const) : off <= 8 ? ("hot" as const) : off <= 20 ? ("warm" as const) : ("cold" as const);
}
const turnedTo = (values: number[], dials: Dial[]) => values.map((value, i) => ({ value, band: bandOf(value, dials[i]!) }));

/** A template as saved: its type's settings alone, each checked as a whole. */
export function settled({ keypad, password, wires, dials, clue, ...p }: Omit<TPuzzle, "id">, roomId: string): Omit<TPuzzle, "id"> {
  const bad = () => new IntentError("BAD_PUZZLE");
  if (clue?.image && (clue.image.kind !== "image" || !ownUpload(roomId, clue.image))) throw bad();
  const base = { ...p, clue: clue ?? null };
  switch (p.type) {
    case "keypad":
      if (!keypad) throw bad();
      return { ...base, keypad: keypad.code ? { ...keypad, length: keypad.code.length } : keypad };
    case "password": {
      const len = password && [...password.words[0]!].length;
      if (!password || new Set(password.words).size !== password.words.length || password.words.some((w) => [...w].length !== len)) throw bad();
      if (password.password !== null && !password.words.includes(password.password)) throw bad();
      return { ...base, password };
    }
    case "wires":
      if (!wires || new Set(wires.cut).size !== wires.cut.length || wires.cut.some((i) => i >= wires.wires.length)) throw bad();
      return { ...base, wires };
    case "dials":
      if (!dials) throw bad();
      return { ...base, dials };
  }
}

/** What a run of `p` looks like and its answer; `fresh` draws a new random answer where the type has one. */
export function deal(p: TPuzzle, fresh: boolean, rng: Rng): Pick<Run, "view" | "secret" | "turned"> {
  if (p.type === "password") {
    const { words, password } = p.password!;
    const code = password && !fresh ? password : words[rng(words.length)]!;
    return { view: { length: [...code].length, feedback: "inPlace", words }, secret: { code } };
  }
  if (p.type === "wires") {
    const w = p.wires!;
    return { view: { length: w.wires.length, feedback: "none", wires: w.wires, wrong: w.wrong }, secret: { code: w.cut.join(""), ordered: w.ordered } };
  }
  if (p.type === "dials") {
    const { dials } = p.dials!;
    // Every dial starts at 50; its band is the server's to say, as after any turn.
    return { view: { length: dials.length, feedback: "inPlace" }, secret: { code: dials.map((d) => d.target).join(" · "), dials }, turned: turnedTo(dials.map(() => 50), dials) };
  }
  const k = p.keypad!;
  // A random code is the server's dice (CSPRNG), drawn for this run only.
  const length = k.code?.length ?? k.length;
  const code = k.code && !fresh ? k.code : Array.from({ length }, () => String(rng(10))).join("");
  return { view: { length, feedback: k.feedback }, secret: { code } };
}

/**
 * A HINT's run, or null with none left to give: PASSWORD strikes a wrong word; KEYPAD shows a digit; WIRES the next
 * wire; DIALS sets a dial on its target.
 */
export function hinted(r: Run, rng: Rng): Run | null {
  const code = r.secret!.code;
  if (r.type === "password") {
    const struck = r.struck ?? [];
    const duds = r.view.words!.flatMap((w, i) => (w !== code && !struck.includes(i) && !r.moves.some((m) => m.input === w) ? [i] : []));
    return duds.length ? { ...r, struck: [...struck, duds[rng(duds.length)]!] } : null;
  }
  if (r.type === "dials") {
    const dials = r.secret!.dials!;
    const at = dials.findIndex((_, i) => !r.revealed.some((x) => x.at === i));
    if (at < 0) return null;
    const target = dials[at]!.target;
    return { ...r, revealed: [...r.revealed, { at, digit: String(target) }], turned: r.turned?.map((t, i) => (i === at ? { value: target, band: "set" as const } : t)) };
  }
  const cut = r.type === "wires" ? wiresCut(r) : [];
  const at = [...code].findIndex((d, i) => !r.revealed.some((x) => x.at === i) && !cut.includes(Number(d)));
  return at < 0 ? null : { ...r, revealed: [...r.revealed, { at, digit: code[at]! }] };
}

/**
 * DIALS: a dial turned and let go, free of tries (PUZ-03, Andrés 2026-11-20): only its band comes back, and the device
 * locks for 30 s so the solver can't sweep a dial until it says SET (Andrés 2026-11-22).
 */
export function felt(r: Run, dial: number, value: number, now: number): Run {
  const dials = r.secret!.dials!;
  if (dial >= dials.length) throw new IntentError("BAD_MOVE");
  return { ...r, lockedUntil: now + PUZ.settleMs, turned: (r.turned ?? []).map((t, i) => (i === dial ? { value, band: bandOf(value, dials[i]!) } : t)) };
}

/** The solver's try, judged: the run after it (BAD_MOVE when the try doesn't fit the puzzle). */
export function judged(r: Run, input: string, now: number): Run {
  const code = r.secret!.code;
  const moved = (ok: boolean, inPlace: number | null): Run => ({ ...r, moves: [...r.moves, { ts: now, input, ok, inPlace }].slice(-PUZ.moves) });
  if (r.type === "wires") {
    // A wire not cut yet; right if it's one to cut (the next of them, when the order counts). A wrong one stays cut.
    const at = Number(input);
    const cut = wiresCut(r);
    if (!/^\d$/.test(input) || at >= r.view.length || cut.includes(at)) throw new IntentError("BAD_MOVE");
    const left = [...code].map(Number).filter((i) => !cut.includes(i));
    const ok = r.secret!.ordered ? left[0] === at : left.includes(at);
    const next = moved(ok, null);
    if (ok) return left.length === 1 ? end(next, "solved", now) : next;
    const wrong = r.view.wrong;
    if (wrong === "fail") return end(next, "failed", now);
    if (wrong === "try" || wrong === undefined) return tried(next, false, now);
    // Seconds off the clock; with none (taken off at ARM) a wrong cut costs nothing.
    return shifted(next, -wrong * 1000, now);
  }
  if (r.type === "dials") {
    // TRY: every dial's value, comma apart; it opens with all of them SET, and says how many are.
    const dials = r.secret!.dials!;
    const values = input.split(",").map(Number);
    if (values.length !== dials.length || !values.every((v, i) => /^\d{1,3}$/.test(input.split(",")[i]!) && v <= 100)) throw new IntentError("BAD_MOVE");
    const turned = turnedTo(values, dials);
    const set = turned.filter((t) => t.band === "set").length;
    return tried({ ...moved(set === dials.length, set), turned }, set === dials.length, now);
  }
  // KEYPAD's digits, or one of PASSWORD's words still on screen.
  const known = r.type === "password" ? r.view.words!.some((w, i) => w === input && !r.struck?.includes(i)) : /^\d+$/.test(input);
  if (!known || input.length !== code.length) throw new IntentError("BAD_MOVE");
  const chars = [...code];
  const inPlace = r.view.feedback === "inPlace" ? [...input].filter((d, i) => d === chars[i]).length : null;
  return tried(moved(input === code, inPlace), input === code, now);
}
