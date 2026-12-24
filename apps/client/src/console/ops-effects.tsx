import { useState } from "react";
import { DiceOrInt, type TCharacter, type TEffect } from "@4tl45/shared";
import { t, useLocale, type Locale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { say } from "./pack.js";

// A table entry's effects (PRD §5.9) as chips, and ADJUST's editor for them (W-03 prompt-adjust): what CONFIRM will
// apply, as the Warden changes it. The server validates; this only shapes the list.

const STATS = ["strength", "speed", "intellect", "combat"] as const;
const SAVES = ["sanity", "fear", "body"] as const;
const STATUSES = ["unconscious", "dying", "dead", "retired"] as const;
type Amount = number | string;

/** +2, −1, +1d5: the sign always shown, a true minus. */
export const signed = (n: Amount) => {
  const s = String(n);
  return s.startsWith("-") ? `−${s.slice(1)}` : `+${s}`;
};

export function effectIcon(e: TEffect): IconId {
  switch (e.type) {
    case "stress":
    case "minStress":
      return "vit.stress";
    case "maxWounds":
      return "vit.wound";
    case "maxHealth":
      return "vit.health";
    case "stat":
      return `stat.${e.key}`;
    case "save":
      return `save.${e.key}`;
    case "bleeding":
      return "vit.bleeding";
    case "condition":
      return "vit.condition";
    case "rolls":
      return e.mode === "adv" ? "roll.advantage" : "roll.disadvantage";
    case "deathSave":
      return "vit.dying";
    case "status":
      return e.value === "unconscious" ? "vit.unconscious" : e.value === "dying" ? "vit.dying" : "vit.dead";
    case "note":
      return "mod.notes";
    default:
      return "act.add";
  }
}

export function effectLabel(e: TEffect, locale: Locale): string {
  switch (e.type) {
    case "stress":
    case "minStress":
    case "maxWounds":
    case "maxHealth":
    case "bleeding":
      return t(`ops.fx.${e.type}`, { n: signed(e.amount) });
    case "stat":
    case "save":
      return t(`ops.fx.${e.type}`, { key: t(`score.${e.key}`), n: signed(e.amount) });
    case "condition":
      return t("ops.fx.condition", { name: say(e.name, locale) });
    case "rolls":
      return t("ops.fx.rolls", { mode: e.mode === "adv" ? "[+]" : "[−]", scope: e.scope, duration: e.duration }).toUpperCase();
    case "deathSave":
      return e.in ? t("ops.fx.deathSaveIn", { in: e.in }) : t("ops.fx.deathSave");
    case "status":
      return t("ops.fx.status", { value: t(`ops.status.${e.value}`) });
    case "note":
      return t("ops.fx.note", { text: say(e.text, locale) });
    default:
      return say(e.name, locale);
  }
}

/** What a condition says about rolls ("[−] on Speed checks"), as one line: shown as a reminder, never applied (§5.9). */
export const reminderText = (k: TCharacter["conditions"][number], locale: Locale) =>
  k.effects.filter((e) => e.type === "rolls" || e.type === "note").map((e) => effectLabel(e, locale)).join(" · ");

export function ChipList({ effects }: { effects: TEffect[] }) {
  const locale = useLocale();
  if (effects.length === 0) return null;
  return (
    <ul className="chip-list">
      {effects.map((e, i) => (
        <li key={i} className="chip chip--effect"><Icon id={effectIcon(e)} /><span>{effectLabel(e, locale)}</span></li>
      ))}
    </ul>
  );
}

const KINDS = ["stress", "minStress", "maxWounds", "maxHealth", "stat", "bleeding", "condition", "rolls", "deathSave", "status", "note"] as const;
const fresh = (kind: (typeof KINDS)[number]): TEffect => {
  switch (kind) {
    case "stat":
      return { type: "stat", key: "strength", amount: -5 };
    case "condition":
      return { type: "condition", name: { en: "" } };
    case "rolls":
      return { type: "rolls", mode: "dis", scope: "", duration: "" };
    case "deathSave":
      return { type: "deathSave", in: null };
    case "status":
      return { type: "status", value: "unconscious" };
    case "note":
      return { type: "note", text: { en: "" } };
    case "maxWounds":
    case "maxHealth":
      return { type: kind, amount: -1 };
    default:
      return { type: kind, amount: 1 };
  }
};

/** A typed amount: an integer, or dice ("1d5", "-1d5"); "+2" reads as 2. Anything else is no amount (null). */
const parseAmount = (raw: string): Amount | null => {
  const text = raw.trim().replace(/^\+/, "");
  const amount = /^-?\d+$/.test(text) ? Number(text) : text;
  return DiceOrInt.safeParse(amount).success ? amount : null;
};

/** ADJUST: one row per effect, then ADD EFFECT. */
export function ChipEditor({ effects, onChange }: { effects: TEffect[]; onChange: (next: TEffect[]) => void }) {
  const locale = useLocale();
  const [kind, setKind] = useState<(typeof KINDS)[number] | "">("");
  const set = (i: number, e: TEffect) => onChange(effects.map((x, j) => (j === i ? e : x)));
  return (
    <div className="chip-editor" role="group" aria-label={t("ops.editEffects")}>
      {effects.map((e, i) => (
        <div key={i} className="chip-editor__row">
          <Icon id={effectIcon(e)} />
          <EffectFields effect={e} locale={locale} onChange={(next) => set(i, next)} />
          <button className="icon-btn icon-btn--ghost" type="button" aria-label={t("ops.removeEffect", { effect: effectLabel(e, locale) })} onClick={() => onChange(effects.filter((_, j) => j !== i))}>
            <Icon id="act.close" />
          </button>
        </div>
      ))}
      <div className="chip-editor__add">
        <select className="input input--compact select" aria-label={t("ops.addEffect")} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="">{t("ops.addEffectPick")}</option>
          {KINDS.map((k) => <option key={k} value={k}>{t(`ops.fxKind.${k}`)}</option>)}
        </select>
        <button className="btn btn--secondary btn--compact" type="button" disabled={!kind || effects.length >= 8} onClick={() => {
          if (!kind) return;
          onChange([...effects, fresh(kind)]);
          setKind("");
        }}><Icon id="act.add" /><span>{t("room.addButton")}</span></button>
      </div>
    </div>
  );
}

/** The middle and right cells of a row: what this kind of effect lets the Warden change. */
function EffectFields({ effect: e, locale, onChange }: { effect: TEffect; locale: Locale; onChange: (e: TEffect) => void }) {
  const text = (value: string, label: string, set: (v: string) => void) => (
    <input className="input input--compact" aria-label={label} value={value} maxLength={40} onChange={(ev) => set(ev.target.value)} />
  );
  switch (e.type) {
    case "stress":
    case "minStress":
    case "maxWounds":
    case "maxHealth":
    case "bleeding":
      return (<><span>{t(`ops.fxRow.${e.type}`)}</span><Stepper value={e.amount} label={t(`ops.fxRow.${e.type}`)} onChange={(amount) => onChange({ ...e, amount })} /></>);
    case "stat":
    case "save":
      return (
        <>
          <select className="input input--compact select" aria-label={t("ops.fxKind.stat")} value={e.key}
            onChange={(ev) => {
              const key = ev.target.value;
              onChange((STATS as readonly string[]).includes(key) ? { type: "stat", key: key as (typeof STATS)[number], amount: e.amount } : { type: "save", key: key as (typeof SAVES)[number], amount: e.amount });
            }}>
            {[...STATS, ...SAVES].map((k) => <option key={k} value={k}>{t(`score.${k}`)}</option>)}
          </select>
          <Stepper value={e.amount} label={t("ops.fxKind.stat")} onChange={(amount) => onChange({ ...e, amount })} />
        </>
      );
    case "condition":
      return (<>{text(say(e.name, locale), t("ops.conditionName"), (v) => onChange({ ...e, name: { en: v } }))}<span /></>);
    case "note":
      return (<>{text(say(e.text, locale), t("ops.noteText"), (v) => onChange({ ...e, text: { en: v } }))}<span /></>);
    case "rolls":
      return (
        <>
          <span style={{ display: "flex", gap: "var(--cs-2)" }}>
            <select className="input input--compact select" aria-label={t("ops.rollsMode")} value={e.mode} onChange={(ev) => onChange({ ...e, mode: ev.target.value as "adv" | "dis" })}>
              <option value="adv">[+]</option><option value="dis">[−]</option>
            </select>
            {text(e.scope, t("ops.rollsScope"), (scope) => onChange({ ...e, scope }))}
          </span>
          {text(e.duration, t("ops.rollsDuration"), (duration) => onChange({ ...e, duration }))}
        </>
      );
    case "deathSave":
      return (<><span>{t("ops.fx.deathSave")}</span><input className="input input--compact" aria-label={t("ops.deathSaveIn")} placeholder={t("ops.now")} value={e.in ?? ""} maxLength={20} onChange={(ev) => onChange({ ...e, in: ev.target.value || null })} /></>);
    case "status":
      return (
        <>
          <select className="input input--compact select" aria-label={t("ops.fxKind.status")} value={e.value} onChange={(ev) => onChange({ ...e, value: ev.target.value as (typeof STATUSES)[number] })}>
            {STATUSES.map((v) => <option key={v} value={v}>{t(`ops.status.${v}`)}</option>)}
          </select>
          <span />
        </>
      );
    default:
      return (<><span>{effectLabel(e, locale)}</span><span /></>);
  }
}

function Stepper({ value, label, onChange }: { value: Amount; label: string; onChange: (v: Amount) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (typeof value === "number" ? signed(value).replace("−", "-") : String(value));
  // Dice can be typed, not stepped.
  const n = typeof value === "number" ? value : null;
  return (
    <span className="stepper">
      <button className="stepper__btn" type="button" aria-label={t("ops.less", { what: label })} disabled={n === null} onClick={() => n !== null && onChange(n - 1)}><Icon id="act.decrease" /></button>
      <input className="stepper__value" aria-label={label} value={shown} maxLength={8}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          // What the engine can't read goes back to the last good amount instead of reaching the server.
          const amount = draft === null ? null : parseAmount(draft);
          if (amount !== null) onChange(amount);
          setDraft(null);
        }} />
      <button className="stepper__btn" type="button" aria-label={t("ops.more", { what: label })} disabled={n === null} onClick={() => n !== null && onChange(n + 1)}><Icon id="act.increase" /></button>
    </span>
  );
}
