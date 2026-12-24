import { useEffect, useRef, type ReactNode } from "react";
import { two } from "../api.js";
import type { TRollLog } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { bookPage, entryAt, say, usePack, useTables } from "../console/pack.js";
import { Layer } from "./layer.js";
import { Stripes } from "./event.js";

// C-03-panic (PAN-02; design docs/design/v2/crew/pages/C-03-panic.html): the Warden confirmed this character's panic
// check and the server rolled it; the d20 against Stress takes the screen, HELD or PANIC with the pack's entry, until
// UNDERSTOOD. Everyone else gets the roll as a LOG line.


/** A panic check's own roll (useFresh). The dice of an entry's effects are logged as panic rolls too, with no outcome: LOG lines, never a takeover. */
export const isPanic = (r: TRollLog) => r.kind === "panic" && r.outcome !== null;

export function PanicTakeover({ roll: r, onClose, safety }: { roll: TRollLog; onClose: () => void; safety: ReactNode }) {
  const locale = useLocale();
  const pack = usePack();
  const tables = useTables();
  // The title takes the focus, as on a demand: a key meant for the page behind must not dismiss it unread.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const held = r.outcome === "success";
  const n = r.kept ?? r.total;
  const entry = !held && r.tableRef ? entryAt(tables?.panic, r.tableRef.entry) : null;
  const advMark = r.advantage === "adv" ? " · [+]" : r.advantage === "dis" ? " · [−]" : "";

  return (
    <Layer labelledBy="pn-h" describedBy="pn-out" variant="full" role="dialog" onClose={onClose}>
      <div className="alarm-screen alarm-screen--danger">
        <Stripes />
        <div className="alarm-screen__body">
          <span className="alarm-screen__kicker"><Icon id="roll.panic" /><span>{t("panic.kicker")}</span></span>
          <h2 className="alarm-screen__title" id="pn-h" tabIndex={-1} ref={title}>{t("panic.title")}</h2>
          <div className="vs-line">
            {r.dice.length > 1 && r.dice.filter((_, i) => i !== r.dice.indexOf(n)).map((d, i) => <span key={i} className="die die--dropped">{two(d)}</span>)}
            <span className="die die--landing">{two(n)}</span>
            <span className="result__vs">{t("panic.vs", { n: r.target ?? 0 })}{advMark}</span>
          </div>
          {held ? (
            <>
              <span className="verdict verdict--held" id="pn-out"><Icon id="roll.success" className="px-icon px-icon--32" /><span>{t("panic.held")}</span></span>
              <p className="help">{t("panic.heldHelp")}</p>
            </>
          ) : (
            <>
              <span className="verdict verdict--panic" id="pn-out"><Icon id="roll.panic" className="px-icon px-icon--32" /><span>{t("panic.panic", { n: two(n) })}</span></span>
              <div className="pack-slot">
                <span className="pack-slot__title">{t("panic.entry", { n: two(n) })}{entry && ` · ${say(entry.title, locale).toUpperCase()}`}</span>
                <span>{entry ? say(entry.text, locale) : bookPage(pack, "panic") ? t("book.read", { n: two(n), page: bookPage(pack, "panic") ?? "" }) : t("panic.noEntry")}</span>
              </div>
            </>
          )}
        </div>
        <div className="alarm-screen__foot">
          <button className="btn btn--secondary btn--block btn--big" type="button" onClick={onClose}><Icon id="act.confirm" /><span>{t("panic.understood")}</span></button>
          {safety}
        </div>
        <Stripes />
      </div>
    </Layer>
  );
}
