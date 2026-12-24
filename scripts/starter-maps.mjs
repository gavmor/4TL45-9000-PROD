// MAP-09's starter deckplans (PRD §7.8: freighter, station, derelict, colony): each drawn here as an SVG on a 32 px
// grid (1 m a cell), rasterized by the project's Chromium, and written as a MAP-12 map file (`docs/assets/maps/*.map.json`)
// with its zones traced on its rooms and corridors, its doors (MAP-15) tied to the room behind them and a few objects
// (MAP-14). Original art, no text in the images. Gate 4: the batch is approved in docs/assets/APPROVALS.md before use.
//   node scripts/starter-maps.mjs            writes the map files
//   node scripts/starter-maps.mjs --sheet    also writes test-results/maps/<id>.png to look at
import { mkdirSync, writeFileSync } from "node:fs";

process.env.PLAYWRIGHT_BROWSERS_PATH = "0";
const { chromium } = await import("@playwright/test");

const CELL = 32;
const C = { hull: "#2a3646", floor: "#1b2533", hall: "#161e29", plate: "#232f3e", wall: "#9fb4cc", fix: "#34445a", line: "#5b7391", screen: "#7fb2d9", hazard: "#c8962e", void: "#05080c", warn: "#a8574a" };

/** A room or corridor: a rectangle (cells) or a polygon (cell points); `hall` draws it as a corridor's floor. */
const R = (name, x, y, w, h, extra = {}) => ({ name, points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], box: { x, y, w, h }, ...extra });
const P = (name, points, extra = {}) => ({ name, points, ...extra });

