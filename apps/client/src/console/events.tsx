import { useEffect, useState } from "react";
import { Sting, type TContentPack, type TEnv, type TShipEvent, type TSting } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { EventTakeover, EventTicker, eventIcon } from "../crew/event.js";
import { tabKeys } from "./console.js";
import { failLine, timeOf, useRoom } from "./frame.js";
import { say, usePack } from "./pack.js";
import { EnvironmentPanel, ROWS, value } from "./env.js";
import { Soundboard } from "./soundboard.js";
import { Timers } from "./timers.js";

// W-07 · EVENTS (`/warden/room/:id/events`; design docs/design/v2/warden-b/pages/W-07.html), BROADCAST: the pack's
// presets only fill the composer, so a preset and a custom event go out as one `event:broadcast` (ATM-01), to everyone
// in play or to chosen crew. The preview draws the phones' own takeover and ticker (crew/event.tsx). BROADCAST NOW has
// no key and never takes the focus by itself; Enter in a field sends nothing. ENVIRONMENT: env.tsx. SOUNDBOARD:
// soundboard.tsx. TIMERS: timers.tsx. A preset's readings (THIS PRESET ALSO SETS, ATM-04) go out with it, in the same
// intent, unless unchecked; a zone preset's zone is picked in its row (Andrés, 2026-10-21), and none picked sends none.

const TABS = ["broadcast", "env", "sound", "timers"] as const;
const TAB_ICON = { broadcast: "evt.broadcast", env: "env.atmosphere", sound: "aud.volume", timers: "evt.countdown" } as const;
type Tab = (typeof TABS)[number];

type Draft = Pick<TShipEvent, "templateKey" | "headline" | "subline" | "body" | "mode" | "severity"> & { soundId: TSting | null };
const BLANK: Draft = { templateKey: "custom", headline: "", subline: "", body: "", mode: "takeover", severity: "warn", soundId: null };
type Sent = { ok: true; at: number } | { ok: false; code: string };
type PresetEnv = NonNullable<TContentPack["eventPresets"][number]["env"]>;

export function EventsModule() {
  // OPS's row links here on TIMERS (?tab=timers) or with a preset to fill (?preset=, see Broadcast).
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(location.search).get("tab") === "timers" ? "timers" : "broadcast"));
  const tabKey = tabKeys(TABS, tab, setTab, "ev-tab-");
  return (
    <div className="events-module">
      <div className="module-head">
        <h1 className="module-head__title"><Icon id="mod.events" /><span>{t("events.title")}</span><kbd className="kbd">5</kbd></h1>
        <div className="module-head__meta"><span>{t("events.meta")}</span></div>
      </div>
      <div className="module-tabs" role="tablist" aria-label={t("events.tabs")} onKeyDown={tabKey}>
        {TABS.map((id) => (
          <button key={id} id={`ev-tab-${id}`} className="module-tab" type="button" role="tab" aria-selected={tab === id} aria-controls={`ev-${id}`} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>
            <Icon id={TAB_ICON[id]} /><span>{t(`events.tab.${id}`)}</span>
          </button>
        ))}
      </div>
      <div className="events-panel" id={`ev-${tab}`} role="tabpanel" aria-labelledby={`ev-tab-${tab}`}>{tab === "broadcast" ? <Broadcast /> : tab === "env" ? <EnvironmentPanel /> : tab === "sound" ? <Soundboard /> : <Timers />}</div>
    </div>
  );
}

