import { useEffect, useRef, useState, type ReactNode } from "react";
import { clockLeft, type TPuzzleRun, type TRoomState } from "@4tl45/shared";
import { clock } from "../api.js";
import { readKey, writeKey } from "../storage.js";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { failLine } from "../console/frame.js";
import { send } from "../console/live.js";
import { Stripes } from "./event.js";
import { ClueCard, DialsPad, hintLine, KeypadPad, moveResult, moveText, PasswordPad, WiresPad } from "./puzzle-pads.js";

// A puzzle on the crew terminal (issue #13, PUZ-07; no design board: built in the takeovers' look). It takes the
// solver's screen as it is armed and comes back with its end; MINIMISE leaves it for the PUZZLE chip on the strip. A
// watcher sees the same screen with no keys, a clue holder only the clue card (PUZ-07). The phone never has the answer:
// each try goes to the server, which answers with the result and the hints the Warden gave (puzzle-pads.tsx).

const CLOSED = "atl45.puzzles.closed";
/** A run's screen is keyed by its id and its result, so a minimised run comes back on its own when it ends. */
const keyOf = (r: TPuzzleRun) => `${r.id}:${r.result ?? "live"}`;

/**
 * The run on screen (the first one not put away), the live ones put away (a watcher may also solve another: each gets
 * its PUZZLE chip, audit A12), and how to put one away or bring it back.
 */
export function usePuzzles(state: TRoomState) {
  const [closed, setClosed] = useState(() => new Set((readKey(CLOSED) ?? "").split(" ").filter(Boolean)));
  const runs = state.puzzleRuns;
  // Only this room's runs are remembered: the rest drop out as they leave the state.
  useEffect(() => writeKey(CLOSED, [...closed].filter((k) => runs.some((r) => keyOf(r) === k)).join(" ")), [closed, runs]);
  const shown = runs.find((r) => !closed.has(keyOf(r)));
  const away = runs.filter((r) => r.result === null && closed.has(keyOf(r)));
  return {
    shown,
    away,
    put: (r: TPuzzleRun) => setClosed((s) => new Set(s).add(keyOf(r))),
    bring: (r: TPuzzleRun) => setClosed((s) => new Set([...s].filter((k) => k !== keyOf(r))))
  };
}

/** What a run is doing now, in one word for its tag. */
export function runState(r: TPuzzleRun, now: number): string {
  if (r.result) return r.result;
  if (r.offline) return "offline";
  if (r.paused) return "paused";
  return r.lockedUntil !== null && r.lockedUntil > now ? "locked" : "running";
}

/** Whether this seat works on the run (solves or watches); a clue holder alone sees only the card. */
const plays = (r: TPuzzleRun, seatId: string) => r.solverSeatId === seatId || r.watcherSeatIds.includes(seatId);

