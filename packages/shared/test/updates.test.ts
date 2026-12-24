import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildReleases, parseNotes } from "../src/updates.js";

const note = "date: 2026-01-01\n## NEW\n- x";

describe("release notes", () => {
  it("parses sections and rejects malformed notes", () => {
    const text = "date: 2026-09-22\n\n## NEW\n- A\n- B\n## FIXED\n- C\n";
    expect(parseNotes(text, "f")).toEqual({ date: "2026-09-22", notes: { new: ["A", "B"], changed: [], fixed: ["C"] } });
    expect(() => parseNotes("## NEW\n- A", "f")).toThrow(/date/);
    expect(() => parseNotes("date: 2026-01-01\n## MISC\n- A", "f")).toThrow(/section/);
    expect(() => parseNotes("date: 2026-01-01\nloose text", "f")).toThrow(/unexpected/);
  });

  it("orders releases newest first by version number, and fails on a missing language", () => {
    const files = { "a/0.9.0.en.md": note, "a/0.9.0.es.md": note, "a/0.10.0.en.md": note, "a/0.10.0.es.md": note };
    expect(buildReleases(files).map((r) => r.version)).toEqual(["0.10.0", "0.9.0"]);
    expect(() => buildReleases({ ...files, "a/1.0.0.en.md": note })).toThrow(/1\.0\.0\.es\.md/);
  });

  it("the repo's notes are valid", () => {
    const dir = path.resolve(import.meta.dirname, "../../../content/updates");
    const files = Object.fromEntries(readdirSync(dir).map((f) => [f, readFileSync(path.join(dir, f), "utf8")]));
    expect(buildReleases(files).length).toBeGreaterThan(0);
  });
});
