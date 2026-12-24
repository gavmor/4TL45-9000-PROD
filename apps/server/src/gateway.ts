import { randomInt, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { Server, type Socket } from "socket.io";
import {
  type Fact,
  type IntentName,
  type Rng,
  type TContentPack,
  type Viewer,
  ANONYMOUS,
  IntentError,
  Intents,
  RoomJoin,
  crewName,
  puzzleClock,
  runIntent,
  visibleFactFor,
  visibleHistoryFor,
  visibleStateFor
} from "@4tl45/shared";
import type { Warden } from "./auth.js";
import { clientIp, Window } from "./limits.js";
import { MAX_CREW, type RoomStore } from "./rooms.js";

// The Socket.IO gateway (PRD §10.4, ACC-01/05/06/08), adapted from the legacy one: intent → Zod parse → role
// and ownership → pure runIntent → facts appended → each socket gets its visible slice. Fog of war is applied
// in one place, the store listener below, so a change made over REST reaches the sockets the same way.

/** The room's one Warden seat. A fixed id survives the room moving to another account on sign-in. */
export const WARDEN_SEAT = "warden";
const KICK_BAN_MS = 60 * 60 * 1000;
const LOG_TAIL = 200;
/**
 * Sockets per seat: a phone, a laptop, a reconnect the server hasn't noticed yet. The intent budget is the seat's, so
 * its tabs share it; the anonymous intents' stay per socket (nothing ties a signal to a seat), bounded by this and their
 * queues' caps.
 */
const MAX_TABS = 4;

interface SocketData {
  ip: string;
  roomId?: string;
  seatId?: string;
  role?: "warden" | "player";
  /** A player's own event numbers: the last one this socket was sent (PRD #78). */
  seq?: number;
}

/** `id`: what the intent made (a character, a demand), so the screen that asked follows its own and never another's. */
type Ack = { ok: true; id?: string } | { ok: false; code: string };

/**
 * The ack is whatever the client put last. Calling a non-function throws inside Socket.IO's dispatch, where
 * nothing catches it: one `emit("room:leave", {}, 1)` took the legacy server down.
 */
const replier = (ack: unknown) => (a: Ack) => {
  if (typeof ack === "function") (ack as (a: Ack) => void)(a);
};

export interface GatewayDeps {
  store: RoomStore;
  /** The Warden behind the handshake's Cookie header. */
  wardenOf: (cookieHeader: string | undefined) => Warden | null;
  /** Shared with the Home JOIN check: 12 failed joins per minute per IP, only failures count (ACC-01). */
  failedJoins: Window;
  /** Shared with GET /log and IMPORT: a room's whole-log work per minute (a restore reads the whole log). */
  logWork: Window;
  /** Proxy hops to trust for the client address (TRUST_PROXY). */
  trustProxy: number;
  /** The content pack a room rolls on (PRD #78: a private one only for a verified Warden's room). Null when none is configured. */
  packOf: (roomId: string) => TContentPack | null;
  /** The dice. Tests script them; otherwise the CSPRNG below. */
  rng?: Rng;
}

/** The server's dice (PRD §5.1): a CSPRNG, so no client can predict or choose a roll. */
const cryptoRng: Rng = (max) => randomInt(max);

export function attachGateway(app: FastifyInstance, { store, wardenOf, failedJoins, logWork, trustProxy, packOf, rng = cryptoRng }: GatewayDeps): Server {
  const io = new Server(app.server, { serveClient: false });
  // 60 intents per 10 s per seat once joined (per socket before): real play is a tap every few seconds, a reconnect
  // flushes a short outbox. By seat, so a new socket of the same seat never starts afresh (deep review R-005).
  const flood = new Window(60, 10_000);
  // SAF-01: a few X-CARDs, PAUSEs and suggestions a minute per socket. In memory only, so nothing ties one to a seat.
  const safety = new Window(3, 60_000);
  // SAF-04: one answer per seat per CHECK-IN, remembered here and never in the log (the tally stays anonymous).
  // shortcut: kept until a restart (a few bytes per answer); a restart lets a seat answer an open check-in again.
  const answered = new Set<string>();
  // Kick bans: room + IP, 1 h (ACC-06), swept so an address is never kept past its ban (NFR-06).
  const bans = new Map<string, number>();
  // An offline seat's last address (room + seat → IP, until), so kicking it still bans its address. Kept no longer
  // than a ban would be (NFR-06: an address is forgotten within the hour).
  const lastAddress = new Map<string, { ip: string; until: number }>();
  const sweep = setInterval(() => {
    for (const [k, until] of bans) if (until <= Date.now()) bans.delete(k);
    for (const [k, a] of lastAddress) if (a.until <= Date.now()) lastAddress.delete(k);
  }, 10_000).unref();
  // PUZ-08: the puzzles' clock, the server's: a run pauses while its solver is offline and ends at 0:00 with no move,
  // with its outcome (PUZ-10: an event, dice for damage). One room's failure never stops the others' clocks.
  const puzzles = setInterval(() => {
    for (const roomId of store.loaded()) {
      const s = store.state(roomId);
      if (!s?.puzzleRuns.some((r) => r.result === null)) continue;
      try {
        store.appendAll(roomId, puzzleClock({ state: s, seatId: "", role: "warden", rng, newId: randomUUID, now: Date.now(), pack: packOf(roomId) }), null);
      } catch (err) {
        app.log.error({ err, roomId }, "puzzle clock failed");
      }
    }
  }, 1000).unref();
  app.addHook("preClose", async () => {
    clearInterval(sweep);
    clearInterval(puzzles);
    io.disconnectSockets(true);
    io.engine.close();
  });

  // OPS-02: an intent counts once per room session ("does anyone use timers?"), never a play-by-play of the table, and
  // names no seat. No safety intent counts, the Warden's included: the first signal's moment would reach PostHog, or
  // the moment of the Warden's answer to it a few seconds later (SAF-01).
  // shortcut: forgets everything at 50 000 keys; a per-room set if the counts ever need to be exact.
  const seen = new Set<string>();
  const used = (roomId: string, name: IntentName) => {
    if (!app.telemetry.analytics || name.startsWith("safety:")) return;
    const key = `${roomId}:${store.state(roomId)?.room.session}:${name}`;
    if (seen.has(key)) return;
    if (seen.size >= 50_000) seen.clear();
    seen.add(key);
    app.telemetry.track("feature_used", store.ownerOf(roomId) ?? roomId, { intent: name });
  };

  const data = (s: Socket) => s.data as SocketData;
  // shortcut: scans every socket per event (fine for a few hundred); Socket.IO rooms would index it if one server ever holds thousands.
  const peers = (roomId: string) => [...io.of("/").sockets.values()].filter((s) => data(s).roomId === roomId);
  const viewer = (s: Socket): Viewer => ({ seatId: data(s).seatId!, role: data(s).role! });
  const detach = (s: Socket) => Object.assign(data(s), { roomId: undefined, seatId: undefined, role: undefined });
  /** Out of the room first (an attached socket would keep reading it), then told why and closed. */
  const evict = (s: Socket, reason: string) => {
    detach(s);
    s.emit("room:kicked", { reason });
    s.disconnect(true);
  };
  /**
   * A Warden socket lasts as long as the sign-in behind it: a logout, a sign-in that replaced the session, an expiry, or
   * the room passing to another account ends it, at its next intent or event. Checked on every use, because a joined
   * socket once kept the room (private notes included) after its session was gone. The socket closes after the current
   * broadcast; the console redials and gets back in with the browser's current cookie, or hears FORBIDDEN.
   */
  const signedIn = (s: Socket) => {
    const { roomId, role } = data(s);
    if (role !== "warden" || (roomId && store.ownerOf(roomId) === wardenOf(s.handshake.headers.cookie)?.id)) return true;
    setImmediate(() => s.disconnect(true));
    return false;
  };

  /**
   * Still on the roster? A socket whose seat is gone (it left from another tab, it was removed) is detached and acts no
   * more: a stale socket once kept reading the room and rolling as an unlisted seat.
   */
  const seated = (s: Socket) => {
    const { roomId, seatId } = data(s);
    if (roomId && seatId && store.state(roomId)?.seats.some((x) => x.id === seatId)) return signedIn(s);
    detach(s);
    return false;
  };

  /**
   * PRD #78: a player's events are numbered on their own, 1, 2, 3… from their last sync, so a gap never counts the
   * events hidden from them (map prep, hidden rolls, notes) and the room's own count never shows. The facts of one event
   * share its number. The Warden keeps the room's numbers: replay and RESUME FROM HERE name events by them.
   */
  const numbered = (s: Socket, real: number, facts: Fact[]) => (data(s).role === "warden" || !facts.length ? real : (data(s).seq = (data(s).seq ?? 0) + 1));

  // Every appended event (from a socket or from REST) reaches the room here, through the fog of war per socket.
  store.onEvent((roomId, event, before) => {
    const after = store.state(roomId);
    if (!after) return;
    for (const s of peers(roomId)) {
      if (!signedIn(s)) continue;
      const facts = visibleFactFor(event.fact, viewer(s), after, before);
      const seq = numbered(s, event.seq, facts);
      for (const fact of facts) s.emit("room:event", { ...event, seq, fact });
    }
  });

  store.onDelete((roomId) => {
    for (const s of peers(roomId)) {
      evict(s, "ROOM_DELETED");
    }
  });

  const fullSync = (s: Socket) => {
    const roomId = data(s).roomId;
    const state = roomId ? store.state(roomId) : null;
    if (!roomId || !state) return;
    const v = viewer(s);
    // The LOG renders from history, judged against today's state so nothing since hidden leaks (legacy lesson).
    // A player's numbering starts again with each sync, which replaces their log whole.
    data(s).seq = 0;
    const log = store.tail(roomId, LOG_TAIL).flatMap((e) => {
      const facts = visibleHistoryFor(e.fact, v, state);
      const seq = numbered(s, e.seq, facts);
      return facts.map((fact) => ({ ...e, seq, fact }));
    });
    // Only the Warden learns when the last event happened: a hidden one would otherwise show its timing to the table.
    // Nor how big its log is (PRD #71): its growth would time the Warden's hidden work.
    const activity = v.role === "warden" ? { lastActiveAt: store.lastActivity(roomId), logSize: { bytes: store.logBytes(roomId), budget: store.logBudget } } : {};
    s.emit("state:full-sync", { state: visibleStateFor(state, v), log, serverTime: Date.now(), ...activity });
  };

  const kick = (roomId: string, seatId: string) => {
    store.revokeResumeTokens(roomId, seatId);
    // A seat kicked while offline: its last address, if still remembered, is banned all the same.
    const last = lastAddress.get(`${roomId}:${seatId}`);
    if (last && last.until > Date.now()) bans.set(`${roomId}:${last.ip}`, Date.now() + KICK_BAN_MS);
    lastAddress.delete(`${roomId}:${seatId}`);
    for (const s of peers(roomId).filter((x) => data(x).seatId === seatId)) {
      bans.set(`${roomId}:${data(s).ip}`, Date.now() + KICK_BAN_MS);
      evict(s, "KICKED");
    }
  };

  const join = (socket: Socket, raw: unknown): Ack => {
    const parsed = RoomJoin.safeParse(raw);
    if (!parsed.success) return { ok: false, code: "BAD_PAYLOAD" };
    // One console or terminal is bound to one room at a time (ACC-08).
    if (data(socket).roomId) return { ok: false, code: "ALREADY_JOINED" };
    const j = parsed.data;
    const ip = data(socket).ip;

    let roomId: string | null;
    if (j.as === "warden") {
      const w = wardenOf(socket.handshake.headers.cookie);
      // Room ids are unguessable, so a wrong one isn't counted as a guess; it simply isn't yours.
      if (!w || store.ownerOf(j.roomId) !== w.id) return { ok: false, code: "FORBIDDEN" };
      roomId = j.roomId;
    } else {
      if (failedJoins.spent(ip)) return { ok: false, code: "RATE_LIMITED" };
      // A code that names a room wins (an invite to another room); an unknown one with a live token is a seat whose
      // saved code was regenerated while it was away: it comes back by its token, and room:joined hands it the new code.
      roomId = store.idByCode(j.code) ?? (j.resumeToken ? store.roomOfResumeToken(j.resumeToken) : null);
      if (!roomId) {
        failedJoins.take(ip);
        return { ok: false, code: "NO_SUCH_VESSEL" };
      }
    }
    const state = store.state(roomId);
    if (!state) return { ok: false, code: "NO_SUCH_VESSEL" };

    let seatId: string;
    let resumeToken: string | null = null;
    if (j.as === "warden") {
      seatId = WARDEN_SEAT;
      if (!state.seats.some((x) => x.id === WARDEN_SEAT)) {
        store.append(roomId, { t: "seat:joined", seat: { id: WARDEN_SEAT, displayName: "WARDEN", role: "warden", connected: true, characterId: null } }, WARDEN_SEAT);
      }
    } else {
      const resumed = j.resumeToken ? store.resolveResumeToken(j.resumeToken, roomId) : null;
      if (resumed && state.seats.some((x) => x.id === resumed)) {
        // A seat's own token always gets back in: the kicked seat's token was revoked, and a ban on the address
        // must not lock out the rest of a table that shares it (one home network, one public IP).
        seatId = resumed;
        resumeToken = j.resumeToken!;
      } else {
        // The ban stops new seats from the kicked address (ACC-06). Bans are for crew: never the Warden.
        if ((bans.get(`${roomId}:${ip}`) ?? 0) > Date.now()) {
          failedJoins.take(ip);
          return { ok: false, code: "KICKED" };
        }
        if (!j.displayName) return { ok: false, code: "CALLSIGN_REQUIRED" };
        if (state.seats.filter((x) => x.role === "player").length >= MAX_CREW) return { ok: false, code: "FULL" };
        seatId = randomUUID();
        resumeToken = store.issueResumeToken(roomId, seatId);
        store.append(roomId, { t: "seat:joined", seat: { id: seatId, displayName: crewName(j.displayName), role: "player", connected: true, characterId: null } }, seatId);
      }
    }
    // Appended before this socket is attached: the peers hear it, and this socket gets it in its full sync.
    if (store.state(roomId)!.seats.find((x) => x.id === seatId)?.connected === false) {
      store.append(roomId, { t: "seat:connection", seatId, connected: true }, seatId);
    }
    // Past MAX_TABS the seat's oldest sockets give way, so a flaky phone's reconnects always get back in while a
    // pile of tabs can't multiply the per-socket limits.
    const tabs = peers(roomId).filter((x) => data(x).seatId === seatId);
    for (const old of tabs.slice(0, Math.max(0, tabs.length - MAX_TABS + 1))) {
      evict(old, "REPLACED");
    }
    Object.assign(data(socket), { roomId, seatId, role: j.as });
    socket.emit("room:joined", { seatId, role: j.as, roomCode: store.state(roomId)!.room.code, resumeToken });
    fullSync(socket);
    return { ok: true };
  };

  io.on("connection", (socket) => {
    socket.data = { ip: clientIp(socket.handshake.address, socket.handshake.headers, trustProxy) } satisfies SocketData;
    // An anonymous intent counts by socket: a budget by seat would tie it to its sender, even only in memory (SAF-01).
    const flooding = (name?: IntentName) => {
      const { roomId, seatId } = data(socket);
      return !flood.take(roomId && seatId && !(name && ANONYMOUS.has(name)) ? `${roomId}:${seatId}` : socket.id);
    };

    socket.on("room:join", (raw: unknown, ack?: unknown) => {
      const reply = replier(ack);
      if (flooding()) return reply({ ok: false, code: "RATE_LIMITED" });
      // Guarded whole: Socket.IO runs handlers on nextTick, so a throw here (a database error) would be an
      // uncaught exception, ending the process for every room.
      try {
        reply(join(socket, raw));
      } catch (err) {
        app.log.error({ err }, "room:join failed");
        app.telemetry.error(err, { intent: "room:join" });
        reply({ ok: false, code: "SERVER_ERROR" });
      }
    });

    // The crew CONFIG's latency readout (SET-01): answered at once, reading and writing nothing.
    socket.on("net:ping", (first?: unknown, second?: unknown) => {
      const reply = replier(typeof first === "function" ? first : second);
      reply(flooding() ? { ok: false, code: "RATE_LIMITED" } : { ok: true });
    });

    // Acknowledged like every intent (§10.7); the ack may come alone or after an (ignored) payload.
    socket.on("state:resync", (first?: unknown, second?: unknown) => {
      const reply = replier(typeof first === "function" ? first : second);
      if (flooding()) return reply({ ok: false, code: "RATE_LIMITED" });
      if (!seated(socket)) return reply({ ok: false, code: "NOT_JOINED" });
      try {
        fullSync(socket);
        reply({ ok: true });
      } catch (err) {
        app.log.error({ err }, "state:resync failed");
        app.telemetry.error(err, { intent: "state:resync" });
        reply({ ok: false, code: "SERVER_ERROR" });
      }
    });

    for (const name of Object.keys(Intents) as IntentName[]) {
      socket.on(name, (raw: unknown, ack?: unknown) => {
        const reply = replier(ack);
        if (flooding(name)) return reply({ ok: false, code: "RATE_LIMITED" });
        const d = data(socket);
        if (!d.roomId || !d.seatId || !d.role) return reply({ ok: false, code: "NOT_JOINED" });
        const { roomId, seatId, role } = d;
        const state = store.state(roomId);
        if (!state) return reply({ ok: false, code: "NO_SUCH_VESSEL" });
        if (!seated(socket)) return reply({ ok: false, code: "NOT_JOINED" });
        try {
          if (name === "room:leave") {
            Intents[name].parse(raw);
            // Detach first: a socket still attached after leaving would keep reading the room, off the roster
            // where no kick can reach it (legacy lesson).
            detach(socket);
            if (role === "player") {
              // The seat's other tabs go with it: each is told why and closed (a stale tab once stayed in the room).
              for (const s of peers(roomId).filter((x) => data(x).seatId === seatId)) {
                evict(s, "LEFT");
              }
              store.revokeResumeTokens(roomId, seatId);
              const displayName = store.state(roomId)?.seats.find((x) => x.id === seatId)?.displayName;
              store.append(roomId, { t: "seat:left", seatId, ...(displayName ? { displayName } : {}) }, seatId);
            } else if (!peers(roomId).some((s) => data(s).seatId === WARDEN_SEAT)) {
              store.append(roomId, { t: "seat:connection", seatId, connected: false }, seatId);
            }
            return reply({ ok: true });
          }
          if (name === "session:start") {
            if (role !== "warden") throw new IntentError("FORBIDDEN");
            Intents[name].parse(raw);
            // PRD #71: a full log starts nothing new; the Warden exports the room and carries on in a new one.
            if (store.state(roomId)!.room.status !== "live" && store.logFull(roomId)) throw new IntentError("LOG_FULL");
            if (!store.startSession(roomId)) throw new IntentError("ALREADY_LIVE");
            used(roomId, name);
            return reply({ ok: true });
          }
          if ((name === "safety:signal" || name === "safety:suggest") && !safety.take(socket.id)) throw new IntentError("RATE_LIMITED");
          if (name === "save:restore" && !logWork.take(roomId)) throw new IntentError("RATE_LIMITED");
          const answer = name === "safety:reply" ? `${roomId}:${String((raw as { checkinId?: unknown } | null)?.checkinId)}:${seatId}` : null;
          if (answer && answered.has(answer)) throw new IntentError("ALREADY_ANSWERED");
          const facts = runIntent({ state, seatId, role, rng, newId: randomUUID, now: Date.now(), pack: packOf(roomId), log: () => store.events(roomId) }, name, raw);
          // SAF-01: an anonymous intent is stored and sent with no actor: no seat ID in the log or on any socket.
          store.appendAll(roomId, facts, ANONYMOUS.has(name) ? null : seatId);
          if (answer) answered.add(answer);
          used(roomId, name);
          if (name === "room:kick") kick(roomId, (raw as { seatId: string }).seatId);
          // The ack names what the intent made, so a screen follows it (a new character, a demand, its first public roll).
          const made = (f: (typeof facts)[number]) =>
            f.t === "character:created" ? f.character.id
            : f.t === "demand:issued" ? f.demand.id
            : f.t === "zone:upserted" ? f.zone.id
            : f.t === "token:placed" ? f.token.id
            : f.t === "event:fired" ? f.event.id
            : f.t === "timer:started" ? f.timer.id
            : f.t === "channel:upserted" ? f.channel.id
            : f.t === "comms:sent" ? f.message.id
            : f.t === "mail:sent" ? f.mail.id
            : f.t === "note:named" ? f.noteId
            : f.t === "puzzle:saved" ? f.puzzle.id
            : f.t === "puzzle:run" && f.cause === "armed" ? f.run.id
            : f.t === "puzzle:requested" ? f.request.id
            : null;
          const id = facts.map(made).find(Boolean) ?? facts.flatMap((f) => (f.t === "roll:logged" && f.roll.visibility === "public" ? [f.roll.id] : []))[0];
          reply(id ? { ok: true, id } : { ok: true });
        } catch (err) {
          if (err instanceof IntentError) return reply({ ok: false, code: err.code });
          if ((err as { name?: string }).name === "ZodError") return reply({ ok: false, code: "BAD_PAYLOAD" });
          app.log.error({ err, intent: name }, "intent failed");
          app.telemetry.error(err, { intent: name });
          reply({ ok: false, code: "SERVER_ERROR" });
        }
      });
    }

    socket.on("disconnect", () => {
      const d = data(socket);
      if (!d.roomId || !d.seatId) return;
      const { roomId, seatId } = d;
      if (peers(roomId).some((s) => s !== socket && data(s).seatId === seatId)) return;
      if (d.role === "player") lastAddress.set(`${roomId}:${seatId}`, { ip: d.ip, until: Date.now() + KICK_BAN_MS });
      // Nothing guards this listener, so a failed write here must not end the process.
      try {
        if (store.state(roomId)?.seats.some((x) => x.id === seatId)) store.append(roomId, { t: "seat:connection", seatId, connected: false }, seatId);
      } catch (err) {
        app.log.error({ err }, "disconnect not recorded");
        app.telemetry.error(err, { intent: "disconnect" });
      }
    });
  });

  return io;
}
