import { z } from "zod";
import { parseFormula } from "./rules/dice.js";
import { sanitizeText } from "./factories.js";

// Core entities (PRD §10.5). Single source of truth: TS types are inferred from these schemas.

export const Id = z.string().min(1).max(64);
export const Ts = z.number().int().nonnegative();
export const RoomCode = z.string().regex(/^[A-Z0-9]{6}$/, "6-char uppercase alphanumeric code");
/** Stats and saves can pass 99 after bonuses. */
export const Score = z.number().int().min(0).max(150);

/** Text a person typed: control characters out, trimmed, then `min` to `max` characters. */
export const cleanText = (min: number, max: number) => z.string().transform(sanitizeText).pipe(z.string().min(min).max(max));

/** Bounds the schemas enforce and the screens show (counters, ADD buttons, maxLength). */
export const LIMITS = {
  crew: 8,
  sheet: { skills: 30, weapons: 12, inventory: 60, conditions: 20, traits: 10, notes: 4000 },
  note: { text: 20000, name: 30 },
  message: 500,
  safetyList: { entries: 30, chars: 80 },
  roomSkills: { entries: 100, chars: 40 },
  avatarChars: 40_000,
  trackBytes: 8 * 1024 * 1024,
  mapSide: 8192,
  /** Issue #12: a mail's subject, body and in-fiction sender, its attachments and each one's size, its image's side. */
  mail: { subject: 80, body: 4000, from: 40, files: 4, fileBytes: 2 * 1024 * 1024, fileName: 80, alt: 200, imageSide: 2048 },
  /** Issue #13: a puzzle's name, tries, lockout seconds, clock (99:59) and hints; a run's moves kept; runs live at once. */
  puzzle: { name: 40, attempts: 20, lockS: 600, settleMs: 30_000, timeMs: 5_999_000, hints: 5, moves: 30, live: 4, library: 50, requests: 8, clue: 1000 }
} as const;
const Stats = z.object({ strength: Score, speed: Score, intellect: Score, combat: Score });
const Saves = z.object({ sanity: Score, fear: Score, body: Score });
export const Tier = z.enum(["trained", "expert", "master"]);
export const WoundType = z.enum(["blunt", "bleeding", "gunshot", "fire", "gore"]);
export const Adv = z.enum(["none", "adv", "dis"]);
/** Adjacent, Close, Long, Extreme (PRD §4): a weapon's reach, and what the map's ruler reads (MAP-03). */
export const RangeBand = z.enum(["adjacent", "close", "long", "extreme"]);
export const Outcome = z.enum(["critSuccess", "success", "failure", "critFailure"]);
export const StatKey = z.enum(["strength", "speed", "intellect", "combat"]);
export const SaveKey = z.enum(["sanity", "fear", "body"]);
/** JSON cannot carry Infinity: 1e309 would become null in the log (legacy lesson). */
export const Coord = z.number().finite();
export const Point = z.object({ x: Coord, y: Coord });
/** Health: 0 only while a character is being created; 999 is far above any 1e character. */
export const Health = z.object({ current: z.number().int().min(0).max(999), max: z.number().int().min(0).max(999) });
/**
 * Wounds: at most 10, a class's own ceiling (ClassDef). The damage loop takes one wound per pass, so this bound is
 * what keeps one hit from looping without end (a Max Wounds of a million once let one point of damage wedge the server).
 */
export const Wounds = z.object({ current: z.number().int().min(0).max(10), max: z.number().int().min(1).max(10) });

/**
 * NdM, NdM±K, NdM×K (PRD §5.2); "x" is accepted for ×. The engine's parser is the one rule, so a sheet or a pack
 * can never store a formula the server can't roll (N ≤ 10, M 2–100).
 */
export const DiceFormula = z
  .string()
  .trim()
  .max(20)
  .refine((s) => parseFormula(s) !== null, "dice formula: NdM, NdM±K or NdM×K, with N ≤ 10 and M 2–100");
/**
 * An effect's amount: a number, or ±NdM (lose 1d10 Sanity: "-1d10"), within the same bounds as DiceFormula. The number
 * is bounded like everything on a sheet: two huge amounts once summed to Infinity, which JSON stores as null.
 */
export const DiceOrInt = z.union([
  z.number().int().min(-999).max(999),
  z
    .string()
    .max(21)
    .regex(/^-?\d{0,2}d\d{1,3}$/i)
    .refine((s) => parseFormula(s.replace(/^-/, "")) !== null, "dice formula: N ≤ 10, M 2–100")
]);

export const Text = z.object({ en: z.string().max(600), es: z.string().max(600).optional() });
/** What names a thing on a sheet: a nameless condition, weapon or item is none, and a sheet holding one fails every later edit's validation. */
const Named = Text.extend({ en: z.string().trim().min(1).max(600) });

