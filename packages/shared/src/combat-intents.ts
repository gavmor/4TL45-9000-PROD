import { z } from "zod";
import { Id, type TCharacter, type TRoomState } from "./entities.js";
import type { Fact } from "./facts.js";
import { type CharacterCtx, characterOf, isInPlay, logRoll, mine } from "./character-intents.js";
import { deathSaveFacts, hit } from "./damage-intents.js";
import { IntentError } from "./intent-error.js";
import { inPlay } from "./roll-intents.js";

// Encounters, recovery and ammo (PRD §5.11, DMG-05, DMG-06, CRW-06): ADVANCE ROUND bleeds every bleeding character
// through the damage pipeline; recovery and FIRE/RELOAD are bookkeeping, each with a LOG line.

export const CombatIntents = {
  /** Warden only: ENCOUNTER on, a round counter from 1 (§5.11; no initiative, decision #1). */
  "encounter:start": z.object({}).strict().nullish(),
  /** Warden only: the next round; bleeding applies, straight to Health (DMG-05). */
  "encounter:advance": z.object({}).strict().nullish(),
  /** Warden only. */
  "encounter:end": z.object({}).strict().nullish(),
  /**
   * DMG-06: restore Health (by `amount`, or to full), remove one Wound, or stop the bleeding. The Warden on anyone; a
   * player on their own character, as `character:update` already allows for these trackables, but logged.
   */
  "character:recover": z
    .object({ characterId: Id, kind: z.enum(["health", "wound", "bleeding"]), amount: z.number().int().min(1).max(999).optional() })
    .strict(),
  /** CRW-06: one shot off the magazine (none for a melee weapon); logged. */
  "weapon:fire": z.object({ characterId: Id, weaponId: Id }).strict(),
  /** CRW-06: a spare magazine in, the magazine full. */
  "weapon:reload": z.object({ characterId: Id, weaponId: Id }).strict()
} as const;
export type CombatIntentName = keyof typeof CombatIntents;

const BLEED = { woundType: "bleeding", antiArmor: false, cover: null, mode: "bypass" } as const;

/** Who bleeds when the round advances (DMG-05): every bleeding character in play, seated or not. OPS previews the same list. */
export const bleedersOf = (s: TRoomState) =>
  s.characters.filter((c): c is TCharacter => (c as TCharacter).bleeding > 0 && isInPlay(c));

function weaponOf(c: TCharacter, weaponId: string) {
  const i = c.weapons.findIndex((w) => w.id === weaponId);
  if (i < 0) throw new IntentError("NO_SUCH_WEAPON");
  return { i, w: c.weapons[i]! };
}

/**
 * The LOG line of an action with a weapon. The weapon is named (the table sees it fired), but not the shots left:
 * the weapons list is the owner's, never in another player's roster (CRW-05).
 */
const weaponLog = (ctx: CharacterCtx, c: TCharacter, kind: "fire" | "reload", name: string): Fact => ({
  t: "roll:logged",
  roll: logRoll(ctx, c, { kind, label: name, formula: "", dice: [], total: 0, visibility: "public" })
});

export function runCombatIntent(ctx: CharacterCtx, name: CombatIntentName, raw: unknown): Fact[] {
  const s = ctx.state;
  switch (name) {
    case "encounter:start":
      CombatIntents[name].parse(raw);
      if (s.encounter.active) throw new IntentError("ENCOUNTER_ACTIVE");
      return [{ t: "encounter:started" }];

    case "encounter:advance": {
      CombatIntents[name].parse(raw);
      if (!s.encounter.active) throw new IntentError("NO_ENCOUNTER");
      // Bleeding first (DMG-05), then each "death save in N rounds" ticks down (§5.11); at 0 the hidden save rolls, unless
      // this round's bleeding already brought one.
      const bled = bleedersOf(s).flatMap((c) => hit(ctx, c, c.bleeding, BLEED));
      const countdown = (s.characters as TCharacter[])
        .filter((c) => c.deathSaveIn && isInPlay(c))
        .flatMap((c): Fact[] => {
          const left = c.deathSaveIn! - 1;
          if (left > 0) return [{ t: "character:patched", characterId: c.id, patch: { deathSaveIn: left } }];
          const rolled = bled.some((f) => f.t === "deathsave:rolled" && f.deathSave.characterId === c.id);
          return [{ t: "character:patched", characterId: c.id, patch: { deathSaveIn: null } }, ...(rolled ? [] : deathSaveFacts(ctx, c))];
        });
      return [{ t: "encounter:round", round: s.encounter.round + 1 }, ...bled, ...countdown];
    }

    case "encounter:end":
      CombatIntents[name].parse(raw);
      if (!s.encounter.active) throw new IntentError("NO_ENCOUNTER");
      return [{ t: "encounter:ended" }];

    case "character:recover": {
      const p = CombatIntents[name].parse(raw);
      const c = characterOf(s, p.characterId);
      mine(ctx, c);
      inPlay(c);
      const patch: Partial<TCharacter> =
        p.kind === "health"
          ? { health: { ...c.health, current: Math.min(c.health.max, c.health.current + (p.amount ?? c.health.max)) } }
          : p.kind === "wound"
            ? { wounds: { ...c.wounds, current: Math.max(0, c.wounds.current - 1) } }
            : { bleeding: 0 };
      const amount = p.kind === "health" ? patch.health!.current - c.health.current : p.kind === "wound" ? c.wounds.current - patch.wounds!.current : c.bleeding;
      if (amount === 0) throw new IntentError("NOTHING_TO_RECOVER");
      return [
        { t: "recovery:applied", characterId: c.id, kind: p.kind, amount },
        { t: "character:patched", characterId: c.id, patch }
      ];
    }

    case "weapon:fire": {
      const p = CombatIntents[name].parse(raw);
      const c = characterOf(s, p.characterId);
      mine(ctx, c);
      inPlay(c);
      const { i, w } = weaponOf(c, p.weaponId);
      // A melee weapon (no magazine) is used, not fired: logged, nothing to count.
      if (w.shots === null) return [weaponLog(ctx, c, "fire", w.name)];
      if (w.shots === 0) throw new IntentError("EMPTY");
      const weapons = c.weapons.map((x, j) => (j === i ? { ...x, shots: (x.shots ?? 0) - 1 } : x));
      return [weaponLog(ctx, c, "fire", w.name), { t: "character:patched", characterId: c.id, patch: { weapons } }];
    }

    case "weapon:reload": {
      const p = CombatIntents[name].parse(raw);
      const c = characterOf(s, p.characterId);
      mine(ctx, c);
      inPlay(c);
      const { i, w } = weaponOf(c, p.weaponId);
      if (w.capacity === null) throw new IntentError("NOT_RELOADABLE");
      if (w.shots === w.capacity) throw new IntentError("ALREADY_FULL");
      if (w.spareMags === 0) throw new IntentError("NO_MAGAZINES");
      const weapons = c.weapons.map((x, j) => (j === i ? { ...x, shots: w.capacity, spareMags: w.spareMags - 1 } : x));
      return [weaponLog(ctx, c, "reload", w.name), { t: "character:patched", characterId: c.id, patch: { weapons } }];
    }
  }
}
