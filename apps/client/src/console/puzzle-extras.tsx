import { DiceFormula, LIMITS, StatKey, WoundType, type TContentPack, type TPuzzle, type TRoomState } from "@4tl45/shared";
import { t, useLocale, type Locale } from "../i18n.js";
import { FieldError } from "./crew-editor.js";
import { say, usePack } from "./pack.js";
import { whole } from "./puzzle-types.js";

// The editor's SKILLS (PUZ-09) and OUTCOMES (PUZ-10) sections (issue #13, phase 3): the stat a skill roll uses and the
// catalog skills that help; ROLL FOR A HINT and its cost, ROLL INSTEAD, what a helping skill gives; and for a success
// and a failure, an event from the pack's presets, Stress and damage dice (at once or after CONFIRM), the doors it
// opens, the zones it reveals and the hidden tokens it shows. Drafts of strings until SAVE checks them.

const PUZ = LIMITS.puzzle;
type Skills = NonNullable<TPuzzle["skills"]>;
type Outcomes = NonNullable<TPuzzle["outcomes"]>;
type Outcome = Outcomes["solved"];
type Wound = Outcome["wound"];

export type SkillsDraft = { on: boolean; stat: Skills["stat"]; skillIds: string[]; hint: "off" | "free" | "try" | "secs"; hintS: string; instead: boolean; help: "off" | "try" | "hint" | "secs"; helpS: string };
export type OutcomeDraft = { event: string; headline: string; to: "run" | "all"; stress: string; damage: string; wound: Wound; confirm: boolean; doors: string[]; zones: string[]; tokens: string[] };
export type OutcomesDraft = { solved: OutcomeDraft; failed: OutcomeDraft };

const kind = (v: Skills["hint"] | Skills["help"], off: "off") => (v === null ? off : typeof v === "number" ? "secs" : v);
export function skillsDraftOf(p: TPuzzle | null): SkillsDraft {
  const k = p?.skills;
  return {
    on: !!k,
    stat: k?.stat ?? "intellect",
    skillIds: k?.skillIds ?? [],
    hint: kind(k?.hint ?? null, "off") as SkillsDraft["hint"],
    hintS: typeof k?.hint === "number" ? String(k.hint) : "30",
    instead: k?.instead ?? false,
    help: kind(k?.help ?? null, "off") as SkillsDraft["help"],
    helpS: typeof k?.help === "number" ? String(k.help) : "30"
  };
}
/** The skills as saved: null when off; undefined while seconds are wrong. */
export function skillsOf(d: SkillsDraft): Skills | null | undefined {
  if (!d.on) return null;
  const hintS = whole(d.hintS, 5, PUZ.lockS);
  const helpS = whole(d.helpS, 5, PUZ.lockS);
  if ((d.hint === "secs" && hintS === null) || (d.help === "secs" && helpS === null)) return undefined;
  return { stat: d.stat, skillIds: d.skillIds, hint: d.hint === "off" ? null : d.hint === "secs" ? hintS! : d.hint, instead: d.instead, help: d.help === "off" ? null : d.help === "secs" ? helpS! : d.help };
}

const outcomeDraft = (o: Outcome | undefined): OutcomeDraft => ({
  event: o?.event?.templateKey ?? "",
  headline: o?.event?.headline ?? "",
  to: o?.event?.to ?? "run",
  stress: String(o?.stress ?? 0),
  damage: o?.damage ?? "",
  wound: o?.wound ?? "blunt",
  confirm: o?.confirm ?? true,
  doors: o?.doors ?? [],
  zones: o?.zones ?? [],
  tokens: o?.tokens ?? []
});
export const outcomesDraftOf = (p: TPuzzle | null): OutcomesDraft => ({ solved: outcomeDraft(p?.outcomes?.solved), failed: outcomeDraft(p?.outcomes?.failed) });

