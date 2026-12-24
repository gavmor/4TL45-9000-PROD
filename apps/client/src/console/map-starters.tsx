import { useEffect, useState } from "react";
import type { TMapFile } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { starterMaps } from "../map/file.js";
import { Modal } from "./console.js";
import { failLine } from "./frame.js";


type Starter = { map: TMapFile; image: File };

/** MAP-09's STARTER DECKPLANS (no board: W-04's ASSIGN dialog): one of the starter maps, loaded as IMPORT MAP would. */
export function StarterDeckplans({ replaces, onClose, onLoad }: { replaces: { zones: number; tokens: number } | null; onClose: () => void; onLoad: (s: Starter) => void }) {
  const lang = useLocale();
  const [list, setList] = useState<Starter[] | "failed" | null>(null);
  const [pick, setPick] = useState<Starter | null>(null);
  useEffect(() => {
    setPick(null);
    starterMaps(lang).then(setList, () => setList("failed"));
  }, [lang]);
  return (
    <Modal onClose={onClose}>
      <section className="modal frame" role="dialog" aria-modal="true" aria-labelledby="sd-h" aria-describedby="sd-t">
        <h2 className="modal__title" id="sd-h"><Icon id="map.deck" /><span>{t("map.starters")}</span></h2>
        <p className="modal__text" id="sd-t">{t("map.startersText")}</p>
        {list === null && <p className="modal__text" role="status">{t("map.startersLoading")}</p>}
        {list === "failed" && <p className="inline-error" role="alert"><Icon id="roll.panic" /><span>{failLine("OFFLINE")}</span></p>}
        {Array.isArray(list) && (
          <div className="choice-grid" role="radiogroup" aria-labelledby="sd-h" style={{ flexDirection: "column", alignItems: "stretch" }}>
            {list.map((s) => (
              <button key={s.map.name} className="choice" type="button" role="radio" aria-checked={pick === s} onClick={() => setPick(s)}>
                <span className="choice__mark" />
                <span className="choice__text">{s.map.name}<span className="choice__sub">{t("map.starterSub", { w: (s.map.width / s.map.pxPerCell) * s.map.metersPerCell, h: (s.map.height / s.map.pxPerCell) * s.map.metersPerCell, rooms: s.map.zones.length })}</span></span>
              </button>
            ))}
          </div>
        )}
        {replaces && <p className="modal__text">{t("map.importText", replaces)}</p>}
        <div className="modal__actions">
          <button className="btn btn--ghost btn--compact" type="button" data-autofocus onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          <button className={replaces ? "btn btn--danger btn--compact" : "btn btn--primary btn--compact"} type="button" disabled={!pick} onClick={() => pick && onLoad(pick)}><Icon id="act.upload" /><span>{t("map.starterLoad")}</span></button>
        </div>
      </section>
    </Modal>
  );
}
