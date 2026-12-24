import { useEffect, useRef, useState, type CSSProperties, type SyntheticEvent } from "react";
import { remainingOf, type TTimer } from "@4tl45/shared";
import { clock, useNow } from "../api.js";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { FieldError } from "./crew-editor.js";
import { failLine, useRoom } from "./frame.js";

// W-07 · TIMERS (ATM-03): every countdown the room runs, counted down from the server's clock (`live.offset`), with
// PAUSE or RESUME, ±1:00 and STOP; and NEW TIMER (label, MM:SS, who sees it). A remaining time is a `timer` (live off):
// a live region around a ticking clock would speak every second.

const CELLS = 20;
const LOW_MS = 60_000;

/** "05:00", "5:00" or "5" (minutes) → ms, from 00:01 to 99:59; null when it is neither. */
export function parseDuration(text: string): number | null {
  const m = /^\s*(\d{1,2})(?::([0-5]\d))?\s*$/.exec(text);
  if (!m) return null;
  const ms = (Number(m[1]) * 60 + Number(m[2] ?? 0)) * 1000;
  return ms >= 1000 ? ms : null;
}

export function Timers() {
  const { live, send } = useRoom();
  const timers = live.state!.timers;
  const now = useNow(timers.some((x) => x.state === "running")) + live.offset;
  const [failed, setFailed] = useState<string | null>(null);
  const act = async (name: string, payload: unknown) => {
    const ack = await send(name, payload);
    setFailed(ack.ok ? null : ack.code);
  };
  return (
    <div className="timer-layout">
      {timers.length ? (
        <ul className="b-list timer-list">
          {timers.map((x) => <Row key={x.id} timer={x} now={now} act={act} />)}
        </ul>
      ) : (
        <div className="empty"><p className="empty__text">{t("events.noTimers")}</p></div>
      )}
      <NewTimer failed={failed} onSent={(code) => setFailed(code)} />
    </div>
  );
}

/** A countdown as its rows read it: time left of its whole (a shift past the start reads as the new whole), low in its last minute, the cells lit. */
export function readingOf(x: TTimer, now: number, cells: number) {
  const running = x.state === "running";
  const left = remainingOf(x, now);
  const of = Math.max(x.durationMs, left);
  return { running, left, of, low: running && left < LOW_MS, on: Math.round((left / of) * cells) };
}

/** PAUSE or RESUME, −1:00, +1:00 and STOP: W-07's row and OPS's (W-03-later). */
export function TimerActions({ timer: x, act }: { timer: TTimer; act: (name: string, payload: unknown) => Promise<void> }) {
  const running = x.state === "running";
  return (
    <>
      <button className="btn btn--sm btn--secondary" type="button" onClick={() => void act("timer:pause", { timerId: x.id, paused: running })}>
        <Icon id={running ? "act.hold" : "evt.countdown"} /><span>{t(running ? "events.pause" : "events.resume")}</span>
      </button>
      <button className="btn btn--sm btn--secondary" type="button" aria-label={t("events.minusMinute", { label: x.label })} onClick={() => void act("timer:extend", { timerId: x.id, byMs: -60_000 })}>−1:00</button>
      <button className="btn btn--sm btn--secondary" type="button" aria-label={t("events.plusMinute", { label: x.label })} onClick={() => void act("timer:extend", { timerId: x.id, byMs: 60_000 })}>+1:00</button>
      <button className="btn btn--sm btn--ghost" type="button" onClick={() => void act("timer:stop", { timerId: x.id })}>
        <Icon id="act.close" /><span>{t("events.stop")}</span>
      </button>
    </>
  );
}

function Row({ timer: x, now, act }: { timer: TTimer; now: number; act: (name: string, payload: unknown) => Promise<void> }) {
  const { running, left, of, low, on } = readingOf(x, now, CELLS);
  return (
    <li className={`timer frame${low ? " timer--low" : ""}${running ? "" : " timer--paused"}`}>
      <div>
        <h3 className="timer__label">{x.label}</h3>
        <div className="timer__meta">
          <span className={running ? "timer__state--running" : "timer__state--paused"}><Icon id={running ? "evt.countdown" : "act.hold"} /><span>{t(running ? "events.running" : "events.paused")}</span></span>
          <span><Icon id={x.visibility === "all" ? "roll.open" : "roll.hidden"} /><span>{t(x.visibility === "all" ? "events.everyoneSees" : "events.wardenOnly")}</span></span>
          <span>{t("events.of", { time: clock(of) })}</span>
          {low && <span className="timer__state--paused"><span>{t("events.underMinute")}</span></span>}
        </div>
      </div>
      <span className="timer__remaining" role="timer" aria-label={t("events.left", { label: x.label })}>{clock(left)}</span>
      <div className="timer__bar">
        <div className={low ? "cells cells--warning" : "cells"} style={{ "--n": CELLS } as CSSProperties} aria-hidden="true">
          {Array.from({ length: CELLS }, (_, i) => <i key={i} className={i < on ? "cells__cell cells__cell--on" : "cells__cell"} />)}
        </div>
      </div>
      <div className="timer__actions"><TimerActions timer={x} act={act} /></div>
    </li>
  );
}