export const Effect = z.discriminatedUnion("type", [
  z.object({ type: z.literal("stress"), amount: DiceOrInt }),
  z.object({ type: z.literal("minStress"), amount: DiceOrInt }),
  z.object({ type: z.literal("maxWounds"), amount: DiceOrInt }),
  z.object({ type: z.literal("maxHealth"), amount: DiceOrInt }),
  z.object({ type: z.literal("stat"), key: StatKey, amount: DiceOrInt }),
  z.object({ type: z.literal("save"), key: SaveKey, amount: DiceOrInt }),
  z.object({ type: z.literal("bleeding"), amount: DiceOrInt }),
  z.object({ type: z.literal("condition"), name: Named, notes: Text.optional() }),
  z.object({
    type: z.literal("rolls"),
    mode: z.enum(["adv", "dis"]),
    scope: z.string().max(40),
    duration: z.string().max(40)
  }),
  z.object({ type: z.literal("deathSave"), in: z.string().max(20).nullable() }),
  z.object({ type: z.literal("status"), value: z.enum(["unconscious", "dying", "dead", "retired"]) }),
  z.object({ type: z.literal("note"), text: Text }),
  // Gear (a loadout entry, CRW-02): what lands on the sheet, as numbers the pack spells out. The engine never reads
  // its text for meaning.
  z.object({ type: z.literal("armor"), name: Text, ap: z.number().int().min(0).max(99), dr: z.number().int().min(0).max(99) }),
  z.object({
    type: z.literal("weapon"),
    name: Named,
    damage: DiceFormula,
    woundType: WoundType,
    antiArmor: z.boolean(),
    capacity: z.number().int().min(0).nullable(),
    range: RangeBand.nullable(),
    shots: z.number().int().min(0).nullable(),
    spareMags: z.number().int().min(0),
    notes: Text.optional()
  }),
  z.object({ type: z.literal("item"), name: Named, qty: z.number().int().min(1), notes: Text.optional() })
]);

// ── room and seats ───────────────────────────────────────────────────────────
export const RoomSettings = z.object({
  sheetLock: z.boolean(),
  selfDamage: z.boolean(),
  defaultRollVisibility: z.enum(["public", "warden"]),
  /** Issue #6: the skills a typed skill field suggests, in the Warden's words (never enforced). Absent in older rooms. */
  skills: z.array(z.string().min(1).max(LIMITS.roomSkills.chars)).max(LIMITS.roomSkills.entries).optional(),
  /** PRD #91, THE BOOK: the room plays the book's own tables, so a roll shows its entry and page, never the pack's. Absent: off. */
  bookTables: z.boolean().optional()
});
/** A new room's settings. */
export const DEFAULT_SETTINGS: z.infer<typeof RoomSettings> = { sheetLock: false, selfDamage: false, defaultRollVisibility: "public" };

export const Room = z.object({
  id: Id,
  code: RoomCode,
  name: z.string().min(1).max(60),
  mode: z.enum(["oneshot", "campaign"]),
  status: z.enum(["lobby", "live", "ended"]),
  kept: z.boolean(),
  session: z.number().int().min(0),
  createdAt: Ts,
  lastActiveAt: Ts,
  /** When the live session began (its clock in the console); null between sessions. Absent in rooms made before it. */
  sessionStartedAt: Ts.nullish(),
  /** When the last session ended ("ENDED 22:31"). Absent until one ends. */
  sessionEndedAt: Ts.nullish(),
  settings: RoomSettings
});

export const Seat = z.object({
  id: Id,
  displayName: z.string().min(1).max(40),
  role: z.enum(["warden", "player"]),
  connected: z.boolean(),
  /** When it last went offline, for the console's "OFFLINE · 21:02". Absent until it first drops. */
  lastSeenAt: Ts.nullish(),
  characterId: Id.nullable()
});

// ── characters ───────────────────────────────────────────────────────────────
/**
 * CRW-11: the Warden put it on the sheet off the book (WARDEN OVERRIDE), on purpose: a badge, never an error. Only the
 * Warden sets it, and only the sheet's owner and the Warden see it. Absent on the book's own.
 */
const Override = z.boolean().optional();
export const Skill = z.object({ id: Id, name: z.string().min(1).max(40), tier: Tier, packRef: z.string().max(40).nullable(), override: Override });
export const Weapon = z.object({
  id: Id,
  name: z.string().min(1).max(40),
  damage: DiceFormula,
  woundType: WoundType,
  antiArmor: z.boolean(),
  shots: z.number().int().min(0).nullable(),
  capacity: z.number().int().min(0).nullable(),
  spareMags: z.number().int().min(0),
  range: RangeBand.nullable(),
  notes: z.string().max(200),
  override: Override
});
export const Armor = z.object({
  name: z.string().max(40),
  ap: z.number().int().min(0).max(99),
  dr: z.number().int().min(0).max(99),
  destroyed: z.boolean(),
  override: Override
});
export const Item = z.object({
  id: Id,
  name: z.string().min(1).max(60),
  qty: z.number().int().min(0),
  notes: z.string().max(200),
  glyph: z.string().max(8),
  icon: z.string().max(40).nullable(),
  override: Override
});
/**
 * CRW-11: a trait the Warden writes for one character, in the table's own words: what it is, its one rule, what it
 * costs, where it comes from. `uses` per session, or none; START SESSION gives them back (`used` to 0).
 */
