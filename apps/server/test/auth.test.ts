import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Auth, SESSION_COOKIE, keptSecret, lanAddresses, lanRank } from "../src/auth.js";
import { openDb } from "../src/db.js";
import { buildServer } from "../src/http.js";
import { addRoom } from "./fixtures.js";

// Adapted from the legacy auth suite (PRD §11), plus the POST confirm (lesson #38) and the HTTP surface.

const fresh = (secret = "test-secret") => new Auth(openDb(":memory:"), secret);
const roomsOf = (db: ReturnType<typeof openDb>, id: string) =>
  (db.prepare("SELECT code FROM rooms WHERE warden_id = ?").all(id) as { code: string }[]).map((r) => r.code);

describe("Auth", () => {
  it("round-trips a session cookie and rejects tampered, foreign or ended ones", () => {
    const db = openDb(":memory:");
    const auth = new Auth(db, "secret-a");
    const warden = auth.createWarden();
    const cookie = auth.startSession(warden.id);
    const [sid] = cookie.split(".");
    expect(auth.resolveSession(cookie)?.id).toBe(warden.id);
    expect(auth.resolveSession(undefined)).toBeNull();
    expect(auth.resolveSession(sid)).toBeNull();
    expect(auth.resolveSession(`${sid}.forged`)).toBeNull();
    expect(auth.resolveSession(`${sid}.${"A".repeat(43)}`)).toBeNull();
    expect(new Auth(db, "secret-b").resolveSession(cookie)).toBeNull();
    auth.endSession(cookie);
    expect(auth.resolveSession(cookie)).toBeNull();
  });

  it("burns a token on first use, refuses unknown ones, and signs the same email into the same Warden", () => {
    const auth = fresh();
    const token = auth.issueMagicToken("warden@example.com");
    const first = auth.consumeMagicToken(token);
    expect(first?.warden.email).toBe("warden@example.com");
    expect(auth.consumeMagicToken(token)).toBeNull();
    expect(auth.consumeMagicToken("not-a-token")).toBeNull();
    expect(auth.consumeMagicToken(auth.issueMagicToken("warden@example.com"))?.warden.id).toBe(first?.warden.id);
  });

  it("peeks at a token without using it", () => {
    const auth = fresh();
    const anon = auth.createWarden();
    const token = auth.issueMagicToken("w@example.com", anon.id);
    expect(auth.peekMagicToken(token, anon)).toEqual({ email: "w@example.com", otherBrowser: false });
    expect(auth.peekMagicToken(token, auth.createWarden())).toEqual({ email: "w@example.com", otherBrowser: true });
    expect(auth.peekMagicToken(token, null)?.otherBrowser).toBe(true);
    expect(auth.consumeMagicToken(token, anon)).not.toBeNull();
    expect(auth.peekMagicToken(token, anon)).toBeNull();
  });

  it("forgets an anonymous Warden whose session ended once it owns no room; one with a room or an email stays", () => {
    const db = openDb(":memory:");
    const auth = new Auth(db, "s");
    const ids = () => (db.prepare("SELECT id FROM wardens").all() as { id: string }[]).map((r) => r.id).sort();
    // As requireWarden does: each anonymous Warden gets its session as it is made.
    const anon = () => {
      const w = auth.createWarden();
      auth.startSession(w.id);
      return w;
    };
    anon();
    const owner = anon();
    const named = auth.consumeMagicToken(auth.issueMagicToken("w@example.com"))!.warden;
    addRoom(db, { code: "AAAAAA", name: "CAMPAIGN", wardenId: owner.id });
    db.prepare("UPDATE sessions SET expires_at = 0").run();
    const next = anon();
    expect(ids()).toEqual([owner.id, named.id, next.id].sort());
  });

  it("warns a browser holding anonymous rooms about a link asked for with no cookie, which won't adopt them", () => {
    const auth = fresh();
    const cookieless = auth.issueMagicToken("w@example.com", null);
    expect(auth.peekMagicToken(cookieless, auth.createWarden())?.otherBrowser).toBe(true);
    expect(auth.peekMagicToken(cookieless, null)?.otherBrowser).toBe(false);
  });
});

