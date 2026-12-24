import { z } from "zod";
import { cleanText, Id, LIMITS, Point, type TGameMap, type TZone } from "./entities.js";
import { CAP, type Fact } from "./facts.js";
import type { CharacterCtx } from "./character-intents.js";
import { IntentError } from "./intent-error.js";
import { ObjectShape } from "./token-intents.js";

// The deckplan (PRD §8.6), the Warden's alone. Its setup: zones traced on the active map (MAP-02), the grid scale and the
// range bands (MAP-03); while a session is live the setup is locked, so a change then needs FORCE EDIT (`force`), and a
// redrawn zone keeps its reveal and its environment, the tokens on it staying where they are. In play: zones revealed
// or hidden, any number in one intent (MAP-04).

const ZoneName = cleanText(1, 40);
/** A band's threshold, in metres. */
const Metres = z.number().positive().max(100_000);
/** A zone as a map file carries it: its name and outline, nothing of a table's play (reveal, environment). */
const ZoneShape = z.object({ name: ZoneName, polygon: z.array(Point).min(3).max(64) }).strict();

/** Who made a shared file and what it is for (PRD #83): shown to whoever imports it, before anything changes. */
export const MapCredit = z.object({ title: cleanText(0, 60), author: cleanText(0, 60), note: cleanText(0, 300) }).partial().strict();
export type TMapCredit = z.infer<typeof MapCredit>;

/**
 * A shared file's top level is not strict (PRD #84): a field a later version adds is dropped by an older reader, not a
 * reason to refuse the file. Only a change an older reader can't survive raises `version`, and that reads as NEWER FILE.
 *
 * MAP-12: a map as one file, written and read in the Warden's browser: the image (as the PNG the tiles came from),
 * its zones, grid and range bands, and its objects (MAP-14: the props; a file from before has none). Other tokens stay
 * out. Importing it uploads the image like any deckplan (MAP-01's checks included), then sets the grid and bands and
 * adds the zones and objects in one `zones:import`.
 */
export const MapFile = z
  .object({
    format: z.literal("4tl45-map"),
    version: z.literal(1),
    name: z.string().max(60),
    width: z.number().int().min(1).max(LIMITS.mapSide),
    height: z.number().int().min(1).max(LIMITS.mapSide),
    pxPerCell: z.number().min(4).max(8192),
    metersPerCell: z.number().positive().max(1000),
    bands: z.object({ adjacent: Metres, close: Metres, long: Metres }).strict(),
    zones: z.array(ZoneShape).max(CAP.zones),
    objects: z.array(ObjectShape).max(CAP.tokens).optional(),
    credit: MapCredit.optional(),
    /** The deck has no image (MAP-11): `image` is then a blank of its size, which an import reads for the size and never sends. */
    noImage: z.literal(true).optional(),
    image: z.string().startsWith("data:image/png;base64,")
  });
export type TMapFile = z.infer<typeof MapFile>;

/** A map pack (PRD #83): every deck of a room, maps only, as one file to hand to another Warden. */
export const MapPack = z
  .object({ format: z.literal("4tl45-maps"), version: z.literal(1), credit: MapCredit.optional(), maps: z.array(MapFile).min(1).max(CAP.decks + 1) });
export type TMapPack = z.infer<typeof MapPack>;

export const MapIntents = {
  /** Warden only (WARDEN_ONLY in intents.ts): a new zone, or one redrawn or renamed. Points are the deckplan's pixels. */
  "zone:save": z.object({ zoneId: Id.optional(), name: ZoneName, polygon: z.array(Point).min(3).max(64), force: z.boolean().optional() }).strict(),
  /** Warden only. */
  "zone:delete": z.object({ zoneId: Id, force: z.boolean().optional() }).strict(),
  /** Warden only. The grid's scale: its cell in the deckplan's pixels (4 at least, or no grid can be drawn) and in metres. */
  "map:grid": z.object({ pxPerCell: z.number().min(4).max(8192), metersPerCell: z.number().positive().max(1000), force: z.boolean().optional() }).strict(),
  /** Warden only. The bands' thresholds in metres, rising: Adjacent below the first, Close and Long up to theirs. */
  "map:bands": z.object({ adjacent: Metres, close: Metres, long: Metres, force: z.boolean().optional() }).strict(),
  /**
   * Warden only. Zones revealed to the table or hidden again, one or all of them in ONE intent: the legacy sent one
   * per zone and could trip the flood limit (MAP-04). Play, not setup: never locked.
   */
  "zones:reveal": z.object({ zoneIds: z.array(Id).min(1).max(CAP.zones), revealed: z.boolean() }).strict(),
  /** Warden only. MAP-12's import: a map file's zones (hidden) and objects, all in ONE intent (the flood limit again). */
  "zones:import": z
    .object({ zones: z.array(ZoneShape).max(CAP.zones), objects: z.array(ObjectShape).max(CAP.tokens).default([]), force: z.boolean().optional() })
    .strict(),
  /**
   * Warden only. MAP-10 (PRD #69): NEW DECK shelves the active deck as it is, so the usual upload, import or starter
   * fills the empty slot; SWITCH TO swaps a shelved one in, the active one shelved. Play, not setup: never locked
   * (nothing is lost); every token stays with its deck (Andrés).
   */
  "deck:shelve": z.object({}).strict().nullish(),
  "deck:switch": z.object({ deckId: Id }).strict(),
  "deck:delete": z.object({ deckId: Id }).strict()
} as const;
export type MapIntentName = keyof typeof MapIntents;

/** Setup changes the deckplan under the table: during a live session, only with FORCE EDIT (MAP-02). */
function unlocked(ctx: CharacterCtx, force: boolean | undefined) {
  if (ctx.state.room.status === "live" && !force) throw new IntentError("GEOMETRY_LOCKED");
}