/** One outcome as saved, or undefined while something is wrong; its event from the pack's preset (or the one saved). */
function outcomeOf(d: OutcomeDraft, saved: Outcome | undefined, pack: TContentPack | null, locale: Locale): Outcome | undefined {
  const stress = whole(d.stress, 0, 10);
  const damage = d.damage.trim() ? DiceFormula.safeParse(d.damage) : null;
  if (stress === null || damage?.success === false) return undefined;
  const preset = pack?.eventPresets.find((x) => x.templateKey === d.event);
  const base = preset
    ? { templateKey: preset.templateKey, headline: say(preset.headline, locale), subline: say(preset.subline, locale).slice(0, 60), body: say(preset.body, locale).slice(0, 400), mode: preset.mode, severity: preset.severity, soundId: preset.soundId }
    : saved?.event && saved.event.templateKey === d.event ? saved.event : null;
  const event = base ? { ...base, headline: (d.headline.trim() || base.headline).slice(0, 40), to: d.to } : null;
  return { event, stress, damage: damage ? damage.data! : null, wound: d.wound, confirm: d.confirm, doors: d.doors, zones: d.zones, tokens: d.tokens };
}
const empty = (o: Outcome) => !o.event && !o.stress && !o.damage && !o.doors.length && !o.zones.length && !o.tokens.length;
/** The outcomes as saved: null when neither does anything; undefined while something is wrong. */
export function outcomesOf(d: OutcomesDraft, saved: TPuzzle["outcomes"] | undefined, pack: TContentPack | null, locale: Locale): Outcomes | null | undefined {
  const solved = outcomeOf(d.solved, saved?.solved, pack, locale);
  const failed = outcomeOf(d.failed, saved?.failed, pack, locale);
  if (!solved || !failed) return undefined;
  return empty(solved) && empty(failed) ? null : { solved, failed };
}

const toggled = (list: string[], id: string, max = 8) => (list.includes(id) ? list.filter((x) => x !== id) : list.length < max ? [...list, id] : list);

export function SkillsFields({ d, set, tried }: { d: SkillsDraft; set: (patch: Partial<SkillsDraft>) => void; tried: boolean }) {
  const pack = usePack();
  const locale = useLocale();
  const catalog = pack?.skills ?? [];
  const secsBad = (on: boolean, v: string) => tried && on && whole(v, 5, PUZ.lockS) === null;
  return (
    <fieldset className="fieldset">
      <legend className="fieldset__legend">{t("puzzle.skills")}</legend>
      <label className="check-row"><input className="check" type="checkbox" checked={d.on} onChange={(e) => set({ on: e.target.checked })} /><span>{t("puzzle.skillsOn")}</span></label>
      {d.on && (
        <>
          <div className="field">
            <label className="field__label" htmlFor="pz-stat">{t("puzzle.skillStat")}</label>
            <select className="input input--compact select" id="pz-stat" value={d.stat} onChange={(e) => set({ stat: e.target.value as Skills["stat"] })}>
              {StatKey.options.map((k) => <option key={k} value={k}>{t(`score.${k}`)}</option>)}
            </select>
          </div>
          <div className="field">
            <span className="field__label" id="pz-help-skills">{t("puzzle.skillsHelp", { n: d.skillIds.length })}</span>
            {catalog.length ? (
              <div className="member-list puzzle-skill-list" role="group" aria-labelledby="pz-help-skills">
                {catalog.map((k) => (
                  <label key={k.id} className="check-row"><input className="check" type="checkbox" checked={d.skillIds.includes(k.id)} disabled={!d.skillIds.includes(k.id) && d.skillIds.length >= 8} onChange={() => set({ skillIds: toggled(d.skillIds, k.id) })} /><span>{say(k.name, locale)}</span></label>
                ))}
              </div>
            ) : <p className="side-block__hint">{t("puzzle.skillsNoCatalog")}</p>}
          </div>
          <div className="field">
            <span className="field__label" id="pz-roll-hint">{t("puzzle.rollHint")}</span>
            <div className="seg" role="group" aria-labelledby="pz-roll-hint">
              {(["off", "free", "try", "secs"] as const).map((x) => <button key={x} className="seg__opt" type="button" aria-pressed={d.hint === x} onClick={() => set({ hint: x })}>{t(`puzzle.rollHintCost.${x}`)}</button>)}
            </div>
            {d.hint === "secs" && <input className="input input--compact" aria-label={t("puzzle.seconds")} inputMode="numeric" value={d.hintS} aria-invalid={secsBad(true, d.hintS) || undefined} onChange={(e) => set({ hintS: e.target.value })} />}
            {secsBad(d.hint === "secs", d.hintS) && <FieldError text={t("puzzle.wrongSecsBad", { max: PUZ.lockS })} />}
          </div>
          <label className="check-row"><input className="check" type="checkbox" checked={d.instead} onChange={(e) => set({ instead: e.target.checked })} /><span>{t("puzzle.rollInstead")}</span></label>
          <div className="field">
            <span className="field__label" id="pz-help">{t("puzzle.skillGives")}</span>
            <div className="seg" role="group" aria-labelledby="pz-help">
              {(["off", "try", "hint", "secs"] as const).map((x) => <button key={x} className="seg__opt" type="button" aria-pressed={d.help === x} onClick={() => set({ help: x })}>{t(`puzzle.skillGift.${x}`)}</button>)}
            </div>
            {d.help === "secs" && <input className="input input--compact" aria-label={t("puzzle.seconds")} inputMode="numeric" value={d.helpS} aria-invalid={secsBad(true, d.helpS) || undefined} onChange={(e) => set({ helpS: e.target.value })} />}
            {secsBad(d.help === "secs", d.helpS) && <FieldError text={t("puzzle.wrongSecsBad", { max: PUZ.lockS })} />}
          </div>
          <p className="side-block__hint">{t("puzzle.skillsHint")}</p>
        </>
      )}
    </fieldset>
  );
}

