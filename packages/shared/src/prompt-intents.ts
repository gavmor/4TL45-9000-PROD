import { z } from "zod";
import { entryAt, tablesOf } from "./pack.js";
import { Adv, Character, cleanText, Effect, Id, LIMITS, SaveKey, StatKey, type TCharacter, type TPrompt } from "./entities.js";
import type { Fact } from "./facts.js";
import { type CharacterCtx, characterOf, creating, isGone, isInPlay, liveCharacterOf, logRoll, mine, playerSeat, reseat } from "./character-intents.js";
import { restartFacts } from "./creation-intents.js";
import { IntentError } from "./intent-error.js";
import { applyEffects, combineAdv, panicCheck } from "./rules/index.js";
import { deathSaveFacts } from "./damage-intents.js";
import { demandFacts, inPlay, raise, stressBy, traumaOf } from "./roll-intents.js";

// The Warden's prompt queue (PRD §5.7, §5.8, PAN-01…05): the engine proposes, the Warden decides. A prompt never
// resolves by itself: CONFIRM (with ADJUST options) acts, HOLD drops it without rolling anything.

export const PromptIntents = {
  /** Warden only: a panic check due for one, several or all crew (PAN-03). It waits for CONFIRM like any other. */
  "panic:call": z
    .object({
      characterIds: z.union([z.literal("all"), z.array(Id).min(1).max(8)]),
      reason: cleanText(0, 120).default("")
    })
    .strict(),
  /** A player asks for a panic check on their own character (PAN-07). It waits in the queue: CONFIRM rolls it, HOLD drops it. */
  "panic:request": z.object({ characterId: Id }).strict(),
  /** Warden only. The options apply to the prompt's kind; the others are ignored. */
  "prompt:resolve": z
    .object({
      promptId: Id,
      action: z.enum(["confirm", "hold"]),
      /** Panic: [+]/[-] the Warden grants, and the Teamster's once-a-session [+] (§5.8). */
      advantage: Adv.default("none"),
      teamster: z.boolean().default(false),
      /** Stress overflow: the stat or save that pays, if not the one proposed. */
      key: z.union([StatKey, SaveKey]).optional(),
      /** A table entry's effects (panic, wound, death save outcome) as the Warden adjusted them. */
      effects: z.array(Effect).max(8).optional(),
      /** Trauma assists: the crew close to the character (§5.14: the Warden's judgment). */
      seatIds: z.array(Id).max(8).optional(),
      /** A Marine's assist: those of `seatIds` also close to an Android, whose Fear Save is at [-] (§5.8, deep review R-007). */
      disSeatIds: z.array(Id).max(8).optional(),
      characterIds: z.array(Id).max(8).optional()
    })
    .strict()
} as const;
export type PromptIntentName = keyof typeof PromptIntents;

const PanicPayload = z.object({ stage: z.enum(["due", "effects"]), entry: z.number().int().optional(), effects: z.array(Effect).default([]) });
const OverflowPayload = z.object({ key: z.union([StatKey, SaveKey]).nullable(), amount: z.number().int().min(1) });
const TraumaPayload = z.object({ trauma: z.string() });
const EffectsPayload = z.object({ effects: z.array(Effect).default([]) });

/** Crew in play named by the Warden: each must be a character not in creation, dead or retired. */
export function crewIn(ctx: CharacterCtx, ids: string[]): TCharacter[] {
  return [...new Set(ids)].map((id) => {
    const c = characterOf(ctx.state, id);
    inPlay(c);
    return c;
  });
}

const panicWaiting = (p: TPrompt) => p.kind === "panicRequest" || (p.kind === "panic" && p.payload.stage === "due");

