// Dice (PRD §5.2). Pure, with an injected RNG: the server passes a crypto one, tests pass a scripted one.

import type { TAdv } from "../entities.js";

/** An integer in [0, max). */
export type Rng = (max: number) => number;

export interface D100 {
  tens: number;
  ones: number;
  /** 00–99. */
  value: number;
}

/** Two d10 as tens and ones: 00–99. */
export function d100(rng: Rng): D100 {
  const tens = rng(10);
  const ones = rng(10);
  return { tens, ones, value: tens * 10 + ones };
}

/** One die with `sides` faces: 1…sides. */
export const die = (rng: Rng, sides: number) => rng(sides) + 1;

/** A formula's die reads 1…sides, except a d100, which reads 00–99 as every check does (§5.2, R-006). */
export const dieFaces = (sides: number) => (sides === 100 ? { lo: 0, hi: 99 } : { lo: 1, hi: sides });
const formulaDie = (rng: Rng, sides: number) => (sides === 100 ? d100(rng).value : die(rng, sides));

/** A d10 read on a table (wounds, death): 0…9. */
export const tableD10 = (rng: Rng) => rng(10);

/** [+] and [-] together cancel (§5.2). */
export const combineAdv = (adv: boolean, dis: boolean): TAdv => (adv === dis ? "none" : adv ? "adv" : "dis");

export interface Formula {
  count: number;
  sides: number;
  plus: number;
  times: number;
}

/** NdM, NdM±K, NdM×K ("x" accepted for ×). N ≤ 10, M 2–100. Null if it isn't one. */
export function parseFormula(text: string): Formula | null {
  const m = /^(\d{0,2})d(\d{1,3})(?:([+-])(\d{1,3})|[x×](\d{1,3}))?$/i.exec(text.trim());
  if (!m) return null;
  const count = m[1] ? Number(m[1]) : 1;
  const sides = Number(m[2]);
  if (count < 1 || count > 10 || sides < 2 || sides > 100) return null;
  const plus = m[4] ? (m[3] === "-" ? -1 : 1) * Number(m[4]) : 0;
  return { count, sides, plus, times: m[5] ? Number(m[5]) : 1 };
}

export interface FormulaRoll {
  dice: number[];
  total: number;
}

/** What a formula's dice add up to: (sum ± K) × K, never below 0. */
export const formulaTotal = (f: Formula, dice: number[]) => Math.max(0, (dice.reduce((a, b) => a + b, 0) + f.plus) * f.times);

export function rollFormula(f: Formula, rng: Rng): FormulaRoll {
  const dice = Array.from({ length: f.count }, () => formulaDie(rng, f.sides));
  return { dice, total: formulaTotal(f, dice) };
}

/** With [+] or [-]: roll twice, keep the higher or lower total (higher is better for the roller, §5.4). */
export function rollFormulaAdv(f: Formula, adv: TAdv, rng: Rng): FormulaRoll & { rolls: FormulaRoll[] } {
  const rolls = adv === "none" ? [rollFormula(f, rng)] : [rollFormula(f, rng), rollFormula(f, rng)];
  const kept = rolls.reduce((a, b) => (adv === "adv" ? (b.total > a.total ? b : a) : adv === "dis" ? (b.total < a.total ? b : a) : a));
  return { ...kept, rolls };
}
