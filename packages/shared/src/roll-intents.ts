import { z } from "zod";
import { Adv, cleanText, DiceFormula, Id, SaveKey, StatKey, type TAdv, type TCharacter, type TDemand, type TPrompt, type TRollLog } from "./entities.js";
import type { Fact } from "./facts.js";
import { type CharacterCtx, characterOf, isGone, isInPlay, liveCharacterOf, logRoll, mine, playerSeat } from "./character-intents.js";
import { IntentError } from "./intent-error.js";
import { type Consequences, SKILL_BONUS, afterCheck, check, combineAdv, gainStress, isSuccess, parseFormula, relieveStress, restSave, rollFormula, rollFormulaAdv } from "./rules/index.js";

// Rolls (PRD §5.3–5.6, ROL-01…06): the client says what to roll, the server rolls it, computes the target from the
// sheet and keeps the books: Stress +1 on a failure, and a prompt for the Warden when the fiction must decide
// (a panic due, Stress past 20). A demand (ROL-04) is a fact, so it survives a reconnect.

const Visibility = z.enum(["public", "warden"]);
const Label = cleanText(0, 40);

// No panic demands: a panic check goes through the Warden's prompt queue (panic:call, PAN-02/03), so it never fires
// without a confirm. The Demand entity still allows the kind.
const DemandRequest = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("stat"), key: StatKey, skillAllowed: z.boolean(), advantage: Adv.default("none"), label: Label.default("") }).strict(),
  z.object({ kind: z.literal("save"), key: SaveKey, skillAllowed: z.boolean(), advantage: Adv.default("none"), label: Label.default("") }).strict(),
  z.object({ kind: z.literal("rest"), key: z.null().default(null), skillAllowed: z.literal(false).default(false), advantage: Adv.default("none"), label: Label.default("") }).strict()
]);

export const RollIntents = {
  /**
   * A stat check or save (ROL-01). Never a target: the server computes it from the sheet. Answering a demand, the
   * demand says what to roll; `visibility` is the Warden's alone.
   */
  "roll:check": z
    .object({
      characterId: Id,
      kind: z.enum(["stat", "save"]).optional(),
      key: z.string().max(24).optional(),
      skillId: Id.nullable().optional(),
      advantage: Adv.default("none"),
      visibility: Visibility.optional(),
      demandId: Id.nullable().optional()
    })
    .strict(),
  /** The Rest Save (ROL-05): against the worst save. A player's own rolls straight; [+]/[-] are the Warden's. */
  "roll:rest": z.object({ characterId: Id, advantage: Adv.default("none"), visibility: Visibility.optional(), demandId: Id.nullable().optional() }).strict(),
  /** Damage (ROL-06): a weapon's formula, or one typed in. A player rolls for their own character. */
  "roll:damage": z
    .object({
      characterId: Id.nullable().optional(),
      weaponId: Id.optional(),
      formula: DiceFormula.optional(),
      advantage: Adv.default("none"),
      visibility: Visibility.optional(),
      label: Label.optional()
    })
    .strict(),
  /** Free dice (ROL-03): open for anyone, hidden for the Warden only. */
  "roll:free": z.object({ formula: DiceFormula, label: Label.default(""), visibility: Visibility.optional() }).strict(),
  /**
   * Warden only (WARDEN_ONLY in intents.ts): a roll asked of some or all crew (ROL-04). `disSeatIds`: the crew close
   * to an Android, who roll their Fear Save at [-] (§5.8, PAN-05).
   */
  "roll:demand": z.object({ seatIds: z.union([z.literal("all"), z.array(Id).min(1).max(8)]), request: DemandRequest, disSeatIds: z.array(Id).max(8).optional() }).strict(),
  /**
   * Warden only: Stress up or down by hand (OPS's stepper), relative so two quick presses are two steps. Past 20 the
   * excess becomes the overflow prompt, as any other gain (§5.6, R-023).
   */
  "stress:add": z
    .object({ characterId: Id.optional(), characterIds: z.array(Id).min(1).max(8).optional(), amount: z.number().int().min(-20).max(20).refine((n) => n !== 0) })
    .strict()
    .refine((p) => (p.characterId === undefined) !== (p.characterIds === undefined), { message: "one character, or a list of them" })
} as const;
export type RollIntentName = keyof typeof RollIntents;

/** Players roll in the open, so their own rolls reach them (§10.8); the Warden picks, by default the room's. */
function visibilityFor(ctx: CharacterCtx, asked: TRollLog["visibility"] | undefined): TRollLog["visibility"] {
  if (ctx.role === "warden") return asked ?? ctx.state.room.settings.defaultRollVisibility;
  if (asked === "warden") throw new IntentError("FORBIDDEN");
  return "public";
}

