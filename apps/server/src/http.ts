import { randomBytes } from "node:crypto";
import { existsSync, statfsSync } from "node:fs";
import path from "node:path";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import fastifyStatic from "@fastify/static";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Rng } from "@4tl45/shared";
import type { LoadedPack } from "./content.js";
import { authRoutes, type AuthOptions } from "./auth.js";
import { adminNewsRoutes } from "./news-admin.js";
import { isPublished, publicRoutes, type Instance } from "./public.js";
import { attachGateway } from "./gateway.js";
import { Window } from "./limits.js";
import { mapRoutes } from "./maps.js";
import { audioRoutes } from "./audio.js";
import { mailRoutes } from "./mail.js";
import { RoomStore } from "./rooms.js";
import { roomRoutes } from "./rooms-api.js";
import { RoomFiles } from "./storage.js";
import { createTelemetry, type Telemetry } from "./telemetry.js";

export interface ServerDeps {
  clientDist?: string;
  content?: LoadedPack;
  /** What `/api/content` gives everyone else when `content` is private (the generic pack). Unset: a 403 (PRD #78). */
  publicContent?: LoadedPack;
  /** PACK_EMAILS: the Wardens who get a private pack. Unset: every Warden signed in by email (PRD #78, #82). */
  packEmails?: string[];
  db?: DatabaseSync;
  /** Where deckplan tiles and sounds are stored (UPLOAD_DIR). Unset: no upload routes. */
  uploadDir?: string;
  /** /privacy's owner and contact; its telemetry line is the telemetry's own (OPS-01). */
  instance?: Omit<Instance, "telemetry" | "source">;
  /** PostHog and Sentry, from the server only (OPS-02). Unset: off, and nothing leaves. */
  telemetry?: Telemetry;
  auth?: AuthOptions;
  /** Reverse-proxy hops to trust for the client address (TRUST_PROXY); 0 ignores X-Forwarded-For. */
  trustProxy?: number;
  /** The dice, for tests that script them (vectors through the socket). Defaults to the CSPRNG. */
  rng?: Rng;
  /** Free bytes on the data disk, for tests that fill it. Defaults to statfs on uploadDir. */
  diskFree?: () => number;
  /** A room's uploads at most, for tests that fill a room. Defaults to 256 MB (PRD #71). */
  roomQuota?: number;
  /** A room's log at most (ROOM_LOG_MB). Defaults to 100 MB (PRD #71). */
  logBudget?: number;
}

declare module "fastify" {
  interface FastifyInstance {
    /** OPS-02, for every route module and the gateway: off unless the env turns it on. */
    telemetry: Telemetry;
  }
  interface FastifyContextConfig {
    /** The route stores something new: refused while the data disk is under its floor (PRD #71). */
    stores?: boolean;
  }
}

/** PRD #71: under this much free space on the data disk, nothing new is stored. */
const DISK_FLOOR = 1024 ** 3;
const freeOn = (dir: string) => {
  try {
    const s = statfsSync(dir);
    return s.bavail * s.bsize;
  } catch {
    return Infinity;
  }
};

/** NFR-05's baseline headers, on every answer. */
const baseline = (reply: FastifyReply) =>
  reply.header("x-content-type-options", "nosniff").header("referrer-policy", "same-origin").header("x-frame-options", "DENY");

// The client's page routes. Any other extension-less path still gets the shell (it renders H-08), but with a 404 (HOM-04).
const PAGE_ROUTE = /^\/(news\/[^/]+|updates|privacy|join|signin|signin\/confirm|admin\/news|warden(\/settings|\/room\/[^/]+\/(ops|crew|map|comms|events|notes|replay|room))?|crew(\/character)?)?\/?$/;

