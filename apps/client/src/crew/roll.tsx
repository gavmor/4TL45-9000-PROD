import { useEffect, useRef, useState } from "react";
import { NoAnswer } from "./refusal.js";
import { SKILL_BONUS, targetOf, type TCharacter, type TContentPack, type TRollLog } from "@4tl45/shared";
import { useNow } from "../api.js";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { FailLine } from "../console/frame.js";
import { send } from "../console/live.js";
import { damageGroups } from "../console/ops-rolls.js";
import { Layer } from "./layer.js";
import { say, usePack } from "../console/pack.js";
import { catalogSkill } from "../console/crew-editor.js";
import { reminderText } from "../console/ops-effects.js";
import type { Locale } from "../i18n.js";

// C-03-roll and C-03-result (ROL-01, ROL-05, ROL-06; designs docs/design/v2/crew/pages/C-03-roll.html and -result.html).
// The server rolls (§5.3): the panel only says what to roll; the card shows the roll the server logged, found by the id
// its ack names.

const STATS = ["strength", "speed", "intellect", "combat"] as const;
const SAVES = ["sanity", "fear", "body"] as const;
export type Key = (typeof STATS)[number] | (typeof SAVES)[number];
/** What the panel rolls: a check (R opens it with nothing picked), or a weapon's damage. */
export type Ask = { kind: "check"; key: Key | null } | { kind: "damage"; weaponId: string };

/** A skill as this language names it, when the pack's catalog knows it; else as the sheet spells it. */
/** The roll panel's and DEMAND's skill picker: no skill, or one of the sheet's with its bonus. */
export function SkillChips({ c, skillId, onPick, pack, locale }: { c: TCharacter; skillId: string | null; onPick: (id: string | null) => void; pack: TContentPack | null; locale: Locale }) {
  return (
    <div className="skill-list" role="group" aria-label={t("roll.skillLabel")}>
      <button className="skill-chip" type="button" aria-pressed={skillId === null} onClick={() => onPick(null)}><span>{t("roll.noSkill")}</span></button>
      {c.skills.map((s) => (
        <button key={s.id} className="skill-chip" type="button" aria-pressed={skillId === s.id} onClick={() => onPick(s.id)}>
          <span>{skillName(s.name, pack, locale)}</span> +{SKILL_BONUS[s.tier]}
        </button>
      ))}
    </div>
  );
}

export const skillName = (name: string, pack: TContentPack | null, locale: Locale) => {
  const def = catalogSkill(pack, name);
  return (def ? say(def.name, locale) : name).toUpperCase();
};

/**
 * §5.9: the conditions whose entry says something about rolls ("[−] on Speed checks"), as reminders beside the [+]/[−]
 * the player picks. Never applied by themselves: which roll a scope means is the table's call.
 */
export function Reminders({ c }: { c: TCharacter }) {
  const locale = useLocale();
  const held = c.conditions.flatMap((k) => (reminderText(k, locale) ? [{ k, text: reminderText(k, locale) }] : []));
  if (!held.length) return null;
  return (
    <div className="crew-section">
      <span className="label"><Icon id="vit.condition" /><span>{t("roll.reminders")}</span></span>
      <ul className="b-list chip-row">
        {held.map(({ k, text }) => <li key={k.id} className="cond-chip"><span>{k.name.toUpperCase()}</span><small>· {text}</small></li>)}
      </ul>
    </div>
  );
}

const isStat = (k: Key): k is (typeof STATS)[number] => (STATS as readonly string[]).includes(k);
const scoreOf = (c: TCharacter, k: Key) => (isStat(k) ? c.stats[k] : c.saves[k]);
const RESULT_MS = 6000;

