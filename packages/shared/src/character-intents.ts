import { z } from "zod";
import { tablesOf } from "./pack.js";
import { Character, cleanText, Id, StatKey, type TCharacter, type TRollLog, type TRoomState, type TSeat } from "./entities.js";
import type { Fact, RoomEvent } from "./facts.js";
import type { TContentPack } from "./pack.js";
import { type CreationRoll, type Rng, applyClass, skillsLeft } from "./rules/index.js";
import { stripControl } from "./factories.js";
import { IntentError } from "./intent-error.js";
import { merge3 } from "./merge.js";

// Characters (PRD §5.12, CRW-01…03, CRW-05, CRW-07): roster entities independent of seats. Creation follows the
// book's order, every die rolled here and logged for the table: create → stats → saves → class (seeing the
// rolls) → Health → loadout, trinket, patch (pack tables) → credits → COMMIT. Sheet edits respect SHEET LOCK.

/** What a character intent needs beyond the room: dice, ids, the clock and the content pack. */
export interface CharacterCtx {
  state: TRoomState;
  seatId: string;
  role: "warden" | "player";
  rng: Rng;
  newId: () => string;
  now: number;
  pack: TContentPack | null;
  /** REP-05/REP-03: the room's log, read by a restore (a save point's or a moment's room is that log replayed). */
  log?: () => RoomEvent[];
}

/** A short name people read: a callsign or a character's name. Control characters never reach the table. */
export const Name = cleanText(1, 40);
/** "WARDEN" is how the console signs its lines: the crew can't borrow it. */
export const crewName = (name: string) => (/^warden$/i.test(name) ? "CREW" : name);
const Pronouns = cleanText(0, 20);

/** Every string of a parsed value without its control characters, line breaks and tabs aside (`stripControl`). */
const scrub = <T>(v: T): T =>
  (typeof v === "string" ? stripControl(v)
  : Array.isArray(v) ? v.map(scrub)
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x)]))
  : v) as T;

/** Every field but identity, status and the server's bookkeeping (CRW-03); merged and re-validated as a whole Character. */
const CharacterPatch = Character.omit({ id: true, seatId: true, status: true, loadout: true, deathSaveIn: true, dice: true, rerolled: true }).extend({ name: Name.transform(crewName), pronouns: Pronouns }).partial().strict();

export const CharacterIntents = {
  /** A player creates their own; the Warden creates one for a seat, or unassigned (a pre-rolled crew member). */
  "character:create": z.object({ name: Name.transform(crewName).optional(), pronouns: Pronouns.optional(), seatId: Id.nullable().optional() }).strict(),
  "character:creation-class": z.object({ characterId: Id, classId: z.string().min(1).max(24), picks: z.array(StatKey).max(4).default([]) }).strict(),
  "character:commit": z.object({ characterId: Id }).strict(),
  /**
   * `base`: the patched fields as the sender last saw them. With it the server merges the patch over what play did
   * since (merge3), in the same step as the write, so a change landing while the edit travelled is never overwritten.
   */
  "character:update": z.object({ characterId: Id, patch: CharacterPatch, base: CharacterPatch.optional() }).strict(),
  /** Warden only (WARDEN_ONLY in intents.ts). */
  "character:assign": z.object({ characterId: Id, seatId: Id.nullable() }).strict(),
  "character:claim": z.object({ characterId: Id }).strict(),
  /** Warden only (WARDEN_ONLY in intents.ts). */
  "character:status": z.object({ characterId: Id, status: Character.shape.status }).strict()
} as const;
export type CharacterIntentName = keyof typeof CharacterIntents;

// SHEET LOCK (CRW-03) guards a player's core fields. Two kinds, because creation can happen mid-session:
/** What the dice and the pack set (CRW-02), plus the max values: with the lock on, only the server changes them. */
const ROLLED = ["stats", "saves", "classId"] as const;
/**
 * What guided creation enters by hand: skills and armor, and weapons beyond their ammo. Open while creating, so a
 * character made mid-session can finish; then locked like the rest (OQ-21).
 */
