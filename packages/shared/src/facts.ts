// Event-sourced room state (PRD §10.4). `Fact` is the append-only log alphabet; `reduce` is the only way
// state changes. The server folds facts into authoritative state, clients fold the same facts to stay in
// sync, and the replay folds a prefix of the log: one reducer, three jobs.

import type {
  TAudioBus,
  TTrack,
  TBands,
  TChannel,
  TCharacter,
  TCharacterView,
  TCommsMessage,
  TMail,
  TDeathSave,
  TDemand,
  TEnv,
  TGameMap,
  TPrompt,
  TPuzzle,
  TPuzzleRequest,
  TPuzzleRun,
  TRollLog,
  TNote,
  TSavePoint,
  TRoom,
  TRoomSettings,
  TRoomState,
  TSafetySignal,
  TSafetySuggestion,
  TSeat,
  TShipEvent,
  TTile,
  TTimer,
  TToken,
  TZone
} from "./entities.js";

// A wound roll is a roll:logged (kind wound, with its table entry), so it needs no fact of its own.
export type Fact =
  | { t: "room:created"; room: TRoom }
  | { t: "room:renamed"; name: string }
  | { t: "room:code"; code: string }
  | { t: "room:status"; status: TRoom["status"] }
  | { t: "room:kept"; kept: boolean }
  | { t: "room:settings"; settings: TRoomSettings }
  | { t: "session:started"; session: number }
  | { t: "session:ended"; session: number }
  | { t: "seat:joined"; seat: TSeat }
  | { t: "seat:connection"; seatId: string; connected: boolean }
  /** `displayName`: the callsign the seat had, for the LOG once its join has left the log's tail (absent in older logs). */
  | { t: "seat:left"; seatId: string; displayName?: string }
  | { t: "seat:renamed"; seatId: string; displayName: string }
  | { t: "character:created"; character: TCharacter }
  | { t: "character:patched"; characterId: string; patch: Partial<Omit<TCharacter, "id">> }
  | { t: "character:assigned"; characterId: string; seatId: string | null }
  | { t: "character:status"; characterId: string; status: TCharacter["status"] }
  /** Player-facing only: the viewer's current projection of one character (see visibility.ts). */
  | { t: "character:set"; character: TCharacterView }
  | { t: "roll:logged"; roll: TRollLog }
  /** A manual recovery, for the LOG (DMG-06); the sheet change comes in the character:patched beside it. */
  | { t: "recovery:applied"; characterId: string; kind: "health" | "wound" | "bleeding"; amount: number }
  /** What a hit did, for the LOG (§5.10). The sheet changes come in the character:patched beside it. */
  | {
      t: "damage:applied";
      characterId: string;
      amount: number;
      woundType: TCharacter["weapons"][number]["woundType"];
      dr: number;
      stoppedBy: "cover" | "armor" | null;
      coverDestroyed: boolean;
      armorDestroyed: boolean;
      toHealth: number;
      wounds: number;
    }
  | { t: "demand:issued"; demand: TDemand }
  | { t: "demand:resolved"; demandId: string; seatId: string }
  | { t: "prompt:raised"; prompt: TPrompt }
  | { t: "prompt:resolved"; promptId: string }
  | { t: "deathsave:rolled"; deathSave: TDeathSave }
  | { t: "deathsave:revealed"; characterId: string }
  /** Player-facing only: a new death save, rolled hidden, replaced this character's last one; its result stays the Warden's. */
  | { t: "deathsave:hidden"; characterId: string }
  | { t: "encounter:started" }
  | { t: "encounter:round"; round: number }
  | { t: "encounter:ended" }
  | { t: "map:set"; map: TGameMap }
  /** MAP-10: the active deck shelved as it is (map, zones, tokens), leaving the slot empty for a new one. */
  | { t: "deck:shelved" }
  /** MAP-10: a shelved deck made active, the active one (if any) shelved in its place. */
  | { t: "deck:switched"; deckId: string }
  | { t: "deck:removed"; deckId: string }
  | { t: "map:grid"; pxPerCell: number; metersPerCell: number }
  | { t: "map:bands"; bands: TBands }
  /** Player-facing only: the tiles the viewer may load now, and the deckplan's name once a zone of it is revealed (OQ-30). */
  | { t: "map:tiles"; tiles: TTile[]; name: string }
  | { t: "zone:upserted"; zone: TZone }
  | { t: "zone:removed"; zoneId: string }
  | { t: "zones:revealed"; zoneIds: string[]; revealed: boolean; at: number }
  /**
   * Player-facing only: zones that just became visible, with their geometry. `revealed` when a reveal sent it (the LOG's
   * line, MAP-04's sweep); a revealed zone's redraw, or a replay of its tracing, comes without it.
   */
  | { t: "zones:shown"; zones: TZone[]; revealed?: true }
  | { t: "token:placed"; token: TToken }
  | { t: "token:updated"; tokenId: string; patch: Partial<Pick<TToken, "kind" | "glyph" | "icon" | "label" | "characterId" | "rot" | "door" | "blind" | "puzzleId">> }
  | { t: "token:moved"; tokenId: string; x: number; y: number }
  | { t: "token:removed"; tokenId: string }
  | { t: "token:locked"; tokenId: string; locked: boolean }
  | { t: "token:hidden"; tokenId: string; hidden: boolean }
  | { t: "channel:upserted"; channel: TChannel }
  | { t: "channel:removed"; channelId: string }
  | { t: "comms:sent"; message: TCommsMessage }
  /** Issue #12: a mail sent, opened by one of its recipients, recalled from every inbox. */
  | { t: "mail:sent"; mail: TMail }
  | { t: "mail:read"; mailId: string; characterId: string }
  | { t: "mail:recalled"; mailId: string }
  /** A player's whole inbox, sent only by visibility.ts when the character it follows changes (never in the log). */
  | { t: "mail:inbox"; mails: TMail[] }
  /** Issue #13 (PUZ-01): a template saved (new or changed) or deleted. */
  | { t: "puzzle:saved"; puzzle: TPuzzle }
  | { t: "puzzle:deleted"; puzzleId: string }
  /**
   * PUZ-04: a run as it is now, whole: armed, a move made, the Warden's control, the clock (paused while its solver is
   * offline), the solver's GIVE UP asked (`quit`) or refused, or `ended` when this fact gave it its result.
   */
  | { t: "puzzle:run"; run: TPuzzleRun; cause: "armed" | "move" | "warden" | "clock" | "ended" | "quit" | "refused" }
  /** The Warden's CLOSE: the run leaves every screen. */
  | { t: "puzzle:removed"; runId: string }
  /** PUZ-05: a player's ACCESS, and the Warden's answer (ARM or DENY). */
  | { t: "puzzle:requested"; request: TPuzzleRequest }
  | { t: "puzzle:answered"; requestId: string; armed: boolean }
  | { t: "event:fired"; event: TShipEvent }
  | { t: "timer:started"; timer: TTimer }
  | { t: "timer:updated"; timerId: string; state: TTimer["state"]; endsAt: number; remainingMs: number }
  /** Its visibility says who had the countdown, so its stop reaches only them, even replayed after it is gone. */
  | { t: "timer:stopped"; timerId: string; visibility: TTimer["visibility"] }
  | { t: "env:set"; zoneId: string | null; env: TEnv }
  | { t: "audio:bed"; bed: TAudioBus["bed"] }
  | { t: "audio:sting"; sting: NonNullable<TAudioBus["lastSting"]> }
  | { t: "audio:levels"; levels: TAudioBus["levels"] }
  /** AUD-03: an upload, the Warden's alone. */
  | { t: "track:added"; track: TTrack }
  /** A note's whole text; with no noteId (the facts from before NOT-03), the first note's. */
  | { t: "notes:set"; notes: string; noteId?: string }
  /** A note added or renamed. */
  | { t: "note:named"; noteId: string; name: string }
  | { t: "note:removed"; noteId: string }
  /** REP-05: a save point, at this fact's place in the log; and one deleted. */
  | { t: "save:marked"; save: TSavePoint }
  | { t: "save:removed"; saveId: string }
  /** REP-05/REP-03: the table brought back to a save point, or to a moment of an ended session (`from`, saveId ""),
   * on today's seats (`restored` in save-intents.ts). */
  | { t: "state:restored"; saveId: string; from?: { session: number; at: number }; parts: TRestoredParts }
  | { t: "safety:lists"; lines: string[]; veils: string[] }
  | { t: "safety:suggested"; suggestion: TSafetySuggestion }
  /** The Warden's DISMISS: the suggestion leaves the queue on every console. */
  | { t: "safety:dismissed"; suggestionId: string }
  | { t: "safety:signal"; signal: TSafetySignal }
  | { t: "safety:ack"; signalId: string; ack: NonNullable<TSafetySignal["ack"]> }
  /** SAF-04: a CHECK-IN opens (or closes, null); each answer is a level with no actor, counted into the tally. */
  | { t: "safety:checkin"; checkin: { id: string; ts: number } | null }
  | { t: "safety:tally"; checkinId: string; level: "green" | "amber" | "red" };