export function RollPanel({ c, ask, onClose, onRolled, onLog }: {
  c: TCharacter; ask: Ask; onClose: () => void; onRolled: (rollId: string) => void; onLog: () => void;
}) {
  const locale = useLocale();
  const pack = usePack();
  const [key, setKey] = useState<Key | null>(ask.kind === "check" ? ask.key : null);
  const [skillId, setSkillId] = useState<string | null>(null);
  const [adv, setAdv] = useState(false);
  const [dis, setDis] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [failed, setFailed] = useState<string | null>(null);
  const weapon = ask.kind === "damage" ? c.weapons.find((w) => w.id === ask.weaponId) : undefined;
  // [+] and [−] together cancel each other (§5.3): one die.
  const advantage = adv && !dis ? "adv" : dis && !adv ? "dis" : "none";
  const skill = c.skills.find((s) => s.id === skillId);
  const ready = ask.kind === "damage" ? !!weapon : key !== null;
  // A roll that can't happen any more (its weapon gone, the character down) closes the panel; one on its way still lands.
  const gone = (ask.kind === "damage" && !weapon) || c.status !== "active";
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (gone) close.current();
  }, [gone]);

  // One roll at a time, and none after NO ANSWER: that one may have landed, so the LOG comes first (I-09).
  const roll = async () => {
    if (!ready || sending.current || failed === "TIMEOUT") return;
    sending.current = true;
    setBusy(true);
    setFailed(null);
    const ack = weapon
      ? await send("roll:damage", { characterId: c.id, weaponId: weapon.id, advantage })
      : await send("roll:check", { characterId: c.id, kind: isStat(key!) ? "stat" : "save", key, skillId, advantage });
    sending.current = false;
    setBusy(false);
    if (ack.ok && ack.id) return onRolled(ack.id);
    setFailed(ack.ok ? "TIMEOUT" : ack.code);
  };

  const title = weapon ? t("roll.damageTitle", { name: weapon.name.toUpperCase() }) : key ? t("roll.title", { key: t(`score.${key}`) }) : t("roll.pick");
  const math = key && [
    `${t(`score.${key}`)} ${scoreOf(c, key)}`,
    skill ? ` + ${skillName(skill.name, pack, locale)} ${SKILL_BONUS[skill.tier]}` : ` · ${t("roll.noSkill")}`,
    advantage !== "none" ? ` · ${t(`roll.${advantage}Math`)}` : ""
  ].join("");
  return (
    <Layer labelledBy="rp-h" role="dialog" onClose={onClose}>
      {/* ↵ rolls from the choices too (the design's hint on ROLL). CANCEL, × and CHECK THE LOG keep their own ↵, and with
          nothing to roll yet ↵ presses the focused choice. */}
      <form className="sheet" onSubmit={(e) => (e.preventDefault(), void roll())} onKeyDown={(e) => {
        if (e.key !== "Enter" || e.ctrlKey || e.altKey || e.metaKey || !ready || failed === "TIMEOUT" || (e.target as HTMLElement).closest(".sheet__head, .sheet__foot")) return;
        e.preventDefault();
        void roll();
      }}>
        <header className="sheet__head">
          <h2 className="sheet__title" id="rp-h"><Icon id="roll.dice" /><span>{title}</span></h2>
          <button className="icon-btn" type="button" aria-label={t("roll.close")} onClick={onClose}><Icon id="act.close" /></button>
        </header>
        <div className="sheet__body">
          {!weapon && (
            <>
              <fieldset className="fieldset">
                <legend className="fieldset__legend">{t("roll.what")}</legend>
                <div className="seg seg--wrap" role="group" aria-label={t("roll.whatLabel")}>
                  {[...STATS, ...SAVES].map((k) => (
                    <button key={k} className="seg__opt" type="button" aria-pressed={key === k} autoFocus={k === (ask.kind === "check" && ask.key ? ask.key : "strength")} onClick={() => setKey(k)}>
                      <span>{t(`score.short.${k}`)}</span> {scoreOf(c, k)}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset className="fieldset">
                <legend className="fieldset__legend">{t("roll.skill")}</legend>
                <SkillChips c={c} skillId={skillId} onPick={setSkillId} pack={pack} locale={locale} />
              </fieldset>
            </>
          )}
          <fieldset className="fieldset">
            <legend className="fieldset__legend">{t(weapon ? "roll.advOnly" : "roll.adv")}</legend>
            <div className="adv-row">
              <button className="adv-toggle" type="button" aria-pressed={adv} autoFocus={!!weapon} onClick={() => setAdv((x) => !x)}><Icon id="roll.advantage" />[+]</button>
              <button className="adv-toggle" type="button" aria-pressed={dis} onClick={() => setDis((x) => !x)}><Icon id="roll.disadvantage" />[−]</button>
            </div>
            {adv && dis && <p className="help">{t("roll.cancel")}</p>}
            <p className="help">{t("roll.advHelp")}</p>
          </fieldset>
          <Reminders c={c} />
        </div>
        <footer className="sheet__foot">
          {weapon ? (
            <div className="target-readout">
              <span className="label">{t("crew.damage")}</span>
              <span className="target-readout__value">{weapon.damage.toUpperCase()}</span>
              <span className="target-readout__math">{t(`ops.woundType.${weapon.woundType}`)}</span>
            </div>
          ) : key && (
            <div className="target-readout" aria-live="polite">
              <span className="label">{t("roll.target")}</span>
              <span className="target-readout__value">&lt; {targetOf(scoreOf(c, key), skill?.tier ?? null)}</span>
              <span className="target-readout__math">{math}</span>
            </div>
          )}
          {failed === "TIMEOUT" ? <NoAnswer /> : <FailLine code={failed} />}
          <button className="btn btn--secondary btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span></button>
          {failed === "TIMEOUT" ? (
            <button className="btn btn--secondary btn--compact" type="button" autoFocus onClick={onLog}><Icon id="mod.log" /><span>{t("roll.checkLog")}</span></button>
          ) : (
            // One button through ROLLING…, so the focus stays on it while the roll is on its way (NO CARRIER's pattern).
            <button className="btn btn--primary btn--compact frame" type="submit" disabled={!ready} aria-disabled={busy || undefined} aria-busy={busy || undefined}>
              <Icon id={weapon ? "roll.dice" : "roll.d100"} /><span>{t(busy ? "roll.rolling" : weapon ? "roll.rollDamage" : "roll.rollD100")}</span>
              {!busy && <kbd className="kbd">↵</kbd>}
            </button>
          )}
        </footer>
      </form>
    </Layer>
  );
}

const OUTCOME = { critSuccess: ["crit-success", "roll.crit_success"], success: ["success", "roll.success"], failure: ["failure", "roll.failure"], critFailure: ["crit-failure", "roll.crit_failure"] } as const;

/** The result card: what was rolled, the dice against the target, the outcome and what it changed. 6 s or a tap closes it. */
export function RollResult({ roll: r, c, onClose }: { roll: TRollLog; c: TCharacter; onClose: () => void }) {
  const locale = useLocale();
  const pack = usePack();
  const [opened] = useState(Date.now);
  const now = useNow(true);
  const left = Math.max(0, Math.ceil((opened + RESULT_MS - now) / 1000));
  // The card's 6 s run from its opening, whatever the terminal behind re-renders.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const timer = setTimeout(() => close.current(), RESULT_MS);
    return () => clearTimeout(timer);
  }, []);

  const advMark = r.advantage === "adv" ? " · [+]" : r.advantage === "dis" ? " · [−]" : "";
  const key = r.key ? t(`score.${r.key}`) : "";
  // "INTELLECT · NO SKILL", "INTELLECT + CHEMISTRY · [+]", "FEAR SAVE + SKILL", as the board reads them.
  const withSkill = r.skill ? ` + ${skillName(r.skill.name, pack, locale)}` : r.kind === "stat" ? ` · ${t("roll.noSkill")}` : "";
  const what =
    r.kind === "damage" ? `${t("roll.damageLabel", { name: r.label.toUpperCase() })} · ${r.formula.toUpperCase()}${advMark}`
    : r.kind === "rest" ? `${t("roll.restLabel", { key, n: r.target ?? 0 })}${advMark}`
    : `${r.kind === "save" ? t("ops.roll.save", { key }) : key}${withSkill}${advMark}`;
  const groups = damageGroups(r);
  const woundType = c.weapons.find((w) => w.name === r.label)?.woundType;
  const stressAt20 = r.outcome !== null && !r.stress && (r.outcome === "failure" || r.outcome === "critFailure") && c.stress.current === 20;
  const cls = r.outcome ? ` result--${OUTCOME[r.outcome][0]}` : "";

  return (
    <Layer labelledBy="rs-h" describedBy="rs-out" variant="dim" role="dialog" onClose={onClose}>
      <section className={`result${cls}`}>
        <div className="result__what">
          <h2 className="label" id="rs-h">{what}</h2>
          <button className="icon-btn" type="button" aria-label={t("roll.close")} autoFocus onClick={onClose}><Icon id="act.close" /></button>
        </div>
        {r.kind === "damage" ? (
          <>
            <div className="dmg-rolls">
              {(groups ? groups.groups : [r.dice]).map((dice, i) => {
                const kept = !groups || groups.kept === i;
                return (
                  <div key={i} className={groups && kept ? "dmg-roll dmg-roll--kept" : "dmg-roll"}>
                    {groups && <span className="label">{t(kept ? "roll.groupKept" : "roll.group", { n: i ? "B" : "A" })}</span>}
                    <span className="dmg-roll__dice">{dice.map((d, j) => <span key={j} className={`die die--sm${groups ? (kept ? " die--kept" : " die--dropped") : ""}`}>{d}</span>)}</span>
                    <span className="dmg-roll__total">{groups ? groups.totals[i] : r.total}</span>
                  </div>
                );
              })}
            </div>
            <p className="result__outcome" id="rs-out"><Icon id="act.damage" className="px-icon px-icon--32" /><span>{r.total}{woundType ? ` ${t(`ops.woundType.${woundType}`)}` : ""}</span></p>
            <p className="help">{groups && `${t(`roll.${r.advantage}Kept`)} `}{t("roll.damageHelp")}</p>
          </>
        ) : (
          <>
            <div className="result__dice">
              {r.kept !== null && r.dice.length > 1 ? (
                // The kept die sits by the target, as the table reads it: "23 VS < 52".
                <>
                  {r.dice.filter((_, i) => i !== r.dice.indexOf(r.kept!)).map((d, i) => <span key={i} className="die die--dropped">{d}</span>)}
                  <span className="die die--kept">{r.kept}</span>
                </>
              ) : <span className="die die--landing">{r.total}</span>}
              <span className="result__vs">VS</span>
              <span className="die die--sm">&lt; {r.target}</span>
            </div>
            {r.kept !== null && r.dice.length > 1 && <span className="label">{t(`roll.${r.advantage === "dis" ? "dis" : "adv"}KeptN`, { n: r.kept })}</span>}
            {r.outcome && (
              <p className="result__outcome" id="rs-out"><Icon id={OUTCOME[r.outcome][1]} className="px-icon px-icon--32" /><span>{t(`ops.outcome.${r.outcome}`)}</span></p>
            )}
            {r.stress ? (
              <span className={r.stress < 0 ? "result__stress result__stress--down" : "result__stress"}>
                <Icon id="vit.stress" /><span>{t("roll.stressNow", { d: r.stress > 0 ? `+${r.stress}` : `−${-r.stress}`, n: c.stress.current })}</span>
              </span>
            ) : null}
            {r.outcome === "critSuccess" && <p className="help">{t("roll.critHelp")}</p>}
            {stressAt20 && <p className="help">{t("roll.stressMax")}</p>}
            {r.outcome === "critFailure" && (
              <>
                <div className="result__panic"><Icon id="roll.panic" /><span>{t("roll.panicPending")}</span></div>
                <p className="help">{t("roll.panicHelp")}</p>
              </>
            )}
            {r.kind === "rest" && (r.stress ?? 0) < 0 && <p className="help">{t("roll.restHelp", { min: c.stress.min })}</p>}
          </>
        )}
        <div className="result__timer" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <i key={i} className={i < left ? "is-on" : undefined} />)}</div>
        <p className="help">{t("roll.closes", { s: left })}</p>
      </section>
    </Layer>
  );
}
