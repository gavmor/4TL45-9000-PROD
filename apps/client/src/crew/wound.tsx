import { useEffect, useRef, type ReactNode } from "react";
import type { TCharacter, TRollLog } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { bookPage, entryAt, say, usePack, useTables } from "../console/pack.js";
import { Layer } from "./layer.js";
import { Stripes } from "./event.js";

// C-03-wound (DMG-03; design docs/design/v2/crew/pages/C-03-wound.html): each wound this character takes rolls a d10 on
// the damage type's column; it takes the screen, with the pack's entry and the vitals as they are now, until UNDERSTOOD.
// Its effects wait for the Warden. Everyone else gets the roll as a LOG line.

type WoundType = TCharacter["weapons"][number]["woundType"];

/** A wound's own d10, read on a table (useFresh). The dice its effects roll are logged as wound rolls too, with no table: LOG lines. */
export const isWound = (r: TRollLog) => r.kind === "wound" && r.tableRef !== null;

export function WoundTakeover({ roll: r, c, onClose, safety }: { roll: TRollLog; c: TCharacter; onClose: () => void; safety: ReactNode }) {
  const locale = useLocale();
  const pack = usePack();
  const tables = useTables();
  // The title takes the focus, as on a panic: a key meant for the page behind must not dismiss it unread.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const n = r.tableRef!.entry;
  const type = r.tableRef!.table.split(":")[1] as WoundType;
  const name = t(`ops.woundType.${type}`);
  const entry = entryAt(tables?.wounds?.[type], n);
  const stripes = <Stripes thin />;

  return (
    <Layer labelledBy="wd-h" describedBy="wd-sub" variant="full" role="dialog" onClose={onClose}>
      <div className="alarm-screen">
        {stripes}
        <div className="alarm-screen__body">
          <span className="alarm-screen__kicker"><Icon id="vit.wound" /><span>{t("wound.kicker")}</span></span>
          <h2 className="alarm-screen__title" id="wd-h" tabIndex={-1} ref={title}>{t("wound.title", { type: name, n })}</h2>
          <p className="alarm-screen__sub" id="wd-sub">{t("wound.vitals", { w: c.wounds.current, wm: c.wounds.max, h: c.health.current, hm: c.health.max })}</p>
          <div className="pack-slot">
            <span className="pack-slot__title">{t("wound.entry", { type: name, n })}{entry && ` · ${say(entry.title, locale).toUpperCase()}`}</span>
            <span>{entry ? say(entry.text, locale) : bookPage(pack, "wounds") ? t("book.read", { n, page: bookPage(pack, "wounds") ?? "" }) : t("wound.noEntry")}</span>
          </div>
          {c.bleeding > 0 && <div className="vital vital--bleeding"><Icon id="vit.bleeding" /><span className="vital__value">{t("wound.bleeding", { n: c.bleeding })}</span></div>}
          <p className="help">{t("wound.help")}</p>
        </div>
        <div className="alarm-screen__foot">
          <button className="btn btn--secondary btn--block btn--big" type="button" onClick={onClose}><Icon id="act.confirm" /><span>{t("wound.understood")}</span></button>
          {safety}
        </div>
        {stripes}
      </div>
    </Layer>
  );
}
