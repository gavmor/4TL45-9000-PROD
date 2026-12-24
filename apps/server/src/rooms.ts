import { randomInt, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { DEFAULT_SETTINGS, emptyState, type Fact, LIMITS, reduce, replay, roomCode, type RoomEvent, type TRoom, type TRoomState } from "@4tl45/shared";
import { inTransaction } from "./db.js";

// The RoomStore (PRD §10.4, §10.10), adapted from the legacy store: the only writer of room state. Every
// change is a fact appended to the log and folded through the shared reducer; the rooms row mirrors what
// the registry, expiry and a cold rebuild need (status, kept, session, code, name).

const ONE_SHOT_TTL_MS = 24 * 60 * 60 * 1000;
const TOUCH_EVERY_MS = 30_000;
const IDLE_MS = 60 * 60 * 1000;
export const MAX_CREW = LIMITS.crew;
/** A Warden's rooms at most (PRD #71). */
export const MAX_ROOMS = 20;
/** A room's log at most, in UTF-8 bytes of its stored facts (PRD #71; ROOM_LOG_MB). Never trimmed: past it, no new session. */
export const LOG_BUDGET = 100 * 1024 * 1024;

interface Live {
  state: TRoomState;
  seq: number;
  /** The last event's time. Kept beside the state, not in it: clients fold the same facts and must end equal. */
  lastAt: number;
  /** The log's size so far: its facts' stored JSON, in UTF-8 bytes. */
  logBytes: number;
}

/** One row of the vessel registry (ACC-04). */
export interface RoomSummary {
  id: string;
  code: string;
  name: string;
  mode: TRoom["mode"];
  status: TRoom["status"];
  kept: boolean;
  session: number;
  crew: number;
  lastActiveAt: number;
  /** When an unkept one-shot expires; null for rooms that don't. */
  expiresAt: number | null;
}

/** `before`: the room as it was before the write this event belongs to (one intent's facts are one write). */
type Listener = (roomId: string, event: RoomEvent, before: TRoomState) => void;

type Row = { seq: number; ts: number; actor_id: string | null; fact: string };
const toEvent = (r: Row): RoomEvent => ({ seq: r.seq, ts: r.ts, actorId: r.actor_id, fact: JSON.parse(r.fact) as Fact });

export class RoomStore {
  // A room stays cached from first use until it goes idle (evictIdle), is deleted, or the server restarts.
  private cache = new Map<string, Live>();
  private touchedAt = new Map<string, number>();
  private listeners: Listener[] = [];
  private deleteListeners: ((roomId: string) => void)[] = [];
  private txDepth = 0;

  constructor(
    private db: DatabaseSync,
    readonly logBudget = LOG_BUDGET
  ) {}

  /** Runs `fn` in one transaction (or inside the one already open), so a crash never leaves half a write. */
  private tx<T>(fn: () => T): T {
    if (this.txDepth > 0) return fn();
    this.txDepth += 1;
    try {
      return inTransaction(this.db, fn);
    } finally {
      this.txDepth -= 1;
    }
  }

  /** The gateway subscribes here, so a change made over REST reaches the connected sockets too. */
  onEvent(fn: Listener): void {
    this.listeners.push(fn);
  }

  /** The gateway closes a deleted room's sockets. */
  onDelete(fn: (roomId: string) => void): void {
    this.deleteListeners.push(fn);
  }

  // ── rooms ──────────────────────────────────────────────────────────────────
  create(wardenId: string, name: string, mode: TRoom["mode"]): TRoom {
    const now = Date.now();
    // Session 0 is prep (lobby, character creation); START SESSION opens session 1 (§10.10).
    const room: TRoom = { id: randomUUID(), code: this.freshCode(), name, mode, status: "lobby", kept: false, session: 0, createdAt: now, lastActiveAt: now, sessionStartedAt: null, settings: { ...DEFAULT_SETTINGS } };
    // The row and its first event land together: a row without its log would be a room nobody can open.
    try {
      this.tx(() => {
        this.db
          .prepare("INSERT INTO rooms (id, code, name, mode, status, kept, session, warden_id, created_at, last_active_at) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?)")
          .run(room.id, room.code, name, mode, room.status, wardenId, now, now);
        this.cache.set(room.id, { state: emptyState(room), seq: 0, lastAt: now, logBytes: 0 });
        // No actor: the event reaches players in the full sync's history, and the Warden's account id is private.
        this.append(room.id, { t: "room:created", room }, null);
      });
    } catch (err) {
      this.cache.delete(room.id);
      throw err;
    }
    return room;
  }

  private freshCode(): string {
    const exists = this.db.prepare("SELECT 1 FROM rooms WHERE code = ?");
    for (let i = 0; i < 20; i += 1) {
      const code = roomCode((max) => randomInt(max));
      if (!exists.get(code)) return code;
    }
    throw new Error("could not allocate an unused room code");
  }

  /** The old code dies at once (ACC-05); connected terminals adopt the new one through the event. */
  regenerateCode(roomId: string): RoomEvent | null {
    return this.append(roomId, { t: "room:code", code: this.freshCode() }, null);
  }

  idByCode(code: string): string | null {
    return (this.db.prepare("SELECT id FROM rooms WHERE code = ?").get(code) as { id: string } | undefined)?.id ?? null;
  }

  roomCount(wardenId: string): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM rooms WHERE warden_id = ?").get(wardenId) as { n: number }).n;
  }

  ownerOf(roomId: string): string | null {
    return (this.db.prepare("SELECT warden_id FROM rooms WHERE id = ?").get(roomId) as { warden_id: string } | undefined)?.warden_id ?? null;
  }

  // shortcut: the crew count replays each listed room (then it's cached until idle); a crew column if registries grow large.
  listForWarden(wardenId: string, now = Date.now()): RoomSummary[] {
    this.expireOneShots(now);
    const ids = this.db.prepare("SELECT id FROM rooms WHERE warden_id = ? ORDER BY last_active_at DESC").all(wardenId) as { id: string }[];
    return ids.flatMap(({ id }) => {
      const live = this.live(id);
      if (!live) return [];
      const { state: s, lastAt } = live;
      const r = s.room;
      const expires = r.mode === "oneshot" && !r.kept && r.status !== "live";
      return [{
        id: r.id,
        code: r.code,
        name: r.name,
        mode: r.mode,
        status: r.status,
        kept: r.kept,
        session: r.session,
        crew: s.seats.filter((x) => x.role === "player").length,
        lastActiveAt: lastAt,
        expiresAt: expires ? lastAt + ONE_SHOT_TTL_MS : null
      }];
    });
  }

  delete(roomId: string): void {
    this.tx(() => {
      this.db.prepare("DELETE FROM events WHERE room_id = ?").run(roomId);
      this.db.prepare("DELETE FROM resume_tokens WHERE room_id = ?").run(roomId);
      this.db.prepare("DELETE FROM rooms WHERE id = ?").run(roomId);
    });
    this.cache.delete(roomId);
    this.touchedAt.delete(roomId);
    for (const fn of this.deleteListeners) fn(roomId);
  }

  /** DELETE ACCOUNT (PRD #72): every room of a Warden, each as DELETE ROOM does (its files, its terminals told). How many. */
  deleteAllOf(wardenId: string): number {
    const rows = this.db.prepare("SELECT id FROM rooms WHERE warden_id = ?").all(wardenId) as { id: string }[];
    for (const r of rows) this.delete(r.id);
    return rows.length;
  }

  /** Unkept one-shots in the lobby or ended die 24 h after their last activity (ACC-07). Returns their ids. */
  expireOneShots(now = Date.now()): string[] {
    const rows = this.db
      .prepare("SELECT id FROM rooms WHERE mode = 'oneshot' AND kept = 0 AND status != 'live' AND last_active_at < ?")
      .all(now - ONE_SHOT_TTL_MS) as { id: string }[];
    for (const r of rows) this.delete(r.id);
    return rows.map((r) => r.id);
  }

  /**
   * Forgets the rooms nobody is in and nothing happened in for an hour; the next read rebuilds them from the log. No
   * seat reads online (each socket's last disconnect is a fact), so the cold load's offline rule changes nothing and
   * the rebuilt room is the same. Returns their ids.
   */
  evictIdle(now = Date.now()): string[] {
    const idle = [...this.cache].filter(([, l]) => now - l.lastAt >= IDLE_MS && !l.state.seats.some((s) => s.connected)).map(([id]) => id);
    for (const id of idle) {
      this.cache.delete(id);
      this.touchedAt.delete(id);
    }
    return idle;
  }

  /** The rooms in memory now: the only ones where anything can be running (the puzzles' clock). */
  loaded(): string[] {
    return [...this.cache.keys()];
  }

  // ── the log ────────────────────────────────────────────────────────────────
  /** Authoritative state, rebuilt from the log on a cache miss (no snapshots until ~100k events, §10.10). */
  private live(roomId: string): Live | null {
    const cached = this.cache.get(roomId);
    if (cached) return cached;
    if (this.ownerOf(roomId) === null) return null;
    const events = this.events(roomId);
    const first = events[0]?.fact;
    if (first?.t !== "room:created") return null;
    const last = events.at(-1)!;
    const state = replay(first.room, events);
    // Nobody is attached on a cold load (every socket joins through here first), so a seat still marked online only
    // missed its disconnect: the process stopped or crashed. It reads offline, since when unknown, until it rejoins.
    const seats = state.seats.map((s) => (s.connected ? { ...s, connected: false, lastSeenAt: null } : s));
    // Bytes, as `appendAll` counts them: LENGTH of the text alone counts characters (audit A14).
    const { n } = this.db.prepare("SELECT COALESCE(SUM(LENGTH(CAST(fact AS BLOB))), 0) AS n FROM events WHERE room_id = ?").get(roomId) as { n: number };
    const entry: Live = { state: { ...state, seats }, seq: last.seq, lastAt: last.ts, logBytes: n };
    this.cache.set(roomId, entry);
    return entry;
  }

  state(roomId: string): TRoomState | null {
    return this.live(roomId)?.state ?? null;
  }

  /** When the room's last event happened: a one-shot expires 24 h after it. */
  lastActivity(roomId: string): number | null {
    return this.live(roomId)?.lastAt ?? null;
  }

  /** How much of its log budget a room has used (PRD #71); null when the room is gone. */
  logBytes(roomId: string): number | null {
    return this.live(roomId)?.logBytes ?? null;
  }

  /** Past its log budget a room starts no session and takes no upload or import; a session already live plays on. */
  logFull(roomId: string): boolean {
    return (this.logBytes(roomId) ?? 0) >= this.logBudget;
  }

  /** Appends one fact, folds it, mirrors the row, and tells the listeners. Null when the room is gone. */
  append(roomId: string, fact: Fact, actorId: string | null): RoomEvent | null {
    return this.appendAll(roomId, [fact], actorId)[0] ?? null;
  }

  /**
   * An intent's facts as one write: all of them or none. The cache and the listeners move only after the write,
   * so a failed one leaves no trace (not even half a creation roll). Don't call it inside an outer `tx` that may
   * still fail: the cache would run ahead of the log (`create` is safe, nobody listens to a room not made yet).
   */
  appendAll(roomId: string, facts: Fact[], actorId: string | null): RoomEvent[] {
    const live = this.live(roomId);
    if (!live || facts.length === 0) return [];
    const ts = Date.now();
    // Fold first (pure): if the write below fails, the cache still matches the log.
    const before = live.state;
    let state = before;
    const steps = facts.map((fact, i) => {
      const event: RoomEvent = { seq: live.seq + 1 + i, ts, actorId, fact };
      // A session:started belongs to the session it opens.
      const session = fact.t === "session:started" ? fact.session : state.room.session;
      state = reduce(state, event);
      return { event, session, room: state.room };
    });
    // shortcut: last_active_at only feeds expiry and the registry order, so the row is written at most every
    // 30 s per room rather than once per dice roll (legacy: that second write was half the database's work).
    const due = ts - (this.touchedAt.get(roomId) ?? 0) >= TOUCH_EVERY_MS;
    let bytes = 0;
    this.tx(() => {
      for (const { event, session, room: r } of steps) {
        const fact = event.fact;
        // shortcut: every fact is kept whole (a notes save carries the whole text, up to 20 000 characters), bounded by
        // the room's log budget and the disk floor (PRD #71), never by deleting history: replay needs it. An archival
        // policy (old rooms' logs off the live disk) if disks ever fill.
        const json = JSON.stringify(fact);
        bytes += Buffer.byteLength(json);
        this.db.prepare("INSERT INTO events (room_id, seq, ts, actor_id, session, fact) VALUES (?, ?, ?, ?, ?, ?)").run(roomId, event.seq, ts, actorId, session, json);
        // The row is what expiry, the registry and a cold rebuild read, and it changes with its event: a KEEP that
        // only lived in the log once let a kept one-shot expire (legacy lesson).
        if (fact.t === "room:status" || fact.t === "session:ended") this.db.prepare("UPDATE rooms SET status = ? WHERE id = ?").run(r.status, roomId);
        if (fact.t === "room:kept") this.db.prepare("UPDATE rooms SET kept = ? WHERE id = ?").run(r.kept ? 1 : 0, roomId);
        if (fact.t === "room:code") this.db.prepare("UPDATE rooms SET code = ? WHERE id = ?").run(r.code, roomId);
        if (fact.t === "room:renamed") this.db.prepare("UPDATE rooms SET name = ? WHERE id = ?").run(r.name, roomId);
        if (fact.t === "session:started") {
          this.db.prepare("UPDATE rooms SET session = ?, sessions_started = ?, status = 'live' WHERE id = ?").run(fact.session, fact.session, roomId);
        }
      }
      // In the same transaction: an activity write that failed after the commit once reported a stored intent as
      // failed, and nobody heard it.
      if (due) this.db.prepare("UPDATE rooms SET last_active_at = ? WHERE id = ?").run(ts, roomId);
    });
    live.seq += steps.length;
    live.state = state;
    live.lastAt = ts;
    live.logBytes += bytes;
    if (due) this.touchedAt.set(roomId, ts);
    for (const { event } of steps) for (const fn of this.listeners) fn(roomId, event, before);
    return steps.map((x) => x.event);
  }

  /** START SESSION: the next session number (1 on the first start). Null if the room is gone or already live. */
  startSession(roomId: string): RoomEvent | null {
    const s = this.state(roomId);
    if (!s || s.room.status === "live") return null;
    const row = this.db.prepare("SELECT sessions_started AS n FROM rooms WHERE id = ?").get(roomId) as { n: number };
    // CRW-03: START SESSION locks the sheets; the Warden may unlock them again from the room settings.
    const lock: Fact[] = s.room.settings.sheetLock ? [] : [{ t: "room:settings", settings: { ...s.room.settings, sheetLock: true } }];
    return this.appendAll(roomId, [{ t: "session:started", session: row.n + 1 }, ...lock], null)[0] ?? null;
  }

  // ── resume tokens (ACC-06): a player's way back to their seat ──
  issueResumeToken(roomId: string, seatId: string): string {
    const token = randomUUID();
    this.db.prepare("INSERT INTO resume_tokens (token, room_id, seat_id) VALUES (?, ?, ?)").run(token, roomId, seatId);
    return token;
  }

  resolveResumeToken(token: string, roomId: string): string | null {
    const row = this.db.prepare("SELECT seat_id FROM resume_tokens WHERE token = ? AND room_id = ?").get(token, roomId) as { seat_id: string } | undefined;
    return row?.seat_id ?? null;
  }

  /** The room a live token belongs to: a seat comes back even after the code it saved was regenerated (revoked tokens are gone). */
  roomOfResumeToken(token: string): string | null {
    const row = this.db.prepare("SELECT room_id FROM resume_tokens WHERE token = ?").get(token) as { room_id: string } | undefined;
    return row?.room_id ?? null;
  }

  revokeResumeTokens(roomId: string, seatId: string): void {
    this.db.prepare("DELETE FROM resume_tokens WHERE room_id = ? AND seat_id = ?").run(roomId, seatId);
  }

  events(roomId: string): RoomEvent[] {
    const rows = this.db.prepare("SELECT seq, ts, actor_id, fact FROM events WHERE room_id = ? ORDER BY seq").all(roomId) as Row[];
    return rows.map(toEvent);
  }

  /**
   * The newest `n` events, oldest first: the history tail of a full sync. The Warden's notes saves are no history (one
   * per autosave, each the whole text): left in, they would crowd the table's events out of the tail.
   */
  tail(roomId: string, n: number): RoomEvent[] {
    const sql = "SELECT seq, ts, actor_id, fact FROM events WHERE room_id = ? AND json_extract(fact, '$.t') <> 'notes:set' ORDER BY seq DESC LIMIT ?";
    const rows = this.db.prepare(sql).all(roomId, n) as Row[];
    return rows.reverse().map(toEvent);
  }
}

