import { useState } from "react";
import { clockLeft, isGone, type TPuzzle, type TPuzzleRequest, type TPuzzleRun, type TRoomState } from "@4tl45/shared";
import { clock, useNow } from "../api.js";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { Modal } from "./console.js";
import { FieldError } from "./crew-editor.js";
import { failLine, timeOf, useRoom } from "./frame.js";
import { runState } from "../crew/puzzle.js";
import { answerText, moveResult, moveText } from "../crew/puzzle-pads.js";
import { ArmDrawer, PuzzleDrawer, puzzleError } from "./puzzle-drawers.js";
import { Examples, exportPuzzles, ShareBar } from "./puzzle-share.js";

// W-05's PUZZLES side (issue #13, PUZ-01, PUZ-04…06, PUZ-08): the players' ACCESS requests (ARM with the asker as
// solver, or DENY), the runs in play with every move as it lands and the Warden's controls (HINT, ±0:30, PAUSE,
// FORCE OPEN, FORCE FAIL, CLOSE, SEND CLUE AS MAIL), and the library (NEW, EDIT, DUPLICATE, DELETE, ARM). The Warden
// sees each run's answer.

type Edit = { puzzle: TPuzzle | null; copy?: boolean };
type Arm = { puzzle: TPuzzle; request?: TPuzzleRequest };

/** A template's answer in a few words: the code or the password (or how a random one is drawn), the wires to cut. */
function summary(p: TPuzzle): string {
  if (p.type === "password") return p.password!.password ?? t("puzzle.randomWord", { n: p.password!.words.length });
  if (p.type === "wires") return t("puzzle.wiresSummary", { n: p.wires!.wires.length, cut: p.wires!.cut.map((i) => i + 1).join(p.wires!.ordered ? " → " : ", ") });
  if (p.type === "dials") return p.dials!.dials.map((d) => `${d.target}±${d.tolerance}`).join(" · ");
  return p.keypad!.code ?? t("puzzle.randomOf", { n: p.keypad!.length });
}