const BY_HAND = ["skills", "armor"] as const;
/** Warden-only fields, lock or not (CRW-11's traits and marks included; CRW-09's training, Andrés' call). */
const WARDEN_FIELDS = ["claimable", "highScore", "traumaUsedInSession", "traits", "overrides", "training"] as const;
export const GONE: TCharacter["status"][] = ["dead", "retired"];
/** Dead or retired: off the table for good unless the Warden undoes it (roster cards included). */
export const isGone = (c: { status: TCharacter["status"] }) => GONE.includes(c.status);
/** In play: made (no longer in creation), and not dead or retired. */
export const isInPlay = (c: { status: TCharacter["status"] }) => c.status !== "creating" && !isGone(c);

/** Ammo is a trackable (CRW-03): a weapons patch that only changes shots or spare magazines isn't a core edit. */
const onlyAmmo = (next: TCharacter["weapons"], prev: TCharacter["weapons"]) =>
  next.length === prev.length &&
  next.every((w, i) => (Object.keys(w) as (keyof typeof w)[]).every((k) => k === "shots" || k === "spareMags" || w[k] === prev[i]?.[k]));

/** What play changes on a row the Warden marked (CRW-11): ammo, a quantity, a destroyed armor. The rest is as given. */
export const PLAY_FIELDS = { skills: [], weapons: ["shots", "spareMags"], inventory: ["qty"], armor: ["destroyed"] } as const;
const asGiven = (x: object, y: object, play: readonly string[]) =>
  Object.keys({ ...x, ...y }).every((k) => k === "override" || play.includes(k) || (x as Record<string, unknown>)[k] === (y as Record<string, unknown>)[k]);

/**
 * A row with the WARDEN OVERRIDE mark its edit may keep (CRW-11): the Warden's mark stays only while the row is as the
 * Warden gave it, play fields aside. The creation wizards rebuild rows this way.
 */
export const keepMark = <T extends { override?: boolean }>(row: T, given: T | null | undefined, play: readonly string[] = []): T => ({
  ...row,
  override: given?.override && asGiven(row, given, play) ? true : undefined
});

/** Every mark on a player's rows is one the Warden left there, on a row still as given (CRW-11). */
const marksKept = <T extends { id: string; override?: boolean }>(next: T[] | undefined, prev: T[], play: readonly string[]) =>
  !next?.some((x) => x.override && !prev.some((y) => y.id === x.id && y.override && asGiven(x, y, play)));

export const characterOf = (s: TRoomState, id: string): TCharacter => {
  // Server state always holds full characters; the roster projection exists only in player views.
  const c = s.characters.find((x) => x.id === id) as TCharacter | undefined;
  if (!c) throw new IntentError("NO_SUCH_CHARACTER");
  return c;
};

/**
 * A seat's character that still counts (CRW-01: one per seat; dead and retired ones don't). Read from the roster,
 * not the seat's pointer, which an older character's revival once left on a dead replacement.
 */
export const liveCharacterOf = (s: TRoomState, seat: TSeat) =>
  (s.characters.find((x) => x.seatId === seat.id && !isGone(x)) as TCharacter | undefined) ?? null;

/** A dead or retired character coming back takes its seat again, unless the seat has another live one (CRW-01). */
export function reseat(ctx: CharacterCtx, c: TCharacter): Fact[] {
  const seat = ctx.state.seats.find((x) => x.id === c.seatId);
  if (!seat) return [];
  const other = liveCharacterOf(ctx.state, seat);
  if (other && other.id !== c.id) throw new IntentError("SEAT_TAKEN");
  return [{ t: "character:assigned", characterId: c.id, seatId: seat.id }];
}

