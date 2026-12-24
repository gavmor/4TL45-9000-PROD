import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { io as connect } from "socket.io-client";
import { describe, expect, it } from "vitest";
import { loadPack, withExamples } from "../src/content.js";
import { openDb } from "../src/db.js";
import { buildServer } from "../src/http.js";
import { addRoom } from "./fixtures.js";

const GENERIC = fileURLToPath(new URL("../../../content-packs/generic", import.meta.url));

describe("content pack", () => {
  it("loads and validates the committed generic pack", () => {
    const { pack } = loadPack(GENERIC);
    expect(pack.private).toBe(false);
    expect(pack.classes.map((c) => c.id)).toEqual(["marine", "android", "scientist", "teamster"]);
  });

  it("a pack with no example puzzles offers the generic pack's (PUZ-11); one with its own keeps them", () => {
    const generic = loadPack(GENERIC);
    const bare = { pack: { ...generic.pack, private: true, puzzles: undefined }, etag: '"own"' };
    const lent = withExamples(bare, generic);
    expect(lent.pack.puzzles).toEqual(generic.pack.puzzles);
    expect(lent.etag).not.toBe('"own"');
    expect(withExamples(generic, { ...generic, pack: { ...generic.pack, puzzles: [] } })).toBe(generic);
  });

  it("fails fast on an invalid pack", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "4tl45-pack-"));
    writeFileSync(path.join(dir, "pack.json"), JSON.stringify({ id: "broken", classes: [] }));
    expect(() => loadPack(dir)).toThrow(/invalid content pack/);
  });

  it("serves the pack with an ETag and answers 304 on a match", async () => {
    const content = loadPack(GENERIC);
    const app = await buildServer({ content });
    const first = await app.inject("/api/content");
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ id: "generic" });
    const again = await app.inject({ url: "/api/content", headers: { "if-none-match": content.etag } });
    expect(again.statusCode).toBe(304);
    // A phone (its seat's token) gets no example puzzles, under an ETag of its own (PUZ-11).
    expect(first.json().puzzles.length).toBeGreaterThan(0);
    const phone = await app.inject({ url: "/api/content", headers: { "x-resume-token": "any", "if-none-match": content.etag } });
    expect(phone.statusCode).toBe(200);
    expect(phone.json().puzzles).toBeUndefined();
    expect(phone.headers.etag).not.toBe(content.etag);
  });

  // PRD #78: a private pack goes only to a Warden signed in by email and to the seats of their rooms.
  it("serves a private pack only to a verified Warden and their rooms' seats, the generic one to anyone else", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "4tl45-pack-"));
    writeFileSync(path.join(dir, "pack.json"), JSON.stringify({ ...loadPack(GENERIC).pack, id: "secret", private: true }));
    const db = openDb(":memory:");
    const app = await buildServer({ content: loadPack(dir), publicContent: loadPack(GENERIC), db });
    const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers["set-cookie"]).split(";")[0]!;
    const verified = cookieOf(await app.inject("/api/auth/me"));
    db.prepare("UPDATE wardens SET email = 'w@example.com'").run();
    const anonymous = cookieOf(await app.inject("/api/auth/me"));
    const ids = db.prepare("SELECT id, email FROM wardens").all() as { id: string; email: string | null }[];
    const seatIn = (wardenId: string, token: string) => {
      const room = addRoom(db, { code: token.slice(0, 6).toUpperCase(), name: "R", wardenId });
      db.prepare("INSERT INTO resume_tokens (token, room_id, seat_id) VALUES (?, ?, 's1')").run(token, room);
    };
    seatIn(ids.find((w) => w.email)!.id, "verifiedseat");
    seatIn(ids.find((w) => !w.email)!.id, "anonseat0000");
    const idOf = async (headers: Record<string, string>) => (await app.inject({ url: "/api/content", headers })).json().id;

    expect(await idOf({})).toBe("generic");
    expect(await idOf({ cookie: anonymous })).toBe("generic");
    expect(await idOf({ "x-resume-token": "anonseat0000" })).toBe("generic");
    expect(await idOf({ "x-resume-token": "nosuchtoken0" })).toBe("generic");
    expect(await idOf({ cookie: verified })).toBe("secret");
    expect(await idOf({ "x-resume-token": "verifiedseat" })).toBe("secret");
    // A seat reads its room's pack, whoever else its browser is: a verified Warden playing in an anonymous Warden's
    // room gets the generic pack that room rolls on, and an anonymous one in a verified room, the private.
    expect(await idOf({ cookie: verified, "x-resume-token": "anonseat0000" })).toBe("generic");
    expect(await idOf({ cookie: anonymous, "x-resume-token": "verifiedseat" })).toBe("secret");
    // A revalidation is judged by what this asker would get: generic's tag never unlocks the private pack.
    const generic = loadPack(GENERIC).etag;
    expect((await app.inject({ url: "/api/content", headers: { "if-none-match": generic } })).statusCode).toBe(304);
    expect((await app.inject({ url: "/api/content", headers: { cookie: verified, "if-none-match": generic } })).json().id).toBe("secret");

    const bare = await buildServer({ content: loadPack(dir) });
    expect((await bare.inject("/api/content")).statusCode).toBe(403);

    // PACK_EMAILS (#82): on an instance where anyone may sign in, only the Wardens the host names, and their seats.
    const listed = await buildServer({ content: loadPack(dir), publicContent: loadPack(GENERIC), db, packEmails: ["other@example.com"] });
    const listedId = async (headers: Record<string, string>) => (await listed.inject({ url: "/api/content", headers })).json().id;
    expect(await listedId({ "x-resume-token": "verifiedseat" })).toBe("generic");
    db.prepare("UPDATE wardens SET email = 'other@example.com' WHERE email IS NOT NULL").run();
    expect(await listedId({ "x-resume-token": "verifiedseat" })).toBe("secret");
    expect(await listedId({ "x-resume-token": "anonseat0000" })).toBe("generic");
  });

  // PRD #78's other half: the server's own rolls. An anonymous Warden's room plays on the public pack.
  it("a room rolls on a private pack only once its Warden is signed in by email, and listed where the host lists", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "4tl45-pack-"));
    const generic = loadPack(GENERIC).pack;
    const classes = generic.classes.map((c, i) => (i === 0 ? { ...c, id: "secretclass" } : c));
    writeFileSync(path.join(dir, "pack.json"), JSON.stringify({ ...generic, id: "secret", private: true, classes }));
    const db = openDb(":memory:");
    const app = await buildServer({ content: loadPack(dir), publicContent: loadPack(GENERIC), db, packEmails: ["w@example.com"], auth: { secret: "s", publicBaseUrl: "http://localhost" } });
    await app.listen({ port: 0, host: "127.0.0.1" });
    const cookie = String((await app.inject("/api/auth/me")).headers["set-cookie"]).split(";")[0]!;
    const room = (await app.inject({ method: "POST", url: "/api/rooms", headers: { cookie }, payload: { name: "R", mode: "oneshot" } })).json() as { id: string };
    const socket = connect(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}`, { transports: ["websocket"], extraHeaders: { cookie } });
    const emit = (name: string, payload: unknown) => new Promise<{ ok: boolean; code?: string; id?: string }>((res) => socket.emit(name, payload, res));
    try {
      expect(await emit("room:join", { as: "warden", roomId: room.id })).toEqual({ ok: true });
      const { id } = await emit("character:create", { name: "Ellen" });
      const setClass = () => emit("character:update", { characterId: id, patch: { classId: "secretclass" } });
      expect(await setClass()).toEqual({ ok: false, code: "NO_SUCH_CLASS" });
      // PACK_EMAILS (#82): signed in by email is not enough when the host names who gets the pack.
      db.prepare("UPDATE wardens SET email = 'someone@example.com'").run();
      expect(await setClass()).toEqual({ ok: false, code: "NO_SUCH_CLASS" });
      expect((await app.inject({ url: "/api/content", headers: { cookie } })).json().id).toBe("generic");
      db.prepare("UPDATE wardens SET email = 'w@example.com'").run();
      expect((await app.inject({ url: "/api/content", headers: { cookie } })).json().id).toBe("secret");
      expect(await setClass()).toEqual({ ok: true });
    } finally {
      socket.disconnect();
      await app.close();
    }
  });
});