export function PuzzleScreen({ run: r, seatId, now, titleId, onPut, safety }: { run: TPuzzleRun; seatId: string; now: number; titleId: string; onPut: () => void; safety: ReactNode }) {
  const solver = r.solverSeatId === seatId;
  const holder = !plays(r, seatId);
  const state = runState(r, now);
  const left = clockLeft(r, now);
  const [refused, setRefused] = useState<string | null>(null);
  const [quitting, setQuitting] = useState(false);
  const sending = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), [r.result]);
  const canMove = solver && state === "running" && left !== 0;
  const last = r.moves.at(-1);
  const move = async (input: string) => {
    if (!canMove || sending.current) return;
    setRefused(null);
    sending.current = true;
    const ack = await send("puzzle:move", { runId: r.id, input });
    sending.current = false;
    if (!ack.ok) setRefused(ack.code);
  };
  // An end is the headline itself (it takes the focus); the line under the pad says each try's result.
  const said = r.result || !last ? "" : r.type !== "wires" && !last.ok && last.inPlace !== null ? t("puzzle.wrongInPlace", { n: last.inPlace }) : moveResult(r, last);
  const ended = r.result !== null;
  // WIRES with a wrong cut that costs no try says what it costs instead.
  const stakes = r.type === "wires" && r.view.wrong !== undefined && r.view.wrong !== "try"
    ? (r.view.wrong === "fail" ? t("puzzle.stakes.fail") : t("puzzle.stakes.secs", { n: r.view.wrong }))
    : r.attempts === null ? t("puzzle.triesUnlimited") : t(r.attempts - r.used === 1 ? "puzzle.oneTryLeft" : "puzzle.triesLeft", { n: r.attempts - r.used });
  const feel = (dial: number, value: number) => void send("puzzle:feel", { runId: r.id, dial, value }).then((ack) => setRefused(ack.ok ? null : ack.code));
  const roll = (action: "hint" | "instead") => void send("puzzle:roll", { runId: r.id, action }).then((ack) => setRefused(ack.ok ? null : ack.code));
  const pad = { r, state, canMove, solver, move, feel };
  // PUZ-09: the skill rolls the puzzle offers, once each; the server rolls them as any check.
  const rolled = (a: "hint" | "instead") => r.rolls?.some((x) => x.action === a);
  const canRollHint = solver && r.skills?.hint != null && !rolled("hint");
  const canRollInstead = solver && !!r.skills?.instead && !rolled("instead");
  const hint = hintLine(r);
  return (
    <div className={`takeover puzzle puzzle--${state}${ended && r.result !== "solved" ? " takeover--danger" : ""}`}>
      <Stripes />
      <div className="takeover__body puzzle__body">
        <span className="takeover__sev"><Icon id="sys.access" /><span>{t(solver ? "puzzle.youSolve" : holder ? "puzzle.youHold" : "puzzle.youWatch")}</span></span>
        {ended && <span className={`end-lamp end-lamp--${r.result === "solved" ? "ok" : "dead"}`} aria-hidden="true" />}
        <h2 className="takeover__headline" id={titleId} ref={title} tabIndex={-1}>{ended ? t(`puzzle.end.${r.result}`) : r.name}</h2>
        {ended && <p className="takeover__subline">{r.name}</p>}
        {!ended && (
          <>
            <div className="puzzle__status">
              {left !== null && <span className="puzzle__clock"><Icon id="evt.countdown" /><span role="timer" aria-label={t("puzzle.timeLeft")}>{clock(left)}</span></span>}
              {!holder && <span>{stakes}</span>}
              {state !== "running" && <span className="puzzle__state">{t(`puzzle.state.${state}`, { time: r.lockedUntil ? clock(r.lockedUntil - now) : "" })}</span>}
            </div>
            {holder ? <p className="takeover__text">{t("puzzle.holding")}</p> : (
              <>
                {r.type === "keypad" && <KeypadPad {...pad} />}
                {r.type === "password" && <PasswordPad {...pad} />}
                {r.type === "wires" && <WiresPad {...pad} />}
                {r.type === "dials" && <DialsPad {...pad} />}
                {r.helped && <p className="puzzle__hint">{t(`puzzle.helped.${typeof r.helped.by === "number" ? "secs" : r.helped.by}`, { skill: r.helped.skill, n: typeof r.helped.by === "number" ? r.helped.by : 0 })}</p>}
                {(canRollHint || canRollInstead) && (
                  <div className="puzzle__rolls">
                    {canRollHint && <button className="btn btn--secondary" type="button" disabled={!canMove} onClick={() => roll("hint")}><Icon id="roll.d100" /><span>{t("puzzle.rollForHint")}</span></button>}
                    {canRollInstead && <button className="btn btn--secondary" type="button" disabled={!canMove} onClick={() => roll("instead")}><Icon id="roll.d100" /><span>{t("puzzle.rollInsteadGo")}</span></button>}
                  </div>
                )}
                {r.rolls?.map((x) => <p key={x.action} className="puzzle__hint">{t(`puzzle.rolled.${x.action}.${x.ok ? "ok" : "no"}`)}</p>)}
                {hint && <p className="puzzle__hint">{hint}</p>}
                {!solver && <p className="takeover__text">{t("puzzle.watching")}</p>}
                {/* GIVE UP: asked of the Warden, who lets the solver go (ABANDONED) or refuses; two taps, no browser confirm. */}
                {r.quit && <p className="puzzle__hint" role="status">{t(`puzzle.quit.${r.quit}`)}</p>}
                {solver && r.quit !== "asked" && (
                  <div className="puzzle__rolls">
                    {quitting ? (
                      <>
                        <button className="btn btn--danger" type="button" onClick={() => { setQuitting(false); void send("puzzle:quit", { runId: r.id }).then((ack) => setRefused(ack.ok ? null : ack.code)); }}><Icon id="act.confirm" /><span>{t("puzzle.quit.ask")}</span></button>
                        <button className="btn btn--ghost" type="button" onClick={() => setQuitting(false)}><span>{t("puzzle.quit.keep")}</span></button>
                      </>
                    ) : <button className="btn btn--ghost" type="button" onClick={() => setQuitting(true)}><Icon id="act.close" /><span>{t("puzzle.quit.giveUp")}</span></button>}
                  </div>
                )}
              </>
            )}
            <ClueCard r={r} />
          </>
        )}
        <p className="puzzle__result" role="status" aria-live="polite">{said}</p>
        {refused && <p className="inline-error" role="alert"><Icon id="roll.panic" /><span>{refused === "LOCKED" || refused === "PAUSED" || refused === "TIME_UP" ? t(`puzzle.error.${refused}`) : failLine(refused)}</span></p>}
        {r.moves.length > 0 && (
          <ol className={`puzzle-moves puzzle-moves--${r.type}`} aria-label={t("puzzle.moves")}>
            {r.moves.slice(-5).map((m, i) => <li key={i} className={m.ok ? "puzzle-moves__ok" : undefined}><span className="puzzle-moves__input">{moveText(r, m.input)}</span><span>{moveResult(r, m)}</span></li>)}
          </ol>
        )}
      </div>
      <div className="takeover__foot">
        <button className="btn btn--secondary btn--block takeover__dismiss" type="button" onClick={onPut}>
          <Icon id={ended ? "act.confirm" : "act.close"} /><span>{t(ended ? "puzzle.done" : "puzzle.minimise")}</span>
        </button>
        {safety}
      </div>
      <Stripes />
    </div>
  );
}

