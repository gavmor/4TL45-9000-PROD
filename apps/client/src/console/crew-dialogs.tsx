import { type ChangeEvent, useState } from "react";
import { type TCharacter, type TRoomState, type TTrait, isGone } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { Modal } from "./console.js";
import { failLine, useRoom } from "./frame.js";

// W-04's panels: ASSIGN to a seat (one live character per seat, CRW-01), the confirm before DEAD or RETIRED, and a
// Warden's trait (CRW-11).


export function AssignSeat({ c, state, onClose }: { c: TCharacter; state: TRoomState; onClose: () => void }) {
  const { send } = useRoom();
  const seats = state.seats.filter((s) => s.role === "player");
  const live = (seatId: string) => (state.characters as TCharacter[]).find((x) => x.seatId === seatId && x.id !== c.id && !isGone(x)) ?? null;
  const [pick, setPick] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const taken = pick ? live(pick) : null;
  const assign = async () => {
    if (!pick) return;
    const ack = await send("character:assign", { characterId: c.id, seatId: pick });
    if (ack.ok) onClose();
    else setError(ack.code);
  };
  const seatName = seats.find((s) => s.id === pick)?.displayName ?? "";
  return (
    <Modal onClose={onClose}>
      <section className="modal frame" role="dialog" aria-modal="true" aria-labelledby="as-h">
        <h2 className="modal__title" id="as-h"><Icon id="com.crew_online" /><span>{t("crew.assignTitle", { name: c.name })}</span></h2>
        {seats.length === 0 ? (
          <p className="modal__text">{t("crew.noSeats")}</p>
        ) : (
          <div className="choice-grid" role="radiogroup" aria-labelledby="as-h" style={{ flexDirection: "column", alignItems: "stretch" }}>
            {seats.map((s, i) => {
              const other = live(s.id);
              return (
                <button key={s.id} className="choice" type="button" role="radio" aria-checked={pick === s.id} data-autofocus={i === 0 || undefined} onClick={() => {
                  setPick(s.id);
                  setError(other ? "SEAT_TAKEN" : null);
                }}>
                  <span className="choice__mark" />
                  <span className="choice__text">{s.displayName}<span className="choice__sub">{other ? <><span>{t("crew.liveCharacter")}</span> · {other.name}</> : <span>{t("room.noCharacter")}</span>}</span></span>
                </button>
              );
            })}
          </div>
        )}
        {error && (
          <div className="inline-error" role="alert"><Icon id="roll.panic" /><span>
            {error === "SEAT_TAKEN" && taken
              ? <><strong>{t("crew.seatTaken")}</strong> · <span>{t("crew.seatTakenText", { seat: seatName, name: taken.name })}</span></>
              : <strong>{failLine(error)}</strong>}
          </span></div>
        )}
        <div className="modal__actions">
          <button className="btn btn--ghost btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          <button className="btn btn--primary btn--compact" type="button" disabled={!pick || taken !== null} onClick={() => void assign()}><Icon id="com.crew_online" /><span>{t("crew.assign")}</span></button>
        </div>
      </section>
    </Modal>
  );
}

export function ConfirmStatus({ c, state, status, onClose }: { c: TCharacter; state: TRoomState; status: "dead" | "retired"; onClose: () => void }) {
  const { send } = useRoom();
  const [failed, setFailed] = useState<string | null>(null);
  const seat = state.seats.find((s) => s.id === c.seatId);
  const confirm = async () => {
    const ack = await send("character:status", { characterId: c.id, status });
    if (ack.ok) onClose();
    else setFailed(ack.code);
  };
  return (
    <Modal onClose={onClose}>
      <section className="modal modal--danger frame" role="alertdialog" aria-modal="true" aria-labelledby="cs-h" aria-describedby="cs-t">
        <h2 className="modal__title" id="cs-h"><Icon id="vit.dead" /><span>{t(`crew.confirm.${status}`, { name: c.name })}</span></h2>
        <p className="modal__text" id="cs-t">{t(seat ? "crew.confirmTextSeat" : "crew.confirmText", { n: c.highScore, seat: seat?.displayName ?? "" })}</p>
        {failed && <p className="inline-error" role="alert">{failLine(failed)}</p>}
        <div className="modal__actions">
          <button className="btn btn--secondary btn--compact" type="button" onClick={onClose} data-autofocus><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          <button className="btn btn--danger-solid btn--compact" type="button" onClick={() => void confirm()}><Icon id="vit.dead" /><span>{t(`crew.confirmButton.${status}`)}</span></button>
        </div>
      </section>
    </Modal>
  );
}

