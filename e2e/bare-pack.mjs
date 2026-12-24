// The e2e bare pack: the generic pack without its skill tree (PRD #85), as a pack that names no skill. The first e2e
// server runs on it, so the paths such a pack takes (skills typed by hand, ROOM's SKILL LIST) keep their tests; the
// tree runs on the second server (e2e/catalog-pack.mjs). Written to test-results/e2e-bare-pack before the server boots.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const generic = JSON.parse(readFileSync(path.join(root, "content-packs/generic/pack.json"), "utf8"));
const out = path.resolve(root, "test-results/e2e-bare-pack");
const classes = generic.classes.map((c) => ({ ...c, skills: { ...c.skills, fixed: c.skills.fixed.map((f) => ({ ...f, skillId: null })) } }));

mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, "pack.json"), JSON.stringify({ ...generic, id: "e2e-bare", name: "E2E bare", classes, skills: [] }, null, 2));
