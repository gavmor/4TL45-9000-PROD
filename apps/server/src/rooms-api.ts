import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { cleanText, IntentError, RoomImport, roomImportFacts } from "@4tl45/shared";
import type { Warden } from "./auth.js";
import { invalid, tooMany, Window } from "./limits.js";
import { MAX_ROOMS, type RoomStore } from "./rooms.js";

// The Warden's rooms over REST (ACC-04, ACC-07): the vessel registry's data. Wardens never use a room code
// (#55): they list their rooms here and the console enters one by its id. Live changes go out through the
// store's listeners, so whatever happens here reaches the connected terminals too.

const NewRoom = z.object({
  name: cleanText(1, 60),
  mode: z.enum(["oneshot", "campaign"])
});

const HOUR = 60 * 60_000;

interface Who {
  current: (req: FastifyRequest, reply?: FastifyReply) => Warden | null;
  requireWarden: (req: FastifyRequest, reply: FastifyReply) => Warden | null;
}

/** Registers the routes; returns the owner check, which the room's other routes (maps) share. `logWork`: the per-room budget of whole-log reads and imports. */
/** The ownership check `roomRoutes` hands the other room routes: the room's id, or null with the refusal sent. */
export type Owned = ReturnType<typeof roomRoutes>;

export function roomRoutes(app: FastifyInstance, store: RoomStore, { current, requireWarden }: Who, logWork: Window) {
  // PRD §10.9 (#58): 15 rooms per 30 minutes per IP. Two half-hour windows keep an address in memory under the hour
  // /privacy promises (NFR-06).
  const newRooms = new Window(15, 30 * 60_000);
  // Expiry runs on every list, and hourly for rooms nobody lists (ACC-07); idle rooms leave memory on the same beat.
  const sweep = setInterval(() => {
    // A timer callback has no caller to catch for it: a database error here must not end the process.
    try {
      store.expireOneShots();
      store.evictIdle();
    } catch (err) {
      app.log.error({ err }, "expiry sweep failed");
      app.telemetry.error(err, { surface: "expiry" });
    }
  }, HOUR).unref();
  app.addHook("onClose", async () => clearInterval(sweep));

  /**
   * The room, if this Warden owns it. Anything else is a 404: never confirm that someone else's room exists. A
   * request with no session is simply not the owner; it doesn't get a fresh identity minted for it.
   */
  const owned = (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply): string | null => {
    const w = current(req, reply);
    if (w && store.ownerOf(req.params.id) === w.id) return req.params.id;
    void reply.code(404).send({ code: "NOT_FOUND" });
    return null;
  };

  app.get("/api/rooms", async (req, reply) => {
    const w = requireWarden(req, reply);
    return w ? { rooms: store.listForWarden(w.id) } : reply;
  });

  app.post("/api/rooms", { config: { stores: true } }, async (req, reply) => {
    const w = requireWarden(req, reply);
    if (!w) return reply;
    const parsed = NewRoom.safeParse(req.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    // PRD #71: before the rate limit, so a refusal spends none of it. Rooms adopted at sign-in may pass it; none is lost.
    if (store.roomCount(w.id) >= MAX_ROOMS) return reply.code(409).send({ code: "TOO_MANY_ROOMS" });
    if (!newRooms.take(req.ip)) return tooMany(reply, newRooms, req.ip);
    const room = store.create(w.id, parsed.data.name, parsed.data.mode);
    app.telemetry.track("room_created", w.id, { mode: room.mode });
    return reply.code(201).send(store.listForWarden(w.id).find((r) => r.id === room.id));
  });

  app.delete<{ Params: { id: string } }>("/api/rooms/:id", async (req, reply) => {
    const id = owned(req, reply);
    if (!id) return reply;
    store.delete(id);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>("/api/rooms/:id/code", async (req, reply) => {
    const id = owned(req, reply);
    if (!id) return reply;
    store.regenerateCode(id);
    return { code: store.state(id)!.room.code };
  });

  // REP-07's history (W-09's archive and replay read it too): the whole log, its owner's alone; the notes saves left out, as
  // in a sync's tail (one per autosave, each the whole text).
  app.get<{ Params: { id: string } }>("/api/rooms/:id/log", async (req, reply) => {
    const id = owned(req, reply);
    if (!id) return reply;
    if (!logWork.take(id)) return tooMany(reply, logWork, id);
    return { events: store.events(id).filter((e) => e.fact.t !== "notes:set") };
  });

  // REP-06's IMPORT ROOM: a room file's contents into its owner's room, in one write (the deckplan's image came first, by
  // MAP-01's upload); never during a live session. A room file holds up to 20 notes of 20 000 characters and eleven decks of zones.
  app.post<{ Params: { id: string } }>("/api/rooms/:id/import", { bodyLimit: 8 * 1024 * 1024, config: { stores: true } }, async (req, reply) => {
    const id = owned(req, reply);
    if (!id) return reply;
    if (!logWork.take(id)) return tooMany(reply, logWork, id);
    const parsed = RoomImport.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ code: "INVALID" });
    const state = store.state(id)!;
    if (state.room.status === "live") return reply.code(409).send({ code: "ALREADY_LIVE" });
    // A puzzle's map links found on no deck: dropped, and named for the Warden (PUZ-11).
    const missing: string[] = [];
    try {
      store.appendAll(id, roomImportFacts(state, parsed.data, randomUUID, Date.now(), missing), null);
    } catch (err) {
      if (err instanceof IntentError) return reply.code(400).send({ code: err.code });
      throw err;
    }
    return { ok: true, missing: [...new Set(missing)] };
  });
  return owned;
}
