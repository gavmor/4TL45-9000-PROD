#!/usr/bin/env node
// Leak guard (PRD §6.4): no tracked path under private/ or named mothership-1e, and, when the private pack
// is present on this machine, no tracked text file carrying a string of 24+ characters from it. Matched by words, not
// bytes (deep review R-017): case, punctuation, line wrapping, JSON escapes and a string split by "+" don't hide a copy,
// and a long entry is also caught by any eight words in a row of it.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const PRIVATE_PACK = path.join(root, "private/content-pack/mothership-1e");
const MIN = 24;
const WINDOW = 8;
/** A text as its words: lower case, letters and digits only, a JSON escape (\n, \t) a break. */
const words = (text) => text.toLowerCase().replace(/\\[nrt]/g, " ").split(/[^\p{L}\p{N}]+/u).filter(Boolean);

const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
const problems = [];

for (const file of tracked) {
  if (file.startsWith("private/") || file.includes("mothership-1e")) problems.push(`tracked private path: ${file}`);
}

function collect(value, into) {
  if (typeof value === "string") {
    const s = value.trim();
    if (s.length >= MIN) into.add(s);
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value)) collect(v, into);
  }
}
// The private pack builds on the generic one, so it repeats our own words (the presets, the reference card): a string
// in both is exempt, unless it is also one of the book's (tables, skills, catalog, trauma text). So a book string
// copied into the generic pack still fails.
const ours = new Set();
collect(JSON.parse(readFileSync(path.join(root, "content-packs/generic/pack.json"), "utf8")), ours);
const strings = new Set();
const book = new Set();
(function walk(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full);
    else if (entry.endsWith(".json")) {
      const pack = JSON.parse(readFileSync(full, "utf8"));
      collect(pack, strings);
      collect([pack.tables, pack.skills, pack.catalog, pack.classes?.map((c) => c.trauma)], book);
    }
  }
})(PRIVATE_PACK);
for (const s of ours) if (!book.has(s)) strings.delete(s);

// Each string as runs of words: a short one whole, a long one as every window of WINDOW words. Keyed by run length.
const needles = new Map();
for (const s of strings) {
  const w = words(s);
  // A string of no words (a rule of dashes) is no text to copy: as an empty needle it matched every file.
  if (!w.length) continue;
  const n = Math.min(w.length, WINDOW);
  if (!needles.has(n)) needles.set(n, new Set());
  for (let i = 0; i + n <= w.length; i++) needles.get(n).add(w.slice(i, i + n).join(" "));
}

if (strings.size) {
  // shortcut: reads the working tree, not the index, so a leak staged and then deleted unstaged slips past the
  // pre-commit hook; read the staged blobs (git cat-file --batch) if that ever matters.
  for (const file of tracked) {
    if (!existsSync(path.join(root, file))) continue; // deleted but not staged: the same ceiling as above
    const buf = readFileSync(path.join(root, file));
    if (buf.includes(0)) continue; // binary
    const w = words(buf.toString("utf8"));
    const hits = new Set();
    for (const [n, set] of needles) for (let i = 0; i + n <= w.length; i++) if (set.has(w.slice(i, i + n).join(" "))) hits.add(w.slice(i, i + n).join(" "));
    if (hits.size) problems.push(`${file}: contains private pack text "${[...hits][0].slice(0, 40)}…" (${hits.size} runs)`);
  }
}

if (problems.length) {
  console.error(`pack guard failed (${problems.length}):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`pack guard OK: ${tracked.length} tracked files, ${strings.size ? `${strings.size} private strings checked` : "no private pack on this machine"}`);
