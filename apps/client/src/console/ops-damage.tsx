import { useState } from "react";
import { applyDamage, dieFaces, parseFormula, type DamageResult, type TCharacter, type TRoomState } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { failWords, useRoom } from "./frame.js";
import { CancelButton, Drawer, Targets, targetsOf } from "./ops-drawers.js";
import { say, usePack } from "./pack.js";

// APPLY DAMAGE (DMG-01…04, W-03-damage): exactly what will happen, before CONFIRM. Every number comes from the
// rules engine's own `applyDamage` (DR → cover → armor → Health → wounds → a hidden death save); the steps only
// spell out how it got there. Wound rolls happen on the server, in the open.

export const TYPES = ["blunt", "bleeding", "gunshot", "fire", "gore"] as const;
type WoundType = (typeof TYPES)[number];

export interface Hit {
  amount: number;
  type: WoundType;
  cover: { name: string; ap: number; dr: number } | null;
  mode: "normal" | "wounds";
  antiArmor: boolean;
}
interface Step {
  icon: IconId;
  label: string;
  value: string;
  note?: string;
  tone?: "skipped" | "stopped" | "wound" | "lethal";
}

export const preview = (c: TCharacter, hit: Hit): DamageResult =>
  // The wound and death rolls are the server's: any value does here, only their count matters.
  applyDamage({ health: c.health, wounds: c.wounds, armor: c.armor }, { amount: hit.amount, antiArmor: hit.antiArmor, cover: hit.cover, mode: hit.mode }, () => 0);

/** The pipeline step by step, for one target; the result is the engine's. */
export function stepsOf(c: TCharacter, hit: Hit, r: DamageResult): Step[] {
  const type = t(`ops.woundType.${hit.type}`);
  const steps: Step[] = [{ icon: "act.damage", label: t("ops.dmg.damage", { type }), value: String(hit.amount) }];
  let n = hit.amount;
  if (hit.mode === "normal") {
    steps.push(r.dr ? { icon: "vit.armor", label: t("ops.dmg.dr"), value: `−${r.dr}` } : { icon: "vit.armor", label: t("ops.dmg.dr"), value: "−0", note: t("ops.dmg.noDr"), tone: "skipped" });
    n = Math.max(0, n - r.dr);
    const cover = hit.cover;
    if (!cover) steps.push({ icon: "vit.armor", label: t("ops.dmg.cover"), value: "—", note: t("ops.dmg.none"), tone: "skipped" });
    else if (r.stoppedBy === "cover") return [...steps, { icon: "vit.armor", label: t("ops.dmg.coverAp", { name: cover.name, ap: cover.ap }), value: `${n} → 0`, note: t("ops.dmg.coverStops", { n, ap: cover.ap }), tone: "stopped" }];
    else {
      const after = hit.antiArmor ? n : n - cover.ap;
      steps.push({ icon: "vit.armor", label: t("ops.dmg.coverAp", { name: cover.name, ap: cover.ap }), value: `${n} → ${after}`, note: t(hit.antiArmor ? "ops.dmg.antiArmorPasses" : "ops.dmg.coverPasses", { n, ap: cover.ap }) });
      n = after;
    }
    const armor = c.armor;
    if (!armor) steps.push({ icon: "vit.armor", label: t("ops.armor"), value: "—", note: t("ops.dmg.noArmor"), tone: "skipped" });
    else if (armor.destroyed) steps.push({ icon: "vit.armor_destroyed", label: t("ops.armor"), value: t("ops.destroyed"), note: t("ops.dmg.armorGone"), tone: "skipped" });
    else if (r.stoppedBy === "armor") return [...steps, { icon: "vit.armor", label: t("ops.dmg.armorAp", { name: armor.name.toUpperCase(), ap: armor.ap }), value: `${n} → 0`, note: t("ops.dmg.armorStops", { n, ap: armor.ap }), tone: "stopped" }];
    else {
      const after = hit.antiArmor ? n : n - armor.ap;
      steps.push({ icon: "vit.armor_destroyed", label: t("ops.dmg.armorAp", { name: armor.name.toUpperCase(), ap: armor.ap }), value: `${n} → ${after}`, note: t(hit.antiArmor ? "ops.dmg.antiArmorDestroys" : "ops.dmg.armorPasses", { n, ap: armor.ap }) });
      n = after;
    }
  }
  // Health and the wound loop, pass by pass, as the engine runs it: each time Health reaches 0, a wound, then Health
  // resets to max minus the carryover.
  let health = c.health.current - (hit.mode === "normal" ? n : 0);
  let wounds = c.wounds.current;
  if (hit.mode === "normal") {
    const carry = health < 0 ? -health : 0;
    steps.push({ icon: "vit.health", label: t("ops.health"), value: `${c.health.current} → ${Math.max(0, health)}`, ...(n === 0 ? { note: t("ops.dmg.untouched"), tone: "skipped" as const } : carry && wounds < c.wounds.max ? { note: t("ops.dmg.carries", { n: carry }) } : {}) });
  }
  const passes = r.woundRolls.length;
  for (let i = 0; i < passes; i += 1) {
    wounds += 1;
    const last = r.deathSave !== null && i === passes - 1;
    let note = t(hit.mode === "wounds" ? "ops.dmg.woundDirect" : "ops.dmg.woundRoll", { type: type.toLowerCase() });
    if (hit.mode === "normal") {
      const carry = -health;
      health = c.health.max - carry;
      note += ` ${t("ops.dmg.resets", { max: c.health.max, carry, n: Math.max(0, health) })}`;
    }
    steps.push(last
      ? { icon: "vit.dying", label: t("ops.dmg.woundMax", { k: wounds, max: c.wounds.max }), value: t("ops.fx.deathSave"), note: t("ops.dmg.lethalNote", { type: type.toLowerCase() }), tone: "lethal" }
      : { icon: "vit.wound", label: t("ops.dmg.wound", { k: wounds, max: c.wounds.max }), value: type, note, tone: "wound" });
  }
  return steps;
}