export function OutcomesFields({ d, set, state, tried }: { d: OutcomesDraft; set: (patch: Partial<OutcomesDraft>) => void; state: TRoomState; tried: boolean }) {
  return (
    <>
      {(["solved", "failed"] as const).map((k) => <OutcomeFields key={k} which={k} d={d[k]} set={(patch) => set({ [k]: { ...d[k], ...patch } })} state={state} tried={tried} />)}
    </>
  );
}

function OutcomeFields({ which, d, set, state, tried }: { which: "solved" | "failed"; d: OutcomeDraft; set: (patch: Partial<OutcomeDraft>) => void; state: TRoomState; tried: boolean }) {
  const pack = usePack();
  const locale = useLocale();
  const id = (x: string) => `pz-${which}-${x}`;
  const stressBad = tried && whole(d.stress, 0, 10) === null;
  const damageBad = tried && d.damage.trim() !== "" && !DiceFormula.safeParse(d.damage).success;
  const doors = state.tokens.filter((k) => k.door);
  const hidden = state.tokens.filter((k) => k.hidden || d.tokens.includes(k.id));
  const hurts = whole(d.stress, 0, 10) !== 0 || d.damage.trim() !== "";
  const checks = (list: { id: string; label: string }[], field: "doors" | "zones" | "tokens", legend: string, none: string) => (
    <div className="field">
      <span className="field__label" id={id(field)}>{legend}</span>
      {list.length ? (
        <div className="member-list" role="group" aria-labelledby={id(field)}>
          {list.map((x) => <label key={x.id} className="check-row"><input className="check" type="checkbox" checked={d[field].includes(x.id)} onChange={() => set({ [field]: toggled(d[field], x.id) })} /><span>{x.label}</span></label>)}
        </div>
      ) : <p className="side-block__hint">{none}</p>}
    </div>
  );
  return (
    <fieldset className="fieldset">
      <legend className="fieldset__legend">{t(`puzzle.outcome.${which}`)}</legend>
      <div className="field-grid">
        <div className="field">
          <label className="field__label" htmlFor={id("event")}>{t("puzzle.outcomeEvent")}</label>
          <select className="input input--compact select" id={id("event")} value={d.event} onChange={(e) => {
            const p = pack?.eventPresets.find((x) => x.templateKey === e.target.value);
            set({ event: e.target.value, headline: p ? say(p.headline, locale).slice(0, 40) : "" });
          }}>
            <option value="">{t("puzzle.outcomeNone")}</option>
            {d.event && !pack?.eventPresets.some((x) => x.templateKey === d.event) && <option value={d.event}>{d.headline}</option>}
            {(pack?.eventPresets ?? []).map((p) => <option key={p.templateKey} value={p.templateKey}>{say(p.headline, locale)}</option>)}
          </select>
        </div>
        {d.event && (
          <div className="field">
            <label className="field__label" htmlFor={id("headline")}>{t("puzzle.outcomeHeadline")}</label>
            <input className="input input--compact" id={id("headline")} maxLength={40} value={d.headline} onChange={(e) => set({ headline: e.target.value })} />
          </div>
        )}
      </div>
      {d.event && (
        <div className="seg" role="group" aria-label={t("puzzle.outcomeTo")}>
          {(["run", "all"] as const).map((x) => <button key={x} className="seg__opt" type="button" aria-pressed={d.to === x} onClick={() => set({ to: x })}>{t(`puzzle.outcomeTo.${x}`)}</button>)}
        </div>
      )}
      <div className="field-grid">
        <div className="field">
          <label className="field__label" htmlFor={id("stress")}>{t("puzzle.outcomeStress")}</label>
          <input className="input input--compact" id={id("stress")} inputMode="numeric" value={d.stress} aria-invalid={stressBad || undefined} onChange={(e) => set({ stress: e.target.value })} />
          {stressBad && <FieldError text={t("puzzle.outcomeStressBad")} />}
        </div>
        <div className="field">
          <label className="field__label" htmlFor={id("damage")}>{t("puzzle.outcomeDamage")}</label>
          <input className="input input--compact" id={id("damage")} value={d.damage} placeholder="1d10" aria-invalid={damageBad || undefined} onChange={(e) => set({ damage: e.target.value })} />
          {damageBad && <FieldError text={t("puzzle.outcomeDamageBad")} />}
        </div>
        {d.damage.trim() && (
          <div className="field">
            <label className="field__label" htmlFor={id("wound")}>{t("puzzle.outcomeWound")}</label>
            <select className="input input--compact select" id={id("wound")} value={d.wound} onChange={(e) => set({ wound: e.target.value as Wound })}>
              {WoundType.options.map((w) => <option key={w} value={w}>{t(`ops.woundType.${w}`)}</option>)}
            </select>
          </div>
        )}
      </div>
      {hurts && (
        <div className="seg" role="group" aria-label={t("puzzle.outcomeWhen")}>
          <button className="seg__opt" type="button" aria-pressed={!d.confirm} onClick={() => set({ confirm: false })}>{t("puzzle.outcomeAtOnce")}</button>
          <button className="seg__opt" type="button" aria-pressed={d.confirm} onClick={() => set({ confirm: true })}>{t("puzzle.outcomeConfirm")}</button>
        </div>
      )}
      {checks(doors.map((k) => ({ id: k.id, label: k.label })), "doors", t("puzzle.outcomeDoors"), t("puzzle.outcomeNoDoors"))}
      {checks(state.zones.map((z) => ({ id: z.id, label: z.revealed ? z.name : `${z.name} · ${t("puzzle.hiddenNow")}` })), "zones", t("puzzle.outcomeZones"), t("puzzle.outcomeNoZones"))}
      {checks(hidden.map((k) => ({ id: k.id, label: k.label })), "tokens", t("puzzle.outcomeTokens"), t("puzzle.outcomeNoTokens"))}
      <p className="side-block__hint">{t(`puzzle.outcomeHint.${which}`)}</p>
    </fieldset>
  );
}
