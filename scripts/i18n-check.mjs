#!/usr/bin/env node
// CI gate (PRD §0 rule 4): EN and ES carry the same keys and the same {{vars}}, and every key the
// client asks for with t(...) exists, wherever it sits in the first argument (t(a ? "x.y" : "x.z") too), and no
// .tsx writes words straight into its JSX outside a short list that reads the same in both languages.
// Dynamic families (t(`a.${x}`)) need at least one key under the stem.

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const localeDir = path.join(root, "apps/client/src/locales");
const srcDir = path.join(root, "apps/client/src");

const load = (name) => JSON.parse(readFileSync(path.join(localeDir, `${name}.json`), "utf8"));
const en = load("en");
const es = load("es");
const problems = [];

for (const key of Object.keys(en)) if (!(key in es)) problems.push(`missing in es: ${key}`);
for (const key of Object.keys(es)) if (!(key in en)) problems.push(`missing in en: ${key}`);

const vars = (s) => [...String(s).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort().join(",");
for (const [key, value] of Object.entries(en)) {
  if (key in es && vars(value) !== vars(es[key])) problems.push(`interpolation mismatch: ${key}`);
  if (!String(value).trim() || !String(es[key] ?? "x").trim()) problems.push(`empty string: ${key}`);
}

const files = [];
(function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full);
    else if (/\.tsx?$/.test(entry)) files.push(full);
  }
})(srcDir);

/** The first argument of each t( call, up to its top-level `,` or `)`, strings and nesting skipped over. */
function firstArgs(source) {
  const args = [];
  for (const m of source.matchAll(/\bt\(/g)) {
    let arg = "";
    let depth = 0;
    let quote = null;
    for (let i = m.index + 2; i < source.length; i++) {
      const ch = source[i];
      arg += ch;
      if (quote) {
        if (ch === "\\") arg += source[++i] ?? "";
        else if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'" || ch === "`") quote = ch;
      else if ("([{".includes(ch)) depth++;
      else if (")]}".includes(ch) && depth-- === 0) break;
      else if (ch === "," && depth === 0) break;
    }
    args.push(arg);
  }
  return args;
}

const keys = Object.keys(en);
/** Text the same in both languages: keycaps (PRD #61), file formats and units, the name, the boards' OK and VS. */
const LITERALS = new Set(["Esc", "Ctrl", "Ctrl ↵", "Ctrl S", "Shift", "Shift ↵", "Space", "Tab", "4TL45", "4TL45-9000", "OK", "VS", "PNG · JPEG · WEBP · GIF", "≤ 8 MB", "1280 PX"]);
for (const file of files) {
  const source = readFileSync(file, "utf8");
  const rel = path.relative(root, file);
  // A key-shaped string (it has a dot) anywhere in the first argument: t("a.b"), t(x ? "a.b" : "a.c").
  for (const arg of firstArgs(source)) {
    for (const m of arg.matchAll(/"([A-Za-z0-9_]+\.[A-Za-z0-9_.]+)"/g)) {
      if (!(m[1] in en)) problems.push(`${rel}: unknown key t("${m[1]}")`);
    }
  }
  for (const m of source.matchAll(/\bt\(\s*`([A-Za-z0-9_.]*)\$\{/g)) {
    const stem = m[1];
    if (stem && !keys.some((k) => k.startsWith(stem))) problems.push(`${rel}: unknown key family t(\`${stem}\${…}\`)`);
  }
  // Words written straight into JSX, outside t(): text running into a closing tag on one line, `<label>SLUG</label>`.
  // shortcut: misses text followed by another tag or split over lines; a JSX parse if one slips through.
  if (file.endsWith(".tsx")) {
    for (const m of source.matchAll(/>([^<>{}\n;=()]*[A-Za-zÁÉÍÓÚÑáéíóúñ]{2}[^<>{}\n;=()]*)<\//g)) {
      if (!LITERALS.has(m[1].trim())) problems.push(`${rel}:${source.slice(0, m.index).split("\n").length}: text outside t(): "${m[1].trim()}"`);
    }
  }
}

// Release notes (HOM-02): every <version>.en.md has its .es.md, and the other way round.
const notes = new Set(readdirSync(path.join(root, "content/updates")));
for (const f of notes) {
  const m = /^(.+)\.(en|es)\.md$/.exec(f);
  const other = m && `${m[1]}.${m[2] === "en" ? "es" : "en"}.md`;
  if (other && !notes.has(other)) problems.push(`content/updates: missing ${other}`);
}

if (problems.length) {
  console.error(`i18n check failed (${problems.length}):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`i18n OK: ${keys.length} keys in en + es, ${files.length} source files scanned`);
