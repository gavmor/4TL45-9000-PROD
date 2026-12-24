// SPRITES-01, M6's curated sprite batch (PRD §7.8; Andrés' scope, 2026-10-22): twelve 16×16 token sprites drawn by
// the developer as masks, with their PHOSPHOR, SPRITE and SCHEMATIC sets derived by the library's own rules (icons-lib.js),
// as ICONS-01 was; and the SPRITE and SCHEMATIC sets of ICONS-03's objects, which were drawn PHOSPHOR only, derived
// from their PHOSPHOR SVGs. Writes SVGs and NOMINAL PNGs (1×, 4×) under docs/assets/icons/icons/.
// node scripts/sprites.mjs [--sheet]   (--sheet also renders test-results/sprites/sheet.png for the review)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, crc32 } from "node:zlib";
import "../docs/assets/icons/icons-lib.js";

const { grid, svg, STATES } = globalThis.ICONLIB;
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = join(root, "docs/assets/icons/icons");
const SETS = ["phosphor", "sprite", "schematic"];

/** id → [name, kind, depicts, mask]: busts for people, front or top views for monsters; row 15 and column 15 stay free for the drop shadow. */
export const TOKENS = {
  "tok.marine": ["MARINE", "crew", "Bust in a combat helmet with a visor band, armored shoulders", [
    "................",
    ".....######.....",
    "....#......#....",
    "...#........#...",
    "...##########...",
    "...#.######.#...",
    "...##########...",
    "....#......#....",
    ".....######.....",
    "..####....####..",
    ".#....#..#....#.",
    ".#....####....#.",
    ".#............#.",
    ".#............#.",
    ".##############.",
    "................"]],
  "tok.android": ["ANDROID", "crew", "Synthetic bust: smooth head with an antenna, square eyes, jointed neck", [
    "................",
    ".......#........",
    ".......#........",
    "....########....",
    "...#........#...",
    "...#.##..##.#...",
    "...#.##..##.#...",
    "...#........#...",
    "...#..####..#...",
    "....########....",
    "......#..#......",
    "..####.##.####..",
    ".#............#.",
    ".#............#.",
    ".##############.",
    "................"]],
  "tok.scientist": ["SCIENTIST", "crew", "Bust with goggles on the brow and a lab coat's V collar", [
    "................",
    ".....######.....",
    "....#......#....",
    "..############..",
    "..#.#..##..#.#..",
    "..############..",
    "...#........#...",
    "...#........#...",
    "....#......#....",
    ".....######.....",
    "...###.##.###...",
    "..#...#..#...#..",
    ".#.....##.....#.",
    ".#.....##.....#.",
    ".##############.",
    "................"]],
  "tok.teamster": ["TEAMSTER", "crew", "Bust in a hard hat with a brim, work-suit straps", [
    "................",
    "......####......",
    "....##....##....",
    "...#..#..#..#...",
    ".##############.",
    "...#........#...",
    "...#.##..##.#...",
    "...#........#...",
    "....#......#....",
    ".....######.....",
    "..####....####..",
    ".#...#....#...#.",
    ".#...#....#...#.",
    ".#...#....#...#.",
    ".##############.",
    "................"]],
  "tok.corporate": ["CORPORATE", "npc", "Bust with slicked hair, a suit's lapels and a tie", [
    "................",
    ".....######.....",
    "....########....",
    "...##.......#...",
    "...#........#...",
    "...#.##..##.#...",
    "...#........#...",
    "....#......#....",
    ".....######.....",
    "..###.#..#.###..",
    ".#...#.##.#...#.",
    ".#....#..#....#.",
    ".#....#..#....#.",
    ".#.....##.....#.",
    ".##############.",
    "................"]],
  "tok.security": ["SECURITY", "npc", "Bust in a peaked cap with a badge, a badge on the chest", [
    "................",
    "....########....",
    "...#...##...#...",
    "..############..",
    "...#........#...",
    "...#.##..##.#...",
    "...#........#...",
    "....#......#....",
    ".....######.....",
    "..####....####..",
    ".#............#.",
    ".#..###.......#.",
    ".#..#.#.......#.",
    ".#..###.......#.",
    ".##############.",
    "................"]],
  "tok.colonist": ["COLONIST", "npc", "Hooded figure: a face in the hood's opening, a cloak", [
    "................",
    "......####......",
    "....##....##....",
    "...#..####..#...",
    "..#..#....#..#..",
    "..#.#.#..#.#.#..",
    "..#.#......#.#..",
    "..#..#....#..#..",
    ".#....####....#.",
    ".#............#.",
    ".#............#.",
    ".#...#....#...#.",
    ".#...#....#...#.",
    ".#...#....#...#.",
    ".##############.",
    "................"]],
  "tok.medic": ["MEDIC", "npc", "Bust with a cross on the chest", [
    "................",
    ".....######.....",
    "....#......#....",
    "...#........#...",
    "...#.##..##.#...",
    "...#........#...",
    "....#......#....",
    ".....######.....",
    "......#..#......",
    "..####....####..",
    ".#.....##.....#.",
    ".#...######...#.",
    ".#...######...#.",
    ".#.....##.....#.",
    ".##############.",
    "................"]],
  "tok.creature": ["CREATURE", "monster", "Horned beast's head from the front: slanted eyes, a mouth of teeth", [
    "................",
    ".#............#.",
    ".##..........##.",
    "..##.######.##..",
    "...##......##...",
    "...#.##..##.#...",
    "...#..#..#..#...",
    "..#..........#..",
    "..#.########.#..",
    "..#.#.#..#.#.#..",
    "..#..#.##.#..#..",
    "..#.########.#..",
    "...#........#...",
    "....##....##....",
    "......####......",
    "................"]],
  "tok.crawler": ["CRAWLER", "monster", "Many-legged crawler from above: a body, a head with two eyes, four legs a side", [
    "................",
    "..#....##....#..",
    "...#..#..#..#...",
    "....#.#..#.#....",
    ".....######.....",
    ".###.#....#.###.",
    "....##....##....",
    ".###.#....#.###.",
    "....##....##....",
    ".###.#....#.###.",
    "....##....##....",
    "...#.#....#.#...",
    "..#...#..#...#..",
    ".#.....##.....#.",
    "................",
    "................"]],
  "tok.swarm": ["SWARM", "monster", "A cloud of small winged bodies", [
    "................",
    ".##.##..........",
    "..###....##.##..",
    "...#......###...",
    "...........#....",
    "................",
    ".....##.##..#...",
    ".#....###.......",
    ".......#........",
    "................",
    ".##.##..........",
    "..###.....##.##.",
    "...#.......###..",
    ".......#....#...",
    "................",
    "................"]],
  "tok.horror": ["HORROR", "monster", "A shapeless mass with one great eye and tendrils", [
    "................",
    "......####......",
    "....##....##....",
    "...#........#...",
    "..#...####...#..",
    "..#..#....#..#..",
    ".#..#..##..#..#.",
    ".#..#..##..#..#.",
    ".#...#....#...#.",
    "..#...####...#..",
    "..#..........#..",
    ".#.#..#..#..#.#.",
    ".#..#.#..#.#..#.",
    "..#.#.#..#.#.#..",
    "..#..#....#..#..",
    "................"]]
};

