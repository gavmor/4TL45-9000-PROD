import { LIMITS, type TSetup } from "@4tl45/shared";
import { send } from "../api.js";

// MAP-01 in the browser: the image is decoded here and re-encoded as PNG with a canvas, slice by 256 px slice, so
// nothing of the original file (its metadata included) leaves this page. The server checks each slice and publishes
// the deckplan once every one is in. SVG, and anything a canvas can't decode, is refused before anything is sent.

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_SIDE = LIMITS.mapSide;
const TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/**
 * Why a file was refused here: a type the map can't use, too big (its size known once decoded), or a shared file
 * (MAP-12, PRD #83) that isn't one, is too big, was written by a newer version, or doesn't hold together.
 */
export type Refusal = { kind: "type"; svg: boolean } | { kind: "size"; width: number | null; height: number | null } | { kind: "file" } | { kind: "big" } | { kind: "newer" } | { kind: "damaged" };
export class Refused extends Error {
  constructor(readonly why: Refusal) {
    super(why.kind);
  }
}

/** The server's refusal: its code, and for a full room what it holds and may hold (PRD #71). */
export type Failure = { code: string; usedBytes?: number; limitBytes?: number };

export interface Progress {
  done: number;
  total: number;
}

/**
 * Uploads `file` as the room's deckplan: null once it is live, else the server's refusal. An import's `setup` and
 * `add` (the deck in view to the shelf first) go in the commit, one write with it (audit A01). CANCEL (`signal`) is
 * heard at every step until `committing`, called just before the commit, after which nothing can stop it (audit A02).
 */
export async function uploadDeckplan(roomId: string, file: File, opts: { force: boolean; fresh?: boolean; shelve?: boolean; noImage?: boolean; add?: boolean; setup?: TSetup; signal: AbortSignal; progress: (p: Progress) => void; committing?: () => void }): Promise<Failure | null> {
  if (!TYPES.includes(file.type)) throw new Refused({ kind: "type", svg: file.type === "image/svg+xml" || /\.svg$/i.test(file.name) });
  // An import's PNG is this app's own export: its size says nothing about the picture it came from.
  if (!opts.fresh && file.size > MAX_BYTES) throw new Refused({ kind: "size", width: null, height: null });
  opts.signal.throwIfAborted();
  const image = await createImageBitmap(file).catch(() => {
    throw new Refused({ kind: "type", svg: false });
  });
  try {
    const { width, height } = image;
    if (width > MAX_SIDE || height > MAX_SIDE) throw new Refused({ kind: "size", width, height });
    opts.signal.throwIfAborted();
    const base = `/api/rooms/${roomId}/maps`;
    const opened = await send<{ mapId: string; cols: number; rows: number; tileSize: number; code?: string }>("POST", base, { name: file.name.slice(0, 60), width, height });
    opts.signal.throwIfAborted();
    if (opened.status !== 201) return { code: opened.data.code ?? "SERVER_ERROR" };
    const { mapId, cols, rows, tileSize } = opened.data;
    // A deck with no image (MAP-11) is its size alone: no slice goes.
    const total = opts.noImage ? 0 : cols * rows;
    // Four slices on their way at a time. The first refusal stops the rest; so does CANCEL (the caller's signal).
    const stop = new AbortController();
    opts.signal.addEventListener("abort", () => stop.abort());
    let [next, sent, refused] = [0, 0, null as Failure | null];
    const sender = async () => {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d")!;
      while (refused === null && next < total) {
        const i = next++;
        const [col, row] = [i % cols, Math.floor(i / cols)];
        const [w, h] = [Math.min(tileSize, width - col * tileSize), Math.min(tileSize, height - row * tileSize)];
        // Setting the size clears the canvas, so an edge slice carries nothing of the last one.
        [canvas.width, canvas.height] = [w, h];
        ctx.drawImage(image, col * tileSize, row * tileSize, w, h, 0, 0, w, h);
        const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
        try {
          const res = await fetch(`${base}/${mapId}/tiles/${col}/${row}`, { method: "PUT", headers: { "content-type": "image/png" }, body: png, signal: stop.signal });
          if (res.status !== 204) {
            // Read first, then keep the first refusal: `refused ??= await …` would check before the await and assign
            // after it, so a slice whose body read the abort below cut short overwrote the real refusal.
            const body = (await res.json().catch(() => ({}))) as Partial<Failure>;
            refused ??= { code: "SERVER_ERROR", ...body };
            stop.abort();
          } else opts.progress({ done: ++sent, total });
        } catch (err) {
          // Stopped by another slice's refusal: that refusal is the answer. A cancel or a dropped link goes up.
          if (refused === null) throw err;
        }
      }
    };
    await Promise.all(Array.from({ length: 4 }, sender));
    if (refused) return refused;
    opts.signal.throwIfAborted();
    opts.committing?.();
    const done = await send<{ code?: string }>("POST", `${base}/${mapId}/commit`, { ...(opts.force && { force: true }), ...(opts.fresh && { fresh: true }), ...(opts.shelve && { shelve: true }), ...(opts.noImage && { noImage: true }), ...(opts.add && { add: true }), ...(opts.setup && { setup: opts.setup }) });
    return done.status === 200 ? null : { code: done.data.code ?? "SERVER_ERROR" };
  } finally {
    image.close();
  }
}

/** REMOVE IMAGE (issue #1): the map keeps its zones, tokens, grid and bands. Null once done, else the refusal's code. */
export async function removeImage(roomId: string, mapId: string, force: boolean): Promise<string | null> {
  const r = await send<{ code?: string }>("DELETE", `/api/rooms/${roomId}/maps/${mapId}/tiles`, force ? { force: true } : {});
  return r.status === 204 ? null : (r.data.code ?? "SERVER_ERROR");
}
