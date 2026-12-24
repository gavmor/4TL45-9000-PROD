import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { io as connect, type Socket } from "socket.io-client";
import type { RoomEvent, TGameMap } from "@4tl45/shared";
import { type LoadedPack, loadPack } from "../src/content.js";
import { openDb } from "../src/db.js";
import { buildServer } from "../src/http.js";
import { pngSize } from "../src/maps.js";
import { RoomStore } from "../src/rooms.js";
import { RoomFiles } from "../src/storage.js";

// A folder that won't delete (a lock on Windows, a permission), switched on by the test that needs one.
const locked = vi.hoisted(() => ({ on: false }));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return {
    ...fs,
    rmSync: (...args: Parameters<typeof fs.rmSync>) => {
      if (locked.on) throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
      return fs.rmSync(...args);
    }
  };
});

// MAP-01 over REST: a deckplan as PNG tiles the server sniffs and measures, stored under random names, live as one
// `map:set` once complete; players get none of its tile URLs until a zone is revealed (MAP-05).

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

/** A PNG header with the dimensions the server reads (it never decodes the pixels; the browser made them). */
function png(width: number, height: number, padding = 0): Buffer {
  const buf = Buffer.alloc(33 + padding);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

async function setup(content?: LoadedPack, roomQuota?: number) {
  const dir = mkdtempSync(path.join(tmpdir(), "atl45-uploads-"));
  const db = openDb(":memory:");
  const app = await buildServer({ db, content, uploadDir: dir, roomQuota, auth: { secret: "s", publicBaseUrl: "http://localhost" } });
  cleanup.push(() => app.close());
  const warden = async () => String((await app.inject("/api/auth/me")).headers["set-cookie"]).split(";")[0]!;
  const cookie = await warden();
  const room = (await app.inject({ method: "POST", url: "/api/rooms", headers: { cookie }, payload: { name: "MV KESTREL DRIFT", mode: "oneshot" } })).json() as { id: string; code: string };
  const base = `/api/rooms/${room.id}/maps`;
  const newMap = (payload: object, as = cookie) => app.inject({ method: "POST", url: base, headers: { cookie: as }, payload });
  const tile = (mapId: string, col: number | string, row: number, body: Buffer | string, type = "image/png", as = cookie) =>
    app.inject({ method: "PUT", url: `${base}/${mapId}/tiles/${col}/${row}`, headers: { cookie: as, "content-type": type }, payload: body });
  const commit = (mapId: string, payload: object = {}) => app.inject({ method: "POST", url: `${base}/${mapId}/commit`, headers: { cookie }, payload });
  return { app, db, dir, cookie, warden, room, newMap, tile, commit };
}

/** A socket that records the room's events as they reach it (the wire, and each map:set). */
function client(url: string, headers?: Record<string, string>) {
  const socket: Socket = connect(url, { transports: ["websocket"], forceNew: true, reconnection: false, extraHeaders: headers });
  cleanup.push(() => socket.disconnect());
  const got = { maps: [] as TGameMap[], wire: [] as string[] };
  socket.on("room:event", (e: RoomEvent) => {
    got.wire.push(JSON.stringify(e));
    if (e.fact.t === "map:set") got.maps.push(e.fact.map);
  });
  const emit = (name: string, payload?: unknown) => new Promise<{ ok: boolean; code?: string; id?: string }>((res) => socket.emit(name, payload, res));
  return { got, emit, socket };
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 300 && !check(); i += 1) await new Promise((r) => setTimeout(r, 10));
  expect(check()).toBe(true);
};

