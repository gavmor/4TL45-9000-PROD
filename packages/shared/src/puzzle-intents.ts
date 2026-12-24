import { z } from "zod";
import { cleanText, Id, LIMITS, lockable, Puzzle, type TPuzzleRun, type TRoomState } from "./entities.js";
import { CAP, type Fact } from "./facts.js";
import type { CharacterCtx } from "./character-intents.js";
import { IntentError } from "./intent-error.js";
import { shownToken } from "./visibility.js";
import { clockLeft, deal, end, felt, hinted, judged, settled, shifted, step } from "./puzzle-types.js";
import { harm, helpedRun, skillRoll, solverOf, withOutcomes } from "./puzzle-effects.js";

// Puzzles (issue #13, PRD §8.6a PUZ-01…11): the Warden's library of templates, a run armed from one for a solver (and
// watchers), its moves checked here and only here, the Warden's controls, and the server's clock. The answer stays in
// the run's `secret`, which no player's copy carries (visibility.ts), so a phone only ever learns each move's result.
// Each type's own rules are puzzle-types.ts; the skills and the end's outcomes, puzzle-effects.ts.

const PUZ = LIMITS.puzzle;
type Run = TPuzzleRun;

export const PuzzleIntents = {
  /** Warden only: a template, new (no id; the ack names it) or saved over. */
  "puzzle:save": Puzzle.extend({ id: Id.optional(), name: cleanText(1, PUZ.name) }),
  /** Warden only: a template gone; its runs play on, and a token linked to it shows no lock. */
  "puzzle:delete": z.object({ puzzleId: Id }).strict(),
  /**
   * Warden only (PUZ-04): a run for one solver, watched by others, with this run's own tries, clock, hints and a fresh
   * random code if asked; the template never changes. `requestId`: the ACCESS this answers.
   */
  "puzzle:arm": z
    .object({
      puzzleId: Id,
      solverSeatId: Id,
      watcherSeatIds: z.array(Id).max(LIMITS.crew).default([]),
      clueSeatIds: z.array(Id).max(LIMITS.crew).default([]),
      requestId: Id.optional(),
      attempts: Puzzle.shape.attempts.optional(),
      timeMs: Puzzle.shape.timeMs.optional(),
      hints: Puzzle.shape.hints.optional(),
      random: z.boolean().optional()
    })
    .strict(),
  /**
   * Warden only (PUZ-06): HINT, ±TIME (`byMs`), PAUSE / RESUME, FORCE OPEN, FORCE FAIL, CLOSE; the solver's GIVE UP let
   * go (`quit`, it ends ABANDONED) or refused (`stay`); on an ended run, CONFIRM or SKIP the Stress and damage its
   * outcome holds (PUZ-10).
   */
  "puzzle:control": z
    .object({ runId: Id, action: z.enum(["hint", "time", "pause", "resume", "open", "fail", "close", "confirm", "skip", "quit", "stay"]), byMs: z.number().int().min(-PUZ.timeMs).max(PUZ.timeMs).optional() })
    .strict(),
  /** The solver's try: KEYPAD's digits, PASSWORD's word, WIRES' place of the wire cut, DIALS' values comma apart. */
  "puzzle:move": z.object({ runId: Id, input: z.string().min(1).max(24) }).strict(),
  /** DIALS, the solver: a dial let go at `value`; free of tries, it answers only its band (COLD, WARM, HOT, SET) and locks the device 30 s. */
  "puzzle:feel": z.object({ runId: Id, dial: z.number().int().min(0).max(4), value: z.number().int().min(0).max(100) }).strict(),
  /** PUZ-09, the solver: ROLL FOR A HINT or ROLL INSTEAD, once each, when the puzzle offers it. */
  "puzzle:roll": z.object({ runId: Id, action: z.enum(["hint", "instead"]) }).strict(),
  /** The solver's GIVE UP: asked of the Warden, who lets them go or refuses (`puzzle:control`); asked even when locked or paused. */
  "puzzle:quit": z.object({ runId: Id }).strict(),
  /** PUZ-05: a player's ACCESS on a token that has a puzzle; the Warden ARMs or DENIES it. */
  "puzzle:access": z.object({ tokenId: Id }).strict(),
  /** Warden only. */
  "puzzle:deny": z.object({ requestId: Id }).strict()
} as const;
export type PuzzleIntentName = keyof typeof PuzzleIntents;

