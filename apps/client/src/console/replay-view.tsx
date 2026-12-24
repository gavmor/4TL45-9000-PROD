import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { type Fact, type PlayedSession, type RoomEvent, type TCharacter, reduce, stateAt } from "@4tl45/shared";
import { hms, two } from "../api.js";
import { downloadLines, linesOf } from "../crew/log.js";
import { t } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { Modal } from "./console.js";
import { failLine, shortcutsOff, useRoom } from "./frame.js";
import { MiniMap } from "./ops-later.js";
import { CLASS_ICON } from "./room.js";

// W-09's REPLAY (REP-01; the board's `replay`, `playing` and `paused` states): one ended session, grey and read only.
// The room at the cursor is the live reducer over the log (`stateAt` at the session's start, then its own events up to
// the cursor), so nothing here can disagree with what happened, and nothing here sends a thing. The cursor is a time
// from the session's start: an intent's facts share a moment and move together; PLAY runs at 1× or 4× of the session's
// own clock. Port fix: the banner's live region is its state alone, never the ticking time (MEMORY: W-01, W-02).
// REP-03's RESUME FROM HERE is the one thing here that writes: asked first, between sessions, it restores the room to
// the cursor's event (`save:restore` with its seq; the server rebuilds it from its own log), then goes to ROOM.

const TICK_MS = 250;
type Lane = "rolls" | "panic" | "events" | "safety";
const LANES: Lane[] = ["rolls", "panic", "events", "safety"];
/** Where an event sits on the timeline; a death marks the panic lane, as the board draws it. */
const laneOf = (f: Fact): Lane | "death" | null =>
  f.t === "roll:logged" ? (f.roll.kind === "panic" ? "panic" : "rolls")
  : f.t === "event:fired" ? "events"
  : f.t === "safety:signal" ? "safety"
  : (f.t === "character:status" && f.status === "dead") || (f.t === "character:patched" && f.patch.status === "dead") ? "death"
  : null;
const LANE_AT: Record<Lane | "death", number> = { rolls: 0, panic: 1, events: 2, safety: 3, death: 1 };
const JUMPS: [string, Lane, IconId][] = [["roll", "rolls", "roll.dice"], ["panic", "panic", "roll.panic"], ["event", "events", "evt.alarm"]];
/** The board's lengths, h:mm:ss with the hours unpadded; its scale, h:mm. */
const length = (ms: number) => hms(ms).replace(/^0(?=\d:)/, "");
const scale = (ms: number) => length(ms).replace(/:\d\d$/, "");

