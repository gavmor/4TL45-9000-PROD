import { useState } from "react";
import { LIMITS, lockable, type TPuzzle, type TPuzzleRequest, type TRoomState } from "@4tl45/shared";
import { clock } from "../api.js";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { FieldError } from "./crew-editor.js";
import { failLine, useRoom } from "./frame.js";
import { Drawer } from "./ops-drawers.js";
import { ClueFields, DialsFields, type Draft, draftOf, KeypadFields, PasswordFields, settingsOf, whole, WiresFields } from "./puzzle-types.js";
import { OutcomesFields, outcomesDraftOf, outcomesOf, SkillsFields, skillsDraftOf, skillsOf } from "./puzzle-extras.js";
import { usePack } from "./pack.js";
import { parseDuration } from "./timers.js";

// W-05's PUZZLES (issue #13, PUZ-01, PUZ-04): the editor of a template (its type's own fields, puzzle-types.tsx; the
// tries and what running out does, the clock, the hints, the clue card, and the props on the map that open onto it) and
// ARM (the solver, the watchers, the clue holders and this run's own tries, clock and hints). In MAP's look, no board.

const PUZ = LIMITS.puzzle;
/** The refusals with words of their own; the rest read as any refusal. */
export const puzzleError = (code: string) =>
  ["SOLVER_BUSY", "TOO_MANY_RUNS", "PENDING_FULL", "TOO_MANY_PUZZLES", "NO_HINTS", "ENDED", "NO_SUCH_SEAT", "BAD_PUZZLE", "NOTHING_PENDING"].includes(code) ? t(`puzzle.error.${code}`) : failLine(code);
const mmss = (ms: number | null) => (ms ? clock(ms) : "");
const TYPES: TPuzzle["type"][] = ["keypad", "password", "wires", "dials"];
/** Each type's tries for a new puzzle: PASSWORD's four by default (PUZ-03). */
const TRIES = { keypad: "3", password: "4", wires: "2", dials: "3" };

