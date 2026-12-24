import { useEffect, useState } from "react";
import { io } from "socket.io-client";
import type { TRoomState } from "@4tl45/shared";
import { clock, useNow } from "../api.js";
import { CELLS, cleanCode, useCodeCells } from "../code-cells.js";
import { LOCALES, setLocale, t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { getSettings, systemReducedMotion } from "../settings.js";
import { VERSION, usePageTitle } from "../shell.js";
import { canKeepSeat, savedSeat, saveSeat, type SavedSeat } from "./seat.js";

// C-01 · crew access (design docs/design/v2/crew/pages/C-01.html; ACC-01, ACC-06): a boot self-test, the room's code,
// a callsign, CONNECT, then the terminal. A browser that holds a seat rejoins it without either, unless an invite link
// names another room. Never a modal; every refusal says what to do.

const BOOT = ["build", "memory", "display", "audio", "uplink", "clock", "awaiting"] as const;
const BOOT_LINE_MS = 75;
const ACK_TIMEOUT_MS = 10_000;

type Step = "booting" | "code" | "callsign" | "connecting" | "granted" | "rejoin";
type Problem =
  | { kind: "noVessel" }
  | { kind: "limited"; until: number; wait: number }
  | { kind: "full" }
  | { kind: "kicked" }
  | { kind: "callsign" }
  | { kind: "noAnswer" }
  | { kind: "storage" };
interface Granted {
  room: TRoomState["room"];
}

/** Joins as a new seat. On success the socket stays open: the seat is aboard until the terminal takes over. */
function joinRoom(code: string, callsign: string): Promise<{ ok: true; seat: SavedSeat; room: TRoomState["room"] } | { ok: false; code: string }> {
  return new Promise((done) => {
    const socket = io({ reconnection: false, forceNew: true });
    let joined: { resumeToken: string | null } | null = null;
    let room: TRoomState["room"] | null = null;
    const fail = (why: string) => {
      clearTimeout(timer);
      socket.disconnect();
      done({ ok: false, code: why });
    };
    const timer = setTimeout(() => fail("TIMEOUT"), ACK_TIMEOUT_MS);
    socket.on("connect_error", () => fail("TIMEOUT"));
    // Both come before the join's answer.
    socket.on("room:joined", (j: { resumeToken: string | null }) => (joined = j));
    socket.on("state:full-sync", (sync: { state: TRoomState }) => (room = sync.state.room));
    socket.on("connect", () =>
      socket.emit("room:join", { as: "player", code, displayName: callsign }, (ack: { ok: true } | { ok: false; code: string }) => {
        if (!ack.ok) return fail(ack.code);
        if (!joined?.resumeToken || !room) return fail("SERVER_ERROR");
        clearTimeout(timer);
        done({ ok: true, room, seat: { code: room.code, resumeToken: joined.resumeToken, callsign, roomName: room.name, name: "", lastSeen: Date.now() } });
      })
    );
  });
}

export function CrewAccess() {
  const locale = useLocale();
  usePageTitle(t("access.title"));
  const [saved] = useState(savedSeat);
  const invite = cleanCode(new URLSearchParams(location.search).get("code") ?? "").slice(0, CELLS);
  // A saved seat is rejoined, unless an invite link names another room (ACC-06).
  const first: Step = saved && (!invite || invite === saved.code) ? "rejoin" : invite.length === CELLS ? "callsign" : "code";
  const quiet = getSettings().reduceFx || systemReducedMotion();
  const [step, setStep] = useState<Step>(quiet ? first : "booting");
  const [problem, setProblem] = useState<Problem | null>(null);
  // Typing clears a refusal of the old code; a wait still running stays.
  const cells = useCodeCells(saved && first === "rejoin" ? "" : invite, () => setProblem((p) => (p?.kind === "limited" && p.until > Date.now() ? p : null)));
  const [code, setCode] = useState(invite.length === CELLS ? invite : "");
  const [callsign, setCallsign] = useState(saved?.callsign ?? "");
  const [granted, setGranted] = useState<Granted | null>(null);
  const [checking, setChecking] = useState(false);
  const limited = problem?.kind === "limited" ? problem : null;
  const now = useNow(limited !== null);
  const waiting = limited !== null && limited.until > now;

  // The boot self-test prints line by line, then gives way; a tap or any key skips it (instant under REDUCE FX).
  const [lines, setLines] = useState(0);
  useEffect(() => {
    if (step !== "booting") return;
    const tick = setInterval(() => setLines((n) => n + 1), BOOT_LINE_MS);
    const done = setTimeout(() => setStep(first), BOOT_LINE_MS * (BOOT.length + 4));
    const skip = () => setStep(first);
    window.addEventListener("keydown", skip);
    window.addEventListener("pointerdown", skip);
    return () => {
      clearInterval(tick);
      clearTimeout(done);
      window.removeEventListener("keydown", skip);
      window.removeEventListener("pointerdown", skip);
    };
  }, [step, first]);
  // Each step starts where the hands go next.
  useEffect(() => {
    if (step === "code") cells.focus();
  }, [step]);

  // NEXT: the server checks the code first (the same rate limit as a live join, ACC-01).
  const checkCode = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (waiting || checking) return;
    if (cells.next !== -1) return cells.focus();
    setChecking(true);
    try {
      const res = await fetch(`/api/rooms/${cells.code}`);
      if (res.ok) {
        setCode(cells.code);
        setProblem(null);
        setStep("callsign");
      } else if (res.status === 404) {
        setProblem({ kind: "noVessel" });
        cells.focus(0);
      } else if (res.status === 429) {
        const wait = ((await res.json()) as { retryInMs: number }).retryInMs;
        setProblem({ kind: "limited", until: Date.now() + wait, wait });
      } else setProblem({ kind: "noAnswer" });
    } catch {
      setProblem({ kind: "noAnswer" });
    } finally {
      setChecking(false);
    }
  };

  const connect = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (step === "connecting") return;
    const name = callsign.trim();
    if (!name) return setProblem({ kind: "callsign" });
    // The terminal is another page and finds the seat only in storage: without it, a seat taken now would be lost.
    if (!canKeepSeat()) return setProblem({ kind: "storage" });
    setProblem(null);
    setStep("connecting");
    const r = await joinRoom(code, name);
    if (r.ok) {
      saveSeat(r.seat);
      setGranted({ room: r.room });
      return setStep("granted");
    }
    // The code died meanwhile, or too many wrong ones: back to the code. Anything else stays on the callsign.
    if (r.code === "NO_SUCH_VESSEL" || r.code === "RATE_LIMITED") {
      setProblem(r.code === "NO_SUCH_VESSEL" ? { kind: "noVessel" } : { kind: "limited", until: Date.now() + 60_000, wait: 60_000 });
      return setStep("code");
    }
    setProblem(r.code === "FULL" ? { kind: "full" } : r.code === "KICKED" ? { kind: "kicked" } : r.code === "CALLSIGN_REQUIRED" ? { kind: "callsign" } : { kind: "noAnswer" });
    setStep("callsign");
  };

  const changeCode = () => {
    setProblem(null);
    setStep("code");
  };

  const title = step === "granted" ? "access.welcomeAboard" : step === "rejoin" ? "access.welcomeBack" : "access.heading";
  const noAnswer = problem?.kind === "noAnswer" && (
    <div className="diegetic-error diegetic-error--offline" role="alert">
      <span className="diegetic-error__code"><Icon id="com.disconnected" /><span>{t("room.error.noAnswer")}</span></span>
      <p className="help">{t("room.error.noAnswerText")}</p>
    </div>
  );

  return (
    <>
      <a className="skip-link" href="#main">{t("term.skip")}</a>
      <div className="access" id="main">
        <div className="access__inner">
          <div className="access__brand">
            <span>4TL45-9000</span>
            <div className="lang-switch lang-switch--compact" role="group" aria-label={t("access.language")}>
              {LOCALES.map((l) => (
                <button key={l} className="lang-switch__opt" type="button" lang={l} aria-pressed={locale === l} onClick={() => setLocale(l)}>{l.toUpperCase()}</button>
              ))}
            </div>
          </div>
          <h1 className="access__title">{t(title)}</h1>

          {step === "booting" && (
            <div className="crew-section">
              <ol className="boot" aria-live="polite">
                {BOOT.slice(0, lines).map((line) => (
                  <li key={line}>
                    <span>{line === "build" ? t("access.boot.build", { version: VERSION }) : t(`access.boot.${line}`)}</span>
                    {line === "audio" ? <span className="boot__warn">{t("access.boot.muted")}</span> : line !== "build" && line !== "awaiting" && <span className="boot__ok">OK</span>}
                  </li>
                ))}
                <li><span><i className="boot__cursor" /></span></li>
              </ol>
              <button className="btn btn--ghost btn--compact" type="button" onClick={() => setStep(first)}><span>{t("access.skip")}</span></button>
            </div>
          )}

          {step === "code" && (
            <form className="access-form" noValidate onSubmit={(e) => void checkCode(e)}>
              <div className="field">
                <span className="field__label" id="code-l">{t("access.codeLabel")}</span>
                <div className={problem?.kind === "noVessel" || limited ? "code-cells code-cells--error" : "code-cells"} role="group" aria-labelledby="code-l">
                  {cells.cells.map((_, i) => (
                    <input key={i} {...cells.cell(i)} className="code-cell" type="text" inputMode="text" maxLength={1} autoCapitalize="characters" autoComplete="off" spellCheck={false}
                      aria-label={t("access.cell", { n: i + 1 })} aria-invalid={problem?.kind === "noVessel" || undefined} disabled={waiting} />
                  ))}
                </div>
                <p className="help">{t("access.pasteHint")}</p>
              </div>
              {problem?.kind === "noVessel" && (
                <div className="diegetic-error" role="alert">
                  <span className="diegetic-error__code"><Icon id="roll.panic" /><span>{t("access.noVessel")}</span></span>
                  <p className="help">{t("access.noVesselText")}</p>
                </div>
              )}
              {limited && (
                <div className="diegetic-error" role="alert">
                  <span className="diegetic-error__code"><Icon id="sys.clock" /><span>{t("access.limited")}</span></span>
                  <p className="help">{t("access.limitedText")}</p>
                  {/* The alert is read once; only the eyes get the ticking countdown. */}
                  {waiting && (
                    <>
                      <div className="retry-cells" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} className={i < Math.round((1 - (limited.until - now) / limited.wait) * 10) ? "is-on" : undefined} />)}</div>
                      <span className="label" aria-hidden="true">{t("access.tryAgainIn", { time: clock(limited.until - now) })}</span>
                    </>
                  )}
                </div>
              )}
              {noAnswer}
              <button className="btn btn--primary btn--block btn--big frame" type="submit" disabled={waiting} aria-busy={checking || undefined}><span>{t("access.next")}</span></button>
            </form>
          )}

          {(step === "callsign" || step === "connecting") && (
            <form className="access-form" noValidate onSubmit={(e) => void connect(e)}>
              <div className="saved-seat"><span className="label">{t("access.code")}</span><span className="saved-seat__name">{code}</span></div>
              <div className="field">
                <div className="field__head"><label className="field__label" htmlFor="callsign">{t("access.callsignLabel")}</label><span className="char-count">{callsign.length} / 40</span></div>
                <input className="input" id="callsign" maxLength={40} autoCapitalize="characters" autoComplete="nickname" autoFocus value={callsign} readOnly={step === "connecting"}
                  aria-invalid={problem?.kind === "callsign" || undefined} aria-describedby={problem?.kind === "callsign" ? "callsign-err" : undefined}
                  onChange={(e) => {
                    setCallsign(e.target.value);
                    if (problem?.kind === "callsign") setProblem(null);
                  }} />
                <p className="help">{t("access.reserved")}</p>
              </div>
              {problem?.kind === "callsign" && (
                <div className="inline-error" role="alert" id="callsign-err"><Icon id="roll.panic" /><span><strong>{t("access.callsignRequired")}</strong> · <span>{t("access.callsignRequiredText")}</span></span></div>
              )}
              {problem?.kind === "full" && (
                <div className="diegetic-error" role="alert">
                  <span className="diegetic-error__code"><Icon id="roll.panic" /><span>{t("access.full")}</span></span>
                  <p className="help">{t("access.fullText")}</p>
                </div>
              )}
              {problem?.kind === "kicked" && (
                <div className="diegetic-error diegetic-error--offline" role="alert">
                  <span className="diegetic-error__code"><Icon id="com.disconnected" /><span>{t("access.kicked")}</span></span>
                  <p className="help">{t("access.kickedText")}</p>
                </div>
              )}
              {problem?.kind === "storage" && (
                <div className="diegetic-error diegetic-error--offline" role="alert">
                  <span className="diegetic-error__code"><Icon id="com.disconnected" /><span>{t("access.storage")}</span></span>
                  <p className="help">{t("access.storageText")}</p>
                </div>
              )}
              {noAnswer}
              {step === "connecting" ? (
                <>
                  <button className="btn btn--primary btn--block btn--big" type="button" aria-disabled="true" aria-busy="true"><Icon id="com.uplink" /><span>{t("access.connecting")}</span></button>
                  <ol className="boot" aria-live="polite">
                    <li><span>{t("access.hailing", { code })}</span><span className="boot__ok">OK</span></li>
                    <li><span>{t("access.negotiating")}</span><span><i className="boot__cursor" /></span></li>
                  </ol>
                </>
              ) : (
                <button className="btn btn--primary btn--block btn--big frame" type="submit"><Icon id="com.uplink" /><span>{t("access.connect")}</span></button>
              )}
              <button className="btn btn--ghost btn--compact" type="button" onClick={changeCode} disabled={step === "connecting"}><span>{t("access.changeCode")}</span></button>
            </form>
          )}

          {step === "granted" && granted && (
            <div className="granted" role="status">
              <h2 className="granted__title"><Icon id="sys.access" /><span>{t("access.granted")}</span></h2>
              <span className="granted__line">{t("access.clearance")}</span>
              <span className="help">
                {granted.room.status === "live"
                  ? t("access.grantedLive", { room: granted.room.name, n: granted.room.session })
                  : t("access.grantedIdle", { room: granted.room.name })}
                {" "}{t("access.noCharacter")}
              </span>
              <a className="btn btn--primary btn--block btn--big frame" href="/crew/character" autoFocus><span>{t("access.continue")}</span></a>
            </div>
          )}

          {step === "rejoin" && saved && (
            <div className="access-form">
              <div className="saved-seat">
                <span className="label">{t("access.room")}</span><span className="saved-seat__name">{saved.roomName}</span>
                <span className="label">{t("access.code")}</span><span className="readout">{saved.code}</span>
                <span className="label">{t("access.seat")}</span><span className="readout">{saved.name ? `${saved.name} · ${saved.callsign}` : saved.callsign}</span>
              </div>
              <p className="help">{t("access.rejoinText")}</p>
              <a className="btn btn--primary btn--block btn--big frame" href="/crew" autoFocus><Icon id="com.uplink" /><span>{t("access.rejoin")}</span></a>
              <button className="btn btn--ghost btn--compact" type="button" onClick={changeCode}><span>{t("access.useAnother")}</span></button>
              <p className="help">{t("access.inviteNote")}</p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
