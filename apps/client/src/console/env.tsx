import { useState, type CSSProperties } from "react";
import { Env, type TEnv, type TZone } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { failLine, useRoom } from "./frame.js";

// W-07 · ENVIRONMENT (ATM-04; design docs/design/v2/warden-b/pages/W-07.html): the scope list (GLOBAL and every zone) and
// the selected scope's form. Every change goes out at once as an `env:set` patch; a zone's row either follows the ship's
// reading (GLOBAL, OVERRIDE) or holds its own (OVERRIDE, back to global), as on W-05-env, which reuses EnvForm.

type Key = keyof TEnv;
const NUMBERS = { o2: "%", pressureKpa: "KPA", tempC: "°C", gravityG: "G" } as const;
export const ROWS: { key: Key; icon: IconId }[] = [
  { key: "atmosphere", icon: "env.atmosphere" }, { key: "o2", icon: "env.o2" }, { key: "pressureKpa", icon: "env.pressure" },
  { key: "tempC", icon: "env.temperature" }, { key: "radiation", icon: "env.radiation" }, { key: "gravityG", icon: "env.gravity" },
  { key: "power", icon: "env.power" }, { key: "lights", icon: "env.lights" }
];
const CHOICES = { atmosphere: Env.shape.atmosphere.unwrap().options, power: Env.shape.power.unwrap().options, lights: Env.shape.lights.unwrap().options };
/** What OVERRIDE starts a zone's row at when the ship's reading is unknown. */
const START: { [K in Key]: NonNullable<TEnv[K]> } = { atmosphere: "breathable", o2: 21, pressureKpa: 101, tempC: 20, radiation: 0, gravityG: 1, power: "main", lights: "on" };

const fmt = (n: number, locale: string) => n.toLocaleString(locale, { maximumFractionDigits: 2, useGrouping: false }).replace("-", "−");
/** A reading's value (THIN, 14 %), and with its name where the unit doesn't say it (O2 14 %, RADIATION 4; not −4 °C). */
export function value(key: Key, v: TEnv[Key], locale: string) {
  if (v === null) return "—";
  if (typeof v === "string") return t(`env.${key}.${v}`);
  return key in NUMBERS ? `${fmt(v, locale)} ${NUMBERS[key as keyof typeof NUMBERS]}` : fmt(v, locale);
}
const reading = (key: Key, v: TEnv[Key], locale: string) => (typeof v === "number" && key !== "tempC" ? `${t(`env.${key}`)} ${value(key, v, locale)}` : value(key, v, locale));
/** The readings a zone's line in SCOPE sums up, as on the board. */
const SUMMARY: Key[] = ["atmosphere", "tempC", "radiation"];

/** A reading as a readout shows it: 14 with its unit apart, THIN, or — when unknown. */
export const Shown = ({ k, v }: { k: Key; v: TEnv[Key] }) => {
  const locale = useLocale();
  return typeof v === "number" ? <>{fmt(v, locale)}<span className="unit">{k === "radiation" ? "/ 10" : NUMBERS[k as keyof typeof NUMBERS]}</span></> : <>{value(k, v, locale)}</>;
};

/** A zone's line, here and on W-05: THIN · −4 °C · 6 OVERRIDES; with none, what its players read once it is revealed, or GLOBAL READINGS. */
export function zoneSummary(z: TZone, ship: TEnv, locale: string): string[] {
  const own = ROWS.filter((r) => z.env?.[r.key] != null).length;
  const shown = SUMMARY.map((k) => [k, own ? z.env![k] : z.revealed ? ship[k] : null] as const).filter(([, v]) => v !== null).slice(0, 2);
  return [...shown.map(([k, v]) => reading(k, v, locale)), ...(own ? [t(own === 1 ? "env.oneOverride" : "env.overrides", { n: own })] : shown.length ? [] : [t("map.globalReadings")])];
}

export function EnvironmentPanel() {
  const { live } = useRoom();
  const locale = useLocale();
  const state = live.state!;
  const [scope, setScope] = useState<string | null>(null);
  const zone = state.zones.find((z) => z.id === scope) ?? null;
  const meta = (z: TZone) => [t(z.revealed ? "map.zone.revealed" : "map.zone.hidden"), ...zoneSummary(z, state.env, locale)].join(" · ");
  return (
    <div className="env-layout">
      <section className="cpanel" aria-labelledby="scope-h">
        <div className="cpanel__head"><h2 className="cpanel__title" id="scope-h"><Icon id="map.zone" /><span>{t("env.scope")}</span></h2></div>
        <div className="cpanel__body cpanel__body--flush">
          <ul className="b-list">
            <li className={`zone-item zone-item--setup${zone ? "" : " zone-item--selected"}`}>
              <button className="zone-item__name zone-item__pick" type="button" aria-current={!zone} onClick={() => setScope(null)}>
                <span>{t("env.global")}</span><span className="zone-item__meta">{t("env.globalMeta")}</span>
              </button>
            </li>
            {state.zones.map((z) => (
              <li key={z.id} className={`zone-item zone-item--setup${zone?.id === z.id ? " zone-item--selected" : ""}`}>
                <button className="zone-item__name zone-item__pick" type="button" aria-current={zone?.id === z.id} onClick={() => setScope(z.id)}>
                  <span>{z.name}</span><span className="zone-item__meta">{meta(z)}</span>
                </button>
                <Icon id={z.revealed ? "map.reveal" : "map.fog"} />
              </li>
            ))}
          </ul>
        </div>
      </section>
      <EnvForm key={zone?.id ?? "global"} zone={zone} ship={state.env} />
    </div>
  );
}

