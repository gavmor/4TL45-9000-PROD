import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../src/db.js";
import { buildServer } from "../src/http.js";
import { RoomStore } from "../src/rooms.js";

// The Warden's rooms over REST (ACC-04): anonymous Wardens work, ownership is private, codes regenerate.

const setup = async () => {
  const db = openDb(":memory:");
  const app = await buildServer({ db, auth: { secret: "s", publicBaseUrl: "http://localhost" } });
  const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers["set-cookie"]).split(";")[0]!;
  const warden = async () => cookieOf(await app.inject("/api/auth/me"));
  return { app, db, warden };
};

describe("rooms API", () => {
  it("gives a first-time Warden an identity and an empty registry", async () => {
    const { app } = await setup();
    const res = await app.inject("/api/rooms");
    expect(res.json()).toEqual({ rooms: [] });
    expect(res.headers["set-cookie"]).toMatch(/^atl45_sid=/);
  });

  it("creates rooms for their Warden only, with a code players can check", async () => {
    const { app, warden } = await setup();
    const [a, b] = [{ cookie: await warden() }, { cookie: await warden() }];
    const created = await app.inject({ method: "POST", url: "/api/rooms", headers: a, payload: { name: "  MV KESTREL DRIFT ", mode: "oneshot" } });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ name: "MV KESTREL DRIFT", mode: "oneshot", status: "lobby", session: 0, crew: 0 });
    const { id, code } = created.json();
    expect((await app.inject({ url: "/api/rooms", headers: a })).json().rooms.map((r: { id: string }) => r.id)).toEqual([id]);
    expect((await app.inject({ url: "/api/rooms", headers: b })).json().rooms).toEqual([]);
    expect((await app.inject(`/api/rooms/${code}`)).json()).toEqual({ code, name: "MV KESTREL DRIFT" });
  });

  it("validates the name and mode", async () => {
    const { app, warden } = await setup();
    const headers = { cookie: await warden() };
    const bad = (payload: object) => app.inject({ method: "POST", url: "/api/rooms", headers, payload });
    expect((await bad({ name: " \u0007 ", mode: "oneshot" })).json()).toMatchObject({ code: "INVALID", fields: ["name"] });
    expect((await bad({ name: "x".repeat(61), mode: "oneshot" })).statusCode).toBe(400);
    expect((await bad({ name: "A", mode: "raid" })).json()).toMatchObject({ fields: ["mode"] });
  });

  it("regenerates and deletes only the owner's rooms; others get a 404, never a 403", async () => {
    const { app, warden } = await setup();
    const [a, b] = [{ cookie: await warden() }, { cookie: await warden() }];
    const { id, code } = (await app.inject({ method: "POST", url: "/api/rooms", headers: a, payload: { name: "A", mode: "campaign" } })).json();

    expect((await app.inject({ method: "POST", url: `/api/rooms/${id}/code`, headers: b })).statusCode).toBe(404);
    expect((await app.inject({ method: "DELETE", url: `/api/rooms/${id}`, headers: b })).statusCode).toBe(404);

    const fresh = (await app.inject({ method: "POST", url: `/api/rooms/${id}/code`, headers: a })).json().code;
    expect(fresh).not.toBe(code);
    expect((await app.inject(`/api/rooms/${code}`)).statusCode).toBe(404);
    expect((await app.inject(`/api/rooms/${fresh}`)).statusCode).toBe(200);

    expect((await app.inject({ method: "DELETE", url: `/api/rooms/${id}`, headers: a })).json()).toEqual({ ok: true });
    expect((await app.inject({ url: "/api/rooms", headers: a })).json().rooms).toEqual([]);
    expect((await app.inject({ method: "DELETE", url: `/api/rooms/${id}`, headers: a })).statusCode).toBe(404);
  });

  it("REP-07: the room's log is its owner's alone, in order, without the notes saves", async () => {
    const { app, db, warden } = await setup();
    const [a, b] = [{ cookie: await warden() }, { cookie: await warden() }];
    const { id } = (await app.inject({ method: "POST", url: "/api/rooms", headers: a, payload: { name: "A", mode: "campaign" } })).json();
    const store = new RoomStore(db);
    store.append(id, { t: "notes:set", notes: "the twist" }, null);
    store.append(id, { t: "room:renamed", name: "B" }, null);
    expect((await app.inject({ url: `/api/rooms/${id}/log`, headers: b })).statusCode).toBe(404);
    const { events } = (await app.inject({ url: `/api/rooms/${id}/log`, headers: a })).json();
    expect(events.map((e: { seq: number; fact: { t: string } }) => [e.seq, e.fact.t])).toEqual([[1, "room:created"], [3, "room:renamed"]]);
    expect(JSON.stringify(events)).not.toContain("the twist");
  });

  it("a room's whole log is read at most 10 times a minute, its imports counted with it (deep review R-004)", async () => {
    const { app, warden } = await setup();
    const a = { cookie: await warden() };
    const room = async () => (await app.inject({ method: "POST", url: "/api/rooms", headers: a, payload: { name: "A", mode: "campaign" } })).json().id as string;
    const [id, other] = [await room(), await room()];
    const log = (r: string) => app.inject({ url: `/api/rooms/${r}/log`, headers: a });
    for (let i = 0; i < 9; i++) expect((await log(id)).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: `/api/rooms/${id}/import`, headers: a, payload: {} })).statusCode).toBe(400);
    const limited = await log(id);
    expect([limited.statusCode, limited.json().code]).toEqual([429, "RATE_LIMITED"]);
    expect((await app.inject({ method: "POST", url: `/api/rooms/${id}/import`, headers: a, payload: {} })).statusCode).toBe(429);
    // Another room keeps its own budget.
    expect((await log(other)).statusCode).toBe(200);
  });

  it("REP-06: IMPORT puts a room file's contents into its owner's room; a stranger gets a 404, a bad file a 400", async () => {
    const { app, db, warden } = await setup();
    const [a, b] = [{ cookie: await warden() }, { cookie: await warden() }];
    const { id } = (await app.inject({ method: "POST", url: "/api/rooms", headers: a, payload: { name: "A", mode: "campaign" } })).json();
    const file = { characters: [], notes: [{ name: "", text: "The twist" }], channels: [{ name: "ENGINEERING", open: true }], map: null };
    const send = (headers: { cookie: string }, payload: object) => app.inject({ method: "POST", url: `/api/rooms/${id}/import`, headers, payload });
    expect((await send(b, file)).statusCode).toBe(404);
    expect((await send(a, { ...file, seats: [] })).json()).toEqual({ code: "INVALID" });
    // A map in the file needs the deckplan uploaded first.
    const map = { pxPerCell: 32, metersPerCell: 1, bands: { adjacent: 1, close: 10, long: 100 }, zones: [] };
    expect((await send(a, { ...file, map })).json()).toEqual({ code: "NO_MAP" });
    // A puzzle's link found on no deck is named back (PUZ-11, audit A07).
    const puzzle = { name: "VAULT", type: "keypad", keypad: { code: "4719", length: 4, feedback: "inPlace" }, attempts: 3, lockout: "fail", timeMs: null, hints: 1, opensFrom: ["LOCKER"] };
    expect((await send(a, { ...file, puzzles: [puzzle] })).json()).toEqual({ ok: true, missing: ["LOCKER"] });
    const state = new RoomStore(db).state(id)!;
    expect(state.notes.map((n) => n.text)).toEqual(["The twist"]);
    expect(state.channels.map((c) => [c.name, c.memberIds])).toEqual([["ENGINEERING", []]]);
  });

  it("owner-only actions never mint an identity for a stranger", async () => {
    const { app, db, warden } = await setup();
    const { id } = (await app.inject({ method: "POST", url: "/api/rooms", headers: { cookie: await warden() }, payload: { name: "A", mode: "campaign" } })).json();
    const wardens = () => (db.prepare("SELECT COUNT(*) AS n FROM wardens").get() as { n: number }).n;
    const before = wardens();
    for (const req of [{ method: "DELETE" as const, url: `/api/rooms/${id}` }, { method: "POST" as const, url: `/api/rooms/${id}/code` }, { method: "GET" as const, url: `/api/rooms/${id}/log` }]) {
      const res = await app.inject(req);
      expect(res.statusCode).toBe(404);
      expect(res.headers["set-cookie"]).toBeUndefined();
    }
    expect(wardens()).toBe(before);
  });

  it("budgets room creation per address", async () => {
    const { app, warden } = await setup();
    const headers = { cookie: await warden() };
    const create = () => app.inject({ method: "POST", url: "/api/rooms", headers, payload: { name: "A", mode: "oneshot" } });
    for (let i = 0; i < 15; i++) expect((await create()).statusCode).toBe(201);
    expect((await create()).statusCode).toBe(429);
    await app.close();
  });

  it("keeps a Warden to 20 rooms: the 21st is refused and spends no budget; deleting one makes room (PRD #71)", async () => {
    const { app, warden } = await setup();
    const headers = { cookie: await warden() };
    // Two addresses, so the per-address budget (15 per 30 min) isn't what stops it.
    const create = (n: number) => app.inject({ method: "POST", url: "/api/rooms", headers, remoteAddress: `10.0.0.${n % 2}`, payload: { name: "A", mode: "campaign" } });
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) ids.push(((await create(i)).json() as { id: string }).id);
    const refused = await create(0);
    expect([refused.statusCode, refused.json()]).toEqual([409, { code: "TOO_MANY_ROOMS" }]);
    expect((await app.inject({ method: "DELETE", url: `/api/rooms/${ids[0]}`, headers })).statusCode).toBe(200);
    expect((await create(1)).statusCode).toBe(201);
    await app.close();
  });

  it("stores nothing new while the data disk is under 1 GB free, and /healthz says LOW DISK; reading still works (PRD #71)", async () => {
    let free = 2 * 1024 ** 3;
    const uploadDir = mkdtempSync(path.join(tmpdir(), "atl45-disk-"));
    const app = await buildServer({ db: openDb(":memory:"), uploadDir, diskFree: () => free, auth: { secret: "s", publicBaseUrl: "http://localhost" } });
    const headers = { cookie: String((await app.inject("/api/auth/me")).headers["set-cookie"]).split(";")[0]! };
    const room = (await app.inject({ method: "POST", url: "/api/rooms", headers, payload: { name: "A", mode: "campaign" } })).json() as { id: string };
    expect((await app.inject("/healthz")).json()).toMatchObject({ status: "SYSTEMS ONLINE" });
    free = 1024 ** 3 - 1;
    const health = await app.inject("/healthz");
    expect([health.statusCode, health.json().status]).toEqual([200, "LOW DISK"]);
    // Every route that stores something: a room, an import, a map, its tiles, a sound.
    for (const [method, url] of [["POST", "/api/rooms"], ["POST", `/api/rooms/${room.id}/import`], ["POST", `/api/rooms/${room.id}/maps`], ["PUT", `/api/rooms/${room.id}/maps/x/tiles/0/0`], ["POST", `/api/rooms/${room.id}/audio?name=a&kind=bed`]] as const) {
      const res = await app.inject({ method, url, headers, payload: { name: "B", mode: "campaign" } });
      expect([res.statusCode, res.json(), res.headers["x-content-type-options"]]).toEqual([507, { code: "LOW_DISK" }, "nosniff"]);
    }
    expect((await app.inject({ url: "/api/rooms", headers })).json().rooms).toHaveLength(1);
    await app.close();
  });
});

