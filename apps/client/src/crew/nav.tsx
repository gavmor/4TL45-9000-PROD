import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { TCharacter, TPoint, TRoomState } from "@4tl45/shared";
import { send } from "../console/live.js";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { Deckplan, Legend } from "../map/deckplan.js";
import { ZOOM_MAX, dragging, rulerMark, useView } from "../map/view.js";
import { AccessList } from "./puzzle.js";
import { ZoneReadings, ownToken, yourZone } from "./telemetry.js";

// C-03-nav · NAV (F2, MAP-07; design docs/design/v2/crew/pages/C-03-nav.html): the deckplan as this phone receives it
// (revealed zones, their tiles, visible tokens: MAP-05 is the server's), drawn by W-05's Deckplan. A drag pans; − and +
// or a pinch zoom in whole steps (1×–4×, nearest-neighbour); RECENTER brings the player's own token back to the middle
// (the whole deckplan, where it fits). The own token is ringed and moves by a drag (one token:move per drop) unless the
// Warden locked it: then a ghost shows where it was dropped and TOKEN LOCKED says why it went back. With RULER on, a
// drag measures in metres with its range band. A zone just revealed sweeps in (instant under REDUCE FX).

const GHOST_MS = 3000;


/** "KESTREL-B.PNG · 3 ZONES": NAV's head line; nothing with no deckplan. */
export function navLabel(state: TRoomState): string | null {
  if (!state.map) return null;
  const n = state.zones.length;
  // A player gets the name once a zone is revealed (OQ-30); until then, a neutral one.
  return `${(state.map.name || t("nav.unnamed")).toUpperCase()} · ${n === 1 ? t("map.oneZone") : t("map.zones", { n })}`;
}

