import { z } from "zod";
import { SharedPuzzle } from "./puzzle-file.js";
import { DiceFormula, Effect, Env, SaveKey, StatKey, Sting, Text, Tier, WoundType } from "./entities.js";

// Content packs (PRD §6). Mechanics are numbers in code; words and tables come from a pack. The generic
// pack is committed; the private `mothership-1e` pack never is (§6.4).

const Key = z.string().regex(/^[a-z0-9-]{1,24}$/);
/** The tables a book page can be given for (PRD #91). */
const BookTable = z.enum(["panic", "wounds", "death", "trauma", "loadouts", "trinkets", "patches", "skills", "catalog"]);
export type TBookTable = z.infer<typeof BookTable>;

const TableEntry = z.object({
  from: z.number().int(),
  to: z.number().int(),
  title: Text,
  text: Text,
  effects: z.array(Effect).max(8)
});

/** The entry a table roll landed on (an entry covers `from` to `to`, both included). */
export const entryAt = (entries: z.infer<typeof TableEntry>[] | undefined, n: number) => entries?.find((e) => n >= e.from && n <= e.to) ?? null;

export const ClassDef = z.object({
  id: Key,
  name: Text,
  // Partial: a class modifies only some stats and saves (Zod 4's record over an enum would demand every key).
  stats: z.partialRecord(StatKey, z.number().int()),
  saves: z.partialRecord(SaveKey, z.number().int()),
  maxWounds: z.number().int().min(1).max(10),
  /** "Pick `pick` of `from` and apply `amount`" (Android: one other stat −10; Scientist: one stat +5). */
  choices: z.array(z.object({ pick: z.number().int().min(1), from: z.array(StatKey).min(1), amount: z.number().int() })).max(4),
  skills: z.object({
    /** Fixed skills; `skillId` is null in the generic pack (free text chosen at creation). */
    fixed: z.array(z.object({ tier: Tier, skillId: Key.nullable() })).max(8),
    /** Bonus options: pick one option, each option a list of {tier, count}. */
    bonus: z.array(z.array(z.object({ tier: Tier, count: z.number().int().min(1) }))).max(4)
  }),
  trauma: z.object({ key: Key, text: Text.optional() })
});

/** A skill's name fits a sheet's (40), or the catalog check could never pass for it (R-021). */
export const SkillDef = z.object({ id: Key, name: z.object({ en: z.string().max(40), es: z.string().max(40).optional() }), tier: Tier, prereqs: z.array(Key), description: Text.optional() });
export const WeaponDef = z.object({
  id: Key,
  name: Text,
  damage: DiceFormula,
  woundType: WoundType,
  antiArmor: z.boolean(),
  capacity: z.number().int().min(0).nullable(),
  range: z.enum(["adjacent", "close", "long", "extreme"]).nullable(),
  /** What the numbers can't hold (cost, a [+]/[-] wound roll, special rules), for the sheet's notes. */
  notes: Text.optional()
});
export const ArmorDef = z.object({ id: Key, name: Text, ap: z.number().int().min(0), dr: z.number().int().min(0), notes: Text.optional() });
export const CoverPreset = z.object({ id: Key, name: Text, ap: z.number().int().min(0), dr: z.number().int().min(0) });
export const EventPreset = z.object({
  templateKey: Key,
  headline: Text,
  subline: Text,
  body: Text,
  mode: z.enum(["takeover", "ticker"]),
  severity: z.enum(["warn", "danger"]),
  soundId: Sting.nullable(),
  /** ATM-04: readings the preset also sets with its broadcast, the ship's or a zone's (the Warden picks which). */
  env: z.object({ scope: z.enum(["ship", "zone"]), readings: Env.partial().strict() }).strict().optional()
});

export const ContentPack = z.object({
  id: Key,
  name: z.string().min(1).max(60),
  version: z.string().min(1).max(20),
  private: z.boolean(),
  classes: z.array(ClassDef).min(1),
  skills: z.array(SkillDef),
  tables: z.object({
    panic: z.array(TableEntry).optional(),
    wounds: z.partialRecord(WoundType, z.array(TableEntry)).optional(),
    death: z.array(TableEntry).optional(),
    loadouts: z.record(Key, z.array(TableEntry)).optional(),
    trinkets: z.array(TableEntry).optional(),
    patches: z.array(TableEntry).optional()
  }),
  catalog: z.object({ weapons: z.array(WeaponDef), armor: z.array(ArmorDef) }).optional(),
  reference: z.array(Text),
  eventPresets: z.array(EventPreset),
  coverPresets: z.array(CoverPreset),
  /** PUZ-11: example puzzles, each in its language; the console's EXAMPLES lists them, ADD copies one into the library. */
  puzzles: z.array(z.object({ locale: z.enum(["en", "es"]), puzzle: SharedPuzzle }).strict()).max(40).optional(),
  /** Metres. */
  rangeBands: z.object({ adjacent: z.number().positive(), close: z.number().positive(), long: z.number().positive() }),
  /**
   * PRD #91: the book whose tables these stand in for, and the page each one is on there (a fact, not its text): shown
   * beside a roll, and all a room playing THE BOOK gets.
   */
  book: z.object({ title: z.string().min(1).max(60), pages: z.partialRecord(BookTable, z.string().min(1).max(12)) }).optional()
});

/**
 * The tables a room plays: the pack's, or none in a room playing THE BOOK (#91), where a roll shows its entry number and
 * the book's page and the Warden applies the result. Every table read goes through here, on the server and the client.
 */
export const tablesOf = (pack: { tables: TContentPack["tables"] } | null | undefined, settings: { bookTables?: boolean | undefined } | undefined): TContentPack["tables"] | undefined =>
  settings?.bookTables ? {} : pack?.tables;

export type TContentPack = z.infer<typeof ContentPack>;
export type TClassDef = z.infer<typeof ClassDef>;