const USES = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/**
 * ADD TRAIT and its EDIT (CRW-11): the Warden's own trait, in the table's words, with the design guidance beside it.
 * It lands in the editor's draft; the editor's SAVE sends it.
 */
export function TraitDialog({ trait, onSave, onClose }: { trait: TTrait | null; onSave: (x: TTrait) => void; onClose: () => void }) {
  const [d, setD] = useState<TTrait>(trait ?? { id: "", name: "", description: "", effect: "", cost: "", backstory: "", uses: null, used: 0 });
  const text = (k: "name" | "description" | "effect" | "cost" | "backstory") => ({
    id: `tr-${k}`,
    value: d[k],
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setD({ ...d, [k]: e.target.value })
  });
  const save = () => d.name.trim() && onSave({ ...d, name: d.name.trim(), used: Math.min(d.used, d.uses ?? 0) });
  return (
    <Modal onClose={onClose}>
      <section className="modal modal--wide frame" role="dialog" aria-modal="true" aria-labelledby="tr-h">
        <h2 className="modal__title" id="tr-h"><Icon id="sys.warden" /><span>{t(trait ? "crew.traitEditTitle" : "crew.traitAddTitle")}</span></h2>
        <div className="notice">
          <Icon id="sys.warden" />
          <div className="notice__body">
            <span className="notice__title">{t("crew.traitGuide")}</span>
            {(["cost", "story", "rule"] as const).map((k) => <span key={k} className="notice__text">{t(`crew.traitGuide.${k}`)}</span>)}
          </div>
        </div>
        <div className="field-grid">
          <div className="field">
            <label className="field__label" htmlFor="tr-name">{t("crew.traitName")}</label>
            <input className="input input--compact" maxLength={40} data-autofocus {...text("name")} />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="tr-uses">{t("crew.traitUses")}</label>
            <select className="input input--compact select" id="tr-uses" value={d.uses ?? ""} onChange={(e) => setD({ ...d, uses: e.target.value ? Number(e.target.value) : null })}>
              <option value="">{t("crew.traitNoUses")}</option>
              {USES.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div className="field field--full">
            <label className="field__label" htmlFor="tr-effect">{t("crew.traitEffect")}</label>
            <input className="input input--compact" maxLength={120} {...text("effect")} />
          </div>
          <div className="field field--full">
            <label className="field__label" htmlFor="tr-cost">{t("crew.traitCost")}</label>
            <input className="input input--compact" maxLength={200} {...text("cost")} />
          </div>
          <div className="field field--full">
            <label className="field__label" htmlFor="tr-description">{t("crew.traitDescription")}</label>
            <textarea className="input textarea" rows={3} maxLength={400} {...text("description")} />
          </div>
          <div className="field field--full">
            <label className="field__label" htmlFor="tr-backstory">{t("crew.traitBackstory")}</label>
            <textarea className="input textarea" rows={3} maxLength={400} {...text("backstory")} />
          </div>
        </div>
        <div className="modal__actions">
          <button className="btn btn--ghost btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          <button className="btn btn--primary btn--compact" type="button" disabled={!d.name.trim()} onClick={save}><Icon id="act.confirm" /><span>{t(trait ? "crew.traitSave" : "crew.traitAdd")}</span></button>
        </div>
      </section>
    </Modal>
  );
}
