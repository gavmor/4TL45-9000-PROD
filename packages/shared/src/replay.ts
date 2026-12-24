import type { TRoomState } from "./entities.js";
import { type RoomEvent, replay } from "./facts.js";

// REP-01/REP-02 (M6): what W-09 reads from a room's log (`GET /api/rooms/:id/log`). The archive lists its played
// sessions; the replay shows the room at a cursor, which is the same reducer run over the log up to that event, so a
// replay can never disagree with the live room, and session N starts from everything the sessions before it built.
// Pure: nothing here emits, and the live room is untouched.

/** A played session as the log has it (REP-02's PAST SESSIONS). */
export interface PlayedSession {
  n: number;
  /** The seq of its `session:started`, and of its `session:ended` (null while it runs). */
  from: number;
  to: number | null;
  startedAt: number;
  endedAt: number | null;
  /** Its events after the start, the end included. */
  events: number;
  /** The characters who died in it, in order. */
  deaths: string[];
}

export function sessionsOf(log: RoomEvent[]): PlayedSession[] {
  const out: PlayedSession[] = [];
  let open: PlayedSession | null = null;
  for (const { seq, ts, fact: f } of log) {
    if (f.t === "session:started") {
      out.push((open = { n: f.session, from: seq, to: null, startedAt: ts, endedAt: null, events: 0, deaths: [] }));
      continue;
    }
    if (!open) continue;
    open.events++;
    if ((f.t === "character:status" && f.status === "dead") || (f.t === "character:patched" && f.patch.status === "dead")) open.deaths.push(f.characterId);
    if (f.t === "session:ended") {
      Object.assign(open, { to: seq, endedAt: ts });
      open = null;
    }
  }
  return out;
}

/** REP-03: a moment of an ended session, as W-09 replays it: the room then, its session, and the time into it (ms). */
export interface Moment {
  state: TRoomState;
  session: number;
  at: number;
}

/** The moment at the event `seq` of an ended session; null if no ended session holds it. */
export function momentOf(log: RoomEvent[], seq: number): Moment | null {
  const played = sessionsOf(log).find((s) => s.to !== null && s.from <= seq && seq <= s.to);
  const e = played ? log.find((x) => x.seq === seq) : undefined;
  return played && e ? { state: stateAt(log, seq), session: played.n, at: e.ts - played.startedAt } : null;
}

/** The room at a cursor: the log replayed up to and including the event `seq`. */
export function stateAt(log: RoomEvent[], seq: number): TRoomState {
  const first = log[0]?.fact;
  if (first?.t !== "room:created") throw new Error("a room's log starts with room:created");
  return replay(first.room, log.filter((e) => e.seq <= seq));
}