export interface RoomEvent {
  seq: number;
  ts: number;
  /** Always null for safety signals (SAF-01). */
  actorId: string | null;
  fact: Fact;
}

/**
 * Bounded tails so a long campaign cannot grow live state without limit. History tails are trimmed to these sizes. Pending work never is: prompts, demands, safety signals and suggestions are
 * bounded where they are raised (the intents refuse past the cap with QUEUE_FULL); only answered demands and
 * acknowledged signals are trimmed here.
 */
export const CAP = { rolls: 500, messages: 1000, channels: 20, tracks: 40, events: 50, prompts: 100, demands: 50, signals: 50, suggestions: 50, zones: 100, tokens: 100, timers: 20, notes: 20, saves: 20, decks: 10, mails: 100, puzzleRuns: 12 };

/**
 * REP-05: what a restore brings back: the crew and their seats, the map with its zones and tokens, the environment,
 * the comms channels, pending prompts and the encounter. The seats themselves, notes, uploads, messages and the log
 * stay; timers are a session's and START SESSION clears them anyway. `messages` rides along unchanged: a player's view of
 * them follows the restored channels (leak audit, 2026-10-22).
 */
export type TRestoredParts = Pick<TRoomState, "seats" | "characters" | "deathSaves" | "prompts" | "map" | "zones" | "tokens" | "env" | "channels" | "encounter" | "messages"> &
  Partial<Pick<TRoomState, "decks">>;

