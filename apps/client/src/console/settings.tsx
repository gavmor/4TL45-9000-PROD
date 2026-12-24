import { useEffect, useRef, useState, type CSSProperties } from "react";
import { armAudio, setBed, sting } from "../audio/bus.js";
import type { BedName, StingName } from "../audio/sounds.js";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { setSettings, systemReducedMotion, useSettings } from "../settings.js";
import { send, useApi } from "../api.js";
import type { WardenView } from "../session.js";
import { usePageTitle } from "../shell.js";
import { LangSwitch, Modal, PlainConsole } from "./console.js";
import { Switch } from "./room.js";

// W-10 · SETTINGS (design docs/design/v2/warden/pages/W-10.html; SET-02): this browser's display, language and audio,
// for every room, and the keyboard shortcut sheet (? opens it). The shortcuts are the ones accepted at Gate 1, with
// Shift ↵ for the top prompt (SIGNOFF.md #5); the design's BRIEF/PROPOSED review tags are not shipped (their column stays
// empty: the theme styles the last cell as the tag).

type Row = [keys: string[], joint: string, what: string];
const SHORTCUTS: [group: string, rows: Row[]][] = [
  ["everywhere", [[["1", "8"], "·", "modules"], [["Esc"], "", "close"], [["["], "", "rail"], [["?"], "", "sheet"], [[","], "", "settings"], [["Shift", "A"], "", "safety"]]],
  ["ops", [
    [["J", "K"], "/", "select"], [["D"], "", "damage"], [["R"], "", "demand"], [["P"], "", "panic"], [["−", "="], "/", "stress"],
    [["V"], "", "recover"], [["E"], "", "edit"], [["C"], "", "vitals"], [["Shift", "↵"], "", "confirm"], [["A"], "", "adjust"],
    [["H"], "", "hold"], [["N"], "", "encounter"], [["/"], "", "dice"], [["F"], "", "filter"]
  ]],
  ["panels", [[["Ctrl", "↵"], "", "panelConfirm"], [["Tab"], "", "focus"]]],
  ["room", [[["L"], "", "link"], [["Q"], "", "qr"]]],
  ["crew", [[["N"], "", "newCharacter"], [["Ctrl", "S"], "", "save"], [["Space"], "", "roll"], [["←", "→"], "/", "steps"]]]
];

const TEST_STINGS: StingName[] = ["click", "tick", "alarm", "klaxon", "static", "ping", "heartbeat"];
const TEST_BEDS: BedName[] = ["hum", "drone"];

/**
 * DELETE ACCOUNT (PRD #61, #72; no board: the console's rows and W-01's danger confirm). A signed-in Warden types the
 * email back; an anonymous one deletes the rooms this browser holds, and itself. Either way the cookie goes, so Home.
 */
function Account({ me }: { me: WardenView }) {
  const [asking, setAsking] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const action = t(me.email ? "settings.deleteAccount" : "settings.deleteRooms");
  return (
    <section className="room-section" aria-labelledby="acc-h">
      <h2 className="section-title" id="acc-h"><Icon id="sys.warden" /><span>{t("settings.account")}</span></h2>
      <div className="toggle-row" style={{ border: 0 }}>
        <span className="toggle-row__label"><Icon id="act.delete" /><span>{action}</span></span>
        <span className="toggle-row__hint">{me.email ? t("settings.deleteAccountHint", { email: me.email, n: me.rooms.total }) : t("settings.deleteRoomsHint", { n: me.rooms.total })}</span>
        <button ref={opener} className="btn btn--danger btn--compact" type="button" onClick={() => setAsking(true)}><Icon id="act.delete" /><span>{action}</span></button>
      </div>
      {asking && <DeleteAccount me={me} action={action} onClose={() => setAsking(false)} fallback={() => opener.current} />}
    </section>
  );
}