/** NEW PUZZLE and EDIT: a template of any type; DUPLICATE opens it as a new one. */
export function PuzzleDrawer({ state, puzzle, copy, onClose }: { state: TRoomState; puzzle: TPuzzle | null; copy?: boolean; onClose: () => void }) {
  const { send } = useRoom();
  const p = puzzle;
  const [name, setName] = useState(p ? (copy ? `${p.name} 2`.slice(0, PUZ.name) : p.name) : "");
  const [d, setD] = useState(() => draftOf(p));
  const [skills, setSkills] = useState(() => skillsDraftOf(p));
  const [outcomes, setOutcomes] = useState(() => outcomesDraftOf(p));
  const pack = usePack();
  const locale = useLocale();
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const [unlimited, setUnlimited] = useState(p ? p.attempts === null : false);
  const [attempts, setAttempts] = useState(String(p?.attempts ?? 3));
  const [lockFor, setLockFor] = useState(p && p.lockout !== "fail" ? String(p.lockout) : "");
  const [timed, setTimed] = useState(p ? p.timeMs !== null : false);
  const [time, setTime] = useState(mmss(p?.timeMs ?? 120_000));
  const [hints, setHints] = useState(String(p?.hints ?? 1));
  // The tokens of the deck in view that open onto it (PUZ-05): any but crew and NPCs.
  const props = state.tokens.filter((k) => lockable(k.kind));
  const [links, setLinks] = useState(() => new Set(p && !copy ? props.filter((k) => k.puzzleId === p.id).map((k) => k.id) : []));
  const [tried, setTried] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  // Tries count for WIRES only when a wrong cut costs one.
  const counts = d.type !== "wires" || d.wrong === "try";
  const timeMs = timed ? parseDuration(time) : null;
  const timeBad = timed && (timeMs === null || timeMs < 10_000);
  const values = {
    name: name.trim(),
    attempts: !counts || unlimited ? null : whole(attempts, 1, PUZ.attempts),
    lockout: !counts || lockFor.trim() === "" ? ("fail" as const) : whole(lockFor, 5, PUZ.lockS),
    hints: whole(hints, 0, PUZ.hints)
  };
  const settings = settingsOf(d, timed);
  const skillsOut = skillsOf(skills);
  const outcomesOut = outcomesOf(outcomes, p?.outcomes, pack, locale);
  const save = async () => {
    setTried(true);
    const v = values;
    if (!v.name || !settings || skillsOut === undefined || outcomesOut === undefined || (counts && !unlimited && v.attempts === null) || v.lockout === null || timeBad || v.hints === null) return;
    const ack = await send("puzzle:save", {
      ...(p && !copy ? { id: p.id } : {}),
      name: v.name, type: d.type, ...settings,
      attempts: v.attempts, lockout: v.lockout, timeMs, hints: v.hints,
      clue: d.clueText.trim() || d.clueImage ? { text: d.clueText.trim(), image: d.clueImage, answer: d.clueAnswer } : null,
      skills: skillsOut,
      outcomes: outcomesOut
    });
    if (!ack.ok) return setFailed(ack.code);
    const id = ack.id ?? p!.id;
    // The links follow the boxes ticked: a prop newly ticked opens onto it, one unticked opens onto nothing.
    for (const k of props) {
      const on = links.has(k.id);
      if (on !== (k.puzzleId === id)) {
        const linked = await send("token:update", { tokenId: k.id, puzzleId: on ? id : null });
        if (!linked.ok) return setFailed(linked.code);
      }
    }
    onClose();
  };
  const toggle = (id: string) => setLinks((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const bad = (k: "attempts" | "lockout" | "hints") => tried && values[k] === null && !(k === "attempts" && (unlimited || !counts));
  return (
    <Drawer title={t(p && !copy ? "puzzle.edit" : "puzzle.new")} meta={t(`puzzle.type.${d.type}`)} icon="sys.access" wide onClose={onClose} onSubmit={save} foot={
      <>
        <button className="btn btn--secondary btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
        <button className="btn btn--primary btn--compact" type="submit"><Icon id="act.confirm" /><span>{t("puzzle.save")}</span><kbd className="kbd">Ctrl ↵</kbd></button>
      </>
    }>
      <div className="field">
        <div className="field__head"><label className="field__label" htmlFor="pz-name">{t("puzzle.name")}</label><span className="char-count">{`${name.length} / ${PUZ.name}`}</span></div>
        <input className="input input--compact" id="pz-name" maxLength={PUZ.name} data-autofocus value={name} placeholder={t("puzzle.namePlaceholder")} aria-invalid={(tried && !name.trim()) || undefined} onChange={(e) => setName(e.target.value)} />
        {tried && !name.trim() && <FieldError text={t("puzzle.nameNeeded")} />}
      </div>
      <div className="field">
        <span className="field__label" id="pz-type">{t("puzzle.typeLabel")}</span>
        <div className="seg" role="group" aria-labelledby="pz-type">
          {TYPES.map((x) => (
            <button key={x} className="seg__opt" type="button" aria-pressed={d.type === x} onClick={() => { set({ type: x }); if (!p) setAttempts(TRIES[x]); }}>{t(`puzzle.type.${x}`)}</button>
          ))}
        </div>
      </div>
      {d.type === "keypad" && <KeypadFields d={d} set={set} tried={tried} />}
      {d.type === "password" && <PasswordFields d={d} set={set} tried={tried} />}
      {d.type === "wires" && <WiresFields d={d} set={set} tried={tried} timed={timed} />}
      {d.type === "dials" && <DialsFields d={d} set={set} tried={tried} />}
      {counts && (
        <>
          <div className="field-grid">
            <div className="field">
              <label className="field__label" htmlFor="pz-tries">{t("puzzle.tries")}</label>
              <input className="input input--compact" id="pz-tries" inputMode="numeric" disabled={unlimited} value={unlimited ? "" : attempts} aria-invalid={bad("attempts") || undefined} onChange={(e) => setAttempts(e.target.value)} />
              <label className="check-row"><input className="check" type="checkbox" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} /><span>{t("puzzle.unlimited")}</span></label>
              {bad("attempts") && <FieldError text={t("puzzle.triesBad", { max: PUZ.attempts })} />}
            </div>
            <div className="field">
              <label className="field__label" htmlFor="pz-lock">{t("puzzle.lockFor")}</label>
              <input className="input input--compact" id="pz-lock" inputMode="numeric" disabled={unlimited} placeholder={t("puzzle.lockNone")} value={lockFor} aria-invalid={bad("lockout") || undefined} onChange={(e) => setLockFor(e.target.value)} />
              {bad("lockout") && <FieldError text={t("puzzle.lockBad", { max: PUZ.lockS })} />}
            </div>
          </div>
          <p className="side-block__hint">{t("puzzle.lockHint")}</p>
        </>
      )}
      <div className="field-grid">
        <div className="field">
          <label className="field__label" htmlFor="pz-time">{t("puzzle.clock")}</label>
          <input className="input input--compact" id="pz-time" disabled={!timed} value={timed ? time : ""} placeholder="MM:SS" aria-invalid={timeBad || undefined} onChange={(e) => setTime(e.target.value)} />
          <label className="check-row"><input className="check" type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} /><span>{t("puzzle.timed")}</span></label>
          {timeBad && <FieldError text={t("puzzle.clockBad")} />}
        </div>
        <div className="field">
          <label className="field__label" htmlFor="pz-hints">{t("puzzle.hints")}</label>
          <input className="input input--compact" id="pz-hints" inputMode="numeric" value={hints} aria-invalid={bad("hints") || undefined} onChange={(e) => setHints(e.target.value)} />
          {bad("hints") && <FieldError text={t("puzzle.hintsBad", { max: PUZ.hints })} />}
        </div>
      </div>
      <p className="side-block__hint">{t(`puzzle.hintIs.${d.type}`)}</p>
      <ClueFields d={d} set={set} />
      <SkillsFields d={skills} set={(patch) => setSkills((x) => ({ ...x, ...patch }))} tried={tried} />
      <OutcomesFields d={outcomes} set={(patch) => setOutcomes((x) => ({ ...x, ...patch }))} state={state} tried={tried} />
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("puzzle.opensFrom")}</legend>
        {props.length ? (
          <ul className="b-list">
            {props.map((k) => (
              <li key={k.id}>
                <label className="check-row"><input className="check" type="checkbox" checked={links.has(k.id)} onChange={() => toggle(k.id)} /><span>{k.label}</span>
                  {k.puzzleId && k.puzzleId !== p?.id && state.puzzles.some((x) => x.id === k.puzzleId) && <span className="is-muted">{t("puzzle.linkedTo", { name: state.puzzles.find((x) => x.id === k.puzzleId)!.name })}</span>}
                </label>
              </li>
            ))}
          </ul>
        ) : <p className="side-block__hint">{t("puzzle.noProps")}</p>}
        <p className="side-block__hint">{t("puzzle.opensFromHint")}</p>
      </fieldset>
      {failed && <FieldError text={puzzleError(failed)} />}
    </Drawer>
  );
}

