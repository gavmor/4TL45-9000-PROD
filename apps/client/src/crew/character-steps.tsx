import { useEffect, useState } from "react";
import { type TCharacter, type TClassDef, type TRollLog, type TRoomState, type TStatKey, SAVES, STATS, loadoutOf, skillsLeft } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { STEPS, type Step, problemWords, useCreation } from "../console/creation.js";
import { KitRolls, Reroll, type TypedKit, TypedKitFields, typedKitOf, typedKitPatch } from "./character-kit.js";
import { credits } from "./crew-file.js";
import { NoAnswer, Refusal } from "./refusal.js";
import { send } from "../console/live.js";
import { useClassName } from "../console/ops-crew.js";
import { signed } from "../console/ops-effects.js";
import { say } from "../console/pack.js";
import { CLASS_ICON } from "../console/room.js";
import { type ClassDraft, preview } from "../console/wizard-class.js";
import { creationRoll } from "../console/wizard-sheet.js";
import { SkillInput, SkillTree, TIERS, useSkillNames } from "../console/wizard-skills.js";
import { AvatarPicker } from "../console/avatar.js";

// C-02's nine steps on a phone (design docs/design/v2/crew/pages/C-02.html): one step per screen, the running sheet as a
// summary that opens, the dice as the server rolled them. The steps' rules are W-04's (console/creation.ts).

type Wizard = ReturnType<typeof useCreation>;
const BASE_WOUNDS = 2;

export function CreationWizard({ c, state }: { c: TCharacter; state: TRoomState }) {
  const [kit, setKit] = useState<TypedKit>(() => typedKitOf(c));
  const w = useCreation({ c, state, send, warden: false, manualKit: () => typedKitPatch(c, kit), onStep: (s) => s === "kit" && setKit(typedKitOf(c)) });
  // Each step's title takes the focus as it opens, so a screen reader starts on it.
  useEffect(() => {
    if (w.step !== null) document.getElementById("step-h")?.focus();
  }, [w.step]);
  if (w.step === null) return null;
  const { step, at, done, missing } = w;
  const commitHeld = missing.length > 0;

  return (
    <>
      <div className="wizard__step" data-step={at}>
        <div className="step-cells" aria-hidden="true">{STEPS.map((s, i) => <i key={s} className={i === step ? "is-current" : done[s] ? "is-done" : undefined} />)}</div>
        <div className="wizard__body">
          <h2 className="step-title" id="step-h" tabIndex={-1}><span className="label">{t("char.stepOf", { n: step + 1 })}</span><br /><span>{t(`wizard.step.${at}`)}</span></h2>
          <RunningSheet c={at === "class" ? preview(c, w.pack, w.classDraft) : c} />
          <Stage key={at} w={w} c={c} state={state} kit={kit} onKit={setKit} />
          <StartOver w={w} />
        </div>
      </div>
      <footer className="wizard__foot">
        {/* Step 1's BACK leaves for the terminal: the character stays in creation, CONTINUE brings it back. */}
        {step > 0
          ? <button className="btn btn--secondary" type="button" onClick={() => w.go(step - 1)}><Icon id="nav.prev" /><span>{t("wizard.back")}</span></button>
          : <a className="btn btn--secondary" href="/crew"><Icon id="nav.prev" /><span>{t("wizard.back")}</span></a>}
        {at !== "review" ? (
          <button className="btn btn--primary" type="button" disabled={!w.canNext} onClick={() => void w.next()}><span>{t("wizard.next")}</span><Icon id="nav.next" /></button>
        ) : commitHeld ? (
          <button className="btn btn--primary" type="button" disabled aria-describedby="rv-why"><Icon id="act.lock" /><span>{t("char.commitHeld")}</span></button>
        ) : (
          <button className="btn btn--primary frame" type="button" disabled={w.busy} onClick={w.commit}><Icon id="act.confirm" /><span>{t("wizard.commit")}</span></button>
        )}
      </footer>
    </>
  );
}

