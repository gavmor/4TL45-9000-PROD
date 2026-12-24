import { useEffect, useState } from "react";
import { type TCharacter, type TRoomState, isGone, isInPlay } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { failWords } from "../console/frame.js";
import { send } from "../console/live.js";
import { useClassName } from "../console/ops-crew.js";
import { CLASS_ICON } from "../console/room.js";
import { CreationWizard } from "./character-steps.js";
import { NoAnswer, Refusal } from "./refusal.js";
import { SafetyButton } from "./safety.js";
import { CrewRoom, type InRoom } from "./terminal.js";

// C-02 · claim or create (design docs/design/v2/crew/pages/C-02.html; CRW-01, CRW-02) at /crew/character: a seat with no
// living character claims one the Warden rolled, or creates its own in the book's nine steps, every die rolled by the
// server in the open. A seat that already has its character belongs in the terminal.


export function CrewCharacter() {
  return <CrewRoom titleKey="char.title">{(room) => <Character {...room} />}</CrewRoom>;
}

function Character({ state, seatId, callsign, openSafety }: InRoom) {
  useLocale();
  const mine = state.characters.filter((c) => c.seatId === seatId) as TCharacter[];
  const creating = mine.find((c) => c.status === "creating");
  // The one this page is building: once COMMIT lands it is no longer "creating", and the page says so first.
  const [buildingId, setBuildingId] = useState<string | null>(null);
  useEffect(() => {
    if (creating) setBuildingId(creating.id);
  }, [creating?.id]);
  // A character in play: one the Warden marked dead or retired while it was being made goes back to the choice.
  const built = mine.find((c) => c.id === buildingId && isInPlay(c));
  const elsewhere = !creating && !built && mine.some(isInPlay);
  useEffect(() => {
    if (elsewhere) location.replace("/crew");
  }, [elsewhere]);

  return (
    <>
      <a className="skip-link" href="#main">{t("term.skip")}</a>
      <div className="wizard" id="main">
        <header className="wizard__head">
          <Icon id="mod.crew" />
          <h1 className="wizard__title"><span>{t(built ? "char.committed" : creating ? "wizard.title" : "char.yours")}</span></h1>
          <span className="wizard__count">{callsign} · {state.room.code}</span>
          <SafetyButton state={state} onOpen={openSafety} />
        </header>
        {built ? <Committed c={built} /> : creating ? <CreationWizard c={creating} state={state} /> : !elsewhere && <Choice state={state} />}
      </div>
    </>
  );
}

/** CLAIM a pre-rolled character, or CREATE one. */
function Choice({ state }: { state: TRoomState }) {
  const className = useClassName();
  const [busy, setBusy] = useState(false);
  // A refusal shows beside what was refused: under the claim list, or under CREATE.
  const [problem, setProblem] = useState<{ code: string; name: string; where: "claim" | "create" } | null>(null);
  // A character someone else claimed first stays on the list, greyed, beside the refusal that names it.
  const [taken, setTaken] = useState<string[]>([]);
  const ready = state.characters.filter((c) => taken.includes(c.id) || (c.claimable && c.seatId === null && !isGone(c)));

  const run = async (name: string, payload: unknown, where: "claim" | "create", who = "") => {
    if (busy) return null;
    setBusy(true);
    setProblem(null);
    const ack = await send(name, payload);
    setBusy(false);
    if (!ack.ok) setProblem({ code: ack.code, name: who, where });
    return ack;
  };
  const claim = async (c: (typeof ready)[number]) => {
    const ack = await run("character:claim", { characterId: c.id }, "claim", c.name);
    if (ack?.ok) return location.assign("/crew");
    if (ack?.ok === false && ack.code === "NOT_CLAIMABLE") setTaken((x) => [...x, c.id]);
  };
  // The new character opens the wizard as soon as the room hears of it.
  const create = () => void run("character:create", {}, "create");

  const refusal =
    !problem ? null
    : problem.code === "TIMEOUT" ? <NoAnswer />
    : problem.code === "NOT_CLAIMABLE" ? <Refusal title={t("char.err.taken")} text={t("char.err.takenText", { name: problem.name })} />
    : problem.code === "HAS_CHARACTER" ? <Refusal title={t("char.err.has")} text={t("char.err.hasText")} />
    : <Refusal title={failWords(problem.code)[0]} text={failWords(problem.code)[1]} />;

  return (
    <div className="wizard__body">
      <p className="help">{t("char.intro")}</p>
      {problem?.code === "HAS_CHARACTER" && refusal}
      <section className="crew-section" aria-labelledby="cl-h">
        <div className="crew-section__head"><h2 className="crew-section__title" id="cl-h"><span>{t("char.claimHead")}</span></h2><span className="label">{t("char.claimLabel")}</span></div>
        {ready.length > 0 ? (
          <ul className="b-list claim-list">
            {ready.map((c) => {
              const gone = taken.includes(c.id);
              return (
                <li key={c.id} className={gone ? "claim-card claim-card--taken" : "claim-card"}>
                  <Icon id={CLASS_ICON[c.classId] ?? "mod.crew"} className="px-icon px-icon--32" />
                  <span className="claim-card__name">{c.name}</span>
                  <span className="claim-card__meta">
                    {c.classId && <span>{className(c.classId)}</span>}
                    <span><Icon id="vit.health" />{c.health.current}</span>
                    <span><Icon id="vit.stress" />{c.stress.current}</span>
                    <span><Icon id="vit.armor" />{c.armor && !c.armor.destroyed ? `${c.armor.ap} ${t("crew.ap")}` : "—"}</span>
                  </span>
                  {gone
                    ? <span className="label">{t("char.taken")}</span>
                    : <button className="btn btn--secondary btn--block" type="button" disabled={busy} onClick={() => void claim(c)}><span>{t("char.claim")}</span></button>}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="empty"><h3 className="empty__title">{t("char.none")}</h3><p className="empty__text">{t("char.noneText")}</p></div>
        )}
        {problem?.where === "claim" && problem.code !== "HAS_CHARACTER" && refusal}
      </section>
      <section className="crew-section" aria-labelledby="cr-h">
        <div className="crew-section__head"><h2 className="crew-section__title" id="cr-h"><span>{t("char.createHead")}</span></h2><span className="label">{t("char.createLabel")}</span></div>
        <button className="btn btn--primary btn--block btn--big frame" type="button" disabled={busy} onClick={create}><Icon id="act.add" /><span>{t("char.create")}</span></button>
        {problem?.where === "create" && problem.code !== "HAS_CHARACTER" && refusal}
      </section>
    </div>
  );
}

/** COMMIT landed: the character is in the seat; the terminal is next. */
function Committed({ c }: { c: TCharacter }) {
  const className = useClassName();
  return (
    <div className="wizard__body">
      <div className="granted" role="status">
        <h2 className="granted__title"><Icon id="act.confirm" /><span>{t("char.committedTitle")}</span></h2>
        <span className="granted__line">{c.name}{c.classId && <> · <span>{className(c.classId)}</span></>}</span>
        <span className="help">{t("char.committedText")}</span>
        <a className="btn btn--primary btn--block btn--big frame" href="/crew" autoFocus><span>{t("char.openTerminal")}</span></a>
      </div>
    </div>
  );
}
