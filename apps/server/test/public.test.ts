import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../src/db.js";
import { buildServer } from "../src/http.js";
import { render } from "../src/public.js";
import { createTelemetry } from "../src/telemetry.js";
import { addRoom } from "./fixtures.js";

function seeded() {
  const db = openDb(":memory:");
  const add = db.prepare(
    "INSERT INTO news (slug, title_en, title_es, body_en, body_es, author, pinned, status, publish_at, updated_at) VALUES (?, ?, ?, ?, ?, 'M. HALE', ?, ?, ?, '2026-01-01T00:00:00Z')"
  );
  add.run("old", "Old", "Viejo", "First *para*\nover two lines.\n\nSecond.", "Primero.", 0, "published", "2026-08-01T00:00:00Z");
  add.run("pinned", "Pinned", "", "Pinned body.", "", 1, "published", "2026-07-01T00:00:00Z");
  add.run("draft", "Draft", "", "x", "", 0, "draft", "2026-08-01T00:00:00Z");
  add.run("future", "Future", "", "x", "", 0, "published", "2999-01-01T00:00:00Z");
  add.run(
    "xss",
    "XSS",
    "",
    '<script>alert(1)</script>\n\n[click](javascript:alert(1)) <img src=x onerror=alert(1)>',
    "",
    0,
    "published",
    "2026-06-01T00:00:00Z"
  );
  addRoom(db, { code: "R7KQ2M", name: "MV KESTREL DRIFT" });
  return db;
}

describe("news", () => {
  it("lists published posts only, pinned first, both languages, ES falling back to EN", async () => {
    const app = await buildServer({ db: seeded() });
    const list = (await app.inject("/api/news")).json();
    expect(list.map((p: { slug: string }) => p.slug)).toEqual(["pinned", "old", "xss"]);
    expect(list[1]).toMatchObject({ date: "2026-08-01", title: { en: "Old", es: "Viejo" }, excerpt: { en: "First para over two lines." } });
    expect(list[0].title.es).toBe("Pinned");
  });

  it("renders a post with its lede, and 404s drafts and unknown slugs", async () => {
    const app = await buildServer({ db: seeded() });
    const post = (await app.inject("/api/news/old")).json();
    expect(post.html.en).toContain('<p class="doc__lede">First <em>para</em>\nover two lines.</p>');
    expect((await app.inject("/api/news/draft")).statusCode).toBe(404);
    expect((await app.inject("/api/news/nope")).statusCode).toBe(404);
  });

  it("escapes raw HTML and drops javascript: links (XSS)", async () => {
    const app = await buildServer({ db: seeded() });
    const html: string = (await app.inject("/api/news/xss")).json().html.en;
    expect(html).not.toMatch(/<script|<img|href="javascript/i);
    expect(html).toContain("&lt;script&gt;");
  });

  it("renders no images: a post can't make readers' browsers fetch from another site (NFR-06, external review F-08)", () => {
    for (const md of ["![p](https://tracker.example/p.png)", "![p](//tracker.example/p.png)", "![p][x]\n\n[x]: https://tracker.example/p.png"]) {
      expect(render(md)).not.toMatch(/<img/i);
    }
  });

  it("lists at most ten posts (Home shows three)", async () => {
    const db = openDb(":memory:");
    const add = db.prepare("INSERT INTO news (slug, title_en, title_es, body_en, body_es, author, pinned, status, publish_at, updated_at) VALUES (?, 'T', '', 'B', '', 'A', 0, 'published', ?, '2026-01-01T00:00:00Z')");
    for (let i = 0; i < 12; i++) add.run(`p${i}`, `2026-01-${String(i + 1).padStart(2, "0")}T00:00:00Z`);
    const list = (await (await buildServer({ db })).inject("/api/news")).json() as { slug: string }[];
    expect(list.map((p) => p.slug)).toEqual(["p11", "p10", "p9", "p8", "p7", "p6", "p5", "p4", "p3", "p2"]);
  });
});

describe("room code check", () => {
  it("answers a known code with its name only, case-insensitively", async () => {
    const app = await buildServer({ db: seeded() });
    const res = await app.inject("/api/rooms/r7kq2m");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ code: "R7KQ2M", name: "MV KESTREL DRIFT" });
    expect((await app.inject("/api/rooms/X4R9TT")).json()).toEqual({ code: "NO_SUCH_VESSEL" });
    expect((await app.inject("/api/rooms/bad!")).statusCode).toBe(404);
  });

  it("locks an IP out after 12 failed checks a minute; successes don't count", async () => {
    const app = await buildServer({ db: seeded() });
    for (let i = 0; i < 5; i++) expect((await app.inject("/api/rooms/R7KQ2M")).statusCode).toBe(200);
    for (let i = 0; i < 12; i++) expect((await app.inject("/api/rooms/AAAAAA")).statusCode).toBe(404);
    const locked = await app.inject("/api/rooms/R7KQ2M");
    expect(locked.statusCode).toBe(429);
    expect(locked.json().retryInMs).toBeGreaterThan(0);
    await app.close();
  });
});