/** ICONS-03's objects: their SPRITE and SCHEMATIC sets come from the PHOSPHOR SVGs they were drawn as. */
const OBJECTS = ["obj.door", "obj.door_double", "obj.door_slide", "obj.window", "obj.chair", "obj.table", "obj.locker", "obj.console", "obj.camera"];
const maskOf = (file) => {
  const rows = Array.from({ length: 16 }, () => [..."................"]);
  for (const [, x, y, w] of readFileSync(file, "utf8").matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)"/g)) for (let i = 0; i < +w; i++) rows[+y][+x + i] = "#";
  return rows.map((r) => r.join(""));
};
const nameOf = (file) => /<title>[^:]+: ([^<]+)<\/title>/.exec(readFileSync(file, "utf8"))[1];
const icon = (id, name, rows) => {
  if (rows.length !== 16 || rows.some((r) => r.length !== 16)) throw new Error(`${id}: not 16×16`);
  return { id, name, ops: `W 0 ${rows.join("|")}` };
};

function png(g, scale) {
  const n = 16 * scale, c = STATES.nominal.c, raw = Buffer.alloc(n * (1 + n * 4));
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const v = g[Math.floor(y / scale)][Math.floor(x / scale)];
      if (v) raw.set([...Buffer.from(c[v].slice(1), "hex"), 0xff], y * (1 + n * 4) + 1 + x * 4);
    }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), data])));
    return Buffer.concat([len, Buffer.from(type), data, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const write = (ic, sets) => {
  for (const set of sets) {
    const g = grid(ic, set);
    writeFileSync(join(DIR, `svg/${set}/${ic.id}.svg`), svg(ic, set, "nominal"));
    writeFileSync(join(DIR, `png/${set}/1x/${ic.id}.png`), png(g, 1));
    writeFileSync(join(DIR, `png/${set}/4x/${ic.id}.png`), png(g, 4));
  }
};

const tokens = Object.entries(TOKENS).map(([id, [name, kind, , rows]]) => ({ ...icon(id, name, rows), kind }));
const objects = OBJECTS.map((id) => ({ ...icon(id, nameOf(join(DIR, `svg/phosphor/${id}.svg`)), maskOf(join(DIR, `svg/phosphor/${id}.svg`))), kind: "prop" }));
for (const t of tokens) write(t, SETS);
for (const o of objects) write(o, ["sprite", "schematic"]);

if (process.argv.includes("--sheet")) {
  // The review: each sprite at 8× in its kind's map color, then on the map's plate at 1× and 2×, and its PHOSPHOR and
  // SCHEMATIC sets beside it; the colors and the --px ramp are the theme's.
  const COLOR = { crew: "oklch(0.82 0.11 155)", npc: "#b5d9fd", monster: "oklch(0.78 0.14 50)", prop: "#eef1f4" };
  const cell = (ic) => `<figure style="color:${COLOR[ic.kind]}"><div class="big">${svg(ic, "sprite")}</div>
    <div class="row"><span class="plate">${svg(ic, "sprite")}</span><span class="plate x2">${svg(ic, "sprite")}</span><span class="alt">${svg(ic, "phosphor")}</span><span class="alt">${svg(ic, "schematic")}</span></div>
    <figcaption>${ic.id}<br>${ic.name}</figcaption></figure>`;
  const html = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;padding:24px;background:#1d2d3d;color:#cfe3ff;font:13px/1.4 monospace;display:grid;grid-template-columns:repeat(4,250px);gap:28px 24px}
h2{grid-column:1/-1;margin:8px 0 0;font-size:14px;letter-spacing:.1em}
figure{margin:0;display:flex;flex-direction:column;gap:10px;align-items:center}
svg{--px-1:color-mix(in srgb,currentColor 28%,transparent);--px-2:color-mix(in srgb,currentColor 62%,transparent);--px-3:currentColor;--px-4:color-mix(in srgb,currentColor 45%,#fff);display:block;image-rendering:pixelated}
.big svg{width:128px;height:128px;background:#1a2836}
.row{display:flex;gap:8px;align-items:center}.plate{display:grid;place-items:center;width:44px;height:44px;background:#1a2836}
.plate svg{width:16px;height:16px}.plate.x2 svg{width:32px;height:32px}.alt svg{width:32px;height:32px}
figcaption{text-align:center;letter-spacing:.08em;color:#cfe3ff}</style>
<h2>SPRITES-01 · CREW</h2>${tokens.filter((t) => t.kind === "crew").map(cell).join("")}
<h2>NPC</h2>${tokens.filter((t) => t.kind === "npc").map(cell).join("")}
<h2>MONSTER</h2>${tokens.filter((t) => t.kind === "monster").map(cell).join("")}
<h2>ICONS-03 OBJECTS · SPRITE SET</h2>${objects.map(cell).join("")}`;
  mkdirSync(join(root, "test-results/sprites"), { recursive: true });
  writeFileSync(join(root, "test-results/sprites/sheet.html"), html);
  const { chromium } = await import("@playwright/test");
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1100, height: 800 } });
  await p.setContent(html);
  await p.screenshot({ path: join(root, "test-results/sprites/sheet.png"), fullPage: true });
  await b.close();
}
