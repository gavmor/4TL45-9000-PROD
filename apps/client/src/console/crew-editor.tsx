import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { DiceFormula, LIMITS, merge3, type TCharacter, type TContentPack, type TRoomState } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { PANELS } from "./console.js";
import { failWords, timeOf, useRoom } from "./frame.js";
import { ConditionsTable, InventoryTable, SkillsTable, TraitsTable, WeaponsTable } from "./crew-tables.js";
import { AssignSeat, ConfirmStatus } from "./crew-dialogs.js";
import { StatusWord, useClassName } from "./ops-crew.js";
import { say, usePack } from "./pack.js";
import { AvatarDialog, CharacterIcon } from "./avatar.js";

// W-04's character editor (CRW-03, design W-04 editing): the Warden edits the whole sheet, always. Only what the
// Warden changed is kept, merged leaf by leaf over the live sheet, so a hit taken in OPS meanwhile still shows (and
// saves); SAVE (Ctrl S) checks every field first, then sends just the edited fields. The padlocks say what SHEET LOCK
// closes to the player. WARDEN OVERRIDE (CRW-11) marks what the Warden puts on the sheet off the book.

export type Patch = Partial<Omit<TCharacter, "id" | "seatId" | "status">>;
/**
 * A character's unsaved edits: the fields the Warden changed (`patch`), and each as play had it at its last edit
 * (`base`). Editing a maximum once copied the whole pool, and SAVE then undid a hit taken meanwhile.
 */
export interface Draft {
  patch: Patch;
  base: Patch;
}
export type Problems = Record<string, string>;

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const STATS = ["strength", "speed", "intellect", "combat"] as const;
const SAVES = ["sanity", "fear", "body"] as const;

/**
 * WARDEN OVERRIDE (CRW-11): an edit made with it on marks what it changes as the Warden's: the stats and saves it
 * changes, the armor, and every skill, weapon or item row that isn't as it was.
 */
export function mark(p: Patch, sheet: TCharacter): Patch {
  const out: Patch = { ...p };
  const keys = [...STATS.filter((k) => p.stats && p.stats[k] !== sheet.stats[k]), ...SAVES.filter((k) => p.saves && p.saves[k] !== sheet.saves[k])];
  if (keys.length) out.overrides = [...new Set([...(sheet.overrides ?? []), ...keys])];
  const rows = <T extends { id: string; override?: boolean }>(next: T[], prev: T[]) => next.map((x) => (equal(x, prev.find((y) => y.id === x.id)) ? x : { ...x, override: true }));
  if (p.skills) out.skills = rows(p.skills, sheet.skills);
  if (p.weapons) out.weapons = rows(p.weapons, sheet.weapons);
  if (p.inventory) out.inventory = rows(p.inventory, sheet.inventory);
  if (p.armor) out.armor = { ...p.armor, override: true };
  return out;
}

/** The WARDEN OVERRIDE badge (CRW-11): off the book on purpose, never an error. With `onClear`, it takes the mark off. */
export function OverrideTag({ what, onClear }: { what?: string; onClear?: () => void }) {
  return (
    // It may wrap where a field is narrow (a stat at 1280 px).
    <span className="tag tag--override" style={{ whiteSpace: "normal", flexWrap: "wrap", maxWidth: "100%" }}>
      <span>{t("crew.override")}</span>
      {onClear && <button className="chip__remove" type="button" aria-label={t("crew.overrideClear", { what: what || "—" })} onClick={onClear}><Icon id="act.close" /></button>}
    </span>
  );
}

const same = (a: string | undefined, b: string) => a !== undefined && a.trim().toUpperCase() === b.trim().toUpperCase();
/** A skill name that is a catalog skill, in either language, however it is capitalized. */
export const catalogSkill = (pack: TContentPack | null, name: string) => pack?.skills.find((d) => same(d.name.en, name) || same(d.name.es, name)) ?? null;
/** The catalog's own spelling of a skill name: the server takes a catalog skill only by its exact name. */
export const catalogName = (def: NonNullable<ReturnType<typeof catalogSkill>>, name: string) => (same(def.name.es, name) ? def.name.es! : def.name.en);

