import { useEffect, useRef, useState } from "react";
import { type TCharacter, type TRoomState, SAVES, STATS, loadoutOf } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { Modal } from "./console.js";
import { ROLLS, STEPS, type Step, problemWords, useCreation } from "./creation.js";
import { newId } from "./crew-tables.js";
import { useRoom } from "./frame.js";
import { useClassName } from "./ops-crew.js";
import { say } from "./pack.js";
import { ClassStep, preview } from "./wizard-class.js";
import { type KitDraft, type KitPart, KitStep, ManualKit, badDamage, kitOf, kitPatch } from "./wizard-kit.js";
import { RollLine, RunningSheet, creationRoll } from "./wizard-sheet.js";
import { Budget, ManualSkills, SkillTree } from "./wizard-skills.js";
import { AvatarPicker } from "./avatar.js";

// W-04-wizard (design docs/design/v2/warden/pages/W-04-wizard.html; CRW-02, §5.12): guided creation in the book's
// order. Every die is the server's, logged in the open; this panel only asks for the next roll and shows what landed.

const MISSING_ICON: Record<Step, IconId> = {
  stats: "stat.strength", saves: "save.sanity", class: "act.edit", health: "vit.health", skills: "stat.intellect",
  kit: "item.crate", credits: "item.credits", identity: "act.rename", review: "act.confirm"
};
const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

