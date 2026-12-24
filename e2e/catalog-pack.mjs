// The e2e catalog pack: the generic pack with an invented skill tree in place of its own, kit tables, and a panic, a wound and a death
// entry (no book text), so the catalog paths (the wizard's tree and table rolls, the editor's catalog check, the takeovers'
// entries) run in CI, where the private pack never is. Written to CONTENT_PACK_DIR before the second e2e server boots
// (playwright.config.ts).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const generic = JSON.parse(readFileSync(path.join(root, "content-packs/generic/pack.json"), "utf8"));
const out = path.resolve(root, process.env.CONTENT_PACK_DIR ?? "test-results/e2e-catalog-pack");

const skill = (id, en, tier, prereqs = []) => ({ id, name: { en }, tier, prereqs });
const skills = [
  skill("cooking", "Cooking", "trained"),
  skill("welding", "Welding", "trained"),
  skill("cartography", "Cartography", "trained"),
  skill("bookkeeping", "Bookkeeping", "trained"),
  skill("gardening", "Gardening", "trained"),
  skill("fusion-cuisine", "Fusion Cuisine", "expert", ["cooking"]),
  skill("hull-repair", "Hull Repair", "expert", ["welding"]),
  skill("navigation", "Navigation", "expert", ["cartography"]),
  skill("auditing", "Auditing", "expert", ["bookkeeping"]),
  skill("starship-design", "Starship Design", "master", ["hull-repair"]),
  skill("deep-space-routing", "Deep Space Routing", "master", ["navigation"])
];

// Table dice read from 0, as the book's do: a d10 table covers 0–9, a d100 one 0–99.
const entry = (from, to, en, effects = [], es) => ({ from, to, title: es ? { en, es } : { en }, text: { en }, effects });
const gear = [
  // Some in Spanish too, as a pack may give them: a Spanish crew file reads them so (M7).
  { type: "armor", name: { en: "Galley apron", es: "Delantal de cocina" }, ap: 1, dr: 0 },
  { type: "weapon", name: { en: "Cleaver", es: "Cuchilla" }, damage: "1d10", woundType: "bleeding", antiArmor: false, capacity: null, range: "adjacent", shots: null, spareMags: 0 },
  { type: "weapon", name: { en: "Rivet gun" }, damage: "1d10", woundType: "gunshot", antiArmor: false, capacity: 4, range: "close", shots: 4, spareMags: 1 },
  { type: "item", name: { en: "Spice tin", es: "Lata de especias" }, qty: 1 }
];

const pack = {
  ...generic,
  id: "e2e-catalog",
  name: "E2E catalog",
  // The Marine's two fixed skills are named, as a real catalog names them; the other classes keep open slots.
  classes: generic.classes.map((c) =>
    c.id === "marine" ? { ...c, skills: { ...c.skills, fixed: [{ tier: "trained", skillId: "cooking" }, { tier: "trained", skillId: "welding" }] } } : c
  ),
  skills,
  tables: {
    loadouts: Object.fromEntries(generic.classes.map((c) => [c.id, [entry(0, 9, "Galley kit", gear)]])),
    trinkets: [entry(0, 99, "A brass compass", [], "Una brújula de latón")],
    patches: [entry(0, 99, "Graveyard shift", [], "Turno de noche")],
    panic: [{ from: 1, to: 20, title: { en: "Static in the ears" }, text: { en: "The hum of the hull gets louder. Nothing else changes." }, effects: [] }],
    wounds: { gunshot: [{ from: 0, to: 9, title: { en: "A clean graze" }, text: { en: "It stings. The suit took most of it." }, effects: [] }] },
    death: [{ from: 0, to: 9, title: { en: "A thread of pulse" }, text: { en: "The monitor finds a beat, faint and slow." }, effects: [] }]
  }
};

mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, "pack.json"), JSON.stringify(pack, null, 2));