/** One scope's readings, each change sent at once. `zone` null is the ship's (GLOBAL). */
export function EnvForm({ zone, ship }: { zone: TZone | null; ship: TEnv }) {
  const { send } = useRoom();
  const [failed, setFailed] = useState<string | null>(null);
  const set = async (patch: Partial<TEnv>) => {
    const ack = await send("env:set", { zoneId: zone?.id ?? null, env: patch });
    setFailed(ack.ok ? null : ack.code);
  };
  return (
    <section className="cpanel" aria-labelledby="genv-h">
      <div className="cpanel__head">
        <h2 className="cpanel__title" id="genv-h"><Icon id="env.atmosphere" /><span>{zone ? zone.name : t("env.globalTitle")}</span></h2>
        {!zone && <span className="channel__meta">{t("env.globalHead")}</span>}
      </div>
      <div className="cpanel__body">{zone && <p className="side-block__hint">{t("env.zoneMeta")}</p>}<EnvRows zone={zone} ship={ship} set={(p) => void set(p)} /></div>
      {failed !== null ? <p className="cpanel__foot inline-error" role="alert"><Icon id="roll.panic" /><span>{failLine(failed)}</span></p>
        : <div className="cpanel__foot">{zone && !zone.revealed ? t("env.onceRevealed", { name: zone.name }) : t("env.atOnce")}</div>}
    </section>
  );
}

/** The rows of one scope's readings; `set` takes each change (W-07 sends it, W-05-env holds it until SAVE). */
export function EnvRows({ zone, ship, set }: { zone: TZone | null; ship: TEnv; set: (patch: Partial<TEnv>) => void }) {
  const row = ({ key, icon }: (typeof ROWS)[number]) => {
    const mine = zone ? zone.env?.[key] ?? null : ship[key];
    const inherited = zone !== null && mine === null;
    const label = t(`env.${key}`);
    return (
      <div key={key} className={`env-row${zone && !inherited ? " env-row--override" : ""}`}>
        <span className="env-row__label"><Icon id={icon} /><span>{label}</span></span>
        <div className="env-row__control">
          {inherited ? <span className="env-row__inherited"><Shown k={key} v={ship[key]} /></span>
            : key in CHOICES ? (
              <div className="seg seg--wrap" role="group" aria-label={label}>
                {CHOICES[key as keyof typeof CHOICES].map((v) => (
                  <button key={v} className="seg__opt" type="button" aria-pressed={mine === v} onClick={() => set({ [key]: v })}><span>{t(`env.${key}.${v}`)}</span></button>
                ))}
              </div>
            ) : key === "radiation" ? (
              <>
                <div className="stepper">
                  <button className="stepper__btn" type="button" aria-label={t("env.less", { what: label })} disabled={mine === 0} onClick={() => set({ radiation: Math.max(0, ((mine as number | null) ?? 1) - 1) })}>−</button>
                  <span className="stepper__value">{mine ?? "—"}</span>
                  <button className="stepper__btn" type="button" aria-label={t("env.more", { what: label })} disabled={mine === 10} onClick={() => set({ radiation: Math.min(10, ((mine as number | null) ?? -1) + 1) })}>+</button>
                </div>
                <div className="cells" style={{ "--n": 10 } as CSSProperties} aria-hidden="true">
                  {Array.from({ length: 10 }, (_, i) => <i key={i} className={`cells__cell${i < ((mine as number | null) ?? 0) ? " cells__cell--on" : ""}`} />)}
                </div>
                <span className="unit">0–10</span>
              </>
            ) : <NumberField name={key as keyof typeof NUMBERS} label={label} value={mine as number | null} onSet={(v) => set({ [key]: v })} />}
        </div>
        {zone ? (
          <div className="env-row__scope">
            {inherited ? (
              <><span className="tag tag--global"><span>{t("env.global")}</span></span><button className="btn btn--sm btn--ghost" type="button" aria-label={t("env.overrideOf", { what: label })} onClick={() => set({ [key]: ship[key] ?? START[key] })}><span>{t("env.override")}</span></button></>
            ) : (
              <><span className="tag tag--override"><span>{t("env.override")}</span></span><button className="icon-btn icon-btn--ghost" type="button" aria-label={t("env.backOf", { what: label })} title={t("env.back")} onClick={() => set({ [key]: null })}><Icon id="saf.undo" /></button></>
            )}
          </div>
        ) : <span />}
      </div>
    );
  };
  return <div className="env-form">{ROWS.map(row)}</div>;
}

/** A number sent on Enter or leaving the field; one Env refuses goes back to what the room holds. Empty is unknown (or GLOBAL). */
function NumberField({ name, label, value, onSet }: { name: keyof typeof NUMBERS; label: string; value: number | null; onSet: (v: number | null) => void }) {
  const locale = useLocale();
  const shown = value === null ? "" : fmt(value, locale);
  const commit = (el: HTMLInputElement) => {
    const raw = el.value.trim().replace("−", "-").replace(",", ".");
    const v = raw === "" ? null : Number(raw);
    if (v !== null && !Env.shape[name].safeParse(v).success) el.value = shown;
    else if (v !== value) onSet(v);
  };
  return (
    <>
      <div className="input-unit">
        <input key={shown} className="input input--compact" inputMode="decimal" defaultValue={shown} aria-label={`${label} ${NUMBERS[name]}`}
          onBlur={(e) => commit(e.currentTarget)} onKeyDown={(e) => e.key === "Enter" && commit(e.currentTarget)} />
        <span className="input-unit__unit">{NUMBERS[name]}</span>
      </div>
      {name === "o2" && <span className="unit">0–100</span>}
    </>
  );
}