/** PRD #77: a player asks the Warden for creation from zero; while the request waits, the screen says so. */
function StartOver({ w }: { w: Wizard }) {
  const [asking, setAsking] = useState(false);
  if (w.restartWaiting) {
    return <div className="notice notice--warning" role="status"><Icon id="sys.clock" /><div className="notice__body"><span className="notice__title">{t("char.restartWaiting")}</span></div></div>;
  }
  if (!w.done.stats) return null;
  if (!asking) return <button className="btn btn--ghost btn--block" type="button" disabled={w.busy} onClick={() => setAsking(true)}><Icon id="act.reload" /><span>{t("char.restart")}</span></button>;
  return (
    <div className="notice notice--warning" role="alert">
      <Icon id="act.reload" />
      <div className="notice__body">
        <span className="notice__text">{t("char.restartAsk")}</span>
        <div className="btn-row">
          <button className="btn btn--ghost" type="button" autoFocus onClick={() => setAsking(false)}><span>{t("wizard.keep")}</span></button>
          <button className="btn btn--primary" type="button" disabled={w.busy} onClick={() => void w.restart().then(() => setAsking(false))}><span>{t("char.restartYes")}</span></button>
        </div>
      </div>
    </div>
  );
}

function RunningSheet({ c }: { c: TCharacter }) {
  const stats = Object.values(c.stats).some((v) => v > 0);
  const saves = Object.values(c.saves).some((v) => v > 0);
  const cells: [string, string, number, boolean][] = [
    ...STATS.map((k): [string, string, number, boolean] => [k, t(`score.short.${k}`), c.stats[k], stats]),
    ...SAVES.map((k): [string, string, number, boolean] => [k, t(`score.short.${k}`), c.saves[k], saves]),
    ["hp", t("char.hp"), c.health.max, c.health.max > 0]
  ];
  return (
    <details className="running-sheet">
      <summary><Icon id="mod.crew" /><span>{t("wizard.sheet")}</span></summary>
      <div className="running-sheet__body">
        {cells.map(([k, label, v, on]) => <span key={k} className={on ? "sheet-stat" : "sheet-stat sheet-stat--empty"}><span className="label">{label}</span><span className="sheet-stat__value">{on ? v : "—"}</span></span>)}
      </div>
    </details>
  );
}

/** "1+2 +25", "7+5 × 10": a creation roll's dice and what the formula adds. */
const diceOf = (r: TRollLog) => {
  const m = /([+x])(\d+)$/.exec(r.formula);
  return `${r.dice.join("+")}${m ? ` ${m[1] === "x" ? "×" : "+"}${m[2]}` : ""}`;
};