// Each map: its size in cells, its rooms (zones, in order), doors (on a wall, the room behind them by name), objects.
const MAPS = [
  {
    id: "kestrel-freighter",
    name: "KESTREL-CLASS FREIGHTER",
    w: 38, h: 21,
    rooms: [
      R("AIRLOCK", 1, 8, 4, 5, { detail: "airlock" }),
      R("MAIN CORRIDOR", 5, 9, 24, 3, { hall: true }),
      R("CREW QUARTERS", 6, 2, 8, 7, { detail: "bunks" }),
      R("GALLEY", 14, 2, 7, 7, { detail: "galley" }),
      R("MEDBAY", 21, 2, 7, 7, { detail: "medbay" }),
      R("CARGO HOLD", 6, 12, 12, 7, { detail: "crates" }),
      R("ENGINEERING", 18, 12, 10, 7, { detail: "engine" }),
      R("BRIDGE", 29, 6, 8, 9, { detail: "bridge" })
    ],
    doors: [
      ["door_slide", 5, 10.5, 90, "AIRLOCK"], ["door", 10, 9, 0, "CREW QUARTERS"], ["door", 17.5, 9, 0, "GALLEY"], ["door_slide", 24.5, 9, 0, "MEDBAY"],
      ["door_double", 12, 12, 180, "CARGO HOLD"], ["door", 23, 12, 180, "ENGINEERING"], ["door_slide", 29, 10.5, 90, "BRIDGE"]
    ],
    objects: [["obj.console", "CONSOLE", 34, 10.5], ["item.crate", "CRATE", 9, 16], ["obj.camera", "CAMERA", 14, 10.6], ["obj.locker", "LOCKER", 26.5, 3.5]]
  },
  {
    id: "karpov-mining-station",
    name: "KARPOV MINING STATION",
    w: 44, h: 23,
    rooms: [
      R("MAIN CORRIDOR", 2, 9, 40, 3, { hall: true }),
      R("DORMITORY", 3, 2, 10, 7, { detail: "bunks" }),
      R("MESS HALL", 13, 2, 9, 7, { detail: "mess" }),
      R("FOREMAN'S OFFICE", 22, 2, 6, 7, { detail: "office" }),
      R("INFIRMARY", 28, 2, 7, 7, { detail: "medbay" }),
      R("COMMS", 35, 2, 6, 7, { detail: "comms" }),
      R("ORE PROCESSING", 3, 12, 18, 8, { detail: "ore" }),
      R("STORAGE", 21, 12, 7, 8, { detail: "crates" }),
      R("SHUTTLE BAY", 28, 12, 14, 10, { detail: "shuttle" })
    ],
    doors: [
      ["door", 8, 9, 0, "DORMITORY"], ["door_double", 17.5, 9, 0, "MESS HALL"], ["door", 25, 9, 0, "FOREMAN'S OFFICE"], ["door_slide", 31.5, 9, 0, "INFIRMARY"],
      ["door", 38, 9, 0, "COMMS"], ["door_double", 12, 12, 180, "ORE PROCESSING"], ["door", 24.5, 12, 180, "STORAGE"], ["door_double", 35, 12, 180, "SHUTTLE BAY"]
    ],
    objects: [["obj.console", "CONSOLE", 4.5, 18.5], ["item.crate", "ORE CART", 18, 18.5], ["obj.table", "DESK", 25, 4.5], ["obj.camera", "CAMERA", 22, 10.5], ["item.crate", "CRATE", 23, 18.5]]
  },
  {
    id: "derelict-corvette",
    name: "DERELICT CORVETTE",
    w: 41, h: 24,
    rooms: [
      P("CRYO BAY", [[3, 3], [14, 3], [14, 9], [9, 9], [9, 12], [3, 12]], { detail: "cryo" }),
      R("CRAWLWAY", 14, 6, 10, 1, { hall: true }),
      R("REACTOR", 24, 3, 9, 9, { detail: "reactor" }),
      R("MAIN DECK", 3, 12, 30, 3, { hall: true }),
      R("ARMORY", 5, 15, 7, 6, { detail: "armory" }),
      P("BREACHED HOLD", [[12, 15], [25, 15], [25, 18], [28, 21], [12, 21]], { detail: "breach" }),
      R("COCKPIT", 33, 10, 6, 7, { detail: "bridge" })
    ],
    doors: [
      ["door", 6, 12, 0, "CRYO BAY"], ["door", 14, 6.5, 270, "CRYO BAY"], ["door", 24, 6.5, 90, "REACTOR"], ["door_slide", 28.5, 12, 0, "REACTOR"],
      ["door", 8.5, 15, 180, "ARMORY"], ["door_double", 18.5, 15, 180, "BREACHED HOLD"], ["door", 33, 13.5, 90, "COCKPIT"]
    ],
    objects: [["obj.locker", "LOCKER", 6, 19.5], ["obj.console", "CONSOLE", 32, 4], ["obj.camera", "CAMERA", 20, 13.5], ["item.crate", "CRATE", 15, 19]]
  },
  {
    id: "tethys-colony-outpost",
    name: "TETHYS COLONY OUTPOST",
    w: 34, h: 30,
    rooms: [
      R("HUB", 13, 11, 8, 8, { detail: "hub" }),
      R("NORTH LINK", 16, 7, 2, 4, { hall: true }),
      R("LABORATORY", 11, 1, 12, 6, { detail: "lab" }),
      R("EAST LINK", 21, 14, 4, 2, { hall: true }),
      R("SPECIMEN STORE", 25, 10, 8, 10, { detail: "tanks" }),
      R("SOUTH LINK", 16, 19, 2, 4, { hall: true }),
      R("HABITAT", 11, 23, 12, 6, { detail: "habitat" }),
      R("WEST LINK", 9, 14, 4, 2, { hall: true }),
      R("GENERATOR", 1, 10, 8, 10, { detail: "generator" }),
      R("AIRLOCK", 3, 6, 4, 4, { detail: "airlock-north" })
    ],
    doors: [
      ["door_slide", 17, 7, 0, "LABORATORY"], ["door_slide", 25, 15, 90, "SPECIMEN STORE"], ["door_slide", 17, 23, 180, "HABITAT"], ["door_slide", 9, 15, 270, "GENERATOR"],
      ["door", 5, 10, 0, "AIRLOCK"]
    ],
    objects: [["obj.console", "CONSOLE", 14, 3], ["obj.table", "BENCH", 19, 4], ["obj.camera", "CAMERA", 29, 11.5], ["obj.console", "CONSOLE", 4, 15], ["obj.table", "TABLE", 17, 26], ["obj.locker", "LOCKER", 12.5, 24.5]]
  }
];

// ── drawing ───────────────────────────────────────────────────────────────────
const px = (v) => v * CELL;
const pts = (room) => room.points.map(([x, y]) => `${px(x)},${px(y)}`).join(" ");
const rect = (x, y, w, h, fill, extra = "") => `<rect x="${px(x)}" y="${px(y)}" width="${px(w)}" height="${px(h)}" fill="${fill}" ${extra}/>`;
const fixture = (x, y, w, h, inner = true) =>
  rect(x, y, w, h, C.fix, `stroke="${C.line}" stroke-width="2"`) + (inner ? `<line x1="${px(x) + 6}" y1="${px(y + h / 2)}" x2="${px(x + w) - 6}" y2="${px(y + h / 2)}" stroke="${C.line}" stroke-width="2"/>` : "");