function DeleteAccount({ me, action, onClose, fallback }: { me: WardenView; action: string; onClose: () => void; fallback: () => HTMLElement | null }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = !me.email || typed.trim().toLowerCase() === me.email;
  const confirm = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const res = await send<{ code?: string }>("DELETE", "/api/account", me.email ? { email: typed } : {}).catch(() => null);
    if (res?.status === 200) return location.assign("/");
    setError(t(res?.data.code === "EMAIL_MISMATCH" ? "settings.deleteMismatch" : "settings.deleteFailed"));
    setBusy(false);
  };
  return (
    <Modal onClose={onClose} fallback={fallback}>
      <form className="modal modal--danger frame" role="alertdialog" aria-modal="true" aria-labelledby="da-h" aria-describedby="da-t" noValidate onSubmit={(e) => {
        e.preventDefault();
        void confirm();
      }}>
        <h2 className="modal__title" id="da-h"><Icon id="act.delete" /><span>{t(me.email ? "settings.deleteTitle" : "settings.deleteRoomsTitle")}</span></h2>
        <p className="modal__text" id="da-t">{t("settings.deleteText", { n: me.rooms.total })}</p>
        {me.email && (
          <div className="field">
            <label className="field__label" htmlFor="da-email">{t("settings.typeEmail", { email: me.email })}</label>
            <input className="input" id="da-email" type="email" autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
          </div>
        )}
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="modal__actions">
          <button className="btn btn--secondary btn--compact" type="button" onClick={onClose} data-autofocus><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          <button className="btn btn--danger-solid btn--compact" type="submit" disabled={!ready || busy} aria-busy={busy}><Icon id="act.delete" /><span>{action}</span></button>
        </div>
      </form>
    </Modal>
  );
}

/** SOUND TEST (Andrés, 2026-10-04; not on the board): every sound at this volume. A test bed stops with the page. */
function SoundTest() {
  const [bed, setTestBed] = useState<BedName | null>(null);
  useEffect(() => () => setBed(null), []);
  const toggle = (b: BedName) => {
    const next = bed === b ? null : b;
    setTestBed(next);
    setBed(next);
  };
  return (
    <div className="toggle-row">
      <span className="toggle-row__label"><Icon id="aud.stinger" /><span>{t("settings.test")}</span></span>
      <span className="toggle-row__hint">{t("settings.testHint")}</span>
      <div className="btn-row" style={{ gridColumn: "1 / -1" }}>
        {TEST_STINGS.map((n) => <button key={n} className="btn btn--ghost btn--sm" type="button" onClick={() => sting(n)}>{t(`settings.sound.${n}`)}</button>)}
        <div className="seg" role="group" aria-label={t("settings.beds")}>
          {TEST_BEDS.map((n) => <button key={n} className="seg__opt" type="button" aria-pressed={bed === n} onClick={() => toggle(n)}><Icon id="aud.bed" /> <span>{t(`settings.sound.${n}`)}</span></button>)}
        </div>
      </div>
    </div>
  );
}

function Keys({ keys, joint }: { keys: string[]; joint: string }) {
  return (
    <>
      {keys.map((k, i) => (
        <span key={k}>{i > 0 && (joint ? <> <span className="kbd-hint">{joint}</span> </> : " ")}<kbd className="kbd">{k}</kbd></span>
      ))}
    </>
  );
}