/** One step's body. Keyed by step, so what was rolled while it is open lands with the dice animation (C-02 *-rolled). */
function Stage({ w, c, state, kit, onKit }: { w: Wizard; c: TCharacter; state: TRoomState; kit: TypedKit; onKit: (k: TypedKit) => void }) {
  const className = useClassName();
  const [fresh] = useState(() => !w.done[w.at]);
  const at = w.at;
  const rolled = <p className="label"><Icon id="roll.open" /><span>{t("char.inOpen")}</span></p>;
  const bigRoll = (s: "stats" | "saves" | "health" | "credits") =>
    !w.done[s] && <button className="btn btn--primary btn--block btn--big frame" type="button" disabled={w.busy} onClick={() => w.roll(s)}><Icon id="roll.dice" /><span>{t(`wizard.roll.${s}`)}</span></button>;

  // A refusal says what to do: an earlier step links to it, a missing table to the typed kit; NO ANSWER offers a resync.
  const problem = () => {
    const p = w.problem;
    if (!p) return null;
    if (p.code === "TIMEOUT") {
      return <><NoAnswer /><button className="btn btn--secondary btn--block" type="button" onClick={() => void send("state:resync")}><Icon id="com.uplink" /><span>{t("char.checkSheet")}</span></button></>;
    }
    const first = w.missing[0];
    if (p.code === "ROLL_FIRST" && first) {
      return <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{t("wizard.err.order")}</strong> · <a href="#" onClick={(e) => (e.preventDefault(), w.go(STEPS.indexOf(first)))}>{t("wizard.stepN", { n: STEPS.indexOf(first) + 1 })} · {t(`wizard.step.${first}`)}</a></span></div>;
    }
    if (p.code === "NO_TABLE") {
      return <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{t("wizard.err.noTable")}</strong> · <a href="#" onClick={(e) => (e.preventDefault(), w.setManual(true), w.setProblem(null))}>{t("char.byHand")}</a></span></div>;
    }
    if (p.code === "LOADOUT_DECIDED") return <Refusal title={t("wizard.err.decided")} text={t(loadoutOf(state, c) === "forgone" ? "wizard.err.decidedForgone" : "wizard.err.decidedRolled")} />;
    const [title, text] = problemWords(p);
    return <Refusal title={title} text={text} />;
  };

  switch (at) {
    case "stats":
    case "saves": {
      const keys = at === "stats" ? STATS : SAVES;
      return (
        <>
          <p className="help">{t(`char.help.${at}`)}</p>
          <ul className="b-list dice-lines">
            {keys.map((k) => {
              const r = creationRoll(state, c, k);
              const value = at === "stats" ? c.stats[k as TStatKey] : c.saves[k as (typeof SAVES)[number]];
              return (
                <li key={k} className={w.done[at] ? "dice-line" : "dice-line dice-line--empty"}>
                  <span className="dice-line__name"><Icon id={`${at === "stats" ? "stat" : "save"}.${k}` as IconId} /><span>{t(`score.${k}`)}</span></span>
                  <span className="dice-line__dice">{r ? diceOf(r) : at === "stats" ? "2D10+25" : "2D10+10"}</span>
                  <span className={fresh && w.done[at] ? "dice-line__value die--landing" : "dice-line__value"}>{w.done[at] ? value : "—"}</span>
                </li>
              );
            })}
          </ul>
          {w.done[at] ? <>{rolled}<Reroll w={w} step={at} what={t(`wizard.step.${at}`)} /></> : bigRoll(at)}
          {problem()}
        </>
      );
    }
    case "class":
      return <>{<ClassChoice c={c} w={w} />}{problem()}</>;
    case "health": {
      const r = creationRoll(state, c, "maxHealth");
      return (
        <>
          <p className="help">{t("char.help.health")}</p>
          <div className="dice-tray">
            <span className="label dice-tray__label">{t("char.healthTray")}</span>
            {r ? <><span className={fresh ? "die die--landing" : "die"}>{r.dice[0]}</span><span className="result__vs">+10 =</span><span className="die die--kept">{r.total}</span></>
              : w.done.health ? <span className="die die--kept">{c.health.max}</span>
              : <span className="die die--dropped">··</span>}
          </div>
          {w.done.health ? <>{rolled}<Reroll w={w} step="health" what={t("wizard.step.health")} /></> : bigRoll("health")}
          {problem()}
        </>
      );
    }
    case "skills":
      return <>{<Skills w={w} state={state} />}{problem()}</>;
    case "kit":
      return <>{w.manual ? <TypedKitFields kit={kit} onChange={onKit} /> : <KitRolls c={c} state={state} w={w} />}{problem()}</>;
    case "credits": {
      const r = creationRoll(state, c, "credits");
      const x100 = loadoutOf(state, c) === "forgone";
      return (
        <>
          <div className="dice-tray">
            <span className="label dice-tray__label">{t(x100 ? "char.creditsTray100" : "char.creditsTray")}</span>
            {r ? <>{r.dice.map((d, i) => <span key={i} className={fresh ? "die die--landing" : "die"}>{d}</span>)}<span className="result__vs">{x100 ? "× 100 =" : "× 10 ="}</span><span className="die die--kept">{r.total}CR</span></>
              : w.done.credits ? <span className="die die--kept">{c.credits}CR</span>
              : <><span className="die die--dropped">··</span><span className="die die--dropped">··</span><span className="result__vs">{x100 ? "× 100" : "× 10"}</span></>}
          </div>
          {w.done.credits ? <>{rolled}<Reroll w={w} step="credits" what={t("wizard.step.credits")} /></> : bigRoll("credits")}
          <p className="help">{t(x100 ? "wizard.creditsForgone" : "char.creditsHelp")}</p>
          {problem()}
        </>
      );
    }
    case "identity":
      return (
        <>
          <div className="field">
            <div className="field__head"><label className="field__label" htmlFor="id-n">{t("crew.name")}</label><span className="char-count">{w.name.length} / 40</span></div>
            <input className="input" id="id-n" maxLength={40} value={w.name} autoComplete="off" onChange={(e) => w.setName(e.target.value)} />
          </div>
          <div className="field">
            <div className="field__head"><label className="field__label" htmlFor="id-p">{t("char.pronouns")}</label><span className="char-count">{w.pronouns.length} / 20</span></div>
            <input className="input" id="id-p" maxLength={20} value={w.pronouns} autoComplete="off" onChange={(e) => w.setPronouns(e.target.value)} />
          </div>
          {/* PRD #77: the avatar, saved as it is picked. */}
          <div className="field" role="group" aria-labelledby="id-av">
            <span className="field__label" id="id-av">{t("avatar.title")}</span>
            <AvatarPicker c={c} busy={w.busy} onPick={(avatar) => void w.act("character:update", { patch: { avatar } })} />
          </div>
          {problem()}
        </>
      );
    default:
      return <>{<Review c={c} state={state} w={w} className={className} />}{problem()}</>;
  }
}

