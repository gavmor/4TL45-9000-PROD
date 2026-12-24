import { z } from "zod";
import { cleanText, Id, LIMITS, RoomCode, RoomSettings } from "./entities.js";
import { CAP, type Fact, FIRST_NOTE, answeredBy, notesOf } from "./facts.js";
import { CharacterIntents, type CharacterCtx, type CharacterIntentName, Name, crewName, isInPlay, playerSeat, runCharacterIntent } from "./character-intents.js";
import { IntentError } from "./intent-error.js";
import { stripControl } from "./factories.js";
import { CombatIntents, type CombatIntentName, runCombatIntent } from "./combat-intents.js";
import { DamageIntents, type DamageIntentName, runDamageIntent } from "./damage-intents.js";
import { PromptIntents, type PromptIntentName, crewIn, runPromptIntent } from "./prompt-intents.js";
import { SafetyIntents, type SafetyIntentName, runSafetyIntent } from "./safety-intents.js";
import { MapIntents, type MapIntentName, runMapIntent } from "./map-intents.js";
import { TokenIntents, type TokenIntentName, runTokenIntent } from "./token-intents.js";
import { AtmosphereIntents, type AtmosphereIntentName, runAtmosphereIntent } from "./atmosphere-intents.js";
import { CommsIntents, type CommsIntentName, runCommsIntent } from "./comms-intents.js";
import { AudioIntents, type AudioIntentName, runAudioIntent } from "./audio-intents.js";
import { RollIntents, type RollIntentName, onePerCharacter, runRollIntent } from "./roll-intents.js";
import { SaveIntents, type SaveIntentName, runSaveIntent } from "./save-intents.js";
import { CreationIntents, type CreationIntentName, runCreationIntent } from "./creation-intents.js";
import { PuzzleIntents, type PuzzleIntentName, runPuzzleIntent } from "./puzzle-intents.js";

export { IntentError };

// The intent contract (PRD §10.7): what a client may ask, validated here and turned into facts by a pure
// `runIntent`, one file per area (*-intents.ts). `room:join`, `room:leave` and `session:start` need the socket or the
// store, so the gateway runs them itself with these same schemas.

/**
 * Players join with the room code and a callsign, or with their resume token. The Warden never uses a code
 * (#55): their console joins by room id, and owning the room (the session cookie) is the authorization.
 */
export const RoomJoin = z.discriminatedUnion("as", [
  z.object({
    as: z.literal("player"),
    code: z.string().transform((s) => s.toUpperCase()).pipe(RoomCode),
    displayName: Name.optional(),
    resumeToken: z.string().min(1).max(64).optional()
  }),
  z.object({ as: z.literal("warden"), roomId: Id })
]);
export type TRoomJoin = z.infer<typeof RoomJoin>;

// Socket.IO sends an omitted payload as null, so "nothing" is null, undefined or {}.
const Nothing = z.object({}).strict().nullish();

/** A note's name: empty reads NOTE n. */
const NoteName = cleanText(0, LIMITS.note.name);
const noteOf = (ctx: CharacterCtx, id: string) => {
  const n = notesOf(ctx.state).find((x) => x.id === id);
  if (!n) throw new IntentError("NO_SUCH_NOTE");
  return n;
};

export const Intents = {
  "room:leave": Nothing,
  "room:kick": z.object({ seatId: Id }),
  "room:rename-seat": z.object({ seatId: Id, displayName: Name }),
  /** A patch: only what changed, merged onto the room's settings (two quick toggles never undo each other). */
  "room:settings": RoomSettings.partial().extend({
    skills: z.array(cleanText(1, LIMITS.roomSkills.chars)).max(LIMITS.roomSkills.entries).optional()
  }),
  /** KEEP: a kept one-shot never expires (ACC-05, ACC-07). */
  "room:keep": z.object({ kept: z.boolean() }),
  "session:start": Nothing,
  /** END SESSION: KEEP (one-shots), and the survivors the Warden confirms for High Score (§5.13). */
  "session:end": z.object({ keep: z.boolean().optional(), survivors: z.array(Id).max(60).optional() }).strict().nullish(),
  /** NOT-01: the Warden's private notes, the whole text each time (the console saves them debounced). Never a player's. */
  "notes:set": z.object({ notes: z.string().max(LIMITS.note.text).transform(stripControl), noteId: Id.optional() }).strict(),
  /** NOT-03: another note, named; the ack names it. */
  "note:add": z.object({ name: NoteName }).strict(),
  "note:rename": z.object({ noteId: Id, name: NoteName }).strict(),
  /** The last note can't go: a room always has one. */
  "note:delete": z.object({ noteId: Id }).strict(),
  ...CharacterIntents,
  ...CreationIntents,
  ...RollIntents,
  ...PromptIntents,
  ...DamageIntents,
  ...CombatIntents,
  ...SafetyIntents,
  ...MapIntents,
  ...TokenIntents,
  ...AtmosphereIntents,
  ...CommsIntents,
  ...AudioIntents,
  ...SaveIntents,
  ...PuzzleIntents
} as const;
export type IntentName = keyof typeof Intents;

