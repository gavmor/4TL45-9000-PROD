import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { readKey, writeKey } from "../storage.js";
import { remainingOf, type TPoint, type TRoomState, type TTimer } from "@4tl45/shared";
import { clock, useNow } from "../api.js";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { eventIcon } from "../crew/event.js";
import { KIND_ICON, MapDefs } from "../map/deckplan.js";
import { failLine, useRoom } from "./frame.js";
import { say, usePack } from "./pack.js";
import { NewTimer, readingOf, TimerActions } from "./timers.js";

// W-03-later (design docs/design/v2/warden-c/pages/W-03-later.html, signed off 2026-10-08): OPS's last row. MINI-MAP
// (MAP-08): the deckplan's zones and tokens, a click on a zone reveals or hides it, a token drags (one token:move per
// drop). TIMERS: every countdown with W-07's buttons, NEW TIMER opening W-07's form above the row. QUICK EVENTS: the
// pack's presets, each opening W-07's broadcaster filled in, never broadcasting on one click. HIDE folds the row into a
// bar (remembered in this browser).

const HIDDEN_KEY = "atl45.laterHidden";
const CELLS = 10;
/** A press that moves less than this is a click, not a drag. */
const CLICK_PX = 4;

const readHidden = () => readKey(HIDDEN_KEY) === "1";

export function LaterRow({ state }: { state: TRoomState }) {
  const { roomId, live } = useRoom();
  const [hidden, setHidden] = useState(readHidden);
  const [form, setForm] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const now = useNow(state.timers.some((x) => x.state === "running")) + live.offset;
  const fold = (h: boolean) => {
    setHidden(h);
    writeKey(HIDDEN_KEY, h ? "1" : "0");
  };
  const revealed = state.zones.filter((z) => z.revealed).length;
  const base = `/warden/room/${roomId}`;

  if (hidden) {
    // The next to run out: the soonest running one, else the first.
    const next = [...state.timers].sort((a, b) => Number(b.state === "running") - Number(a.state === "running") || remainingOf(a, now) - remainingOf(b, now))[0];
    return (
      <section className="later-bar" id="later-bar" aria-label={t("ops.later.aria")}>
        <a className="later-bar__item" href={`${base}/map`}><Icon id="mod.nav" /><span>{t("ops.later.map")}</span><span className="later-bar__meta">{t("ops.later.revealed", { n: revealed, m: state.zones.length })}</span></a>
        <a className="later-bar__item" href={`${base}/events?tab=timers`}>
          <Icon id="evt.countdown" /><span>{t("ops.later.timers")}</span>
          {next && <span className="later-bar__meta"><span>{next.label}</span> <span>{clock(remainingOf(next, now))}</span></span>}
        </a>
        <a className="later-bar__item" href={`${base}/events`}><Icon id="mod.events" /><span>{t("ops.later.events")}</span></a>
        <button className="btn btn--sm btn--ghost later-bar__toggle" type="button" aria-expanded="false" aria-controls="later-row" onClick={() => fold(false)}>
          <Icon id="nav.collapse" /><span>{t("ops.later.show")}</span>
        </button>
      </section>
    );
  }
  return (
    <section className="later-grid later-grid--live" id="later-row" aria-label={t("ops.later.aria")}>
      <section className="cpanel frame later-panel" aria-labelledby="mm-h">
        <div className="cpanel__head">
          <h2 className="cpanel__title" id="mm-h"><Icon id="mod.nav" /><span>{t("ops.later.map")}</span></h2>
          <a className="btn btn--sm btn--ghost" href={`${base}/map`}><span>{t("frame.module.map")}</span><kbd className="kbd">3</kbd></a>
        </div>
        <div className="later-panel__body later-panel__body--map"><MiniMap state={state} /></div>
      </section>
      <section className="cpanel frame later-panel" aria-labelledby="tm-h">
        <div className="cpanel__head">
          <h2 className="cpanel__title" id="tm-h"><Icon id="evt.countdown" /><span>{t("ops.later.timers")}</span></h2>
          <a className="btn btn--sm btn--ghost" href={`${base}/events?tab=timers`}><span>{t("ops.later.all")}</span><kbd className="kbd">5</kbd></a>
        </div>
        <div className="later-panel__body">
          {state.timers.length > 0 && <ul className="b-list">{state.timers.map((x) => <MiniTimer key={x.id} timer={x} now={now} onFail={setFailed} />)}</ul>}
          {failed !== null && !form && <p className="later-panel__hint" role="status">{failed === "TOO_MANY_TIMERS" ? t("events.tooManyTimers") : failLine(failed)}</p>}
          <button className="btn btn--sm btn--ghost later-panel__new" type="button" aria-haspopup="dialog" aria-expanded={form} aria-controls="later-timer-form" onClick={() => setForm(true)}>
            <Icon id="act.add" /><span>{t("events.newTimer")}</span>
          </button>
        </div>
      </section>
      <section className="cpanel frame later-panel" aria-labelledby="qe-h">
        <div className="cpanel__head">
          <h2 className="cpanel__title" id="qe-h"><Icon id="mod.events" /><span>{t("ops.later.events")}</span></h2>
          <button className="icon-btn icon-btn--ghost later-toggle" type="button" aria-expanded="true" aria-controls="later-row" aria-label={t("ops.later.hide")} title={t("ops.later.hide")} onClick={() => fold(true)}>
            <Icon id="nav.collapse" />
          </button>
        </div>
        <div className="later-panel__body"><QuickEvents base={base} /></div>
      </section>
      {form && <NewTimer failed={failed} onSent={setFailed} onClose={() => { setForm(false); setFailed(null); }} />}
    </section>
  );
}

