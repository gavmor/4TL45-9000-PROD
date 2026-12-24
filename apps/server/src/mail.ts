import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { LIMITS } from "@4tl45/shared";
import { pngSize } from "./maps.js";
import type { Owned } from "./rooms-api.js";
import type { RoomStore } from "./rooms.js";
import type { RoomFiles } from "./storage.js";

// Issue #12 (COM-06): a mail's attachments, uploaded by the Warden before the mail is sent (`comms:mail-send` names them
// by url). The file is the request's body, as a sound's is (audio.ts): a PNG (the Warden's browser re-encodes every
// picture, so no EXIF arrives), a PDF or UTF-8 text, judged by its bytes alone, at most 2 MB, counted in the room's quota.
// Served from /uploads like a tile; a PDF or a text only as a download (maps.ts). A recalled mail's files go with it.
// shortcut: a file uploaded for a mail never sent stays until the room goes (in its quota); sweep unreferenced files if that bites.

const MAIL = LIMITS.mail;
const PDF = Buffer.from("%PDF-", "ascii");

/** What an attachment's bytes are: a PNG within 2048 px a side, a PDF, plain UTF-8 text, or nothing we take. */
export function attachmentType(buf: Buffer): "png" | "pdf" | "txt" | "too-big" | null {
  const png = pngSize(buf);
  if (png) return png.width > MAIL.imageSide || png.height > MAIL.imageSide ? "too-big" : "png";
  if (buf.subarray(0, PDF.length).equals(PDF)) return "pdf";
  if (buf.includes(0)) return null;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf);
    return "txt";
  } catch {
    return null;
  }
}

export function mailRoutes(app: FastifyInstance, store: RoomStore, owned: Owned, files: RoomFiles): void {
  // octet-stream is audio.ts's already; these are the other types a browser may give the file.
  for (const type of ["application/pdf", "text/plain"]) app.addContentTypeParser(type, { parseAs: "buffer" }, (_req, body, done) => done(null, body));

  app.post<{ Params: { id: string } }>("/api/rooms/:id/mail-files", { bodyLimit: MAIL.fileBytes, config: { stores: true } }, async (req, reply) => {
    const id = owned(req, reply);
    if (!id) return reply;
    const type = Buffer.isBuffer(req.body) && req.body.length ? attachmentType(req.body) : null;
    if (type === "too-big") return reply.code(422).send({ code: "BAD_SIZE" });
    if (!type) return reply.code(415).send({ code: "BAD_TYPE" });
    // `.mail.` marks it a mail's own: the only uploads an attachment may name, and so the only ones RECALL deletes.
    const file = `${randomUUID()}.mail.${type}`;
    if (!files.write(id, file, req.body as Buffer)) return reply.code(409).send(files.full(id));
    return reply.code(201).send({ url: `/uploads/${id}/${file}`, bytes: (req.body as Buffer).length, kind: type === "png" ? "image" : "file" });
  });

  // RECALL (COM-08) takes the files too: a player who kept a link finds nothing there. Best effort, as cleanup in a listener is.
  store.onEvent((roomId, event, before) => {
    if (event.fact.t !== "mail:recalled") return;
    const { mailId } = event.fact;
    // A file another mail or a clue card still names stays (SEND CLUE AS MAIL shares the card's picture, PUZ-06).
    const kept = new Set([
      ...before.mails.filter((m) => m.id !== mailId).flatMap((m) => m.attachments.map((a) => a.url)),
      ...[...before.puzzles, ...before.puzzleRuns].flatMap((p) => (p.clue?.image ? [p.clue.image.url] : []))
    ]);
    for (const a of before.mails.find((m) => m.id === mailId)?.attachments ?? []) if (!kept.has(a.url)) files.remove(roomId, a.url.split("/").pop()!);
  });
}
