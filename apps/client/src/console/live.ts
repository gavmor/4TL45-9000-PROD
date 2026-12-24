import { useState, useSyncExternalStore } from "react";
import { io, type Socket } from "socket.io-client";
import { ANONYMOUS, type IntentName, type RoomEvent, type TRoomState, reduce } from "@4tl45/shared";

// The live room (M2, NET-01…03): one socket per page, joined as the room's Warden (the console) or as a seat of its crew
// (the terminal; a resume token brings the same seat back, ACC-06). The server's log
// is the truth: a full sync replaces the state, every room:event folds in through the shared reducer, and nothing is
// applied before the server confirms it. A dropped link redials on a visible backoff; edits made meanwhile wait in an
// outbox and go out in order after the rejoin. A room that is gone (deleted, not this Warden's) is lost for good.

/** `id`: what the intent made (a character, a demand), for the screen that asked to follow. */
export type Ack = { ok: true; id?: string } | { ok: false; code: string };
export type Conn = "connecting" | "connected" | "reconnecting" | "lost";
/** How a page joins: the Warden by room id; a player by code, with a callsign for a new seat or a resume token for theirs. */
export type Join = { as: "warden"; roomId: string } | { as: "player"; code: string; displayName?: string; resumeToken?: string };
/** What the server confirmed on joining: the seat, and for a player the token that brings it back. */
export interface Joined {
  seatId: string;
  roomCode: string;
  resumeToken: string | null;
}

export interface Live {
  conn: Conn;
  state: TRoomState | null;
  /** This page's seat, once joined. */
  joined: Joined | null;
  /** Why the room is gone, while conn is "lost": ROOM_DELETED, FORBIDDEN, NO_SUCH_VESSEL, REPLACED, KICKED, LEFT… */
  lost: string | null;
  /** Edits waiting for the link. */
  queued: number;
  /** When the last sync or event arrived (this clock). */
  lastSync: number;
  /** When the next redial happens, while reconnecting (this clock), and which attempt it is. */
  retryAt: number;
  attempt: number;
  /** The server's clock minus this one, from the last full sync. */
  offset: number;
  /** When the room's last event happened (server clock): a one-shot expires 24 h after it. */
  activeAt: number;
  /** The room's events as this page may see them (LOG-01): a sync's tail, then each one that arrives; oldest first. */
  log: RoomEvent[];
  /** NET-04: the last ping's round trip in ms; Infinity unanswered; null before the first answer on this join. */
  latency: number | null;
  /** The Warden's only (PRD #71): the room's log size from the last sync, plus every fact since, and its budget. */
  logSize: { bytes: number; budget: number } | null;
}

export const BACKOFF_MS = [1000, 2000, 4000, 8000, 15000];
/** A rejoin answered with these can't succeed by trying again (NET-03); the player's mean the seat is gone too. */
const FINAL = new Set(["FORBIDDEN", "NO_SUCH_VESSEL", "KICKED", "FULL", "CALLSIGN_REQUIRED", "BAD_PAYLOAD"]);
const ACK_TIMEOUT_MS = 10_000;
/** NET-04: a ping every 10 s while in the room; one unanswered for 5 s counts as lost. */
const PING_MS = 10_000;
const PING_TIMEOUT_MS = 5000;
/** The LOG keeps what the server's sync tail does (LOG_TAIL, which skips the Warden's notes saves), and a little more. */
const LOG_KEEP = 300;
/**
 * SAF-01: an anonymous intent queued while the link was down never goes out in the rejoin's flush, where it would be
 * the next event after its seat's "rejoined" and name the sender (deep review R-001). It waits a random 10–40 s.
 */
const ANON_HOLD_MS = 10_000;
const ANON_SPREAD_MS = 30_000;

let live: Live = { conn: "connecting", state: null, joined: null, lost: null, queued: 0, lastSync: 0, retryAt: 0, attempt: 0, offset: 0, activeAt: 0, log: [], latency: null, logSize: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<Live>) => {
  live = { ...live, ...patch };
  listeners.forEach((fn) => fn());
};

