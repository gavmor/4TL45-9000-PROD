import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { metersBetween, rangeBand, type TGameMap, type TPoint } from "@4tl45/shared";
import { t } from "../i18n.js";

// The map's view, W-05's and NAV's (MAP-07): whole-step zoom 1×–4× about a point, a drag and the arrow keys pan, and
// the ruler's label. Each screen routes its own pointer (tokens, zones, a pinch) and asks this one to pan.

export const ZOOM_MAX = 4;
/** A press that moves less than this is a click (a tap), not a drag. */
const CLICK_PX = 4;
/** Arrow keys move the deckplan a cell of the board's grid at a time. */
const PAN_KEYS: Record<string, [number, number]> = { ArrowLeft: [32, 0], ArrowRight: [-32, 0], ArrowUp: [0, 32], ArrowDown: [0, -32] };

type Press = { x: number; y: number; moved: boolean };
type At = { clientX: number; clientY: number };
/** Whether a press has gone far enough from where it started to be a drag. */
export const dragging = (p: Press, e: At) => p.moved || Math.hypot(e.clientX - p.x, e.clientY - p.y) >= CLICK_PX;

export function useView(canvas: RefObject<HTMLDivElement | null>, origin: TPoint) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState(origin);
  const press = useRef<(Press & { from: TPoint }) | null>(null);
  return {
    zoom,
    setZoom,
    pan,
    setPan,
    /** Whole steps about a point of the canvas (its middle by default), so what is there stays there. */
    zoomTo(next: number, cx?: number, cy?: number) {
      const z = Math.min(ZOOM_MAX, Math.max(1, next));
      const box = canvas.current?.getBoundingClientRect();
      const [x, y] = cx !== undefined && cy !== undefined ? [cx, cy] : box ? [box.width / 2, box.height / 2] : [0, 0];
      setPan((p) => ({ x: x - ((x - p.x) * z) / zoom, y: y - ((y - p.y) * z) / zoom }));
      setZoom(z);
    },
    /** A press that may become a drag. */
    grab(e: At) {
      press.current = { x: e.clientX, y: e.clientY, from: pan, moved: false };
    },
    /** Pans with the pointer once the press is past a click; whether it did. */
    drag(e: At) {
      const d = press.current;
      if (!d || !dragging(d, e)) return false;
      d.moved = true;
      setPan({ x: d.from.x + e.clientX - d.x, y: d.from.y + e.clientY - d.y });
      return true;
    },
    /** The press let go: it, if there was one (not moved, it was a click). */
    release() {
      const d = press.current;
      press.current = null;
      return d;
    },
    /** The arrow keys pan; whether the key was one. */
    panKey(e: ReactKeyboardEvent) {
      const step = PAN_KEYS[e.key];
      if (!step) return false;
      e.preventDefault();
      setPan((p) => ({ x: p.x + step[0], y: p.y + step[1] }));
      return true;
    }
  };
}

/** The ruler as the deckplan draws it: its ends, and its length to a tenth of a metre with the range band. */
export function rulerMark(map: TGameMap, ruler: { from: TPoint; to: TPoint } | null, locale: string) {
  if (!ruler) return null;
  const metres = metersBetween(map, ruler.from, ruler.to);
  const n = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(metres);
  return { ...ruler, label: `${n} M · ${t(`map.range.${rangeBand(metres, map.bands)}`)}` };
}
