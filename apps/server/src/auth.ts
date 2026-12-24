import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { inTransaction } from "./db.js";
import { tooMany, Window } from "./limits.js";

// Warden identity (ACC-03), adapted from the legacy auth.ts (decision #26): an HMAC-signed session cookie,
// anonymous Wardens on first contact, single-use 15-minute magic links confirmed by a POST (lesson #38),
// and rooms adopted only by the browser that asked for the link (lesson #6).

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LINK_TTL_MS = 15 * 60 * 1000;
export const SESSION_COOKIE = "atl45_sid";

export interface Warden {
  id: string;
  email: string | null;
  /** Set when resolving the cookie extended its session: the caller re-sends the cookie. */
  renewed?: boolean;
}

export class Auth {
  constructor(
    private db: DatabaseSync,
    private secret: string
  ) {}

  private sign(value: string): string {
    return createHmac("sha256", this.secret).update(value).digest("base64url");
  }

  /** Anonymous Wardens are real rows with no email: they just cannot sign in again. */
  createWarden(email: string | null = null): Warden {
    const id = randomUUID();
    this.db.prepare("INSERT INTO wardens (id, email, created_at) VALUES (?, ?, ?)").run(id, email, Date.now());
    return { id, email };
  }

  /** DELETE ACCOUNT (PRD #72): the Warden, every session (so every browser and socket), and the links that name it. */
  deleteWarden(w: Warden): void {
    inTransaction(this.db, () => {
      this.db.prepare("DELETE FROM sessions WHERE warden_id = ?").run(w.id);
      this.db.prepare("DELETE FROM magic_tokens WHERE requested_by = ? OR email = ?").run(w.id, w.email ?? "");
      this.db.prepare("DELETE FROM wardens WHERE id = ?").run(w.id);
    });
  }

  private wardenByEmail(email: string): Warden | null {
    return (this.db.prepare("SELECT id, email FROM wardens WHERE email = ?").get(email) as Warden | undefined) ?? null;
  }

  startSession(wardenId: string): string {
    const sid = randomUUID();
    const now = Date.now();
    this.db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
    this.db.prepare("INSERT INTO sessions (sid, warden_id, expires_at) VALUES (?, ?, ?)").run(sid, wardenId, now + SESSION_TTL_MS);
    // After the INSERT, or it would take the Warden just minted: one with no email and no session can never come back,
    // and once it owns no room nothing is left to come back to.
    this.db
      .prepare("DELETE FROM wardens WHERE email IS NULL AND id NOT IN (SELECT warden_id FROM sessions) AND id NOT IN (SELECT warden_id FROM rooms)")
      .run();
    return `${sid}.${this.sign(sid)}`;
  }

  /**
   * The Warden behind a cookie, or null if it is forged, unknown or stale. With `renew`, a session past half its
   * life is extended, so a Warden who keeps coming back never loses their rooms (an anonymous one has no other
   * way in). Only renew where the caller can re-send the cookie: otherwise the server keeps a session the browser
   * is about to forget, and no later request renews it again.
   */
  resolveSession(cookie: string | undefined, renew = false): Warden | null {
    const [sid, mac] = cookie?.split(".") ?? [];
    if (!sid || !mac) return null;
    const expected = Buffer.from(this.sign(sid));
    const given = Buffer.from(mac);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    const row = this.db
      .prepare(
        `SELECT w.id AS id, w.email AS email, s.expires_at AS expiresAt
         FROM sessions s JOIN wardens w ON w.id = s.warden_id WHERE s.sid = ?`
      )
      .get(sid) as { id: string; email: string | null; expiresAt: number } | undefined;
    const now = Date.now();
    if (!row || row.expiresAt < now) return null;
    if (!renew || row.expiresAt - now > SESSION_TTL_MS / 2) return { id: row.id, email: row.email };
    this.db.prepare("UPDATE sessions SET expires_at = ? WHERE sid = ?").run(now + SESSION_TTL_MS, sid);
    return { id: row.id, email: row.email, renewed: true };
  }

  endSession(cookie: string | undefined): void {
    const sid = cookie?.split(".")[0];
    if (sid) this.db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
  }

  /**
   * The link's sign-in as one write: the token, the account (and any adopted rooms), and the session swap commit
   * together or not at all. A failure halfway once burned a valid link and could end the old session with no new one.
   */
  signIn(token: string, current: Warden | null, oldCookie: string | undefined): { warden: Warden; adopted: number; cookie: string } | null {
    // A refused link writes nothing before it returns null, so its empty transaction commits as nothing.
    return inTransaction(this.db, () => {
      const done = this.consumeMagicToken(token, current);
      if (!done) return null;
      this.endSession(oldCookie);
      const cookie = this.startSession(done.warden.id);
      return { ...done, cookie };
    });
  }