/** A demand's [+]/[-] for one seat: a seat close to an Android adds a [-] (§5.8), so a granted [+] cancels out. */
export const demandAdvantage = (d: TDemand, seatId: string | null): TAdv =>
  seatId !== null && d.disSeatIds?.includes(seatId) ? combineAdv(d.request.advantage === "adv", true) : d.request.advantage;

/** Only a character in play rolls: not one still in creation, nor a dead or retired one. */
export function inPlay(c: TCharacter) {
  if (!isInPlay(c)) throw new IntentError("NOT_ACTIVE");
}

/** The open demand a roll answers for this character's seat, if any; each seat answers once. */
function demandFor(ctx: CharacterCtx, c: TCharacter, demandId: string | null | undefined, kinds: TDemand["request"]["kind"][]): TDemand | null {
  if (!demandId) return null;
  const d = ctx.state.demands.find((x) => x.id === demandId);
  if (!d || !kinds.includes(d.request.kind)) throw new IntentError("NO_SUCH_DEMAND");
  if (c.seatId === null || !d.seatIds.includes(c.seatId)) throw new IntentError("NOT_DEMANDED");
  if (d.doneBy.includes(c.seatId)) throw new IntentError("ALREADY_ROLLED");
  return d;
}

/** The class's trauma response (§5.8), from the pack: "marine", "android", "scientist", "teamster"… */
export const traumaOf = (ctx: CharacterCtx, c: TCharacter) => ctx.pack?.classes.find((x) => x.id === c.classId)?.trauma.key ?? null;

/** Panic dues, trauma assists, overflows and RESTART requests are one per character and kind: bounded by the crew, they never fill the queue. */
export const onePerCharacter = (kind: TPrompt["kind"], payload: Record<string, unknown>) =>
  (kind === "panic" && payload.stage === "due") || kind === "panicRequest" || kind === "trauma" || kind === "stressOverflow" || kind === "creationRestart";

/**
 * A prompt for the Warden (PAN-01). The queue never drops a pending prompt, so it can't fill up with repeats: a
 * character has one pending panic check, one of each trauma assist, and one stress overflow per score, which a new
 * overflow adds to.
 */
export function raise(ctx: CharacterCtx, c: TCharacter, kind: TPrompt["kind"], reason: string, payload: Record<string, unknown>, rollId: string | null): Fact[] {
  const fresh: TPrompt = { id: ctx.newId(), kind, characterId: c.id, reason, payload, sourceRollId: rollId, ts: ctx.now };
  const same = onePerCharacter(kind, payload)
    ? ctx.state.prompts.find((p) => p.characterId === c.id && p.kind === kind && p.payload.stage === payload.stage && p.payload.trauma === payload.trauma && p.payload.key === payload.key)
    : undefined;
  if (!same) return [{ t: "prompt:raised", prompt: fresh }];
  if (kind !== "stressOverflow") return [];
  const amount = Number(same.payload.amount) + Number(payload.amount);
  return [{ t: "prompt:resolved", promptId: same.id }, { t: "prompt:raised", prompt: { ...fresh, payload: { ...payload, amount } } }];
}

/** Stress gained, never past 20: what goes over becomes an overflow prompt (§5.6). `key` is null when nothing was rolled. */
export function stressFacts(
  ctx: CharacterCtx,
  c: TCharacter,
  k: { stress: Consequences["stress"]; overflow: { key: string | null; amount: number } | null },
  rollId: string | null
): Fact[] {
  const facts: Fact[] = [];
  if (k.stress.current !== c.stress.current || k.stress.min !== c.stress.min) facts.push({ t: "character:patched", characterId: c.id, patch: { stress: k.stress } });
  if (k.overflow) facts.push(...raise(ctx, c, "stressOverflow", "stressOverflow", { ...k.overflow }, rollId));
  return facts;
}

/** What a check or save did to the sheet (§5.6), and the prompts it raises for the Warden (§5.7). */
function consequences(ctx: CharacterCtx, c: TCharacter, k: Consequences, rollId: string): Fact[] {
  return [...stressFacts(ctx, c, k, rollId), ...(k.panicDue ? raise(ctx, c, "panic", "critFailure", { stage: "due" }, rollId) : [])];
}

