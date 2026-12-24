import { z } from "zod";
import { entryAt, tablesOf } from "./pack.js";
import { Character, Id, type TCharacter } from "./entities.js";
import type { Fact } from "./facts.js";
import { type CharacterCtx, blankSheet, characterOf, creating, loadoutOf, mine, rollFacts, rolled, tableRoll } from "./character-intents.js";
import { IntentError } from "./intent-error.js";
import { raise } from "./roll-intents.js";
import { applyEffects, d100, rollCredits, rollMaxHealth, rollSaves, rollStats, tableD10 } from "./rules/index.js";

// Creation's dice (PRD §5.12, CRW-02): every creation roll the server throws, in the open, the first time and again. A
// re-roll throws one step again (PRD #77): the Warden's whenever they like, a player's once per character and at once. A
// RESTART takes the character back to step 1: the Warden's at once, a player's once the Warden confirms it in PROMPTS.

const Step = z.enum(["stats", "saves", "health", "loadout", "trinket", "patch", "credits"]);
type TStep = z.infer<typeof Step>;

export const CreationIntents = {
  "character:creation-roll": z.object({ characterId: Id, step: Step, forgoLoadout: z.boolean().optional() }).strict(),
  /** PRD #77: a step thrown again, once it was thrown. A player's re-roll is one per character. */
  "character:creation-reroll": z.object({ characterId: Id, step: Step }).strict(),
  /** PRD #77: creation from zero. The Warden's is at once; a player's waits in PROMPTS for the Warden's CONFIRM or HOLD. */
  "character:creation-restart": z.object({ characterId: Id }).strict()
} as const;
export type CreationIntentName = keyof typeof CreationIntents;

const tableOf = (step: "trinket" | "patch") => (step === "trinket" ? "trinkets" : "patches");

/** Whether a step's dice were thrown: a first roll must not find them, a re-roll needs them. Typed by hand counts. */
function thrown(ctx: CharacterCtx, c: TCharacter, step: TStep): boolean {
  if (step === "stats" || step === "saves" || step === "health") return rolled[step](c);
  if (step === "loadout") return loadoutOf(ctx.state, c) === "rolled";
  if (step === "credits") return c.credits > 0;
  return c[step] !== "";
}

/**
 * New dice with what came after the old ones kept (the class's numbers, a Warden's edit), so a re-roll after the class
 * changes only the dice. A first roll has nothing after it: the sheet still reads 0.
 */
function keepAfter<T extends Record<string, number>>(now: T, was: T | undefined, dice: T): T {
  return Object.fromEntries(Object.entries(dice).map(([k, v]) => [k, Math.max(0, v + now[k]! - (was?.[k] ?? 0))])) as T;
}