/**
 * NEW TIMER: W-07's form, and W-03-later's (`onClose`), which pops above OPS's row with its label in focus, CANCEL or
 * Esc, and closes once the countdown runs.
 */
export function NewTimer({ failed, onSent, onClose }: { failed: string | null; onSent: (code: string | null) => void; onClose?: () => void }) {
  const { send } = useRoom();
  const [label, setLabel] = useState("");
  const [duration, setDuration] = useState("05:00");
  const [everyone, setEveryone] = useState(true);
  const [sending, setSending] = useState(false);
  // START stays pressable, as on the board: a missing label shows once START is pressed.
  const [tried, setTried] = useState(false);
  const labelRef = useRef<HTMLInputElement>(null);
  useEffect(() => void (onClose && labelRef.current?.focus()), []);
  const ms = parseDuration(duration);
  const id = onClose ? "lt" : "nt";
  const noLabel = tried && !label.trim();
  const start = async (e: SyntheticEvent) => {
    e.preventDefault();
    if (sending) return;
    if (!label.trim() || ms === null) {
      setTried(true);
      if (!label.trim()) labelRef.current?.focus();
      return;
    }
    setSending(true);
    const ack = await send("timer:start", { label, durationMs: ms, visibility: everyone ? "all" : "warden" });
    setSending(false);
    if (ack.ok) {
      setLabel("");
      setTried(false);
    }
    onSent(ack.ok ? null : ack.code);
    if (ack.ok) onClose?.();
  };
  const refusal = failed !== null && <FieldError text={failed === "TOO_MANY_TIMERS" ? t("events.tooManyTimers") : failLine(failed)} />;
  return (
    <form className={onClose ? "cpanel timer-form later-pop" : "cpanel timer-form"} id={onClose ? "later-timer-form" : undefined} noValidate aria-labelledby={`${id}-h`} onSubmit={(e) => void start(e)}
      onKeyDown={(e) => { if (onClose && e.key === "Escape") { e.preventDefault(); onClose(); } }}>
      <h2 className="cpanel__title" id={`${id}-h`}><Icon id="act.add" /><span>{t("events.newTimer")}</span></h2>
      <div className="field">
        <div className="field__head"><label className="field__label" htmlFor={`${id}-label`}>{t("events.timerLabel")}</label><span className="char-count">{label.length} / 40</span></div>
        <input ref={labelRef} className="input input--compact" id={`${id}-label`} maxLength={40} value={label} placeholder={t("events.timerLabelHint")} aria-invalid={noLabel || undefined} onChange={(e) => setLabel(e.target.value)} />
        {noLabel && <FieldError text={t("events.labelNeeded")} />}
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${id}-dur`}>{t("events.duration")}</label>
        <input className="input input--compact" id={`${id}-dur`} value={duration} aria-invalid={ms === null || undefined} onChange={(e) => setDuration(e.target.value)} />
        {ms === null && <FieldError text={t("events.durationBad")} />}
      </div>
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("events.whoSees")}</legend>
        <div className="seg seg--icons" role="group" aria-label={t("events.whoSees")}>
          <button className="seg__opt" type="button" aria-pressed={!everyone} onClick={() => setEveryone(false)}><Icon id="roll.hidden" /><span>{t("events.wardenOnly")}</span></button>
          <button className="seg__opt" type="button" aria-pressed={everyone} onClick={() => setEveryone(true)}><Icon id="roll.open" /><span>{t("events.everyoneOpt")}</span></button>
        </div>
      </fieldset>
      {onClose ? (
        <>
          <div className="later-pop__actions">
            {/* A refusal is read out here (aria-live); empty, it only takes the free room left of the buttons. */}
            <span aria-live="polite" style={{ flex: 1 }}>{refusal}</span>
            <button className="btn btn--ghost btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
            <button className="btn btn--primary btn--compact frame" type="submit" disabled={sending}><Icon id="evt.countdown" /><span>{t("ops.later.start")}</span></button>
          </div>
        </>
      ) : (
        <>
          {/* The hint is also where a refusal is read out (aria-live), so no empty line sits above START. */}
          <p className="side-block__hint" aria-live="polite">{t("events.timerHint")}{refusal}</p>
          <button className="btn btn--primary btn--compact frame" type="submit" disabled={sending}>
            <Icon id="evt.countdown" /><span>{t("events.startTimer")}</span>
          </button>
        </>
      )}
    </form>
  );
}