/** Every problem SAVE would hit, per field, so all of them show at once (W-04 error-validation). */
export function problemsOf(c: TCharacter, pack: TContentPack | null, locale: "en" | "es"): Problems {
  const p: Problems = {};
  const above = (n: number, max: number) => t("crew.err.above", { n, max });
  if (!c.name.trim()) p.name = t("crew.err.empty");
  if (c.health.current > c.health.max) p.health = above(c.health.current, c.health.max);
  if (c.wounds.current > c.wounds.max) p.wounds = above(c.wounds.current, c.wounds.max);
  if (c.wounds.max < 1) p.wounds = t("crew.err.atLeast", { n: 1 });
  if (c.stress.current < c.stress.min) p.stress = t("crew.err.belowMin", { n: c.stress.current, min: c.stress.min });
  c.skills.forEach((k, i) => {
    if (!k.name.trim()) return void (p[`skill.${i}`] = t("crew.err.empty"));
    const def = catalogSkill(pack, k.name);
    // A Warden's override takes a catalog skill at any tier (CRW-11); what leads to a skill is no rule here (PRD #86).
    if (def && !k.override && def.tier !== k.tier) p[`skill.${i}`] = t("crew.err.tier", { name: say(def.name, locale).toUpperCase(), tier: t(`crew.tier.${def.tier}`) });
  });
  c.weapons.forEach((w, i) => {
    if (!w.name.trim()) p[`weapon.${i}`] = t("crew.err.empty");
    else if (!DiceFormula.safeParse(w.damage).success) p[`weapon.${i}`] = t("crew.err.formula");
    else if (w.shots !== null && w.capacity !== null && w.shots > w.capacity) p[`weapon.${i}`] = above(w.shots, w.capacity);
  });
  c.inventory.forEach((x, i) => !x.name.trim() && (p[`item.${i}`] = t("crew.err.empty")));
  c.conditions.forEach((x, i) => !x.name.trim() && (p[`condition.${i}`] = t("crew.err.empty")));
  return p;
}

/** Skills as the server wants them: a catalog name, spelled as the catalog spells it, carries its pack reference; anything else is the Warden's own. */
function normalize(patch: Patch, pack: TContentPack | null): Patch {
  const out: Patch = { ...patch };
  if (out.skills) {
    out.skills = out.skills.map((k) => {
      const def = catalogSkill(pack, k.name);
      return { ...k, name: def ? catalogName(def, k.name) : k.name.trim(), packRef: def?.id ?? null };
    });
  }
  // CRW-09: a training left blank is none.
  if (out.training) out.training = out.training.skill.trim() || out.training.left.trim() ? { skill: out.training.skill.trim(), left: out.training.left.trim() } : null;
  // An armor row left blank is no armor.
  if (out.armor && !out.armor.name.trim() && !out.armor.ap && !out.armor.dr) out.armor = null;
  return out;
}

/**
 * `draft` is this character's unsaved edits, kept by the roster (CrewModule) so that picking another character and
 * coming back loses nothing.
 */