/** PUZ-05 on NAV: the visible props with a lock, each with ACCESS; a request waits for the Warden's ARM or DENY. */
export function AccessList({ state }: { state: TRoomState }) {
  const locks = state.tokens.filter((k) => k.access);
  const [refused, setRefused] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const waiting = state.puzzleRequests[0];
  // DENY takes the request away without a run: that, and only that, reads as ACCESS DENIED.
  const had = useRef(waiting);
  useEffect(() => {
    if (had.current && !waiting && !state.puzzleRuns.some((r) => r.result === null)) setDenied(true);
    had.current = waiting;
  }, [waiting, state.puzzleRuns]);
  if (!locks.length) return null;
  return (
    <section className="access-list" aria-labelledby="acc-h">
      <h3 className="label" id="acc-h"><Icon id="act.lock" /><span>{t("puzzle.locks")}</span></h3>
      <ul className="b-list">
        {locks.map((k) => (
          <li key={k.id} className="access-list__row">
            <span>{k.label}</span>
            {waiting?.tokenId === k.id
              ? <span className="tag">{t("puzzle.asked")}</span>
              : <button className="btn btn--secondary btn--compact" type="button" disabled={!!waiting} onClick={() => {
                  setDenied(false);
                  void send("puzzle:access", { tokenId: k.id }).then((ack) => setRefused(ack.ok ? null : ack.code));
                }}><Icon id="sys.access" /><span>{t("puzzle.access")}</span></button>}
          </li>
        ))}
      </ul>
      <p className="side-block__hint" role="status">{denied ? t("puzzle.denied") : refused ? failLine(refused) : waiting ? t("puzzle.askedHint") : t("puzzle.locksHint")}</p>
    </section>
  );
}
