import { z } from "zod";
import { entryAt, tablesOf } from "./pack.js";
import { DiceFormula, Id, type TCharacter, WoundType } from "./entities.js";
import type { Fact } from "./facts.js";
import { type CharacterCtx, characterOf, logRoll, mine } from "./character-intents.js";
import { IntentError } from "./intent-error.js";
import { applyDamage, parseFormula, rollFormula, tableD10 } from "./rules/index.js";
import { inPlay, raise } from "./roll-intents.js";

// Damage, wounds and death (PRD §5.10, DMG-01…04): DR → cover → armor → Health → the wound loop → a hidden death
// save. The table sees the hit and every wound roll; the death save stays the Warden's until someone CHECKS VITALS.

const Points = z.number().int().min(0).max(99);

export const DamageIntents = {
  /**
   * APPLY DAMAGE (DMG-01): the Warden, or a player on their own character when the room allows it. One amount, or one
   * formula rolled once for every target. `mode`: normal, `wounds` (wounds directly, past armor and DR) or `bypass`
   * (bleeding: straight to Health).
   */
  "damage:apply": z
    .object({
      characterIds: z.array(Id).min(1).max(8),
      amount: z.number().int().min(0).max(999).optional(),
      formula: DiceFormula.optional(),
      woundType: WoundType,
      antiArmor: z.boolean().default(false),
      /** The Warden's cover (presets are numbers in the pack: AP, and DR for heavy cover). */
      cover: z.object({ ap: Points, dr: Points }).strict().nullable().default(null),
      mode: z.enum(["normal", "wounds", "bypass"]).default("normal")
    })
    .strict(),
  /** CHECK VITALS (DMG-04): any crew or the Warden reveals a pending death save; its outcome waits for the Warden. */
  "vitals:check": z.object({ characterId: Id }).strict()
} as const;
export type DamageIntentName = keyof typeof DamageIntents;

/** The hidden death save (§5.10): a d10 only the Warden sees, and the character is dying. One at a time. */
export function deathSaveFacts(ctx: CharacterCtx, c: TCharacter, result = tableD10(ctx.rng)): Fact[] {
  if (ctx.state.deathSaves.some((d) => d.characterId === c.id && !d.revealed)) return [];
  return [
    { t: "deathsave:rolled", deathSave: { characterId: c.id, result, revealed: false, ts: ctx.now } },
    { t: "character:patched", characterId: c.id, patch: { status: "dying" } }
  ];
}

/** How a hit lands: its type, anti-armor, the cover, and the mode (normal, wounds directly, bypass for bleeding). */
export type HitKind = Pick<z.infer<(typeof DamageIntents)["damage:apply"]>, "woundType" | "antiArmor" | "cover" | "mode">;

/** One hit on one character, through the whole pipeline (§5.10): the breakdown, the sheet, each wound, the death save. */
export function hit(ctx: CharacterCtx, c: TCharacter, amount: number, p: HitKind): Fact[] {
  const r = applyDamage({ health: c.health, wounds: c.wounds, armor: c.armor }, { amount, antiArmor: p.antiArmor, cover: p.cover, mode: p.mode }, ctx.rng);
  const facts: Fact[] = [
    {
      t: "damage:applied",
      characterId: c.id,
      amount,
      woundType: p.woundType,
      dr: r.dr,
      stoppedBy: r.stoppedBy,
      coverDestroyed: r.coverDestroyed,
      armorDestroyed: r.armorDestroyed,
      toHealth: r.toHealth,
      wounds: r.woundRolls.length
    }
  ];
  const patch: Partial<TCharacter> = {};
  if (r.health.current !== c.health.current) patch.health = r.health;
  if (r.wounds.current !== c.wounds.current) patch.wounds = r.wounds;
  if (r.armorDestroyed && c.armor) patch.armor = { ...c.armor, destroyed: true };
  if (Object.keys(patch).length) facts.push({ t: "character:patched", characterId: c.id, patch });
  // DMG-03: every wound roll is the table's, read on the damage type's column; its effects wait for the Warden.
  const column = tablesOf(ctx.pack, ctx.state.room.settings)?.wounds?.[p.woundType];
  for (const entry of r.woundRolls) {
    const roll = logRoll(ctx, c, { kind: "wound", formula: "d10", dice: [entry], total: entry, tableRef: { table: `wounds:${p.woundType}`, entry }, visibility: "public" });
    const effects = entryAt(column, entry)?.effects ?? [];
    facts.push({ t: "roll:logged", roll }, ...raise(ctx, c, "woundEffects", p.woundType, { woundType: p.woundType, entry, effects }, roll.id));
  }
  if (r.deathSave !== null) facts.push(...deathSaveFacts(ctx, c, r.deathSave));
  return facts;
}

export function runDamageIntent(ctx: CharacterCtx, name: DamageIntentName, raw: unknown): Fact[] {
  const s = ctx.state;
  switch (name) {
    case "damage:apply": {
      const p = DamageIntents[name].parse(raw);
      if ((p.amount === undefined) === (p.formula === undefined)) throw new IntentError("BAD_PAYLOAD");
      // A player only on their own character, and only when the Warden allows it (room settings).
      if (ctx.role !== "warden" && !s.room.settings.selfDamage) throw new IntentError("FORBIDDEN");
      const targets = [...new Set(p.characterIds)].map((id) => {
        const c = characterOf(s, id);
        mine(ctx, c);
        inPlay(c);
        return c;
      });
      const facts: Fact[] = [];
      let amount = p.amount ?? 0;
      if (p.formula) {
        // One roll for every target (an explosion hits them all the same), in the open.
        const r = rollFormula(parseFormula(p.formula)!, ctx.rng);
        amount = r.total;
        facts.push({ t: "roll:logged", roll: logRoll(ctx, null, { kind: "damage", formula: p.formula, dice: r.dice, total: r.total, visibility: "public" }) });
      }
      return [...facts, ...targets.flatMap((c) => hit(ctx, c, amount, p))];
    }

    case "vitals:check": {
      const p = DamageIntents[name].parse(raw);
      const c = characterOf(s, p.characterId);
      const d = s.deathSaves.find((x) => x.characterId === c.id && !x.revealed);
      if (!d) throw new IntentError("NO_DEATH_SAVE");
      // With the generic pack there is no death table: the Warden sets the outcome by hand (ADJUST).
      const effects = entryAt(tablesOf(ctx.pack, ctx.state.room.settings)?.death, d.result)?.effects ?? [];
      return [{ t: "deathsave:revealed", characterId: c.id }, ...raise(ctx, c, "deathSave", "revealed", { result: d.result, effects }, null)];
    }
  }
}
