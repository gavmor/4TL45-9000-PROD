import { LIMITS, type TCharacter, type TPuzzleRun, type TRollLog } from "./entities.js";
import { type Fact, reduce } from "./facts.js";
import { type CharacterCtx, isInPlay, logRoll } from "./character-intents.js";
import { IntentError } from "./intent-error.js";
import { hit } from "./damage-intents.js";
import { checkRoll, stressBy } from "./roll-intents.js";
import { isSuccess, parseFormula, rollFormula, SKILL_BONUS } from "./rules/index.js";
import { behind } from "./token-intents.js";
import { end, hinted, shifted, tried } from "./puzzle-types.js";

// What a puzzle does to the table (issue #13): the skills (PUZ-09: a helping skill's gift at ARM, ROLL FOR A HINT and
// ROLL INSTEAD, rolled by the server as any check, with its Stress and its panic) and the end's outcomes (PUZ-10: an
// event, Stress and damage through the engine at once or after the Warden's CONFIRM, doors, zones and hidden tokens).

const PUZ = LIMITS.puzzle;
type Run = TPuzzleRun;

/** The solver's character in play, if they have one. */
export function solverOf(ctx: CharacterCtx, r: Run): TCharacter | null {
  return (ctx.state.characters.find((c) => c.seatId === r.solverSeatId && isInPlay(c)) as TCharacter | undefined) ?? null;
}

/** The best of the puzzle's helping skills on this sheet (by catalog id): its name and bonus, or null. */
function bestSkill(c: TCharacter, skillIds: string[]): NonNullable<TRollLog["skill"]> | null {
  const owned = c.skills.filter((k) => k.packRef !== null && skillIds.includes(k.packRef));
  const best = owned.sort((a, b) => SKILL_BONUS[b.tier] - SKILL_BONUS[a.tier])[0];
  return best ? { name: best.name, bonus: SKILL_BONUS[best.tier] } : null;
}

/** ARM (PUZ-09): a solver with one of the skills that help starts with +1 try, +1 hint or more time, as the puzzle says. */
export function helpedRun(ctx: CharacterCtx, r: Run): Run {
  const help = r.skills?.help;
  const c = help ? solverOf(ctx, r) : null;
  const skill = c && bestSkill(c, r.skills!.skillIds);
  if (!help || !skill) return { ...r, helped: null };
  const helped = { skill: skill.name, by: help };
  if (help === "try") return { ...r, helped, attempts: r.attempts === null ? null : Math.min(PUZ.attempts, r.attempts + 1) };
  if (help === "hint") return { ...r, helped, hintsLeft: Math.min(PUZ.hints, r.hintsLeft + 1) };
  return r.clock ? { ...shifted(r, help * 1000, ctx.now), helped } : { ...r, helped };
}

/**
 * ROLL FOR A HINT or ROLL INSTEAD (PUZ-09), once each per run: the solver's stat plus their best helping skill, rolled
 * as any check (its LOG line, its Stress, its panic). The roll is the Warden's to see, as a hidden one: in the open it
 * would tell the table a puzzle is on (PUZ-04, leak audit); the puzzle screen says how it went. A hint's failure costs what the puzzle says; ROLL INSTEAD's a try.
 */
export function skillRoll(ctx: CharacterCtx, r: Run, action: "hint" | "instead"): { run: Run; facts: Fact[] } {
  const k = r.skills;
  if (!k || (action === "hint" ? k.hint === null : !k.instead)) throw new IntentError("NO_SKILL_ROLL");
  if (r.rolls?.some((x) => x.action === action)) throw new IntentError("ALREADY_ROLLED");
  // A hint to roll for: none left to give, no roll (a dry run, the dice untouched).
  if (action === "hint" && !hinted(r, () => 0)) throw new IntentError("NO_HINTS");
  const c = solverOf(ctx, r);
  if (!c) throw new IntentError("NOT_ACTIVE");
  const { roll, facts } = checkRoll(ctx, c, { kind: "stat", key: k.stat, skill: bestSkill(c, k.skillIds), advantage: "none", label: "", visibility: "warden" });
  const ok = roll.outcome !== null && isSuccess(roll.outcome);
  const rolled = { ...r, rolls: [...(r.rolls ?? []), { action, ok }] };
  let run: Run;
  if (action === "instead") run = ok ? end(rolled, "solved", ctx.now) : tried(rolled, false, ctx.now);
  else if (ok) run = hinted(rolled, ctx.rng)!;
  else run = k.hint === "free" ? rolled : k.hint === "try" ? tried(rolled, false, ctx.now) : shifted(rolled, -k.hint! * 1000, ctx.now);
  return { run, facts };
}