export const Trait = z.object({
  id: Id,
  name: z.string().trim().min(1).max(40),
  description: z.string().max(400),
  effect: z.string().max(120),
  cost: z.string().max(200),
  backstory: z.string().max(400),
  uses: z.number().int().min(1).max(9).nullable(),
  used: z.number().int().min(0).max(9)
});
export const Condition = z.object({
  id: Id,
  name: z.string().min(1).max(40),
  notes: z.string().max(200),
  source: z.enum(["panic", "wound", "warden", "other"]),
  effects: z.array(Effect).max(8)
});

/** PRD #77: the icons a character may wear as its avatar: the approved crew busts and the class icons. */
export const AVATAR_ICONS = ["tok.android", "tok.colonist", "tok.corporate", "tok.marine", "tok.medic", "tok.scientist", "tok.security", "tok.teamster", "cls.android", "cls.marine", "cls.scientist", "cls.teamster"] as const;
/**
 * PRD #77: a character's picture: an icon from the set, or a small square PNG the browser made from an upload (its
 * metadata stripped by the re-encode), at most 40 000 characters as a data URL.
 */
export const Avatar = z.union([
  z.object({ icon: z.enum(AVATAR_ICONS) }).strict(),
  z.object({ image: z.string().max(LIMITS.avatarChars).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/) }).strict()
]);

export const Character = z.object({
  id: Id,
  seatId: Id.nullable(),
  claimable: z.boolean(),
  status: z.enum(["creating", "active", "unconscious", "dying", "dead", "retired"]),
  name: z.string().min(1).max(40),
  pronouns: z.string().max(20),
  /** PRD #77: shown on the roster and the crew file; absent or null, the class's icon. Cosmetic: no SHEET LOCK. */
  avatar: Avatar.nullish(),
  classId: z.string().max(24),
  stats: Stats,
  saves: Saves,
  /** CRW-11: the stats and saves the Warden set off the book. Absent on characters made before it. */
  overrides: z.array(z.union([StatKey, SaveKey])).max(7).optional(),
  /** CRW-11: the Warden's traits. Absent on characters made before them. */
  traits: z.array(Trait).max(LIMITS.sheet.traits).optional(),
  health: Health,
  wounds: Wounds,
  stress: z.object({ current: z.number().int().min(0).max(20), min: z.number().int().min(0).max(20) }),
  armor: Armor.nullable(),
  bleeding: z.number().int().min(0).max(99),
  /**
   * A wound's "death save in N rounds" (§5.10–§5.11): the encounter rounds left before the hidden death save rolls;
   * ADVANCE ROUND counts it down. The server's bookkeeping, never part of an edit. Absent or null: none pending.
   */
  deathSaveIn: z.number().int().min(1).max(99).nullish(),
  skills: z.array(Skill).max(LIMITS.sheet.skills),
  /** CRW-09: a skill in training and the time left, as plain text (the fiction keeps the clock); the Warden's to edit. Absent or null: none. */
  training: z.object({ skill: z.string().max(40), left: z.string().max(40) }).nullish(),
  weapons: z.array(Weapon).max(LIMITS.sheet.weapons),
  inventory: z.array(Item).max(LIMITS.sheet.inventory),
  conditions: z.array(Condition).max(LIMITS.sheet.conditions),
  credits: z.number().int().min(0),
  /**
   * The loadout choice, made once (§5.12 step 8): rolled (its gear is on the sheet), or forgone (traded for ×100 credits).
   * The server's bookkeeping, never part of an edit. Absent on characters made before it.
   */
  loadout: z.enum(["rolled", "forgone"]).nullish(),
  /**
   * PRD #77: the stats and saves as the creation dice threw them, before the class's numbers, so a re-roll replaces the
   * dice and keeps the rest (the class, a Warden's edit). The server's bookkeeping. Absent on characters rolled before it.
   */
  dice: z.object({ stats: Stats, saves: Saves }).partial().nullish(),
  /** PRD #77: the player's one creation re-roll is spent (the Warden's own re-rolls never spend it). The server's bookkeeping. */
  rerolled: z.boolean().nullish(),
  trinket: z.string().max(80),
  patch: z.string().max(80),
  highScore: z.number().int().min(0),
  traumaUsedInSession: z.number().int().nullable(),
  notes: z.string().max(LIMITS.sheet.notes)
});

/** What other players see of a character (PRD §10.8): name, class, vitals, status, conditions. */
export const RosterCharacter = Character.pick({
  id: true,
  seatId: true,
  claimable: true,
  status: true,
  name: true,
  pronouns: true,
  avatar: true,
  classId: true,
  health: true,
  wounds: true,
  stress: true,
  armor: true,
  bleeding: true,
  conditions: true,
  highScore: true
}).extend({ roster: z.literal(true) });

