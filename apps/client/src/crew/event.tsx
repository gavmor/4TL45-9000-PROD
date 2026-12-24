import { useEffect, useRef, type ReactNode } from "react";
import type { TShipEvent } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";

// A ship event's takeover and ticker (ATM-02; design docs/design/v2/crew/pages/C-03-event.html), one component for the
// phones and for W-07's live preview, which renders the real player component (ATM-01). Without `onDismiss` it is the
// preview's picture: UNDERSTOOD and the close are drawn, not pressed. On a phone the takeover's title takes the focus
// (a key meant for the page behind must not dismiss it unread), says how many more wait, and has SAFETY at its foot.

/** The pack's six presets by key; a custom event, or a preset a pack adds, takes the broadcast's icon. */
const PRESET_ICON: Record<string, IconId> = {
  alarm: "evt.alarm", "hull-breach": "evt.hull_breach", decompression: "evt.decompression",
  "power-loss": "evt.power_loss", distress: "evt.distress", airlock: "evt.airlock"
};
export const eventIcon = (templateKey: string): IconId => PRESET_ICON[templateKey] ?? "evt.broadcast";

export type EventView = Pick<TShipEvent, "templateKey" | "headline" | "subline" | "body" | "severity">;

/** The 7-block hazard stripes of every takeover and ticker (never a gradient, ATM-02). */
export const Stripes = ({ thin = false }: { thin?: boolean }) => (
  <div className={thin ? "hazard hazard--thin" : "hazard"} aria-hidden="true">{Array.from({ length: 7 }, (_, i) => <i key={i} />)}</div>
);

export function EventTakeover({ event: e, onDismiss, titleId, waiting = 0, safety }: {
  event: EventView; onDismiss?: () => void; titleId?: string; waiting?: number; safety?: ReactNode;
}) {
  const danger = e.severity === "danger";
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => void (onDismiss && title.current?.focus()), []);
  const understood = <><Icon id="act.confirm" /><span>{t("event.understood")}</span></>;
  return (
    <div className={danger ? "takeover takeover--danger" : "takeover"}>
      <Stripes />
      <div className="takeover__body">
        <span className="takeover__icon"><Icon id={eventIcon(e.templateKey)} className="px-icon px-icon--32" /></span>
        <span className="takeover__sev"><Icon id={danger ? "roll.panic" : "evt.alarm"} /><span>{t(danger ? "event.danger" : "event.warning")}</span></span>
        <h2 className="takeover__headline" id={titleId} ref={title} tabIndex={onDismiss ? -1 : undefined}>{e.headline}</h2>
        {e.subline && <p className="takeover__subline">{e.subline}</p>}
        {e.body && <p className="takeover__text">{e.body}</p>}
        {waiting > 0 && <span className="queue-note">{t(waiting === 1 ? "event.oneWaiting" : "event.waiting", { n: waiting })}</span>}
      </div>
      <div className="takeover__foot">
        {onDismiss
          ? <button className="btn btn--secondary btn--block takeover__dismiss" type="button" onClick={onDismiss}>{understood}</button>
          : <span className="btn btn--secondary takeover__dismiss">{understood}</span>}
        {safety}
      </div>
      <Stripes />
    </div>
  );
}

export function EventTicker({ event: e, onDismiss }: { event: EventView; onDismiss?: () => void }) {
  const close = <Icon id="act.close" />;
  return (
    <div className={e.severity === "danger" ? "ticker ticker--danger" : "ticker"}>
      <Stripes thin />
      <div className="ticker__row">
        <span className="ticker__icon"><Icon id={eventIcon(e.templateKey)} className="px-icon px-icon--32" /></span>
        <span>
          <strong className="ticker__headline">{e.headline}</strong>
          {e.subline && <span className="ticker__subline">{e.subline}</span>}
        </span>
        {onDismiss
          ? <button className="icon-btn ticker__close" type="button" aria-label={t("event.dismiss")} onClick={onDismiss}>{close}</button>
          : <span className="icon-btn ticker__close">{close}</span>}
      </div>
    </div>
  );
}
