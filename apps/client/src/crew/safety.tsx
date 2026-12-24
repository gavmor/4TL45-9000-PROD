import { useEffect, useRef, useState } from "react";
import type { TRoomState, TSafetySignal } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { failLine } from "../console/frame.js";
import { send } from "../console/live.js";
import { Layer } from "./layer.js";
import { Stripes } from "./event.js";

// C-03-safety (SAF-01…04; design docs/design/v2/crew/pages/C-03-safety.html): X-CARD and PAUSE with a 3 s UNDO and an
// optional note, the CHECK-IN, the room's lines and veils and an anonymous suggestion. Nothing here names the sender:
// the server stores these with no actor. The Warden's answer to a signal reaches every terminal as a ticker.

const UNDO_S = 3;
type Kind = "x" | "pause";
type Phase = { at: "idle" } | { at: "counting"; kind: Kind; left: number } | { at: "posting"; kind: Kind } | { at: "sent"; kind: Kind };

/**
 * The CHECK-INs this tab answered, kept through a reload (the server keeps one answer per seat and says
 * ALREADY_ANSWERED to another, which reads as answered too).
 */
const ANSWERED = "atl45.checkins";
const answered = new Set<string>((() => {
  try {
    return JSON.parse(sessionStorage.getItem(ANSWERED) ?? "[]") as string[];
  } catch {
    return [];
  }
})());
const markAnswered = (id: string) => {
  answered.add(id);
  try {
    sessionStorage.setItem(ANSWERED, JSON.stringify([...answered]));
  } catch {
    // shortcut: no storage (a private window), so a reload asks again; the server still takes one answer.
  }
};

/** A CHECK-IN open and not yet answered from here. */
export const checkinWaiting = (state: TRoomState) => !!state.safety.checkin && !answered.has(state.safety.checkin.id);

/**
 * SAFETY: on the strip, at the foot of every takeover and on C-02, so it is reachable from every crew screen (SAF-01).
 * While a CHECK-IN waits for this terminal's answer it says CHECK-IN, with a pulsing dot.
 */
export function SafetyButton({ state, onOpen, className = "btn btn--safety strip-safety" }: { state: TRoomState; onOpen: () => void; className?: string }) {
  const waiting = checkinWaiting(state);
  return (
    <button className={className} type="button" onClick={onOpen}>
      <Icon id={waiting ? "saf.checkin" : "saf.alert"} /><span>{t(waiting ? "safety.checkinWaiting" : "term.safety")}</span>
      {waiting && <i className="status-dot status-dot--pulse" aria-hidden="true" />}
    </button>
  );
}

const kindName = (k: Kind) => (k === "x" ? "X-CARD" : t("safety.pause"));
/** A refusal's words: the board's for a full queue, the shared ones for the rest (a TIMEOUT may have landed). */
const refusal = (code: string | undefined, full: [string, string]) =>
  code === "QUEUE_FULL" ? full : code === "RATE_LIMITED" ? [t("safety.rate"), t("safety.rateText")] : [failLine(code), ""];

function Problem({ words }: { words: string[] }) {
  return <div className="inline-error" role="alert"><Icon id="saf.alert" /><span><strong>{words[0]}</strong>{words[1] && <> · <span>{words[1]}</span></>}</span></div>;
}