export const playerSeat = (s: TRoomState, seatId: string) => {
  const seat = s.seats.find((x) => x.id === seatId);
  if (!seat || seat.role !== "player") throw new IntentError("NO_SUCH_SEAT");
  return seat;
};

/** Players act on their own character only; the Warden on any. */
export const mine = (ctx: CharacterCtx, c: TCharacter) => {
  if (ctx.role !== "warden" && c.seatId !== ctx.seatId) throw new IntentError("FORBIDDEN");
};

export const creating = (c: TCharacter) => {
  if (c.status !== "creating") throw new IntentError("NOT_CREATING");
};

/**
 * The loadout choice (§5.12 step 8), kept on the character: START SESSION clears the log of rolls, and a choice read
 * from it once let a loadout be rolled twice. A character made before the field still reads it from the log.
 */
export const loadoutOf = (s: TRoomState, c: TCharacter): TCharacter["loadout"] => {
  if (c.loadout !== undefined) return c.loadout;
  const logged = (key: string, formula = "") => s.rolls.some((r) => r.characterId === c.id && r.kind === "creation" && r.key === key && r.formula.endsWith(formula));
  return logged("loadout") ? "rolled" : logged("credits", "x100") ? "forgone" : null;
};

export const rolled = {
  stats: (c: TCharacter) => Object.values(c.stats).some((v) => v > 0),
  saves: (c: TCharacter) => Object.values(c.saves).some((v) => v > 0),
  health: (c: TCharacter) => c.health.max > 0,
  class: (c: TCharacter) => c.classId !== ""
};

/** A roll for the log, signed by the asking seat and the character it's for (or the seat's name). */
export function logRoll(
  ctx: CharacterCtx,
  c: TCharacter | null,
  r: Pick<TRollLog, "kind" | "formula" | "dice" | "total" | "visibility"> & Partial<TRollLog>
): TRollLog {
  // Only the Warden signs as WARDEN: a crew roll from a seat no longer listed says CREW, never the Warden.
  const actorName = c?.name ?? ctx.state.seats.find((x) => x.id === ctx.seatId)?.displayName ?? (ctx.role === "warden" ? "WARDEN" : "CREW");
  const blank = { key: null, label: "", skill: null, kept: null, target: null, advantage: "none", outcome: null, tableRef: null, demandId: null, stress: null } as const;
  return { id: ctx.newId(), seatId: ctx.seatId, characterId: c?.id ?? null, actorName, ts: ctx.now, ...blank, ...r };
}

export function rollFacts(ctx: CharacterCtx, c: TCharacter, rolls: CreationRoll[]): Fact[] {
  // Creation is rolled in the open: the table sees every die (CRW-02).
  return rolls.map((r) => ({ t: "roll:logged", roll: logRoll(ctx, c, { kind: "creation", key: r.key, label: r.key, formula: r.formula, dice: r.dice, total: r.total, visibility: "public" }) }));
}

/** A creation roll read on a pack table, in the open like the rest (CRW-02). */
export const tableRoll = (ctx: CharacterCtx, c: TCharacter, key: string, formula: string, entry: number, table: string): Fact => ({
  t: "roll:logged",
  roll: logRoll(ctx, c, { kind: "creation", key, label: key, formula, dice: [entry], total: entry, tableRef: { table, entry }, visibility: "public" })
});

/**
 * §5.12 step 7 with a pack catalog: a skill taken (new, or changed) that names the catalog must exist there, at its
 * tier and under its name, with at least one of its prerequisites on the same sheet. A player picks only from the
 * catalog; the Warden may add a skill by name (a homebrew one, packRef null), or a catalog one with no
 * prerequisite asked (PRD #86: more than the book gives is the Warden's to grant), at any tier when marked WARDEN
 * OVERRIDE (CRW-11). What is already on the sheet, unchanged, stays: the Warden's
 * homebrew, or a skill from before the catalog. The generic pack has no catalog: free text.
 */
