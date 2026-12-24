import { useEffect, useRef, useState, type ReactNode } from "react";
import { NoAnswer } from "./refusal.js";
import type { TCharacter } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { FailLine } from "../console/frame.js";
import { useIntent } from "../console/live.js";
import { Layer } from "./layer.js";

// C-03-recover (DMG-06; design docs/design/v2/crew/pages/C-03-recover.html): the player's own RECOVER, one of three:
// Health back by an amount or to full, a Wound off, the bleeding stopped. The server writes the LOG line.

type Kind = "health" | "wound" | "bleeding";

export function RecoverPanel({ c, onClose }: { c: TCharacter; onClose: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const missing = c.health.max - c.health.current;
  const can: Record<Kind, boolean> = { health: missing > 0, wound: c.wounds.current > 0, bleeding: c.bleeding > 0 };
  const [kind, setKind] = useState<Kind | undefined>(() => (["health", "wound", "bleeding"] as const).find((k) => can[k]));
  const [amount, setAmount] = useState(missing);
  const n = Math.min(Math.max(amount, 1), Math.max(missing, 1));
  const { busy, error: failed, run } = useIntent();

  const confirm = async () => {
    if (!kind || busy) return;
    if ((await run("character:recover", { characterId: c.id, kind, ...(kind === "health" ? { amount: n } : {}) })).ok) onClose();
  };

  const choice = (k: Kind, icon: IconId, why: string, extra?: ReactNode) => (
    <div className={can[k] ? "recover-choice" : "recover-choice is-disabled"}>
      <label className="recover-choice__hit">
        <input className="check" type="radio" name="recover" checked={kind === k} disabled={!can[k]} onChange={() => setKind(k)} />
        <span className="recover-choice__name"><Icon id={icon} /><span>{t(`recover.${k}`)}</span></span>
        <span className="recover-choice__why">{why}</span>
      </label>
      {extra}
    </div>
  );

  return (
    <Layer labelledBy="rc-h" role="dialog" onClose={onClose}>
      <section className="sheet">
        <header className="sheet__head">
          <h2 className="sheet__title" id="rc-h" tabIndex={-1} ref={title}><Icon id="vit.health" /><span>{t("recover.title", { name: c.name })}</span></h2>
          <button className="icon-btn" type="button" aria-label={t("recover.close")} onClick={onClose}><Icon id="act.close" /></button>
        </header>
        <div className="sheet__body">
          <p className="help">{t("recover.help")}</p>
          <div className="crew-section" role="group" aria-label={t("recover.group")}>
            {choice("health", "vit.health", t(can.health ? "recover.healthWhy" : "recover.healthFull", { n: c.health.current, max: c.health.max }), can.health ? (
              <div className="recover-choice__extra">
                <span className="stepper">
                  <button className="stepper__btn" type="button" aria-label={t("recover.less")} disabled={n <= 1} onClick={() => { setKind("health"); setAmount(n - 1); }}>−</button>
                  <span className="stepper__value">{n}</span>
                  <button className="stepper__btn" type="button" aria-label={t("recover.more")} disabled={n >= missing} onClick={() => { setKind("health"); setAmount(n + 1); }}>+</button>
                </span>
                <span className="label">{t("recover.to", { n: c.health.current + n, max: c.health.max })}</span>
                <button className="skill-chip" type="button" aria-pressed={n === missing} onClick={() => { setKind("health"); setAmount(missing); }}><span>{t("recover.full")}</span></button>
              </div>
            ) : undefined)}
            {choice("wound", "vit.wound", t(can.wound ? "recover.woundWhy" : "recover.noWound", { n: c.wounds.current, max: c.wounds.max }))}
            {choice("bleeding", "vit.bleeding", t(can.bleeding ? "recover.bleedingWhy" : "recover.noBleeding", { n: c.bleeding }))}
          </div>
          {failed === "TIMEOUT" ? <NoAnswer /> : <FailLine code={failed} />}
        </div>
        <footer className="sheet__foot">
          <button className="btn btn--secondary btn--compact" type="button" onClick={onClose}><span>{t("recover.cancel")}</span></button>
          {/* One button through CONFIRMING…, so the focus stays on it while the answer is on its way. */}
          <button className="btn btn--primary btn--compact frame" type="button" disabled={!kind} aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={() => void confirm()}>
            {!busy && <Icon id="act.confirm" />}
            <span>{busy ? t("recover.confirming") : kind === "health" ? t("recover.confirmHealth", { n }) : kind === "wound" ? t("recover.confirmWound") : kind === "bleeding" ? t("recover.confirmBleeding") : t("recover.confirm")}</span>
          </button>
        </footer>
      </section>
    </Layer>
  );
}