describe("behind a proxy (TRUST_PROXY)", () => {
  const guess = (app: Awaited<ReturnType<typeof buildServer>>, ip: string) =>
    app.inject({ url: "/api/rooms/AAAAAA", headers: { "x-forwarded-for": ip } });

  it("locks out the client that guessed, not everyone behind the tunnel", async () => {
    const app = await buildServer({ db: seeded(), trustProxy: 1 });
    for (let i = 0; i < 12; i++) await guess(app, "203.0.113.7");
    expect((await guess(app, "203.0.113.7")).statusCode).toBe(429);
    expect((await guess(app, "198.51.100.2")).statusCode).toBe(404);
  });

  it("ignores X-Forwarded-For when no proxy is trusted", async () => {
    const app = await buildServer({ db: seeded() });
    for (let i = 0; i < 12; i++) await guess(app, `203.0.113.${i}`);
    expect((await guess(app, "198.51.100.2")).statusCode).toBe(429);
  });
});

describe("page routes", () => {
  it("serves the shell with a 404 for unknown pages", async () => {
    const dist = mkdtempSync(path.join(tmpdir(), "4tl45-dist-"));
    mkdirSync(path.join(dist, "assets"));
    writeFileSync(path.join(dist, "index.html"), "<!doctype html><title>4TL45-9000</title>");
    const app = await buildServer({ clientDist: dist, db: seeded() });
    for (const ok of ["/", "/news/old", "/updates", "/privacy", "/join", "/warden", "/warden/settings", "/warden/room/r1/ops", "/crew", "/crew/character"])
      expect([ok, (await app.inject(ok)).statusCode]).toEqual([ok, 200]);
    // The console and the terminal are 404 past their own pages too (R-014).
    for (const bad of ["/warden/nowhere", "/warden/room/x/bogus", "/crew/nowhere", "/warden/settings/x"]) expect([bad, (await app.inject(bad)).statusCode]).toEqual([bad, 404]);
    const miss = await app.inject("/nowhere");
    expect(miss.statusCode).toBe(404);
    expect(miss.body).toContain("4TL45-9000");
    // A news page whose post doesn't exist (or isn't published yet) is a real 404 too, with the shell (HOM-04).
    for (const slug of ["nope", "draft", "future"]) {
      const res = await app.inject(`/news/${slug}`);
      expect([slug, res.statusCode, res.body.includes("4TL45-9000")]).toEqual([slug, 404, true]);
    }
  });

  it("reports what the instance collects on /api/privacy", async () => {
    expect((await (await buildServer({ db: seeded(), instance: { owner: "Moth" } })).inject("/api/privacy")).json()).toEqual({ telemetry: false, source: false, owner: "Moth" });
    // On as soon as either sender is (OPS-02).
    const on = await buildServer({ db: seeded(), telemetry: createTelemetry({ SENTRY_DSN: "https://k@sentry.example.com/1" }) });
    expect((await on.inject("/api/privacy")).json()).toEqual({ telemetry: true, source: false });
  });

  // OQ-40: the image packs its own source beside the client; only then does the footer offer it.
  it("says the source is on offer when the archive sits beside the client, and serves it", async () => {
    const dist = mkdtempSync(path.join(tmpdir(), "4tl45-dist-"));
    writeFileSync(path.join(dist, "source.tar.gz"), "tar");
    const app = await buildServer({ db: seeded(), clientDist: dist });
    expect((await app.inject("/api/privacy")).json()).toMatchObject({ source: true });
    expect((await app.inject("/source.tar.gz")).body).toBe("tar");
  });
});