/** A step's dice, thrown and set on the sheet. `again`: it was thrown before, and this replaces it. The caller checks the rest. */
function throwStep(ctx: CharacterCtx, c: TCharacter, step: TStep, again: boolean, forgoLoadout = false): Fact[] {
  let rolls: Fact[];
  let patch: Partial<TCharacter>;
  // A re-roll keeps what came after the dice by the dice it replaces: a sheet rolled before they were kept has none.
  const was = <K extends "stats" | "saves">(key: K): TCharacter[K] | undefined => {
    const dice = c.dice?.[key] as TCharacter[K] | undefined;
    if (again && !dice) throw new IntentError("CANNOT_REROLL");
    return dice;
  };
  switch (step) {
    case "stats": {
      const r = rollStats(ctx.rng);
      rolls = rollFacts(ctx, c, r.rolls);
      patch = { stats: keepAfter(c.stats, was("stats"), r.stats), dice: { ...c.dice, stats: r.stats } };
      break;
    }
    case "saves": {
      const r = rollSaves(ctx.rng);
      rolls = rollFacts(ctx, c, r.rolls);
      patch = { saves: keepAfter(c.saves, was("saves"), r.saves), dice: { ...c.dice, saves: r.saves } };
      break;
    }
    case "health": {
      const r = rollMaxHealth(ctx.rng);
      rolls = rollFacts(ctx, c, [r]);
      patch = { health: { current: r.total, max: r.total } };
      break;
    }
    case "loadout": {
      // d10 on the class's table (§5.12 step 8). In creation the gear is the loadout's: a re-roll replaces it whole.
      const roll = tableD10(ctx.rng);
      const entry = entryAt(tablesOf(ctx.pack, ctx.state.room.settings)?.loadouts?.[c.classId], roll);
      if (!entry) throw new IntentError("NO_TABLE");
      // A loadout carries gear; anything else in its entry is ignored (no die rolls off the log).
      const kit = entry.effects.filter((e) => e.type === "armor" || e.type === "weapon" || e.type === "item");
      const bare = again ? { armor: null, weapons: [], inventory: [] } : {};
      const r = applyEffects({ ...c, ...bare }, kit, ctx.rng, { source: "other", label: "LOADOUT", newId: ctx.newId });
      rolls = [tableRoll(ctx, c, "loadout", "d10", roll, `loadouts:${c.classId}`)];
      patch = { ...bare, ...r.patch, loadout: "rolled" };
      break;
    }
    case "trinket":
    case "patch": {
      // d100 each (§5.12 step 8); the entry's title is the keepsake.
      const roll = d100(ctx.rng).value;
      const entry = entryAt(tablesOf(ctx.pack, ctx.state.room.settings)?.[tableOf(step)], roll);
      if (!entry) throw new IntentError("NO_TABLE");
      rolls = [tableRoll(ctx, c, step, "d100", roll, tableOf(step))];
      patch = { [step]: entry.title.en.slice(0, 80) };
      break;
    }
    default: {
      // Credits: ×10, or ×100 for a loadout forgone; only the first ×100 roll forgoes it (OQ-25), a re-roll keeps the choice.
      const decided = loadoutOf(ctx.state, c);
      const forgo = again ? decided === "forgone" : forgoLoadout;
      const r = rollCredits(ctx.rng, forgo);
      rolls = rollFacts(ctx, c, [r]);
      patch = { credits: r.total, loadout: forgo ? "forgone" : decided };
    }
  }
  // The sheet it makes must be one (12 weapons, 60 items, scores in range), or nothing lands.
  if (!Character.safeParse({ ...c, ...patch }).success) throw new IntentError("IMPOSSIBLE_SHEET");
  return [...rolls, { t: "character:patched", characterId: c.id, patch }];
}

/**
 * Creation from zero (PRD #77): every roll and pick gone, back to step 1, and any waiting request for it answered. The
 * name, pronouns, notes, seat and the Warden's fields stay; a spent re-roll stays spent. The rolls stay in the LOG.
 */
export function restartFacts(ctx: CharacterCtx, c: TCharacter): Fact[] {
  const waiting = ctx.state.prompts.filter((p) => p.characterId === c.id && p.kind === "creationRestart");
  return [
    { t: "character:patched", characterId: c.id, patch: { ...blankSheet(), overrides: [], dice: null } },
    ...waiting.map((p): Fact => ({ t: "prompt:resolved", promptId: p.id }))
  ];
}

export function runCreationIntent(ctx: CharacterCtx, name: CreationIntentName, raw: unknown): Fact[] {
  const s = ctx.state;
  switch (name) {
    case "character:creation-roll": {
      const p = CreationIntents[name].parse(raw);
      const c = characterOf(s, p.characterId);
      mine(ctx, c);
      creating(c);
      // The loadout after the class, and once: rolled, or forgone for the ×100 credits, whichever came first.
      if (p.step === "loadout" && !rolled.class(c)) throw new IntentError("ROLL_FIRST");
      if (thrown(ctx, c, p.step)) throw new IntentError("ALREADY_ROLLED");
      const decided = loadoutOf(s, c);
      if ((p.step === "loadout" && decided === "forgone") || (p.step === "credits" && p.forgoLoadout && decided === "rolled")) throw new IntentError("LOADOUT_DECIDED");
      return throwStep(ctx, c, p.step, false, p.forgoLoadout);
    }
    case "character:creation-reroll": {
      const p = CreationIntents[name].parse(raw);
      const c = characterOf(s, p.characterId);
      mine(ctx, c);
      creating(c);
      if (!thrown(ctx, c, p.step)) throw new IntentError("ROLL_FIRST");
      // The Warden re-rolls as often as they like; a player once, spent as the dice fall.
      const player = ctx.role !== "warden";
      if (player && c.rerolled) throw new IntentError("REROLL_SPENT");
      return [...throwStep(ctx, c, p.step, true), ...(player ? [{ t: "character:patched", characterId: c.id, patch: { rerolled: true } } as Fact] : [])];
    }
    case "character:creation-restart": {
      const c = characterOf(s, CreationIntents[name].parse(raw).characterId);
      mine(ctx, c);
      creating(c);
      // A player asks; one request at a time, a repeat adds nothing (onePerCharacter).
      return ctx.role === "warden" ? restartFacts(ctx, c) : raise(ctx, c, "creationRestart", "requested", {}, null);
    }
  }
}