/** CONFIRM on a panic due (or a player's request for one): the d20 against current Stress (§5.7). A panic raises its entry's effects, to confirm. */
function rollPanic(ctx: CharacterCtx, c: TCharacter, pr: TPrompt, p: z.infer<(typeof PromptIntents)["prompt:resolve"]>): Fact[] {
  inPlay(c);
  const s = ctx.state;
  const facts: Fact[] = [];
  // The Teamster's [+] on top of a granted [+] adds nothing, so it isn't spent (R-022).
  const teamster = p.teamster && p.advantage !== "adv";
  if (teamster) {
    if (traumaOf(ctx, c) !== "teamster") throw new IntentError("NOT_TEAMSTER");
    if (c.traumaUsedInSession === s.room.session) throw new IntentError("TRAUMA_USED");
    facts.push({ t: "character:patched", characterId: c.id, patch: { traumaUsedInSession: s.room.session } });
  }
  const advantage = combineAdv(p.advantage === "adv" || teamster, p.advantage === "dis");
  const r = panicCheck(c.stress.current, advantage, ctx.rng);
  const roll = logRoll(ctx, c, {
    kind: "panic",
    // A called panic's reason (120) is cut to the roll's label (40, R-005).
    label: pr.reason === "called" ? String(pr.payload.note ?? "").slice(0, 40) : "",
    formula: "d20",
    dice: r.dice,
    kept: r.kept,
    // The number to beat: a d20 greater than Stress holds. Held reads as a success in the LOG, a panic as a failure.
    target: c.stress.current,
    advantage,
    total: r.kept,
    outcome: r.held ? "success" : "failure",
    tableRef: r.entry === null ? null : { table: "panic", entry: r.entry },
    // Everyone gets a LOG line (PAN-02); the takeover shows on the character's own terminal.
    visibility: "public"
  });
  facts.unshift({ t: "roll:logged", roll });
  // One roll answers every panic check the character had waiting: a called one and their own request (PAN-07).
  for (const x of s.prompts) if (x.characterId === c.id && panicWaiting(x)) facts.push({ t: "prompt:resolved", promptId: x.id });
  if (r.entry !== null) {
    const entry = entryAt(tablesOf(ctx.pack, ctx.state.room.settings)?.panic, r.entry);
    facts.push(...raise(ctx, c, "panic", "panicked", { stage: "effects", entry: r.entry, effects: entry?.effects ?? [] }, roll.id));
    // §5.8: when a Marine panics, the crew close to them make Fear Saves.
    if (traumaOf(ctx, c) === "marine") facts.push(...raise(ctx, c, "trauma", "marine", { trauma: "marine" }, roll.id));
  }
  return facts;
}

/** CONFIRM on a table entry (a panic, a wound, a death save's outcome): its effects, as adjusted, land on the sheet. */
function applyPrompted(ctx: CharacterCtx, c: TCharacter, pr: TPrompt, effects: z.infer<typeof Effect>[], kind: "panic" | "wound" | "death"): Fact[] {
  const label = `${kind.toUpperCase()} ${String(pr.payload.entry ?? pr.payload.result ?? "")}`.trim();
  const r = applyEffects(c, effects, ctx.rng, { source: kind === "panic" ? "panic" : "wound", label, newId: ctx.newId });
  const logs: Fact[] = r.rolls.map((x) => ({
    t: "roll:logged",
    roll: logRoll(ctx, c, { kind, label: "effect", formula: x.formula, dice: x.dice, total: x.total, visibility: "public" })
  }));
  // A sheet holds 20 conditions (entities): past that the Warden removes one first, and the prompt stays pending.
  if ((r.patch.conditions?.length ?? 0) > LIMITS.sheet.conditions) throw new IntentError("TOO_MANY_CONDITIONS");
  const next = { ...c, ...r.patch };
  // And every other bound of a sheet (12 weapons, 60 items): a sheet that broke one would fail every later edit.
  if (!Character.safeParse(next).success) throw new IntentError("IMPOSSIBLE_SHEET");
  // "Death save now": the hidden d10, as the damage flow rolls it, which makes the character dying. "In N rounds" is
  // the patch's deathSaveIn, which ADVANCE ROUND counts down (combat-intents.ts).
  const saves = r.deathSave ? deathSaveFacts(ctx, next) : [];
  // An entry that brings a dead or retired character back (dying counts) follows the same seat rule as the Warden's
  // undo (CRW-01), so a seat never holds two (audit A09).
  const revive = isGone(c) && (!isGone(next) || saves.length > 0);
  const facts: Fact[] = [...(revive ? reseat(ctx, c) : []), ...logs];
  if (Object.keys(r.patch).length) facts.push({ t: "character:patched", characterId: c.id, patch: r.patch });
  if (r.overflow) facts.push(...raise(ctx, next, "stressOverflow", "stressOverflow", { key: null, amount: r.overflow }, pr.sourceRollId));
  facts.push(...saves);
  return facts;
}

