import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { CAP, cleanText, LIMITS, type TTrack } from "@4tl45/shared";
import { invalid } from "./limits.js";
import type { Owned } from "./rooms-api.js";
import type { RoomStore } from "./rooms.js";
import type { RoomFiles } from "./storage.js";

// AUD-03 (PRD §8.9, §10.9): the Warden's sounds. The file is the request's body, as a deckplan's tiles are (no
// multipart parser to add): MP3 or OGG by its first bytes, whatever its Content-Type says, at most 8 MB, stored under a
// random name in the room's upload folder (which goes with the room, maps.ts) and served from /uploads like a tile.
// Its name and kind ride in the query. The list is the Warden's (`track:added`); a player gets a sound's url only when
// the Warden plays it (audio-intents.ts).

export const MAX_TRACK_BYTES = LIMITS.trackBytes;
const OGG = Buffer.from("OggS", "ascii");
const ID3 = Buffer.from("ID3", "ascii");

/** "ogg", "mp3" or null, from the bytes: an Ogg page, or an MP3 with an ID3 tag or an MPEG audio frame sync. */
export function audioType(buf: Buffer): "ogg" | "mp3" | null {
  if (buf.length < 4) return null;
  if (buf.subarray(0, 4).equals(OGG)) return "ogg";
  if (buf.subarray(0, 3).equals(ID3) || (buf[0] === 0xff && (buf[1]! & 0xe0) === 0xe0)) return "mp3";
  return null;
}

const Query = z
  .object({
    name: cleanText(1, 60),
    kind: z.enum(["bed", "sting"])
  })
  .strict();


export function audioRoutes(app: FastifyInstance, store: RoomStore, owned: Owned, files: RoomFiles): void {
  // The types a browser gives these files; the body is checked by its bytes all the same.
  for (const type of ["audio/mpeg", "audio/mp3", "audio/ogg", "application/ogg", "application/octet-stream"]) {
    app.addContentTypeParser(type, { parseAs: "buffer" }, (_req, body, done) => done(null, body));
  }

  app.post<{ Params: { id: string } }>("/api/rooms/:id/audio", { bodyLimit: MAX_TRACK_BYTES, config: { stores: true } }, async (req, reply) => {
    const id = owned(req, reply);
    if (!id) return reply;
    const parsed = Query.safeParse(req.query);
    if (!parsed.success) return invalid(reply, parsed.error);
    const type = Buffer.isBuffer(req.body) ? audioType(req.body) : null;
    if (!type) return reply.code(415).send({ code: "BAD_TYPE" });
    // Every Warden sync carries the list whole, so a room keeps a bounded number.
    if (store.state(id)!.tracks.length >= CAP.tracks) return reply.code(409).send({ code: "TOO_MANY_TRACKS" });
    const file = `${randomUUID()}.${type}`;
    if (!files.write(id, file, req.body as Buffer)) return reply.code(409).send(files.full(id));
    const track: TTrack = { id: randomUUID(), name: parsed.data.name, kind: parsed.data.kind, url: `/uploads/${id}/${file}`, bytes: (req.body as Buffer).length };
    store.append(id, { t: "track:added", track }, null);
    app.telemetry.track("audio_uploaded", store.ownerOf(id) ?? id, { kind: track.kind });
    return reply.code(201).send({ trackId: track.id });
  });
}
