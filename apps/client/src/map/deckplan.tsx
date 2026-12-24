import type { TGameMap, TPoint, TToken, TZone } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";

// The deckplan as one SVG at 1× (W-05's map; the crew's NAV draws the same): the tiles on the map's plate, its grid,
// then the zones and the tokens, all in the deckplan's own pixels. The caller zooms and pans the stage around it in
// whole steps; the tiles scale nearest-neighbor (the theme's `.map-svg image`).

/**
 * SETUP draws zone outlines; PLAY their reveal and the tokens; the players' view only what a phone receives (W-05's
 * PLAYERS SEE); NAV is that view on the phone itself (C-03-nav): the grid, the reveal's sweep, its own token marked.
 */
export type MapLook = "setup" | "play" | "player" | "nav";

/**
 * The marks on the map: the zone in focus, the zones just revealed (their ping), the token picked, the ruler; on NAV
 * the player's own token and where a locked one was dropped (`ghost`, before it goes back).
 */
export interface PlayMarks {
  focused: string | null;
  ping: ReadonlySet<string>;
  token: string | null;
  ruler: { from: TPoint; to: TPoint; label: string } | null;
  self?: string | null;
  ghost?: ({ id: string } & TPoint) | null;
}

/** A zone in SETUP's editor: an existing one (its id) or a new one, with its handles; `active` is the last one moved. */
export interface ZoneDraft {
  id: string | null;
  name: string;
  points: TPoint[];
  active: number | null;
}

export const KIND_ICON: Record<TToken["kind"], IconId> = { crew: "map.token_crew", npc: "map.token_npc", monster: "map.token_monster", prop: "map.token_prop" };
/** MAP-14's objects (ICONS-03; a crate is the library's); only the plan symbols turn, the furniture stands upright. */
export const OBJECTS: IconId[] = ["obj.door", "obj.door_double", "obj.door_slide", "obj.window", "obj.chair", "obj.table", "obj.locker", "obj.console", "obj.camera", "item.crate"];
export const TURNS: ReadonlySet<string> = new Set(["obj.door", "obj.door_double", "obj.door_slide", "obj.window"]);
/** MAP-15: the objects that open, close and lock. */
export const DOORS: ReadonlySet<string> = new Set(["obj.door", "obj.door_double", "obj.door_slide"]);

/**
 * What a token's plate reads: its label, a door's state (MAP-15: a label as well as a color), and ACCESS on a prop with
 * a puzzle behind it (PUZ-05: the Warden's link, a player's lock).
 */
const plateText = (k: TToken) =>
  [k.label, ...(k.door ? [t(`map.door.${k.door.state}`)] : []), ...(k.access || k.puzzleId ? [t("puzzle.lockMark")] : [])].join(" · ");

/** The hatch hidden zones are filled with (`#map-fog`): once on any page that draws a map. */
export function MapDefs() {
  return (
    <svg className="map-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="map-fog" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line className="fog-stroke" x1="1" y1="0" x2="1" y2="8" />
        </pattern>
      </defs>
    </svg>
  );
}

const points = (z: TZone) => z.polygon.map((p) => `${p.x},${p.y}`).join(" ");

type Box = [x1: number, y1: number, x2: number, y2: number];
/** Overlapping by more than 2 px: a label may touch a token's plate, as on the board. */
const hits = (a: Box, b: Box) => a[0] < b[2] - 2 && b[0] < a[2] - 2 && a[1] < b[3] - 2 && b[1] < a[3] - 2;
/** A token label's plate: about 7.2 px a character at the labels' 12 px, plus its padding. */
const plate = (label: string) => label.length * 7.2 + 12;
/** What a token covers: its box with any badges at its right, and the name plate under it (wider, but only below). */
const covers = (k: TToken): Box[] => {
  const half = plate(plateText(k)) / 2;
  return [[k.x - 14, k.y - 14, k.x + (k.hidden || k.locked ? 32 : 14), k.y + 14], [k.x - half, k.y + 17, k.x + half, k.y + 34]];
};