/** "PACK: +10 INT · +15 SAN · ONE STAT +5": a class's numbers, as the pack gives them. */
function modsOf(cls: TClassDef) {
  const same = (mods: Record<string, number | undefined>, keys: readonly string[]) => keys.every((k) => mods[k] && mods[k] === mods[keys[0]!]);
  const list = (mods: Record<string, number | undefined>, keys: readonly string[], all: string) =>
    same(mods, keys) ? [`${signed(mods[keys[0]!]!)} ${t(all)}`] : keys.flatMap((k) => (mods[k] ? [`${signed(mods[k])} ${t(`score.short.${k}`)}`] : []));
  return [
    ...list(cls.stats, STATS, "wizard.allStats"),
    ...list(cls.saves, SAVES, "wizard.allSaves"),
    ...cls.choices.map((ch) => t(ch.pick === 1 ? "char.oneStat" : "char.nStats", { n: ch.pick, amount: signed(ch.amount) })),
    ...(cls.maxWounds !== BASE_WOUNDS ? [`${signed(cls.maxWounds - BASE_WOUNDS)} ${t("char.wounds")}`] : [])
  ].join(" · ");
}

function ClassChoice({ c, w }: { c: TCharacter; w: Wizard }) {
  const locale = useLocale();
  const className = useClassName();
  const chosen = c.classId || null;
  const current = w.pack?.classes.find((x) => x.id === (chosen ?? w.classDraft.id)) ?? null;
  const pick = (i: number, k: TStatKey, n: number) => {
    const now = w.classDraft.picks[i] ?? [];
    const next = now.includes(k) ? now.filter((x) => x !== k) : n === 1 ? [k] : now.length < n ? [...now, k] : now;
    const picks: ClassDraft["picks"] = [...w.classDraft.picks];
    picks[i] = next;
    w.setClassDraft({ id: w.classDraft.id, picks });
  };
  return (
    <>
      <div className="choice-grid" role="group" aria-label={t("crew.class")}>
        {w.pack?.classes.map((cls) => {
          const on = (chosen ?? w.classDraft.id) === cls.id;
          return (
            <button key={cls.id} className="choice-card" type="button" aria-pressed={on} disabled={chosen !== null && !on} onClick={() => !chosen && w.setClassDraft({ id: cls.id, picks: [] })}>
              <Icon id={CLASS_ICON[cls.id] ?? "mod.crew"} className="px-icon px-icon--32" />
              <span className="choice-card__name">{className(cls.id)}</span>
              <span className="choice-card__meta">{t("char.pack", { list: modsOf(cls) })}</span>
            </button>
          );
        })}
      </div>
      {!chosen && current?.choices.map((ch, i) => (
        <fieldset key={i} className="fieldset">
          <legend className="fieldset__legend">{t(ch.pick === 1 ? "wizard.pickLegendOne" : "wizard.pickLegendN", { cls: className(current.id), amount: signed(ch.amount), n: ch.pick })}</legend>
          <div className="seg" role="group" aria-label={t(ch.pick === 1 ? "wizard.pickLegendOne" : "wizard.pickLegendN", { cls: className(current.id), amount: signed(ch.amount), n: ch.pick })}>
            {ch.from.map((k) => <button key={k} className="seg__opt" type="button" aria-pressed={(w.classDraft.picks[i] ?? []).includes(k)} onClick={() => pick(i, k, ch.pick)}><span>{t(`score.short.${k}`)}</span></button>)}
          </div>
        </fieldset>
      ))}
      {current?.trauma.text && <div className="pack-slot"><span className="pack-slot__title">{t("char.ability")}</span><span>{say(current.trauma.text, locale)}</span></div>}
    </>
  );
}