  /** Single-use, 15 minutes. `requestedBy` is the Warden whose browser asked, so only that browser adopts rooms. */
  issueMagicToken(email: string, requestedBy: string | null = null): string {
    const token = `${randomUUID()}${randomUUID()}`.replace(/-/g, "");
    const now = Date.now();
    this.db.prepare("DELETE FROM magic_tokens WHERE expires_at < ?").run(now);
    this.db
      .prepare("INSERT INTO magic_tokens (token, email, expires_at, used_at, requested_by) VALUES (?, ?, ?, NULL, ?)")
      .run(token, email, now + LINK_TTL_MS, requestedBy);
    return token;
  }

  private liveToken(token: string) {
    const row = this.db
      .prepare("SELECT email, expires_at AS expiresAt, used_at AS usedAt, requested_by AS requestedBy FROM magic_tokens WHERE token = ?")
      .get(token) as { email: string; expiresAt: number; usedAt: number | null; requestedBy: string | null } | undefined;
    return row && row.usedAt === null && row.expiresAt >= Date.now() ? row : null;
  }

  /**
   * What the confirm page shows before the POST. No side effects: a mail scanner may call it. `otherBrowser` whenever
   * this browser isn't the one that asked, so its anonymous rooms won't be adopted (a cookieless ask included: R-002).
   */
  peekMagicToken(token: string, current: Warden | null): { email: string; otherBrowser: boolean } | null {
    const row = this.liveToken(token);
    return row && { email: row.email, otherBrowser: row.requestedBy !== (current?.id ?? null) };
  }

  /**
   * Signs in by link. An anonymous Warden who asked for the link from this browser keeps their rooms: the
   * email is attached to them, or their rooms move into the existing account. A link opened anywhere else
   * signs in without touching the current identity, so a forwarded (or planted) link collects nobody's rooms.
   */
  consumeMagicToken(token: string, current: Warden | null = null): { warden: Warden; adopted: number } | null {
    const row = this.liveToken(token);
    if (!row) return null;
    this.db.prepare("UPDATE magic_tokens SET used_at = ? WHERE token = ?").run(Date.now(), token);

    const account = this.wardenByEmail(row.email);
    const adopt = current && current.email === null && current.id === row.requestedBy ? current : null;
    const roomsOf = (id: string) => (this.db.prepare("SELECT COUNT(*) AS n FROM rooms WHERE warden_id = ?").get(id) as { n: number }).n;
    if (adopt && !account) {
      this.db.prepare("UPDATE wardens SET email = ? WHERE id = ?").run(row.email, adopt.id);
      return { warden: { id: adopt.id, email: row.email }, adopted: roomsOf(adopt.id) };
    }
    const warden = account ?? this.createWarden(row.email);
    const adopted = adopt ? Number(this.db.prepare("UPDATE rooms SET warden_id = ? WHERE warden_id = ?").run(warden.id, adopt.id).changes) : 0;
    return { warden, adopted };
  }
}

const MAIL = {
  en: { subject: "4TL45-9000: terminal access", body: (url: string) => `YOUR SHIP SYSTEMS ARE ONLINE.\n\nSign in: ${url}\n\nThis link works once and expires in 15 minutes.` },
  es: { subject: "4TL45-9000: acceso al terminal", body: (url: string) => `LOS SISTEMAS DE TU NAVE ESTÁN EN LÍNEA.\n\nInicia sesión: ${url}\n\nEste enlace funciona una vez y caduca en 15 minutos.` }
};

/** Sends the link through Resend, or writes it to the server log when RESEND_API_KEY is unset (Appendix B). */
async function deliverMagicLink(url: string, email: string, lang: "en" | "es", log: (msg: string) => void): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return log(`magic link for ${email}: ${url}`);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.MAGIC_LINK_FROM ?? "4tl45@localhost", to: [email], subject: MAIL[lang].subject, text: MAIL[lang].body(url) })
  });
  if (!res.ok) throw new Error(`magic link delivery failed: ${res.status}`);
}

/**
 * The cookie secret of an instance that set none: made on the first boot and kept in `file` (beside the database, in
 * the image's volume), so sign-ins and anonymous Wardens' rooms survive a restart. Where it can't be kept, one per boot.
 */