const screen = (x, y, w) => rect(x, y, w, 0.25, C.screen);
/** A tiny seeded random for debris: the same map every run. */
function rand(seed) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

/** The room's furniture: drawn into the image, never a token (the objects above are the tokens). */
function detail(room) {
  const b = room.box ?? { x: room.points[0][0], y: room.points[0][1], w: 0, h: 0 };
  const { x, y, w, h } = b;
  switch (room.detail) {
    case "bunks": {
      let s = "";
      for (let i = 0; i < Math.floor((w - 1) / 2); i++) s += fixture(x + 0.5 + i * 2, y + 0.5, 1.6, 2.4) + fixture(x + 0.5 + i * 2, y + h - 1.5, 1.6, 1, false);
      return s;
    }
    case "galley": return fixture(x + 0.5, y + 0.5, w - 1, 1) + fixture(x + w / 2 - 1.5, y + h / 2 - 0.5, 3, 2, false) + fixture(x + w / 2 - 2.5, y + h / 2, 0.8, 1, false) + fixture(x + w / 2 + 1.7, y + h / 2, 0.8, 1, false);
    case "mess": {
      let s = fixture(x + 0.5, y + 0.5, w - 1, 1);
      for (const tx of [x + 1.5, x + w - 4]) s += fixture(tx, y + 3, 2.5, 2.5, false);
      return s;
    }
    case "medbay": return fixture(x + 0.6, y + 0.6, 2.4, 1.4) + fixture(x + w - 3, y + 0.6, 2.4, 1.4) + fixture(x + w - 1.4, y + h - 3.5, 0.9, 2.5, false) + screen(x + 0.6, y + 2.2, 2.4);
    case "crates": {
      let s = "";
      for (let cx = x + 0.5; cx < x + w - 1.5; cx += 2.2) for (let cy = y + 0.5; cy < y + h - 3; cy += 2.2) s += rect(cx, cy, 1.6, 1.6, C.fix, `stroke="${C.line}" stroke-width="2"`) + `<path d="M${px(cx)} ${px(cy)}L${px(cx + 1.6)} ${px(cy + 1.6)}M${px(cx + 1.6)} ${px(cy)}L${px(cx)} ${px(cy + 1.6)}" stroke="${C.line}" stroke-width="2"/>`;
      return s;
    }
    case "engine": return `<circle cx="${px(x + w / 2)}" cy="${px(y + h / 2)}" r="${px(2.2)}" fill="${C.fix}" stroke="${C.hazard}" stroke-width="3"/><circle cx="${px(x + w / 2)}" cy="${px(y + h / 2)}" r="${px(1.2)}" fill="none" stroke="${C.line}" stroke-width="3"/>` + fixture(x + 0.5, y + h - 1.4, 2.5, 0.9) + screen(x + 0.5, y + h - 1.6, 2.5);
    case "bridge": {
      const cx = x + w - 1.2;
      return fixture(cx - 0.4, y + 1, 1.2, h - 2, false) + screen(cx - 0.3, y + 1.2, 1) + `<circle cx="${px(cx - 2)}" cy="${px(y + h / 2 - 1.2)}" r="${px(0.5)}" fill="${C.fix}" stroke="${C.line}" stroke-width="2"/><circle cx="${px(cx - 2)}" cy="${px(y + h / 2 + 1.2)}" r="${px(0.5)}" fill="${C.fix}" stroke="${C.line}" stroke-width="2"/>`;
    }
    case "airlock":
    case "airlock-north": {
      let s = "";
      for (let i = 0; i < w + h; i += 0.7) s += `<line x1="${px(x + i)}" y1="${px(y)}" x2="${px(x + i - h)}" y2="${px(y + h)}" stroke="${C.hazard}" stroke-width="4" opacity="0.35"/>`;
      const [hx, hy] = room.detail === "airlock" ? [x, y + h / 2] : [x + w / 2, y];
      return `<clipPath id="ac-${room.name.replace(/\W/g, "")}${x}"><polygon points="${pts(room)}"/></clipPath><g clip-path="url(#ac-${room.name.replace(/\W/g, "")}${x})">${s}</g><circle cx="${px(hx)}" cy="${px(hy)}" r="${px(0.9)}" fill="${C.fix}" stroke="${C.hazard}" stroke-width="4"/>`;
    }
    case "office": return fixture(x + 1.5, y + 3, 3, 1.5) + screen(x + 1.5, y + 2.8, 3) + fixture(x + w - 1.3, y + 0.5, 0.8, 3, false);
    case "comms": return fixture(x + 0.5, y + 0.5, w - 1, 1.2) + screen(x + 0.7, y + 0.6, w - 1.4) + `<circle cx="${px(x + w / 2)}" cy="${px(y + h - 2)}" r="${px(1)}" fill="none" stroke="${C.line}" stroke-width="3"/>`;
    case "ore": {
      let s = fixture(x + 1, y + 2, w - 5, 2) + fixture(x + w - 3.5, y + 0.8, 2.5, 4.5);
      for (let i = x + 1.5; i < x + w - 5; i += 1) s += `<line x1="${px(i)}" y1="${px(y + 2)}" x2="${px(i)}" y2="${px(y + 4)}" stroke="${C.line}" stroke-width="2"/>`;
      return s;
    }
    case "shuttle":
      return `<polygon points="${px(x + 3)},${px(y + 3)} ${px(x + 9)},${px(y + 2)} ${px(x + 12)},${px(y + 5)} ${px(x + 9)},${px(y + 8)} ${px(x + 3)},${px(y + 7)}" fill="${C.fix}" stroke="${C.line}" stroke-width="3"/>` + rect(x + w - 0.6, y + 2, 0.4, h - 4, C.hazard, `opacity="0.7"`);
    case "cryo": {
      let s = "";
      for (let i = 0; i < 4; i++) s += `<rect x="${px(3.6 + i * 2.5)}" y="${px(3.6)}" width="${px(1.8)}" height="${px(3.6)}" rx="10" fill="${C.fix}" stroke="${C.line}" stroke-width="2"/><rect x="${px(3.95 + i * 2.5)}" y="${px(4)}" width="${px(1.1)}" height="${px(2.8)}" rx="6" fill="none" stroke="${C.screen}" stroke-width="2" opacity="${i === 2 ? 0.2 : 0.7}"/>`;
      return s;
    }
    case "reactor": return `<circle cx="${px(x + w / 2)}" cy="${px(y + h / 2)}" r="${px(3)}" fill="${C.fix}" stroke="${C.hazard}" stroke-width="4"/><circle cx="${px(x + w / 2)}" cy="${px(y + h / 2)}" r="${px(1.6)}" fill="none" stroke="${C.warn}" stroke-width="4"/><circle cx="${px(x + w / 2)}" cy="${px(y + h / 2)}" r="${px(0.5)}" fill="${C.warn}"/>`;
    case "armory": {
      let s = "";
      for (let i = 0; i < 3; i++) s += fixture(x + 0.5 + i * 2.2, y + 0.5, 1.6, 0.9, false);
      return s + fixture(x + 1, y + 3, w - 2, 1.2);
    }
    case "breach": {
      const r = rand(7);
      let s = `<polygon points="${px(24)},${px(17.2)} ${px(26.2)},${px(17.8)} ${px(28.4)},${px(20.2)} ${px(27.6)},${px(21.6)} ${px(25.3)},${px(21.3)} ${px(23.6)},${px(19.6)}" fill="${C.void}" stroke="${C.warn}" stroke-width="3"/>`;
      for (let i = 0; i < 14; i++) {
        const dx = 14 + r() * 9, dy = 16 + r() * 4.2, sz = 0.2 + r() * 0.6;
        s += `<polygon points="${px(dx)},${px(dy)} ${px(dx + sz)},${px(dy + sz * 0.3)} ${px(dx + sz * 0.6)},${px(dy + sz)}" fill="${C.line}" opacity="0.8"/>`;
      }
      return s;
    }
    case "hub": return `<circle cx="${px(x + w / 2)}" cy="${px(y + h / 2)}" r="${px(1.8)}" fill="${C.fix}" stroke="${C.line}" stroke-width="3"/>` + screen(x + w / 2 - 1, y + h / 2 - 0.12, 2);
    case "lab": return fixture(x + 0.5, y + 0.5, w - 1, 1.2) + fixture(x + 0.5, y + h - 1.7, w - 1, 1.2) + screen(x + 0.7, y + 0.6, 3);
    case "tanks": {
      let s = "";
      for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) s += `<circle cx="${px(x + 2 + i * 4)}" cy="${px(y + 2 + j * 3)}" r="${px(1)}" fill="${C.fix}" stroke="${C.screen}" stroke-width="3" opacity="${(i + j) % 2 ? 0.95 : 0.7}"/>`;
      return s;
    }
    case "habitat": {
      let s = "";
      for (let i = 0; i < 3; i++) s += fixture(x + 0.5 + i * 2, y + 0.5, 1.6, 2.4);
      return s + fixture(x + w - 4, y + h - 2, 3.5, 1.4, false);
    }
    case "generator": {
      let s = fixture(x + 1.5, y + 2, w - 3, h - 4, false);
      for (let i = y + 2.6; i < y + h - 2.4; i += 0.8) s += `<line x1="${px(x + 1.9)}" y1="${px(i)}" x2="${px(x + w - 1.9)}" y2="${px(i)}" stroke="${C.line}" stroke-width="2"/>`;
      return s;
    }
    default: return "";
  }
}