/**
 * Trims a list to `cap` by dropping its oldest finished items. Unfinished ones (a pending demand, a signal not yet
 * acknowledged) are never dropped: their bound is enforced where they're raised.
 */
const trimFinished = <T>(xs: T[], cap: number, finished: (x: T) => boolean): T[] => {
  let out = xs;
  for (let i = 0; out.length > cap && i < out.length; ) {
    if (finished(out[i]!)) out = out.filter((_, j) => j !== i);
    else i += 1;
  }
  return out;
};

/** A demand nobody asked still owes: every asked seat has answered, or has left the room. */
export const answeredBy = (d: TDemand, seats: TRoomState["seats"]) => d.seatIds.every((x) => d.doneBy.includes(x) || !seats.some((s) => s.id === x));

const tail = <T>(xs: T[], n: number): T[] => (xs.length > n ? xs.slice(xs.length - n) : xs);

export const EMPTY_ENV: TEnv = {
  atmosphere: null,
  o2: null,
  pressureKpa: null,
  tempC: null,
  radiation: null,
  gravityG: null,
  power: null,
  lights: null
};

export function emptyState(room: TRoom): TRoomState {
  return {
    room,
    seats: [],
    characters: [],
    map: null,
    zones: [],
    tokens: [],
    rolls: [],
    prompts: [],
    demands: [],
    deathSaves: [],
    channels: [],
    messages: [],
    mails: [],
    events: [],
    timers: [],
    env: EMPTY_ENV,
    audio: { bed: null, lastSting: null, levels: { beds: 100, stings: 100 } },
    tracks: [],
    encounter: { active: false, round: 0 },
    safety: { lines: [], veils: [], signals: [], suggestions: [], checkin: null },
    notes: [],
    saves: [],
    decks: [],
    puzzles: [],
    puzzleRuns: [],
    puzzleRequests: []
  };
}

const upsert = <T extends { id: string }>(xs: T[], item: T): T[] => {
  const i = xs.findIndex((x) => x.id === item.id);
  if (i === -1) return [...xs, item];
  const next = xs.slice();
  next[i] = item;
  return next;
};

const patchBy = <T extends { id: string }>(xs: T[], id: string, patch: Partial<T>): T[] =>
  xs.map((x) => (x.id === id ? { ...x, ...patch } : x));

/** The first note's id: the one every room starts with, and the one a notes:set from before NOT-03 wrote. */
export const FIRST_NOTE = "main";
/** A room's notes, never none: a room that has written nothing yet has its first one, empty. */
export const notesOf = (s: TRoomState): TNote[] => (s.notes.length ? s.notes : [{ id: FIRST_NOTE, name: "", text: "" }]);
/** A note changed, or added (the first one is, on its first save or name). */
const withNote = (notes: TNote[], id: string, patch: Partial<TNote>): TNote[] =>
  notes.some((n) => n.id === id) ? patchBy(notes, id, patch) : [...notes, { id, name: "", text: "", ...patch }];

