import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildServer } from "../src/http.js";

function fakeDist(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "4tl45-dist-"));
  mkdirSync(path.join(dir, "assets"));
  writeFileSync(path.join(dir, "index.html"), "<!doctype html><title>4TL45-9000</title>");
  writeFileSync(path.join(dir, "assets", "app-abc.js"), "export {}");
  return dir;
}

describe("http", () => {
  it("answers /healthz with security headers", async () => {
    const app = await buildServer();
    const res = await app.inject("/healthz");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "SYSTEMS ONLINE" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("serves the shell for page routes, never for missing files", async () => {
    const app = await buildServer({ clientDist: fakeDist() });

    const page = await app.inject("/warden/room/abc/ops");
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("4TL45-9000");
    expect(page.headers["cache-control"]).toBe("no-cache");

    const asset = await app.inject("/assets/app-abc.js");
    expect(asset.headers["cache-control"]).toContain("immutable");

    expect((await app.inject("/assets/gone-123.js")).statusCode).toBe(404);
    expect((await app.inject("/api/nothing")).statusCode).toBe(404);
  });
});
