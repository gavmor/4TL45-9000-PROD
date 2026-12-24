import type { TAdv, TOutcome, TSaveKey, TStatKey } from "../entities.js";
import { type CheckRoll, isSuccess, keepByResult } from "./check.js";
import { type Rng, d100, die } from "./dice.js";

// Stress, panic and the Rest Save (PRD §5.6, §5.7).

export const STRESS_MAX = 20;

export interface Stress {
  current: number;
  min: number;
}

/**
 * +n Stress, capped at 20. What goes past 20 comes back as `overflow`: the Warden lowers the most relevant stat
 * or save by that much (a prompt, never automatic).
 */
export function gainStress(s: Stress, n: number): { stress: Stress; overflow: number } {
  const raw = s.current + n;
  return { stress: { ...s, current: Math.min(STRESS_MAX, raw) }, overflow: Math.max(0, raw - STRESS_MAX) };
}

/** −n Stress, never below the minimum. */
export const relieveStress = (s: Stress, n: number): Stress => ({ ...s, current: Math.max(s.min, s.current - n) });

export interface Consequences {
  stress: Stress;
  /** Stress past 20 to take from `key` (the stat or save just rolled), for the Warden to confirm. */
  overflow: { key: TStatKey | TSaveKey; amount: number } | null;
  /** A critical failure makes a Panic Check mandatory; the Warden decides when. */
  panicDue: boolean;
}

/** What a stat check or save does to the sheet on its own: +1 Stress on any failure, panic due on a critical one. */
export function afterCheck(s: Stress, outcome: TOutcome, key: TStatKey | TSaveKey): Consequences {
  if (isSuccess(outcome)) return { stress: s, overflow: null, panicDue: false };
  const { stress, overflow } = gainStress(s, 1);
  return { stress, overflow: overflow ? { key, amount: overflow } : null, panicDue: outcome === "critFailure" };
}

export interface PanicRoll {
  dice: number[];
  kept: number;
  /** A d20 greater than current Stress holds. */
  held: boolean;
  /** Otherwise the panic table entry is the kept d20. */
  entry: number | null;
}

/** d20 against current Stress. [+] keeps the higher die (higher is better), [-] the lower. */
export function panicCheck(stress: number, adv: TAdv, rng: Rng): PanicRoll {
  const dice = adv === "none" ? [die(rng, 20)] : [die(rng, 20), die(rng, 20)];
  const kept = adv === "adv" ? Math.max(...dice) : adv === "dis" ? Math.min(...dice) : dice[0]!;
  const held = kept > stress;
  return { dice, kept, held, entry: held ? null : kept };
}

type Saves = { sanity: number; fear: number; body: number };

export interface RestSave extends Consequences {
  key: keyof Saves;
  target: number;
  roll: CheckRoll;
}

/** The save a Rest Save rolls against: the lowest, the first of sanity, fear, body on a tie. */
export const worstSave = (saves: Saves) => (["sanity", "fear", "body"] as const).reduce((a, b) => (saves[b] < saves[a] ? b : a));

/**
 * The Rest Save rolls against the worst save. Success lowers Stress by the ones digit of the kept roll (never
 * below the minimum; a 0 relieves nothing, by the letter, OQ-11); failure is +1 Stress, and a critical failure
 * makes a Panic Check due. With [+] or [-], two dice of the same rank are told apart by the Stress they relieve:
 * [+] keeps the larger ones digit, [-] the smaller (OQ-20).
 */
export function restSave(saves: Saves, s: Stress, adv: TAdv, rng: Rng): RestSave {
  const key = worstSave(saves);
  const target = saves[key];
  const dice = adv === "none" ? [d100(rng).value] : [d100(rng).value, d100(rng).value];
  const roll = keepByResult(dice, target, adv, (a, b) => (a % 10) - (b % 10));
  if (isSuccess(roll.outcome)) return { key, target, roll, stress: relieveStress(s, roll.kept % 10), overflow: null, panicDue: false };
  return { key, target, roll, ...afterCheck(s, roll.outcome, key) };
}