function Zone({ z, look, tokens, marks }: { z: TZone; look: MapLook; tokens: TToken[]; marks?: PlayMarks }) {
  const xs = z.polygon.map((p) => p.x);
  const [left, right, top] = [Math.min(...xs), Math.max(...xs), Math.min(...z.polygon.map((p) => p.y))];
  const state = t(z.revealed ? "map.zone.revealed" : "map.zone.hidden");
  const shown = look === "player" || look === "nav" || z.revealed;
  // The label sits in the zone's top-left corner, as on the board, or the top-right one when a token is in the way
  // (W-05 port fix 4); with both taken it stays left.
  // The name at 12 px with its tracking, about 7.5 px a character; the state's wider tracking, about 8.6.
  const w = Math.max(z.name.length * 7.5, look === "play" ? state.length * 8.6 : 0);
  const box = (x1: number): Box => [x1, top + 4, x1 + w, top + (look === "play" ? 34 : 20)];
  const clear = (b: Box) => !tokens.some((k) => covers(k).some((c) => hits(b, c)));
  const end = !clear(box(left + 7)) && clear(box(right - 7 - w));
  const x = end ? right - 7 : left + 7;
  const anchor = end ? "end" : undefined;
  return (
    <g className={look === "nav" && marks?.ping.has(z.id) ? "scan-sweep" : undefined}>
      <polygon
        className={`${look === "setup" ? "zone zone--outline" : shown ? "zone zone--revealed" : "zone zone--hidden"}${marks?.focused === z.id ? " zone--selected" : ""}${marks?.ping.has(z.id) ? " zone--ping" : ""}`}
        points={points(z)}
        data-zone={look === "player" || look === "nav" ? undefined : z.id}
      >
        <title>{`${z.name} · ${state.toLocaleLowerCase()}`}</title>
      </polygon>
      <text className={look === "play" && !shown ? "zone-label zone-label--hidden" : "zone-label"} x={x} y={top + 16} textAnchor={anchor}>{z.name}</text>
      {look === "play" && <text className={shown ? "zone-state zone-state--revealed" : "zone-state"} x={x} y={top + 29} textAnchor={anchor}>{state}</text>}
    </g>
  );
}

function Token({ k, picked, look, self = false, ghost = false }: { k: TToken; picked: boolean; look: MapLook; self?: boolean; ghost?: boolean }) {
  const text = plateText(k);
  const w = plate(text);
  const badges: IconId[] = [...(k.hidden ? ["map.hide" as const] : []), ...(k.locked ? ["act.lock" as const] : [])];
  const name = `${self ? t("map.token.you") : ""}${t(`map.kind.${k.kind}`)} ${text}${k.locked ? t("map.token.locked") : ""}${k.hidden ? t("map.token.hidden") : ""}`;
  return (
    <g
      className={`token token--${k.kind}${self ? " token--self" : ""}${ghost ? " token--reverting" : ""}${k.locked ? " token--locked" : ""}${k.hidden ? " token--hidden" : ""}${k.door ? ` token--door-${k.door.state}` : ""}${k.access || k.puzzleId ? " token--access" : ""}`}
      transform={`translate(${k.x} ${k.y})`}
      role={ghost ? undefined : "img"}
      aria-label={ghost ? undefined : name}
      aria-hidden={ghost || undefined}
      data-token={look === "play" || (self && !ghost) ? k.id : undefined}
    >
      {picked && <rect className="token__ring" x={-20} y={-20} width={40} height={40} />}
      {self && <rect className="token__self-ring" x={-20} y={-20} width={40} height={40} />}
      <rect className="token__box" x={-14} y={-14} width={28} height={28} />
      {/* A library icon, else the 1–2 character glyph, else its kind's icon; a phone's own token is always "you". */}
      {self ? <Icon id="map.token_self" className="px-icon" x={-8} y={-8} />
        : k.icon || !k.glyph ? <g transform={k.rot ? `rotate(${k.rot})` : undefined}><Icon id={(k.icon ?? KIND_ICON[k.kind]) as IconId} className="px-icon" x={-8} y={-8} sprite /></g> : <text className="token__label" y={4} textAnchor="middle">{k.glyph}</text>}
      <rect className="token__label-bg" x={-w / 2} y={17} width={w} height={17} />
      <text className="token__label" y={30} textAnchor="middle">{text}</text>
      {badges.map((id, i) => (
        <g key={id}>
          <rect className="token__badge-bg" x={16} y={-14 + i * 18} width={16} height={16} />
          <g className="token__badge"><Icon id={id} className="px-icon" x={16} y={-14 + i * 18} /></g>
        </g>
      ))}
    </g>
  );
}

/** The ruler: a dashed line, its ends, and its distance with the range band at the middle. */
function Ruler({ from, to, label }: { from: TPoint; to: TPoint; label: string }) {
  const [mx, my] = [(from.x + to.x) / 2, (from.y + to.y) / 2];
  const w = label.length * 7.2 + 14;
  return (
    <g className="ruler">
      <line className="ruler-line" x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
      <rect className="ruler-end" x={from.x - 3} y={from.y - 3} width={6} height={6} />
      <rect className="ruler-end" x={to.x - 3} y={to.y - 3} width={6} height={6} />
      <rect className="ruler-label-bg" x={mx - w / 2} y={my - 13} width={w} height={18} />
      <text className="ruler-label" x={mx} y={my} textAnchor="middle">{label}</text>
    </g>
  );
}