function checkSkills(ctx: CharacterCtx, c: TCharacter, skills: TCharacter["skills"]) {
  const catalog = ctx.pack?.skills ?? [];
  if (!catalog.length) return;
  const warden = ctx.role === "warden";
  // A player's picks lead from the book: the class's own skills and the other picks, never a Warden's override, as the
  // creation wizard's tree has it (CRW-11, Andrés 2026-10-11).
  const fixed = ctx.pack?.classes.find((x) => x.id === c.classId)?.skills.fixed ?? [];
  // A Warden's gift is judged by the sheet: a player's patch that drops the mark doesn't make it theirs (deep review R-008).
  const gift = (k: TCharacter["skills"][number]) => !!k.override || c.skills.some((x) => x.id === k.id && x.override);
  const ownedOf = (list: TCharacter["skills"]) => new Set(list.filter((k) => warden || !gift(k) || fixed.some((f) => f.skillId === k.packRef)).map((k) => k.packRef));
  const owned = ownedOf(skills);
  const before = ownedOf(c.skills);
  // Only the Warden's own edit takes a skill off its tier; a player's marked skill is checked as it stands.
  const free = (k: TCharacter["skills"][number]) => warden && !!k.override;
  const kept = (k: TCharacter["skills"][number]) => c.skills.some((x) => x.id === k.id && x.name === k.name && x.tier === k.tier && x.packRef === k.packRef);
  for (const k of skills) {
    if (kept(k)) {
      // A player can't take away the prerequisite a kept skill stood on (§5.5); one that never had it (the Warden's
      // homebrew, a skill from before the catalog) stays as it was (deep review R-009).
      const def = !warden && !gift(k) ? catalog.find((x) => x.id === k.packRef) : undefined;
      if (def?.prereqs.length && def.prereqs.some((q) => before.has(q)) && !def.prereqs.some((q) => owned.has(q))) throw new IntentError("MISSING_PREREQ");
      continue;
    }
    if (k.packRef === null) {
      if (ctx.role !== "warden") throw new IntentError("NO_SUCH_SKILL");
      continue;
    }
    const def = catalog.find((x) => x.id === k.packRef);
    if (!def || (!free(k) && def.tier !== k.tier) || (k.name !== def.name.en && k.name !== def.name.es)) throw new IntentError("NO_SUCH_SKILL");
    if (!warden && def.prereqs.length && !def.prereqs.some((q) => owned.has(q))) throw new IntentError("MISSING_PREREQ");
  }
}

/** The sheet a creation starts from, every roll and pick still to make: a new character's, and a RESTART's (PRD #77). */
export const blankSheet = () => ({
  classId: "",
  stats: { strength: 0, speed: 0, intellect: 0, combat: 0 },
  saves: { sanity: 0, fear: 0, body: 0 },
  health: { current: 0, max: 0 },
  wounds: { current: 0, max: 2 },
  stress: { current: 2, min: 2 },
  armor: null,
  bleeding: 0,
  skills: [],
  weapons: [],
  inventory: [],
  conditions: [],
  credits: 0,
  loadout: null,
  trinket: "",
  patch: ""
}) satisfies Partial<TCharacter>;

function blankCharacter(ctx: CharacterCtx, seatId: string | null, name: string, pronouns: string): TCharacter {
  return { id: ctx.newId(), seatId, claimable: false, status: "creating", name, pronouns, ...blankSheet(), highScore: 0, traumaUsedInSession: null, notes: "" };
}

