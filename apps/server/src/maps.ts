import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z, ZodError } from "zod";
import { CAP, cleanText, deckFacts, type Fact, IntentError, LIMITS, Setup, type TBands, type TGameMap } from "@4tl45/shared";
import { invalid } from "./limits.js";
import type { Owned } from "./rooms-api.js";
import type { RoomStore } from "./rooms.js";
import type { RoomFiles } from "./storage.js";

// MAP-01 (PRD §10.12): a deckplan arrives as tiles. The Warden's browser re-encodes the image to PNG (dropping its
// metadata) and slices it; here every tile is sniffed (PNG magic bytes) and measured (IHDR) before it is stored under
// a random name, and the map goes live (`map:set`) only once every tile is in. Which tile URLs a player ever gets is
// visibility.ts's call: only those touching a revealed zone.
// A replaced map's tiles stay for the replay until the room goes; they count toward its quota (storage.ts, PRD #71).

export const TILE = 256;
const MAX_SIDE = LIMITS.mapSide;
const MAX_TILE_BYTES = 512 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.mail)?\.(png|mp3|ogg|pdf|txt)$/;
/** What a stored file is served as, by the extension its upload gave it (audio.ts adds the sounds, AUD-03; mail.ts a mail's files, issue #12). */
const SERVED_AS: Record<string, string> = { png: "image/png", mp3: "audio/mpeg", ogg: "audio/ogg", pdf: "application/pdf", txt: "text/plain; charset=utf-8" };
/** A mail's PDF or text: a download, never a page on the app's origin (issue #12). */
const DOWNLOAD = new Set(["pdf", "txt"]);
/** A new map's grid until the Warden sets it (MAP-03): 32 px cells of 1 m. Its bands are the pack's. */
const GRID = { pxPerCell: 32, metersPerCell: 1 };
/** The PRD's bands (MAP-03), for a server with no pack. */
const BANDS: TBands = { adjacent: 1, close: 10, long: 100 };

/** A PNG's size from its header, or null when it isn't one. The client's Content-Type proves nothing. */
export function pngSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG) || buf.toString("ascii", 12, 16) !== "IHDR") return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const NewMap = z
  .object({
    name: cleanText(1, 60),
    width: z.number().int().min(1).max(MAX_SIDE),
    height: z.number().int().min(1).max(MAX_SIDE)
  })
  .strict();
/**
 * `fresh`: an imported map (MAP-12) starts anew even on a bare map of its size. `shelve`: it goes straight to the
 * shelf (MAP-10), as a room file's shelved decks do on IMPORT ROOM. `noImage`: a map of this size with no image
 * (MAP-11), as a deck exported without one comes back; it needs no slice, and any sent are dropped.
 */
const Commit = z.object({ force: z.boolean().optional(), fresh: z.boolean().optional(), shelve: z.boolean().optional(), noImage: z.boolean().optional() }).strict();
/**
 * IMPORT MAP's commit (MAP-12, audit A01): the map file's `setup` and, with `add`, the deck in view to the shelf first,
 * all in the commit's one write, so a refused step (BAD_BANDS, a door with no zone) leaves the room as it was.
 */
const DeckCommit = Commit.extend({ add: z.boolean().optional(), setup: Setup.optional() }).strict().refine((c) => !(c.add && c.shelve) && (!c.setup || c.fresh));

/** A map being uploaded: one per room, its tiles on disk and their names here until its commit (a restart drops it). */
interface Pending {
  id: string;
  name: string;
  width: number;
  height: number;
  cols: number;
  rows: number;
  /** "col,row" → stored file name. */
  tiles: Map<string, string>;
}