/** ARM: who solves it and who watches, and this run's own tries, clock and hints; from an ACCESS, its asker solves. */
export function ArmDrawer({ state, puzzle, request, onClose }: { state: TRoomState; puzzle: TPuzzle; request?: TPuzzleRequest; onClose: () => void }) {
  const { send } = useRoom();
  const crew = state.seats.filter((x) => x.role === "player");
  const busy = new Set(state.puzzleRuns.filter((r) => r.result === null).map((r) => r.solverSeatId));
  const [solver, setSolver] = useState(request?.seatId ?? crew.find((x) => !busy.has(x.id))?.id ?? "");
  const [watchers, setWatchers] = useState<Set<string>>(new Set());
  const [holders, setHolders] = useState<Set<string>>(new Set());
  const flip = (set: typeof setWatchers, id: string) => set((s) => (s.has(id) ? new Set([...s].filter((y) => y !== id)) : new Set([...s, id])));
  // Tries count for WIRES only when a wrong cut costs one; a set code or password can be drawn afresh for this run.
  const counts = puzzle.type !== "wires" || puzzle.wires?.wrong === "try";
  const fixed = puzzle.type === "keypad" ? puzzle.keypad?.code != null : puzzle.type === "password" && puzzle.password?.password != null;
  const [unlimited, setUnlimited] = useState(puzzle.attempts === null);
  const [attempts, setAttempts] = useState(String(puzzle.attempts ?? 3));
  const [timed, setTimed] = useState(puzzle.timeMs !== null);
  const [time, setTime] = useState(mmss(puzzle.timeMs ?? 120_000));
  const [hints, setHints] = useState(String(puzzle.hints));
  const [fresh, setFresh] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const timeMs = timed ? parseDuration(time) : null;
  const tries = unlimited || !counts ? null : whole(attempts, 1, PUZ.attempts);
  const hintN = whole(hints, 0, PUZ.hints);
  const timeBad = timed && (timeMs === null || timeMs < 10_000);
  const who = (seatId: string) => {
    const seat = crew.find((x) => x.id === seatId)!;
    const c = state.characters.find((x) => x.seatId === seatId && x.status !== "retired" && x.status !== "dead");
    return c ? `${c.name} · ${seat.displayName}` : seat.displayName;
  };
  const arm = async () => {
    if (!solver || (counts && !unlimited && tries === null) || timeBad || hintN === null) return setFailed(solver ? "BAD_PAYLOAD" : "NO_SUCH_SEAT");
    const ack = await send("puzzle:arm", {
      puzzleId: puzzle.id, solverSeatId: solver, watcherSeatIds: [...watchers].filter((x) => x !== solver), clueSeatIds: [...holders], ...(request ? { requestId: request.id } : {}),
      ...(counts ? { attempts: tries } : {}), timeMs, hints: hintN, ...(fixed && fresh ? { random: true } : {})
    });
    if (!ack.ok) return setFailed(ack.code);
    onClose();
  };
  return (
    <Drawer title={t("puzzle.arm")} meta={puzzle.name} icon="sys.access" onClose={onClose} onSubmit={arm} foot={
      <>
        <button className="btn btn--secondary btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
        <button className="btn btn--primary btn--compact" type="submit" disabled={!crew.length}><Icon id="sys.access" /><span>{t("puzzle.armGo")}</span><kbd className="kbd">Ctrl ↵</kbd></button>
      </>
    }>
      {crew.length ? (
        <>
          <div className="field">
            <label className="field__label" htmlFor="arm-solver">{t("puzzle.solver")}</label>
            <select className="input input--compact select" id="arm-solver" data-autofocus value={solver} onChange={(e) => setSolver(e.target.value)}>
              {crew.map((x) => <option key={x.id} value={x.id} disabled={busy.has(x.id)}>{`${who(x.id)}${busy.has(x.id) ? ` · ${t("puzzle.busy")}` : x.connected ? "" : ` · ${t("puzzle.offline")}`}`}</option>)}
            </select>
          </div>
          <fieldset className="fieldset">
            <legend className="fieldset__legend">{t("puzzle.watchers")}</legend>
            <ul className="b-list">
              {crew.filter((x) => x.id !== solver).map((x) => (
                <li key={x.id}>
                  <label className="check-row"><input className="check" type="checkbox" checked={watchers.has(x.id)} onChange={() => flip(setWatchers, x.id)} /><span>{who(x.id)}</span></label>
                </li>
              ))}
            </ul>
            <p className="side-block__hint">{t("puzzle.watchersHint")}</p>
          </fieldset>
          {puzzle.clue && (
            <fieldset className="fieldset">
              <legend className="fieldset__legend">{t("puzzle.holders")}</legend>
              <ul className="b-list">
                {crew.map((x) => (
                  <li key={x.id}>
                    <label className="check-row"><input className="check" type="checkbox" checked={holders.has(x.id)} onChange={() => flip(setHolders, x.id)} /><span>{who(x.id)}</span></label>
                  </li>
                ))}
              </ul>
              <p className="side-block__hint">{t(puzzle.clue.answer ? "puzzle.holdersAnswerHint" : "puzzle.holdersHint")}</p>
            </fieldset>
          )}
        </>
      ) : <p className="side-block__hint">{t("puzzle.noCrew")}</p>}
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("puzzle.thisRun")}</legend>
        <div className="field-grid">
          {counts && (
            <div className="field">
              <label className="field__label" htmlFor="arm-tries">{t("puzzle.tries")}</label>
              <input className="input input--compact" id="arm-tries" inputMode="numeric" disabled={unlimited} value={unlimited ? "" : attempts} aria-invalid={(!unlimited && tries === null) || undefined} onChange={(e) => setAttempts(e.target.value)} />
              <label className="check-row"><input className="check" type="checkbox" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} /><span>{t("puzzle.unlimited")}</span></label>
            </div>
          )}
          <div className="field">
            <label className="field__label" htmlFor="arm-time">{t("puzzle.clock")}</label>
            <input className="input input--compact" id="arm-time" disabled={!timed} value={timed ? time : ""} placeholder="MM:SS" aria-invalid={timeBad || undefined} onChange={(e) => setTime(e.target.value)} />
            <label className="check-row"><input className="check" type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} /><span>{t("puzzle.timed")}</span></label>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="arm-hints">{t("puzzle.hints")}</label>
            <input className="input input--compact" id="arm-hints" inputMode="numeric" value={hints} aria-invalid={hintN === null || undefined} onChange={(e) => setHints(e.target.value)} />
          </div>
        </div>
        {fixed && (
          <label className="check-row"><input className="check" type="checkbox" checked={fresh} onChange={(e) => setFresh(e.target.checked)} /><span>{t(puzzle.type === "password" ? "puzzle.freshPassword" : "puzzle.freshCode")}</span></label>
        )}
        <p className="side-block__hint">{t("puzzle.thisRunHint")}</p>
      </fieldset>
      {failed && <FieldError text={puzzleError(failed)} />}
    </Drawer>
  );
}