/** A point off the deckplan is a place no reveal or token can reach. */
const outside = (map: TGameMap, polygon: TZone["polygon"]) => polygon.some((q) => q.x < 0 || q.y < 0 || q.x > map.width || q.y > map.height);

/** New zones on the deckplan, hidden; a deckplan holds a bounded number. */
function newZones(ctx: CharacterCtx, map: TGameMap, shapes: { name: string; polygon: TZone["polygon"] }[]): Fact[] {
  if (shapes.some((z) => outside(map, z.polygon))) throw new IntentError("OUT_OF_MAP");
  // Every sync carries the zones whole.
  if (ctx.state.zones.filter((x) => x.mapId === map.id).length + shapes.length > CAP.zones) throw new IntentError("TOO_MANY_ZONES");
  return shapes.map((z) => ({ t: "zone:upserted", zone: { id: ctx.newId(), mapId: map.id, name: z.name, polygon: z.polygon, revealed: false, revealedAt: null, env: null } }));
}

export function runMapIntent(ctx: CharacterCtx, name: MapIntentName, raw: unknown): Fact[] {
  const s = ctx.state;
  switch (name) {
    case "zone:save": {
      const p = MapIntents[name].parse(raw);
      const map = s.map;
      if (!map) throw new IntentError("NO_MAP");
      unlocked(ctx, p.force);
      if (outside(map, p.polygon)) throw new IntentError("OUT_OF_MAP");
      const was = p.zoneId === undefined ? null : (s.zones.find((x) => x.id === p.zoneId && x.mapId === map.id) ?? null);
      if (p.zoneId !== undefined && !was) throw new IntentError("NO_SUCH_ZONE");
      if (!was) return newZones(ctx, map, [p]);
      // Saved as it was: no fact, so the log and the players' screens hold only real changes.
      if (was.name === p.name && JSON.stringify(was.polygon) === JSON.stringify(p.polygon)) return [];
      return [{ t: "zone:upserted", zone: { ...was, name: p.name, polygon: p.polygon } }];
    }
    case "zones:import": {
      const p = MapIntents[name].parse(raw);
      const map = s.map;
      if (!map) throw new IntentError("NO_MAP");
      unlocked(ctx, p.force);
      // On the deckplan, as every other way onto it (deep review R-018).
      if (p.objects.some((o) => o.x < 0 || o.y < 0 || o.x > map.width || o.y > map.height)) throw new IntentError("OUT_OF_MAP");
      if (s.tokens.length + p.objects.length > CAP.tokens) throw new IntentError("TOO_MANY_TOKENS");
      const zones = newZones(ctx, map, p.zones);
      const ids = zones.map((f) => (f as Extract<Fact, { t: "zone:upserted" }>).zone.id);
      const objects = p.objects.map(({ door, ...o }): Fact => {
        // A door names the zone behind it by its place in the file (MAP-15): here, that zone's new id.
        const zoneId = door?.zone == null ? null : ids[door.zone];
        if (zoneId === undefined) throw new IntentError("NO_SUCH_ZONE");
        return { t: "token:placed", token: { id: ctx.newId(), mapId: map.id, kind: "prop", characterId: null, locked: false, ...o, ...(door && { door: { state: door.state, zoneId } }) } };
      });
      return [...zones, ...objects];
    }
    case "zone:delete": {
      const p = MapIntents[name].parse(raw);
      unlocked(ctx, p.force);
      if (!s.zones.some((x) => x.id === p.zoneId)) throw new IntentError("NO_SUCH_ZONE");
      return [{ t: "zone:removed", zoneId: p.zoneId }];
    }
    case "map:grid": {
      const { pxPerCell, metersPerCell, force } = MapIntents[name].parse(raw);
      if (!s.map) throw new IntentError("NO_MAP");
      unlocked(ctx, force);
      if (s.map.pxPerCell === pxPerCell && s.map.metersPerCell === metersPerCell) return [];
      return [{ t: "map:grid", pxPerCell, metersPerCell }];
    }
    case "map:bands": {
      const { force, ...bands } = MapIntents[name].parse(raw);
      if (!s.map) throw new IntentError("NO_MAP");
      unlocked(ctx, force);
      if (!(bands.adjacent < bands.close && bands.close < bands.long)) throw new IntentError("BAD_BANDS");
      const was = s.map.bands;
      if (was.adjacent === bands.adjacent && was.close === bands.close && was.long === bands.long) return [];
      return [{ t: "map:bands", bands }];
    }
    case "deck:shelve": {
      MapIntents[name].parse(raw);
      if (!s.map) throw new IntentError("NO_MAP");
      if (s.decks.length >= CAP.decks) throw new IntentError("TOO_MANY_DECKS");
      return [{ t: "deck:shelved" }];
    }
    case "deck:switch":
    case "deck:delete": {
      const { deckId } = MapIntents[name].parse(raw);
      if (!s.decks.some((d) => d.map.id === deckId)) throw new IntentError("NO_SUCH_DECK");
      return [name === "deck:switch" ? { t: "deck:switched", deckId } : { t: "deck:removed", deckId }];
    }
    case "zones:reveal": {
      const { zoneIds, revealed } = MapIntents[name].parse(raw);
      const asked = new Set(zoneIds);
      if (zoneIds.some((id) => !s.zones.some((z) => z.id === id))) throw new IntentError("NO_SUCH_ZONE");
      // Only the zones it changes: a zone already shown is never shown again (its ping, its revealedAt), nor a hidden one
      // hidden again.
      const changed = s.zones.filter((z) => asked.has(z.id) && z.revealed !== revealed).map((z) => z.id);
      return changed.length ? [{ t: "zones:revealed", zoneIds: changed, revealed, at: ctx.now }] : [];
    }
  }
}