export function mapRoutes(app: FastifyInstance, store: RoomStore, owned: Owned, files: RoomFiles, bandsOf: (roomId: string) => TBands | undefined = () => undefined): void {
  const pending = new Map<string, Pending>();
  const drop = (roomId: string, p: Pending | undefined) => p?.tiles.forEach((name) => files.remove(roomId, name));
  const notFound = (reply: FastifyReply) => reply.code(404).send({ code: "NOT_FOUND" });
  // A new deckplan or a removed image clears geometry: while a session is live, only with FORCE EDIT (MAP-02).
  const locked = (id: string, force?: boolean) => store.state(id)!.room.status === "live" && !force;

  // A room's files go with it (ACC-07 included). Room ids are the server's UUIDs: anything else never builds a path.
  store.onDelete((roomId) => {
    pending.delete(roomId);
    if (UUID.test(roomId)) files.remove(roomId);
  });

  app.addContentTypeParser("image/png", { parseAs: "buffer" }, (_req, body, done) => done(null, body));

  app.post<{ Params: { id: string } }>("/api/rooms/:id/maps", { config: { stores: true } }, async (req, reply) => {
    const id = owned(req, reply);
    if (!id) return reply;
    const parsed = NewMap.safeParse(req.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    const { name, width, height } = parsed.data;
    // A new upload replaces one left unfinished.
    drop(id, pending.get(id));
    const map: Pending = { id: randomUUID(), name, width, height, cols: Math.ceil(width / TILE), rows: Math.ceil(height / TILE), tiles: new Map() };
    pending.set(id, map);
    return reply.code(201).send({ mapId: map.id, cols: map.cols, rows: map.rows, tileSize: TILE });
  });

  app.put<{ Params: { id: string; mapId: string; col: string; row: string } }>(
    "/api/rooms/:id/maps/:mapId/tiles/:col/:row",
    { bodyLimit: MAX_TILE_BYTES, config: { stores: true } },
    async (req, reply) => {
      const id = owned(req, reply);
      if (!id) return reply;
      const p = pending.get(id);
      const [col, row] = [Number(req.params.col), Number(req.params.row)];
      if (!p || p.id !== req.params.mapId || !(Number.isInteger(col) && col >= 0 && col < p.cols && Number.isInteger(row) && row >= 0 && row < p.rows)) {
        return notFound(reply);
      }
      const size = Buffer.isBuffer(req.body) ? pngSize(req.body) : null;
      if (!size) return reply.code(415).send({ code: "BAD_TYPE" });
      // Each tile is exactly its slice of the image: 256 px, less at the right and bottom edges.
      if (size.width !== Math.min(TILE, p.width - col * TILE) || size.height !== Math.min(TILE, p.height - row * TILE)) {
        return reply.code(422).send({ code: "BAD_SIZE" });
      }
      const name = `${randomUUID()}.png`;
      // PRD #71: past the room's quota the upload ends here, its tiles gone, so their space is the room's again.
      if (!files.write(id, name, req.body as Buffer)) {
        drop(id, p);
        pending.delete(id);
        return reply.code(409).send(files.full(id));
      }
      const key = `${col},${row}`;
      const old = p.tiles.get(key);
      p.tiles.set(key, name);
      if (old) files.remove(id, old);
      return reply.code(204).send();
    }
  );

  app.post<{ Params: { id: string; mapId: string } }>("/api/rooms/:id/maps/:mapId/commit", async (req, reply) => {
    const id = owned(req, reply);
    if (!id) return reply;
    const p = pending.get(id);
    if (!p || p.id !== req.params.mapId) return notFound(reply);
    const parsed = DeckCommit.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ code: "INVALID" });
    // A new deckplan clears the zones and tokens: while a session is live, only with FORCE EDIT (MAP-02). ADD keeps
    // them on the shelf, but swaps the deck under the table all the same.
    if (locked(id, parsed.data.force)) return reply.code(409).send({ code: "GEOMETRY_LOCKED" });
    const missing = p.cols * p.rows - p.tiles.size;
    if (missing > 0 && !parsed.data.noImage) return reply.code(409).send({ code: "MISSING_TILES", missing });
    const tiles = [...p.tiles].map(([key, name]) => {
      const [col, row] = key.split(",").map(Number) as [number, number];
      return { col, row, url: `/uploads/${id}/${name}` };
    });
    const map: TGameMap = { id: p.id, name: p.name, width: p.width, height: p.height, tileSize: TILE, tiles: parsed.data.noImage ? [] : tiles, ...GRID, bands: bandsOf(id) ?? BANDS };
    // A deckplan of the same size onto a map whose image was removed is its new image: the zones, tokens, grid and
    // bands stay (issue #1). Any other one starts a new map.
    const bare = store.state(id)!.map;
    const reimage = !parsed.data.fresh && !parsed.data.noImage && bare !== null && bare.tiles.length === 0 && bare.width === p.width && bare.height === p.height;
    // A shelf with no room refuses before anything is published (the staged deck:shelve below would too).
    if ((parsed.data.shelve || (parsed.data.add && bare)) && store.state(id)!.decks.length >= CAP.decks) return reply.code(409).send({ code: "TOO_MANY_DECKS" });
    const { add, setup, shelve, force } = parsed.data;
    let facts: Fact[];
    try {
      facts = deckFacts(store.state(id)!, reimage ? { t: "map:tiles", tiles, name: p.name } : { t: "map:set", map }, { add, setup, shelve, force }, randomUUID, Date.now());
    } catch (err) {
      // Refused: nothing is stored and the upload stays, so a fixed file can be committed again.
      if (err instanceof IntentError) return reply.code(422).send({ code: err.code });
      if (err instanceof ZodError) return reply.code(400).send({ code: "INVALID" });
      throw err;
    }
    // One write: a write that fails leaves the upload in place, so COMMIT can be tried again.
    store.appendAll(id, facts, null);
    app.telemetry.track("map_uploaded", store.ownerOf(id) ?? id);
    if (parsed.data.noImage) drop(id, p);
    pending.delete(id);
    return { mapId: reimage ? bare.id : map.id };
  });

  // REMOVE IMAGE (issue #1): the deckplan's image goes, the map stays, its zones and tokens waiting for an image of
  // the same size. Locked like an upload while a session is live. The tiles' files stay for the replay, as a
  // replaced map's do.
  app.delete<{ Params: { id: string; mapId: string } }>("/api/rooms/:id/maps/:mapId/tiles", async (req, reply) => {
    const id = owned(req, reply);
    if (!id) return reply;
    const map = store.state(id)!.map;
    if (!map || map.id !== req.params.mapId) return notFound(reply);
    const parsed = Commit.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ code: "INVALID" });
    if (locked(id, parsed.data.force)) return reply.code(409).send({ code: "GEOMETRY_LOCKED" });
    if (map.tiles.length) store.append(id, { t: "map:tiles", tiles: [], name: map.name }, null);
    return reply.code(204).send();
  });

  // Stored files by their unguessable name (§10.9): tiles, sounds and a mail's files, never sniffed as anything else,
  // never a document, cached for good; a mail's (`.mail.`) never kept, since RECALL takes it back (issue #12).
  app.get<{ Params: { room: string; file: string } }>("/uploads/:room/:file", async (req, reply) => {
    const { room, file } = req.params;
    if (!UUID.test(room) || !FILE.test(file)) return notFound(reply);
    const body = await readFile(path.join(files.folder(room), file)).catch(() => null);
    if (!body) return notFound(reply);
    const ext = file.split(".").pop()!;
    if (DOWNLOAD.has(ext)) reply.header("content-disposition", "attachment");
    return reply
      .header("content-type", SERVED_AS[ext]!)
      .header("content-security-policy", "default-src 'none'; sandbox")
      .header("cache-control", file.includes(".mail.") ? "private, no-store" : "public, max-age=31536000, immutable")
      .send(body);
  });
}