// ── rolls, prompts, demands, death saves ─────────────────────────────────────
export const RollLog = z.object({
  id: Id,
  seatId: Id.nullable(),
  characterId: Id.nullable(),
  actorName: z.string().max(40),
  kind: z.enum(["stat", "save", "rest", "panic", "damage", "wound", "death", "creation", "fire", "reload", "free"]),
  key: z.string().max(24).nullable(),
  label: z.string().max(40),
  skill: z.object({ name: z.string().max(40), bonus: z.number().int() }).nullable(),
  formula: z.string().max(40),
  /** Up to 10 dice, rolled twice with [+] or [-]. */
  dice: z.array(z.number().int()).max(20),
  kept: z.number().int().nullable(),
  target: z.number().int().nullable(),
  advantage: Adv,
  total: z.number().int(),
  outcome: Outcome.nullable(),
  tableRef: z.object({ table: z.string().max(40), entry: z.number().int() }).nullable(),
  visibility: z.enum(["public", "warden"]),
  demandId: Id.nullable(),
  /**
   * The Stress the roll changed, as the sheet took it (§5.6): +1 on a failure (0 at 20, where the excess is an overflow),
   * a Rest Save's relief down to the minimum. Null when it changed none; absent in rolls logged before it.
   */
  stress: z.number().int().nullish(),
  ts: Ts
});
export const Prompt = z.object({
  id: Id,
  /** `creationRestart`: a player asks for their character's creation from zero (PRD #77); the Warden confirms or holds. */
  kind: z.enum(["panic", "trauma", "stressOverflow", "woundEffects", "deathSave", "panicRequest", "creationRestart"]),
  characterId: Id,
  reason: z.string().max(120),
  payload: z.record(z.string(), z.unknown()),
  sourceRollId: Id.nullable(),
  ts: Ts
});
export const Demand = z.object({
  id: Id,
  seatIds: z.array(Id).max(8),
  request: z.object({
    kind: z.enum(["stat", "save", "rest", "panic"]),
    key: z.string().max(24).nullable(),
    skillAllowed: z.boolean(),
    advantage: Adv,
    label: z.string().max(40)
  }),
  /** The seats close to an Android (§5.8, PAN-05): their Fear Save comes at [-] on top of the request's. */
  disSeatIds: z.array(Id).max(8).optional(),
  doneBy: z.array(Id),
  ts: Ts
});
/** Warden-only until revealed (DMG-04). */
export const DeathSave = z.object({
  characterId: Id,
  result: z.number().int().min(0).max(9),
  revealed: z.boolean(),
  ts: Ts
});

// ── map ──────────────────────────────────────────────────────────────────────
export const Bands = z.object({ adjacent: z.number(), close: z.number(), long: z.number() });
export const Tile = z.object({ col: z.number().int().min(0), row: z.number().int().min(0), url: z.string().max(300) });
export const GameMap = z.object({
  id: Id,
  name: z.string().max(60),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  tileSize: z.number().int().positive(),
  tiles: z.array(Tile),
  pxPerCell: z.number().positive(),
  metersPerCell: z.number().positive(),
  bands: Bands
});
export const Env = z.object({
  atmosphere: z.enum(["breathable", "thin", "toxic", "corrosive", "vacuum"]).nullable(),
  o2: z.number().min(0).max(100).nullable(),
  pressureKpa: z.number().min(0).max(1000).nullable(),
  tempC: z.number().min(-273).max(3000).nullable(),
  radiation: z.number().int().min(0).max(10).nullable(),
  gravityG: z.number().min(0).max(10).nullable(),
  power: z.enum(["main", "reserve", "off"]).nullable(),
  lights: z.enum(["on", "emergency", "off"]).nullable()
});
export const Zone = z.object({
  id: Id,
  mapId: Id,
  name: z.string().min(1).max(40),
  polygon: z.array(Point).min(3).max(64),
  revealed: z.boolean(),
  revealedAt: Ts.nullable(),
  env: Env.nullable()
});
/** PUZ-05: a puzzle can sit behind any token but a crew member or an NPC (a door, a console, a locker, a monster…). */
export const lockable = (kind: string) => kind !== "crew" && kind !== "npc";
export const Token = z.object({
  id: Id,
  mapId: Id,
  kind: z.enum(["crew", "npc", "monster", "prop"]),
  glyph: z.string().max(8),
  icon: z.string().max(40).nullable(),
  label: z.string().max(24),
  x: Coord,
  y: Coord,
  hidden: z.boolean(),
  characterId: Id.nullable(),
  locked: z.boolean(),
  /** MAP-14: a door or window turned in the wall, in degrees; absent is 0, so tokens from before load as they were. */
  rot: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
  /** Issue #11: a crew token reveals the zone it stands in, unless the Warden marks it NO VISION (blind, no light). */
  blind: z.boolean().optional(),
  /** MAP-15: a door's state and the zone behind it, which OPEN reveals; absent on anything that isn't a door. */
  door: z.object({ state: z.enum(["open", "closed", "locked"]), zoneId: Id.nullable() }).strict().optional(),
  /** PUZ-05: the puzzle a prop opens onto (ACCESS from the map); null or absent, none. The Warden's alone. */
  puzzleId: Id.nullable().optional(),
  /** PUZ-05, a player's copy only: this token has a puzzle behind it (a lock on the map), never which one. */
  access: z.literal(true).optional()
});