export function keptSecret(file: string): string {
  try {
    const kept = readFileSync(file, "utf8").trim();
    if (kept) return kept;
  } catch {
    // Not made yet.
  }
  const secret = randomBytes(32).toString("base64url");
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, secret, { mode: 0o600 });
  } catch {
    // A read-only disk: sessions end with this process, as before.
  }
  return secret;
}

/**
 * Where phones on the same network reach this server, for the console's LOCAL NETWORK switch: the public address when
 * one is set (`scripts/up.ps1` sets the PC's), else this machine's own. A container sees only its bridge address, never
 * its host's, so it offers the host's name on the local network (HOST_NAME, which compose takes from the PC), or none
 * and the Warden types it.
 */
export function lanAddresses(publicBaseUrl: string, inContainer = existsSync("/.dockerenv"), hostName = process.env.HOST_NAME): string[] {
  const { hostname, origin } = new URL(publicBaseUrl);
  if (!/^(localhost|127\.|\[::1\]$)/.test(hostname)) return [origin];
  if (inContainer) {
    if (!hostName?.trim()) return [];
    const url = new URL(origin);
    url.hostname = `${hostName.trim().toLowerCase()}.local`;
    return [url.origin];
  }
  return Object.values(networkInterfaces())
    .flatMap((list) => (list ?? []).filter((a) => a.family === "IPv4" && !a.internal).map((a) => a.address))
    .sort((a, b) => lanRank(a) - lanRank(b));
}

/**
 * A home network's range first: a virtual adapter (Hyper-V, WSL) is usually in 172.16/12 and listed earlier, and
 * VirtualBox's host-only one is 192.168.56.x.
 */
export const lanRank = (a: string) => (a.startsWith("192.168.56.") ? 2 : a.startsWith("192.168.") ? 0 : a.startsWith("10.") ? 1 : 2);

export interface AuthOptions {
  secret: string;
  /** Absolute base for links; https makes the cookie Secure. */
  publicBaseUrl: string;
  /** The news admin (OQ-13). */
  adminEmail?: string;
}

const MagicLink = z.object({ email: z.string().trim().toLowerCase().email().max(160), lang: z.enum(["en", "es"]).default("en") });
const Token = z.object({ token: z.string().min(1).max(128) });
/** A signed-in Warden types the account's email back; an anonymous one has none to type. */
const Forget = z.object({ email: z.string().trim().toLowerCase().max(160).optional() }).strict();

/**
 * Registers /api/auth/* and DELETE /api/account. Returns the resolver other routes use to find the signed-in Warden.
 * `dropRooms` deletes a Warden's rooms (the RoomStore's, so their files go and their terminals hear it).
 */