export function PuzzleSide({ state }: { state: TRoomState }) {
  const { send, live } = useRoom();
  const locale = useLocale();
  const [edit, setEdit] = useState<Edit | null>(null);
  const [arm, setArm] = useState<Arm | null>(null);
  const [deleting, setDeleting] = useState<TPuzzle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runs = state.puzzleRuns;
  const now = useNow(runs.some((r) => r.result === null)) + live.offset;
  // A seat by its character in play, else its callsign.
  const seat = (id: string) => state.characters.find((c) => c.seatId === id && !isGone(c))?.name ?? state.seats.find((x) => x.id === id)?.displayName ?? t("puzzle.gone");
  const run = async (name: string, payload: unknown) => {
    const ack = await send(name, payload);
    setError(ack.ok ? null : ack.code);
    return ack.ok;
  };
  const links = (p: TPuzzle) => state.tokens.filter((k) => k.puzzleId === p.id).map((k) => k.label);
  return (
    <aside className="map-side" aria-label={t("puzzle.side")}>
      {state.puzzleRequests.length > 0 && (
        <section className="side-block" aria-labelledby="pzr-h">
          <div className="side-block__head">
            <h2 className="side-block__title" id="pzr-h"><Icon id="act.lock" /><span>{t("puzzle.requests")}</span></h2>
            <span className="badge">{state.puzzleRequests.length}</span>
          </div>
          <ul className="b-list">
            {state.puzzleRequests.map((q) => {
              const k = state.tokens.find((x) => x.id === q.tokenId);
              const p = state.puzzles.find((x) => x.id === k?.puzzleId);
              return (
                <li key={q.id} className="puzzle-request">
                  <span className="puzzle-request__text">{t("puzzle.requestLine", { who: seat(q.seatId), what: k?.label ?? "—" })}</span>
                  <span className="side-block__meta">{`${timeOf(q.ts, locale)}${p ? ` · ${p.name}` : ""}`}</span>
                  <span className="side-block__actions">
                    <button className="btn btn--primary btn--compact" type="button" disabled={!p} onClick={() => p && setArm({ puzzle: p, request: q })}><Icon id="sys.access" /><span>{t("puzzle.arm")}</span></button>
                    <button className="btn btn--secondary btn--compact" type="button" onClick={() => void run("puzzle:deny", { requestId: q.id })}><span>{t("puzzle.deny")}</span></button>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <section className="side-block" aria-labelledby="pzrun-h">
        <div className="side-block__head">
          <h2 className="side-block__title" id="pzrun-h"><Icon id="evt.countdown" /><span>{t("puzzle.runs")}</span></h2>
          <span className="side-block__meta">{runs.filter((r) => r.result === null).length}</span>
        </div>
        {runs.length ? (
          <ul className="b-list">
            {[...runs].reverse().map((r) => <RunCard key={r.id} r={r} now={now} seat={seat} state={state} act={(action, byMs) => void run("puzzle:control", { runId: r.id, action, ...(byMs ? { byMs } : {}) })} />)}
          </ul>
        ) : <p className="side-block__hint">{t("puzzle.noRuns")}</p>}
      </section>
      <section className="side-block" aria-labelledby="pzlib-h">
        <div className="side-block__head">
          <h2 className="side-block__title" id="pzlib-h"><Icon id="sys.access" /><span>{t("puzzle.library")}</span></h2>
          <span className="side-block__meta">{state.puzzles.length}</span>
        </div>
        <div className="side-block__actions">
          <button className="btn btn--primary btn--compact" type="button" onClick={() => setEdit({ puzzle: null })}><Icon id="act.add" /><span>{t("puzzle.new")}</span></button>
          <ShareBar state={state} />
        </div>
        {state.puzzles.length ? (
          <ul className="b-list">
            {state.puzzles.map((p) => (
              <li key={p.id} className="puzzle-item">
                <span className="puzzle-item__name">{p.name}</span>
                <span className="token-item__meta">
                  <span>{t(`puzzle.type.${p.type}`)}</span>
                  <span>{summary(p)}</span>
                  {p.clue && <span>{t("puzzle.hasClue")}</span>}
                  {links(p).length > 0 && <span className="is-muted">{t("puzzle.opensFromList", { names: links(p).join(", ") })}</span>}
                </span>
                <span className="side-block__actions">
                  <button className="btn btn--secondary btn--compact" type="button" onClick={() => setArm({ puzzle: p })}><Icon id="sys.access" /><span>{t("puzzle.arm")}</span></button>
                  <button className="icon-btn icon-btn--ghost" type="button" aria-label={t("puzzle.editOf", { name: p.name })} title={t("puzzle.edit")} onClick={() => setEdit({ puzzle: p })}><Icon id="act.edit" /></button>
                  <button className="icon-btn icon-btn--ghost" type="button" aria-label={t("puzzle.duplicateOf", { name: p.name })} title={t("puzzle.duplicate")} onClick={() => setEdit({ puzzle: p, copy: true })}><Icon id="act.copy" /></button>
                  <button className="icon-btn icon-btn--ghost" type="button" aria-label={t("puzzle.exportOf", { name: p.name })} title={t("puzzle.export")} onClick={() => void exportPuzzles(state, [p], p.name)}><Icon id="act.export" /></button>
                  <button className="icon-btn icon-btn--ghost icon-btn--danger" type="button" aria-label={t("puzzle.deleteOf", { name: p.name })} title={t("puzzle.delete")} onClick={() => setDeleting(p)}><Icon id="act.delete" /></button>
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="side-block__hint">{t("puzzle.noPuzzles")}</p>}
        <p className="side-block__hint">{t("puzzle.libraryHint")}</p>
      </section>
      <Examples />
      {error && <FieldError text={puzzleError(error)} />}
      {edit && <PuzzleDrawer state={state} puzzle={edit.puzzle} copy={edit.copy} onClose={() => setEdit(null)} />}
      {arm && <ArmDrawer state={state} puzzle={arm.puzzle} request={arm.request} onClose={() => setArm(null)} />}
      {deleting && (
        <Modal onClose={() => setDeleting(null)}>
          <section className="modal frame" role="alertdialog" aria-modal="true" aria-labelledby="pzd-h" aria-describedby="pzd-t">
            <h2 className="modal__title" id="pzd-h"><Icon id="act.delete" /><span>{t("puzzle.deleteTitle", { name: deleting.name })}</span></h2>
            <p className="modal__text" id="pzd-t">{t("puzzle.deleteText")}</p>
            <div className="modal__actions">
              <button className="btn btn--secondary btn--compact" type="button" data-autofocus onClick={() => setDeleting(null)}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
              <button className="btn btn--danger btn--compact" type="button" onClick={() => void run("puzzle:delete", { puzzleId: deleting.id }).then((ok) => ok && setDeleting(null))}><Icon id="act.delete" /><span>{t("puzzle.delete")}</span></button>
            </div>
          </section>
        </Modal>
      )}
    </aside>
  );
}

/** One run on the monitor: its state, clock, tries and hints, its answer (the Warden's), its moves and the controls. */
function RunCard({ r, now, seat, state: room, act }: { r: TPuzzleRun; now: number; seat: (id: string) => string; state: TRoomState; act: (action: string, byMs?: number) => void }) {
  const { send } = useRoom();
  const state = runState(r, now);
  const left = clockLeft(r, now);
  const live = r.result === null;
  const holders = r.clueSeatIds ?? [];
  const [mailed, setMailed] = useState<string | null>(null);
  // SEND CLUE AS MAIL (PUZ-06): an issue #12 mail to the holders' characters, which stays in their inbox.
  const mailClue = async () => {
    const c = r.clue!;
    const to = room.characters.filter((x) => x.seatId !== null && holders.includes(x.seatId) && !isGone(x)).map((x) => x.id);
    if (!to.length) return setMailed("NO_CREW");
    const answer = c.answer ? t("puzzle.clueAnswerLine", { answer: answerText(r, c.answer) }) : "";
    const ack = await send("comms:mail-send", { to, subject: t("puzzle.clueSubject", { name: r.name }), body: [c.text, answer].filter(Boolean).join("\n\n"), attachments: c.image ? [c.image] : [] });
    setMailed(ack.ok ? "SENT" : ack.code);
  };
  return (
    <li className={`puzzle-run puzzle-run--${state}`}>
      <div className="puzzle-run__head">
        <span className="puzzle-run__name">{r.name}</span>
        <span className={`tag puzzle-tag puzzle-tag--${state}`}>{t(`puzzle.state.${state}`, { time: r.lockedUntil ? clock(r.lockedUntil - now) : "" })}</span>
      </div>
      <span className="token-item__meta">
        <span>{t("puzzle.solvedBy", { name: seat(r.solverSeatId) })}</span>
        {r.watcherSeatIds.length > 0 && <span className="is-muted">{t("puzzle.watchedBy", { names: r.watcherSeatIds.map(seat).join(", ") })}</span>}
        {holders.length > 0 && <span className="is-muted">{t("puzzle.heldBy", { names: holders.map(seat).join(", ") })}</span>}
        {r.helped && <span>{t(`puzzle.helped.${typeof r.helped.by === "number" ? "secs" : r.helped.by}`, { skill: r.helped.skill, n: typeof r.helped.by === "number" ? r.helped.by : 0 })}</span>}
        {r.rolls?.map((x) => <span key={x.action}>{t(`puzzle.rolled.${x.action}.${x.ok ? "ok" : "no"}`)}</span>)}
      </span>
      <dl className="puzzle-run__readouts">
        <div><dt>{t("puzzle.answer")}</dt><dd>{r.secret && answerText(r, r.secret.code)}</dd></div>
        {left !== null && <div><dt>{t("puzzle.clock")}</dt><dd role="timer">{clock(left)}</dd></div>}
        {(r.type !== "wires" || r.attempts !== null) && <div><dt>{t("puzzle.tries")}</dt><dd>{r.attempts === null ? t("puzzle.triesUsed", { n: r.used }) : `${r.used} / ${r.attempts}`}</dd></div>}
        <div><dt>{t("puzzle.hints")}</dt><dd>{r.hintsLeft}</dd></div>
      </dl>
      {r.moves.length > 0 && (
        <ol className={`puzzle-moves puzzle-moves--${r.type}`} aria-label={t("puzzle.moves")}>
          {r.moves.slice(-6).map((m, i) => (
            <li key={i} className={m.ok ? "puzzle-moves__ok" : undefined}><span className="puzzle-moves__input">{moveText(r, m.input)}</span><span>{moveResult(r, m)}</span></li>
          ))}
        </ol>
      )}
      <div className="side-block__actions">
        {live && (
          <>
            <button className="btn btn--secondary btn--compact" type="button" disabled={!r.hintsLeft} onClick={() => act("hint")}><Icon id="map.reveal" /><span>{t("puzzle.hint")}</span></button>
            {r.clock && <button className="btn btn--ghost btn--compact" type="button" aria-label={t("puzzle.lessTime")} onClick={() => act("time", -30_000)}><span>−0:30</span></button>}
            {r.clock && <button className="btn btn--ghost btn--compact" type="button" aria-label={t("puzzle.moreTime")} onClick={() => act("time", 30_000)}><span>+0:30</span></button>}
            <button className="btn btn--ghost btn--compact" type="button" aria-pressed={r.paused} onClick={() => act(r.paused ? "resume" : "pause")}><Icon id="act.hold" /><span>{t(r.paused ? "puzzle.resume" : "puzzle.pause")}</span></button>
            <button className="btn btn--secondary btn--compact" type="button" onClick={() => act("open")}><Icon id="act.unlock" /><span>{t("puzzle.forceOpen")}</span></button>
            <button className="btn btn--secondary btn--compact" type="button" onClick={() => act("fail")}><Icon id="roll.failure" /><span>{t("puzzle.forceFail")}</span></button>
          </>
        )}
        {live && r.clue && holders.length > 0 && <button className="btn btn--ghost btn--compact" type="button" onClick={() => void mailClue()}><Icon id="com.message" /><span>{t("puzzle.mailClue")}</span></button>}
        <button className="btn btn--ghost btn--compact" type="button" onClick={() => act("close")}><Icon id="act.close" /><span>{t("puzzle.close")}</span></button>
      </div>
      {/* The solver's GIVE UP, waiting for the Warden's word: ALLOW ends it ABANDONED (no outcome), REFUSE keeps it going. */}
      {live && r.quit === "asked" && (
        <div className="puzzle-pending" role="group" aria-label={t("puzzle.quit.waiting")}>
          <span>{t("puzzle.quit.line", { who: seat(r.solverSeatId) })}</span>
          <span className="side-block__actions">
            <button className="btn btn--primary btn--compact" type="button" onClick={() => act("quit")}><Icon id="act.confirm" /><span>{t("puzzle.quit.allow")}</span></button>
            <button className="btn btn--ghost btn--compact" type="button" onClick={() => act("stay")}><span>{t("puzzle.quit.refuse")}</span></button>
          </span>
        </div>
      )}
      {/* PUZ-10: the Stress and damage the end holds for the Warden's word. */}
      {r.pending && (
        <div className="puzzle-pending" role="group" aria-label={t("puzzle.pending")}>
          <span>{t("puzzle.pendingLine", { who: seat(r.solverSeatId), what: [r.pending.stress ? t("puzzle.pendingStress", { n: r.pending.stress }) : "", r.pending.damage ? t("puzzle.pendingDamage", { dice: r.pending.damage }) : ""].filter(Boolean).join(" · ") })}</span>
          <span className="side-block__actions">
            <button className="btn btn--primary btn--compact" type="button" onClick={() => act("confirm")}><Icon id="act.confirm" /><span>{t("puzzle.confirm")}</span></button>
            <button className="btn btn--ghost btn--compact" type="button" onClick={() => act("skip")}><span>{t("puzzle.skip")}</span></button>
          </span>
        </div>
      )}
      {mailed && <p className={mailed === "SENT" ? "side-block__hint" : "inline-error"} role="status">{mailed === "SENT" ? t("puzzle.clueMailed") : mailed === "NO_CREW" ? t("puzzle.error.NO_HOLDER") : failLine(mailed)}</p>}
    </li>
  );
}