export function SafetyPanel({ state, onClose }: { state: TRoomState; onClose: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const [note, setNote] = useState("");
  const [signalError, setSignalError] = useState<string[] | null>(null);
  const [full, setFull] = useState(false);
  // The suggestion form, open in place of the note (as on the board).
  const [suggesting, setSuggesting] = useState(false);

  const post = async (kind: Kind) => {
    setPhase({ at: "posting", kind });
    // Past its UNDO a signal is the player's choice made: queued if the link is down, and held after the rejoin.
    const ack = await send("safety:signal", { kind, note: note.trim() }, true);
    if (ack.ok) {
      setNote("");
      return setPhase({ at: "sent", kind });
    }
    setPhase({ at: "idle" });
    if (ack.code === "QUEUE_FULL") setFull(true);
    setSignalError(refusal(ack.code, [t("safety.full"), t("safety.fullText")]));
  };
  // The undo window: a second a cell. Closing the panel isn't UNDO: a signal still counting goes out then.
  const pending = useRef<{ kind: Kind; note: string } | null>(null);
  pending.current = phase.at === "counting" ? { kind: phase.kind, note: note.trim() } : null;
  useEffect(() => () => void (pending.current && send("safety:signal", pending.current, true)), []);
  useEffect(() => {
    if (phase.at !== "counting") return;
    const id = setTimeout(() => (phase.left > 1 ? setPhase({ ...phase, left: phase.left - 1 }) : void post(phase.kind)), 1000);
    // The page put away or closed isn't UNDO either: the signal goes now.
    const away = () => document.hidden && void post(phase.kind);
    document.addEventListener("visibilitychange", away);
    return () => {
      clearTimeout(id);
      document.removeEventListener("visibilitychange", away);
    };
  }, [phase]);

  const busy = phase.at === "counting" || phase.at === "posting";
  const checkin = state.safety.checkin;
  const [answer, setAnswer] = useState<{ busy: boolean; error: string[] | null }>({ busy: false, error: null });
  const [, rerender] = useState(0);
  const reply = async (level: "green" | "amber" | "red") => {
    setAnswer({ busy: true, error: null });
    const ack = await send("safety:reply", { checkinId: checkin!.id, level });
    if (ack.ok || ack.code === "ALREADY_ANSWERED") markAnswered(checkin!.id);
    setAnswer({ busy: false, error: ack.ok || ack.code === "ALREADY_ANSWERED" ? null : [failLine(ack.code), ""] });
    rerender((n) => n + 1);
  };
  const asking = checkin && !answered.has(checkin.id);

  return (
    <Layer labelledBy="sf-h" role="dialog" onClose={onClose}>
      <section className="sheet sheet--wide safety-sheet">
        <header className="sheet__head">
          <h2 className="sheet__title" id="sf-h" tabIndex={-1} ref={title}><Icon id="saf.alert" /><span>{t("safety.title")}</span></h2>
          <button className="icon-btn" type="button" aria-label={t("safety.close")} onClick={onClose}><Icon id="act.close" /></button>
        </header>
        <div className="sheet__body">
          <p className="anon"><Icon id="saf.anonymous" /><span>{t("safety.anon")}</span></p>
          {asking && !busy && (
            <div className="crew-section">
              <span className="label"><Icon id="saf.checkin" /><span>{t("safety.checkin")}</span></span>
              <div className="checkin-grid">
                {(["green", "amber", "red"] as const).map((level) => (
                  <button key={level} className={`checkin-btn checkin-btn--${level}`} type="button" disabled={answer.busy} onClick={() => void reply(level)}>
                    <i className="checkin-btn__swatch" /><span>{t(`safety.${level}`)}</span><span className="help">{t(`safety.${level}Text`)}</span>
                  </button>
                ))}
              </div>
              <p className="help">{t("safety.once")}</p>
              {answer.error && <Problem words={answer.error} />}
            </div>
          )}
          {checkin && !asking && !busy && (
            <div className="notice notice--nominal" role="status">
              <Icon id="saf.checkin" />
              <div className="notice__body"><span className="notice__title">{t("safety.answered")}</span><span className="notice__text">{t("safety.answeredText")}</span></div>
            </div>
          )}

          {phase.at === "idle" && (
            <>
              <div className="signal-grid">
                {(["x", "pause"] as const).map((k) => (
                  <button key={k} className="signal-btn" type="button" disabled={full} onClick={() => { setSignalError(null); setPhase({ at: "counting", kind: k, left: UNDO_S }); }}>
                    <Icon id={k === "x" ? "saf.xcard" : "saf.pause"} className="px-icon px-icon--32" /><span className="signal-btn__name">{kindName(k)}</span><span className="signal-btn__text">{t(k === "x" ? "safety.xText" : "safety.pauseText")}</span>
                  </button>
                ))}
              </div>
              {signalError && <Problem words={signalError} />}
              {!asking && !suggesting && (
                <div className="field">
                  <div className="field__head"><label className="field__label" htmlFor="sf-note">{t("safety.note")}</label><span className="char-count">{note.length} / 140</span></div>
                  <input className="input" id="sf-note" maxLength={140} value={note} onChange={(e) => setNote(e.target.value)} />
                </div>
              )}
            </>
          )}
          {busy && (
            <div className="undo-bar" role="status" aria-live="assertive">
              <div className="undo-bar__row">
                <span className="signal-btn__name"><Icon id={phase.kind === "x" ? "saf.xcard" : "saf.pause"} /><span>{t("safety.sending", { kind: kindName(phase.kind) })}</span></span>
                {phase.at === "counting" && <span className="undo-bar__count">{t("safety.seconds", { n: phase.left })}</span>}
              </div>
              <div className="undo-cells" aria-hidden="true">{Array.from({ length: UNDO_S }, (_, i) => <i key={i} className={phase.at === "counting" && i < phase.left ? "is-on" : undefined} />)}</div>
              <button className="btn btn--secondary btn--block" type="button" disabled={phase.at !== "counting"} onClick={() => setPhase({ at: "idle" })}><Icon id="saf.undo" /><span>{t("safety.undo")}</span></button>
            </div>
          )}
          {phase.at === "sent" && (
            <div className="undo-bar" role="status">
              <span className="signal-btn__name"><Icon id="act.confirm" /><span>{t("safety.sent", { kind: kindName(phase.kind) })}</span></span>
              <p className="help">{t(phase.kind === "x" ? "safety.sentX" : "safety.sentPause")}</p>
            </div>
          )}

          {!busy && <Lists state={state} open={suggesting} setOpen={setSuggesting} />}
        </div>
      </section>
    </Layer>
  );
}

/** The room's lines and veils, and an anonymous suggestion for either. */
function Lists({ state, open, setOpen }: { state: TRoomState; open: boolean; setOpen: (open: boolean) => void }) {
  const [kind, setKind] = useState<"line" | "veil">("line");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[] | null>(null);
  const [done, setDone] = useState(false);
  const suggest = async () => {
    setBusy(true);
    setError(null);
    const ack = await send("safety:suggest", { kind, text: text.trim() });
    setBusy(false);
    if (!ack.ok) return setError(refusal(ack.code, [t("safety.queueFull"), t("safety.queueFullText")]));
    setText("");
    setOpen(false);
    setDone(true);
  };
  const list = (key: "lines" | "veils") => (
    <div className="crew-section">
      <span className="label"><Icon id="saf.lines_veils" /><span>{t(`safety.${key}`)}</span></span>
      {state.safety[key].length ? <ul className="b-list lv-list">{state.safety[key].map((x) => <li key={x}>{x}</li>)}</ul> : <p className="help">{t("safety.none")}</p>}
    </div>
  );
  return (
    <>
      <div className="kv-grid">{list("lines")}{list("veils")}</div>
      {done && !open && (
        <div className="notice notice--nominal" role="status">
          <Icon id="act.confirm" />
          <div className="notice__body"><span className="notice__title">{t("safety.suggested")}</span><span className="notice__text">{t("safety.suggestedText")}</span></div>
        </div>
      )}
      {open ? (
        <div className="crew-section">
          <span className="label">{t("safety.suggestTitle")}</span>
          <div className="seg" role="group" aria-label={t("safety.kind")}>
            {(["line", "veil"] as const).map((k) => <button key={k} className="seg__opt" type="button" aria-pressed={kind === k} onClick={() => setKind(k)}><span>{t(`safety.${k}`)}</span></button>)}
          </div>
          <div className="field">
            <div className="field__head"><label className="field__label" htmlFor="sf-sug">{t("safety.text")}</label><span className="char-count">{text.length} / 80</span></div>
            <input className="input" id="sf-sug" maxLength={80} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          {error && <Problem words={error} />}
          <button className="btn btn--secondary btn--compact" type="button" disabled={busy || !text.trim()} onClick={() => void suggest()}><Icon id="act.add" /><span>{t("safety.suggest")}</span></button>
        </div>
      ) : (
        <button className="btn btn--ghost btn--compact" type="button" onClick={() => { setOpen(true); setDone(false); }}><Icon id="act.add" /><span>{t("safety.suggestOpen")}</span></button>
      )}
    </>
  );
}

/** The Warden's answer to a signal (SAF-02), for the whole table: CONTENT SKIPPED or TAKING A BREAK. Never says who. In the terminal's ticker slot. */
export function SafetyTicker({ signal, onClose }: { signal: TSafetySignal; onClose: () => void }) {
  const ack = signal.ack === "break" ? "break" : "skipped";
  return (
    <div className="ticker ticker--safety">
        <Stripes thin />
        <div className="ticker__row">
          <span className="ticker__icon"><Icon id={ack === "break" ? "saf.pause" : "saf.xcard"} /></span>
          <span><strong className="ticker__headline">{t(`safety.${ack}`)}</strong><span className="ticker__subline">{t(`safety.${ack}Text`)}</span></span>
          <button className="icon-btn ticker__close" type="button" aria-label={t("safety.dismiss")} onClick={onClose}><Icon id="act.close" /></button>
        </div>
    </div>
  );
}