const room = (s: TRoomState, patch: Partial<TRoom>): TRoomState => ({ ...s, room: { ...s.room, ...patch } });
/** START SESSION gives every trait its uses back (CRW-11). */
const rested = (c: TCharacterView): TCharacterView =>
  "traits" in c && c.traits?.some((x) => x.used > 0) ? { ...c, traits: c.traits.map((x) => ({ ...x, used: 0 })) } : c;

/** Pure fold. Unknown facts are ignored so an older client survives a newer server. */
export function reduce(s: TRoomState, event: RoomEvent): TRoomState {
  const f = event.fact;
  switch (f.t) {
    case "room:created":
      return emptyState(f.room);
    case "room:renamed":
      return room(s, { name: f.name });
    case "room:code":
      return room(s, { code: f.code });
    case "room:status":
      return room(s, { status: f.status, lastActiveAt: event.ts });
    case "room:kept":
      return room(s, { kept: f.kept });
    case "room:settings":
      return room(s, { settings: f.settings });
    case "session:started":
      return { ...room(s, { session: f.session, status: "live", sessionStartedAt: event.ts }), rolls: [], events: [], timers: [], demands: [], puzzleRuns: [], puzzleRequests: [], characters: s.characters.map(rested) };
    case "session:ended":
      return { ...room(s, { status: "ended", sessionStartedAt: null, sessionEndedAt: event.ts }), encounter: { active: false, round: 0 } };

    case "seat:joined":
      return { ...s, seats: upsert(s.seats, f.seat) };
    case "seat:connection":
      return { ...s, seats: patchBy(s.seats, f.seatId, f.connected ? { connected: true } : { connected: false, lastSeenAt: event.ts }) };
    case "seat:left":
      // A seat that leaves never comes back (its resume token dies with it): its characters return to the roster,
      // free to be claimed or assigned (CRW-01).
      return {
        ...s,
        seats: s.seats.filter((x) => x.id !== f.seatId),
        channels: s.channels.map((c) => ({ ...c, memberIds: c.memberIds.filter((id) => id !== f.seatId) })),
        characters: s.characters.map((c) => (c.seatId === f.seatId ? { ...c, seatId: null } : c))
      };
    case "seat:renamed":
      return { ...s, seats: patchBy(s.seats, f.seatId, { displayName: f.displayName }) };

    case "character:created":
    case "character:set":
      return { ...s, characters: upsert<TCharacterView>(s.characters, f.character) };
    case "character:patched":
      return { ...s, characters: s.characters.map((c) => (c.id === f.characterId ? ({ ...c, ...f.patch } as TCharacterView) : c)) };
    case "character:assigned":
      return {
        ...s,
        characters: patchBy<TCharacterView>(s.characters, f.characterId, { seatId: f.seatId }),
        seats: s.seats.map((x) =>
          x.id === f.seatId ? { ...x, characterId: f.characterId } : x.characterId === f.characterId ? { ...x, characterId: null } : x
        )
      };
    case "character:status":
      return { ...s, characters: patchBy<TCharacterView>(s.characters, f.characterId, { status: f.status }) };

    case "roll:logged":
      return { ...s, rolls: tail([...s.rolls, f.roll], CAP.rolls) };
    case "demand:issued":
      // Over the cap, answered demands go first (oldest first); a pending one is never dropped.
      return { ...s, demands: trimFinished(upsert(s.demands, f.demand), CAP.demands, (d) => answeredBy(d, s.seats)) };
    case "demand:resolved":
      return {
        ...s,
        demands: s.demands.map((d) => (d.id === f.demandId && !d.doneBy.includes(f.seatId) ? { ...d, doneBy: [...d.doneBy, f.seatId] } : d))
      };
    case "prompt:raised":
      // The queue never drops a pending prompt (PAN-01); its bound is enforced where prompts are raised.
      return { ...s, prompts: [...s.prompts, f.prompt] };
    case "prompt:resolved":
      return { ...s, prompts: s.prompts.filter((p) => p.id !== f.promptId) };
    case "deathsave:rolled":
      return { ...s, deathSaves: [...s.deathSaves.filter((d) => d.characterId !== f.deathSave.characterId), f.deathSave] };
    case "deathsave:revealed":
      return { ...s, deathSaves: s.deathSaves.map((d) => (d.characterId === f.characterId ? { ...d, revealed: true } : d)) };
    case "deathsave:hidden":
      return { ...s, deathSaves: s.deathSaves.filter((d) => d.characterId !== f.characterId) };

    case "encounter:started":
      return { ...s, encounter: { active: true, round: 1 } };
    case "encounter:round":
      return { ...s, encounter: { active: true, round: f.round } };
    case "encounter:ended":
      return { ...s, encounter: { active: false, round: 0 } };

    case "map:set":
      return { ...s, map: f.map, zones: [], tokens: [] };
    case "deck:shelved":
      return s.map ? { ...s, decks: [...s.decks, { map: s.map, zones: s.zones, tokens: s.tokens }], map: null, zones: [], tokens: [] } : s;
    case "deck:switched": {
      const d = s.decks.find((x) => x.map.id === f.deckId);
      if (!d) return s;
      const rest = s.decks.filter((x) => x !== d);
      return { ...s, decks: s.map ? [...rest, { map: s.map, zones: s.zones, tokens: s.tokens }] : rest, map: d.map, zones: d.zones, tokens: d.tokens };
    }
    case "deck:removed":
      return { ...s, decks: s.decks.filter((x) => x.map.id !== f.deckId) };
    case "map:grid":
      return s.map ? { ...s, map: { ...s.map, pxPerCell: f.pxPerCell, metersPerCell: f.metersPerCell } } : s;
    case "map:bands":
      return s.map ? { ...s, map: { ...s.map, bands: f.bands } } : s;
    case "map:tiles":
      return s.map ? { ...s, map: { ...s.map, tiles: f.tiles, name: f.name } } : s;
    case "zone:upserted":
      return { ...s, zones: upsert(s.zones, f.zone) };
    case "zone:removed":
      // A door that named the zone names none now, so it opens, closes and locks again (MAP-15, deep review R-011). A fold
      // of the same fact, so an old log replays to the same repaired room.
      return {
        ...s,
        zones: s.zones.filter((z) => z.id !== f.zoneId),
        tokens: s.tokens.map((k) => (k.door?.zoneId === f.zoneId ? { ...k, door: { ...k.door, zoneId: null } } : k))
      };
    case "zones:revealed": {
      const ids = new Set(f.zoneIds);
      return {
        ...s,
        zones: s.zones.map((z) => (ids.has(z.id) ? { ...z, revealed: f.revealed, revealedAt: f.revealed ? f.at : null } : z))
      };
    }
    case "zones:shown":
      return { ...s, zones: f.zones.reduce(upsert, s.zones) };

    case "token:placed":
      return { ...s, tokens: upsert(s.tokens, f.token) };
    case "token:updated":
      return { ...s, tokens: patchBy<TToken>(s.tokens, f.tokenId, f.patch) };
    case "token:moved":
      return { ...s, tokens: patchBy(s.tokens, f.tokenId, { x: f.x, y: f.y }) };
    case "token:removed":
      return { ...s, tokens: s.tokens.filter((k) => k.id !== f.tokenId) };
    case "token:locked":
      return { ...s, tokens: patchBy(s.tokens, f.tokenId, { locked: f.locked }) };
    case "token:hidden":
      return { ...s, tokens: patchBy(s.tokens, f.tokenId, { hidden: f.hidden }) };

    case "channel:upserted":
      return { ...s, channels: upsert(s.channels, f.channel) };
    case "channel:removed":
      return { ...s, channels: s.channels.filter((c) => c.id !== f.channelId) };
    case "comms:sent":
      return { ...s, messages: tail([...s.messages, f.message], CAP.messages) };
    case "mail:sent":
      return { ...s, mails: [...s.mails, f.mail] };
    case "mail:read":
      return { ...s, mails: s.mails.map((m) => (m.id === f.mailId && !m.readBy.includes(f.characterId) ? { ...m, readBy: [...m.readBy, f.characterId] } : m)) };
    case "mail:recalled":
      return { ...s, mails: s.mails.filter((m) => m.id !== f.mailId) };
    case "mail:inbox":
      return { ...s, mails: f.mails };
    case "puzzle:saved":
      return { ...s, puzzles: upsert(s.puzzles, f.puzzle) };
    case "puzzle:deleted":
      return { ...s, puzzles: s.puzzles.filter((p) => p.id !== f.puzzleId) };
    case "puzzle:run":
      // Ended runs make room for new ones; a live one is never dropped (LIMITS.puzzle.live bounds them), nor one whose
      // outcome waits for the Warden's CONFIRM (audit A11: ARM refuses, PENDING_FULL, when only those are left).
      return { ...s, puzzleRuns: trimFinished(upsert(s.puzzleRuns, f.run), CAP.puzzleRuns, (r) => r.result !== null && !r.pending) };
    case "puzzle:removed":
      return { ...s, puzzleRuns: s.puzzleRuns.filter((r) => r.id !== f.runId) };
    case "puzzle:requested":
      return { ...s, puzzleRequests: [...s.puzzleRequests, f.request] };
    case "puzzle:answered":
      return { ...s, puzzleRequests: s.puzzleRequests.filter((r) => r.id !== f.requestId) };
    case "event:fired":
      return { ...s, events: tail([...s.events, f.event], CAP.events) };
    case "timer:started":
      return { ...s, timers: upsert(s.timers, f.timer) };
    case "timer:updated":
      return { ...s, timers: patchBy(s.timers, f.timerId, { state: f.state, endsAt: f.endsAt, remainingMs: f.remainingMs }) };
    case "timer:stopped":
      return { ...s, timers: s.timers.filter((x) => x.id !== f.timerId) };
    case "env:set":
      return f.zoneId === null ? { ...s, env: f.env } : { ...s, zones: patchBy(s.zones, f.zoneId, { env: f.env }) };
    case "audio:bed":
      return { ...s, audio: { ...s.audio, bed: f.bed } };
    case "audio:sting":
      return { ...s, audio: { ...s.audio, lastSting: f.sting } };
    case "audio:levels":
      return { ...s, audio: { ...s.audio, levels: f.levels } };
    case "track:added":
      return { ...s, tracks: [...s.tracks, f.track] };

    // From notesOf: a room's first note, still implicit, takes its place ahead of a new one.
    case "notes:set":
      return { ...s, notes: withNote(notesOf(s), f.noteId ?? FIRST_NOTE, { text: f.notes }) };
    case "note:named":
      return { ...s, notes: withNote(notesOf(s), f.noteId, { name: f.name }) };
    case "note:removed":
      return { ...s, notes: notesOf(s).filter((n) => n.id !== f.noteId) };
    case "save:marked":
      return { ...s, saves: [...s.saves, f.save] };
    case "save:removed":
      return { ...s, saves: s.saves.filter((x) => x.id !== f.saveId) };
    case "state:restored":
      return { ...s, ...f.parts };
    case "safety:lists": {
      // A suggestion whose text is now in its list was accepted: it leaves the queue.
      const listed = (x: TSafetySuggestion) => (x.kind === "line" ? f.lines : f.veils).includes(x.text);
      return { ...s, safety: { ...s.safety, lines: f.lines, veils: f.veils, suggestions: s.safety.suggestions.filter((x) => !listed(x)) } };
    }
    case "safety:suggested":
      // A queue, never trimmed: its bound (50 waiting) is enforced where suggestions are made.
      return { ...s, safety: { ...s.safety, suggestions: [...s.safety.suggestions, f.suggestion] } };
    case "safety:dismissed":
      return { ...s, safety: { ...s.safety, suggestions: s.safety.suggestions.filter((x) => x.id !== f.suggestionId) } };
    case "safety:signal":
      // SAF-02: the alert stays until it is acknowledged. Over the cap, acknowledged signals go first; a waiting one
      // is never dropped (a burst of later signals once pushed an unanswered X-CARD out of the Warden's queue).
      return { ...s, safety: { ...s.safety, signals: trimFinished(upsert(s.safety.signals, f.signal), CAP.signals, (x) => x.ack !== null) } };
    case "safety:ack":
      return { ...s, safety: { ...s.safety, signals: patchBy(s.safety.signals, f.signalId, { ack: f.ack }) } };
    case "safety:checkin":
      return { ...s, safety: { ...s.safety, checkin: f.checkin && { ...f.checkin, green: 0, amber: 0, red: 0 } } };
    case "safety:tally": {
      const c = s.safety.checkin;
      return c?.id === f.checkinId ? { ...s, safety: { ...s.safety, checkin: { ...c, [f.level]: c[f.level] + 1 } } } : s;
    }
    default:
      return s;
  }
}

export function replay(initial: TRoom, events: RoomEvent[]): TRoomState {
  return events.reduce(reduce, emptyState(initial));
}