// ── comms, events, timers, audio, safety ─────────────────────────────────────
/** Membership, not openness, decides who reads a channel: a closed one stays readable to its members. */
export const Channel = z.object({ id: Id, name: z.string().min(1).max(40), memberIds: z.array(Id).max(9), open: z.boolean() });
export const CommsMessage = z.object({
  id: Id,
  channelId: Id.nullable(),
  toSeatId: Id.nullable(),
  fromSeatId: Id,
  fromName: z.string().min(1).max(40),
  body: z.string().min(1).max(LIMITS.message),
  sentAt: Ts
});
/**
 * Issue #12 (COM-06…08): an image (a PNG, made in the Warden's browser) or a file (PDF or plain text), stored under the
 * room's uploads like a tile and served from there. `url` is checked against the room's upload path (comms-intents.ts).
 */
export const MailAttachment = z
  .object({
    kind: z.enum(["image", "file"]),
    name: z.string().min(1).max(LIMITS.mail.fileName),
    alt: z.string().max(LIMITS.mail.alt),
    url: z.string().max(120),
    bytes: z.number().int().min(1).max(LIMITS.mail.fileBytes)
  })
  .strict();
/**
 * Issue #12 (COM-06): the Warden's mail to characters (a mail belongs to the character, not the seat), read-only.
 * `from` is the in-fiction sender. `readBy`: the recipients who opened it, the Warden's to see (a player's copy names
 * only themselves, visibility.ts).
 */
export const Mail = z.object({
  id: Id,
  toCharacterIds: z.array(Id).min(1).max(LIMITS.crew),
  from: z.string().min(1).max(LIMITS.mail.from),
  subject: z.string().min(1).max(LIMITS.mail.subject),
  body: z.string().max(LIMITS.mail.body),
  attachments: z.array(MailAttachment).max(LIMITS.mail.files),
  sentAt: Ts,
  readBy: z.array(Id).max(LIMITS.crew)
});
// ── puzzles (issue #13, PUZ-01…11) ─────────────────────────────────────────
const PUZ = LIMITS.puzzle;
/** KEYPAD: a code of 3–8 digits, or null for a random one drawn on the server for each run, of `length`. */
export const KeypadSettings = z
  .object({ code: z.string().regex(/^\d{3,8}$/).nullable(), length: z.number().int().min(3).max(8), feedback: z.enum(["none", "inPlace"]) })
  .strict();
/** PASSWORD's words: letters only (Ñ and accents too), upper case, 4–12 of them. */
export const PuzzleWord = z.string().regex(/^\p{Lu}{4,12}$/u);
/** PASSWORD: 6–16 words of one length; `password` one of them, or null for a random one drawn for each run. */
export const PasswordSettings = z.object({ words: z.array(PuzzleWord).min(6).max(16), password: PuzzleWord.nullable() }).strict();
export const WireColor = z.enum(["red", "blue", "yellow", "white", "black", "green"]);
/**
 * WIRES: 3–6 wires (colours may repeat), `cut` the ones to cut by place, in this order if `ordered`. A wrong cut costs a
 * try (the tries and lockout), FAILs the run, or takes this many seconds off its clock.
 */
export const WiresSettings = z
  .object({
    wires: z.array(WireColor).min(3).max(6),
    cut: z.array(z.number().int().min(0).max(5)).min(1).max(6),
    ordered: z.boolean(),
    wrong: z.union([z.literal("try"), z.literal("fail"), z.number().int().min(5).max(PUZ.lockS)])
  })
  .strict();
/**
 * The clue card (PUZ-07): the Warden's text, a picture uploaded as a mail's (issue #12), and whether it shows this run's
 * answer. Only its holders ever receive it.
 */
export const PuzzleClue = z.object({ text: z.string().max(PUZ.clue), image: MailAttachment.nullable(), answer: z.boolean() }).strict();
const Attempts = z.number().int().min(1).max(PUZ.attempts).nullable();
/** What running out of tries does: FAIL the run, or lock it this many seconds and give the tries back. */
const Lockout = z.union([z.literal("fail"), z.number().int().min(5).max(PUZ.lockS)]);
const PuzzleTime = z.number().int().min(10_000).max(PUZ.timeMs).nullable();
const Hints = z.number().int().min(0).max(PUZ.hints);
/** DIALS: 1–5 dials from 0 to 100, each with its target and how far from it still counts (its tolerance). */
export const DialsSettings = z.object({ dials: z.array(z.object({ target: z.number().int().min(0).max(100), tolerance: z.number().int().min(0).max(25) }).strict()).min(1).max(5) }).strict();
/** A dial as the solver left it, and its band: COLD, WARM, HOT, or SET within its tolerance (never how far). */
export const DialBand = z.enum(["cold", "warm", "hot", "set"]);
/** A cost or a gain in a puzzle's own terms: a try, a hint, or seconds on the clock. */
const Seconds = z.number().int().min(5).max(PUZ.lockS);
/**
 * PUZ-09: the stat a skill roll uses and the catalog skills that help (the best one the solver has adds its bonus).
 * `hint`: ROLL FOR A HINT is on, and what a failure costs (nothing, a try, or seconds); null, off. `instead`: ROLL
 * INSTEAD (a success solves it, a failure costs a try). `help`: what having one of the skills gives at ARM.
 */