export function ReplayView({ log, session, onClose }: { log: RoomEvent[]; session: PlayedSession; onClose: () => void }) {
  const { live, roomId, send } = useRoom();
  const room = live.state!.room;
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const own = useMemo(() => log.filter((e) => e.seq > session.from && e.seq <= session.to!), [log, session]);
  const start = useMemo(() => stateAt(log, session.from), [log, session]);
  const total = Math.max(1, session.endedAt! - session.startedAt);
  const [at, setAt] = useState(0);
  const [phase, setPhase] = useState<"idle" | "playing" | "paused">("idle");
  const [speed, setSpeed] = useState<1 | 4>(1);
  const [shown, setShown] = useState<ReadonlySet<Lane>>(new Set(LANES));
  const track = useRef<HTMLDivElement>(null);
  const offset = (e: RoomEvent) => e.ts - session.startedAt;
  const applied = own.findIndex((e) => offset(e) > at) === -1 ? own.length : own.findIndex((e) => offset(e) > at);
  const state = useMemo(() => own.slice(0, applied).reduce(reduce, start), [own, applied, start]);
  // STEP moves between the moments the feed shows (a seat's connection writes no line), and marks the cursor's.
  const stops = useMemo(() => new Set(linesOf(own, start, true).map((l) => l.seq)), [own, start]);
  const lastStop = own.slice(0, applied).reverse().find((e) => stops.has(e.seq));
  // RESUME FROM HERE: the last event at the cursor (the session's start before any), the moment the room shows.
  const here = applied ? own[applied - 1]! : null;
  const resume = async () => {
    const ack = await send("save:restore", { seq: here?.seq ?? session.from });
    if (ack.ok) location.assign(`/warden/room/${roomId}/room`);
    else setFailed(ack.code);
  };

  // PLAY: the session's clock at 1× or 4×, to its end.
  useEffect(() => {
    if (phase !== "playing") return;
    const id = setInterval(() => setAt((x) => Math.min(total, x + TICK_MS * speed)), TICK_MS);
    return () => clearInterval(id);
  }, [phase, speed, total]);
  useEffect(() => {
    if (phase === "playing" && at >= total) setPhase("paused");
  }, [phase, at, total]);

  const hold = () => setPhase((p) => (p === "playing" ? "paused" : p));
  const go = (ms: number) => {
    hold();
    setAt(Math.max(0, Math.min(total, ms)));
  };
  const step = (dir: 1 | -1) => {
    if (dir > 0) {
      const next = own.find((e) => offset(e) > at && stops.has(e.seq));
      if (next) go(offset(next));
      return;
    }
    const here = lastStop ? offset(lastStop) : 0;
    const prev = own.slice(0, applied).reverse().find((e) => stops.has(e.seq) && offset(e) < here);
    go(prev ? offset(prev) : 0);
  };
  const jump = (lane: Lane) => {
    const next = own.find((e) => offset(e) > at && laneOf(e.fact) === lane);
    if (next) go(offset(next));
  };
  const play = () => {
    if (phase === "playing") return setPhase("paused");
    if (at >= total) setAt(0);
    setPhase("playing");
  };
  const scrub = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = track.current!.getBoundingClientRect();
    go(((e.clientX - r.left) / r.width) * total);
  };

  // Space plays or pauses, ← → step, Esc goes back to the archive (the board's keys).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (shortcutsOff(e) || e.shiftKey) return;
      const button = e.target instanceof HTMLButtonElement;
      if (e.key === " " && !button) {
        e.preventDefault();
        play();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        step(e.key === "ArrowLeft" ? -1 : 1);
      } else if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });

  const crew = (state.characters as TCharacter[]).filter((c) => c.seatId !== null && c.status !== "creating");
  const lines = linesOf(own.slice(0, applied), state, true).reverse().slice(0, 12);
  const revealed = state.zones.filter((z) => z.revealed).length;
  const pct = (ms: number) => `${(Math.min(total, Math.max(0, ms)) / total) * 100}%`;
  const stateWord = phase === "playing" ? (["evt.countdown", t("replay.state.playing", { speed })] as const) : phase === "paused" ? (["act.hold", t("replay.state.paused")] as const) : (["act.lock", t("replay.state.idle")] as const);

  return (
    <div className="replay">
      <div className="replay-banner">
        <h1 className="replay-banner__label"><Icon id="mod.replay" /><span>{`${t("replay.banner", { n: two(session.n) })} ${hms(at)}`}</span></h1>
        <span className="replay-banner__state" role="status"><Icon id={stateWord[0]} /><span>{stateWord[1]}</span></span>
        <div className="replay-banner__actions">
          <button className="btn btn--sm btn--secondary" type="button" disabled={room.status === "live"} title={room.status === "live" ? t("replay.resumeLive") : undefined} onClick={() => {
            hold();
            setFailed(null);
            setAsking(true);
          }}><span>{t("replay.resume")}</span></button>
          {/* REP-04: the session as the LOG reads it, timed from its start. */}
          <button className="btn btn--sm btn--secondary" type="button" onClick={() => downloadLines(`transcript-${room.code}-session-${two(session.n)}.txt`, t("replay.transcriptHeading", { room: room.name, n: two(session.n) }), linesOf(own, start, true), (ts) => hms(ts - session.startedAt))}>
            <Icon id="act.export" /><span>{t("replay.transcript")}</span>
          </button>
          <button className="btn btn--sm btn--ghost" type="button" onClick={onClose}><Icon id="act.close" /><span>{t("replay.archive")}</span><kbd className="kbd">Esc</kbd></button>
        </div>
      </div>
      <div className="replay-grid">
        <div className="replay-crew" aria-label={t("replay.crew")}>
          {crew.map((c) => {
            const on = c.health.max ? Math.round((c.health.current / c.health.max) * 16) : 0;
            return (
              <article key={c.id} className="snap-card">
                <div className="snap-card__head"><Icon id={CLASS_ICON[c.classId] ?? "mod.crew"} /><h3 className="snap-card__name">{c.name}</h3></div>
                <div className="snap-card__row">
                  <span><Icon id="vit.health" /><strong>{`${c.health.current}/${c.health.max}`}</strong></span>
                  <span><Icon id="vit.wound" /><strong>{`${c.wounds.current}/${c.wounds.max}`}</strong></span>
                  <span><Icon id="vit.stress" /><strong>{c.stress.current}</strong></span>
                  {c.bleeding > 0 && <span><Icon id="vit.bleeding" /><strong>{c.bleeding}</strong></span>}
                </div>
                <div className="cells" style={{ "--n": 16 } as CSSProperties} aria-hidden="true">
                  {Array.from({ length: 16 }, (_, i) => <i key={i} className={i < on ? "cells__cell cells__cell--on" : "cells__cell"} />)}
                </div>
              </article>
            );
          })}
        </div>
        <section className="cpanel replay-map" aria-labelledby="rm-h">
          <div className="cpanel__head"><h2 className="cpanel__title" id="rm-h"><Icon id="mod.nav" /><span>{t("replay.map")}</span></h2><span className="channel__meta">{t(revealed === 1 ? "replay.zones.one" : "replay.zones", { n: revealed })}</span></div>
          <div className="cpanel__body"><MiniMap state={state} readOnly /></div>
        </section>
        <section className="cpanel" aria-labelledby="rf-h">
          <div className="cpanel__head"><h2 className="cpanel__title" id="rf-h"><Icon id="mod.log" /><span>{t("replay.feed")}</span></h2><span className="channel__meta">{t("replay.feedMeta")}</span></div>
          <div className="cpanel__body cpanel__body--flush">
            {lines.length ? (
              <ol className="b-list" aria-live={phase === "playing" ? "off" : "polite"}>
                {lines.map((l, i) => (
                  <li key={`${l.seq}-${i}`} className={`feed-mark${l.ts === lastStop?.ts ? " feed-mark--cursor" : ""}${l.kind === "safety" ? " feed-mark--safety" : ""}${l.hidden ? " feed-mark--hidden" : ""}`}>
                    <time className="feed-mark__time">{hms(l.ts - session.startedAt)}</time>
                    <Icon id={l.icon} />
                    <span className="feed-mark__text"><span className="feed-mark__title">{l.text}</span></span>
                  </li>
                ))}
              </ol>
            ) : <p className="field__hint" style={{ padding: "var(--cs-4)" }}>{t("replay.feedEmpty")}</p>}
          </div>
        </section>
      </div>
      <section className="timeline" aria-label={t("replay.controls")}>
        <div className="timeline__body">
          <div className="timeline__lanes" aria-hidden="true">{LANES.map((l) => <span key={l}>{t(`replay.lane.${l}`)}</span>)}</div>
          <div ref={track} className="timeline__track" role="slider" tabIndex={0} aria-label={t("replay.track")} aria-valuemin={0} aria-valuemax={Math.round(total / 1000)} aria-valuenow={Math.round(at / 1000)} aria-valuetext={hms(at)}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              scrub(e);
            }}
            onPointerMove={(e) => e.buttons === 1 && scrub(e)}>
            <span className="timeline__played" style={{ "--at": pct(at) } as CSSProperties} />
            {own.map((e) => {
              const lane = laneOf(e.fact);
              if (!lane || (lane !== "death" && !shown.has(lane))) return null;
              return <i key={e.seq} className={`tl-mark tl-mark--${lane === "rolls" ? "roll" : lane === "events" ? "event" : lane}`} style={{ "--at": pct(offset(e)), "--lane": LANE_AT[lane] } as CSSProperties} title={t(`replay.mark.${lane}`)} />;
            })}
            <span className="timeline__cursor" style={{ "--at": pct(at) } as CSSProperties} />
          </div>
          <div className="timeline__scale" aria-hidden="true">{[0, 1, 2, 3].map((q) => <span key={q}>{scale((total * q) / 4)}</span>)}<span>{length(total)}</span></div>
        </div>
        <div className="transport">
          <div className="transport__group">
            <button className="icon-btn" type="button" aria-label={t("replay.stepBack")} title={`${t("replay.stepBack")} (←)`} aria-keyshortcuts="ArrowLeft" onClick={() => step(-1)}><Icon id="nav.prev" /></button>
            <button className="btn btn--primary btn--compact" type="button" onClick={play}>
              <Icon id={phase === "playing" ? "act.hold" : "evt.countdown"} /><span>{t(phase === "playing" ? "replay.pause" : "replay.play")}</span><kbd className="kbd">Space</kbd>
            </button>
            <button className="icon-btn" type="button" aria-label={t("replay.stepForward")} title={`${t("replay.stepForward")} (→)`} aria-keyshortcuts="ArrowRight" onClick={() => step(1)}><Icon id="nav.next" /></button>
            <div className="seg" role="group" aria-label={t("replay.speed")}>
              {([1, 4] as const).map((s) => <button key={s} className="seg__opt" type="button" aria-pressed={speed === s} onClick={() => setSpeed(s)}><span>{`${s}×`}</span></button>)}
            </div>
          </div>
          <span className="transport__time">{hms(at)} <small>{`/ ${length(total)}`}</small></span>
          <div className="transport__group">
            <span className="transport__label">{t("replay.jump")}</span>
            {JUMPS.map(([key, lane, icon]) => <button key={key} className="btn btn--sm btn--secondary" type="button" onClick={() => jump(lane)}><Icon id={icon} /><span>{t(`replay.jump.${key}`)}</span></button>)}
          </div>
          <div className="transport__group">
            <span className="transport__label">{t("replay.show")}</span>
            <div className="seg timeline-filter" role="group" aria-label={t("replay.filters")}>
              {LANES.map((l) => (
                <button key={l} className="seg__opt" type="button" aria-pressed={shown.has(l)} onClick={() => setShown((s) => new Set(s.has(l) ? [...s].filter((x) => x !== l) : [...s, l]))}><span>{t(`replay.lane.${l}`)}</span></button>
              ))}
            </div>
          </div>
        </div>
      </section>
      {asking && (
        <Modal onClose={() => setAsking(false)}>
          <section className="modal modal--danger frame" role="alertdialog" aria-modal="true" aria-labelledby="rs-h" aria-describedby="rs-t">
            <h2 className="modal__title" id="rs-h"><Icon id="mod.replay" /><span>{t("replay.resumeTitle", { n: two(session.n), time: hms(here ? offset(here) : 0) })}</span></h2>
            <p className="modal__text" id="rs-t">{t("replay.resumeText")}</p>
            {failed && <p className="inline-error" role="alert"><Icon id="roll.panic" /><span>{failed === "ALREADY_LIVE" ? t("replay.resumeLive") : failLine(failed)}</span></p>}
            <div className="modal__actions">
              <button className="btn btn--secondary btn--compact" type="button" onClick={() => setAsking(false)} data-autofocus><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
              <button className="btn btn--danger-solid btn--compact" type="button" onClick={() => void resume()}><Icon id="mod.replay" /><span>{t("replay.resumeConfirm")}</span></button>
            </div>
          </section>
        </Modal>
      )}
    </div>
  );
}
