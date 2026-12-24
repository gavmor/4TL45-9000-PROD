// Fog of war (PRD §10.8). Enforced here and nowhere else: the full sync, every broadcast and the history
// tail pass through these functions before they touch a player socket.

import type {
  TCharacterView,
  TCommsMessage,
  TChannel,
  TGameMap,
  TMail,
  TPoint,
  TPrompt,
  TPuzzleRun,
  TRoomState,
  TRollLog,
  TRosterCharacter,
  TShipEvent,
  TTile,
  TToken,
  TZone
} from "./entities.js";
import { lockable } from "./entities.js";
import type { Fact } from "./facts.js";
import { isGone } from "./character-intents.js";

export interface Viewer {
  seatId: string;
  role: "warden" | "player";
}

// ── helpers ──────────────────────────────────────────────────────────────────

export function rosterOf(c: TCharacterView): TRosterCharacter {
  const { id, seatId, claimable, status, name, pronouns, classId, health, wounds, stress, bleeding, conditions, highScore } = c;
  // The armor's numbers, never the Warden's mark on it (CRW-11): a crewmate's overrides are their own.
  const armor = c.armor && { name: c.armor.name, ap: c.armor.ap, dr: c.armor.dr, destroyed: c.armor.destroyed };
  // The avatar is the crew's to see (PRD #77): the roster and its cards show it.
  return { id, seatId, claimable, status, name, pronouns, ...(c.avatar ? { avatar: c.avatar } : {}), classId, health, wounds, stress, armor, bleeding, conditions, highScore, roster: true };
}

const characterFor = (c: TCharacterView, v: Viewer): TCharacterView => (c.seatId === v.seatId ? c : rosterOf(c));

/** The prompts a player sees: their own requests, a panic check (PAN-07) or a RESTART (PRD #77), so their screen can say it waits. */
const ownRequest = (p: TPrompt, s: TRoomState, v: Viewer) =>
  (p.kind === "panicRequest" || p.kind === "creationRestart") && s.characters.some((c) => c.id === p.characterId && c.seatId === v.seatId);

/** A public roll names the demand it answered only to the seats that demand asked (§10.8: demands are theirs). */
const rollFor = (r: TRollLog, v: Viewer, s: TRoomState): TRollLog =>
  r.demandId && !s.demands.some((d) => d.id === r.demandId && d.seatIds.includes(v.seatId)) ? { ...r, demandId: null } : r;

const canSeeChannel = (c: TChannel, v: Viewer) => c.memberIds.includes(v.seatId);

const canSeeMessage = (m: TCommsMessage, v: Viewer, channels: TChannel[]) =>
  m.fromSeatId === v.seatId ||
  m.toSeatId === v.seatId ||
  (m.channelId !== null && channels.some((c) => c.id === m.channelId && canSeeChannel(c, v)));

/** Issue #12: whose mail this viewer reads: their seat's character, not dead or retired (a mail is the character's). */
const readersOf = (s: TRoomState, v: Viewer) => s.characters.filter((c) => c.seatId === v.seatId && !isGone(c)).map((c) => c.id);
/** A mail as its recipient has it: who else it went to, and who else opened it, are the Warden's to know (COM-07). */
const mailFor = (m: TMail, mine: string[]): TMail => ({ ...m, toCharacterIds: m.toCharacterIds.filter((id) => mine.includes(id)), readBy: m.readBy.filter((id) => mine.includes(id)) });
const inboxOf = (s: TRoomState, v: Viewer): TMail[] => {
  const mine = readersOf(s, v);
  return s.mails.filter((m) => m.toCharacterIds.some((id) => mine.includes(id))).map((m) => mailFor(m, mine));
};

const targets = (e: TShipEvent, v: Viewer) => e.target === "all" || e.target.includes(v.seatId);
/** An event sent to chosen crew names only this viewer: who else it reached is the Warden's to know (ATM-01). */
const eventFor = (e: TShipEvent, v: Viewer): TShipEvent => (e.target === "all" ? e : { ...e, target: [v.seatId] });