const DOOR_W = { door: 1, door_slide: 1, door_double: 2 };
function svgOf(m) {
  const W = px(m.w), H = px(m.h);
  const plating = `<pattern id="pl" width="${CELL}" height="${CELL}" patternUnits="userSpaceOnUse"><path d="M0 0H${CELL}M0 0V${CELL}" stroke="${C.plate}" stroke-width="2"/></pattern>`;
  const hull = m.rooms.map((r) => `<polygon points="${pts(r)}" fill="${C.hull}" stroke="${C.hull}" stroke-width="22" stroke-linejoin="round"/>`).join("");
  const floors = m.rooms.map((r) => `<polygon points="${pts(r)}" fill="${r.hall ? C.hall : C.floor}"/><polygon points="${pts(r)}" fill="url(#pl)"/>`).join("");
  // A breach cuts the hull and its wall: drawn last. The rest of the furniture sits under the walls.
  const details = m.rooms.filter((r) => r.detail !== "breach").map(detail).join("");
  const breach = m.rooms.filter((r) => r.detail === "breach").map(detail).join("");
  const walls = m.rooms.map((r) => `<polygon points="${pts(r)}" fill="none" stroke="${C.wall}" stroke-width="6" stroke-linejoin="miter"/>`).join("");
  // A doorway: the wall opened where the door stands (the door itself is a token on top).
  const gaps = m.doors.map(([kind, x, y, rot]) => {
    const half = (DOOR_W[kind] * CELL) / 2;
    const vertical = rot === 90 || rot === 270;
    return vertical ? `<rect x="${px(x) - 5}" y="${px(y) - half}" width="10" height="${half * 2}" fill="${C.floor}"/>` : `<rect x="${px(x) - half}" y="${px(y) - 5}" width="${half * 2}" height="10" fill="${C.floor}"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${plating}</defs>${hull}${floors}${details}${walls}${gaps}${breach}</svg>`;
}

// ── writing ───────────────────────────────────────────────────────────────────
const sheet = process.argv.includes("--sheet");
mkdirSync("docs/assets/maps", { recursive: true });
if (sheet) mkdirSync("test-results/maps", { recursive: true });
const browser = await chromium.launch();
for (const m of MAPS) {
  const page = await browser.newPage({ viewport: { width: px(m.w), height: px(m.h) } });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svgOf(m)}</body></html>`);
  const png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: px(m.w), height: px(m.h) } });
  await page.close();
  if (sheet) writeFileSync(`test-results/maps/${m.id}.png`, png);
  const zone = (name) => {
    const i = m.rooms.findIndex((r) => r.name === name);
    if (i < 0) throw new Error(`${m.id}: no room ${name}`);
    return i;
  };
  const file = {
    format: "4tl45-map",
    version: 1,
    name: m.name,
    width: px(m.w),
    height: px(m.h),
    pxPerCell: CELL,
    metersPerCell: 1,
    bands: { adjacent: 1, close: 10, long: 100 },
    zones: m.rooms.map((r) => ({ name: r.name, polygon: r.points.map(([x, y]) => ({ x: px(x), y: px(y) })) })),
    objects: [
      ...m.doors.map(([kind, x, y, rot, room]) => ({ label: kind === "door_double" ? "DOUBLE DOOR" : kind === "door_slide" ? "SLIDING DOOR" : "DOOR", glyph: "", icon: `obj.${kind}`, x: px(x), y: px(y), ...(rot ? { rot } : {}), hidden: false, door: { state: "closed", zone: zone(room) } })),
      ...m.objects.map(([icon, label, x, y]) => ({ label, glyph: "", icon, x: px(x), y: px(y), hidden: false }))
    ],
    image: `data:image/png;base64,${png.toString("base64")}`
  };
  writeFileSync(`docs/assets/maps/${m.id}.map.json`, JSON.stringify(file));
  console.log(`${m.id}: ${file.width}×${file.height} px, ${file.zones.length} zones, ${file.objects.length} objects, ${Math.round(png.length / 1024)} KB`);
}
await browser.close();
