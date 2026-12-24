import { useState } from "react";
import { readKey, writeKey } from "../storage.js";
import { saveFile } from "../api.js";
import { CAP, type TDeck, type TMapCredit, type TRoomState } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { type ReadMap, type ReadMaps, exportName, exportOne, exportPack, packName } from "../map/file.js";
import { Modal } from "./console.js";

// Maps to hand to another Warden (PRD #83; no board: the frame's modal, W-05's zone rows, W-07's fields). EXPORT MAP
// asks what to write (this deck, or every deck as one pack: maps only) and takes a credit line; IMPORT MAP shows what
// a file holds and who made it before anything changes, then adds it as a new deck or replaces the one in view.

type Maps = Extract<ReadMaps, { maps: ReadMap[] }>;

/** The author's name, kept in this browser for the next export. */
const AUTHOR = "atl45.author";
const kept = () => readKey(AUTHOR) ?? "";

export function ExportMaps({ state, onClose }: { state: TRoomState; onClose: () => void }) {
  const active: TDeck | null = state.map && { map: state.map, zones: state.zones, tokens: state.tokens };
  // A deck whose image was removed has nothing to draw: it stays out of a pack.
  // The deck in view goes last: an import leaves its last map in view, so the room comes back as it was.
  const decks = [...state.decks, ...(active ? [active] : [])].filter((d) => d.map.tiles.length > 0);
  const drawn = !!active && active.map.tiles.length > 0;
  const [all, setAll] = useState(!drawn);
  const [credit, setCredit] = useState<TMapCredit>({ title: "", author: kept(), note: "" });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const one = !all && drawn && active;
  const run = async () => {
    setBusy(true);
    setFailed(false);
    writeKey(AUTHOR, credit.author ?? "");
    try {
      if (one) saveFile(await exportOne(one.map, one.zones, one.tokens, credit), exportName(one.map));
      else saveFile(await exportPack(decks, credit), packName(credit.title, decks.at(-1)!.map));
      onClose();
    } catch {
      setBusy(false);
      setFailed(true);
    }
  };
  const field = (key: keyof TMapCredit, max: number) => ({
    className: "input",
    id: `ex-${key}`,
    maxLength: max,
    value: credit[key] ?? "",
    onChange: (e: { target: { value: string } }) => setCredit({ ...credit, [key]: e.target.value })
  });
  return (
    <Modal onClose={onClose}>
      <section className="modal frame" role="dialog" aria-modal="true" aria-labelledby="ex-h">
        <h2 className="modal__title" id="ex-h"><Icon id="act.export" /><span>{t("map.export")}</span></h2>
        {decks.length > 1 && drawn && (
          <div className="field">
            <div className="seg" role="group" aria-label={t("map.share.scope")}>
              <button className="seg__opt" type="button" aria-pressed={!all} onClick={() => setAll(false)}><span>{t("map.share.thisDeck")}</span></button>
              <button className="seg__opt" type="button" aria-pressed={all} onClick={() => setAll(true)}><span>{t("map.share.allDecks", { n: decks.length })}</span></button>
            </div>
            <p className="field__hint">{t(all ? "map.share.packHint" : "map.share.oneHint")}</p>
          </div>
        )}
        <div className="field">
          <label className="field__label" htmlFor="ex-title">{t("map.share.title")}</label>
          <input {...field("title", 60)} data-autofocus />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="ex-author">{t("map.share.author")}</label>
          <input {...field("author", 60)} />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="ex-note">{t("map.share.note")}</label>
          <textarea {...field("note", 300)} className="input input--area" rows={2} style={{ minHeight: 0, resize: "none" }} placeholder={t("map.share.notePlaceholder")} />
          <p className="field__hint">{t("map.share.creditHint")}</p>
        </div>
        {failed && <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{t("map.share.exportFailed")}</strong></span></div>}
        <div className="modal__actions">
          <button className="btn btn--secondary btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          <button className="btn btn--primary btn--compact" type="button" disabled={busy} aria-busy={busy || undefined} onClick={() => void run()}>
            <Icon id="act.export" /><span>{t(busy ? "map.share.exporting" : "map.share.export")}</span>
          </button>
        </div>
      </section>
    </Modal>
  );
}

/** `onAdd`: each map as a new deck, in order. `onReplace`: one map over the deck in view. */
export function ImportMaps({ read, state, onAdd, onReplace, onClose }: { read: Maps; state: TRoomState; onAdd: (maps: ReadMap[]) => void; onReplace: (map: ReadMap) => void; onClose: () => void }) {
  const { maps, credit, pack } = read;
  const has = !!state.map;
  // Each map but the last sends a deck to the shelf, and so does the one in view.
  const tooMany = state.decks.length + (has ? 1 : 0) + maps.length - 1 > CAP.decks;
  const loses = state.zones.length || state.tokens.length;
  return (
    <Modal onClose={onClose}>
      <section className="modal frame" role="dialog" aria-modal="true" aria-labelledby="im-h" aria-describedby="im-t">
        <h2 className="modal__title" id="im-h"><Icon id="act.upload" /><span>{t(pack ? "map.share.importPackTitle" : "map.share.importTitle")}</span></h2>
        {credit && (
          <div className="field">
            {credit.title && <p className="modal__text"><strong>{credit.title}</strong></p>}
            {credit.author && <p className="field__hint">{t("map.share.by", { author: credit.author })}</p>}
            {credit.note && <p className="modal__text" style={{ whiteSpace: "pre-wrap" }}>{credit.note}</p>}
          </div>
        )}
        <ul className="b-list" aria-label={t("map.share.contents")}>
          {maps.map(({ map }, i) => (
            <li key={i} className="zone-item">
              <span className="zone-item__name">
                <span>{map.name}</span>
                <span className="zone-item__meta">{t("map.share.mapMeta", { w: map.width, h: map.height, zones: map.zones.length, objects: map.objects?.length ?? 0 })}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="modal__text" id="im-t">
          {pack || maps.length > 1 ? t("map.share.packText") : !has ? t("map.share.firstText") : `${t("map.share.addText")} ${loses ? t("map.share.replaceText", { zones: state.zones.length, tokens: state.tokens.length }) : ""}`}
        </p>
        {tooMany && <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{t("map.share.tooMany")}</strong> · <span>{t("map.share.tooManyText", { n: CAP.decks })}</span></span></div>}
        <div className="modal__actions">
          <button className="btn btn--secondary btn--compact" type="button" data-autofocus onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          {!pack && maps.length === 1 && has && (
            <button className="btn btn--danger btn--compact" type="button" onClick={() => onReplace(maps[0]!)}><Icon id="act.upload" /><span>{t("map.share.replace")}</span></button>
          )}
          <button className="btn btn--primary btn--compact" type="button" disabled={tooMany} onClick={() => onAdd(maps)}>
            <Icon id="map.deck" /><span>{maps.length > 1 ? t("map.share.addMany", { n: maps.length }) : t(has ? "map.share.add" : "map.share.import")}</span>
          </button>
        </div>
      </section>
    </Modal>
  );
}
