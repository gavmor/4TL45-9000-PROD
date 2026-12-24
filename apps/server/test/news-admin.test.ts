import { describe, expect, it } from "vitest";
import { Auth } from "../src/auth.js";
import { openDb } from "../src/db.js";
import { buildServer } from "../src/http.js";

// The news editor API (HOM-03): admin only, validated, and rendered through the public sanitizer.

const setup = async () => {
  const db = openDb(":memory:");
  const app = await buildServer({ db, auth: { secret: "s", publicBaseUrl: "http://localhost", adminEmail: "admin@example.com" } });
  const auth = new Auth(db, "s");
  const cookie = (email: string | null) => ({ cookie: `atl45_sid=${auth.startSession(auth.createWarden(email).id)}` });
  return { app, admin: cookie("admin@example.com"), other: cookie("other@example.com"), anon: cookie(null) };
};

const post = {
  slug: "maintenance-oct-3",
  titleEn: "Maintenance on 3 October",
  titleEs: "",
  bodyEn: "Rooms stay **intact**.",
  bodyEs: "",
  pinned: false,
  status: "draft",
  publishAt: null
};

describe("admin news API", () => {
  it("answers 403 to anyone but the admin", async () => {
    const { app, other, anon } = await setup();
    for (const headers of [{}, anon, other]) {
      expect((await app.inject({ url: "/api/admin/news", headers })).statusCode).toBe(403);
      expect((await app.inject({ method: "POST", url: "/api/admin/news", headers, payload: post })).statusCode).toBe(403);
      expect((await app.inject({ method: "DELETE", url: "/api/admin/news/x", headers })).statusCode).toBe(403);
      expect((await app.inject({ method: "POST", url: "/api/admin/preview", headers, payload: { md: "x" } })).statusCode).toBe(403);
    }
  });

  it("creates a draft, publishes it (dated now), renames it, and deletes it", async () => {
    const { app, admin } = await setup();
    const created = await app.inject({ method: "POST", url: "/api/admin/news", headers: admin, payload: post });
    expect(created.json()).toMatchObject({ slug: "maintenance-oct-3", status: "draft", publishAt: null });
    expect((await app.inject("/api/news")).json()).toEqual([]);

    const published = await app.inject({
      method: "PUT",
      url: "/api/admin/news/maintenance-oct-3",
      headers: admin,
      payload: { ...post, slug: "maintenance", status: "published", pinned: true }
    });
    expect(published.json()).toMatchObject({ slug: "maintenance", status: "published", pinned: true });
    expect(published.json().publishAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    const home = (await app.inject("/api/news")).json();
    expect(home).toMatchObject([{ slug: "maintenance", pinned: true, title: { en: "Maintenance on 3 October", es: "Maintenance on 3 October" } }]);
    expect((await app.inject("/api/news/maintenance")).json().html.en).toContain("<strong>intact</strong>");

    expect((await app.inject({ method: "DELETE", url: "/api/admin/news/maintenance", headers: admin })).json()).toEqual({ ok: true });
    expect((await app.inject("/api/news")).json()).toEqual([]);
    expect((await app.inject({ method: "DELETE", url: "/api/admin/news/maintenance", headers: admin })).statusCode).toBe(404);
  });

  it("stores a scheduled date as UTC to the second and keeps it off Home until then", async () => {
    const { app, admin } = await setup();
    const res = await app.inject({
      method: "POST",
      url: "/api/admin/news",
      headers: admin,
      payload: { ...post, status: "published", publishAt: "2999-10-01T08:00:00.000+02:00" }
    });
    expect(res.json().publishAt).toBe("2999-10-01T06:00:00Z");
    expect((await app.inject("/api/news")).json()).toEqual([]);
  });

  it("rejects bad slugs, a missing EN title and a taken slug", async () => {
    const { app, admin } = await setup();
    const send = (payload: object, method: "POST" | "PUT" = "POST", url = "/api/admin/news") =>
      app.inject({ method, url, headers: admin, payload: { ...post, ...payload } });
    for (const slug of ["Has-Caps", "release-0.9.2", "a--b", "-a", ""]) expect((await send({ slug })).json()).toMatchObject({ code: "INVALID", fields: ["slug"] });
    expect((await send({ titleEn: "  " })).json()).toMatchObject({ fields: ["titleEn"] });
    await send({ slug: "one" });
    await send({ slug: "two" });
    expect((await send({ slug: "one" })).statusCode).toBe(409);
    expect((await send({ slug: "two" }, "PUT", "/api/admin/news/one")).json()).toEqual({ code: "SLUG_TAKEN", fields: ["slug"] });
    expect((await send({ slug: "one" }, "PUT", "/api/admin/news/one")).statusCode).toBe(200);
    expect((await send({ slug: "three" }, "PUT", "/api/admin/news/nope")).statusCode).toBe(404);
  });

  it("previews Markdown through the same sanitizer as the public page", async () => {
    const { app, admin } = await setup();
    const res = await app.inject({ method: "POST", url: "/api/admin/preview", headers: admin, payload: { md: "<script>x</script>\n\n[a](javascript:alert(1))" } });
    expect(res.json().html).not.toMatch(/<script|href="javascript/);
  });
});