let socket: Socket | null = null;
let joining: Join;
/** In the room on this socket: intents go out now, else they wait in the outbox. */
let inRoom = false;
let attempt = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Successful joins on this page: a held anonymous intent starts its wait again after a newer one. */
let joins = 0;
type Queued = { name: string; payload: unknown; done: (ack: Ack) => void };
const outbox: Queued[] = [];

/** Joins a room, as its Warden or as crew. Once per page: a console or a terminal holds one room. */
export function openRoom(how: Join): void {
  if (socket) return;
  joining = how;
  socket = io({ autoConnect: false, reconnection: false });
  socket.on("connect", join);
  socket.on("connect_error", redialLater);
  socket.on("disconnect", () => {
    inRoom = false;
    redialLater();
  });
  socket.on("state:full-sync", (sync: { state: TRoomState; log?: RoomEvent[]; serverTime: number; lastActiveAt?: number | null; logSize?: Live["logSize"] }) => {
    set({ state: sync.state, log: sync.log ?? [], offset: sync.serverTime - Date.now(), lastSync: Date.now(), activeAt: sync.lastActiveAt ?? sync.state.room.lastActiveAt, logSize: sync.logSize ?? null });
  });
  socket.on("room:event", (event: RoomEvent) => {
    if (!live.state) return;
    // The log grows by each fact as stored (its JSON, in UTF-8 bytes as the server counts), so the warning crosses 80%
    // without a resync.
    const logSize = live.logSize && { ...live.logSize, bytes: live.logSize.bytes + new Blob([JSON.stringify(event.fact)]).size };
    set({ state: reduce(live.state, event), log: event.fact.t === "notes:set" ? live.log : [...live.log, event].slice(-LOG_KEEP), lastSync: Date.now(), activeAt: event.ts, logSize });
  });
  socket.on("room:joined", (j: Joined) => {
    set({ joined: { seatId: j.seatId, roomCode: j.roomCode, resumeToken: j.resumeToken } });
    // A redial brings this seat back by its token, never a second seat by the callsign again.
    if (joining.as === "player" && j.resumeToken) joining = { as: "player", code: j.roomCode, resumeToken: j.resumeToken };
  });
  socket.on("room:kicked", (kicked: { reason: string }) => lose(kicked.reason));
  setInterval(measure, PING_MS);
  socket.connect();
}

function join() {
  // A regenerated code reaches the table as room:code: a player redials with the code the room has now.
  if (joining.as === "player" && live.state) joining = { ...joining, code: live.state.room.code };
  socket!.emit("room:join", joining, (ack: Ack) => {
    if (ack.ok) {
      inRoom = true;
      joins += 1;
      attempt = 0;
      set({ conn: "connected", retryAt: 0, attempt: 0, latency: null });
      measure();
      const waiting = outbox.splice(0);
      set({ queued: 0 });
      for (const o of waiting) {
        if (ANONYMOUS.has(o.name as IntentName)) hold(o);
        else emit(o.name, o.payload, o.done);
      }
    } else if (FINAL.has(ack.code)) lose(ack.code);
    else socket!.disconnect(); // a busy server: the disconnect handler redials
  });
}

function redialLater() {
  if (live.conn === "lost" || timer) return;
  const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)]!;
  attempt += 1;
  set({ conn: live.state ? "reconnecting" : "connecting", retryAt: Date.now() + delay, attempt });
  timer = setTimeout(redial, delay);
}

function redial() {
  clearTimeout(timer);
  timer = undefined;
  // In flight, it is due now: a RETRY NOW pressed early reads as retrying until it lands or fails and waits again.
  if (live.retryAt > Date.now()) set({ retryAt: Date.now() });
  if (live.conn !== "lost" && !socket?.connected) socket?.connect();
}