/** The Stress a roll changed on the sheet, for its log line: a relief floored at the minimum, nothing at 20. */
/**
 * A check's facts: its LOG line, what it did to the sheet, the Scientist's trauma (§5.8: when a Scientist fails a
 * Sanity Save, the Warden may give the crew close to them 1 Stress; a Rest Save made with Sanity that fails is one,
 * OQ-23), and the demand it answered.
 */
function checkFacts(ctx: CharacterCtx, c: TCharacter, roll: TRollLog, k: Consequences, d: TDemand | null): Fact[] {
  const scientist = roll.key === "sanity" && roll.outcome !== null && !isSuccess(roll.outcome) && traumaOf(ctx, c) === "scientist";
  return [{ t: "roll:logged", roll }, ...consequences(ctx, c, k, roll.id), ...(scientist ? raise(ctx, c, "trauma", "scientist", { trauma: "scientist" }, roll.id) : []), ...answered(d, c)];
}

/** A demand to these seats; those of `disSeatIds` among them roll at [-], close to an Android (§5.8). */
export const demandFacts = (ctx: CharacterCtx, seatIds: string[], request: TDemand["request"], disSeatIds: string[] = []): Fact[] => {
  const dis = disSeatIds.filter((id) => seatIds.includes(id));
  return [{ t: "demand:issued", demand: { id: ctx.newId(), seatIds, request, ...(dis.length ? { disSeatIds: dis } : {}), doneBy: [], ts: ctx.now } }];
};

/** Stress by hand or by a trauma, up (n > 0) or down: never past 20, the excess an overflow prompt (§5.6). */
export function stressBy(ctx: CharacterCtx, c: TCharacter, n: number, rollId: string | null): Fact[] {
  const g = n > 0 ? gainStress(c.stress, n) : { stress: relieveStress(c.stress, -n), overflow: 0 };
  return stressFacts(ctx, c, { stress: g.stress, overflow: g.overflow ? { key: null, amount: g.overflow } : null }, rollId);
}

const stressMade = (c: TCharacter, k: Consequences) => k.stress.current - c.stress.current || null;

const answered = (d: TDemand | null, c: TCharacter): Fact[] => (d && c.seatId ? [{ t: "demand:resolved", demandId: d.id, seatId: c.seatId }] : []);

/**
 * A stat check or save (§5.3): stat or save + at most one skill, from the sheet; its LOG line, its Stress and its
 * prompts. Also the puzzles' skill rolls (PUZ-09), which read `roll` for the outcome.
 */
export function checkRoll(
  ctx: CharacterCtx,
  c: TCharacter,
  p: { kind: "stat" | "save"; key: z.infer<typeof StatKey> | z.infer<typeof SaveKey>; skill: TRollLog["skill"]; advantage: TAdv; label: string; visibility: TRollLog["visibility"] },
  d: TDemand | null = null
): { roll: TRollLog; facts: Fact[] } {
  const score = p.kind === "stat" ? c.stats[p.key as z.infer<typeof StatKey>] : c.saves[p.key as z.infer<typeof SaveKey>];
  const target = score + (p.skill?.bonus ?? 0);
  const r = check(target, p.advantage, ctx.rng);
  const k = afterCheck(c.stress, r.outcome, p.key);
  const roll = logRoll(ctx, c, {
    kind: p.kind,
    key: p.key,
    label: p.label,
    skill: p.skill,
    formula: "d100",
    dice: r.dice,
    kept: r.kept,
    target,
    advantage: p.advantage,
    total: r.kept,
    outcome: r.outcome,
    visibility: p.visibility,
    demandId: d?.id ?? null,
    stress: stressMade(c, k)
  });
  return { roll, facts: checkFacts(ctx, c, roll, k, d) };
}