/** The closing line: "RESULT · HEALTH 12/15 · WOUNDS 2/3 · ARMOR DESTROYED · 1 WOUND ROLL". */
export function resultOf(c: TCharacter, r: DamageResult): { text: string; color?: string } {
  if (r.stoppedBy) return { text: t(r.stoppedBy === "armor" ? "ops.dmg.stoppedArmor" : "ops.dmg.stoppedCover"), color: "var(--c-nominal)" };
  if (r.deathSave !== null) return { text: t("ops.dmg.lethal"), color: "var(--c-danger-ink)" };
  const parts = [t("ops.healthOf", { n: r.health.current, max: r.health.max })];
  if (r.wounds.current !== c.wounds.current) parts.push(t("ops.woundsOf", { n: r.wounds.current, max: r.wounds.max }));
  if (r.armorDestroyed) parts.push(t("ops.dmg.armorDestroyed"));
  if (r.woundRolls.length) parts.push(t("ops.dmg.woundRolls", { n: r.woundRolls.length }));
  return { text: `${t("ops.dmg.result")} · ${parts.join(" · ")}`, ...(r.woundRolls.length ? { color: "var(--c-warning)" } : {}) };
}

/** What ROL-08's /dmg fills in. */
export type DamagePreset = { amount?: number; formula?: string; type?: WoundType };