const fact = (run: Run, cause: Extract<Fact, { t: "puzzle:run" }>["cause"]): Fact => ({ t: "puzzle:run", run, cause: run.result ? "ended" : cause });

const runOf = (s: TRoomState, id: string) => {
  const r = s.puzzleRuns.find((x) => x.id === id);
  if (!r) throw new IntentError("NO_SUCH_RUN");
  return r;
};
const live = (s: TRoomState) => s.puzzleRuns.filter((r) => r.result === null);
/** The live run this seat solves; anyone else's view of it is NO_SUCH_RUN or FORBIDDEN. */
function own(ctx: CharacterCtx, runId: string): Run {
  if (ctx.role === "warden") throw new IntentError("FORBIDDEN");
  const r = ctx.state.puzzleRuns.find((x) => x.id === runId);
  // A run this seat isn't part of doesn't exist to it; a watcher only looks.
  if (!r || (r.solverSeatId !== ctx.seatId && !r.watcherSeatIds.includes(ctx.seatId))) throw new IntentError("NO_SUCH_RUN");
  if (r.solverSeatId !== ctx.seatId) throw new IntentError("FORBIDDEN");
  if (r.result) throw new IntentError("ENDED");
  return r;
}
/** The run a solver acts on, live and able to take it now. */
function solving(ctx: CharacterCtx, runId: string): Run {
  const r = own(ctx, runId);
  if (r.paused || r.offline) throw new IntentError("PAUSED");
  if (r.lockedUntil !== null && r.lockedUntil > ctx.now) throw new IntentError("LOCKED");
  // Out of time: the clock's tick ends it (puzzleClock), never a move after it.
  if (clockLeft(r, ctx.now) === 0) throw new IntentError("TIME_UP");
  return r;
}
const online = (s: TRoomState, seatId: string) => s.seats.some((x) => x.id === seatId && x.connected);

/** Every puzzle intent's facts, with the outcome of any run they end (PUZ-10). */
export const runPuzzleIntent = (ctx: CharacterCtx, name: PuzzleIntentName, raw: unknown): Fact[] => withOutcomes(ctx, puzzleFacts(ctx, name, raw));