export const PuzzleSkills = z
  .object({
    stat: StatKey,
    skillIds: z.array(z.string().min(1).max(40)).max(8),
    hint: z.union([z.literal("free"), z.literal("try"), Seconds]).nullable(),
    instead: z.boolean(),
    help: z.union([z.literal("try"), z.literal("hint"), Seconds]).nullable()
  })
  .strict();
/** PUZ-10: an event as a pack preset made it (ATM-01), to the run's crew or to everyone. */
const PuzzleEvent = z
  .object({ templateKey: z.string().min(1).max(40), headline: z.string().min(1).max(40), subline: z.string().max(60), body: z.string().max(400), mode: z.enum(["takeover", "ticker"]), severity: z.enum(["warn", "danger"]), soundId: z.lazy(() => Sting).nullable(), to: z.enum(["run", "all"]) })
  .strict();
/**
 * PUZ-10: what a success or a failure does: an event, Stress and damage dice to the solver (at once, or held for the
 * Warden's CONFIRM), doors opened (each revealing its zone), zones revealed and hidden tokens shown.
 */
export const PuzzleOutcome = z
  .object({
    event: PuzzleEvent.nullable(),
    stress: z.number().int().min(0).max(10),
    damage: DiceFormula.nullable(),
    /** The damage's type, for the wound table's column (§5.10). */
    wound: WoundType,
    confirm: z.boolean(),
    doors: z.array(Id).max(8),
    zones: z.array(Id).max(8),
    tokens: z.array(Id).max(8)
  })
  .strict();
export const PuzzleOutcomes = z.object({ solved: PuzzleOutcome, failed: PuzzleOutcome }).strict();
export const PuzzleType = z.enum(["keypad", "password", "wires", "dials"]);
/**
 * PUZ-01: a template in the room's library, the Warden's alone, with its type's settings under the type's name.
 * `attempts` null is unlimited; `timeMs` null, no clock; `clue` null or absent (phase 1's), none.
 */
export const Puzzle = z
  .object({
    id: Id,
    name: z.string().min(1).max(PUZ.name),
    type: PuzzleType,
    keypad: KeypadSettings.optional(),
    password: PasswordSettings.optional(),
    wires: WiresSettings.optional(),
    attempts: Attempts,
    lockout: Lockout,
    timeMs: PuzzleTime,
    hints: Hints,
    dials: DialsSettings.optional(),
    clue: PuzzleClue.nullable().optional(),
    skills: PuzzleSkills.nullable().optional(),
    outcomes: PuzzleOutcomes.nullable().optional()
  })
  .strict();
/**
 * PUZ-04: a puzzle in play, a copy of its template as it was armed. `secret` is the answer, the Warden's and the
 * server's (null on a player's copy, visibility.ts). The clock runs while the run is live, not PAUSED and its solver
 * online (PUZ-08): then it ends at `endsAt`; stopped, it holds `remainingMs`. `used`: tries since the last lockout.
 */
export const PuzzleRun = z.object({
  id: Id,
  puzzleId: Id,
  name: z.string().min(1).max(PUZ.name),
  type: PuzzleType,
  solverSeatId: Id,
  watcherSeatIds: z.array(Id).max(LIMITS.crew),
  /** PUZ-07: who sees only the clue card (on a player's copy, none: a holder knows by having the card). */
  clueSeatIds: z.array(Id).max(LIMITS.crew).optional(),
  /** What the puzzle looks like: KEYPAD's digits, PASSWORD's letters and words, WIRES' count, colours and a wrong cut's cost. */
  view: z.object({
    length: z.number().int().min(1).max(12),
    feedback: KeypadSettings.shape.feedback,
    words: z.array(PuzzleWord).max(16).optional(),
    wires: z.array(WireColor).max(6).optional(),
    wrong: WiresSettings.shape.wrong.optional()
  }),
  /** The answer: KEYPAD's code, PASSWORD's word, WIRES' places to cut as digits (in order when `ordered`). */
  secret: z.object({ code: z.string().max(40), ordered: z.boolean().optional(), dials: DialsSettings.shape.dials.optional() }).nullable(),
  /** The clue card with this run's answer when it shows one (written for the run); only its holders' copies carry it. */
  clue: z.object({ text: z.string().max(PUZ.clue), image: MailAttachment.nullable(), answer: z.string().max(40).nullable() }).nullable().optional(),
  attempts: Attempts,
  used: z.number().int().min(0),
  lockout: Lockout,
  lockedUntil: Ts.nullable(),
  hintsLeft: Hints,
  /** Hints: KEYPAD's a digit and its place; WIRES' the next wire to cut (`at` its step, `digit` its place); DIALS' a dial's target. */
  revealed: z.array(z.object({ at: z.number().int().min(0).max(7), digit: z.string().min(1).max(3) })).max(8),
  /** PASSWORD's hints: the wrong words struck out, by place. */
  struck: z.array(z.number().int().min(0).max(15)).max(15).optional(),
  /** DIALS: where the solver left each dial, and its band. */
  turned: z.array(z.object({ value: z.number().int().min(0).max(100), band: DialBand }).strict()).max(5).optional(),
  /** PUZ-09, copied at ARM: the skill rolls on offer, the rolls made (one of each), and what a helping skill gave. */
  skills: PuzzleSkills.nullable().optional(),
  rolls: z.array(z.object({ action: z.enum(["hint", "instead"]), ok: z.boolean() }).strict()).max(2).optional(),
  helped: z.object({ skill: z.string().max(40), by: PuzzleSkills.shape.help.unwrap() }).strict().nullable().optional(),
  /** PUZ-10, the Warden's alone: what the end does, and the Stress or damage waiting for CONFIRM. */
  outcomes: PuzzleOutcomes.nullable().optional(),
  pending: z.object({ characterId: Id, stress: z.number().int().min(0).max(10), damage: DiceFormula.nullable(), wound: WoundType }).strict().nullable().optional(),
  moves: z.array(z.object({ ts: Ts, input: z.string().max(24), ok: z.boolean(), inPlace: z.number().int().min(0).max(12).nullable() })).max(PUZ.moves),
  clock: z.object({ endsAt: Ts, remainingMs: z.number().int().min(0), durationMs: z.number().int().min(0) }).nullable(),
  paused: z.boolean(),
  offline: z.boolean(),
  /** The solver's GIVE UP: asked, waiting for the Warden's word, or refused (they may ask again); allowed, it ends ABANDONED. */
  quit: z.enum(["asked", "refused"]).nullable().optional(),
  /** ABANDONED: given up with the Warden's leave; it fires no outcome. */
  result: z.enum(["solved", "failed", "timeout", "abandoned"]).nullable(),
  startedAt: Ts,
  endedAt: Ts.nullable()
});
/** PUZ-05: a player's ACCESS on a linked token, waiting for the Warden's ARM or DENY. */
export const PuzzleRequest = z.object({ id: Id, seatId: Id, tokenId: Id, ts: Ts });