export function runRollIntent(ctx: CharacterCtx, name: RollIntentName, raw: unknown): Fact[] {
  const s = ctx.state;
  switch (name) {
    case "roll:check": {
      const p = RollIntents[name].parse(raw);
      const c = characterOf(s, p.characterId);
      mine(ctx, c);
      inPlay(c);
      const visibility = visibilityFor(ctx, p.visibility);
      const d = demandFor(ctx, c, p.demandId, ["stat", "save"]);
      const kind = d ? d.request.kind : p.kind;
      const asked = d ? d.request.key : p.key;
      if ((kind !== "stat" && kind !== "save") || !asked) throw new IntentError("BAD_PAYLOAD");
      const advantage = d ? demandAdvantage(d, c.seatId) : p.advantage;
      let skill: TRollLog["skill"] = null;
      if (p.skillId) {
        if (d && !d.request.skillAllowed) throw new IntentError("SKILL_NOT_ALLOWED");
        const owned = c.skills.find((x) => x.id === p.skillId);
        if (!owned) throw new IntentError("NO_SUCH_SKILL");
        skill = { name: owned.name, bonus: SKILL_BONUS[owned.tier] };
      }
      const key = kind === "stat" ? StatKey.parse(asked) : SaveKey.parse(asked);
      return checkRoll(ctx, c, { kind, key, skill, advantage, label: d?.request.label ?? "", visibility }, d).facts;
    }

    case "roll:rest": {
      const p = RollIntents[name].parse(raw);
      const c = characterOf(s, p.characterId);
      mine(ctx, c);
      inPlay(c);
      const visibility = visibilityFor(ctx, p.visibility);
      const d = demandFor(ctx, c, p.demandId, ["rest"]);
      // §5.6: [+]/[-] on a Rest Save are the Warden's call, made by rolling it or by asking for it with a demand.
      if (!d && ctx.role !== "warden" && p.advantage !== "none") throw new IntentError("FORBIDDEN");
      const advantage = d ? demandAdvantage(d, c.seatId) : p.advantage;
      const r = restSave(c.saves, c.stress, advantage, ctx.rng);
      const roll = logRoll(ctx, c, {
        kind: "rest",
        key: r.key,
        label: d?.request.label ?? "",
        formula: "d100",
        dice: r.roll.dice,
        kept: r.roll.kept,
        target: r.target,
        advantage,
        total: r.roll.kept,
        outcome: r.roll.outcome,
        visibility,
        demandId: d?.id ?? null,
        stress: stressMade(c, r)
      });
      return checkFacts(ctx, c, roll, r, d);
    }

    case "roll:damage": {
      const p = RollIntents[name].parse(raw);
      const c = p.characterId ? characterOf(s, p.characterId) : null;
      if (c) {
        mine(ctx, c);
        inPlay(c);
      } else if (ctx.role !== "warden") throw new IntentError("BAD_PAYLOAD");
      const visibility = visibilityFor(ctx, p.visibility);
      const weapon = p.weaponId ? c?.weapons.find((w) => w.id === p.weaponId) : undefined;
      if (p.weaponId && !weapon) throw new IntentError("NO_SUCH_WEAPON");
      const formula = weapon?.damage ?? p.formula;
      if (!formula) throw new IntentError("BAD_PAYLOAD");
      // Both schemas hold only what the parser accepts (DiceFormula), so this never falls through.
      const r = rollFormulaAdv(parseFormula(formula)!, p.advantage, ctx.rng);
      const label = p.label || weapon?.name || "";
      const roll = logRoll(ctx, c, { kind: "damage", label, formula, dice: r.rolls.flatMap((x) => x.dice), total: r.total, advantage: p.advantage, visibility });
      return [{ t: "roll:logged", roll }];
    }

    case "roll:free": {
      const p = RollIntents[name].parse(raw);
      const visibility = visibilityFor(ctx, p.visibility);
      const r = rollFormula(parseFormula(p.formula)!, ctx.rng);
      return [{ t: "roll:logged", roll: logRoll(ctx, null, { kind: "free", label: p.label, formula: p.formula, dice: r.dice, total: r.total, visibility }) }];
    }

    case "roll:demand": {
      const p = RollIntents[name].parse(raw);
      // Only crew with a character in play can answer: "all" means them, and a named seat must be one.
      const ready = (seatId: string) => {
        const c = liveCharacterOf(s, playerSeat(s, seatId));
        return c !== null && c.status !== "creating";
      };
      const seatIds =
        p.seatIds === "all"
          ? s.seats.filter((x) => x.role === "player" && ready(x.id)).map((x) => x.id)
          : [...new Set(p.seatIds)].map((id) => {
              if (!ready(id)) throw new IntentError("NOT_ACTIVE");
              return id;
            });
      if (seatIds.length === 0) throw new IntentError("NO_CREW");
      // Past 50 pending, runIntent refuses it (ROL-04).
      return demandFacts(ctx, seatIds, p.request, p.disSeatIds);
    }

    case "stress:add": {
      const p = RollIntents[name].parse(raw);
      // One or several (the command line's /stress all) in one intent: all of them land, or none (deep review R-019).
      const ids = p.characterIds ? [...new Set(p.characterIds)] : [p.characterId!];
      return ids.flatMap((id) => {
        const c = characterOf(s, id);
        if (isGone(c)) throw new IntentError("NOT_ACTIVE");
        return stressBy(ctx, c, p.amount, null);
      });
    }
  }
}