describe("session renewal", () => {
  it("renews only where the reply can carry the cookie, never on a request that can't (the magic-link one)", async () => {
    const { app, db, warden } = await setup();
    const cookie = await warden();
    const soon = Date.now() + 24 * 60 * 60 * 1000;
    db.prepare("UPDATE sessions SET expires_at = ?").run(soon);
    await app.inject({ method: "POST", url: "/api/auth/magic-link", headers: { cookie }, payload: { email: "a@example.com" } });
    expect((db.prepare("SELECT expires_at AS t FROM sessions").get() as { t: number }).t).toBe(soon);
    const renewed = await app.inject({ url: "/api/rooms", headers: { cookie } });
    expect(String(renewed.headers["set-cookie"])).toContain(cookie);
  });

  it("extends a session past half its life and re-sends the cookie; a fresh one is left alone", async () => {
    const { app, db, warden } = await setup();
    const cookie = await warden();
    const fresh = await app.inject({ url: "/api/rooms", headers: { cookie } });
    expect(fresh.headers["set-cookie"]).toBeUndefined();

    db.prepare("UPDATE sessions SET expires_at = ?").run(Date.now() + 24 * 60 * 60 * 1000);
    const renewed = await app.inject({ url: "/api/rooms", headers: { cookie } });
    expect(String(renewed.headers["set-cookie"])).toContain(`${cookie}; Path=/; HttpOnly`);
    const left = (db.prepare("SELECT expires_at AS t FROM sessions").get() as { t: number }).t - Date.now();
    expect(left).toBeGreaterThan(29 * 24 * 60 * 60 * 1000);
  });
});