export function CharEditor({ c, state, draft, onDraft, onExport }: { c: TCharacter; state: TRoomState; draft: Draft; onDraft: (f: (d: Draft) => Draft) => void; onExport: () => void }) {
  const { send } = useRoom();
  const pack = usePack();
  const locale = useLocale();
  const className = useClassName();
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  // After a SAVE that found problems, they follow the edits live: fixing a field clears its error at once.
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"assign" | "dead" | "retired" | null>(null);
  const [pickingAvatar, setPickingAvatar] = useState(false);
  // WARDEN OVERRIDE (CRW-11): while on, an edit marks what it changes as the Warden's.
  const [override, setOverride] = useState(false);
  const { patch, base } = draft;
  const field = (o: object, k: string) => (o as Record<string, unknown>)[k];
  // What SAVE will make, shown as it is typed. The server makes the same merge with the write (`base`), so a change
  // landing while the save travels is kept too.
  const edits = Object.fromEntries(Object.keys(patch).map((k) => [k, merge3(field(base, k), field(patch, k), field(c, k))])) as Patch;
  const sheet = { ...c, ...edits } as TCharacter;
  const problems = tried ? problemsOf(sheet, pack, locale) : {};
  const dirty = Object.keys(patch).length > 0;
  const locked = state.room.settings.sheetLock;
  const setRaw = (p: Patch) => {
    // Each edit takes play's value as its base, so whatever it didn't touch keeps following play.
    onDraft((d) => ({ patch: { ...d.patch, ...p }, base: { ...d.base, ...Object.fromEntries(Object.keys(p).map((k) => [k, field(c, k)])) } }));
    setFailure(null);
  };
  const set = (p: Patch) => setRaw(override ? mark(p, sheet) : p);
  /** A stat or save's badge, which takes its mark off. */
  const marked = (k: (typeof STATS)[number] | (typeof SAVES)[number]) =>
    sheet.overrides?.includes(k) && <OverrideTag what={t(`score.${k}`)} onClear={() => setRaw({ overrides: sheet.overrides!.filter((x) => x !== k) })} />;
  const seat = state.seats.find((s) => s.id === c.seatId);

  const save = async () => {
    if (!dirty || saving) return;
    setTried(true);
    if (Object.keys(problemsOf(sheet, pack, locale)).length) return;
    const sent = patch;
    setSaving(true);
    const ack = await send("character:update", { characterId: c.id, patch: normalize(patch, pack), base });
    setSaving(false);
    if (ack.ok) {
      // What was typed while the save was on its way stays unsaved.
      onDraft((now) => {
        const left = Object.keys(now.patch).filter((k) => field(now.patch, k) !== field(sent, k));
        const only = (o: Patch) => Object.fromEntries(left.map((k) => [k, field(o, k)])) as Patch;
        return { patch: only(now.patch), base: only(now.base) };
      });
      setTried(false);
      setSavedAt(Date.now());
    } else setFailure(ack.code);
  };
  // Ctrl S saves from anywhere in the editor, inputs included; with a panel open it does nothing (never the browser's Save page).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "s" || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      if (!document.getElementById(PANELS)?.firstChild) void save();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });

  const status = async (next: TCharacter["status"]) => {
    if (next === "dead" || next === "retired") return setDialog(next);
    const ack = await send("character:status", { characterId: c.id, status: next });
    if (!ack.ok) setFailure(ack.code);
  };
  const claimable = async () => {
    const ack = await send("character:update", { characterId: c.id, patch: { claimable: !c.claimable } });
    if (!ack.ok) setFailure(ack.code);
  };
  const unassign = async () => {
    const ack = await send("character:assign", { characterId: c.id, seatId: null });
    if (!ack.ok) setFailure(ack.code);
  };
  const count = Object.keys(problems).length;
  const lock = (on: boolean) => (on && locked ? <LockMark /> : null);
  const num = (key: string, label: ReactNode, value: number, onChange: (n: number) => void, max = 150, isLocked = false, icon?: IconId, tag?: ReactNode) => (
    <div className={isLocked && locked ? "num-field num-field--locked" : "num-field"}>
      <label className="num-field__label" htmlFor={`f-${key}`}>{icon && <Icon id={icon} />}<span>{label}</span>{lock(isLocked)}</label>
      <NumInput id={`f-${key}`} value={value} max={max} onChange={onChange} />
      {tag && <div style={{ alignSelf: "flex-start", maxWidth: "100%" }}>{tag}</div>}
    </div>
  );
  const pair = (key: "health" | "wounds" | "stress", label: string, icon: IconId, maxLocked: boolean) => {
    const v = sheet[key];
    const second = key === "stress" ? (v as TCharacter["stress"]).min : (v as TCharacter["health"]).max;
    const cap = key === "stress" ? 20 : key === "wounds" ? 10 : 999;
    return (
      <div className={maxLocked && locked ? "num-field num-field--locked" : "num-field"}>
        <span className="num-field__label"><Icon id={icon} /><span>{label}</span>{lock(maxLocked)}</span>
        <div className="pair">
          <NumInput label={t("crew.current", { what: label })} value={v.current} max={cap} invalid={!!problems[key]} onChange={(n) => set({ [key]: { ...v, current: n } } as Patch)} />
          <span className="pair__sep">/</span>
          <NumInput label={t(key === "stress" ? "crew.minimum" : "crew.maximum", { what: label })} value={second} max={cap} invalid={!!problems[key]} onChange={(n) => set({ [key]: key === "stress" ? { ...v, min: n } : { ...v, max: n } } as Patch)} />
        </div>
        {problems[key] && <FieldError text={problems[key]!} />}
      </div>
    );
  };

  return (
    <section className="char-editor" aria-labelledby="ed-h">
      <div className="char-editor__bar">
        <div className="char-editor__title">
          <h2 className="char-editor__name" id="ed-h">
            {/* PRD #77: the avatar; a click opens the picker, each pick saved at once. */}
            <button className="icon-btn" type="button" aria-label={t("avatar.change")} title={t("avatar.change")} style={{ width: "auto", height: "auto", verticalAlign: "middle" }} onClick={() => setPickingAvatar(true)}><CharacterIcon c={c} big /></button>{" "}
            {sheet.name}
          </h2>
          <span className="module-head__meta">
            {c.classId && <span>{className(c.classId)}</span>}
            {seat ? <span><span>{t("crew.seat")}</span> {seat.displayName}</span> : <span className="tag tag--unassigned">{t("crew.unassigned")}</span>}
            <StatusWord status={c.status} />
          </span>
        </div>
        <span className="editor__status" role="status"><span>{saving ? t("crew.saving") : dirty ? t("crew.unsaved") : savedAt ? t("crew.lastSaved", { time: timeOf(savedAt, locale) }) : ""}</span></span>
        {seat ? (
          <button className="btn btn--secondary btn--compact" type="button" onClick={() => void unassign()}><Icon id="com.crew_online" /><span>{t("crew.unassign")}</span></button>
        ) : (
          <button className="btn btn--secondary btn--compact" type="button" onClick={() => setDialog("assign")}><Icon id="com.crew_online" /><span>{t("crew.assignSeat")}</span></button>
        )}
        <button className="switch" type="button" role="switch" aria-checked={c.claimable} onClick={() => void claimable()}>
          <span className="switch__track"><span className="switch__thumb" /></span><span>{t("crew.claimable")}</span>
        </button>
        <button className="switch" type="button" role="switch" aria-checked={override} onClick={() => setOverride((o) => !o)}>
          <span className="switch__track"><span className="switch__thumb" /></span><span>{t("crew.override")}</span>
        </button>
        <select className="input input--compact select" aria-label={t("crew.status")} style={{ width: "auto" }} value={c.status} disabled={c.status === "creating"} onChange={(e) => void status(e.target.value as TCharacter["status"])}>
          {c.status === "creating" && <option value="creating">{t("ops.status.creating")}</option>}
          {(["active", "unconscious", "dying"] as const).map((s) => <option key={s} value={s}>{t(`ops.status.${s}`)}</option>)}
          <option value="dead">{t("ops.status.dead")}…</option>
          <option value="retired">{t("ops.status.retired")}…</option>
        </select>
        {/* REP-07: the saved sheet, so unsaved edits never print as if they were the character's. */}
        <button className="btn btn--secondary btn--compact" type="button" disabled={c.status === "creating"} onClick={onExport}><Icon id="act.export" /><span>{t("crew.export")}</span></button>
        <button className="btn btn--primary btn--compact" type="button" disabled={!dirty || saving} onClick={() => void save()}>
          <Icon id="act.confirm" /><span>{t(saving ? "crew.saving" : "crew.save")}</span><kbd className="kbd">Ctrl S</kbd>
        </button>
      </div>
      <div className="char-editor__body">
        {count > 0 && (
          <div className="notice notice--warning char-editor__notice" role="alert">
            <Icon id="roll.panic" />
            <div className="notice__body"><span className="notice__title">{t(count === 1 ? "crew.problem" : "crew.problems", { n: count })}</span><span className="notice__text">{t("crew.problemsText")}</span></div>
          </div>
        )}
        {failure && (
          <div className="notice notice--warning char-editor__notice" role="alert">
            <Icon id="roll.panic" />
            <div className="notice__body"><span className="notice__title">{failWords(failure)[0]}</span><span className="notice__text">{["IMPOSSIBLE_SHEET", "NO_SUCH_SKILL", "SEAT_TAKEN"].includes(failure) ? t(`crew.fail.${failure}`) : failWords(failure)[1]}</span></div>
          </div>
        )}
        {override && (
          <div className="notice char-editor__notice">
            <Icon id="sys.warden" />
            <div className="notice__body"><span className="notice__title">{t("crew.overrideOn")}</span><span className="notice__text">{t("crew.overrideText")}</span></div>
          </div>
        )}
        {locked && (
          <div className="notice notice--warning char-editor__notice">
            <Icon id="act.lock" />
            <div className="notice__body"><span className="notice__title">{t("crew.lockOn")}</span><span className="notice__text">{t("crew.lockText")}</span></div>
          </div>
        )}
        <section className="editor-section editor-section--third" aria-labelledby="s-id">
          <h3 className="editor-section__title" id="s-id"><span>{t("crew.identity")}</span></h3>
          <div className="field">
            <label className="field__label" htmlFor="c-name">{t("crew.nameMax")}</label>
            <input className="input input--compact" id="c-name" value={sheet.name} maxLength={40} aria-invalid={!!problems.name} onChange={(e) => set({ name: e.target.value })} />
            {problems.name && <FieldError text={problems.name} />}
          </div>
          <div className="field">
            <label className="field__label" htmlFor="c-pro">{t("crew.pronounsMax")}</label>
            <input className="input input--compact" id="c-pro" value={sheet.pronouns} maxLength={20} onChange={(e) => set({ pronouns: e.target.value })} />
          </div>
          <div className={locked ? "field field--locked" : "field"}>
            <label className="field__label" htmlFor="c-cls"><span>{t("crew.class")}</span>{lock(true)}</label>
            <select className="input input--compact select" id="c-cls" value={sheet.classId} onChange={(e) => set({ classId: e.target.value })}>
              {!sheet.classId && <option value="">—</option>}
              {pack?.classes.map((x) => <option key={x.id} value={x.id}>{say(x.name, locale).toUpperCase()}</option>)}
            </select>
          </div>
        </section>
        <section className="editor-section" aria-labelledby="s-st" style={{ gridColumn: "span 8" }}>
          <h3 className="editor-section__title" id="s-st"><span>{t("crew.statsSaves")}</span><span className="char-count">0–150</span></h3>
          <div className="num-grid num-grid--4">
            {STATS.map((k) => num(`char.${k}`, t(`score.${k}`), sheet.stats[k], (n) => set({ stats: { ...sheet.stats, [k]: n } }), 150, true, `stat.${k}`, marked(k)))}
          </div>
          <div className="num-grid num-grid--3">
            {SAVES.map((k) => num(`char.${k}`, t(`score.${k}`), sheet.saves[k], (n) => set({ saves: { ...sheet.saves, [k]: n } }), 150, true, `save.${k}`, marked(k)))}
          </div>
        </section>
        <section className="editor-section" aria-labelledby="s-vit">
          <h3 className="editor-section__title" id="s-vit"><span>{t("crew.vitals")}</span></h3>
          <div className="num-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
            {pair("health", t("ops.health"), "vit.health", true)}
            {pair("wounds", t("ops.wounds"), "vit.wound", true)}
            {pair("stress", t("crew.stressMin"), "vit.stress", true)}
            {num("char.highScore", t("crew.highScore"), sheet.highScore, (n) => set({ highScore: n }), 999, false, "vit.high_score")}
          </div>
        </section>
        <section className="editor-section" aria-labelledby="s-arm">
          <h3 className="editor-section__title" id="s-arm"><Icon id="vit.armor" /><span>{t("ops.armor")}</span>{lock(true)}
            {sheet.armor?.override && <OverrideTag what={t("ops.armor")} onClear={() => setRaw({ armor: { ...sheet.armor!, override: undefined } })} />}</h3>
          <ArmorFields armor={sheet.armor} onChange={(armor) => set({ armor })} />
        </section>
        <SkillsTable skills={sheet.skills} state={state} problems={problems} locked={locked} onChange={(skills) => set({ skills })} onUnmark={(skills) => setRaw({ skills })} />
        {/* CRW-09 (no board; the trinket fields' parts): the Warden's, the player reads it on their CREW file. */}
        <section className="editor-section" aria-labelledby="s-trn">
          <h3 className="editor-section__title" id="s-trn"><Icon id="sys.clock" /><span>{t("crew.training")}</span></h3>
          <div className="field">
            <label className="field__label" htmlFor="c-trs">{t("crew.trainingSkill")}</label>
            <input className="input input--compact" id="c-trs" value={sheet.training?.skill ?? ""} maxLength={40} onChange={(e) => setRaw({ training: { skill: e.target.value, left: sheet.training?.left ?? "" } })} />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="c-trl">{t("crew.trainingLeft")}</label>
            <input className="input input--compact" id="c-trl" value={sheet.training?.left ?? ""} maxLength={40} onChange={(e) => setRaw({ training: { skill: sheet.training?.skill ?? "", left: e.target.value } })} />
          </div>
          <p className="field__hint">{t("crew.trainingHint")}</p>
        </section>
        <TraitsTable traits={sheet.traits ?? []} onChange={(traits) => setRaw({ traits })} />
        <WeaponsTable weapons={sheet.weapons} problems={problems} locked={locked} onChange={(weapons) => set({ weapons })} onUnmark={(weapons) => setRaw({ weapons })} />
        <InventoryTable items={sheet.inventory} problems={problems} onChange={(inventory) => set({ inventory })} onUnmark={(inventory) => setRaw({ inventory })} />
        <section className="editor-section" aria-labelledby="s-tp">
          <h3 className="editor-section__title" id="s-tp"><span>{t("crew.trinketPatchCredits")}</span></h3>
          <div className="field">
            <label className="field__label" htmlFor="c-tr"><Icon id="item.trinket" /><span>{t("crew.trinket")}</span></label>
            <input className="input input--compact" id="c-tr" value={sheet.trinket} maxLength={80} onChange={(e) => set({ trinket: e.target.value })} />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="c-pa"><Icon id="item.patch" /><span>{t("crew.patch")}</span></label>
            <input className="input input--compact" id="c-pa" value={sheet.patch} maxLength={80} onChange={(e) => set({ patch: e.target.value })} />
          </div>
          {num("char.credits", t("crew.credits"), sheet.credits, (n) => set({ credits: n }), 9_999_999, false, "item.credits")}
        </section>
        <ConditionsTable conditions={sheet.conditions} problems={problems} onChange={(conditions) => set({ conditions })} />
        <section className="editor-section editor-section--full" aria-labelledby="s-nt">
          <h3 className="editor-section__title" id="s-nt"><Icon id="mod.notes" /><span>{t("crew.notes")}</span></h3>
          <textarea className="input textarea" aria-labelledby="s-nt" value={sheet.notes} maxLength={LIMITS.sheet.notes} rows={4} onChange={(e) => set({ notes: e.target.value })} />
        </section>
      </div>
      {dialog === "assign" && <AssignSeat c={c} state={state} onClose={() => setDialog(null)} />}
      {pickingAvatar && <AvatarDialog c={c} onClose={() => setPickingAvatar(false)} />}
      {(dialog === "dead" || dialog === "retired") && <ConfirmStatus c={c} state={state} status={dialog} onClose={() => setDialog(null)} />}
    </section>
  );
}

