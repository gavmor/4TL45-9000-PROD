import type { TSaveKey, TStatKey } from "../entities.js";
import type { TClassDef } from "../pack.js";
import { type Rng, die } from "./dice.js";

// Character creation (PRD §5.12). The class numbers come from the content pack (ClassDef), not from code.

export const STATS: readonly TStatKey[] = ["strength", "speed", "intellect", "combat"];
export const SAVES: readonly TSaveKey[] = ["sanity", "fear", "body"];
type Stats = Record<TStatKey, number>;
type Saves = Record<TSaveKey, number>;

export interface CreationRoll {
  key: string;
  formula: string;
  dice: number[];
  total: number;
}

const roll2d10 = (rng: Rng, plus: number, key: string): CreationRoll => {
  const dice = [die(rng, 10), die(rng, 10)];
  return { key, formula: `2d10+${plus}`, dice, total: dice[0]! + dice[1]! + plus };
};

/** Step 1: each stat 2d10+25. One logged roll per stat. */
export function rollStats(rng: Rng): { stats: Stats; rolls: CreationRoll[] } {
  const rolls = STATS.map((k) => roll2d10(rng, 25, k));
  return { stats: Object.fromEntries(rolls.map((r) => [r.key, r.total])) as Stats, rolls };
}

/** Step 2: each save 2d10+10. */
export function rollSaves(rng: Rng): { saves: Saves; rolls: CreationRoll[] } {
  const rolls = SAVES.map((k) => roll2d10(rng, 10, k));
  return { saves: Object.fromEntries(rolls.map((r) => [r.key, r.total])) as Saves, rolls };
}

/** Step 4: Max Health 1d10+10. */
export function rollMaxHealth(rng: Rng): CreationRoll {
  const hp = die(rng, 10);
  return { key: "maxHealth", formula: "1d10+10", dice: [hp], total: hp + 10 };
}

/** Step 8: Credits 2d10×10, or 2d10×100 when the loadout is forgone. */
export function rollCredits(rng: Rng, forgoLoadout: boolean): CreationRoll {
  const dice = [die(rng, 10), die(rng, 10)];
  const times = forgoLoadout ? 100 : 10;
  return { key: "credits", formula: `2d10x${times}`, dice, total: (dice[0]! + dice[1]!) * times };
}

const clamp = (n: number) => Math.min(150, Math.max(0, n));

/**
 * Step 3: the class's modifiers, plus its choices (Android: one other stat −10; Scientist: one stat +5). `picks`
 * holds one stat per pick, in order. Throws when a pick isn't one the class allows.
 */
export function applyClass(base: { stats: Stats; saves: Saves }, cls: TClassDef, picks: TStatKey[]): { stats: Stats; saves: Saves; maxWounds: number } {
  const stats = { ...base.stats };
  const saves = { ...base.saves };
  for (const k of STATS) stats[k] = clamp(stats[k] + (cls.stats[k] ?? 0));
  for (const k of SAVES) saves[k] = clamp(saves[k] + (cls.saves[k] ?? 0));
  let i = 0;
  for (const choice of cls.choices) {
    const chosen = picks.slice(i, i + choice.pick);
    i += choice.pick;
    if (chosen.length !== choice.pick || new Set(chosen).size !== chosen.length || chosen.some((k) => !choice.from.includes(k))) {
      throw new Error(`class ${cls.id}: pick ${choice.pick} of ${choice.from.join(", ")}`);
    }
    for (const k of chosen) stats[k] = clamp(stats[k] + choice.amount);
  }
  if (i !== picks.length) throw new Error(`class ${cls.id}: too many picks`);
  return { stats, saves, maxWounds: cls.maxWounds };
}

type Tier = "trained" | "expert" | "master";
const TIERS: readonly Tier[] = ["trained", "expert", "master"];

/**
 * Step 7: skill picks still owed. A class asks for its open slots (a fixed skill the pack leaves unnamed) plus one of
 * its bonus options; the answer is the fewest left under any option the picks still fit, or -1 when they fit none.
 */
export function skillPicksLeft(cls: TClassDef, picked: readonly Tier[]): number {
  const count = (tiers: readonly Tier[]) => Object.fromEntries(TIERS.map((x) => [x, tiers.filter((y) => y === x).length])) as Record<Tier, number>;
  const open = count(cls.skills.fixed.filter((f) => f.skillId === null).map((f) => f.tier));
  const p = count(picked);
  const left = (cls.skills.bonus.length ? cls.skills.bonus : [[]])
    .map((option) => {
      const need = { ...open };
      for (const x of option) need[x.tier] += x.count;
      return need;
    })
    .filter((need) => TIERS.every((x) => p[x] <= need[x]))
    .map((need) => TIERS.reduce((n, x) => n + need[x] - p[x], 0));
  return left.length ? Math.min(...left) : -1;
}

/**
 * Step 7 on a sheet: the skills its class still owes (its skills the catalog names, its open slots and one bonus
 * option), or -1 when the sheet holds more than any option allows. 0: the class's skills add up. One rule for the
 * wizard's count and a player's COMMIT under SHEET LOCK. A Warden's override (CRW-11) is no pick: it spends nothing.
 */
export function skillsLeft(cls: TClassDef, skills: readonly { tier: Tier; packRef: string | null; override?: boolean }[], catalog: readonly { id: string }[]): number {
  const fixed = cls.skills.fixed.flatMap((f) => (f.skillId === null ? [] : [f.skillId]));
  const missing = fixed.filter((id) => catalog.some((d) => d.id === id) && !skills.some((k) => k.packRef === id)).length;
  const left = skillPicksLeft(cls, skills.filter((k) => !k.override && (k.packRef === null || !fixed.includes(k.packRef))).map((k) => k.tier));
  return left < 0 ? -1 : left + missing;
}