type Seg = [TPoint, TPoint];
const cross = (o: TPoint, a: TPoint, b: TPoint) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const segmentsCross = ([p1, p2]: Seg, [q1, q2]: Seg) =>
  cross(p1, p2, q1) * cross(p1, p2, q2) <= 0 && cross(q1, q2, p1) * cross(q1, q2, p2) <= 0 &&
  Math.max(p1.x, p2.x) >= Math.min(q1.x, q2.x) && Math.max(q1.x, q2.x) >= Math.min(p1.x, p2.x) &&
  Math.max(p1.y, p2.y) >= Math.min(q1.y, q2.y) && Math.max(q1.y, q2.y) >= Math.min(p1.y, p2.y);

export function insidePolygon(p: TPoint, poly: TPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Exact polygon/rectangle overlap: a bounding box would leak the tiles around a revealed zone. */
function polygonTouchesRect(poly: TPoint[], x: number, y: number, size: number): boolean {
  const corners = [{ x, y }, { x: x + size, y }, { x: x + size, y: y + size }, { x, y: y + size }];
  if (poly.some((p) => p.x >= x && p.x <= x + size && p.y >= y && p.y <= y + size)) return true;
  if (corners.some((c) => insidePolygon(c, poly))) return true;
  const rectEdges = corners.map((c, i): Seg => [c, corners[(i + 1) % 4]!]);
  return poly.some((p, i) => rectEdges.some((e) => segmentsCross([p, poly[(i + 1) % poly.length]!], e)));
}

/**
 * The deckplan as a player has it: the tiles a revealed zone touches (MAP-05), and its name only once one of its zones is
 * revealed, so a telling file name gives nothing away before play reaches it (OQ-30, Andrés at Gate 3).
 */
export const mapFor = (map: TGameMap, zones: TZone[]): TGameMap => ({
  ...map,
  name: zones.some((z) => z.revealed && z.mapId === map.id) ? map.name : "",
  tiles: visibleTiles(map, zones)
});

/** A door's or window's plan symbol (MAP-14): it stands in a wall, between rooms, so no room's fog covers it. */
const IN_WALL = /^obj\.(door|door_double|door_slide|window)$/;

/**
 * A token a player has: not hidden and, for a prop, not inside the fog (MAP-15, OQ-36: a prop inside a hidden zone,
 * and in no revealed one, waits for its room's reveal; crew, NPCs and monsters keep their own hidden flag).
 */
export function shownToken(k: TToken, s: TRoomState): boolean {
  if (k.hidden) return false;
  if (k.kind !== "prop" || IN_WALL.test(k.icon ?? "")) return true;
  const around = s.zones.filter((z) => z.mapId === k.mapId && insidePolygon(k, z.polygon));
  return !around.length || around.some((z) => z.revealed);
}

/**
 * A door's zone is the Warden's to know (it would name a hidden one): a player's copy names none (MAP-15). NO VISION
 * (`blind`, issue #11) is the Warden's fog control: no copy carries it, so turning it on tells the table nothing. A
 * puzzle behind a token shows as a lock (`access`), never which puzzle (PUZ-05).
 */
const tokenFor = ({ blind: _, puzzleId, ...k }: TToken, s: TRoomState): TToken => ({
  ...k,
  ...(k.door?.zoneId ? { door: { ...k.door, zoneId: null } } : {}),
  ...(lockable(k.kind) && puzzleId && s.puzzles.some((p) => p.id === puzzleId) ? { access: true as const } : {})
});

/**
 * PUZ-04, PUZ-07: a run reaches its solver, its watchers and its clue holders, never with its answer (a clue card shows
 * one only where the Warden chose so). The clue goes to its holders alone, and who holds it to no one; a holder who
 * neither solves nor watches gets the card and how the run stands (what it looks like, to name a wire), not its moves.
 */
const plays = (r: TPuzzleRun, v: Viewer) => r.solverSeatId === v.seatId || r.watcherSeatIds.includes(v.seatId);
const inRun = (r: TPuzzleRun, v: Viewer) => plays(r, v) || !!r.clueSeatIds?.includes(v.seatId);
function runFor(r: TPuzzleRun, v: Viewer): TPuzzleRun {
  // The outcomes (hidden zones and tokens, the event's words) and the harm held for CONFIRM are the Warden's (PUZ-10).
  const mine = { ...r, secret: null, clueSeatIds: [], clue: r.clueSeatIds?.includes(v.seatId) ? r.clue : null, outcomes: null, pending: null };
  return plays(r, v) ? mine : { ...mine, revealed: [], struck: [], moves: [], turned: [] };
}

/** The props a change to these zones brought out of the fog (placed) or put back in it (removed). */
function propsAround(zoneIds: string[], before: TRoomState, after: TRoomState): Fact[] {
  const polygons = [...before.zones, ...after.zones].filter((z) => zoneIds.includes(z.id)).map((z) => z.polygon);
  return after.tokens.flatMap((k): Fact[] => {
    if (k.kind !== "prop" || !polygons.some((p) => insidePolygon(k, p))) return [];
    const was = before.tokens.find((x) => x.id === k.id);
    const [had, has] = [!!was && shownToken(was, before), shownToken(k, after)];
    return had === has ? [] : has ? [{ t: "token:placed", token: tokenFor(k, after) }] : [{ t: "token:removed", tokenId: k.id }];
  });
}

/** Only the tiles that intersect a revealed zone (MAP-05). */
export function visibleTiles(map: TGameMap, zones: TZone[]): TTile[] {
  const open = zones.filter((z) => z.revealed && z.mapId === map.id);
  // Zones snap to the grid, so a wall on a tile edge only touches the tile beyond it: each tile is tested half a pixel
  // inside its edges, and only a zone that reaches into it counts (deep review R-001).
  return map.tiles.filter((t) => open.some((z) => polygonTouchesRect(z.polygon, t.col * map.tileSize + 0.5, t.row * map.tileSize + 0.5, map.tileSize - 1)));
}

// ── state ────────────────────────────────────────────────────────────────────

/** Strips everything a player must never receive. The Warden sees the raw state. */
export function visibleStateFor(s: TRoomState, v: Viewer): TRoomState {
  if (v.role === "warden") return s;
  return {
    ...s,
    characters: s.characters.map((c) => characterFor(c, v)),
    map: s.map && mapFor(s.map, s.zones),
    zones: s.zones.filter((z) => z.revealed),
    tokens: s.tokens.filter((k) => shownToken(k, s)).map((k) => tokenFor(k, s)),
    rolls: s.rolls.filter((r) => r.visibility === "public").map((r) => rollFor(r, v, s)),
    prompts: s.prompts.filter((p) => ownRequest(p, s, v)),
    demands: s.demands.filter((d) => d.seatIds.includes(v.seatId)),
    deathSaves: s.deathSaves.filter((d) => d.revealed),
    channels: s.channels.filter((c) => canSeeChannel(c, v)),
    messages: s.messages.filter((m) => canSeeMessage(m, v, s.channels)),
    mails: inboxOf(s, v),
    events: s.events.filter((e) => targets(e, v)).map((e) => eventFor(e, v)),
    timers: s.timers.filter((x) => x.visibility === "all"),
    // AUD-03: the uploads are the Warden's (a name could tell); a player gets a sound's url only when it plays.
    tracks: [],
    safety: {
      ...s.safety,
      // An answered signal, without its note or the moment it was tapped (who reached for a phone then, leak audit 2026-10-17).
      signals: s.safety.signals.filter((x) => x.ack !== null).map((x) => ({ ...x, note: "", ts: 0 })),
      suggestions: [],
      // SAF-04: players see that a CHECK-IN is open, never the tally.
      checkin: s.safety.checkin && { ...s.safety.checkin, green: 0, amber: 0, red: 0 }
    },
    notes: [],
    saves: [],
    decks: [],
    puzzles: [],
    puzzleRuns: s.puzzleRuns.filter((r) => inRun(r, v)).map((r) => runFor(r, v)),
    puzzleRequests: s.puzzleRequests.filter((r) => r.seatId === v.seatId)
  };
}

// ── facts ────────────────────────────────────────────────────────────────────

/** A player's table as a restore rebuilds it: their own projection of the parts it carries (REP-05, MAP-10). */
function rebuilt(s: TRoomState, v: Viewer) {
  const { seats, characters, deathSaves, prompts, map, zones, tokens, env, channels, encounter, messages } = visibleStateFor(s, v);
  return { seats, characters, deathSaves, prompts, map, zones, tokens, env, channels, encounter, messages };
}

/**
 * Rewrites one fact for one viewer into zero or more facts. `after` is the state the fact produced: a
 * reveal must carry geometry and tiles the player never had, and a hide must take them back. `before`, the state
 * before it, lets a change this viewer can't see send nothing (R-009).
 */
export function visibleFactFor(f: Fact, v: Viewer, after: TRoomState, before?: TRoomState): Fact[] {
  if (v.role === "warden") return [f];
  const out = factFor(f, v, after, before);
  // A mail follows its character (issue #12): a seat that gains or loses one (assigned, dead, a restore) gets its whole
  // inbox anew. Only a mail fact changes the mail itself, and those say so on their own.
  if (!before || f.t.startsWith("mail:")) return out;
  const [was, is] = [readersOf(before, v), readersOf(after, v)];
  return was.join() === is.join() ? out : [...out, { t: "mail:inbox", mails: inboxOf(after, v) }];
}

function factFor(f: Fact, v: Viewer, after: TRoomState, before?: TRoomState): Fact[] {
  const tiles = (): Fact[] => (after.map ? [{ t: "map:tiles", tiles: visibleTiles(after.map, after.zones), name: mapFor(after.map, after.zones).name }] : []);

  switch (f.t) {
    case "prompt:raised":
      return ownRequest(f.prompt, after, v) ? [f] : [];
    case "prompt:resolved":
      // Only the end of a prompt this viewer had; without `before` (the history), none.
      return before?.prompts.some((p) => p.id === f.promptId && ownRequest(p, before, v)) ? [f] : [];
    case "state:restored":
    case "deck:shelved":
    case "deck:switched": {
      // REP-05: a player's table, rebuilt: their own projection of the restored room, and nothing of the save it came from.
      // MAP-10: a deck shelved or switched in rebuilds it the same way: the active deck is all they ever get.
      const parts = rebuilt(after, v);
      // Nothing to a player whose table it leaves as it was (Gate 4 leak audit): it would only tell them the Warden acted.
      return before && JSON.stringify(rebuilt(before, v)) === JSON.stringify(parts) ? [] : [{ t: "state:restored", saveId: "", parts }];
    }
    case "deck:removed":
    case "save:marked":
    case "save:removed":
    case "notes:set":
    case "note:named":
    case "note:removed":
    case "safety:suggested":
    case "safety:dismissed":
    case "safety:signal":
    case "safety:tally":
      return [];

    case "character:created":
    case "character:patched":
    case "character:status":
    case "character:set": {
      const id = f.t === "character:created" || f.t === "character:set" ? f.character.id : f.characterId;
      const c = after.characters.find((x) => x.id === id);
      if (!c) return [];
      // What the crew LOG reads of a change (LOG-01): a new status, a Stress level. Both are on every roster card
      // (CRW-05), so they go as they are; the snapshot after them is the viewer's projection, judged against `after`.
      const { status, stress } = f.t === "character:patched" ? f.patch : {};
      const change: Fact[] =
        f.t === "character:status"
          ? [f]
          : status || stress
            ? [{ t: "character:patched", characterId: c.id, patch: { ...(status ? { status } : {}), ...(stress ? { stress } : {}) } }]
            : [];
      const card = characterFor(c, v);
      // A private edit to a crewmate's sheet leaves their roster card as it was: an unchanged card would still say
      // that, when, and (by the event's actor) who.
      const was = before?.characters.find((x) => x.id === id);
      if (!change.length && was && JSON.stringify(characterFor(was, v)) === JSON.stringify(card)) return [];
      return [...change, { t: "character:set", character: card }];
    }
    case "character:assigned": {
      const c = after.characters.find((x) => x.id === f.characterId);
      // The sheet as this viewer may see it comes first: a new owner's screen must never hold, for one render, a
      // roster-only character as its own (it crashed the terminal on the missing stats).
      return c ? [{ t: "character:set", character: characterFor(c, v) }, f] : [f];
    }

    case "roll:logged":
      return f.roll.visibility === "public" ? [{ t: "roll:logged", roll: rollFor(f.roll, v, after) }] : [];
    case "demand:issued":
      // Judged against the state it lands in (or today's, replayed): a demand a new session cleared stays gone.
      return f.demand.seatIds.includes(v.seatId) && after.demands.some((d) => d.id === f.demand.id) ? [f] : [];
    case "demand:resolved": {
      const d = after.demands.find((x) => x.id === f.demandId);
      return d && d.seatIds.includes(v.seatId) ? [f] : [];
    }
    case "deathsave:rolled":
      // Rolled hidden (DMG-04): the table learns only that the character's last save no longer stands (a revealed one
      // would otherwise stay on its screens), never the new result. The dying status comes with it anyway.
      return f.deathSave.revealed ? [f] : [{ t: "deathsave:hidden", characterId: f.deathSave.characterId }];
    case "deathsave:revealed": {
      // Judged against today's save: a newer, hidden one replaces the save this reveal opened, so an old reveal
      // replayed in a fresh sync must not carry it.
      const d = after.deathSaves.find((x) => x.characterId === f.characterId);
      return d?.revealed ? [{ t: "deathsave:rolled", deathSave: d }] : [];
    }

    case "map:set":
      return [{ t: "map:set", map: mapFor(f.map, after.zones) }];
    case "map:tiles":
      return tiles();
    // A change to a zone also brings the props inside it out of the fog, or puts them back (MAP-15). The history has no
    // `before`, and needs none: its sync carries today's tokens.
    case "zone:upserted":
    case "zones:shown": {
      const ids = f.t === "zone:upserted" ? [f.zone.id] : f.zones.map((z) => z.id);
      const zones = after.zones.filter((z) => ids.includes(z.id) && z.revealed);
      return [...(zones.length ? [{ t: "zones:shown", zones } as Fact, ...tiles()] : []), ...(before ? propsAround(ids, before, after) : [])];
    }
    case "zone:removed":
      // A zone the player never had: nothing to take back, and nothing to say that it ever existed.
      return [...(before && !before.zones.some((z) => z.id === f.zoneId && z.revealed) ? [] : [f, ...tiles()]), ...(before ? propsAround([f.zoneId], before, after) : [])];
    case "zones:revealed": {
      const props = before ? propsAround(f.zoneIds, before, after) : [];
      if (!f.revealed) return [...f.zoneIds.map((zoneId): Fact => ({ t: "zone:removed", zoneId })), ...tiles(), ...props];
      const zones = after.zones.filter((z) => f.zoneIds.includes(z.id) && z.revealed);
      return zones.length ? [{ t: "zones:shown", zones, revealed: true }, ...tiles(), ...props] : props;
    }
    case "env:set":
      return f.zoneId === null || after.zones.some((z) => z.id === f.zoneId && z.revealed) ? [f] : [];

    case "token:placed":
    case "token:hidden": {
      const id = f.t === "token:placed" ? f.token.id : f.tokenId;
      const k = after.tokens.find((x) => x.id === id);
      if (!k) return [];
      if (shownToken(k, after)) return [{ t: "token:placed", token: tokenFor(k, after) }];
      // Hidden now: taken back from a player who had it, and never named to one who didn't (a prop in the fog).
      return f.t === "token:hidden" && (!before || before.tokens.some((x) => x.id === id && shownToken(x, before))) ? [{ t: "token:removed", tokenId: id }] : [];
    }
    case "token:moved":
    case "token:locked":
    case "token:updated": {
      // A prop moved into the fog leaves the phones; one moved out of it arrives whole (MAP-15).
      const k = after.tokens.find((x) => x.id === f.tokenId);
      const has = !!k && shownToken(k, after);
      const was = before?.tokens.find((x) => x.id === f.tokenId);
      const had = before ? !!was && shownToken(was, before) : has;
      if (has && !had) return [{ t: "token:placed", token: tokenFor(k!, after) }];
      if (!has) return had ? [{ t: "token:removed", tokenId: f.tokenId }] : [];
      // A change the player's copy doesn't show (a door's zone re-pointed) sends nothing: it would still say that, and
      // when, the Warden touched that door (leak audit, 2026-10-22).
      if (was && JSON.stringify(tokenFor(was, before!)) === JSON.stringify(tokenFor(k!, after))) return [];
      if (f.t !== "token:updated") return [f];
      // A lock put on or taken off (PUZ-05) comes as the whole token, which says only that.
      if ("puzzleId" in f.patch) return [{ t: "token:placed", token: tokenFor(k!, after) }];
      const { blind: _, ...patch } = f.patch;
      return [{ ...f, patch: patch.door ? { ...patch, door: { ...patch.door, zoneId: null } } : patch }];
    }
    case "token:removed":
      // A token the player never had (hidden, or in the fog, to the end): nothing to take back, nothing to say it existed.
      return before && !before.tokens.some((k) => k.id === f.tokenId && shownToken(k, before)) ? [] : [f];

    case "channel:upserted":
      if (canSeeChannel(f.channel, v)) return [f];
      // Taken back only from a viewer who had it: one never in it hears nothing, not even its id (deep review R-002).
      return !before || before.channels.some((c) => c.id === f.channel.id && canSeeChannel(c, v)) ? [{ t: "channel:removed", channelId: f.channel.id }] : [];
    case "comms:sent":
      return canSeeMessage(f.message, v, after.channels) ? [f] : [];
    case "mail:sent": {
      // Judged against the mail as it is (or today's, replayed): a recalled one is gone, an opened one says so.
      const mine = readersOf(after, v);
      const m = after.mails.find((x) => x.id === f.mail.id);
      return m && m.toCharacterIds.some((id) => mine.includes(id)) ? [{ t: "mail:sent", mail: mailFor(m, mine) }] : [];
    }
    case "mail:read":
      // Only the reader's own: another recipient opening it is the Warden's to know.
      return readersOf(after, v).includes(f.characterId) && after.mails.some((m) => m.id === f.mailId) ? [f] : [];
    case "mail:recalled":
      // Taken back from a recipient who had it; without `before` (the history) the state already lacks it.
      return before && inboxOf(before, v).some((m) => m.id === f.mailId) ? [f] : [];
    case "mail:inbox":
      return [];
    case "puzzle:saved":
      return [];
    case "puzzle:deleted":
      // Its locks go from the map: each linked token this viewer has, as it is now.
      return after.tokens.filter((k) => k.puzzleId === f.puzzleId && shownToken(k, after)).map((k): Fact => ({ t: "token:placed", token: tokenFor(k, after) }));
    case "puzzle:run": {
      // Judged against the run as it is (or today's, replayed): other players never learn it exists (PUZ-04).
      const r = after.puzzleRuns.find((x) => x.id === f.run.id);
      return r && inRun(r, v) ? [{ ...f, run: runFor(r, v) }] : [];
    }
    case "puzzle:removed":
      return before?.puzzleRuns.some((r) => r.id === f.runId && inRun(r, v)) ? [f] : [];
    case "puzzle:requested":
      // Their own, while it waits; another's ACCESS is the Warden's to know.
      return f.request.seatId === v.seatId && after.puzzleRequests.some((r) => r.id === f.request.id) ? [f] : [];
    case "puzzle:answered":
      return before?.puzzleRequests.some((r) => r.id === f.requestId && r.seatId === v.seatId) ? [f] : [];
    case "event:fired":
      return targets(f.event, v) ? [{ t: "event:fired", event: eventFor(f.event, v) }] : [];
    case "timer:started":
      return f.timer.visibility === "all" ? [f] : [];
    case "timer:updated":
      return after.timers.some((x) => x.id === f.timerId && x.visibility === "all") ? [f] : [];
    case "track:added":
      return [];
    case "timer:stopped":
      return f.visibility === "all" ? [f] : [];
    case "safety:ack": {
      const sig = after.safety.signals.find((x) => x.id === f.signalId);
      return sig ? [{ t: "safety:signal", signal: { ...sig, note: "", ts: 0 } }] : [];
    }
    case "room:created": case "room:renamed": case "room:code": case "room:status": case "room:kept":
    case "room:settings": case "session:started": case "session:ended": case "seat:joined": case "seat:connection":
    case "seat:left": case "seat:renamed": case "recovery:applied": case "damage:applied": case "deathsave:hidden":
    case "encounter:started": case "encounter:round": case "encounter:ended": case "map:grid": case "map:bands":
    case "channel:removed": case "audio:bed": case "audio:sting": case "audio:levels": case "safety:lists":
    case "safety:checkin":
      return [f];
    default:
      f satisfies never;
      return [];
  }
}

/**
 * A *past* fact replayed into a fresh sync's LOG tail, judged against today's state (legacy lesson): an
 * entity hidden since then must not resurface, and positions come from state, never from history.
 */
export function visibleHistoryFor(f: Fact, v: Viewer, now: TRoomState): Fact[] {
  if (v.role !== "warden" && (f.t === "token:moved" || f.t === "token:locked" || f.t === "token:updated")) return [];
  // A deckplan replaced since: its name and size are no one's business now (leak audit 2026-10-17). Today's replays as it
  // is today: a re-imaged one (MAP-11) keeps its id, and its first file's name and tiles are gone (deep review R-003).
  if (v.role !== "warden" && f.t === "map:set") return now.map && f.map.id === now.map.id ? [{ t: "map:set", map: mapFor(now.map, now.zones) }] : [];
  // A past channel is judged by today's channel and its members, never by the membership it had then.
  if (v.role !== "warden" && f.t === "channel:upserted") {
    const c = now.channels.find((x) => x.id === f.channel.id);
    return c && canSeeChannel(c, v) ? [{ t: "channel:upserted", channel: c }] : [];
  }
  // The sync carries every sheet whole, so a past snapshot adds nothing but when, and by whom, a sheet changed. Nor
  // does a past removal: the state already lacks what is gone, and a replay can't tell whether this viewer ever had it
  // (a token hidden to the end, a zone never revealed). A request still waiting is in the state; one replayed would
  // come back after it was answered.
  // Nor does a past restore: the sync already carries the table it made.
  return visibleFactFor(f, v, now).filter((x) => v.role === "warden" || !["character:set", "token:removed", "zone:removed", "prompt:raised", "state:restored"].includes(x.t));
}