function ArmorFields({ armor, onChange }: { armor: TCharacter["armor"]; onChange: (a: NonNullable<TCharacter["armor"]>) => void }) {
  const a = armor ?? { name: "", ap: 0, dr: 0, destroyed: false };
  return (
    <>
      <div className="field-row" style={{ gridTemplateColumns: "minmax(0, 2fr) repeat(2, minmax(0, 0.7fr))" }}>
        <div className="field">
          <label className="field__label" htmlFor="a-n">{t("crew.name")}</label>
          <input className="input input--compact" id="a-n" value={a.name} maxLength={40} onChange={(e) => onChange({ ...a, name: e.target.value })} />
        </div>
        <div className="num-field">
          <label className="num-field__label" htmlFor="f-armor-ap"><span>{t("crew.ap")}</span></label>
          <NumInput id="f-armor-ap" value={a.ap} max={99} onChange={(ap) => onChange({ ...a, ap })} />
        </div>
        <div className="num-field">
          <label className="num-field__label" htmlFor="f-armor-dr"><span>{t("crew.dr")}</span></label>
          <NumInput id="f-armor-dr" value={a.dr} max={99} onChange={(dr) => onChange({ ...a, dr })} />
        </div>
      </div>
      <label className="check-row"><input className="check" type="checkbox" checked={a.destroyed} onChange={(e) => onChange({ ...a, destroyed: e.target.checked })} /><span>{t("ops.destroyed")}</span></label>
    </>
  );
}

/** A whole number typed freely: kept as text while it isn't one, committed when it is (clamped to 0–max). */
export function NumInput({ id, label, value, max, invalid, onChange, style }: { id?: string; label?: string; value: number; max: number; invalid?: boolean; onChange: (n: number) => void; style?: CSSProperties }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input className="input input--num input--compact" id={id} aria-label={label} inputMode="numeric" aria-invalid={invalid || undefined} style={style}
      value={draft ?? String(value)}
      onChange={(e) => {
        const text = e.target.value.replace(/[^\d]/g, "");
        setDraft(text);
        if (text !== "") onChange(Math.min(max, Number(text)));
      }}
      onBlur={() => setDraft(null)} />
  );
}

export const FieldError = ({ text }: { text: string }) => (
  <span className="field__error"><Icon id="roll.panic" className="px-icon px-icon--warning" /><span>{text}</span></span>
);

export const LockMark = () => (
  <span className="lock-mark" title={t("crew.lockedForPlayers")}><Icon id="act.lock" /><span className="visually-hidden">{t("crew.lockedForPlayersShort")}</span></span>
);