/** The procedural stingers every client can play (AUD-02, §7.7): what an event or a pack preset may sound. */
export const Sting = z.enum(["click", "tick", "alarm", "klaxon", "static", "ping", "heartbeat"]);
export const ShipEvent = z.object({
  id: Id,
  templateKey: z.string().min(1).max(40),
  headline: z.string().max(40),
  subline: z.string().max(60),
  body: z.string().max(400),
  mode: z.enum(["takeover", "ticker"]),
  severity: z.enum(["warn", "danger"]),
  soundId: Sting.nullable(),
  target: z.union([z.literal("all"), z.array(Id).min(1).max(8)]),
  ts: Ts
});
export const Timer = z.object({
  id: Id,
  label: z.string().min(1).max(40),
  endsAt: Ts,
  remainingMs: z.number().int().min(0),
  /** What it was started at: W-07's "OF 10:00" and its bar. */
  durationMs: z.number().int().min(0),
  visibility: z.enum(["warden", "all"]),
  state: z.enum(["running", "paused", "stopped"])
});
/** The procedural ambient loops every client can play (AUD-02): the soundboard's ENGINE HUM and AIR HANDLER. */
export const Bed = z.enum(["hum", "drone"]);
/** AUD-03: a sound the Warden uploaded, a loop (bed) or a one-shot (stinger), served by its unguessable name. */
export const Track = z.object({ id: Id, name: z.string().min(1).max(60), kind: z.enum(["bed", "sting"]), url: z.string().max(300), bytes: z.number().int().min(1) });
/**
 * What plays in the room (AUD-01…03): one bed at a time and the last stinger, each a procedural sound (its name, `url`
 * null) or an upload (its track id and url); and the BEDS and STINGERS bus levels (0–100, batch B decision B). Each
 * player's own volume and mute still win.
 */
export const AudioBus = z.object({
  bed: z.object({ trackId: z.string().max(60), url: z.string().max(300).nullable() }).nullable(),
  lastSting: z.object({ trackId: z.string().max(60), url: z.string().max(300).nullable(), ts: Ts }).nullable(),
  levels: z.object({ beds: z.number().int().min(0).max(100), stings: z.number().int().min(0).max(100) })
});
/** No sender field, by construction (SAF-01). */
export const SafetySignal = z.object({
  id: Id,
  kind: z.enum(["x", "pause"]),
  note: z.string().max(140),
  ts: Ts,
  ack: z.enum(["skipped", "break"]).nullable()
});
export const SafetySuggestion = z.object({ id: Id, kind: z.enum(["line", "veil"]), text: z.string().min(1).max(80), ts: Ts });
/** SAF-04: an open CHECK-IN and its anonymous tally (the counts are the Warden's; players see only that it's open). */
export const SafetyCheckin = z.object({
  id: Id,
  ts: Ts,
  green: z.number().int().min(0),
  amber: z.number().int().min(0),
  red: z.number().int().min(0)
});

export const Note = z.object({ id: Id, name: z.string().max(LIMITS.note.name), text: z.string().max(LIMITS.note.text) });
/** REP-05 (issue #2): a named point in the room's log; its place is its own `save:marked` fact. The Warden's alone. */
export const SavePoint = z.object({ id: Id, name: z.string().min(1).max(40), at: Ts, session: z.number().int().min(0) });