export const WARDEN_ONLY: ReadonlySet<IntentName> = new Set([
  "comms:mail-send",
  "comms:mail-recall",
  "room:kick",
  "room:rename-seat",
  "room:settings",
  "room:keep",
  "session:start",
  "session:end",
  "notes:set",
  "note:add",
  "note:rename",
  "note:delete",
  "character:assign",
  "character:status",
  "roll:demand",
  "stress:add",
  "panic:call",
  "prompt:resolve",
  "encounter:start",
  "encounter:advance",
  "encounter:end",
  "safety:ack",
  "safety:lists",
  "safety:dismiss",
  "safety:checkin",
  "zone:save",
  "zone:delete",
  "map:grid",
  "map:bands",
  "zones:reveal",
  "zones:import",
  "deck:shelve",
  "deck:switch",
  "deck:delete",
  "token:place",
  "token:update",
  "token:remove",
  "token:lock",
  "token:hide",
  "event:broadcast",
  "timer:start",
  "timer:pause",
  "timer:extend",
  "timer:stop",
  "env:set",
  "comms:channel-open",
  "comms:channel-close",
  "audio:bed",
  "audio:sting",
  "audio:levels",
  "save:mark",
  "save:delete",
  "save:restore",
  "puzzle:save",
  "puzzle:delete",
  "puzzle:arm",
  "puzzle:control",
  "puzzle:deny"
]);

/**
 * SAF-01: these never name their sender. Their facts carry no seat, and the gateway stores them with actor = null, so
 * no seat ID reaches the event log or any socket.
 */
export const ANONYMOUS: ReadonlySet<IntentName> = new Set(["safety:signal", "safety:suggest", "safety:reply"]);

/** The room, who is asking, and what an intent may need: dice, ids, the clock and the content pack. */
export type IntentCtx = CharacterCtx;

const isCharacterIntent = (name: IntentName): name is CharacterIntentName => name in CharacterIntents;
const isRollIntent = (name: IntentName): name is RollIntentName => name in RollIntents;
const isPromptIntent = (name: IntentName): name is PromptIntentName => name in PromptIntents;
const isDamageIntent = (name: IntentName): name is DamageIntentName => name in DamageIntents;
const isCombatIntent = (name: IntentName): name is CombatIntentName => name in CombatIntents;
const isSafetyIntent = (name: IntentName): name is SafetyIntentName => name in SafetyIntents;
const isMapIntent = (name: IntentName): name is MapIntentName => name in MapIntents;
const isTokenIntent = (name: IntentName): name is TokenIntentName => name in TokenIntents;
const isAtmosphereIntent = (name: IntentName): name is AtmosphereIntentName => name in AtmosphereIntents;
const isCommsIntent = (name: IntentName): name is CommsIntentName => name in CommsIntents;
const isAudioIntent = (name: IntentName): name is AudioIntentName => name in AudioIntents;
const isSaveIntent = (name: IntentName): name is SaveIntentName => name in SaveIntents;
export { crewName };
const isCreationIntent = (name: IntentName): name is CreationIntentName => name in CreationIntents;
const isPuzzleIntent = (name: IntentName): name is PuzzleIntentName => name in PuzzleIntents;

/** Pure: checks the role, parses the payload (a ZodError means a malformed one) and returns the facts. */
export function runIntent(ctx: IntentCtx, name: IntentName, raw: unknown): Fact[] {
  const facts = dispatch(ctx, name, raw);
  // PAN-01: the queue never drops a pending prompt, so the prompts that can pile up (a panic's or a wound's effects,
  // a death save's outcome: the Warden's own actions) are bounded here. Past the cap the action is refused whole.
  const raised = facts.filter((f) => f.t === "prompt:raised" && !onePerCharacter(f.prompt.kind, f.prompt.payload)).length;
  if (raised) {
    const resolved = new Set(facts.flatMap((f) => (f.t === "prompt:resolved" ? [f.promptId] : [])));
    const open = ctx.state.prompts.filter((p) => !resolved.has(p.id) && !onePerCharacter(p.kind, p.payload)).length;
    if (open + raised > CAP.prompts) throw new IntentError("QUEUE_FULL");
  }
  // ROL-04: nor is a pending demand ever dropped, so every intent that issues one (roll:demand, a Marine's trauma assist)
  // is bounded here too: past 50 pending, refused whole.
  const issued = facts.filter((f) => f.t === "demand:issued").length;
  if (issued && ctx.state.demands.filter((d) => !answeredBy(d, ctx.state.seats)).length + issued > CAP.demands) throw new IntentError("QUEUE_FULL");
  return facts;
}