function MiniTimer({ timer: x, now, onFail }: { timer: TTimer; now: number; onFail: (code: string | null) => void }) {
  const { send } = useRoom();
  const { running, left, low, on } = readingOf(x, now, CELLS);
  const act = async (name: string, payload: unknown) => {
    const ack = await send(name, payload);
    onFail(ack.ok ? null : ack.code);
  };
  return (
    <li className={`mini-timer${low ? " mini-timer--low" : ""}${running ? "" : " mini-timer--paused"}`}>
      <span className="mini-timer__label">{x.label}</span>
      <span className="mini-timer__left" role="timer" aria-label={t(running ? "term.timerLeft" : "term.timerPaused", { label: x.label })}>{clock(left)}</span>
      <div className={low ? "cells cells--warning cells--sm" : "cells cells--sm"} style={{ "--n": CELLS } as CSSProperties} aria-hidden="true">
        {Array.from({ length: CELLS }, (_, i) => <i key={i} className={i < on ? "cells__cell cells__cell--on" : "cells__cell"} />)}
      </div>
      <span className="mini-timer__actions"><TimerActions timer={x} act={act} /></span>
    </li>
  );
}

/**
 * MAP-08: the zones (a click reveals or hides one) and the tokens (a drag moves one), scaled to the panel. REP-01's
 * replay draws it `readOnly`: no handlers, so nothing it shows can send a thing.
 */
export function MiniMap({ state, readOnly = false }: { state: TRoomState; readOnly?: boolean }) {
  const { send } = useRoom();
  const svg = useRef<SVGSVGElement>(null);
  const press = useRef<{ id: string | null; zone: string | null; x: number; y: number; moved: boolean } | null>(null);
  const [moving, setMoving] = useState<{ id: string } & TPoint | null>(null);
  const map = state.map;
  if (!map) return <p className="later-panel__hint">{t(readOnly ? "replay.noMap" : "ops.later.noMap")}</p>;
  /** A pointer on the deckplan's own pixels, through the SVG's scale. */
  const at = (e: ReactPointerEvent): TPoint => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return { x: Math.round(Math.min(map.width, Math.max(0, p.x))), y: Math.round(Math.min(map.height, Math.max(0, p.y))) };
  };
  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    const target = e.target as Element;
    const token = target.closest("[data-token]")?.getAttribute("data-token") ?? null;
    const zone = token ? null : target.closest("[data-zone]")?.getAttribute("data-zone") ?? null;
    if (!token && !zone) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    press.current = { id: token, zone, x: e.clientX, y: e.clientY, moved: false };
  };
  const move = (e: ReactPointerEvent) => {
    const p = press.current;
    if (!p?.id || (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < CLICK_PX)) return;
    p.moved = true;
    setMoving({ id: p.id, ...at(e) });
  };
  const up = (e: ReactPointerEvent) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    if (p.id && p.moved) {
      const to = at(e);
      setMoving({ id: p.id, ...to });
      void send("token:move", { tokenId: p.id, ...to }).then(() => setMoving(null));
      return;
    }
    const z = p.zone ? state.zones.find((x) => x.id === p.zone) : undefined;
    if (z) void send("zones:reveal", { zoneIds: [z.id], revealed: !z.revealed });
  };
  return (
    <>
    {/* The hatch hidden zones are filled with: their fill is what a click on one hits. */}
    <MapDefs />
    <svg ref={svg} className="mini-map" viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="xMidYMid meet" role="group" aria-label={t("map.deckplanLabel", { name: map.name })}
      {...(!readOnly && { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: () => { press.current = null; setMoving(null); } })}>
      <rect className="map-plate" width={map.width} height={map.height} />
      {state.zones.map((z) => (
        <g key={z.id}>
          <polygon className={z.revealed ? "zone zone--revealed" : "zone zone--hidden"} points={z.polygon.map((p) => `${p.x},${p.y}`).join(" ")} data-zone={z.id}>
            <title>{`${z.name} · ${t(z.revealed ? "map.zone.revealed" : "map.zone.hidden").toLocaleLowerCase()}`}</title>
          </polygon>
        </g>
      ))}
      {state.tokens.map((k) => {
        const p = moving?.id === k.id ? moving : k;
        return (
          <g key={k.id} className={`token token--${k.kind}${k.locked ? " token--locked" : ""}${k.hidden ? " token--hidden" : ""}`} transform={`translate(${p.x} ${p.y})`} data-token={k.id} role="img"
            aria-label={`${t(`map.kind.${k.kind}`)} ${k.label}${k.locked ? t("map.token.locked") : ""}${k.hidden ? t("map.token.hidden") : ""}`}>
            <rect className="token__box" x={-14} y={-14} width={28} height={28} />
            <Icon id={(k.icon ?? KIND_ICON[k.kind]) as IconId} x={-8} y={-8} sprite />
          </g>
        );
      })}
    </svg>
    </>
  );
}

/** The pack's presets: each opens W-07 with it in the composer. */
function QuickEvents({ base }: { base: string }) {
  const pack = usePack();
  const locale = useLocale();
  return (
    <>
      <div className="quick-events">
        {(pack?.eventPresets ?? []).map((p) => (
          <a key={p.templateKey} className="preset quick-event" href={`${base}/events?preset=${encodeURIComponent(p.templateKey)}`}>
            <Icon id={eventIcon(p.templateKey)} /><span>{say(p.headline, locale)}</span>
          </a>
        ))}
      </div>
      <p className="later-panel__hint">{t("ops.later.hint")}</p>
    </>
  );
}
