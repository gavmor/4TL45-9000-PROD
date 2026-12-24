import { useState } from "react";
import type { TDeck, TRoomState } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { Modal } from "./console.js";
import { failLine } from "./frame.js";
import { useIntent } from "./live.js";

// MAP-10's DECKS (PRD #69; no board: W-05's side-block, its zone rows and the REPLACE confirm), once a deck is shelved
// (NEW DECK, in the DECKPLAN block, shelves the active one): the active deck and the shelved ones; SWITCH TO swaps one
// in (play: never locked, asked first); DELETE drops a shelved one, asked first. Every token stays with its deck
// (Andrés). On both sides of W-05, outside SETUP's lock: nothing here loses anything live.


export function DecksBlock({ state, setup }: { state: TRoomState; setup?: boolean }) {
  const [asking, setAsking] = useState<{ deck: TDeck; kind: "switch" | "delete" } | null>(null);
  const { error, run } = useIntent();
  const { map, decks } = state;
  if (!decks.length) return null;
  const meta = (d: Pick<TDeck, "zones" | "tokens">) => t("map.deckMeta", { zones: d.zones.length, tokens: d.tokens.length });
  return (
    <section className="side-block" aria-labelledby="dk-h">
      <div className="side-block__head">
        <h2 className="side-block__title" id="dk-h"><Icon id="map.deck" /><span>{t("map.decks")}</span></h2>
      </div>
      <ul className="b-list">
        {map && (
          <li className="zone-item zone-item--selected">
            <span className="zone-item__name"><span>{map.name}</span><span className="zone-item__meta">{`${t("map.deckActive")} · ${meta(state)}`}</span></span>
          </li>
        )}
        {decks.map((d) => (
          <li key={d.map.id} className="zone-item">
            <span className="zone-item__name"><span>{d.map.name}</span><span className="zone-item__meta">{meta(d)}</span></span>
            <span className="zone-item__actions">
              <button className="btn btn--sm btn--secondary" type="button" aria-label={t("map.switchTo", { name: d.map.name })} onClick={() => setAsking({ deck: d, kind: "switch" })}><span>{t("map.switch")}</span></button>
              {setup && <button className="icon-btn icon-btn--ghost icon-btn--danger" type="button" aria-label={t("map.deleteDeck", { name: d.map.name })} onClick={() => setAsking({ deck: d, kind: "delete" })}><Icon id="act.delete" /></button>}
            </span>
          </li>
        ))}
      </ul>
      {error && <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{failLine(error)}</strong></span></div>}
      {asking && (
        <Modal onClose={() => setAsking(null)}>
          <section className="modal frame" role="alertdialog" aria-modal="true" aria-labelledby="dk-ask-h" aria-describedby="dk-ask-t">
            <h2 className="modal__title" id="dk-ask-h"><Icon id={asking.kind === "switch" ? "map.deck" : "act.delete"} /><span>{t(asking.kind === "switch" ? "map.switchTitle" : "map.deleteDeckTitle", { name: asking.deck.map.name })}</span></h2>
            <p className="modal__text" id="dk-ask-t">{asking.kind === "switch" ? t("map.switchText", { now: map?.name ?? "—" }) : t("map.deleteDeckText")}</p>
            <div className="modal__actions">
              <button className="btn btn--secondary btn--compact" type="button" data-autofocus onClick={() => setAsking(null)}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
              <button className={asking.kind === "switch" ? "btn btn--primary btn--compact" : "btn btn--danger btn--compact"} type="button" onClick={() => {
                const { deck, kind } = asking;
                setAsking(null);
                void run(kind === "switch" ? "deck:switch" : "deck:delete", { deckId: deck.map.id });
              }}><Icon id={asking.kind === "switch" ? "map.deck" : "act.delete"} /><span>{t(asking.kind === "switch" ? "map.switch" : "map.delete")}</span></button>
            </div>
          </section>
        </Modal>
      )}
    </section>
  );
}