export function DamageDrawer({ state, initial, filled, onClose }: { state: TRoomState; initial: string[]; filled?: DamagePreset; onClose: () => void }) {
  const { send } = useRoom();
  const pack = usePack();
  const locale = useLocale();
  const crew = targetsOf(state);
  const [picked, setPicked] = useState(initial);
  const [byFormula, setByFormula] = useState(!!filled?.formula);
  const [amount, setAmount] = useState(filled?.amount === undefined ? "" : String(filled.amount));
  const [formula, setFormula] = useState(filled?.formula ?? "");
  const [type, setType] = useState<WoundType>(filled?.type ?? "blunt");
  const [coverId, setCoverId] = useState("");
  const [direct, setDirect] = useState(false);
  const [antiArmor, setAntiArmor] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preset = pack?.coverPresets.find((p) => p.id === coverId);
  const cover = preset ? { name: say(preset.name, locale).toUpperCase(), ap: preset.ap, dr: preset.dr } : null;
  const targets = crew.filter((x) => picked.includes(x.character.id));
  const n = /^\d{1,3}$/.test(amount.trim()) ? Number(amount) : null;
  const f = byFormula ? parseFormula(formula) : null;
  const ready = targets.length > 0 && (byFormula ? f !== null : n !== null);
  const hit = (amt: number): Hit => ({ amount: amt, type, cover, mode: direct ? "wounds" : "normal", antiArmor });
  const lethal = ready && !byFormula && targets.some((x) => preview(x.character, hit(n!)).deathSave !== null);

  const submit = async () => {
    if (!ready) return;
    setError(null);
    const ack = await send("damage:apply", {
      characterIds: targets.map((x) => x.character.id),
      ...(byFormula ? { formula: formula.trim() } : { amount: n }),
      woundType: type,
      antiArmor,
      cover: cover && { ap: cover.ap, dr: cover.dr },
      mode: direct ? "wounds" : "normal"
    });
    if (ack.ok) onClose();
    else setError(ack.code);
  };

  const range = f && { min: Math.max(0, (f.count * dieFaces(f.sides).lo + f.plus) * f.times), max: Math.max(0, (f.count * dieFaces(f.sides).hi + f.plus) * f.times) };
  return (
    <Drawer wide title={t("ops.applyDamage")} icon="act.damage" onClose={onClose} onSubmit={submit}
      foot={<>
        <span className="drawer__foot-note"><Icon id="roll.open" /><span>{t("ops.dmg.tableSees")}</span></span>
        <CancelButton onClose={onClose} />
        <button className={lethal ? "btn btn--danger-solid btn--compact" : "btn btn--primary btn--compact"} type="submit" disabled={!ready}>
          <Icon id="act.damage" /><span>{t(lethal ? "ops.dmg.confirmLethal" : "ops.dmg.confirm")}</span><kbd className="kbd">Ctrl ↵</kbd>
        </button>
      </>}>
      {error && <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{failWords(error)[0]}</strong> · <span>{failWords(error)[1]}</span></span></div>}
      <Targets crew={crew} picked={picked} onChange={setPicked} />
      <fieldset className="fieldset">
        <legend className="fieldset__legend"><span>{t(direct ? "ops.dmg.woundsLegend" : "ops.dmg.amount")}</span></legend>
        <div className="seg" role="group" aria-label={t("ops.dmg.amountOrFormula")}>
          <button className="seg__opt" type="button" aria-pressed={!byFormula} onClick={() => setByFormula(false)}><span>{t("ops.dmg.amount")}</span></button>
          <button className="seg__opt" type="button" aria-pressed={byFormula} onClick={() => setByFormula(true)}><span>{t("ops.dmg.formula")}</span></button>
        </div>
        <div className="field-row">
          <div className="field">
            {byFormula ? (
              <>
                <label className="field__label" htmlFor="dmg-formula">{t("ops.dmg.formula")}</label>
                <input className="input input--num" id="dmg-formula" value={formula} maxLength={12} placeholder="2d10" autoComplete="off" onChange={(e) => setFormula(e.target.value)} data-autofocus />
                <span className="field__hint">{t("ops.dmg.formulaHint")}</span>
              </>
            ) : (
              <>
                <label className="field__label" htmlFor="dmg-amount">{t(direct ? "ops.dmg.woundsCount" : "ops.dmg.damageLabel")}</label>
                <input className="input input--num" id="dmg-amount" inputMode="numeric" value={amount} maxLength={3} autoComplete="off" onChange={(e) => setAmount(e.target.value)} data-autofocus />
              </>
            )}
          </div>
        </div>
      </fieldset>
      <fieldset className="fieldset">
        <legend className="fieldset__legend"><span>{t("ops.dmg.type")}</span></legend>
        <div className="choice-grid" role="radiogroup" aria-label={t("ops.dmg.type")}>
          {TYPES.map((x) => <button key={x} className="choice" type="button" role="radio" aria-checked={type === x} onClick={() => setType(x)}><span className="choice__mark" /><span>{t(`ops.woundType.${x}`)}</span></button>)}
        </div>
      </fieldset>
      <div className="field-row">
        <fieldset className="fieldset">
          <legend className="fieldset__legend"><span>{t("ops.dmg.cover")}</span></legend>
          <select className="input input--compact select" aria-label={t("ops.dmg.cover")} value={coverId} onChange={(e) => setCoverId(e.target.value)}>
            <option value="">{t("ops.dmg.noCover")}</option>
            {pack?.coverPresets.map((p) => <option key={p.id} value={p.id}>{`${say(p.name, locale).toUpperCase()} · AP ${p.ap} · DR ${p.dr}`}</option>)}
          </select>
        </fieldset>
        <fieldset className="fieldset">
          <legend className="fieldset__legend"><span>{t("ops.dmg.mode")}</span></legend>
          <div className="seg" role="group" aria-label={t("ops.dmg.mode")}>
            <button className="seg__opt" type="button" aria-pressed={!direct} onClick={() => setDirect(false)}><span>{t("ops.dmg.normal")}</span></button>
            <button className="seg__opt" type="button" aria-pressed={direct} title={t("ops.dmg.directHint")} onClick={() => setDirect(true)}><span>{t("ops.dmg.direct")}</span></button>
          </div>
        </fieldset>
        <fieldset className="fieldset">
          <legend className="fieldset__legend"><span>{t("ops.armor")}</span></legend>
          <button className="switch" type="button" role="switch" aria-checked={antiArmor} onClick={() => setAntiArmor((v) => !v)}>
            <span className="switch__track"><span className="switch__thumb" /></span><span>{t("ops.dmg.antiArmor")}</span>
          </button>
        </fieldset>
      </div>
      <section className="fieldset" aria-live="polite" aria-labelledby="bd-h">
        <h3 className="fieldset__legend" id="bd-h"><span>{t("ops.dmg.breakdown")}</span></h3>
        {!ready ? (
          <div className="breakdown"><p className="breakdown__placeholder">{t(targets.length ? "ops.dmg.enterAmount" : "ops.dmg.pickTargets")}</p></div>
        ) : byFormula && range ? (
          <div className="breakdown">
            <p className="breakdown__placeholder">
              {t("ops.dmg.formulaRange", { f: formula.trim(), min: range.min, max: range.max })}{" "}
              {targets.map((x) => `${x.character.name}: ${t("ops.dmg.atRange", { min: range.min, minResult: resultOf(x.character, preview(x.character, hit(range.min))).text, max: range.max, maxResult: resultOf(x.character, preview(x.character, hit(range.max))).text })}`).join(" ")}
            </p>
          </div>
        ) : (
          <div className="breakdown">
            {targets.map(({ character: c }) => {
              const r = preview(c, hit(n!));
              const result = resultOf(c, r);
              const meta = [t("ops.healthOf", { n: c.health.current, max: c.health.max }), c.wounds.current ? t("ops.woundsOf", { n: c.wounds.current, max: c.wounds.max }) : null, c.armor && !c.armor.destroyed ? `AP ${c.armor.ap}` : null].filter(Boolean).join(" · ");
              return (
                <section key={c.id} className="breakdown__target">
                  <div className="breakdown__head"><span className="breakdown__name">{c.name}</span><span className="breakdown__meta">{meta}</span></div>
                  <ol className="breakdown__steps">
                    {stepsOf(c, hit(n!), r).map((s, i) => (
                      <li key={i} className={s.tone ? `breakdown__step breakdown__step--${s.tone}` : "breakdown__step"}>
                        <Icon id={s.icon} /><span className="breakdown__label">{s.label}</span><span className="breakdown__value">{s.value}</span>
                        {s.note && <span className="breakdown__note">{s.note}</span>}
                      </li>
                    ))}
                  </ol>
                  <div className="breakdown__result" style={result.color ? { color: result.color } : undefined}><span>{result.text}</span></div>
                </section>
              );
            })}
          </div>
        )}
      </section>
    </Drawer>
  );
}