function Skills({ w, state }: { w: Wizard; state: TRoomState }) {
  const className = useClassName();
  const names = useSkillNames(state);
  const { cls, pack } = w;
  if (!cls) return null;
  const list = w.skillList();
  const left = skillsLeft(cls, list, pack?.skills ?? []);
  const setRow = (i: number, r: Partial<(typeof w.rows)[number]>) => w.setRows(w.rows.map((x, j) => (j === i ? { ...x, ...r } : x)));
  return (
    <>
      <div className="budget">
        <span className="label">{t("char.package", { cls: className(cls.id) })}</span>
        <span className="budget__count">{left >= 0 ? t("char.picksOf", { n: list.length, total: list.length + left }) : t("char.picksExtra", { n: -left })}</span>
      </div>
      {w.catalog && pack ? (
        <SkillTree cls={cls} pack={pack} picks={w.picks} onChange={w.setPicks} />
      ) : (
        <>
          <div className="typed-rows">
            {w.rows.map((r, i) => (
              <div key={r.id} className="typed-row">
                <SkillInput value={r.name} names={names} maxLength={40} placeholder={t("wizard.skillName")} aria-label={t("crew.skill")} onChange={(name) => setRow(i, { name })} />
                <select className="input select" value={r.tier} aria-label={t("crew.tier")} onChange={(e) => setRow(i, { tier: e.target.value as typeof r.tier })}>
                  {TIERS.map((x) => <option key={x} value={x}>{t(`crew.tier.${x}`)}</option>)}
                </select>
              </div>
            ))}
          </div>
          <p className="help">{t("char.typedHelp")}</p>
        </>
      )}
      <button className="btn btn--secondary btn--block" type="button" disabled={w.busy} onClick={() => void w.saveSkills()}><Icon id="act.confirm" /><span>{t("wizard.saveSkills")}</span></button>
    </>
  );
}

function Review({ c, state, w, className }: { c: TCharacter; state: TRoomState; w: Wizard; className: (id: string) => string }) {
  const { missing, left, cls } = w;
  const skillsGap = missing.includes("skills");
  const gap = (s: Step) => (s === "skills" ? (left < 0 ? t("wizard.miss.tooMany") : t(left === 1 ? "wizard.miss.pick" : "wizard.miss.picks", { n: left })) : t(`wizard.miss.${s}`));
  return (
    <>
      <div className="claim-card">
        <span className="crew-id__icon"><Icon id={CLASS_ICON[c.classId] ?? "mod.crew"} className="px-icon px-icon--32" /></span>
        <span className="claim-card__name">{c.name}</span>
        <span className="claim-card__meta">
          {c.classId && <span>{className(c.classId)}</span>}
          {c.pronouns && <span>{c.pronouns.toUpperCase()}</span>}
          <span><Icon id="vit.health" />{c.health.max}</span>
          <span><Icon id="vit.wound" />{c.wounds.current}/{c.wounds.max}</span>
          <span><Icon id="vit.armor" />{c.armor ? `${c.armor.ap} ${t("crew.ap")}` : "—"}</span>
          <span>{credits(c.credits)}</span>
        </span>
      </div>
      {missing.length === 0 ? (
        <p className="help">{t("char.allDone")}</p>
      ) : (
        <div className="crew-section">
          {skillsGap && state.room.settings.sheetLock && (
            <div className="notice notice--warning" role="status">
              <Icon id="act.lock" />
              <div className="notice__body"><span className="notice__title">{t("char.lockOn")}</span><span className="notice__text">{t("char.lockOnText")}</span></div>
            </div>
          )}
          {skillsGap && cls && (
            <div className="budget budget--off">
              <span className="label">{t("char.packageShort", { cls: className(cls.id) })}</span>
              <span className="budget__count" id="rv-why">{left < 0 ? t("char.picksExtra", { n: -left }) : left === 1 ? t("char.pickMissing") : t("char.picksMissing", { n: left })}</span>
            </div>
          )}
          <ul className="b-list gap-list" id={skillsGap ? undefined : "rv-why"}>
            {missing.map((s) => (
              <li key={s}><a href="#" onClick={(e) => (e.preventDefault(), w.go(STEPS.indexOf(s)))}>{t("wizard.stepN", { n: STEPS.indexOf(s) + 1 })} · {gap(s)}</a></li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
