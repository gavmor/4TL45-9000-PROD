#!/usr/bin/env node
// CI gate (Andrés' rule, 2026-10-01): docs/web-flow.drawio must name every page route, API endpoint, socket message and table
// the code has, so the diagram can't silently fall behind. It checks names, not arrows: edges stay a review job.
// Usage: node scripts/flow-check.mjs [diagram]

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = (p) => readFileSync(path.resolve(root, p), "utf8");
const diagramFile = process.argv[2] ?? "docs/web-flow.drawio";
// Labels are HTML inside XML attributes: drop the escaped tags (&lt;b&gt;) so "<b>/</b>" reads as " / ".
const diagram = read(diagramFile).replace(/&lt;.*?&gt;/g, " ");

const found = [];
// Page routes: the client's router.
const main = read("apps/client/src/main.tsx");
for (const m of main.matchAll(/path === "([^"]+)"/g)) found.push(["page", m[1]]);
for (const m of main.matchAll(/\/\^\\\/(\w+)\\\/\(\[\^\/\]\+\)\$\//g)) found.push(["page", `/${m[1]}/:slug`]);
// The room console: one route per module (/warden/room/:id/ops …).
for (const m of main.matchAll(/\/\^\\\/warden\\\/room\\\/\(\[\^\/\]\+\)\\\/\(([a-z|]+)\)\$\//g)) {
  for (const module of m[1].split("|")) found.push(["page", `/warden/room/:id/${module}`]);
}
// API: every route the server registers.
const src = path.join(root, "apps/server/src");
for (const f of readdirSync(src).filter((f) => f.endsWith(".ts"))) {
  // A route's type parameter may nest one level (`<{ Querystring: Record<string, string> }>`): it once hid a route.
  for (const m of read(path.join(src, f)).matchAll(/app\.(get|post|put|patch|delete)(?:<(?:[^<>]|<[^<>]*>)*>)?\(\s*"([^"]+)"/g)) {
    found.push(["endpoint", `${m[1].toUpperCase()} ${m[2]}`]);
  }
}
// Live connection: every intent a client may send (the contract, plus the join) and every event the server emits.
// Intents spreads one literal per area (`...CharacterIntents`): follow every spread, wherever it lives.
const sharedSrc = readdirSync(path.join(root, "packages/shared/src")).filter((f) => f.endsWith(".ts")).map((f) => read(`packages/shared/src/${f}`));
const intentsOf = (name) => {
  for (const src of sharedSrc) {
    const start = src.indexOf(`export const ${name} = {`);
    if (start < 0) continue;
    const contract = src.slice(start, src.indexOf("} as const;", start));
    for (const m of contract.matchAll(/^\s*"([a-z]+:[a-z-]+)":/gm)) found.push(["intent", m[1]]);
    for (const m of contract.matchAll(/^\s*\.\.\.(\w+)/gm)) intentsOf(m[1]);
    return;
  }
  throw new Error(`flow-check: no intent literal named ${name} in packages/shared/src`);
};
intentsOf("Intents");
found.push(["intent", "room:join"], ["intent", "state:resync"]);
for (const m of read("apps/server/src/gateway.ts").matchAll(/\.emit\("([a-z]+:[a-z-]+)"/g)) found.push(["server event", m[1]]);
// Data: every table in the schema.
for (const m of read("apps/server/src/db.ts").matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)) found.push(["table", m[1]]);

// The router compares some paths twice (the banner, the admin crumb): one entry each.
const want = [...new Map(found.map((w) => [w.join(" "), w])).values()];
const named = (s) => new RegExp(`(^|[^\\w/:.-])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w/:.-])`).test(diagram);
const missing = want.filter(([, s]) => !named(s));

if (missing.length) {
  console.error(`flow check failed: ${diagramFile} doesn't name ${missing.length} thing(s) the code has:`);
  for (const [kind, s] of missing) console.error(`  - ${kind}: ${s}`);
  console.error("Update the diagram (skill: drawio) in the same change.");
  process.exit(1);
}
const count = (k) => want.filter(([kind]) => kind === k).length;
console.log(`flow OK: ${count("page")} pages, ${count("endpoint")} endpoints, ${count("intent")} intents, ${count("server event")} server events, ${count("table")} tables named in ${diagramFile}`);