/** Stress and damage dice to a character, through the engine (§5.6, §5.10): the roll in the open, then the hit. */
export function harm(ctx: CharacterCtx, c: TCharacter, stress: number, damage: string | null, wound: NonNullable<Run["pending"]>["wound"]): Fact[] {
  const facts = stress ? stressBy(ctx, c, stress, null) : [];
  if (!damage) return facts;
  const r = rollFormula(parseFormula(damage)!, ctx.rng);
  facts.push({ t: "roll:logged", roll: logRoll(ctx, null, { kind: "damage", formula: damage, dice: r.dice, total: r.total, visibility: "public" }) });
  return [...facts, ...hit(ctx, c, r.total, { woundType: wound, antiArmor: false, cover: null, mode: "normal" })];
}

/**
 * A run that just ended, with its outcome (PUZ-10): the run first (with any Stress or damage held for CONFIRM), then
 * the event, the harm at once, the doors opened (each revealing its zone), the zones revealed and the tokens shown.
 */
export function outcomeFacts(ctx: CharacterCtx, r: Run): Fact[] {
  const o = r.result === "solved" ? r.outcomes?.solved : r.result === "abandoned" ? null : r.outcomes?.failed;
  if (!o) return [{ t: "puzzle:run", run: r, cause: "ended" }];
  const s = ctx.state;
  const c = solverOf(ctx, r);
  const hurts = c !== null && (o.stress > 0 || o.damage !== null);
  const run = hurts && o.confirm ? { ...r, pending: { characterId: c.id, stress: o.stress, damage: o.damage, wound: o.wound } } : r;
  const facts: Fact[] = [{ t: "puzzle:run", run, cause: "ended" }];
  if (o.event) {
    const { to, ...e } = o.event;
    const seats = [...new Set([r.solverSeatId, ...r.watcherSeatIds, ...(r.clueSeatIds ?? [])])].filter((id) => s.seats.some((x) => x.id === id));
    if (to === "all" || seats.length) facts.push({ t: "event:fired", event: { id: ctx.newId(), ...e, target: to === "all" ? "all" : seats, ts: ctx.now } });
  }
  if (hurts && !o.confirm) facts.push(...harm(ctx, c, o.stress, o.damage, o.wound));
  for (const id of o.doors) {
    const k = s.tokens.find((x) => x.id === id && x.door);
    if (!k?.door || k.door.state === "open") continue;
    const door = { ...k.door, state: "open" as const };
    facts.push({ t: "token:updated", tokenId: k.id, patch: { door } }, ...behind(s, door, ctx.now));
  }
  const zones = s.zones.filter((z) => o.zones.includes(z.id) && !z.revealed).map((z) => z.id);
  if (zones.length) facts.push({ t: "zones:revealed", zoneIds: zones, revealed: true, at: ctx.now });
  for (const k of s.tokens.filter((x) => o.tokens.includes(x.id) && x.hidden)) facts.push({ t: "token:hidden", tokenId: k.id, hidden: false });
  return facts;
}

/**
 * Each run a fact ends here (live before it) takes its outcome; anything else passes as it is. Folded, so an outcome
 * reads the sheet as the facts before it left it (a failed check's +1 Stress, an earlier outcome in the same batch).
 */
export function withOutcomes(ctx: CharacterCtx, facts: Fact[]): Fact[] {
  let state = ctx.state;
  const out: Fact[] = [];
  for (const f of facts) {
    const ends = f.t === "puzzle:run" && f.run.result && state.puzzleRuns.find((x) => x.id === f.run.id)?.result === null;
    for (const fact of ends ? outcomeFacts({ ...ctx, state }, f.run) : [f]) {
      out.push(fact);
      state = reduce(state, { seq: 0, ts: ctx.now, actorId: null, fact });
    }
  }
  return out;
}