export function Deckplan({ map, zones, tokens, look, label, edit, marks, grid: strong }: { map: TGameMap; zones: TZone[]; tokens: TToken[]; look: MapLook; label: string; edit?: ZoneDraft | null; marks?: PlayMarks; grid?: boolean }) {
  const { width: w, height: h, tileSize: ts, pxPerCell: cell } = map;
  const player = look === "player" || look === "nav";
  let grid = "";
  for (let x = 0; x <= w; x += cell) grid += `M${x} 0V${h}`;
  for (let y = 0; y <= h; y += cell) grid += `M0 ${y}H${w}`;
  return (
    <svg className="map-svg" viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="group" aria-label={label}>
      {player ? (
        <g>
          <rect width={w} height={h} fill="var(--c-void)" />
          {look === "nav" && <path className="map-grid" d={grid} />}
          <text className="map-void-label" x={w / 2} y={h * 0.79} textAnchor="middle">{t("map.noData")}</text>
        </g>
      ) : (
        <rect className="map-plate" width={w} height={h} />
      )}
      {/* A phone gets every tile a revealed zone touches (MAP-05) and shows only what lies inside the zones. */}
      {player && (
        <defs>
          <clipPath id="map-revealed">{zones.map((z) => <polygon key={z.id} points={points(z)} />)}</clipPath>
        </defs>
      )}
      <g clipPath={player ? "url(#map-revealed)" : undefined}>
        {map.tiles.map((tile) => (
          <image key={tile.url} href={tile.url} x={tile.col * ts} y={tile.row * ts} width={Math.min(ts, w - tile.col * ts)} height={Math.min(ts, h - tile.row * ts)} preserveAspectRatio="none" />
        ))}
      </g>
      {!player && (
        <>
          {/* SHOW GRID (MAP-13) draws it strong enough to read over the image. */}
          <path className={strong ? "map-grid map-grid--strong" : "map-grid"} d={grid} />
          <text className="map-file" x={w - 8} y={h - 8} textAnchor="end">{`${map.name.toUpperCase()} · ${w} × ${h} PX`}</text>
        </>
      )}
      {zones.filter((z) => z.id !== edit?.id).map((z) => <Zone key={z.id} z={z} look={look} tokens={look === "setup" ? [] : tokens} marks={marks} />)}
      {edit && (
        <g>
          <polygon className="zone zone--editing" points={edit.points.map((p) => `${p.x},${p.y}`).join(" ")} />
          {edit.points.length > 0 && <text className="zone-label" x={Math.min(...edit.points.map((p) => p.x)) + 7} y={Math.min(...edit.points.map((p) => p.y)) + 16}>{edit.name}</text>}
          {/* 8 px handles (MAP-02): drag one to move it, double-click it to take it out. */}
          {edit.points.map((p, i) => <rect key={i} className={i === edit.active ? "zone-handle zone-handle--active" : "zone-handle"} x={p.x - 4} y={p.y - 4} width={8} height={8} data-point={i} />)}
        </g>
      )}
      {marks?.ruler && <Ruler {...marks.ruler} />}
      {marks?.ghost && tokens.filter((k) => k.id === marks.ghost!.id).map((k) => <Token key="ghost" k={{ ...k, x: marks.ghost!.x, y: marks.ghost!.y, locked: false }} picked={false} look={look} self ghost />)}
      {look !== "setup" && tokens.map((k) => <Token key={k.id} k={k} picked={marks?.token === k.id} look={look} self={marks?.self === k.id} />)}
    </svg>
  );
}

/** What the token colours and the zone fills mean (G on W-05, LEGEND on NAV). */
export function Legend() {
  return (
    <div className="map-legend" aria-label={t("map.legend")}>
      {(["crew", "npc", "monster", "prop"] as const).map((k) => (
        <span key={k} className={`map-legend__item map-legend__item--${k}`}><Icon id={KIND_ICON[k]} className="px-icon" /><span>{t(`map.kind.${k}`)}</span></span>
      ))}
      <span className="map-legend__item map-legend__item--fog"><i className="map-legend__swatch map-legend__swatch--revealed" /><span>{t("map.zone.revealed")}</span></span>
      <span className="map-legend__item map-legend__item--fog"><i className="map-legend__swatch" /><span>{t("map.zone.hidden")}</span></span>
    </div>
  );
}
