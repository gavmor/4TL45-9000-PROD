import type { TBands, TGameMap, TPoint, TRangeBand } from "../entities.js";

// Range on the deckplan (PRD §4, MAP-03): the grid turns pixels into metres, and the bands name a distance for the
// rules (a weapon's reach, who is close). The rulers (MAP-07, W-05) read both from here.

/** Adjacent below its threshold; Close and Long up to theirs; Extreme beyond. */
export const rangeBand = (meters: number, b: TBands): TRangeBand =>
  meters < b.adjacent ? "adjacent" : meters <= b.close ? "close" : meters <= b.long ? "long" : "extreme";

/** Metres between two points of a deckplan, at its grid scale. */
export const metersBetween = (map: Pick<TGameMap, "pxPerCell" | "metersPerCell">, a: TPoint, b: TPoint) =>
  (Math.hypot(b.x - a.x, b.y - a.y) / map.pxPerCell) * map.metersPerCell;
