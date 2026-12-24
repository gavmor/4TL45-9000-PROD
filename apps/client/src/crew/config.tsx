import { useState, type CSSProperties } from "react";
import { LOCALES, setLocale, t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { FailLine } from "../console/frame.js";
import { type Live, send } from "../console/live.js";
import { setSettings, useSettings } from "../settings.js";
import { Layer } from "./layer.js";
import { forgetSeat } from "./seat.js";

// C-03-config · CONFIG (SET-01; design docs/design/v2/crew/pages/C-03-config.html): this browser's display and audio
// choices, never sent to the table (settings.ts keeps them, in every room), the link's readout with RESYNC, and LEAVE ROOM
// behind an in-page confirm.


function Switch({ icon, label, on, onToggle }: { icon: IconId; label: string; on: boolean; onToggle: () => void }) {
  return (
    <div className="toggle-row">
      <span className="toggle-row__label"><Icon id={icon} /><span>{label}</span></span>
      <button className="switch" type="button" role="switch" aria-checked={on} aria-label={label} onClick={onToggle}>
        <span className="switch__track"><span className="switch__thumb" /></span>
        <span className="switch__state" aria-hidden="true">{t(on ? "cfg.on" : "cfg.off")}</span>
      </button>
    </div>
  );
}

/**
 * The CONFIG program's head and body, always mounted like every program (the CSS shows the open one). `character`: the
 * seat's character, named in LEAVE ROOM's confirm.
 */
export function ConfigProgram({ live, character, onClose }: { live: Live; character: string | null; onClose: () => void }) {
  const locale = useLocale();
  const s = useSettings();
  const [syncing, setSyncing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const linkUp = live.conn === "connected";

  const resync = async () => {
    setSyncing(true);
    await send("state:resync");
    setSyncing(false);
  };
  // The seat is given up for good: its character goes back to the roster, and this browser forgets it.
  const leave = async () => {
    setFailed(null);
    const token = live.joined?.resumeToken;
    const ack = await send("room:leave");
    if (!ack.ok) return setFailed(ack.code);
    if (token) forgetSeat(token);
    location.assign("/join");
  };

  return (
    <>
      <div className="program__head">
        <h2 className="program__title" id="program-config-h"><Icon id="mod.config" /><span>{t("term.program.config")}</span></h2>
        <button className="icon-btn" type="button" aria-label={t("cfg.close")} onClick={onClose}><Icon id="act.close" /></button>
      </div>
      <div className="config-list">
        <Switch icon="sys.reduce_fx" label={t("cfg.reduceFx")} on={s.reduceFx} onToggle={() => setSettings({ reduceFx: !s.reduceFx })} />
        <Switch icon="vit.stress" label={t("cfg.stressFeedback")} on={s.stressFeedback} onToggle={() => setSettings({ stressFeedback: !s.stressFeedback })} />
        <Switch icon="aud.mute" label={t("cfg.mute")} on={s.mute} onToggle={() => setSettings({ mute: !s.mute })} />
        <div className="toggle-row">
          <label className="toggle-row__label" htmlFor="cfg-vol"><Icon id="aud.volume" /><span>{t("cfg.volume")}</span></label>
          <span className="env-row__control">
            <input className="range" id="cfg-vol" type="range" min={0} max={100} value={s.volume} style={{ "--v": `${s.volume}%` } as CSSProperties}
              onChange={(e) => setSettings({ volume: Number(e.target.value) })} />
            <span className="readout">{s.volume} %</span>
          </span>
        </div>
        <div className="toggle-row">
          <span className="toggle-row__label" id="cfg-lang"><Icon id="sys.language" /><span>{t("cfg.language")}</span></span>
          <div className="seg" role="group" aria-labelledby="cfg-lang">
            {LOCALES.map((l) => <button key={l} className="seg__opt" type="button" lang={l} aria-pressed={locale === l} onClick={() => setLocale(l)}>{l.toUpperCase()}</button>)}
          </div>
        </div>
        <Switch icon="sys.contrast" label={t("cfg.contrast")} on={s.highContrast} onToggle={() => setSettings({ highContrast: !s.highContrast })} />
        <div className="toggle-row">
          <span className="toggle-row__label" id="cfg-text"><Icon id="sys.access" /><span>{t("cfg.textSize")}</span></span>
          <div className="seg" role="group" aria-labelledby="cfg-text">
            {([1, 2, 3] as const).map((n) => <button key={n} className="seg__opt" type="button" aria-pressed={s.textSize === n} onClick={() => setSettings({ textSize: n })}>{n}</button>)}
          </div>
        </div>
      </div>
      <section className="crew-section" aria-labelledby="cfg-conn">
        <div className="crew-section__head"><h3 className="crew-section__title" id="cfg-conn"><Icon id="com.uplink" /><span>{t("cfg.connection")}</span></h3></div>
        <dl className="readout-list">
          <dt>{t("term.uplink")}</dt><dd>{t(linkUp ? "cfg.stable" : "term.noLink")}</dd>
          <dt>{t("cfg.latency")}</dt><dd>{live.latency === null || live.latency === Infinity ? "—" : t("cfg.ms", { n: live.latency })}</dd>
          <dt>{t("term.queued")}</dt><dd>{live.queued}</dd>
        </dl>
        <button className="btn btn--secondary btn--compact" type="button" aria-busy={syncing || undefined} onClick={() => void resync()}><Icon id="com.uplink" /><span>{t("cfg.resync")}</span></button>
      </section>
      <button className="btn btn--danger btn--compact" type="button" onClick={() => setLeaving(true)}><Icon id="sys.power" /><span>{t("cfg.leave")}</span></button>

      {leaving && (
        <Layer labelledBy="lv-h" describedBy="lv-t" onClose={() => setLeaving(false)}>
          <section className="sheet">
            <header className="sheet__head"><h2 className="sheet__title" id="lv-h"><Icon id="sys.power" /><span>{t("cfg.leaveTitle")}</span></h2></header>
            <div className="sheet__body">
              <p className="help" id="lv-t">{character ? t("cfg.leaveText", { name: character }) : t("cfg.leaveTextNoCharacter")}</p>
              <FailLine code={failed} />
            </div>
            <footer className="sheet__foot">
              <button className="btn btn--secondary btn--compact" type="button" autoFocus onClick={() => setLeaving(false)}><span>{t("cfg.stay")}</span></button>
              <button className="btn btn--danger btn--compact" type="button" onClick={() => void leave()}><Icon id="sys.power" /><span>{t("cfg.leave")}</span></button>
            </footer>
          </section>
        </Layer>
      )}
    </>
  );
}
