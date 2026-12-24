import { MapFile, MapPack, type TDeck, type TGameMap, type TMapCredit, type TMapFile, type TMapPack, type TToken, type TZone } from "@4tl45/shared";
import spanish from "../../../../docs/assets/maps/names.es.json";
import type { Locale } from "../i18n.js";

// MAP-12 in the Warden's browser: EXPORT MAP stitches the deckplan's tiles back into one PNG and writes it with the
// zones, grid, bands and objects (MAP-14: the props) as one file; IMPORT MAP reads such a file and hands its image to
// the usual upload (MAP-01).

/** A map file or a pack: images as base64 PNG, several times the picture they were made from. */
const MAX_FILE = 132 * 1024 * 1024;

const loaded = (url: string) =>
  new Promise<HTMLImageElement>((done, fail) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = fail;
    img.src = url;
  });

/** The map as a file holds it: also what a room file carries (REP-06). */
export async function mapFile(map: TGameMap, zones: TZone[], tokens: TToken[]): Promise<TMapFile> {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [map.width, map.height];
  const ctx = canvas.getContext("2d")!;
  for (const tile of map.tiles) ctx.drawImage(await loaded(tile.url), tile.col * map.tileSize, tile.row * map.tileSize);
  const own = zones.filter((z) => z.mapId === map.id);
  const file: TMapFile = {
    format: "4tl45-map",
    version: 1,
    name: map.name,
    width: map.width,
    height: map.height,
    pxPerCell: map.pxPerCell,
    metersPerCell: map.metersPerCell,
    bands: map.bands,
    zones: own.map((z) => ({ name: z.name, polygon: z.polygon })),
    // A door names its zone by the zone's place in this file (MAP-15): an import gives every zone a new id.
    objects: tokens
      .filter((k) => k.mapId === map.id && k.kind === "prop")
      .map(({ label, glyph, icon, x, y, rot, hidden, door }) => {
        const at = own.findIndex((z) => z.id === door?.zoneId);
        return { label, glyph, icon, x, y, rot, hidden, door: door && { state: door.state, zone: at < 0 ? null : at } };
      }),
    ...(map.tiles.length === 0 && { noImage: true as const }),
    image: canvas.toDataURL("image/png")
  };
  return file;
}

/** What EXPORT MAP names its download: the deckplan's file name, as a map. */
export const exportName = (map: TGameMap) => `${map.name.replace(/\.[a-z0-9]+$/i, "") || "deckplan"}.map.json`;

const filled = (credit: TMapCredit): TMapCredit | undefined => {
  const kept = Object.fromEntries(Object.entries(credit).map(([k, v]) => [k, v?.trim()]).filter(([, v]) => v));
  return Object.keys(kept).length ? kept : undefined;
};

/** One deck as a file with its credit line (PRD #83). */
export const exportOne = async (map: TGameMap, zones: TZone[], tokens: TToken[], credit: TMapCredit) =>
  new Blob([JSON.stringify({ ...(await mapFile(map, zones, tokens)), credit: filled(credit) } satisfies TMapFile)], { type: "application/json" });

/** Every deck as one pack, maps only, in the order given. One at a time: each draws its whole deckplan on a canvas. */
export async function exportPack(decks: TDeck[], credit: TMapCredit): Promise<Blob> {
  const maps: TMapFile[] = [];
  for (const d of decks) maps.push(await mapFile(d.map, d.zones, d.tokens));
  return new Blob([JSON.stringify({ format: "4tl45-maps", version: 1, credit: filled(credit), maps } satisfies TMapPack)], { type: "application/json" });
}

/** A pack's download: its title, or a deck's name. */
export const packName = (title: string | undefined, deck: TGameMap) =>
  `${(title?.trim() || deck.name.replace(/\.[a-z0-9]+$/i, "") || "decks").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "decks"}.maps.json`;

export type ReadMap = { map: TMapFile; image: File };
/**
 * A shared file read back: its maps (one, or a pack's) with each image as the file the upload takes, and its credit.
 * Or why not: too big, not a file an export wrote, one a newer version wrote, or one whose contents don't hold.
 */
export type ReadMaps = { maps: ReadMap[]; credit?: TMapCredit; pack: boolean } | { error: "big" | "file" | "newer" | "damaged" };

export async function readMaps(file: File): Promise<ReadMaps> {
  if (file.size > MAX_FILE) return { error: "big" };
  const json = await file.text().then((text) => JSON.parse(text) as unknown).catch(() => null);
  const head = json as { format?: unknown; version?: unknown } | null;
  const pack = head?.format === "4tl45-maps";
  if (!head || typeof head !== "object" || (!pack && head.format !== "4tl45-map")) return { error: "file" };
  if (typeof head.version === "number" && head.version > 1) return { error: "newer" };
  const parsed = pack ? MapPack.safeParse(json) : MapFile.safeParse(json);
  if (!parsed.success) return { error: "damaged" };
  const maps = await Promise.all(("maps" in parsed.data ? parsed.data.maps : [parsed.data]).map(withImage));
  if (maps.some((m) => !m)) return { error: "damaged" };
  return { maps: maps as ReadMap[], credit: parsed.data.credit, pack };
}

async function withImage(map: TMapFile) {
  const blob = await fetch(map.image).then((r) => r.blob()).catch(() => null);
  return blob && { map, image: new File([blob], map.name || "deckplan.png", { type: "image/png" }) };
}

// MAP-09: the starter deckplans (asset batch MAPS-01), fetched only when the picker opens.
const STARTERS = Object.values(import.meta.glob<string>("../../../../docs/assets/maps/*.map.json", { query: "?url", import: "default", eager: true }));
const es = (name: string) => (spanish as Record<string, string>)[name] ?? name;

/** The starter deckplans as IMPORT MAP reads them, their names (which players read) in the Warden's language. */
export const starterMaps = (lang: Locale) =>
  Promise.all(
    STARTERS.map(async (url) => {
      const map = MapFile.parse(await fetch(url).then((r) => r.json()));
      const named = lang === "es" ? { ...map, name: es(map.name), zones: map.zones.map((z) => ({ ...z, name: es(z.name) })), objects: map.objects?.map((o) => ({ ...o, label: es(o.label) })) } : map;
      const read = await withImage(named);
      if (!read) throw new Error(url);
      return read;
    })
  );
