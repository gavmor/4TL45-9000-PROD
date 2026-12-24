import { type Rng, tableD10 } from "./dice.js";

// Damage, armor, cover, wounds and death (PRD §5.10): DR → cover → armor (AP threshold, anti-armor) → Health →
// the wound loop with carryover → a hidden death save. Pure; the caller turns the result into facts and prompts.

interface Pool {
  current: number;
  max: number;
}
interface ArmorState {
  ap: number;
  dr: number;
  destroyed: boolean;
}

export interface Body {
  health: Pool;
  wounds: Pool;
  armor: ArmorState | null;
}

export interface Hit {
  amount: number;
  antiArmor: boolean;
  /** Chosen by the Warden (presets: insignificant AP 5, light AP 10, heavy DR 5 + AP 20). */
  cover: { ap: number; dr: number } | null;
  /**
   * normal: the whole pipeline. bypass: straight to Health, past DR and AP (bleeding). wounds: `amount` wounds
   * directly, past armor and DR ("apply wound directly").
   */
  mode: "normal" | "bypass" | "wounds";
}

export interface DamageResult {
  /** DR subtracted (cover + armor; armor DR applies even when the armor is destroyed). */
  dr: number;
  /** What stopped the hit, if anything. */
  stoppedBy: "cover" | "armor" | null;
  coverDestroyed: boolean;
  armorDestroyed: boolean;
  /** Damage that reached Health. */
  toHealth: number;
  health: Pool;
  wounds: Pool;
  armor: ArmorState | null;
  /** One d10 (0–9) per wound taken, read on the wound table column for the damage type. */
  woundRolls: number[];
  /** The hidden death save (d10, 0–9) when Wounds reached max; revealed by CHECK VITALS. */
  deathSave: number | null;
}

export function applyDamage(body: Body, hit: Hit, rng: Rng): DamageResult {
  let n = Math.max(0, hit.amount);
  let armor = body.armor;
  const out = { dr: 0, stoppedBy: null as DamageResult["stoppedBy"], coverDestroyed: false, armorDestroyed: false };

  if (hit.mode === "normal") {
    out.dr = (hit.cover?.dr ?? 0) + (armor?.dr ?? 0);
    n = Math.max(0, n - out.dr);
    if (hit.cover) {
      if (!hit.antiArmor && n < hit.cover.ap) return { ...out, stoppedBy: "cover", toHealth: 0, health: body.health, wounds: body.wounds, armor, woundRolls: [], deathSave: null };
      out.coverDestroyed = true;
      if (!hit.antiArmor) n -= hit.cover.ap;
    }
    if (armor && !armor.destroyed) {
      if (!hit.antiArmor && n < armor.ap) return { ...out, stoppedBy: "armor", toHealth: 0, health: body.health, wounds: body.wounds, armor, woundRolls: [], deathSave: null };
      out.armorDestroyed = true;
      armor = { ...armor, destroyed: true };
      if (!hit.antiArmor) n -= armor.ap;
    }
  }

  const max = body.wounds.max;
  let wounds = body.wounds.current;
  let health = body.health.current;
  const woundRolls: number[] = [];
  let deathSave: number | null = null;
  const wound = () => {
    wounds += 1;
    woundRolls.push(tableD10(rng));
    if (wounds >= max) deathSave = tableD10(rng);
  };

  if (hit.mode === "wounds") {
    for (let i = 0; i < n && wounds < max; i += 1) wound();
    return { ...out, toHealth: 0, health: body.health, wounds: { ...body.wounds, current: wounds }, armor, woundRolls, deathSave };
  }

  if (n > 0) {
    health -= n;
    // Each time Health reaches 0: a wound, then Health resets to max minus the carryover; repeat while it's still ≤ 0.
    while (health <= 0 && wounds < max) {
      const carry = -health;
      wound();
      health = body.health.max - carry;
    }
    health = Math.max(0, health);
  }
  return { ...out, toHealth: n, health: { ...body.health, current: health }, wounds: { ...body.wounds, current: wounds }, armor, woundRolls, deathSave };
}