function puzzleFacts(ctx: CharacterCtx, name: PuzzleIntentName, raw: unknown): Fact[] {
  const s = ctx.state;
  switch (name) {
    case "puzzle:save": {
      const { id, ...p } = PuzzleIntents[name].parse(raw);
      if (id && !s.puzzles.some((x) => x.id === id)) throw new IntentError("NO_SUCH_PUZZLE");
      // Every Warden sync carries the library whole, so a room keeps a bounded number.
      if (!id && s.puzzles.length >= PUZ.library) throw new IntentError("TOO_MANY_PUZZLES");
      return [{ t: "puzzle:saved", puzzle: { id: id ?? ctx.newId(), ...settled(p, s.room.id) } }];
    }
    case "puzzle:delete": {
      const { puzzleId } = PuzzleIntents[name].parse(raw);
      if (!s.puzzles.some((x) => x.id === puzzleId)) throw new IntentError("NO_SUCH_PUZZLE");
      return [{ t: "puzzle:deleted", puzzleId }];
    }
    case "puzzle:arm": {
      const p = PuzzleIntents[name].parse(raw);
      const puzzle = s.puzzles.find((x) => x.id === p.puzzleId);
      if (!puzzle) throw new IntentError("NO_SUCH_PUZZLE");
      const crew = (id: string) => s.seats.some((x) => x.id === id && x.role === "player");
      const watchers = [...new Set(p.watcherSeatIds)].filter((id) => id !== p.solverSeatId);
      const clueSeatIds = [...new Set(p.clueSeatIds)];
      if (!crew(p.solverSeatId) || !watchers.every(crew) || !clueSeatIds.every(crew)) throw new IntentError("NO_SUCH_SEAT");
      const request = p.requestId ? s.puzzleRequests.find((x) => x.id === p.requestId) : undefined;
      if (p.requestId && !request) throw new IntentError("NO_SUCH_REQUEST");
      // One puzzle at a time in a solver's hands, and a few at once in the room (PUZ-04).
      if (live(s).some((r) => r.solverSeatId === p.solverSeatId)) throw new IntentError("SOLVER_BUSY");
      if (live(s).length >= PUZ.live) throw new IntentError("TOO_MANY_RUNS");
      // A full list makes room by dropping an ended run, never one whose outcome waits for CONFIRM (audit A11).
      if (s.puzzleRuns.length >= CAP.puzzleRuns && !s.puzzleRuns.some((r) => r.result !== null && !r.pending)) throw new IntentError("PENDING_FULL");
      const { view, secret, turned } = deal(puzzle, !!p.random, ctx.rng);
      const { clue } = puzzle;
      const timeMs = p.timeMs === undefined ? puzzle.timeMs : p.timeMs;
      const run: Run = helpedRun(ctx, {
        id: ctx.newId(),
        puzzleId: puzzle.id,
        name: puzzle.name,
        type: puzzle.type,
        solverSeatId: p.solverSeatId,
        watcherSeatIds: watchers,
        clueSeatIds,
        view,
        secret,
        clue: clue ? { text: clue.text, image: clue.image, answer: clue.answer ? secret!.code : null } : null,
        // WIRES counts tries only when a wrong cut costs one.
        attempts: view.wrong !== undefined && view.wrong !== "try" ? null : p.attempts === undefined ? puzzle.attempts : p.attempts,
        used: 0,
        lockout: puzzle.lockout,
        lockedUntil: null,
        hintsLeft: p.hints ?? puzzle.hints,
        revealed: [],
        struck: [],
        ...(turned ? { turned } : {}),
        skills: puzzle.skills ?? null,
        rolls: [],
        outcomes: puzzle.outcomes ?? null,
        pending: null,
        moves: [],
        clock: timeMs ? { endsAt: ctx.now + timeMs, remainingMs: timeMs, durationMs: timeMs } : null,
        paused: false,
        // A solver offline at the start finds the whole clock waiting (PUZ-08).
        offline: !online(s, p.solverSeatId),
        result: null,
        startedAt: ctx.now,
        endedAt: null
      });
      // The run first: a phone renders between the facts of one event, and a request gone with no run yet reads as DENIED.
      // An ACCESS answered with another crew member solving is, to its asker, denied (leak audit).
      return [{ t: "puzzle:run", run, cause: "armed" }, ...(request ? [{ t: "puzzle:answered", requestId: request.id, armed: request.seatId === run.solverSeatId } as Fact] : [])];
    }
    case "puzzle:control": {
      const { runId, action, byMs } = PuzzleIntents[name].parse(raw);
      const r = runOf(s, runId);
      if (action === "close") return [{ t: "puzzle:removed", runId }];
      if (action === "confirm" || action === "skip") {
        // PUZ-10: the Stress and damage the end held, to the character it named, if still in play.
        const p = r.pending;
        if (!p) throw new IntentError("NOTHING_PENDING");
        const seat = s.characters.find((x) => x.id === p.characterId)?.seatId ?? "";
        const c = action === "confirm" ? solverOf(ctx, { ...r, solverSeatId: seat }) : null;
        return [{ t: "puzzle:run", run: { ...r, pending: null }, cause: "warden" }, ...(c && c.id === p.characterId ? harm(ctx, c, p.stress, p.damage, p.wound) : [])];
      }
      if (r.result) throw new IntentError("ENDED");
      const now = ctx.now;
      switch (action) {
        case "hint": {
          const next = r.hintsLeft ? hinted(r, ctx.rng) : null;
          if (!next) throw new IntentError("NO_HINTS");
          return [fact({ ...next, hintsLeft: r.hintsLeft - 1 }, "warden")];
        }
        case "time":
          if (!r.clock || !byMs) throw new IntentError("NO_CLOCK");
          return [fact(shifted(r, byMs, now), "warden")];
        case "pause":
        case "resume":
          return r.paused === (action === "pause") ? [] : [fact(step(r, { paused: action === "pause" }, now), "warden")];
        case "open":
        case "fail":
          return [fact(end(r, action === "open" ? "solved" : "failed", now), "warden")];
        case "quit":
        case "stay":
          if (r.quit !== "asked") throw new IntentError("NOT_ASKED");
          return [fact(action === "quit" ? end(r, "abandoned", now) : { ...r, quit: "refused" }, "refused")];
      }
      return [];
    }
    case "puzzle:move": {
      const { runId, input } = PuzzleIntents[name].parse(raw);
      return [fact(judged(solving(ctx, runId), input, ctx.now), "move")];
    }
    case "puzzle:feel": {
      const { runId, dial, value } = PuzzleIntents[name].parse(raw);
      const r = solving(ctx, runId);
      if (r.type !== "dials") throw new IntentError("BAD_MOVE");
      return [fact(felt(r, dial, value, ctx.now), "move")];
    }
    case "puzzle:roll": {
      const { runId, action } = PuzzleIntents[name].parse(raw);
      const { run, facts } = skillRoll(ctx, solving(ctx, runId), action);
      // The roll's LOG line first, then what it did to the run.
      return [...facts, fact(run, "move")];
    }
    case "puzzle:quit": {
      const r = own(ctx, PuzzleIntents[name].parse(raw).runId);
      if (r.quit === "asked") throw new IntentError("ALREADY_ASKED");
      return [fact({ ...r, quit: "asked" }, "quit")];
    }
    case "puzzle:access": {
      const { tokenId } = PuzzleIntents[name].parse(raw);
      if (ctx.role === "warden") throw new IntentError("FORBIDDEN");
      const k = s.tokens.find((x) => x.id === tokenId);
      // Judged as the player sees it: a hidden token, one in the fog, or one with no puzzle, is no lock to them.
      if (!k || !shownToken(k, s) || !lockable(k.kind) || !k.puzzleId || !s.puzzles.some((p) => p.id === k.puzzleId)) throw new IntentError("NO_SUCH_TOKEN");
      if (s.puzzleRequests.some((x) => x.seatId === ctx.seatId)) throw new IntentError("ALREADY_ASKED");
      if (s.puzzleRequests.length >= PUZ.requests) throw new IntentError("QUEUE_FULL");
      return [{ t: "puzzle:requested", request: { id: ctx.newId(), seatId: ctx.seatId, tokenId, ts: ctx.now } }];
    }
    case "puzzle:deny": {
      const { requestId } = PuzzleIntents[name].parse(raw);
      if (!s.puzzleRequests.some((x) => x.id === requestId)) throw new IntentError("NO_SUCH_REQUEST");
      return [{ t: "puzzle:answered", requestId, armed: false }];
    }
  }
}

/**
 * The server's clock (PUZ-08), run every second: a run pauses while its solver is offline and goes on when they're
 * back, and ends at 0:00 even with no move, with its outcome. Pure: the gateway appends what it returns (actor none).
 */
export function puzzleClock(ctx: CharacterCtx): Fact[] {
  const { state: s, now } = ctx;
  return withOutcomes(
    ctx,
    live(s).flatMap((r): Fact[] => {
      const offline = !online(s, r.solverSeatId);
      if (offline !== r.offline) return [fact(step(r, { offline }, now), "clock")];
      return clockLeft(r, now) === 0 ? [fact(end(r, "timeout", now), "clock")] : [];
    })
  );
}
