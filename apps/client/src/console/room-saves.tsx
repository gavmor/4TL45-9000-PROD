import { useState } from "react";
import { saveFile, two } from "../api.js";
import { CAP, type TRoomState, type TSavePoint } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { Modal } from "./console.js";
import { failWords } from "./frame.js";
import { useIntent } from "./live.js";
import { exportRoom } from "./room-file.js";

// W-02's SAVE POINTS (REP-05, issue #2; no board: built from ROOM's own parts, the lines-and-veils form, the suggestion
// rows and the danger confirm). SAVE STATE names the room as it stands; RESTORE, between sessions, brings it back,
// asked first; DELETE asks too.

const ERRORS: Record<string, [string, string]> = {
  ALREADY_LIVE: ["room.saves.error.live", "room.saves.error.liveText"],
  TOO_MANY_SAVES: ["room.saves.error.full", "room.saves.error.fullText"]
};

export function SavePoints({ state }: { state: TRoomState }) {
  const locale = useLocale();
  const [name, setName] = useState("");
  const [unsaved, setUnsaved] = useState(false);
  const { error, run } = useIntent();
  const [asking, setAsking] = useState<{ save: TSavePoint; kind: "restore" | "delete" } | null>(null);
  const live = state.room.status === "live";
  const when = (at: number) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(at);
  const words = error ? (ERRORS[error] ? [t(ERRORS[error][0]), t(ERRORS[error][1])] : failWords(error)) : null;

  return (
    <section className="room-section room-layout__wide" aria-labelledby="sv-h">
      <h2 className="section-title" id="sv-h"><Icon id="mod.replay" /><span>{t("room.saves")}</span><span className="section-title__meta">{`${state.saves.length} / ${CAP.saves}`}</span></h2>
      <p className="field__hint">{t("room.saves.hint")}</p>
      <form className="lv-add" noValidate onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) void run("save:mark", { name: name.trim() }).then((a) => a.ok && setName(""));
      }}>
        <input className="input input--compact" maxLength={40} placeholder={t("room.saves.placeholder")} aria-label={t("room.saves.name")} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn btn--primary btn--compact" type="submit" disabled={!name.trim() || state.saves.length >= CAP.saves}><Icon id="act.add" /><span>{t("room.saves.save")}</span></button>
      </form>
      {/* REP-06: the room as one file; W-01's IMPORT ROOM makes a new room from it. */}
      <div className="btn-row">
        <button className="btn btn--secondary btn--compact" type="button" onClick={() => {
          setUnsaved(false);
          exportRoom(state).then((blob) => saveFile(blob, `${state.room.name.replace(/[^\w -]+/g, "").trim() || "room"}.room.json`)).catch(() => setUnsaved(true));
        }}><Icon id="act.export" /><span>{t("room.exportRoom")}</span></button>
        <span className="field__hint">{t("room.exportRoomHint")}</span>
      </div>
      {unsaved && <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{t("map.share.exportFailed")}</strong></span></div>}
      {words && <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{words[0]}</strong> · <span>{words[1]}</span></span></div>}
      {state.saves.length === 0 ? (
        <p className="field__hint">{t("room.saves.none")}</p>
      ) : (
        <ul className="suggestion-list">
          {[...state.saves].reverse().map((s) => (
            <li key={s.id} className="suggestion">
              <span className="tag tag--pinned">{t("room.sessionN", { n: two(s.session) })}</span>
              <span><strong>{s.name}</strong> · <time dateTime={new Date(s.at).toISOString()}>{when(s.at)}</time></span>
              <span className="suggestion__actions">
                <button className="btn btn--secondary btn--sm" type="button" disabled={live} title={live ? t("room.saves.error.liveText") : undefined} onClick={() => setAsking({ save: s, kind: "restore" })}><span>{t("room.saves.restore")}</span></button>
                <button className="icon-btn icon-btn--ghost icon-btn--danger" type="button" aria-label={t("room.saves.delete", { name: s.name })} onClick={() => setAsking({ save: s, kind: "delete" })}><Icon id="act.delete" /></button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {asking && (
        <Modal onClose={() => setAsking(null)}>
          <section className="modal modal--danger frame" role="alertdialog" aria-modal="true" aria-labelledby="sv-ask-h" aria-describedby="sv-ask-t">
            <h2 className="modal__title" id="sv-ask-h"><Icon id={asking.kind === "restore" ? "mod.replay" : "act.delete"} /><span>{t(`room.saves.${asking.kind}Title`, { name: asking.save.name })}</span></h2>
            <p className="modal__text" id="sv-ask-t">{t(`room.saves.${asking.kind}Text`)}</p>
            <div className="modal__actions">
              <button className="btn btn--secondary btn--compact" type="button" onClick={() => setAsking(null)} data-autofocus><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
              <button className="btn btn--danger-solid btn--compact" type="button" onClick={() => {
                const { save, kind } = asking;
                setAsking(null);
                void run(kind === "restore" ? "save:restore" : "save:delete", { saveId: save.id });
              }}><span>{t(`room.saves.${asking.kind}Confirm`)}</span></button>
            </div>
          </section>
        </Modal>
      )}
    </section>
  );
}
