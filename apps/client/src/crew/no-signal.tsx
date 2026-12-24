import { useEffect, useRef, type ReactNode } from "react";
import type { TCharacter, TRoomState } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { bookPage, entryAt, say, usePack, useTables } from "../console/pack.js";
import { Layer } from "./layer.js";

// C-03-no-signal (DMG-04; design docs/design/v2/crew/pages/C-03-no-signal.html): a dying character's terminal goes to
// dead hardware while the death save is hidden; once someone CHECKS VITALS its d10 shows, with the pack's entry, until
// the Warden applies the outcome. A dead one's points to C-02. A state, not an event: it stays through a reload, and
// Escape doesn't close it.


export function NoSignal({ c, state, safety, onLog }: { c: TCharacter; state: TRoomState; safety: ReactNode; onLog: () => void }) {
  const locale = useLocale();
  const pack = usePack();
  const tables = useTables();
  // The title takes the focus, as on the other takeovers.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const dead = c.status === "dead";
  // A player's state holds only a revealed save, the character's current one (visibility.ts).
  const save = dead ? undefined : state.deathSaves.find((d) => d.characterId === c.id && d.revealed);
  const entry = save ? entryAt(tables?.death, save.result) : null;

  return (
    <Layer labelledBy="ns-h" variant="full" role="dialog">
      <div className="dead-hardware">
        <div className="alarm-screen__body">
          <span className="status-word status-word--offline"><Icon id={dead ? "vit.dead" : "vit.dying"} /><span>{t(`ops.status.${c.status}`)}</span></span>
          <h2 className="alarm-screen__title" id="ns-h" tabIndex={-1} ref={title}>
            {dead ? t("file.dead", { name: c.name }) : <><Icon id="vit.no_signal" className="px-icon px-icon--32" /> <span>{t("signal.title")}</span></>}
          </h2>
          {dead ? (
            <p className="help">{t("file.goneText")}</p>
          ) : save ? (
            <div className="crew-section">
              <span className="label">{t("signal.checked")}</span>
              <span className="die">{save.result}</span>
              <div className="pack-slot">
                <span className="pack-slot__title">{t("signal.entry", { n: save.result })}{entry && ` · ${say(entry.title, locale).toUpperCase()}`}</span>
                <span>{entry ? say(entry.text, locale) : save && bookPage(pack, "death") ? t("book.read", { n: save.result, page: bookPage(pack, "death") ?? "" }) : t("signal.noEntry")}</span>
              </div>
            </div>
          ) : (
            <p className="help">{t("signal.hidden")}</p>
          )}
        </div>
        <div className="alarm-screen__foot">
          {dead ? (
            <a className="btn btn--primary btn--block btn--big frame" href="/crew/character"><span>{t("file.newCharacter")}</span></a>
          ) : (
            <button className="btn btn--secondary btn--block" type="button" onClick={onLog}><Icon id="mod.log" /><span>{t("signal.log")}</span></button>
          )}
        </div>
      </div>
      {/* Outside the dead hardware, whose grayscale would take SAFETY's violet (it must stay unmistakable). */}
      <div className="alarm-screen__foot">{safety}</div>
    </Layer>
  );
}
