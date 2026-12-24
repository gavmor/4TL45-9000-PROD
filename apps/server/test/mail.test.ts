import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { io as connect, type Socket } from "socket.io-client";
import { LIMITS, type RoomEvent } from "@4tl45/shared";
import { attachmentType } from "../src/mail.js";
import { openDb } from "../src/db.js";
import { buildServer } from "../src/http.js";

// Issue #12 (COM-06…08) against the real server: a mail's files, a PNG, a PDF or UTF-8 text by their bytes, at most
// 2 MB, in the room's quota, a PDF or text served only as a download; the mail itself reaches its recipient's sockets
// alone, and RECALL takes its files off the disk.

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

/** A 1×1 PNG's signature and header, as pngSize reads them. */
const png = (side = 1) => {
  const b = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(side, 16);
  b.writeUInt32BE(side, 20);
  return b;
};
const PDF = Buffer.from("%PDF-1.7\nSECRET MANIFEST", "ascii");

async function setup(roomQuota?: number) {
  const dir = mkdtempSync(path.join(tmpdir(), "atl45-mail-"));
  const app = await buildServer({ db: openDb(":memory:"), uploadDir: dir, roomQuota, auth: { secret: "s", publicBaseUrl: "http://localhost" } });
  cleanup.push(() => app.close());
  const warden = async () => String((await app.inject("/api/auth/me")).headers["set-cookie"]).split(";")[0]!;
  const cookie = await warden();
  const room = (await app.inject({ method: "POST", url: "/api/rooms", headers: { cookie }, payload: { name: "MAIL ROOM", mode: "oneshot" } })).json() as { id: string; code: string };
  const upload = (body: Buffer, as = cookie) =>
    app.inject({ method: "POST", url: `/api/rooms/${room.id}/mail-files`, headers: { cookie: as, "content-type": "application/octet-stream" }, payload: body });
  return { app, dir, cookie, warden, room, upload };
}

function client(url: string, headers?: Record<string, string>) {
  const socket: Socket = connect(url, { transports: ["websocket"], forceNew: true, reconnection: false, extraHeaders: headers });
  cleanup.push(() => socket.disconnect());
  const wire: string[] = [];
  socket.on("room:event", (e: RoomEvent) => wire.push(JSON.stringify(e)));
  socket.on("state:full-sync", (s: unknown) => wire.push(JSON.stringify(s)));
  const joined = { seatId: "" };
  socket.on("room:joined", (j: { seatId: string }) => (joined.seatId = j.seatId));
  const emit = (name: string, payload?: unknown) => new Promise<{ ok: boolean; code?: string; id?: string }>((res) => socket.emit(name, payload, res));
  return { wire, emit, joined };
}
const until = async (check: () => boolean) => {
  for (let i = 0; i < 300 && !check(); i += 1) await new Promise((r) => setTimeout(r, 10));
  expect(check()).toBe(true);
};

