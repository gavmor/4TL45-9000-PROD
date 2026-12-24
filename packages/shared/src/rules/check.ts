import type { TAdv, TOutcome } from "../entities.js";
import { type Rng, d100 } from "./dice.js";

// Stat checks and saves (PRD §5.3, §5.4).

export const RANK: Record<TOutcome, number> = { critSuccess: 3, success: 2, failure: 1, critFailure: 0 };
export const isSuccess = (o: TOutcome) => o === "success" || o === "critSuccess";

/** 00 is always a critical success, 99 always a critical failure; strictly under the target; 90–99 always fail; doubles are critical. */
export function judge(roll: number, target: number): TOutcome {
  if (roll === 0) return "critSuccess";
  if (roll === 99) return "critFailure";
  const success = roll < target && roll < 90;
  const doubles = Math.floor(roll / 10) === roll % 10;
  if (doubles) return success ? "critSuccess" : "critFailure";
  return success ? "success" : "failure";
}

export interface CheckRoll {
  /** Every d100 rolled (two with [+] or [-]). */
  dice: number[];
  kept: number;
  outcome: TOutcome;
}

/**
 * [+] keeps the best *result* and [-] the worst, by outcome rank, not by number (the PSG's own example). Between two
 * dice of the same rank, `better(a, b) > 0` says `a` is the better result for the roller (the Rest Save: more Stress
 * relieved); with no tie-break, or an even one, the first die stays.
 */
export function keepByResult(dice: number[], target: number, adv: TAdv, better?: (a: number, b: number) => number): CheckRoll {
  const judged = dice.map((r) => ({ r, o: judge(r, target) }));
  const rank = (x: { r: number; o: TOutcome }) => RANK[x.o];
  const kept = judged.reduce((a, b) => {
    if (adv === "none") return a;
    const diff = rank(b) - rank(a) || (better ? better(b.r, a.r) : 0);
    return (adv === "adv" ? diff > 0 : diff < 0) ? b : a;
  });
  return { dice, kept: kept.r, outcome: kept.o };
}

export function check(target: number, adv: TAdv, rng: Rng): CheckRoll {
  const dice = adv === "none" ? [d100(rng).value] : [d100(rng).value, d100(rng).value];
  return keepByResult(dice, target, adv);
}

/** At most one skill applies (§5.5): stat or save + its bonus. Scores may exceed 99 (range 0–150). */
export const SKILL_BONUS = { trained: 10, expert: 15, master: 20 } as const;
export const targetOf = (score: number, skill: keyof typeof SKILL_BONUS | null) => score + (skill ? SKILL_BONUS[skill] : 0);
