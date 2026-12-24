import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";

// pack-guard (PRD §6.4) in a throwaway repo with an invented private pack: a copy of a pack string is caught however
// it was pasted (deep review R-017). The sentences are made up for this test.

const SPANNER = "A gleaming crimson spanner that never rusts, ever.";
const LONG = 'The reactor hums a lullaby in the dark. Then it whispers "zorp" to anyone who listens, and the lights flicker twice.';
const dir = mkdtempSync(path.join(tmpdir(), "pack-guard-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const put = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
};

it("catches a pack string pasted verbatim, JSON-escaped, in part, split by + or re-wrapped; our own words pass", () => {
  put("scripts/pack-guard.mjs", readFileSync(new URL("../../../scripts/pack-guard.mjs", import.meta.url), "utf8"));
  put(".gitignore", "private/\n");
  put("content-packs/generic/pack.json", JSON.stringify({ id: "generic" }));
  put("private/content-pack/mothership-1e/pack.json", JSON.stringify({ skills: [{ name: { en: SPANNER } }], tables: { x: [{ text: { en: LONG } }] } }));
  put("src/control.ts", `export const x = "${SPANNER}";`);
  put("src/escaped.json", JSON.stringify({ text: LONG.replace(". Then", ".\nThen") }));
  put("src/partial.ts", '// then it whispers "zorp" to anyone who listens, and the lights');
  put("src/split.ts", 'export const s = "A gleaming crimson spanner " + "that never rusts, ever.";');
  put("src/wrap.md", "A Gleaming Crimson Spanner that\nnever rusts, ever.\n");
  put("src/clean.ts", 'export const ok = "A spanner of our own, gleaming but not crimson, that rusts.";');
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["add", "."], { cwd: dir });

  const run = spawnSync(process.execPath, ["scripts/pack-guard.mjs"], { cwd: dir, encoding: "utf8" });
  expect(run.status).toBe(1);
  for (const f of ["control.ts", "escaped.json", "partial.ts", "split.ts", "wrap.md"]) expect(run.stderr).toContain(`src/${f}:`);
  expect(run.stderr).not.toContain("clean.ts");
});

it("a pack string with no words in it (a rule of dashes) flags nothing", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "pack-guard-"));
  try {
    const write = (file: string, text: string) => {
      mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
      writeFileSync(path.join(repo, file), text);
    };
    write("scripts/pack-guard.mjs", readFileSync(new URL("../../../scripts/pack-guard.mjs", import.meta.url), "utf8"));
    write(".gitignore", "private/\n");
    write("content-packs/generic/pack.json", JSON.stringify({ id: "generic" }));
    write("private/content-pack/mothership-1e/pack.json", JSON.stringify({ tables: { x: [{ text: { en: "-".repeat(30) } }] } }));
    write("src/clean.ts", 'export const ok = "Our own words.";');
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["add", "."], { cwd: repo });
    const run = spawnSync(process.execPath, ["scripts/pack-guard.mjs"], { cwd: repo, encoding: "utf8" });
    expect(run.stderr).not.toContain("clean.ts");
    expect(run.status).toBe(0);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