export async function buildServer(deps: ServerDeps = {}): Promise<FastifyInstance> {
  const app = Fastify({
    // Behind the tunnel every connection comes from the proxy: without this, one lockout would hit the whole table.
    // Trust the first N hops, counting from the socket (the legacy rule).
    trustProxy: (_addr: string, hop: number) => hop < (deps.trustProxy ?? 0),
    logger: {
      level: process.env.LOG_LEVEL ?? "info",
      // No IP addresses in logs (NFR-06, stated on /privacy): method and path only.
      serializers: { req: (req: { method: string; url: string }) => ({ method: req.method, url: req.url.split("?")[0] }) }
    },
    // A path the router refuses (a parameter past 100 characters, a broken %-escape) never reaches onRequest.
    frameworkErrors: (err, _req, reply) =>
      void baseline(reply).code(err.code === "FST_ERR_MAX_PARAM_LENGTH" ? 414 : 400).send({ code: "BAD_URL" })
  });

  app.addHook("onRequest", async (_req, reply) => void baseline(reply));

  const telemetry = deps.telemetry ?? createTelemetry({});
  app.decorate("telemetry", telemetry);
  // A server error is reported (OPS-02); a refusal (4xx) is the client's, never.
  app.addHook("onError", async (req, _reply, err) => {
    if ((err.statusCode ?? 500) >= 500) telemetry.error(err, { route: req.routeOptions.url ?? "?" });
  });
  // OPS-02: a browser's crash comes here, so the page never calls a third party. Forwarded only while error reports
  // are on, on its own budget, so a crash loop can't drain the owner's quota; always 204, so a page learns nothing.
  const ClientError = z.object({ message: z.string().max(500), stack: z.string().max(4000).optional(), path: z.string().max(200).optional() }).strict();
  const clientErrors = new Window(10, 60_000);
  app.post("/api/client-error", { bodyLimit: 16 * 1024 }, async (req, reply) => {
    const parsed = ClientError.safeParse(req.body);
    if (parsed.success && telemetry.errors && clientErrors.take(req.ip)) {
      const path = (parsed.data.path ?? "?").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, ":id");
      // A player's crash could quote what the screen showed or the player typed: on their pages only its frames go.
      const player = /^[/](join|crew)([/]|$)/.test(path);
      const err = Object.assign(new Error(player ? "(a player's page: message withheld)" : parsed.data.message), { name: "ClientError" });
      if (parsed.data.stack) err.stack = player ? parsed.data.stack.split("\n").slice(1).join("\n") : parsed.data.stack;
      telemetry.error(err, { surface: "client", path });
    }
    return reply.code(204).send();
  });

  const lowDisk = () => (deps.diskFree ?? (() => (deps.uploadDir ? freeOn(deps.uploadDir) : Infinity)))() < DISK_FLOOR;
  // Before the body is read: a refused upload never sits in memory first.
  app.addHook("onRequest", async (req, reply) => {
    if (req.routeOptions.config.stores && lowDisk()) return reply.code(507).send({ code: "LOW_DISK" });
  });

  // Still 200 on a low disk (the server works; the image's HEALTHCHECK stays green): a monitor reads the status.
  app.get("/healthz", async () => ({ name: "4TL45-9000", status: lowDisk() ? "LOW DISK" : "SYSTEMS ONLINE", ts: Date.now() }));

  const content = deps.content;
  // PRD #78: a private pack goes only to a Warden signed in by email and to the seats of their rooms (set below).
  let mayReadPack: (req: FastifyRequest) => boolean = () => false;
  if (content) {
    // shortcut: serves the whole pack but its example puzzles to a phone; trim further if a pack ever carries server-only data.
    // A phone (it sends its seat's token) gets no example puzzles: templates are the Warden's (PUZ-01, PUZ-11).
    const crew = new WeakMap<LoadedPack, LoadedPack>();
    const forCrew = (p: LoadedPack) => crew.get(p) ?? crew.set(p, { pack: { ...p.pack, puzzles: undefined }, etag: p.etag.replace(/"$/, '-c"') }).get(p)!;
    app.get("/api/content", async (req, reply) => {
      const pack = content.pack.private && !mayReadPack(req) ? deps.publicContent : content;
      if (!pack) return reply.code(403).send({ code: "FORBIDDEN" });
      const served = typeof req.headers["x-resume-token"] === "string" ? forCrew(pack) : pack;
      reply.header("etag", served.etag).header("cache-control", "private, no-cache");
      if (req.headers["if-none-match"] === served.etag) return reply.code(304).send();
      return served.pack;
    });
  }

  if (deps.db) {
    // Failed joins lock an address out: 12 per minute, only failures count, REST check and live join alike (ACC-01).
    const failedJoins = new Window(12, 60_000);
    publicRoutes(app, deps.db, { ...deps.instance, telemetry: telemetry.analytics || telemetry.errors, source: !!deps.clientDist && existsSync(path.join(deps.clientDist, "source.tar.gz")) }, failedJoins);
    const store = new RoomStore(deps.db, deps.logBudget);
    const who = authRoutes(app, deps.db, deps.auth ?? { secret: randomBytes(32).toString("base64url"), publicBaseUrl: "http://localhost:8080" }, (id) => store.deleteAllOf(id));
    adminNewsRoutes(app, deps.db, who);
    // Signed in by email and, where the host names them (PACK_EMAILS), one of those addresses.
    const trusted = (email: unknown) => typeof email === "string" && (!deps.packEmails || deps.packEmails.includes(email));
    const seatsWarden = deps.db.prepare("SELECT w.email FROM resume_tokens t JOIN rooms r ON r.id = t.room_id JOIN wardens w ON w.id = r.warden_id WHERE t.token = ?");
    // A seat reads the pack its room rolls on, whoever else its browser is (a Warden's cookie beside it must not show
    // a catalog the room doesn't use); a console, which sends no token, reads its Warden's.
    mayReadPack = (req) => {
      const token = req.headers["x-resume-token"];
      if (typeof token === "string") return trusted((seatsWarden.get(token) as { email: string | null } | undefined)?.email);
      return trusted(who.current(req)?.email);
    };
    // The server's own rolls follow the same rule: a room rolls on a private pack only when its Warden may read it.
    // Any other room plays on the public one, so its table entries never reach an anonymous Warden's table.
    const roomsWarden = deps.db.prepare("SELECT w.email FROM rooms r JOIN wardens w ON w.id = r.warden_id WHERE r.id = ?");
    const trustedRoom = (roomId: string) => trusted((roomsWarden.get(roomId) as { email: string | null } | undefined)?.email);
    const packOf = (roomId: string) => (content?.pack.private && !trustedRoom(roomId) ? deps.publicContent : content)?.pack ?? null;
    // PRD #71: a room whose log is full takes no upload or import (a session already live plays on). Before the body,
    // and only for its owner: anyone else learns nothing of the room and gets the route's own 404.
    app.addHook("onRequest", async (req, reply) => {
      const id = (req.params as { id?: string }).id;
      const mine = id && store.ownerOf(id) === who.current(req)?.id;
      if (req.routeOptions.config.stores && mine && store.logFull(id)) return reply.code(409).send({ code: "LOG_FULL" });
    });
    // A room's whole log, read or filled in one go (GET /log, IMPORT, a restore): each is work proportional to the log, up
    // to its 100 MB budget, so a room gets 10 a minute (deep review R-004), far above what its screens ever ask.
    const logWork = new Window(10, 60_000);
    const owned = roomRoutes(app, store, who, logWork);
    if (deps.uploadDir) {
      const files = new RoomFiles(deps.uploadDir, app.log, deps.roomQuota);
      mapRoutes(app, store, owned, files, (roomId) => packOf(roomId)?.rangeBands);
      audioRoutes(app, store, owned, files);
      mailRoutes(app, store, owned, files);
    }
    attachGateway(app, { store, wardenOf: who.fromCookieHeader, failedJoins, logWork, trustProxy: deps.trustProxy ?? 0, packOf, rng: deps.rng });
  }

  const dist = deps.clientDist && path.resolve(deps.clientDist);
  if (dist && existsSync(dist)) {
    await app.register(fastifyStatic, {
      root: dist,
      preCompressed: true,
      // Hashed assets never change under a name; the shell must revalidate so a deploy reaches the next load.
      setHeaders: (reply, file) => {
        reply.header(
          "cache-control",
          file.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache"
        );
      }
    });
  }

  app.setNotFoundHandler((req, reply) => {
    // Only extension-less page routes fall back to the SPA. A missing file must 404: served as HTML
    // with a 200 it fails the module MIME check, blanks the app and gets cached as the chunk (§11.3 #27).
    const pathname = req.url.split("?")[0] ?? "/";
    if (dist && req.method === "GET" && !pathname.startsWith("/api") && !path.extname(pathname)) {
      const slug = /^\/news\/([^/]+)\/?$/.exec(pathname)?.[1];
      const missing = slug !== undefined && deps.db !== undefined && !isPublished(deps.db, decodeURIComponent(slug));
      return reply
        .code(PAGE_ROUTE.test(pathname) && !missing ? 200 : 404)
        .header("cache-control", "no-cache")
        .sendFile("index.html");
    }
    return reply.code(404).send({ code: "NOT_FOUND" });
  });

  return app;
}