export function authRoutes(app: FastifyInstance, db: DatabaseSync, opts: AuthOptions, dropRooms: (wardenId: string) => number) {
  const auth = new Auth(db, opts.secret);
  const newWardens = new Window(10, 30 * 60_000);
  const linksByIp = new Window(5, 15 * 60_000);
  const linksByEmail = new Window(3, 15 * 60_000);
  const secure = opts.publicBaseUrl.startsWith("https") ? "; Secure" : "";

  const cookieIn = (header: string | undefined) =>
    header
      ?.split(";")
      .map((c) => c.trim().split("="))
      .find(([k]) => k === SESSION_COOKIE)?.[1];
  const cookie = (req: FastifyRequest) => cookieIn(req.headers.cookie);
  const setSession = (reply: FastifyReply, value: string) =>
    reply.header("set-cookie", `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure}`);
  const clearSession = (reply: FastifyReply) => reply.header("set-cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
  /** The signed-in Warden, if any. With the reply, a session past half its life is renewed, cookie included. */
  const current = (req: FastifyRequest, reply?: FastifyReply) => {
    const w = auth.resolveSession(cookie(req), !!reply);
    if (w?.renewed && reply) setSession(reply, cookie(req)!);
    return w;
  };
  /** Every Warden gets an identity on first contact (ACC-03). Null means a 429 was sent. */
  const requireWarden = (req: FastifyRequest, reply: FastifyReply): Warden | null => {
    const existing = current(req, reply);
    if (existing) return existing;
    // Every mint is a row, so a cookieless loop is budgeted per address.
    if (!newWardens.take(req.ip)) {
      void tooMany(reply, newWardens, req.ip);
      return null;
    }
    const warden = auth.createWarden();
    setSession(reply, auth.startSession(warden.id));
    return warden;
  };
  const isAdmin = (w: Warden | null) => !!w?.email && !!opts.adminEmail && w.email === opts.adminEmail.trim().toLowerCase();

  const lan = lanAddresses(opts.publicBaseUrl);
  const view = (w: Warden) => {
    const rooms = db.prepare("SELECT COUNT(*) AS total, COUNT(CASE WHEN status = 'live' THEN 1 END) AS live FROM rooms WHERE warden_id = ?").get(w.id) as {
      total: number;
      live: number;
    };
    return { email: w.email, admin: isAdmin(w), rooms: { total: rooms.total, live: rooms.live } };
  };

  // `?peek=1` answers without minting: public pages ask "signed in?" without creating a Warden per visitor.
  app.get<{ Querystring: { peek?: string } }>("/api/auth/me", async (req, reply) => {
    if (req.query.peek === "1") {
      const w = current(req, reply);
      return { warden: w ? view(w) : null };
    }
    const warden = requireWarden(req, reply);
    // This machine's own addresses only to a console open on it; a public address is no secret.
    const here = /^(127\.|::1$|::ffff:127\.)/.test(req.ip);
    return warden ? { warden: view(warden), lan: here || lan.some((a) => a.includes("://")) ? lan : [] } : reply;
  });

  app.post("/api/auth/magic-link", async (req, reply) => {
    const parsed = MagicLink.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ code: "BAD_EMAIL" });
    const { email, lang } = parsed.data;
    // Per address as well as per client, so nobody can be mail-bombed from many IPs.
    if (!linksByIp.take(req.ip)) return tooMany(reply, linksByIp, req.ip);
    if (!linksByEmail.take(email)) return tooMany(reply, linksByEmail, email);
    const token = auth.issueMagicToken(email, current(req)?.id ?? null);
    try {
      // Logged as a warning: with no email service this line is the host's only way in, whatever LOG_LEVEL filters.
      await deliverMagicLink(`${opts.publicBaseUrl}/signin/confirm?token=${token}`, email, lang, (m) => app.log.warn(m));
    } catch (err) {
      app.log.error(err);
      app.telemetry.error(err, { surface: "magic-link" });
      return reply.code(502).send({ code: "DELIVERY_FAILED" });
    }
    // Without an email service the link is in the server's log: the page says so, for whoever hosts this.
    return { sent: true, mail: !!process.env.RESEND_API_KEY };
  });

  app.get<{ Querystring: { token?: string } }>("/api/auth/link", async (req, reply) => {
    const peek = auth.peekMagicToken(String(req.query.token ?? "").slice(0, 128), current(req));
    return peek ?? reply.code(404).send({ code: "EXPIRED" });
  });

  app.post("/api/auth/callback", async (req, reply) => {
    const parsed = Token.safeParse(req.body);
    const done = parsed.success ? auth.signIn(parsed.data.token, current(req), cookie(req)) : null;
    if (!done) return reply.code(404).send({ code: "EXPIRED" });
    setSession(reply, done.cookie);
    return { email: done.warden.email, adopted: done.adopted };
  });

  app.post("/api/auth/logout", async (req, reply) => {
    // A cross-site form POST carries no Lax cookie. Clearing it anyway would sign this browser out, and an anonymous
    // Warden's rooms with it, for good (deep review R-003).
    if (!cookie(req)) return { ok: true };
    auth.endSession(cookie(req));
    clearSession(reply);
    return { ok: true };
  });

  // DELETE ACCOUNT (PRD #61, #72): the Warden and everything theirs, rooms first (a failure halfway leaves the account,
  // so trying again finishes it); news posts stay, they are the instance's. Never mints: no cookie, nothing to delete.
  // Only this site's pages send a DELETE with the Lax cookie, and a signed-in Warden types the email back.
  app.delete("/api/account", async (req, reply) => {
    const w = current(req);
    if (!w) return reply.code(401).send({ code: "NOT_SIGNED_IN" });
    const parsed = Forget.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ code: "INVALID" });
    if (w.email && parsed.data.email !== w.email) return reply.code(400).send({ code: "EMAIL_MISMATCH" });
    const rooms = dropRooms(w.id);
    auth.deleteWarden(w);
    clearSession(reply);
    return { ok: true, rooms };
  });

  /** For the socket handshake: the Warden behind a raw Cookie header. No reply to carry a cookie, so no renewal. */
  const fromCookieHeader = (header: string | undefined) => auth.resolveSession(cookieIn(header));

  return { current, isAdmin, requireWarden, fromCookieHeader };
}