function Broadcast() {
  const { live, send } = useRoom();
  const locale = useLocale();
  const pack = usePack();
  const state = live.state!;
  const [draft, setDraft] = useState<Draft>(BLANK);
  const [everyone, setEveryone] = useState(true);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const [presetEnv, setPresetEnv] = useState<{ env: PresetEnv; apply: boolean; zoneId: string } | null>(null);
  // A QUICK EVENT from OPS (W-03-later) arrives as ?preset=: it fills the composer once the pack is in, never sends.
  useEffect(() => {
    const key = new URLSearchParams(location.search).get("preset");
    const p = key && pack?.eventPresets.find((x) => x.templateKey === key);
    if (!p) return;
    history.replaceState(null, "", location.pathname);
    pick(p);
  }, [pack]);

  const crew = state.seats.filter((s) => s.role === "player").map((s) => ({ id: s.id, name: state.characters.find((c) => c.id === s.characterId)?.name ?? s.displayName }));
  // A seat that left the room no longer counts, nor goes out in the target.
  const picked = crew.filter((c) => chosen.has(c.id)).map((c) => c.id);
  const reach = everyone ? crew.length : picked.length;
  const ready = draft.headline.trim() !== "" && (everyone || picked.length > 0);

  const edit = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setSent(null);
  };
  const choose = (id: string, on: boolean) => {
    setChosen((s) => new Set(on ? [...s, id] : [...s].filter((x) => x !== id)));
    setSent(null);
  };
  const pick = (p: TContentPack["eventPresets"][number]) => {
    setPresetEnv(p.env ? { env: p.env, apply: true, zoneId: "" } : null);
    edit({ templateKey: p.templateKey, headline: say(p.headline, locale).slice(0, 40), subline: say(p.subline, locale).slice(0, 60), body: say(p.body, locale).slice(0, 400), mode: p.mode, severity: p.severity, soundId: p.soundId });
  };
  const clear = () => {
    setDraft(BLANK);
    setPresetEnv(null);
    setEveryone(true);
    setChosen(new Set());
    setSent(null);
  };
  const broadcast = async () => {
    setSending(true);
    const ack = await send("event:broadcast", { ...draft, target: everyone ? "all" : picked, ...(envOut && { env: envOut }) });
    setSending(false);
    setSent(ack.ok ? { ok: true, at: Date.now() } : { ok: false, code: ack.code });
  };

  // A zone that's gone since it was picked counts as none.
  const envZone = presetEnv?.env.scope === "zone" ? state.zones.find((z) => z.id === presetEnv.zoneId) : undefined;
  const envOut = presetEnv?.apply && (presetEnv.env.scope === "ship" || envZone) ? { zoneId: envZone?.id ?? null, env: presetEnv.env.readings } : null;
  const readings = presetEnv ? ROWS.filter((r) => presetEnv.env.readings[r.key] !== undefined).map((r) => `${t(`env.${r.key}`)} ${value(r.key, presetEnv.env.readings[r.key] as TEnv[typeof r.key], locale)}`) : [];

  const note = !draft.headline.trim() ? t("events.pickOrWrite")
    : !ready ? t("events.chooseCrew")
    : sent?.ok ? t("events.sentAt", { time: timeOf(sent.at, locale) })
    : sent ? failLine(sent.code)
    : t(reach === 1 ? "events.reachesOne" : "events.reaches", { n: reach });
  const preview = draft.headline.trim() ? { ...draft, headline: draft.headline.trim() } : null;

  return (
    <div className="broadcast">
      <div className="preset-row" role="group" aria-label={t("events.presets")}>
        {(pack?.eventPresets ?? []).map((p) => (
          <button key={p.templateKey} className="preset" type="button" aria-pressed={draft.templateKey === p.templateKey} onClick={() => pick(p)}>
            <Icon id={eventIcon(p.templateKey)} className="px-icon px-icon--32" /><span>{say(p.headline, locale)}</span>
          </button>
        ))}
      </div>
      <section className="cpanel event-composer" aria-label={t("events.composer")}>
        <div className="cpanel__head">
          <h2 className="cpanel__title"><Icon id="act.edit" /><span>{t("events.composer")}</span></h2>
          <span className="cpanel__tools"><button className="btn btn--sm btn--ghost" type="button" onClick={clear}><span>{t("events.clear")}</span></button></span>
        </div>
        <div className="cpanel__body">
          <div className="field-grid">
            <Line id="ev-headline" label={t("events.headline")} max={40} value={draft.headline} placeholder={t("events.headlineHint")} onChange={(headline) => edit({ headline })} />
            <Line id="ev-subline" label={t("events.subline")} max={60} value={draft.subline} placeholder={t("events.sublineHint")} onChange={(subline) => edit({ subline })} />
            <div className="field field--full">
              <div className="field__head"><label className="field__label" htmlFor="ev-body">{t("events.body")}</label><span className="char-count">{draft.body.length} / 400</span></div>
              <textarea className="input input--area" id="ev-body" rows={2} maxLength={400} value={draft.body} placeholder={t("events.bodyHint")} onChange={(e) => edit({ body: e.target.value })} />
            </div>
            <fieldset className="fieldset">
              <legend className="fieldset__legend">{t("events.mode")}</legend>
              <div className="seg seg--icons" role="group" aria-label={t("events.mode")}>
                {(["takeover", "ticker"] as const).map((m) => (
                  <button key={m} className="seg__opt" type="button" aria-pressed={draft.mode === m} onClick={() => edit({ mode: m })}>
                    <Icon id={m === "takeover" ? "evt.takeover" : "evt.ticker"} /><span>{t(`events.mode.${m}`)}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset className="fieldset">
              <legend className="fieldset__legend">{t("events.severity")}</legend>
              <div className="seg seg--icons" role="group" aria-label={t("events.severity")}>
                {(["warn", "danger"] as const).map((s) => (
                  <button key={s} className="seg__opt" type="button" aria-pressed={draft.severity === s} onClick={() => edit({ severity: s })}>
                    <Icon id={s === "warn" ? "evt.alarm" : "roll.panic"} /><span>{t(s === "warn" ? "event.warning" : "event.danger")}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="field">
              <label className="field__label" htmlFor="ev-sound">{t("events.sound")}</label>
              <select className="input input--compact select" id="ev-sound" value={draft.soundId ?? "none"} onChange={(e) => edit({ soundId: e.target.value === "none" ? null : (e.target.value as TSting) })}>
                <option value="none">{t("events.noSound")}</option>
                {Sting.options.map((s) => <option key={s} value={s}>{t(`events.sting.${s}`)}</option>)}
              </select>
            </div>
            <fieldset className="fieldset">
              <legend className="fieldset__legend">{t("events.targets")}</legend>
              <div className="toggle-row toggle-row--flush">
                <span className="toggle-row__label"><Icon id="com.crew_online" /><span>{t("events.everyone")}</span></span>
                <button className="switch" type="button" role="switch" aria-checked={everyone} onClick={() => { setEveryone(!everyone); setSent(null); }}>
                  <span className="switch__track"><span className="switch__thumb" /></span><span className="switch__state">{t(everyone ? "map.on" : "map.off")}</span><span className="visually-hidden">{t("events.everyoneLabel")}</span>
                </button>
              </div>
              <div className="target-list">
                {crew.map((c) => (
                  <label key={c.id} className="check-row">
                    <input className="check" type="checkbox" checked={everyone || chosen.has(c.id)} disabled={everyone} onChange={(e) => choose(c.id, e.target.checked)} /><span>{c.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          {presetEnv && (
            <div className="preset-env">
              <span className="preset-env__title">{t("events.presetEnv")}</span>
              {presetEnv.env.scope === "zone" && (
                <select className="input input--compact select" aria-label={t("events.presetZone")} value={envZone?.id ?? ""} onChange={(e) => { setPresetEnv({ ...presetEnv, zoneId: e.target.value }); setSent(null); }}>
                  <option value="">{t(state.zones.length ? "events.pickZone" : "events.noZones")}</option>
                  {state.zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                </select>
              )}
              <span>{[...(presetEnv.env.scope === "ship" ? [t("env.global")] : []), ...readings].join(" · ")}</span>
              <label className="check-row">
                <input className="check" type="checkbox" checked={presetEnv.apply} onChange={(e) => { setPresetEnv({ ...presetEnv, apply: e.target.checked }); setSent(null); }} /><span>{t("events.applyEnv")}</span>
              </label>
            </div>
          )}
        </div>
        <div className="event-composer__foot">
          <span className="event-composer__foot-note" role="status"><Icon id="roll.open" /><span>{note}</span></span>
          <button className="btn btn--danger-solid btn--compact" type="button" disabled={!ready || sending} onClick={() => void broadcast()}>
            <Icon id="evt.broadcast" /><span>{t("events.broadcastNow")}</span>
          </button>
        </div>
      </section>
      <div className="phone-preview">
        <div className="phone-preview__label"><span>{t("events.previewLabel")}</span><span>{t("events.previewSize")}</span></div>
        <div className="phone-preview__viewport" role="img" aria-label={t("events.previewAria")}>
          <div className="phone-preview__screen">
            {!preview ? <div className="phone-preview__empty">{t("events.previewEmpty")}</div>
              : preview.mode === "ticker" ? <EventTicker event={preview} />
              : <EventTakeover event={preview} />}
          </div>
        </div>
        {preview && <p className="side-block__hint">{t(preview.mode === "ticker" ? "events.tickerHint" : "events.takeoverHint")}</p>}
      </div>
    </div>
  );
}

function Line({ id, label, max, value, placeholder, onChange }: { id: string; label: string; max: number; value: string; placeholder: string; onChange: (v: string) => void }) {
  return (
    <div className="field field--full">
      <div className="field__head"><label className="field__label" htmlFor={id}>{label}</label><span className="char-count">{value.length} / {max}</span></div>
      <input className="input input--compact" id={id} maxLength={max} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