export function runCharacterIntent(ctx: CharacterCtx, name: CharacterIntentName, raw: unknown): Fact[] {
  const s = ctx.state;
  switch (name) {
    case "character:create": {
      const p = CharacterIntents[name].parse(raw);
      // A player's character is theirs; the Warden picks a seat, or none.
      const seatId = ctx.role === "warden" ? (p.seatId ?? null) : ctx.seatId;
      if (ctx.role !== "warden" && p.seatId !== undefined && p.seatId !== ctx.seatId) throw new IntentError("FORBIDDEN");
      const seat = seatId ? playerSeat(s, seatId) : null;
      if (seat && liveCharacterOf(s, seat)) throw new IntentError("HAS_CHARACTER");
      const c = blankCharacter(ctx, seatId, p.name ?? seat?.displayName ?? "CREW", p.pronouns ?? "");
      return [{ t: "character:created", character: c }, ...(seatId ? [{ t: "character:assigned" as const, characterId: c.id, seatId }] : [])];
    }

    case "character:creation-class": {
      const p = CharacterIntents[name].parse(raw);
      const c = characterOf(s, p.characterId);
      mine(ctx, c);
      creating(c);
      // Chosen after seeing the rolls, as the book orders it; the class's numbers come from the pack.
      if (!rolled.stats(c) || !rolled.saves(c)) throw new IntentError("ROLL_FIRST");
      if (rolled.class(c)) throw new IntentError("ALREADY_CHOSEN");
      const cls = ctx.pack?.classes.find((x) => x.id === p.classId);
      if (!cls) throw new IntentError("NO_SUCH_CLASS");
      let applied;
      try {
        applied = applyClass({ stats: c.stats, saves: c.saves }, cls, p.picks);
      } catch {
        throw new IntentError("BAD_PICKS");
      }
      return [
        {
          t: "character:patched",
          characterId: c.id,
          patch: { classId: cls.id, stats: applied.stats, saves: applied.saves, wounds: { current: 0, max: applied.maxWounds } }
        }
      ];
    }

    case "character:commit": {
      const p = CharacterIntents[name].parse(raw);
      const c = characterOf(s, p.characterId);
      mine(ctx, c);
      creating(c);
      if (!rolled.stats(c) || !rolled.saves(c) || !rolled.class(c) || !rolled.health(c)) throw new IntentError("INCOMPLETE");
      // Under SHEET LOCK a player's character takes exactly its class's skills (Q-01, 2026-10-06); the Warden may make
      // any sheet (homebrew, advanced characters).
      const cls = ctx.pack?.classes.find((x) => x.id === c.classId);
      if (ctx.role !== "warden" && s.room.settings.sheetLock && cls && skillsLeft(cls, c.skills, ctx.pack?.skills ?? []) !== 0) throw new IntentError("SKILL_BUDGET");
      return [{ t: "character:status", characterId: c.id, status: "active" }];
    }

    case "character:update": {
      const p = CharacterIntents[name].parse(raw);
      const c = characterOf(s, p.characterId);
      mine(ctx, c);
      // Every text of the sheet loses its control characters (line breaks and tabs aside), as every other intent's does:
      // a weapon's name is a public LOG line's label (deep review R-017).
      const base = p.base as Record<string, unknown> | undefined;
      const sheet = c as unknown as Record<string, unknown>;
      const merged = base ? Object.fromEntries(Object.entries(p.patch).map(([k, mine]) => [k, k in base ? merge3(base[k], mine, sheet[k]) : mine])) : p.patch;
      const patch = scrub(merged as typeof p.patch);
      if (ctx.role !== "warden") {
        const keys = Object.keys(patch);
        const has = (fields: readonly string[]) => keys.some((k) => fields.includes(k));
        if (has(WARDEN_FIELDS)) throw new IntentError("FORBIDDEN");
        // A marked stat or save is the Warden's number: a player's change to it would keep a badge vouching for theirs (R-016).
        const marked = (next: Record<string, number> | undefined, was: Record<string, number>) => !!next && !!c.overrides?.some((k) => k in next && next[k] !== was[k]);
        // The marks are the Warden's (CRW-11): a player's edit keeps one only on a row left as given, and never makes one.
        if (
          marked(patch.stats, c.stats) ||
          marked(patch.saves, c.saves) ||
          !marksKept(patch.skills, c.skills, PLAY_FIELDS.skills) ||
          !marksKept(patch.weapons, c.weapons, PLAY_FIELDS.weapons) ||
          !marksKept(patch.inventory, c.inventory, PLAY_FIELDS.inventory) ||
          (patch.armor?.override && !(c.armor?.override && asGiven(patch.armor, c.armor, PLAY_FIELDS.armor)))
        ) {
          throw new IntentError("FORBIDDEN");
        }
        const rolled =
          has(ROLLED) ||
          (patch.health !== undefined && patch.health.max !== c.health.max) ||
          (patch.wounds !== undefined && patch.wounds.max !== c.wounds.max) ||
          (patch.stress !== undefined && patch.stress.min !== c.stress.min);
        const byHand = has(BY_HAND) || (patch.weapons !== undefined && !onlyAmmo(patch.weapons, c.weapons));
        // While creating, what a creation roll set stays the dice's: reset, it could be rolled again (R-004). A trinket
        // or patch is typed by hand only when the pack has no table for it.
        const reroll =
          c.status === "creating" &&
          ((patch.credits !== undefined && patch.credits !== c.credits) ||
            (["trinket", "patch"] as const).some((k) => patch[k] !== undefined && patch[k] !== c[k] && !!tablesOf(ctx.pack, ctx.state.room.settings)?.[k === "trinket" ? "trinkets" : "patches"]?.length));
        if (s.room.settings.sheetLock && (rolled || reroll || (byHand && c.status !== "creating"))) throw new IntentError("LOCKED");
      }
      if (patch.classId && !ctx.pack?.classes.some((x) => x.id === patch.classId)) throw new IntentError("NO_SUCH_CLASS");
      if (patch.skills) checkSkills(ctx, c, patch.skills);
      // The merged sheet must still be a valid character, and a possible one: no current above its max.
      const next = Character.parse({ ...c, ...patch });
      if (
        next.stress.current < next.stress.min ||
        next.health.current > next.health.max ||
        next.wounds.current > next.wounds.max ||
        next.weapons.some((w) => w.shots !== null && w.capacity !== null && w.shots > w.capacity) ||
        next.traits?.some((x) => x.used > (x.uses ?? 0))
      ) {
        throw new IntentError("IMPOSSIBLE_SHEET");
      }
      return [{ t: "character:patched", characterId: c.id, patch }];
    }

    case "character:assign": {
      const p = CharacterIntents[name].parse(raw);
      const c = characterOf(s, p.characterId);
      if (p.seatId === null) return [{ t: "character:assigned", characterId: c.id, seatId: null }];
      const seat = playerSeat(s, p.seatId);
      const other = liveCharacterOf(s, seat);
      if (other && other.id !== c.id) throw new IntentError("SEAT_TAKEN");
      return [{ t: "character:assigned", characterId: c.id, seatId: seat.id }];
    }

    case "character:claim": {
      if (ctx.role !== "player") throw new IntentError("FORBIDDEN");
      const p = CharacterIntents[name].parse(raw);
      const c = characterOf(s, p.characterId);
      if (!c.claimable || c.seatId !== null) throw new IntentError("NOT_CLAIMABLE");
      if (liveCharacterOf(s, playerSeat(s, ctx.seatId))) throw new IntentError("HAS_CHARACTER");
      return [
        { t: "character:assigned", characterId: c.id, seatId: ctx.seatId },
        { t: "character:patched", characterId: c.id, patch: { claimable: false } }
      ];
    }

    case "character:status": {
      const p = CharacterIntents[name].parse(raw);
      const c = characterOf(s, p.characterId);
      // Back from dead or retired (a Warden's undo): only onto a seat with no other live character, and it takes the seat again.
      const revive = isGone(c) && !GONE.includes(p.status);
      return [...(revive ? reseat(ctx, c) : []), { t: "character:status", characterId: c.id, status: p.status }];
    }
  }
}