describe("signing in from an anonymous console", () => {
  const setup = () => {
    const db = openDb(":memory:");
    return { db, auth: new Auth(db, "s") };
  };

  it("attaches the email to the anonymous Warden who asked, so their rooms stay theirs", () => {
    const { db, auth } = setup();
    const anon = auth.createWarden();
    addRoom(db, { code: "AAAAAA", name: "CAMPAIGN", wardenId: anon.id });
    const done = auth.consumeMagicToken(auth.issueMagicToken("w@example.com", anon.id), anon);
    expect(done).toEqual({ warden: { id: anon.id, email: "w@example.com" }, adopted: 1 });
    expect(roomsOf(db, anon.id)).toEqual(["AAAAAA"]);
  });

  it("signs in as one write: a failure halfway keeps the link usable and the old session alive (external review F-13)", () => {
    const { db, auth } = setup();
    const anon = auth.createWarden();
    const old = auth.startSession(anon.id);
    const token = auth.issueMagicToken("w@example.com", anon.id);
    db.exec("CREATE TRIGGER fail BEFORE UPDATE OF email ON wardens BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    expect(() => auth.signIn(token, anon, old)).toThrow("disk full");
    expect(auth.peekMagicToken(token, anon)).not.toBeNull();
    expect(auth.resolveSession(old)).toMatchObject({ id: anon.id });
    db.exec("DROP TRIGGER fail");
    const done = auth.signIn(token, anon, old)!;
    expect(done.warden).toEqual({ id: anon.id, email: "w@example.com" });
    expect([auth.resolveSession(old), auth.resolveSession(done.cookie)?.id]).toEqual([null, anon.id]);
  });

  it("moves the anonymous rooms into an account that already exists", () => {
    const { db, auth } = setup();
    const account = auth.consumeMagicToken(auth.issueMagicToken("w@example.com"))!.warden;
    const anon = auth.createWarden();
    addRoom(db, { code: "BBBBBB", name: "ONE-SHOT", wardenId: anon.id });
    const done = auth.consumeMagicToken(auth.issueMagicToken("w@example.com", anon.id), anon);
    expect(done).toEqual({ warden: account, adopted: 1 });
    expect(roomsOf(db, account.id)).toEqual(["BBBBBB"]);
  });

  it("leaves a stranger's rooms alone when they open a link someone else requested", () => {
    const { db, auth } = setup();
    const requester = auth.createWarden();
    const victim = auth.createWarden();
    addRoom(db, { code: "CCCCCC", name: "MINE", wardenId: victim.id });
    const done = auth.consumeMagicToken(auth.issueMagicToken("attacker@example.com", requester.id), victim);
    expect(done?.warden.id).not.toBe(victim.id);
    expect(done?.adopted).toBe(0);
    expect(roomsOf(db, victim.id)).toEqual(["CCCCCC"]);
  });
});

describe("auth over HTTP", () => {
  const setup = async () => {
    const db = openDb(":memory:");
    const logs: string[] = [];
    const app = await buildServer({ db, auth: { secret: "s", publicBaseUrl: "https://ship.example", adminEmail: "Admin@Example.com" } });
    // Only our own messages: since fastify 5.12.7 the request lifecycle logs ({req}, {res} objects) arrive here too.
    app.log.warn = ((msg: unknown) => void (typeof msg === "string" && logs.push(msg))) as typeof app.log.warn;
    return { db, app, logs };
  };
  const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers["set-cookie"] ?? "").split(";")[0]!;
  const tokenFrom = (logs: string[]) => /token=([a-f0-9]+)/.exec(logs.at(-1) ?? "")![1]!;

  it("peeks without minting, mints a Secure HttpOnly cookie otherwise", async () => {
    const { app, db } = await setup();
    expect((await app.inject("/api/auth/me?peek=1")).json()).toEqual({ warden: null });
    expect((db.prepare("SELECT COUNT(*) AS n FROM wardens").get() as { n: number }).n).toBe(0);
    const res = await app.inject("/api/auth/me");
    expect(res.headers["set-cookie"]).toMatch(new RegExp(`^${SESSION_COOKIE}=.+; HttpOnly; SameSite=Lax; .*Secure$`));
    expect(res.json()).toEqual({ warden: { email: null, admin: false, rooms: { total: 0, live: 0 } }, lan: ["https://ship.example"] });
    const again = await app.inject({ url: "/api/auth/me?peek=1", headers: { cookie: cookieOf(res) } });
    expect(again.json().warden).not.toBeNull();
  });

  it("signs in by link: POST confirm only, rooms adopted, admin recognized, logout ends it", async () => {
    const { app, db, logs } = await setup();
    const anon = cookieOf(await app.inject("/api/auth/me"));
    const anonId = (db.prepare("SELECT id FROM wardens").get() as { id: string }).id;
    addRoom(db, { code: "DDDDDD", name: "LIVE ONE", wardenId: anonId, status: "live" });

    const sent = await app.inject({ method: "POST", url: "/api/auth/magic-link", headers: { cookie: anon }, payload: { email: " ADMIN@example.com ", lang: "es" } });
    // No email service here: the link went to the log, and the page is told so.
    expect(sent.json()).toEqual({ sent: true, mail: false });
    expect(logs.at(-1)).toContain("https://ship.example/signin/confirm?token=");
    const token = tokenFrom(logs);

    // The confirm page's GET has no side effects.
    const peek = await app.inject({ url: `/api/auth/link?token=${token}`, headers: { cookie: anon } });
    expect(peek.json()).toEqual({ email: "admin@example.com", otherBrowser: false });
    expect((await app.inject({ url: `/api/auth/link?token=${token}` })).json().otherBrowser).toBe(true);

    const done = await app.inject({ method: "POST", url: "/api/auth/callback", headers: { cookie: anon }, payload: { token } });
    expect(done.json()).toEqual({ email: "admin@example.com", adopted: 1 });
    const signedIn = cookieOf(done);
    const me = await app.inject({ url: "/api/auth/me?peek=1", headers: { cookie: signedIn } });
    expect(me.json()).toEqual({ warden: { email: "admin@example.com", admin: true, rooms: { total: 1, live: 1 } } });
    expect(await app.inject({ url: "/api/auth/me?peek=1", headers: { cookie: anon } }).then((r) => r.json())).toEqual({ warden: null });

    expect((await app.inject({ method: "POST", url: "/api/auth/callback", payload: { token } })).statusCode).toBe(404);
    expect((await app.inject({ url: `/api/auth/link?token=${token}` })).statusCode).toBe(404);

    const out = await app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie: signedIn } });
    expect(out.headers["set-cookie"]).toContain("Max-Age=0");
    expect((await app.inject({ url: "/api/auth/me?peek=1", headers: { cookie: signedIn } })).json()).toEqual({ warden: null });
  });

  it("a logout with no cookie clears nothing, so a cross-site form can't sign a Warden out", async () => {
    const { app } = await setup();
    const out = await app.inject({ method: "POST", url: "/api/auth/logout", headers: { "content-type": "text/plain" }, payload: "" });
    expect(out.statusCode).toBe(200);
    expect(out.headers["set-cookie"]).toBeUndefined();
  });

  it("rejects a bad email and budgets links per address", async () => {
    const { app } = await setup();
    const send = (email: string) => app.inject({ method: "POST", url: "/api/auth/magic-link", payload: { email } });
    expect((await send("m.hale@example")).json()).toEqual({ code: "BAD_EMAIL" });
    for (let i = 0; i < 3; i++) expect((await send("x@example.com")).statusCode).toBe(200);
    const limited = await send("x@example.com");
    expect(limited.statusCode).toBe(429);
    expect(limited.json().retryInMs).toBeGreaterThan(0);
  });
});

describe("an instance with nothing set", () => {
  it("keeps the cookie secret it made, so a restart signs nobody out", () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "4tl45-secret-")), "data", "session-secret");
    const first = keptSecret(file);
    expect(first).toMatch(/^[\w-]{43}$/);
    expect(keptSecret(file)).toBe(first);
  });

  it("offers the console its public address, its own on a loopback base, and none from inside a container", () => {
    expect(lanAddresses("https://ship.example/", false)).toEqual(["https://ship.example"]);
    expect(lanAddresses("http://192.168.1.20:8080", true)).toEqual(["http://192.168.1.20:8080"]);
    expect(lanAddresses("http://localhost:8080", true, "")).toEqual([]);
    expect(lanAddresses("http://localhost:8080", true, "DESKTOP-GVLICGC")).toEqual(["http://desktop-gvlicgc.local:8080"]);
    expect(["192.168.56.1", "172.25.192.1", "192.168.1.60"].sort((a, b) => lanRank(a) - lanRank(b))[0]).toBe("192.168.1.60");
    for (const a of lanAddresses("http://127.0.0.1:8080", false)) expect(a).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
  });
});