export function Wizard({ c, state, onClose, onNew }: { c: TCharacter; state: TRoomState; onClose: () => void; onNew: () => void }) {
  const { send } = useRoom();
  const locale = useLocale();
  const className = useClassName();
  const seat = state.seats.find((s) => s.id === c.seatId);
  const [kit, setKit] = useState<KitDraft>(() => kitOf(c));
  // The steps and their rules are shared with the player's C-02 (creation.ts); this panel draws them for a desk.
  const {
    pack, cls, catalog, step, at, go, done, missing, left, busy, problem, setProblem, classDraft, setClassDraft, picks, setPicks,
    rows, setRows, manual, setManual, name, setName, pronouns, setPronouns, named, act, roll, next, commit, canNext, skillList, saveSkills, reroll, restart
  } = useCreation({
    c, state, send, warden: true,
    manualKit: () => (badDamage(kit) ? null : kitPatch(c, kit, newId)),
    onStep: (s) => s === "kit" && setKit(kitOf(c))
  });

  // ← BACK, → NEXT, Space rolls, Ctrl ↵ commits (Esc is the panel's).
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (step === null || c.status !== "creating") return;
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && at === "review") {
      e.preventDefault();
      if (!missing.length && !busy) commit();
      return;
    }
    if (typing(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowLeft" && step > 0) go(step - 1);
    else if (e.key === "ArrowRight" && at !== "review" && canNext) void next();
    else if (e.key === " " && at in ROLLS && !done[at] && !busy && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLAnchorElement)) {
      e.preventDefault();
      roll(ROLLS[at as keyof typeof ROLLS]);
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => keys.current(e);
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  const committed = c.status !== "creating";
  const sheet = at === "class" ? preview(c, pack, classDraft) : c;
  const sheetSkills = (at === "skills" ? skillList() : c.skills).map((k) => k.name.toUpperCase());
  const pickedTiers = at === "skills" && cls ? skillList().filter((k) => !k.override && !cls.skills.fixed.some((f) => f.skillId !== null && f.skillId === k.packRef)).map((k) => k.tier) : [];

  const [errTitle, errText] = problem ? problemWords(problem) : ["", ""];
  const error = problem && !problem.part && (
    <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{errTitle}</strong> · <span>{errText}</span></span></div>
  );
  const head = (title: string, lede: string) => (
    <div className="stage-head"><span className="kicker"><span>{t("wizard.stepOf", { n: (step ?? 0) + 1 })}</span></span><h2 className="stage-title">{title}</h2><p className="stage-lede">{lede}</p></div>
  );
  // Once thrown, a roll's button throws it again: the Warden's re-rolls are theirs to make (PRD #77).
  const rollButton = (s: keyof typeof ROLLS) =>
    done[s]
      ? <button className="btn btn--secondary btn--compact" type="button" disabled={busy} onClick={() => void reroll(s)}><Icon id="roll.dice" /><span>{t("wizard.reroll")}</span></button>
      : <button className="btn btn--secondary btn--compact" type="button" disabled={busy} onClick={() => roll(s)}><Icon id="roll.dice" /><span>{t(`wizard.roll.${s}`)}</span><kbd className="kbd">Space</kbd></button>;
  /** `thrown`: re-roll it; `off`: neither (a loadout forgone for the ×100 credits). */
  const kitRoll = (part: KitPart, thrown: boolean, off = false) =>
    <button className="btn btn--secondary btn--compact" type="button" disabled={off || busy} onClick={() => (thrown ? void reroll(part, part) : roll(part, part))}>
      <Icon id="roll.dice" /><span>{thrown ? `${t("wizard.reroll")} · ${t(`wizard.roll.${part}`)}` : t(`wizard.roll.${part}`)}</span>
    </button>;
  const [restarting, setRestarting] = useState(false);

  const stage = () => {
    switch (at) {
      case "stats":
      case "saves": {
        const keys = at === "stats" ? STATS : SAVES;
        return (
          <>
            {head(t(`wizard.step.${at}`), t(`wizard.lede.${at}`))}
            {error}
            <ul className="roll-lines">
              {keys.map((k, n) => <RollLine key={k} icon={`${at === "stats" ? "stat" : "save"}.${k}` as IconId} label={t(`score.${k}`)} formula={at === "stats" ? "2d10+25" : "2d10+10"} roll={creationRoll(state, c, k)} start={n * 2} />)}
            </ul>
          </>
        );
      }
      case "class":
        return (
          <>
            {head(t("wizard.step.class"), t("wizard.lede.class"))}
            <ClassStep c={c} pack={pack} draft={classDraft} onChange={(d) => { setClassDraft(d); setProblem(null); }}
              onBadPick={(k, amount, from) => setProblem({ code: "BAD_PICK", vars: { cls: className(k.id), amount: (amount > 0 ? "+" : "−") + Math.abs(amount), list: from.map((x) => t(`score.short.${x}`)).join(", ") } })} />
            {error}
          </>
        );
      case "health":
        return (
          <>
            {head(t("wizard.step.health"), t("wizard.lede.health"))}
            {error}
            <ul className="roll-lines"><RollLine icon="vit.health" label={t("ops.health")} formula="1d10+10" roll={creationRoll(state, c, "maxHealth")} start={0} lg /></ul>
          </>
        );
      case "skills":
        return (
          <>
            {head(t("wizard.step.skills"), t(catalog ? "wizard.lede.skills" : "wizard.lede.skillsByHand"))}
            {error}
            {cls && <Budget cls={cls} pack={pack} picked={pickedTiers} />}
            {cls && (catalog && pack ? <SkillTree cls={cls} pack={pack} picks={picks} onChange={setPicks} /> : <ManualSkills rows={rows} state={state} onChange={setRows} />)}
          </>
        );
      case "kit":
        return (
          <>
            {head(t(manual ? "wizard.kitByHand" : "wizard.step.kit"), t(manual ? "wizard.lede.kitByHand" : "wizard.lede.kit"))}
            {error}
            {manual
              ? <ManualKit pack={pack} draft={kit} onChange={setKit} />
              : <KitStep c={c} state={state} pack={pack} error={problem?.part ? { code: problem.code, part: problem.part } : null} onManual={() => { setManual(true); setProblem(null); }} onForgo={() => roll("credits", "forgo", { forgoLoadout: true })} />}
          </>
        );
      case "credits": {
        // Only the ×100 roll forgoes the loadout (OQ-25): the ×10 credits come with it, before or after.
        const choice = loadoutOf(state, c);
        return (
          <>
            {head(t("wizard.step.credits"), t("wizard.lede.credits"))}
            {error}
            <ul className="roll-lines"><RollLine icon="item.credits" label={t("wizard.step.credits")} formula={choice === "forgone" ? "2d10x100" : "2d10x10"} roll={creationRoll(state, c, "credits")} start={0} /></ul>
            <p className="field__hint">{t(choice === "forgone" ? "wizard.creditsForgone" : choice === "rolled" ? "wizard.creditsRolled" : "wizard.creditsHint")}</p>
          </>
        );
      }
      case "identity":
        return (
          <>
            {head(t("wizard.step.identity"), t("wizard.lede.identity"))}
            {error}
            <div className="field-row" style={{ gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)", maxWidth: 640 }}>
              <div className="field"><label className="field__label" htmlFor="w-name">{t("crew.nameMax")}</label><input className="input" id="w-name" maxLength={40} value={name} autoFocus onChange={(e) => setName(e.target.value)} /></div>
              <div className="field"><label className="field__label" htmlFor="w-pro">{t("crew.pronounsMax")}</label><input className="input" id="w-pro" maxLength={20} value={pronouns} onChange={(e) => setPronouns(e.target.value)} /></div>
            </div>
            {/* PRD #77: the avatar, saved as it is picked. */}
            <div className="field" role="group" aria-labelledby="w-av" style={{ maxWidth: 640 }}>
              <span className="field__label" id="w-av">{t("avatar.title")}</span>
              <AvatarPicker c={c} busy={busy} onPick={(avatar) => void act("character:update", { patch: { avatar } })} />
            </div>
          </>
        );
      default:
        return missing.length ? (
          <>
            {head(t("wizard.step.review"), t("wizard.lede.reviewMissing"))}
            <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{t("wizard.err.missing")}</strong></span></div>
            <ul className="modal__list">
              {missing.map((s) => (
                <li key={s}><Icon id={MISSING_ICON[s]} /><a href="#" onClick={(e) => { e.preventDefault(); go(STEPS.indexOf(s)); }}>
                  {t("wizard.stepN", { n: STEPS.indexOf(s) + 1 })} · {s === "skills" ? (left < 0 ? t("wizard.miss.tooMany") : t(left === 1 ? "wizard.miss.pick" : "wizard.miss.picks", { n: left })) : t(`wizard.miss.${s}`)}
                </a></li>
              ))}
            </ul>
            {error}
          </>
        ) : (
          <>
            {head(t("wizard.step.review"), t(seat ? "wizard.lede.review" : "wizard.lede.reviewNoSeat", { name: c.name, seat: seat?.displayName ?? "" }))}
            <div className="notice notice--nominal"><Icon id="roll.success" /><div className="notice__body"><span className="notice__title">{t("wizard.allSet")}</span><span className="notice__text">{t("wizard.allSetText", { n: STEPS.length })}</span></div></div>
            {error}
          </>
        );
    }
  };

  const foot = () => {
    const back = step !== null && step > 0 && <button className="btn btn--ghost btn--compact" type="button" onClick={() => go(step - 1)}><Icon id="nav.prev" /><span>{t("wizard.back")}</span><kbd className="kbd">←</kbd></button>;
    const nextBtn = <button className="btn btn--primary btn--compact" type="button" disabled={!canNext} onClick={() => void next()}><span>{t(at === "identity" ? "wizard.toReview" : "wizard.next")}</span><Icon id="nav.next" />{canNext && <kbd className="kbd">→</kbd>}</button>;
    const choice = loadoutOf(state, c);
    // RESTART asks first, in place: KEEP, or creation from step 1 (PRD #77).
    if (restarting) {
      return (
        <>
          <span className="field__hint" role="alert">{t("wizard.restartAsk", { name: c.name })}</span>
          <button className="btn btn--ghost btn--compact" type="button" autoFocus onClick={() => setRestarting(false)}><span>{t("wizard.keep")}</span></button>
          <button className="btn btn--danger-solid btn--compact" type="button" disabled={busy} onClick={() => void restart().then((ok) => ok && setRestarting(false))}><Icon id="act.reload" /><span>{t("wizard.restartYes")}</span></button>
        </>
      );
    }
    return (
      <>
        {back}
        {done.stats && <button className="btn btn--ghost btn--compact" type="button" disabled={busy} onClick={() => setRestarting(true)}><Icon id="act.reload" /><span>{t("wizard.restart")}</span></button>}
        {at in ROLLS && rollButton(at as keyof typeof ROLLS)}
        {at === "skills" && <button className="btn btn--secondary btn--compact" type="button" disabled={busy} onClick={() => void saveSkills()}><Icon id="act.confirm" /><span>{t("wizard.saveSkills")}</span></button>}
        {at === "kit" && !manual && <>{kitRoll("loadout", choice === "rolled", choice === "forgone")}{kitRoll("trinket", c.trinket !== "")}{kitRoll("patch", c.patch !== "")}</>}
        {at === "review"
          ? <button className="btn btn--primary btn--compact frame" type="button" disabled={missing.length > 0 || busy} onClick={commit}><Icon id="act.confirm" /><span>{t("wizard.commit")}</span>{!missing.length && <kbd className="kbd">Ctrl ↵</kbd>}</button>
          : nextBtn}
      </>
    );
  };

  return (
    <Modal onClose={onClose} sheet>
      {/* Focus starts on the panel, so Space rolls rather than pressing the close button. */}
      <section className="wizard" role="dialog" aria-modal="true" aria-labelledby="wz-h" tabIndex={-1} data-autofocus>
        <header className="wizard__head">
          <h2 className="wizard__title" id="wz-h"><Icon id="act.add" /><span>{t("wizard.title")}</span></h2>
          <span className="wizard__for">{seat ? <><span>{t("wizard.forSeat")}</span> {seat.displayName}</> : <span>{t("crew.unassigned")}</span>}</span>
          {pack && <span className="wizard__for">· <span>{t("wizard.pack")}</span> {pack.name}</span>}
          <div className="wizard__close"><span className="kbd-hint"><kbd className="kbd">Esc</kbd></span><button className="icon-btn" type="button" aria-label={t("wizard.close")} onClick={onClose}><Icon id="act.close" /></button></div>
        </header>
        <ol className="wizard-steps">
          {STEPS.map((s, n) => {
            const now = !committed && n === step;
            return (
              <li key={s} className={`wizard-step wizard-step--${now ? "current" : committed || done[s] ? "done" : "todo"}`} aria-current={now ? "step" : undefined}>
                <span className="wizard-step__num">{!now && (committed || done[s]) && <Icon id="roll.success" />}{n + 1}</span>
                <span className="wizard-step__name">{t(`wizard.stepShort.${s}`)}</span>
              </li>
            );
          })}
        </ol>
        {committed ? (
          <div className="wizard__body" style={{ gridTemplateColumns: "1fr" }}>
            <div className="wizard__stage" style={{ alignItems: "center", justifyContent: "center", textAlign: "center" }}>
              <div className="status-block status-block--nominal" role="status" style={{ maxWidth: 640, textAlign: "left" }}>
                <span className="status-block__icon"><Icon id="roll.success" /></span>
                <div className="status-block__body">
                  <h2 className="status-block__title">{t("wizard.joins", { name: c.name })}</h2>
                  <p className="status-block__text">{t(seat ? "wizard.joinsText" : "wizard.joinsTextNoSeat", { cls: cls ? say(cls.name, locale) : "", seat: seat?.displayName ?? "" })}</p>
                  <div className="btn-row">
                    <button className="btn btn--primary frame" type="button" data-autofocus onClick={onClose}><Icon id="act.edit" /><span>{t("wizard.openEditor")}</span></button>
                    <button className="btn btn--secondary" type="button" onClick={onNew}><Icon id="act.add" /><span>{t("crew.new")}</span></button>
                    <button className="btn btn--ghost" type="button" onClick={onClose}>{t("wizard.done")}</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="wizard__body">
            <div className="wizard__stage" aria-live="polite">{step !== null && stage()}</div>
            <RunningSheet c={sheet} state={state} skills={sheetSkills} named={named} />
          </div>
        )}
        <footer className="wizard__foot">
          <span className="wizard__foot-note"><span className="kbd-hint"><Icon id="roll.open" /><span>{t("wizard.footNote")}</span></span></span>
          {!committed && step !== null && foot()}
        </footer>
      </section>
    </Modal>
  );
}