/** RETRY NOW: redial at once instead of waiting out the backoff. */
export function retryNow(): void {
  if (live.conn === "reconnecting" || live.conn === "connecting") redial();
}

function lose(reason: string) {
  clearTimeout(timer);
  timer = undefined;
  inRoom = false;
  set({ conn: "lost", lost: reason, queued: 0 });
  socket?.disconnect();
  for (const o of outbox.splice(0)) o.done({ ok: false, code: reason });
}

function emit(name: string, payload: unknown, done: (ack: Ack) => void) {
  // Socket.IO sends an omitted payload as null, which every intent accepts as "nothing".
  socket!.timeout(ACK_TIMEOUT_MS).emit(name, payload ?? null, (err: Error | null, ack?: Ack) => done(err || !ack ? { ok: false, code: "TIMEOUT" } : ack));
}

/** A queued anonymous intent goes out a random while after this join; a redial meanwhile queues it again. */
function hold(o: Queued) {
  const at = joins;
  setTimeout(() => (!inRoom ? queue(o) : at === joins ? emit(o.name, o.payload, o.done) : hold(o)), ANON_HOLD_MS + Math.random() * ANON_SPREAD_MS);
}

/** The note a queued save is for (absent: the room's first, as the server reads it). */
const noteOf = (o: Queued) => (o.name === "notes:set" ? ((o.payload as { noteId?: string } | null)?.noteId ?? "") : null);

function queue(o: Queued) {
  if (live.conn === "lost") return o.done({ ok: false, code: live.lost ?? "LOST" });
  // A notes save carries the whole text, so a newer one replaces the one still waiting for the same note, and both
  // callers hear its answer: a long outage's autosaves never flood the rejoin past the server's budget (deep review R-006).
  const note = noteOf(o);
  const at = note === null ? -1 : outbox.findIndex((x) => noteOf(x) === note);
  if (at >= 0) {
    const older = outbox[at]!;
    outbox[at] = { ...o, done: (ack) => (older.done(ack), o.done(ack)) };
  } else outbox.push(o);
  set({ queued: outbox.length });
}

/** An intent with its answer kept: `busy` while it travels, `error` its refusal's code until the next run. */
export function useIntent() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (name: string, payload?: unknown): Promise<Ack> => {
    setBusy(true);
    setError(null);
    const ack = await send(name, payload);
    setBusy(false);
    if (!ack.ok) setError(ack.code);
    return ack;
  };
  return { busy, error, run, clear: () => setError(null) };
}

/**
 * Sends an intent; it waits in the outbox while the link is down (NET-01). Resolves with the server's answer. An
 * anonymous one is refused while the link is down (OFFLINE), unless `held`: a signal past its UNDO still goes, held.
 * One sent `held` as the page is put away waits the same random while: a phone put away drops its link moments later,
 * and the signal must never land next to its seat's disconnect (leak audit, 2026-12-24).
 */
export function send(name: string, payload?: unknown, held = false): Promise<Ack> {
  return new Promise((done) => {
    if (live.conn === "lost") return done({ ok: false, code: live.lost ?? "LOST" });
    if (inRoom && socket?.connected) return held && document.hidden && ANONYMOUS.has(name as IntentName) ? hold({ name, payload, done }) : emit(name, payload, done);
    if (ANONYMOUS.has(name as IntentName) && !held) return done({ ok: false, code: "OFFLINE" });
    queue({ name, payload, done });
  });
}

export function useLive(): Live {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => live
  );
}

/** The link's round trip (NET-04; the crew CONFIG and the console's link readout show it). Only while in the room. */
function measure() {
  if (!inRoom || !socket?.connected) return;
  const at = performance.now();
  const on = joins;
  socket.timeout(PING_TIMEOUT_MS).emit("net:ping", (err: Error | null) => {
    // An answer from before a redial says nothing of the link now.
    if (on === joins && inRoom) set({ latency: err ? Infinity : Math.round(performance.now() - at) });
  });
}
