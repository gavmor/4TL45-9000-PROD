import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MapFile } from "../src/map-intents.js";
import { insidePolygon } from "../src/visibility.js";

// MAP-09's starter deckplans (batch MAPS-01, docs/assets/maps/): each a map file IMPORT MAP takes, its doors on the
// walls of the rooms they name, its zones and objects on the image.

const DIR = fileURLToPath(new URL("../../../docs/assets/maps/", import.meta.url));
const files = readdirSync(DIR).filter((f) => f.endsWith(".map.json"));
const ES = JSON.parse(readFileSync(DIR + "names.es.json", "utf8")) as Record<string, string>;

describe("the starter deckplans (MAP-09)", () => {
  it("are four or more, as the PRD asks", () => {
    expect(files.length).toBeGreaterThanOrEqual(4);
  });

  for (const f of files) {
    it(`${f}: a map file whose zones, doors and objects fit its image`, () => {
      const map = MapFile.parse(JSON.parse(readFileSync(DIR + f, "utf8")));
      const on = (p: { x: number; y: number }) => p.x >= 0 && p.y >= 0 && p.x <= map.width && p.y <= map.height;
      expect(map.zones.every((z) => z.polygon.every(on)), "zones on the image").toBe(true);
      expect(map.objects?.every(on), "objects on the image").toBe(true);
      for (const o of map.objects ?? []) {
        if (!o.door) continue;
        const zone = map.zones[o.door.zone ?? -1];
        expect(zone, `${o.label} at ${o.x},${o.y} names a room`).toBeDefined();
        // On its room's edge: inside it once nudged a few pixels toward one side or the other.
        const near = [[6, 0], [-6, 0], [0, 6], [0, -6]].some(([dx, dy]) => insidePolygon({ x: o.x + dx!, y: o.y + dy! }, zone!.polygon));
        expect(near, `${o.label} at ${o.x},${o.y} stands on ${zone!.name}'s wall`).toBe(true);
      }
      // Every object a token the map draws: an approved icon (ICONS-01/03), no text in its place.
      expect(map.objects?.every((o) => /^(obj|item)\.[a-z_]+$/.test(o.icon ?? ""))).toBe(true);
      // Players read these names, so a Spanish table gets them in Spanish (the picker's names.es.json).
      const missing = [map.name, ...map.zones.map((z) => z.name), ...(map.objects ?? []).map((o) => o.label)].filter((n) => !ES[n]);
      expect(missing, "names without a Spanish one").toEqual([]);
    });
  }
});
