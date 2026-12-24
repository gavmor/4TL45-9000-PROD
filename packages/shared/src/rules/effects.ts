import type { TCharacter, TEffect } from "../entities.js";
import { type Rng, parseFormula, rollFormula } from "./dice.js";
import { STRESS_MAX, gainStress, relieveStress } from "./stress.js";

// Structured effects (PRD §5.7, §5.9, §6): what a panic or wound table entry does to a sheet, once the Warden has
// confirmed it. Numbers apply here; words stay in the pack.

type Condition = TCharacter["conditions"][number];

export interface EffectRoll {
  formula: string;
  dice: number[];
  total: number;
}

export interface EffectsResult {
  /** The sheet fields that changed, ready for `character:patched`. */
  patch: Partial<TCharacter>;
  /** Every die an amount needed ("lose 1d10 Sanity"), for the log. */
  rolls: EffectRoll[];
  /** Stress gained past 20, for a stress-overflow prompt. */
  overflow: number;
  /** A death save the entry calls for now (the damage flow rolls it); one "in N rounds" is `patch.deathSaveIn` instead. */
  deathSave: boolean;
}

const clampScore = (n: number) => Math.min(150, Math.max(0, n));

/**
 * Applies `effects` to `c` in order. `label` names the condition that carries reminder effects ([+]/[-] on some
 * rolls, a note) when the entry has no condition of its own.
 */
export function applyEffects(
  c: TCharacter,
  effects: TEffect[],
  rng: Rng,
  opts: { source: Condition["source"]; label: string; newId: () => string }
): EffectsResult {
  const rolls: EffectRoll[] = [];
  /** An amount is a number or ±NdM (DiceOrInt): the dice are rolled here, and logged. */
  const amountOf = (a: number | string): number => {
    if (typeof a === "number") return a;
    const negative = a.startsWith("-");
    const formula = a.replace(/^-/, "");
    // DiceOrInt only holds what the parser accepts.
    const r = rollFormula(parseFormula(formula)!, rng);
    rolls.push({ formula: a, dice: r.dice, total: negative ? -r.total : r.total });
    return negative ? -r.total : r.total;
  };

  const s = { ...c, stats: { ...c.stats }, saves: { ...c.saves }, health: { ...c.health }, wounds: { ...c.wounds }, stress: { ...c.stress } };
  const touched = new Set<keyof TCharacter>();
  const reminders = effects.filter((e) => e.type === "rolls" || e.type === "note");
  const conditions: Condition[] = [];
  let overflow = 0;
  let deathSave = false;

  for (const e of effects) {
    switch (e.type) {
      case "stress": {
        const n = amountOf(e.amount);
        if (n >= 0) {
          const g = gainStress(s.stress, n);
          s.stress = g.stress;
          overflow += g.overflow;
        } else s.stress = relieveStress(s.stress, -n);
        touched.add("stress");
        break;
      }
      case "minStress": {
        const min = Math.min(STRESS_MAX, Math.max(0, s.stress.min + amountOf(e.amount)));
        s.stress = { min, current: Math.max(s.stress.current, min) };
        touched.add("stress");
        break;
      }
      case "maxHealth": {
        const max = Math.min(999, Math.max(0, s.health.max + amountOf(e.amount)));
        s.health = { max, current: Math.min(s.health.current, max) };
        touched.add("health");
        break;
      }
      case "maxWounds": {
        // Within the sheet's bounds (entities: Wounds 1–10), which also bound the damage loop.
        const max = Math.min(10, Math.max(1, s.wounds.max + amountOf(e.amount)));
        s.wounds = { max, current: Math.min(s.wounds.current, max) };
        touched.add("wounds");
        break;
      }
      case "stat":
        s.stats[e.key] = clampScore(s.stats[e.key] + amountOf(e.amount));
        touched.add("stats");
        break;
      case "save":
        s.saves[e.key] = clampScore(s.saves[e.key] + amountOf(e.amount));
        touched.add("saves");
        break;
      case "bleeding":
        s.bleeding = Math.min(99, Math.max(0, s.bleeding + amountOf(e.amount)));
        touched.add("bleeding");
        break;
      case "status":
        s.status = e.value;
        touched.add("status");
        break;
      case "deathSave": {
        // "In 1d10 rounds" (the pack's words after the formula are its own): the rounds are rolled now, logged, and
        // ADVANCE ROUND counts them down (§5.11). "Now", or a count the parser can't read, rolls the save at once.
        const formula = e.in?.trim().split(/\s+/)[0] ?? "";
        const rounds = /^\d+$/.test(formula) ? Number(formula) : parseFormula(formula) ? amountOf(formula) : 0;
        if (rounds > 0) {
          s.deathSaveIn = Math.min(99, rounds);
          touched.add("deathSaveIn");
        } else deathSave = true;
        break;
      }
      case "condition":
        // A pack condition keeps its English name (Condition.name is one string), as do gear, trinkets and patches;
        // the crew file reads the pack's own Spanish for them (packWord, console/pack.ts).
        conditions.push({ id: opts.newId(), name: e.name.en.slice(0, 40), notes: (e.notes?.en ?? "").slice(0, 200), source: opts.source, effects: reminders });
        break;
      case "armor":
        s.armor = { name: e.name.en.slice(0, 40), ap: e.ap, dr: e.dr, destroyed: false };
        touched.add("armor");
        break;
      case "weapon": {
        const { type: _, name: wName, notes, shots, ...numbers } = e;
        // A pack can't load a weapon past its magazine.
        const loaded = shots !== null && numbers.capacity !== null ? Math.min(shots, numbers.capacity) : shots;
        s.weapons = [...s.weapons, { id: opts.newId(), name: wName.en.slice(0, 40), ...numbers, shots: loaded, notes: (notes?.en ?? "").slice(0, 200) }];
        touched.add("weapons");
        break;
      }
      case "item":
        s.inventory = [...s.inventory, { id: opts.newId(), name: e.name.en.slice(0, 60), qty: e.qty, notes: (e.notes?.en ?? "").slice(0, 200), glyph: "", icon: null }];
        touched.add("inventory");
        break;
      case "rolls":
      case "note":
        break;
    }
  }
  // Reminders with no condition of their own still need a home on the sheet.
  if (reminders.length && !conditions.length) {
    conditions.push({ id: opts.newId(), name: opts.label.slice(0, 40) || opts.source, notes: "", source: opts.source, effects: reminders });
  }
  if (conditions.length) {
    // Never trimmed: a sheet's conditions stay until someone removes them (§5.9); the caller enforces the limit.
    s.conditions = [...c.conditions, ...conditions];
    touched.add("conditions");
  }

  const patch: Partial<TCharacter> = {};
  for (const k of touched) Object.assign(patch, { [k]: s[k] });
  return { patch, rolls, overflow, deathSave };
}