/** MAP-10: a shelved deck, as it was left: its map, its zones and every token on it. The Warden's alone. */
export const Deck = z.object({ map: GameMap, zones: z.array(Zone), tokens: z.array(Token) });

export const RoomState = z.object({
  room: Room,
  seats: z.array(Seat),
  characters: z.array(z.union([Character, RosterCharacter])),
  map: GameMap.nullable(),
  zones: z.array(Zone),
  tokens: z.array(Token),
  rolls: z.array(RollLog),
  prompts: z.array(Prompt),
  demands: z.array(Demand),
  deathSaves: z.array(DeathSave),
  channels: z.array(Channel),
  messages: z.array(CommsMessage),
  /** Issue #12: the Warden's mail; a player has only what reached their character in play. */
  mails: z.array(Mail),
  events: z.array(ShipEvent),
  timers: z.array(Timer),
  env: Env,
  audio: AudioBus,
  /** AUD-03: the Warden's uploads; never a player's (a file's name could tell what's coming). */
  tracks: z.array(Track),
  encounter: z.object({ active: z.boolean(), round: z.number().int().min(0) }),
  safety: z.object({
    lines: z.array(z.string().max(LIMITS.safetyList.chars)).max(LIMITS.safetyList.entries),
    veils: z.array(z.string().max(LIMITS.safetyList.chars)).max(LIMITS.safetyList.entries),
    signals: z.array(SafetySignal).max(50),
    suggestions: z.array(SafetySuggestion).max(50),
    checkin: SafetyCheckin.nullable()
  }),
  /** NOT-01/03: the Warden's notes, each named (an empty name reads NOTE n). Never a player's. */
  notes: z.array(Note).max(20),
  /** REP-05: the save points, oldest first. Never a player's. */
  saves: z.array(SavePoint).max(20),
  /** MAP-10: the shelved decks; the active one is `map`, `zones` and `tokens`. Never a player's. */
  decks: z.array(Deck).max(10),
  /** PUZ-01: the library, never a player's. */
  puzzles: z.array(Puzzle).max(PUZ.library),
  /** PUZ-04: the runs; a player has only those they solve or watch, without the answer. */
  puzzleRuns: z.array(PuzzleRun),
  /** PUZ-05: ACCESS requests waiting; a player has only their own. */
  puzzleRequests: z.array(PuzzleRequest)
});

export type TAdv = z.infer<typeof Adv>;
export type TRangeBand = z.infer<typeof RangeBand>;
export type TOutcome = z.infer<typeof Outcome>;
export type TStatKey = z.infer<typeof StatKey>;
export type TSaveKey = z.infer<typeof SaveKey>;
export type TRoom = z.infer<typeof Room>;
export type TRoomSettings = z.infer<typeof RoomSettings>;
export type TSeat = z.infer<typeof Seat>;
export type TCharacter = z.infer<typeof Character>;
export type TAvatar = z.infer<typeof Avatar>;
export type TRosterCharacter = z.infer<typeof RosterCharacter>;
export type TTrait = z.infer<typeof Trait>;
export type TCharacterView = TCharacter | TRosterCharacter;
export type TEffect = z.infer<typeof Effect>;
export type TText = z.infer<typeof Text>;
export type TRollLog = z.infer<typeof RollLog>;
export type TPrompt = z.infer<typeof Prompt>;
export type TDemand = z.infer<typeof Demand>;
export type TDeathSave = z.infer<typeof DeathSave>;
export type TBands = z.infer<typeof Bands>;
export type TTile = z.infer<typeof Tile>;
export type TGameMap = z.infer<typeof GameMap>;
export type TEnv = z.infer<typeof Env>;
export type TZone = z.infer<typeof Zone>;
export type TToken = z.infer<typeof Token>;
export type TPoint = z.infer<typeof Point>;
export type TChannel = z.infer<typeof Channel>;
export type TCommsMessage = z.infer<typeof CommsMessage>;
export type TMail = z.infer<typeof Mail>;
export type TMailAttachment = z.infer<typeof MailAttachment>;
export type TShipEvent = z.infer<typeof ShipEvent>;
export type TSting = z.infer<typeof Sting>;
export type TTimer = z.infer<typeof Timer>;
export type TAudioBus = z.infer<typeof AudioBus>;
export type TTrack = z.infer<typeof Track>;
export type TBed = z.infer<typeof Bed>;
export type TSafetySignal = z.infer<typeof SafetySignal>;
export type TSafetySuggestion = z.infer<typeof SafetySuggestion>;
export type TSafetyCheckin = z.infer<typeof SafetyCheckin>;
export type TRoomState = z.infer<typeof RoomState>;
export type TNote = z.infer<typeof Note>;
export type TSavePoint = z.infer<typeof SavePoint>;
export type TDeck = z.infer<typeof Deck>;
export type TPuzzle = z.infer<typeof Puzzle>;
export type TPuzzleRun = z.infer<typeof PuzzleRun>;
export type TPuzzleRequest = z.infer<typeof PuzzleRequest>;