describe("mail files (issue #12)", () => {
  it("knows a PNG, a PDF and text by their bytes; a picture past 2048 px, a binary or a page's script is no attachment", () => {
    expect([png(), png(2048), PDF, Buffer.from("Ship's log, día 3", "utf8")].map(attachmentType)).toEqual(["png", "png", "pdf", "txt"]);
    expect(attachmentType(png(2049))).toBe("too-big");
    expect(attachmentType(Buffer.from([0x00, 0x01, 0x02]))).toBeNull();
    expect(attachmentType(Buffer.from([0xc3, 0x28]))).toBeNull();
  });

  it("stores an upload under a random name; a PDF or text is served only as a download; the wrong type, size or room is refused", async () => {
    const { app, dir, room, upload, warden } = await setup();
    const res = await upload(PDF);
    expect(res.statusCode).toBe(201);
    const { url, bytes, kind } = res.json() as { url: string; bytes: number; kind: string };
    expect({ bytes, kind }).toEqual({ bytes: PDF.length, kind: "file" });
    expect(url).toMatch(new RegExp(`^/uploads/${room.id}/[0-9a-f-]{36}\\.mail\\.pdf$`));
    const served = await app.inject(url);
    // Never kept in a cache: RECALL takes it back (leak audit).
    expect(served.headers).toMatchObject({ "content-type": "application/pdf", "content-disposition": "attachment", "content-security-policy": "default-src 'none'; sandbox", "cache-control": "private, no-store" });
    expect((await upload(png())).json()).toMatchObject({ kind: "image" });
    expect((await app.inject(`/uploads/${room.id}/${readdirSync(path.join(dir, room.id)).find((f) => f.endsWith(".png"))}`)).headers["content-disposition"]).toBeUndefined();

    expect((await upload(Buffer.from([0, 1, 2]))).json()).toEqual({ code: "BAD_TYPE" });
    expect((await upload(png(4096))).json()).toEqual({ code: "BAD_SIZE" });
    expect((await upload(Buffer.concat([PDF, Buffer.alloc(LIMITS.mail.fileBytes)]))).statusCode).toBe(413);
    expect((await upload(PDF, await warden())).statusCode).toBe(404);
    expect(readdirSync(path.join(dir, room.id))).toHaveLength(2);
  });

  it("a full room refuses with ROOM_STORAGE_FULL", async () => {
    const { upload } = await setup(8 * 1024);
    expect((await upload(PDF)).statusCode).toBe(201);
    expect((await upload(PDF)).statusCode).toBe(201);
    expect((await upload(PDF)).json()).toMatchObject({ code: "ROOM_STORAGE_FULL" });
  });

  it("a mail reaches only its recipient's sockets; RECALL takes it back and its files off the disk", async () => {
    const { app, dir, cookie, room, upload } = await setup();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const w = client(base, { cookie });
    const [p1, p2] = [client(base), client(base)];
    expect(await w.emit("room:join", { as: "warden", roomId: room.id })).toMatchObject({ ok: true });
    await p1.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" });
    await p2.emit("room:join", { as: "player", code: room.code, displayName: "KAI" });
    await until(() => p1.joined.seatId !== "" && p2.joined.seatId !== "");
    const c1 = (await w.emit("character:create", { name: "Ellen", seatId: p1.joined.seatId })).id!;
    await w.emit("character:create", { name: "Dallas", seatId: p2.joined.seatId });
    await w.emit("character:status", { characterId: c1, status: "active" });
    const { url } = (await upload(PDF)).json() as { url: string };

    const sent = await w.emit("comms:mail-send", { to: [c1], from: "WEYLAND", subject: "SPECIAL ORDER 937", body: "CREW EXPENDABLE", attachments: [{ kind: "file", name: "orders.pdf", url, bytes: PDF.length }] });
    expect(sent).toMatchObject({ ok: true });
    await until(() => p1.wire.some((x) => x.includes("SPECIAL ORDER 937")));
    await new Promise((r) => setTimeout(r, 100));
    expect(p2.wire.join()).not.toMatch(/SPECIAL ORDER|CREW EXPENDABLE|orders\.pdf|WEYLAND/);
    expect(p2.wire.join()).not.toContain(url);
    expect(await p2.emit("comms:mail-send", { to: [c1], subject: "FAKE" })).toEqual({ ok: false, code: "FORBIDDEN" });

    expect(await w.emit("comms:mail-recall", { mailId: sent.id })).toEqual({ ok: true });
    await until(() => p1.wire.some((x) => x.includes("mail:recalled")));
    expect(existsSync(path.join(dir, room.id, url.split("/").pop()!))).toBe(false);
    expect((await app.inject(url)).statusCode).toBe(404);

    // A file two mails name (only a hand-made intent does that) stays until the last one goes.
    const shared = ((await upload(PDF)).json() as { url: string }).url;
    const twice = { kind: "file", name: "x.pdf", url: shared, bytes: PDF.length };
    const [a, b] = [await w.emit("comms:mail-send", { to: [c1], subject: "A", attachments: [twice] }), await w.emit("comms:mail-send", { to: [c1], subject: "B", attachments: [twice] })];
    expect(await w.emit("comms:mail-recall", { mailId: a.id })).toEqual({ ok: true });
    await new Promise((r) => setTimeout(r, 100));
    expect((await app.inject(shared)).statusCode).toBe(200);
    expect(await w.emit("comms:mail-recall", { mailId: b.id })).toEqual({ ok: true });
    await until(() => !existsSync(path.join(dir, room.id, shared.split("/").pop()!)));
  });
});