export function NavProgram({ state, me }: { state: TRoomState; me: TCharacter | null }) {
  const locale = useLocale();
  const map = state.map;
  const own = ownToken(state, me);
  const [legend, setLegend] = useState(false);
  const [rulerOn, setRulerOn] = useState(false);
  const [ruler, setRuler] = useState<{ from: TPoint; to: TPoint } | null>(null);
  const [moving, setMoving] = useState<TPoint | null>(null);
  const [ghost, setGhost] = useState<TPoint | null>(null);
  const [ping, setPing] = useState<ReadonlySet<string>>(new Set());
  const canvas = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const view = useView(canvas, { x: 0, y: 0 });
  const { zoom, pan, setPan } = view;
  // Until the player pans or zooms, the view follows the canvas's size (a phone shows NAV only once F2 opens it).
  const touched = useRef(false);
  const pointers = useRef(new Map<number, TPoint>());
  const pinch = useRef<{ d0: number; z0: number } | null>(null);
  const carry = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const measuring = useRef(false);
  const seen = useRef<Set<string> | null>(null);

  /** Where RECENTER puts the deckplan at zoom `z`: whole, where it fits; else the own token (or its middle) centred. */
  const centred = (z: number): TPoint => {
    const box = canvas.current?.getBoundingClientRect();
    if (!map || !box || !box.width) return { x: 0, y: 0 };
    if (map.width * z <= box.width && map.height * z <= box.height) return { x: 0, y: 0 };
    const at = own ?? { x: map.width / 2, y: map.height / 2 };
    return { x: box.width / 2 - at.x * z, y: box.height / 2 - at.y * z };
  };
  const recenter = () => {
    touched.current = false;
    setPan(centred(zoom));
  };
  const follow = useRef(() => {});
  follow.current = () => !touched.current && setPan(centred(zoom));
  useEffect(() => {
    const box = canvas.current;
    if (!box) return;
    const sized = new ResizeObserver(() => follow.current());
    sized.observe(box);
    return () => sized.disconnect();
  }, [map?.id]);

  // A zone just revealed sweeps in; those already revealed when NAV opened don't.
  useEffect(() => {
    const now = new Set(state.zones.map((z) => z.id));
    const fresh = seen.current ? [...now].filter((id) => !seen.current!.has(id)) : [];
    seen.current = now;
    if (!fresh.length) return;
    setPing(new Set(fresh));
    const done = setTimeout(() => setPing(new Set()), 1000);
    return () => clearTimeout(done);
  }, [state.zones]);
  // A dropped token keeps its new place until the room has it there (or it is gone).
  useEffect(() => {
    if (moving && (!own || (own.x === moving.x && own.y === moving.y))) setMoving(null);
  }, [own?.x, own?.y, moving]);
  useEffect(() => {
    if (!ghost) return;
    const done = setTimeout(() => setGhost(null), GHOST_MS);
    return () => clearTimeout(done);
  }, [ghost]);

  if (!map) {
    return (
      <div className="empty">
        <h3 className="empty__title"><Icon id="map.deck" /><span>{t("map.noDeckplanYet")}</span></h3>
        <p className="empty__text">{t("nav.noMapText")}</p>
      </div>
    );
  }

  /** A zoom is the player's: the view stops following the canvas's size. */
  const zoomTo = (next: number, cx?: number, cy?: number) => {
    touched.current = true;
    view.zoomTo(next, cx, cy);
  };
  /** Where the pointer is on the deckplan, in whole pixels. */
  const at = (e: { clientX: number; clientY: number }): TPoint => {
    const box = stage.current!.getBoundingClientRect();
    const x = Math.round((e.clientX - box.left) / zoom);
    const y = Math.round((e.clientY - box.top) / zoom);
    return { x: Math.min(map.width, Math.max(0, x)), y: Math.min(map.height, Math.max(0, y)) };
  };
  /** The centre of a token under the pointer (its 28 px box): a ruler's ends snap to it. */
  const onToken = (e: ReactPointerEvent): TPoint | null => {
    const p = at(e);
    const k = state.tokens.find((x) => Math.abs(x.x - p.x) <= 14 && Math.abs(x.y - p.y) <= 14);
    return k ? { x: k.x, y: k.y } : null;
  };

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    if (target !== e.currentTarget && !target.closest(".map-stage")) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // A second finger turns whatever the first was doing into a pinch.
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [TPoint, TPoint];
      pinch.current = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: zoom };
      view.release();
      carry.current = null;
      measuring.current = false;
      return;
    }
    if (pointers.current.size > 2) return;
    if (rulerOn) {
      measuring.current = true;
      const p = onToken(e) ?? at(e);
      setRuler({ from: p, to: p });
    } else if (own && target.closest(`[data-token="${own.id}"]`)) carry.current = { x: e.clientX, y: e.clientY, moved: false };
    else view.grab(e);
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinch.current;
    if (p) {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()] as [TPoint, TPoint];
      const box = e.currentTarget.getBoundingClientRect();
      zoomTo(Math.round((p.z0 * Math.hypot(a.x - b.x, a.y - b.y)) / p.d0), (a.x + b.x) / 2 - box.left, (a.y + b.y) / 2 - box.top);
      return;
    }
    if (measuring.current) {
      const to = at(e);
      setRuler((r) => r && { ...r, to });
      return;
    }
    const c = carry.current;
    if (c) {
      if (!dragging(c, e)) return;
      c.moved = true;
      setMoving(at(e));
      return;
    }
    if (view.drag(e)) touched.current = true;
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pinch.current) {
      if (!pointers.current.size) pinch.current = null;
      return;
    }
    if (measuring.current) {
      measuring.current = false;
      const end = onToken(e);
      if (end) setRuler((r) => r && { ...r, to: end });
    }
    const c = carry.current;
    carry.current = null;
    view.release();
    if (!c?.moved || !own) return;
    const p = at(e);
    // A locked token stays put: a ghost where it was dropped, and why.
    if (own.locked) {
      setMoving(null);
      setGhost(p);
      return;
    }
    setMoving(p);
    void send("token:move", { tokenId: own.id, ...p }).then((ack) => {
      if (ack.ok) return;
      setMoving(null);
      if (ack.code === "LOCKED") setGhost(p);
    });
  };
  const panBy = (e: ReactKeyboardEvent) => {
    if (view.panKey(e)) touched.current = true;
  };

  const tokens = moving && own ? state.tokens.map((k) => (k.id === own.id ? { ...k, ...moving } : k)) : state.tokens;
  /** A band's threshold as set: "1", "2.5". */
  const band = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);
  const marks = {
    focused: null,
    ping,
    token: null,
    self: own?.id ?? null,
    ghost: ghost && own ? { id: own.id, ...ghost } : null,
    ruler: rulerMark(map, ruler, locale)
  };
  const here = yourZone(state, me);

  return (
    <>
      <div className="nav-view">
        <div className="map-toolbar" role="toolbar" aria-label={t("map.tools")}>
          <button className="icon-btn" type="button" aria-label={t("map.zoomOut")} disabled={zoom === 1} onClick={() => zoomTo(zoom - 1)}><Icon id="map.zoom_out" /></button>
          <span className="map-zoom" aria-live="polite">{zoom}×</span>
          <button className="icon-btn" type="button" aria-label={t("map.zoomIn")} disabled={zoom === ZOOM_MAX} onClick={() => zoomTo(zoom + 1)}><Icon id="map.zoom_in" /></button>
          <button className="icon-btn" type="button" aria-label={t("map.recenter")} onClick={recenter}><Icon id="map.recenter" /></button>
          <span className="map-toolbar__sep" />
          <button className="icon-btn" type="button" aria-pressed={rulerOn} aria-label={t("nav.ruler")} onClick={() => { setRulerOn(!rulerOn); setRuler(null); }}><Icon id="map.ruler" /></button>
          <button className="icon-btn" type="button" aria-pressed={legend} aria-label={t("map.legend")} onClick={() => setLegend(!legend)}><Icon id="map.zone" /></button>
        </div>
        <div className="map-canvas" ref={canvas} tabIndex={0} aria-label={t("map.stage")} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={panBy}>
          <div className="map-stage map-stage--nav" ref={stage} style={{ "--zoom": zoom, "--pan-x": `${pan.x}px`, "--pan-y": `${pan.y}px`, width: map.width, height: map.height } as CSSProperties}>
            <Deckplan map={map} zones={state.zones} tokens={tokens} look="nav" label={t("nav.deckplanLabel", { name: map.name || t("nav.unnamed") })} marks={marks} />
          </div>
          {legend && <Legend />}
          {ghost && (
            <div className="revert-toast" role="alert">
              <Icon id="act.lock" /><span><strong>{t("nav.lockedTitle")}</strong> · <span>{t("nav.lockedText")}</span></span>
            </div>
          )}
        </div>
      </div>
      {here && (
        <div className="nav-zone-env">
          <span className="label"><span>{t("nav.yourZone")}</span> <span>{here.name}</span></span>
          <ZoneReadings zone={here} ship={state.env} />
        </div>
      )}
      <AccessList state={state} />
      {rulerOn && <p className="help">{t("nav.rulerHelp", { adjacent: band(map.bands.adjacent), close: band(map.bands.close), long: band(map.bands.long) })}</p>}
    </>
  );
}