export function runPromptIntent(ctx: CharacterCtx, name: PromptIntentName, raw: unknown): Fact[] {
  const s = ctx.state;
  switch (name) {
    case "panic:call": {
      const p = PromptIntents[name].parse(raw);
      const crew =
        p.characterIds === "all"
          ? s.characters.filter((c): c is TCharacter => c.seatId !== null && isInPlay(c))
          : crewIn(ctx, p.characterIds);
      if (crew.length === 0) throw new IntentError("NO_CREW");
      return crew.flatMap((c) => raise(ctx, c, "panic", "called", { stage: "due", note: p.reason }, null));
    }

    case "panic:request": {
      const c = characterOf(s, PromptIntents[name].parse(raw).characterId);
      mine(ctx, c);
      inPlay(c);
      // One at a time, and none while a panic check is already due: a repeat adds nothing.
      if (s.prompts.some((x) => x.characterId === c.id && panicWaiting(x))) return [];
      return raise(ctx, c, "panicRequest", "requested", {}, null);
    }

    case "prompt:resolve": {
      const p = PromptIntents[name].parse(raw);
      const pr = s.prompts.find((x) => x.id === p.promptId);
      if (!pr) throw new IntentError("NO_SUCH_PROMPT");
      const done: Fact = { t: "prompt:resolved", promptId: pr.id };
      if (p.action === "hold") return [done];
      const c = characterOf(s, pr.characterId);
      switch (pr.kind) {
        case "panic": {
          const panic = PanicPayload.parse(pr.payload);
          return panic.stage === "due" ? rollPanic(ctx, c, pr, p) : [...applyPrompted(ctx, c, pr, p.effects ?? panic.effects, "panic"), done];
        }
        case "panicRequest":
          return rollPanic(ctx, c, pr, p);
        case "creationRestart":
          // PRD #77: the player's request, confirmed. A character committed meanwhile can't go back (HOLD drops it).
          creating(c);
          return restartFacts(ctx, c);
        case "stressOverflow": {
          // §5.6: the excess comes off the most relevant stat or save; the Warden confirms which.
          const o = OverflowPayload.parse(pr.payload);
          const key = p.key ?? o.key;
          if (!key) throw new IntentError("PICK_A_SCORE");
          const patch = key in c.stats
            ? { stats: { ...c.stats, [key]: Math.max(0, c.stats[key as keyof TCharacter["stats"]] - o.amount) } }
            : { saves: { ...c.saves, [key]: Math.max(0, c.saves[key as keyof TCharacter["saves"]] - o.amount) } };
          return [{ t: "character:patched", characterId: c.id, patch }, done];
        }
        case "trauma": {
          const { trauma } = TraumaPayload.parse(pr.payload);
          if (trauma === "marine") {
            // Fear Saves for the crew close to the Marine: one demand they answer from their terminals.
            const seatIds = [...new Set(p.seatIds ?? [])]
              .filter((seat) => seat !== c.seatId)
              .map((seat) => {
                const x = liveCharacterOf(s, playerSeat(s, seat));
                if (!x || x.status === "creating") throw new IntentError("NOT_ACTIVE");
                return seat;
              });
            if (seatIds.length === 0) return [done];
            const request = { kind: "save" as const, key: "fear", skillAllowed: false, advantage: "none" as const, label: "" };
            // Close to an Android too: that Fear Save is at [-] (§5.8), as DEMAND's own (`roll:demand`).
            return [...demandFacts(ctx, seatIds, request, p.disSeatIds), done];
          }
          if (trauma === "scientist") {
            // +1 Stress to the crew close to the Scientist, overflow included.
            const crew = crewIn(ctx, p.characterIds ?? []).filter((x) => x.id !== c.id);
            return [...crew.flatMap((x) => stressBy(ctx, x, 1, pr.sourceRollId)), done];
          }
          return [done];
        }
        case "woundEffects":
        case "deathSave": {
          // A wound's entry, or the outcome of a revealed death save; with the generic pack the Warden writes it (ADJUST).
          const { effects } = EffectsPayload.parse(pr.payload);
          return [...applyPrompted(ctx, c, pr, p.effects ?? effects, pr.kind === "woundEffects" ? "wound" : "death"), done];
        }
      }
    }
  }
}