function dispatch(ctx: IntentCtx, name: IntentName, raw: unknown): Fact[] {
  if (WARDEN_ONLY.has(name) && ctx.role !== "warden") throw new IntentError("FORBIDDEN");
  if (isCharacterIntent(name)) return runCharacterIntent(ctx, name, raw);
  if (isRollIntent(name)) return runRollIntent(ctx, name, raw);
  if (isPromptIntent(name)) return runPromptIntent(ctx, name, raw);
  if (isDamageIntent(name)) return runDamageIntent(ctx, name, raw);
  if (isCombatIntent(name)) return runCombatIntent(ctx, name, raw);
  if (isSafetyIntent(name)) return runSafetyIntent(ctx, name, raw);
  if (isMapIntent(name)) return runMapIntent(ctx, name, raw);
  if (isTokenIntent(name)) return runTokenIntent(ctx, name, raw);
  if (isAtmosphereIntent(name)) return runAtmosphereIntent(ctx, name, raw);
  if (isCommsIntent(name)) return runCommsIntent(ctx, name, raw);
  if (isAudioIntent(name)) return runAudioIntent(ctx, name, raw);
  if (isSaveIntent(name)) return runSaveIntent(ctx, name, raw);
  if (isCreationIntent(name)) return runCreationIntent(ctx, name, raw);
  if (isPuzzleIntent(name)) return runPuzzleIntent(ctx, name, raw);
  const room = ctx.state.room;
  switch (name) {
    case "room:kick": {
      const { seatId } = Intents[name].parse(raw);
      const seat = playerSeat(ctx.state, seatId);
      return [{ t: "seat:left", seatId: seat.id, displayName: seat.displayName }];
    }
    case "room:rename-seat": {
      const { seatId, displayName } = Intents[name].parse(raw);
      return [{ t: "seat:renamed", seatId: playerSeat(ctx.state, seatId).id, displayName: crewName(displayName) }];
    }
    case "room:settings":
      return [{ t: "room:settings", settings: { ...room.settings, ...Intents[name].parse(raw) } }];
    case "room:keep": {
      const { kept } = Intents[name].parse(raw);
      if (room.mode !== "oneshot") throw new IntentError("NOT_ONESHOT");
      return [{ t: "room:kept", kept }];
    }
    case "session:end": {
      const p = Intents[name].parse(raw);
      if (room.status !== "live") throw new IntentError("NOT_LIVE");
      const keep = p?.keep !== undefined && room.mode === "oneshot" ? [{ t: "room:kept" as const, kept: p.keep }] : [];
      // §5.13: each survivor gets High Score +1. By default, every seated character in play; the Warden may name them.
      const survivors = p?.survivors
        ? crewIn(ctx, p.survivors)
        : ctx.state.characters.filter((c) => c.seatId !== null && isInPlay(c));
      const scores: Fact[] = survivors.map((c) => ({ t: "character:patched", characterId: c.id, patch: { highScore: c.highScore + 1 } }));
      return [...scores, { t: "session:ended", session: room.session }, ...keep];
    }
    case "notes:set": {
      const { notes, noteId = FIRST_NOTE } = Intents[name].parse(raw);
      // Nothing new (an echo, or a flush with no typing since): no fact, so the log holds only real saves.
      return notes === noteOf(ctx, noteId).text ? [] : [{ t: "notes:set", notes, noteId }];
    }
    case "note:add": {
      const { name: noteName } = Intents[name].parse(raw);
      // Every Warden sync carries them whole, so a room keeps a bounded number.
      if (notesOf(ctx.state).length >= CAP.notes) throw new IntentError("TOO_MANY_NOTES");
      return [{ t: "note:named", noteId: ctx.newId(), name: noteName }];
    }
    case "note:rename": {
      const p = Intents[name].parse(raw);
      return noteOf(ctx, p.noteId).name === p.name ? [] : [{ t: "note:named", noteId: p.noteId, name: p.name }];
    }
    case "note:delete": {
      const { noteId } = Intents[name].parse(raw);
      noteOf(ctx, noteId);
      if (notesOf(ctx.state).length === 1) throw new IntentError("LAST_NOTE");
      return [{ t: "note:removed", noteId }];
    }
    case "room:leave":
    case "session:start":
      throw new Error(`${name} is run by the gateway`);
  }
}