describe("deckplan upload (MAP-01)", () => {
  it("takes each tile as a PNG of its exact slice, under a random name, and publishes the map once it is complete", async () => {
    const { app, dir, room, newMap, tile, commit } = await setup();
    const made = await newMap({ name: " Deck A ", width: 300, height: 256 });
    expect(made.statusCode).toBe(201);
    const { mapId } = made.json() as { mapId: string };
    expect(made.json()).toEqual({ mapId, cols: 2, rows: 1, tileSize: 256 });

    expect((await tile(mapId, 0, 0, png(256, 256))).statusCode).toBe(204);
    expect((await commit(mapId)).json()).toEqual({ code: "MISSING_TILES", missing: 1 });
    // The right edge is what is left of the image: 300 − 256 = 44 px.
    expect((await tile(mapId, 1, 0, png(44, 256))).statusCode).toBe(204);
    expect((await commit(mapId)).json()).toEqual({ mapId });

    const files = readdirSync(path.join(dir, room.id));
    expect(files).toHaveLength(2);
    expect(files.every((f) => /^[0-9a-f-]{36}\.png$/.test(f))).toBe(true);
    // Served by its unguessable name, as an image and never as a document.
    const res = await app.inject(`/uploads/${room.id}/${files[0]}`);
    expect(res.statusCode).toBe(200);
    expect(res.headers).toMatchObject({ "content-type": "image/png", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" });
    expect(pngSize(res.rawPayload)).not.toBeNull();
    // The map is gone from the uploads in progress: committing it again finds nothing.
    expect((await commit(mapId)).statusCode).toBe(404);
  });

  it("refuses an SVG, a wrong size, an oversized tile, a tile outside the map and another Warden", async () => {
    const { app, room, warden, newMap, tile } = await setup();
    const { mapId } = (await newMap({ name: "Deck A", width: 512, height: 300 })).json() as { mapId: string };
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    expect((await tile(mapId, 0, 0, svg)).json()).toEqual({ code: "BAD_TYPE" });
    expect((await tile(mapId, 0, 0, svg, "image/svg+xml")).statusCode).toBe(415);
    expect((await tile(mapId, 0, 0, png(256, 255))).json()).toEqual({ code: "BAD_SIZE" });
    expect((await tile(mapId, 1, 1, png(256, 256))).json()).toEqual({ code: "BAD_SIZE" });
    expect((await tile(mapId, 0, 0, png(256, 256, 600 * 1024))).statusCode).toBe(413);
    for (const [col, row] of [[2, 0], [0, 2], ["-1", 0], ["1.5", 0]] as const) expect((await tile(mapId, col, row, png(256, 256))).statusCode).toBe(404);
    expect((await tile("not-this-map", 0, 0, png(256, 256))).statusCode).toBe(404);

    const stranger = await warden();
    expect((await newMap({ name: "Mine", width: 256, height: 256 }, stranger)).statusCode).toBe(404);
    expect((await tile(mapId, 0, 0, png(256, 256), "image/png", stranger)).statusCode).toBe(404);
    for (const bad of [{ name: "", width: 256, height: 256 }, { name: "X", width: 8193, height: 256 }, { name: "X", width: 256, height: 0 }, { name: "X", width: 256, height: 256, url: "/x" }]) {
      expect((await newMap(bad)).statusCode).toBe(400);
    }
    // Only a room's UUID and a stored file's name ever build a path.
    for (const url of [`/uploads/${room.id}/..%2F..%2F4tl45.db`, "/uploads/not-a-room/x.png", `/uploads/${room.id}/00000000-0000-0000-0000-000000000000.png`]) {
      expect((await app.inject(url)).statusCode).toBe(404);
    }
  });

  it("a commit whose write fails keeps the upload, so COMMIT can be tried again", async () => {
    const { newMap, tile, commit } = await setup();
    const { mapId } = (await newMap({ name: "Deck A", width: 256, height: 256 })).json() as { mapId: string };
    await tile(mapId, 0, 0, png(256, 256));
    const write = vi.spyOn(RoomStore.prototype, "appendAll").mockImplementationOnce(() => {
      throw new Error("SQLITE_FULL");
    });
    expect((await commit(mapId)).statusCode).toBe(500);
    write.mockRestore();
    expect((await commit(mapId)).json()).toEqual({ mapId });
  });

  it("a room whose folder won't delete still goes: the request succeeds and its terminals are told", async () => {
    const { app, cookie, room, newMap, tile } = await setup();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const socket: Socket = connect(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}`, { transports: ["websocket"], forceNew: true, reconnection: false });
    cleanup.push(() => socket.disconnect());
    let kicked: unknown = null;
    socket.on("room:kicked", (k: unknown) => (kicked = k));
    expect(await new Promise((res) => socket.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" }, res))).toEqual({ ok: true });
    const { mapId } = (await newMap({ name: "Deck A", width: 256, height: 256 })).json() as { mapId: string };
    await tile(mapId, 0, 0, png(256, 256));
    locked.on = true;
    try {
      expect((await app.inject({ method: "DELETE", url: `/api/rooms/${room.id}`, headers: { cookie } })).statusCode).toBe(200);
    } finally {
      locked.on = false;
    }
    for (let i = 0; i < 300 && kicked === null; i += 1) await new Promise((r) => setTimeout(r, 10));
    expect(kicked).toEqual({ reason: "ROOM_DELETED" });
  });

  it("reaches the Warden with its tiles and a player with none; a live session locks it unless forced; a deleted room takes its files", async () => {
    const { app, dir, cookie, room, newMap, tile, commit } = await setup();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const w = client(url, { cookie });
    const p = client(url);
    expect(await w.emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: true });
    expect(await p.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" })).toEqual({ ok: true });

    const upload = async () => {
      const { mapId } = (await newMap({ name: "Deck A", width: 256, height: 256 })).json() as { mapId: string };
      await tile(mapId, 0, 0, png(256, 256));
      return mapId;
    };
    await commit(await upload());
    await until(() => w.got.maps.length === 1 && p.got.maps.length === 1);
    expect(w.got.maps[0]!.tiles).toHaveLength(1);
    // Nor its name, until a room of it is revealed (OQ-30).
    expect(p.got.maps[0]).toMatchObject({ name: "", tiles: [] });
    expect(p.got.wire.join()).not.toContain("/uploads/");

    expect(await w.emit("session:start")).toEqual({ ok: true });
    const locked = await upload();
    expect((await commit(locked)).json()).toEqual({ code: "GEOMETRY_LOCKED" });
    expect((await commit(locked, { force: true })).json()).toEqual({ mapId: locked });

    expect(existsSync(path.join(dir, room.id))).toBe(true);
    expect((await app.inject({ method: "DELETE", url: `/api/rooms/${room.id}`, headers: { cookie } })).statusCode).toBe(200);
    expect(existsSync(path.join(dir, room.id))).toBe(false);
  });
});

describe("a room's storage quota (PRD #71)", () => {
  it("a tile past it ends the upload and frees its tiles; a sound counts the same; the count is read back from the disk", async () => {
    const block = 4096;
    const { app, dir, cookie, room, newMap, tile, commit } = await setup(undefined, 3 * block);
    const files = () => readdirSync(path.join(dir, room.id)).length;
    const first = (await newMap({ name: "DECK A", width: 512, height: 256 })).json() as { mapId: string };
    for (const col of [0, 1]) expect((await tile(first.mapId, col, 0, png(256, 256))).statusCode).toBe(204);
    expect((await commit(first.mapId)).statusCode).toBe(200);

    // Each tile takes a whole block: the third fits, the fourth would pass three.
    const second = (await newMap({ name: "DECK B", width: 512, height: 512 })).json() as { mapId: string };
    expect((await tile(second.mapId, 0, 0, png(256, 256))).statusCode).toBe(204);
    const refused = await tile(second.mapId, 1, 0, png(256, 256));
    expect([refused.statusCode, refused.json()]).toEqual([409, { code: "ROOM_STORAGE_FULL", usedBytes: 2 * block, limitBytes: 3 * block }]);
    expect(files()).toBe(2);
    expect((await commit(second.mapId)).statusCode).toBe(404);

    const sound = (name: string) =>
      app.inject({ method: "POST", url: `/api/rooms/${room.id}/audio?name=${name}&kind=sting`, headers: { cookie, "content-type": "audio/ogg" }, payload: Buffer.from("OggS sound") });
    expect((await sound("ONE")).statusCode).toBe(201);
    expect((await sound("TWO")).json()).toEqual({ code: "ROOM_STORAGE_FULL", usedBytes: 3 * block, limitBytes: 3 * block });
    expect(new RoomFiles(dir, app.log).usedBy(room.id)).toBe(3 * block);
  });
});

describe("a deckplan committed onto the shelf (IMPORT ROOM's shelved decks, PRD #82)", () => {
  it("shelves it at the commit, leaves no deck in view, and refuses an eleventh", async () => {
    const { db, room, newMap, tile, commit } = await setup();
    const shelveOne = async (name: string) => {
      const { mapId } = (await newMap({ name, width: 256, height: 256 })).json() as { mapId: string };
      await tile(mapId, 0, 0, png(256, 256));
      return commit(mapId, { shelve: true });
    };
    expect((await shelveOne("Deck 1")).statusCode).toBe(200);
    const state = () => new RoomStore(db).state(room.id)!;
    expect([state().map, state().decks.map((d) => d.map.name)]).toEqual([null, ["Deck 1"]]);
    for (let i = 2; i <= 10; i += 1) expect((await shelveOne(`Deck ${i}`)).statusCode).toBe(200);
    const eleventh = await shelveOne("Deck 11");
    expect([eleventh.statusCode, eleventh.json()]).toEqual([409, { code: "TOO_MANY_DECKS" }]);
    expect(state().decks).toHaveLength(10);
  });

  it("takes a deck with no image (MAP-11) as its size alone: no slice needed, none kept", async () => {
    const { db, room, newMap, tile, commit } = await setup();
    const { mapId } = (await newMap({ name: "Bare", width: 600, height: 480 })).json() as { mapId: string };
    await tile(mapId, 0, 0, png(256, 256));
    expect((await commit(mapId, { shelve: true, noImage: true })).statusCode).toBe(200);
    expect(new RoomStore(db).state(room.id)!.decks.map((d) => [d.map.width, d.map.height, d.map.tiles])).toEqual([[600, 480, []]]);
  });
});

describe("a new deckplan's grid (MAP-03)", () => {
  it("starts at 32 px cells of 1 m, with the active pack's range bands", async () => {
    const generic = loadPack(fileURLToPath(new URL("../../../content-packs/generic", import.meta.url)));
    const bands = { adjacent: 2, close: 20, long: 200 };
    const { db, room, newMap, tile, commit } = await setup({ ...generic, pack: { ...generic.pack, rangeBands: bands } });
    const { mapId } = (await newMap({ name: "Deck A", width: 256, height: 256 })).json() as { mapId: string };
    await tile(mapId, 0, 0, png(256, 256));
    await commit(mapId);
    expect(new RoomStore(db).state(room.id)!.map).toMatchObject({ pxPerCell: 32, metersPerCell: 1, bands });
  });
});

describe("zones (MAP-02)", () => {
  it("a zone traced over the socket comes back from the log with identical geometry; a player hears nothing of it while hidden", async () => {
    const { app, db, cookie, room, newMap, tile, commit } = await setup();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const w = client(url, { cookie });
    const p = client(url);
    expect(await w.emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: true });
    expect(await p.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" })).toEqual({ ok: true });
    const { mapId } = (await newMap({ name: "Deck A", width: 512, height: 512 })).json() as { mapId: string };
    for (const [col, row] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) await tile(mapId, col, row, png(256, 256));
    await commit(mapId);

    const polygon = [{ x: 10.25, y: 10 }, { x: 300.5, y: 12 }, { x: 290, y: 400.75 }, { x: 8, y: 390 }];
    const made = await w.emit("zone:save", { name: "Cargo Hold", polygon });
    expect(made).toEqual({ ok: true, id: expect.any(String) });
    expect(await p.emit("zone:save", { name: "Mine", polygon })).toEqual({ ok: false, code: "FORBIDDEN" });
    // From the log alone, as a restarted server reads it: the same zone, point for point.
    expect(new RoomStore(db).state(room.id)!.zones).toEqual([{ id: made.id, mapId, name: "Cargo Hold", polygon, revealed: false, revealedAt: null, env: null }]);
    // Something the player does see, sent after it: by then the zone would have arrived too, had it been sent.
    expect(await w.emit("room:settings", { selfDamage: true })).toEqual({ ok: true });
    await until(() => p.got.wire.some((x) => x.includes('"room:settings"')));
    expect(p.got.wire.join()).not.toMatch(/Cargo Hold|zone/);
  });
});

describe("the environment (ATM-04)", () => {
  it("a hidden zone's readings reach no player, live or in a sync, until it is revealed; the ship's reach everyone (M5's environment fog test)", async () => {
    const { app, cookie, room, newMap, tile, commit } = await setup();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const w = client(url, { cookie });
    const p = client(url);
    expect(await w.emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: true });
    expect(await p.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" })).toEqual({ ok: true });
    const { mapId } = (await newMap({ name: "Deck A", width: 256, height: 256 })).json() as { mapId: string };
    await tile(mapId, 0, 0, png(256, 256));
    await commit(mapId);
    const lab = (await w.emit("zone:save", { name: "Lab", polygon: [{ x: 10, y: 10 }, { x: 100, y: 10 }, { x: 100, y: 100 }] })).id!;

    // The hidden lab's air, then the ship's lights, which the player does get: had the lab's come, it would be here first.
    expect(await w.emit("env:set", { zoneId: lab, env: { atmosphere: "corrosive", radiation: 8 } })).toEqual({ ok: true });
    expect(await p.emit("env:set", { zoneId: null, env: { lights: "off" } })).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(await w.emit("env:set", { zoneId: null, env: { lights: "emergency" } })).toEqual({ ok: true });
    await until(() => p.got.wire.some((x) => x.includes('"emergency"')));
    expect(p.got.wire.join()).not.toContain("corrosive");
    const late = client(url);
    const sync = new Promise<string>((done) => late.socket.on("state:full-sync", (x: unknown) => done(JSON.stringify(x))));
    expect(await late.emit("room:join", { as: "player", code: room.code, displayName: "LATE" })).toEqual({ ok: true });
    expect(await sync).not.toContain("corrosive");

    // Revealed, the lab comes with its readings.
    expect(await w.emit("zones:reveal", { zoneIds: [lab], revealed: true })).toEqual({ ok: true });
    await until(() => p.got.wire.some((x) => x.includes("corrosive")));
  });
});

describe("reveals (MAP-04)", () => {
  it("one intent reveals any number of zones to every player, with only the tiles they touch; hiding takes them back", async () => {
    const { app, cookie, room, newMap, tile, commit } = await setup();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const w = client(url, { cookie });
    const crew = [client(url), client(url)];
    expect(await w.emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: true });
    for (const [i, p] of crew.entries()) expect(await p.emit("room:join", { as: "player", code: room.code, displayName: `CREW ${i}` })).toEqual({ ok: true });
    const { mapId } = (await newMap({ name: "Deck A", width: 512, height: 512 })).json() as { mapId: string };
    for (const [col, row] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) await tile(mapId, col, row, png(256, 256));
    await commit(mapId);
    const square = (x: number, y: number) => [{ x, y }, { x: x + 100, y }, { x: x + 100, y: y + 100 }, { x, y: y + 100 }];
    const hold = (await w.emit("zone:save", { name: "Cargo Hold", polygon: square(20, 20) })).id!;
    const lab = (await w.emit("zone:save", { name: "Secret Lab", polygon: square(300, 300) })).id!;
    const facts = (p: (typeof crew)[number]) => p.got.wire.map((x) => (JSON.parse(x) as RoomEvent).fact);

    expect(await w.emit("zones:reveal", { zoneIds: [hold], revealed: true })).toEqual({ ok: true });
    for (const p of crew) {
      await until(() => facts(p).some((f) => f.t === "map:tiles"));
      const shown = facts(p).find((f) => f.t === "zones:shown");
      expect(shown).toMatchObject({ zones: [{ id: hold, name: "Cargo Hold", revealed: true }] });
      const tiles = facts(p).filter((f) => f.t === "map:tiles").at(-1) as Extract<RoomEvent["fact"], { t: "map:tiles" }>;
      expect(tiles.tiles.map((t) => [t.col, t.row])).toEqual([[0, 0]]);
      expect(p.got.wire.join()).not.toContain("Secret Lab");
    }

    // Both at once, then both hidden: one intent each, one event each on the Warden's wire.
    const before = w.got.wire.length;
    expect(await w.emit("zones:reveal", { zoneIds: [hold, lab], revealed: true })).toEqual({ ok: true });
    expect(await w.emit("zones:reveal", { zoneIds: [hold, lab], revealed: false })).toEqual({ ok: true });
    await until(() => w.got.wire.length >= before + 2);
    expect(w.got.wire.slice(before).map((x) => (JSON.parse(x) as RoomEvent).fact)).toEqual([
      { t: "zones:revealed", zoneIds: [lab], revealed: true, at: expect.any(Number) },
      { t: "zones:revealed", zoneIds: [hold, lab], revealed: false, at: expect.any(Number) }
    ]);
    for (const p of crew) {
      await until(() => facts(p).filter((f) => f.t === "zone:removed").length === 2);
      expect((facts(p).filter((f) => f.t === "map:tiles").at(-1) as Extract<RoomEvent["fact"], { t: "map:tiles" }>).tiles).toEqual([]);
    }
  });
});

describe("REMOVE IMAGE (issue #1)", () => {
  it("takes the image away and keeps the map; an image of the same size comes back onto its zones, another size starts anew", async () => {
    const { app, db, cookie, room, newMap, tile, commit } = await setup();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const w = client(url, { cookie });
    const p = client(url);
    expect(await w.emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: true });
    expect(await p.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" })).toEqual({ ok: true });
    const upload = async (side: number) => {
      const { mapId } = (await newMap({ name: `Deck ${side}`, width: side, height: side })).json() as { mapId: string };
      for (let col = 0; col < side / 256; col++) for (let row = 0; row < side / 256; row++) await tile(mapId, col, row, png(256, 256));
      return (await commit(mapId)).json() as { mapId: string };
    };
    const remove = (mapId: string, payload: object = {}) => app.inject({ method: "DELETE", url: `/api/rooms/${room.id}/maps/${mapId}/tiles`, headers: { cookie }, payload });
    const state = () => new RoomStore(db).state(room.id)!;
    const facts = () => p.got.wire.map((x) => (JSON.parse(x) as RoomEvent).fact);
    const lastTiles = () => (facts().filter((f) => f.t === "map:tiles").at(-1) as Extract<RoomEvent["fact"], { t: "map:tiles" }> | undefined)?.tiles;

    const { mapId } = await upload(512);
    const hold = (await w.emit("zone:save", { name: "Cargo Hold", polygon: [{ x: 20, y: 20 }, { x: 120, y: 20 }, { x: 120, y: 120 }] })).id!;
    expect(await w.emit("zones:reveal", { zoneIds: [hold], revealed: true })).toEqual({ ok: true });
    await until(() => lastTiles()?.length === 1);

    expect((await remove("nope")).statusCode).toBe(404);
    expect((await remove(mapId)).statusCode).toBe(204);
    await until(() => lastTiles()?.length === 0);
    expect(state().map).toMatchObject({ id: mapId, tiles: [], width: 512 });
    expect(state().zones.map((z) => [z.id, z.revealed])).toEqual([[hold, true]]);

    // The same size: the same map, its zones kept, the player's revealed tile back at a new address.
    expect(await upload(512)).toEqual({ mapId });
    await until(() => lastTiles()?.length === 1);
    expect(state().zones).toHaveLength(1);
    expect(state().map!.tiles).toHaveLength(4);

    // Live, it waits for FORCE EDIT; another size then starts a new, empty map.
    expect(await w.emit("session:start")).toEqual({ ok: true });
    expect((await remove(mapId)).json()).toEqual({ code: "GEOMETRY_LOCKED" });
    expect((await remove(mapId, { force: true })).statusCode).toBe(204);
    const next = (await newMap({ name: "Deck B", width: 256, height: 256 })).json() as { mapId: string };
    await tile(next.mapId, 0, 0, png(256, 256));
    expect((await commit(next.mapId, { force: true })).json()).toEqual({ mapId: next.mapId });
    expect([state().map!.id, state().zones]).toEqual([next.mapId, []]);
  });

  it("an imported map (fresh) starts anew even on a bare map of its size (MAP-12)", async () => {
    const { app, db, cookie, room, newMap, tile, commit } = await setup();
    const one = async (payload: object = {}) => {
      const { mapId } = (await newMap({ name: "Deck", width: 256, height: 256 })).json() as { mapId: string };
      await tile(mapId, 0, 0, png(256, 256));
      return ((await commit(mapId, payload)).json() as { mapId: string }).mapId;
    };
    const first = await one();
    await app.inject({ method: "DELETE", url: `/api/rooms/${room.id}/maps/${first}/tiles`, headers: { cookie } });
    const imported = await one({ fresh: true });
    expect(imported).not.toBe(first);
    expect(new RoomStore(db).state(room.id)!.map).toMatchObject({ id: imported, tiles: [expect.anything()] });
  });

  // Audit A01: the map, its setup and ADD's shelving are one write; a refused step leaves the room as it was.
  it("an import's setup and ADD go in the commit's one write; a refused setup changes nothing and keeps the upload", async () => {
    const { db, room, newMap, tile, commit } = await setup();
    const SETUP = { pxPerCell: 24, metersPerCell: 2, bands: { adjacent: 2, close: 12, long: 120 }, zones: [{ name: "HOLD", polygon: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }] }], objects: [] };
    const upload = async (name: string) => {
      const { mapId } = (await newMap({ name, width: 256, height: 256 })).json() as { mapId: string };
      await tile(mapId, 0, 0, png(256, 256));
      return mapId;
    };
    const state = () => new RoomStore(db).state(room.id)!;
    const first = await upload("OLD");
    expect((await commit(first, { fresh: true, setup: SETUP })).statusCode).toBe(200);
    expect([state().map!.pxPerCell, state().map!.bands, state().zones.map((z) => z.name)]).toEqual([24, SETUP.bands, ["HOLD"]]);
    const before = () => [state().map!.id, state().zones.length, state().decks.length, new RoomStore(db).events(room.id).length];
    const was = before();
    // Bands out of order and a door to a zone that isn't there: refused, nothing stored, ADD or REPLACE.
    const bad = await upload("NEW");
    for (const body of [
      { fresh: true, add: true, setup: { ...SETUP, bands: { adjacent: 10, close: 10, long: 100 } } },
      { fresh: true, setup: { ...SETUP, bands: { adjacent: 10, close: 10, long: 100 } } },
      { fresh: true, add: true, setup: { ...SETUP, objects: [{ label: "HATCH", glyph: "", x: 10, y: 10, rot: 0, hidden: false, door: { state: "closed", zone: 7 } }] } }
    ]) {
      const r = await commit(bad, body);
      expect(r.statusCode).toBe(422);
      expect(before()).toEqual(was);
    }
    // The same upload, fixed, still commits: ADD puts the old deck on the shelf with its zone.
    expect((await commit(bad, { fresh: true, add: true, setup: { ...SETUP, zones: [] } })).statusCode).toBe(200);
    expect([state().map!.name, state().zones, state().decks.map((d) => [d.map.name, d.zones.length])]).toEqual(["NEW", [], [["OLD", 1]]]);
    // ADD and shelve together, or a setup on a non-fresh commit, is no request.
    expect((await commit(await upload("X"), { add: true, shelve: true })).statusCode).toBe(400);
  });
});

describe("tokens (MAP-06)", () => {
  it("a player's move of their own token reaches everyone in under 500 ms; a locked one or another's stays put; a hidden monster reaches no player until shown", async () => {
    const { app, cookie, room, newMap, tile, commit } = await setup();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const w = client(url, { cookie });
    const [p1, p2] = [client(url), client(url)];
    expect(await w.emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: true });
    expect(await p1.emit("room:join", { as: "player", code: room.code, displayName: "MOTH" })).toEqual({ ok: true });
    expect(await p2.emit("room:join", { as: "player", code: room.code, displayName: "WREN" })).toEqual({ ok: true });
    const { mapId } = (await newMap({ name: "Deck A", width: 256, height: 256 })).json() as { mapId: string };
    await tile(mapId, 0, 0, png(256, 256));
    await commit(mapId);
    const facts = (c: ReturnType<typeof client>) => c.got.wire.map((x) => (JSON.parse(x) as RoomEvent).fact);

    const kane = (await p1.emit("character:create", { name: "Kane" })).id!;
    const mine = (await w.emit("token:place", { kind: "crew", label: "Kane", characterId: kane, x: 20, y: 20 })).id!;
    expect(mine).toEqual(expect.any(String));
    const sent = Date.now();
    expect(await p1.emit("token:move", { tokenId: mine, x: 120, y: 80 })).toEqual({ ok: true });
    await until(() => facts(p2).some((f) => f.t === "token:moved" && f.tokenId === mine));
    expect(Date.now() - sent).toBeLessThan(500);
    expect(await p2.emit("token:move", { tokenId: mine, x: 1, y: 1 })).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(await w.emit("token:lock", { tokenIds: [mine], locked: true })).toEqual({ ok: true });
    expect(await p1.emit("token:move", { tokenId: mine, x: 1, y: 1 })).toEqual({ ok: false, code: "LOCKED" });

    const lurker = (await w.emit("token:place", { kind: "monster", label: "Lurker", x: 200, y: 200, hidden: true })).id!;
    expect(await p1.emit("token:move", { tokenId: lurker, x: 1, y: 1 })).toEqual({ ok: false, code: "NO_SUCH_TOKEN" });
    expect(await w.emit("token:move", { tokenId: lurker, x: 210, y: 190 })).toEqual({ ok: true });
    // Something every player sees, sent after: by then the monster would have arrived, had it been sent.
    expect(await w.emit("room:settings", { selfDamage: true })).toEqual({ ok: true });
    for (const p of [p1, p2]) {
      await until(() => facts(p).some((f) => f.t === "room:settings"));
      expect(p.got.wire.join()).not.toMatch(/Lurker|"monster"/);
    }
    expect(await w.emit("token:hide", { tokenId: lurker, hidden: false })).toEqual({ ok: true });
    for (const p of [p1, p2]) {
      await until(() => facts(p).some((f) => f.t === "token:placed" && f.token.id === lurker));
      expect(facts(p).find((f) => f.t === "token:placed" && f.token.id === lurker)).toMatchObject({ token: { label: "Lurker", x: 210, y: 190 } });
    }
  });
});