export function SettingsPage() {
  const title = t("console.settings");
  usePageTitle(title);
  const me = useApi<{ warden: WardenView }>("/api/auth/me");
  const s = useSettings();
  const system = systemReducedMotion();
  // VOLUME plays a relay click at the level chosen (no faster than every 100 ms while dragging); unmuting plays one.
  useEffect(armAudio, []);
  const lastClick = useRef(0);
  const click = () => {
    if (Date.now() - lastClick.current < 100) return;
    lastClick.current = Date.now();
    sting("click");
  };
  // ? lands on the sheet.
  useEffect(() => {
    if (location.hash === "#shortcuts") document.getElementById("shortcuts")?.scrollIntoView();
  }, []);

  return (
    <PlainConsole me={me.state === "ok" ? me.data.warden : null} title={title}>
      <div className="settings">
        <div className="settings__col">
          <div className="page-head" style={{ padding: "var(--cs-8) 0 0" }}>
            <div className="page-head__text"><span className="kicker">{t("settings.kicker")}</span><h1 className="page-head__title"><span>{title}</span></h1><p className="page-head__lede">{t("settings.lede")}</p></div>
          </div>
          <section className="room-section" aria-labelledby="disp-h">
            <h2 className="section-title" id="disp-h"><Icon id="sys.warden" /><span>{t("settings.display")}</span></h2>
            <div>
              <div className="toggle-row">
                <span className="toggle-row__label"><Icon id="sys.reduce_fx" /><span>{t("settings.reduceFx")}</span></span>
                <span className="toggle-row__hint">{t("settings.reduceFxHint")}</span>
                {/* With the system asking, the theme stills everything anyway: on, and nothing to turn off here. */}
                <Switch on={s.reduceFx || system} disabled={system} label={t("settings.reduceFx")} onToggle={() => setSettings({ reduceFx: !s.reduceFx })} />
              </div>
              <div className="toggle-row">
                <span className="toggle-row__label"><Icon id="sys.contrast" /><span>{t("settings.contrast")}</span></span>
                <span className="toggle-row__hint">{t("settings.contrastHint")}</span>
                <Switch on={s.highContrast} label={t("settings.contrast")} onToggle={() => setSettings({ highContrast: !s.highContrast })} />
              </div>
              <div className="toggle-row">
                <span className="toggle-row__label"><span>{t("settings.textSize")}</span></span>
                <span className="toggle-row__hint">{t("settings.textSizeHint")}</span>
                <div className="seg" role="group" aria-label={t("settings.textSize")}>
                  {([1, 2, 3] as const).map((n) => <button key={n} className="seg__opt" type="button" aria-pressed={s.textSize === n} onClick={() => setSettings({ textSize: n })}>{n}</button>)}
                </div>
              </div>
            </div>
            <div className="preview-strip" aria-hidden="true">
              <span className="sysbar__label">{t("settings.preview")}</span>
              <div className="vital" style={{ maxWidth: 320 }}><Icon id="vit.stress" /><span className="vital__label">{t("ops.stress")}</span><span className="vital__value">06<small>{t("ops.min")} 2</small></span></div>
              <span className="outcome outcome--crit-failure" style={{ alignSelf: "flex-start" }}><Icon id="roll.crit_failure" /><span>{t("ops.outcome.critFailure")}</span></span>
            </div>
          </section>
          <section className="room-section" aria-labelledby="lang-h">
            <h2 className="section-title" id="lang-h"><Icon id="sys.language" /><span>{t("settings.language")}</span></h2>
            <div className="toggle-row" style={{ border: 0 }}>
              <span className="toggle-row__label">{t("settings.consoleLanguage")}</span>
              <span className="toggle-row__hint">{t("settings.languageHint")}</span>
              <LangSwitch compact />
            </div>
          </section>
          <section className="room-section" aria-labelledby="aud-h">
            <h2 className="section-title" id="aud-h"><Icon id="aud.volume" /><span>{t("settings.audio")}</span></h2>
            <div className="volume">
              <label htmlFor="vol" className="toggle-row__label">{t("settings.volume")}</label>
              <input className="range" id="vol" type="range" min={0} max={100} value={s.volume} style={{ "--v": `${s.volume}%` } as CSSProperties} onChange={(e) => {
                setSettings({ volume: Number(e.target.value) });
                click();
              }} />
              <span className="volume__value">{s.volume}</span>
            </div>
            <div className="toggle-row">
              <span className="toggle-row__label"><Icon id="aud.mute" /><span>{t("settings.mute")}</span></span>
              <span className="toggle-row__hint">{t("settings.muteHint")}</span>
              <Switch on={s.mute} label={t("settings.mute")} onToggle={() => {
                setSettings({ mute: !s.mute });
                if (s.mute) click();
              }} />
            </div>
            <SoundTest />
          </section>
          {me.state === "ok" && <Account me={me.data.warden} />}
        </div>
        <section className="settings__col" aria-labelledby="kb-h" id="shortcuts">
          <h2 className="section-title" id="kb-h" style={{ marginTop: "var(--cs-8)" }}><Icon id="act.menu" /><span>{t("settings.shortcuts")}</span><span className="section-title__meta">{t("settings.shortcutsMeta")}</span></h2>
          <div>
            {SHORTCUTS.map(([group, rows]) => (
              <table key={group} className="shortcut-table shortcut-group">
                <caption>{t(`settings.group.${group}`)}</caption>
                <tbody>
                  {rows.map(([keys, joint, what]) => (
                    <tr key={what}><th scope="row"><Keys keys={keys} joint={joint} /></th><td>{t(`settings.key.${what}`)}</td><td /></tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        </section>
      </div>
    </PlainConsole>
  );
}
