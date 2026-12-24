import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { io as connect, type Socket } from "socket.io-client";
import type { RoomEvent } from "@4tl45/shared";
import { MAX_TRACK_BYTES, audioType } from "../src/audio.js";
import { openDb } from "../src/db.js";
import { buildServer } from "../src/http.js";

// AUD-03 against the real server: the Warden's uploads, MP3 or OGG by their bytes and at most 8 MB, stored under a
// random name with the room's files, served as audio; their list the Warden's, a sound's url a player's only once it
// plays.

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

const OGG = Buffer.concat([Buffer.from("OggS", "ascii"), Buffer.alloc(60)]);
const MP3_ID3 = Buffer.concat([Buffer.from("ID3", "ascii"), Buffer.alloc(60)]);
const MP3_FRAME = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x64]), Buffer.alloc(60)]);

async function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), "atl45-audio-"));
  const app = await buildServer({ db: openDb(":memory:"), uploadDir: dir, auth: { secret: "s", publicBaseUrl: "http://localhost" } });
  cleanup.push(() => app.close());
  const warden = async () => String((await app.inject("/api/auth/me")).headers["set-cookie"]).split(";")[0]!;
  const cookie = await warden();
  const room = (await app.inject({ method: "POST", url: "/api/rooms", headers: { cookie }, payload: { name: "LOUD ROOM", mode: "oneshot" } })).json() as { id: string; code: string };
  const upload = (body: Buffer, query = "name=VENT_SCRAPE.MP3&kind=sting", type = "audio/mpeg", as = cookie) =>
    app.inject({ method: "POST", url: `/api/rooms/${room.id}/audio?${query}`, headers: { cookie: as, "content-type": type }, payload: body });
  return { app, dir, cookie, warden, room, upload };
}

function client(url: string, headers?: Record<string, string>) {
  const socket: Socket = connect(url, { transports: ["websocket"], forceNew: true, reconnection: false, extraHeaders: headers });
  cleanup.push(() => socket.disconnect());
  const wire: string[] = [];
  socket.on("room:event", (e: RoomEvent) => wire.push(JSON.stringify(e)));
  socket.on("state:full-sync", (s: unknown) => wire.push(JSON.stringify(s)));
  const emit = (name: string, payload?: unknown) => new Promise<{ ok: boolean; code?: string }>((res) => socket.emit(name, payload, res));
  return { wire, emit };
}
const until = async (check: () => boolean) => {
  for (let i = 0; i < 300 && !check(); i += 1) await new Promise((r) => setTimeout(r, 10));
  expect(check()).toBe(true);
};

describe("sound uploads (AUD-03)", () => {
  it("knows MP3 and OGG by their bytes, never by the name or the type", () => {
    expect([OGG, MP3_ID3, MP3_FRAME].map(audioType)).toEqual(["ogg", "mp3", "mp3"]);
    expect(audioType(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
    expect(audioType(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
  });

  it("stores an upload under a random name and serves it as audio; a wrong type, an oversized file, a bad kind or a stranger is refused", async () => {
    const { app, dir, room, upload, warden } = await setup();
    const res = await upload(OGG, "name=DRONE_LOW.OGG&kind=bed", "audio/ogg");
    expect(res.statusCode).toBe(201);
    const files = readdirSync(path.join(dir, room.id));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f-]{36}\.ogg$/);
    const served = await app.inject(`/uploads/${room.id}/${files[0]}`);
    expect(served.headers).toMatchObject({ "content-type": "audio/ogg", "content-security-policy": "default-src 'none'; sandbox" });
    expect(served.rawPayload.equals(OGG)).toBe(true);

    // AUD-03's acceptance: a wrong type and an oversized file never land.
    expect((await upload(Buffer.from("<svg onload=alert(1)>"), undefined, "audio/mpeg")).json()).toEqual({ code: "BAD_TYPE" });
    expect((await upload(Buffer.concat([MP3_ID3, Buffer.alloc(MAX_TRACK_BYTES)]))).statusCode).toBe(413);
    expect((await upload(MP3_FRAME, "name=X&kind=loop")).statusCode).toBe(400);
    expect((await upload(MP3_FRAME, "kind=sting")).statusCode).toBe(400);
    expect((await upload(MP3_FRAME, undefined, "audio/mpeg", await warden())).statusCode).toBe(404);
    expect(readdirSync(path.join(dir, room.id))).toHaveLength(1);
  });

  it("forty a room; the files go with the room", async () => {
    const { app, dir, cookie, room, upload } = await setup();
    for (let i = 0; i < 40; i++) expect((await upload(MP3_FRAME, `name=S${i}&kind=sting`)).statusCode).toBe(201);
    expect((await upload(MP3_FRAME)).json()).toEqual({ code: "TOO_MANY_TRACKS" });
    expect((await app.inject({ method: "DELETE", url: `/api/rooms/${room.id}`, headers: { cookie } })).statusCode).toBe(200);
    expect(existsSync(path.join(dir, room.id))).toBe(false);
  });

  it("the list is the Warden's; a played upload reaches the players as its url alone", async () => {
    const { app, cookie, room, upload } = await setup();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const w = client(url, { cookie });
    const p = client(url);
    expect(await w.emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: true });
    expect(await p.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" })).toEqual({ ok: true });
    const { trackId } = (await upload(OGG, "name=ALIEN_HIVE_DRONE.OGG&kind=bed", "audio/ogg")).json() as { trackId: string };
    await until(() => w.wire.some((x) => x.includes("ALIEN_HIVE_DRONE")));

    expect(await w.emit("audio:bed", { trackId })).toMatchObject({ ok: true });
    await until(() => p.wire.some((x) => x.includes('"audio:bed"')));
    expect(p.wire.join()).toContain("/uploads/");
    expect(p.wire.join()).not.toContain("ALIEN_HIVE_DRONE");
    expect(await p.emit("audio:sting", { trackId: "klaxon" })).toEqual({ ok: false, code: "FORBIDDEN" });
  });
});
