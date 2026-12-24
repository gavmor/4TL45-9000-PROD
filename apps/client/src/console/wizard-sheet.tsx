import type { CSSProperties } from "react";
import { type TCharacter, type TRollLog, type TRoomState, SAVES, STATS, loadoutOf } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { useClassName } from "./ops-crew.js";

// W-04-wizard's pieces shared by the steps: a creation roll as the table saw it, and the RUNNING SHEET beside each step.

const i = (n: number) => ({ "--i": n }) as CSSProperties;

/**
 * This character's last creation roll of a key (stats by name, maxHealth, credits, loadout, trinket, patch), while the
 * sheet still holds it: a RESTART empties the sheet, never the LOG, so its old dice must not show again (PRD #77).
 */
export function creationRoll(state: TRoomState, c: TCharacter, key: string): TRollLog | null {
  const held =
    key in c.stats ? Object.values(c.stats).some((v) => v > 0)
    : key in c.saves ? Object.values(c.saves).some((v) => v > 0)
    : key === "maxHealth" ? c.health.max > 0
    : key === "credits" ? c.credits > 0
    : key === "loadout" ? loadoutOf(state, c) === "rolled"
    : key === "trinket" || key === "patch" ? c[key] !== ""
    : true;
  return held ? (state.rolls.findLast((r) => r.characterId === c.id && r.kind === "creation" && r.key === key) ?? null) : null;
}

/** "2d10+25" → "+ 25"; "2d10x10" → "× 10". */
const op = (f: string) => {
  const m = /([+x])(\d+)$/.exec(f);
  return m ? `${m[1] === "x" ? "×" : "+"} ${m[2]}` : "";
};

export function RollLine({ icon, label, formula, roll, start, lg }: { icon: IconId; label: string; formula: string; roll: TRollLog | null; start: number; lg?: boolean }) {
  const die = lg ? "die die--lg" : "die";
  const count = Number(/^(\d+)d/.exec(formula)?.[1] ?? 1);
  return (
    <li className="roll-line">
      <Icon id={icon} />
      <span className="roll-line__name"><span>{label}</span><span className="roll-line__formula">{formula.replace(/x(\d+)$/, " × $1")}</span></span>
      <span className="dice-tray">
        {roll
          ? roll.dice.map((d, k) => <span key={k} className={die} style={i(start + k)}>{d}</span>)
          : Array.from({ length: count }, (_, k) => <span key={k} className={`${die} die--pending`}>?</span>)}
        <span className="dice-op">{op(roll?.formula ?? formula)}</span>
      </span>
      {roll ? <span className="dice-total roll-line__total" style={i(start + roll.dice.length - 1)}>{roll.total}</span> : <span />}
    </li>
  );
}

/** A name the server gave by default (the seat's, or CREW) isn't one the table chose yet, unless step 8 confirmed it. */
// shortcut: a confirmed default name is remembered by this wizard only, so reopened it asks again; a "named" flag on
// the character if that ever matters.
export const unnamed = (c: TCharacter, state: TRoomState) => c.name === (state.seats.find((s) => s.id === c.seatId)?.displayName ?? "CREW");

export function RunningSheet({ c, state, skills, named }: { c: TCharacter; state: TRoomState; skills: string[]; named: boolean }) {
  const className = useClassName();
  const seat = state.seats.find((s) => s.id === c.seatId);
  const dd = (n: number, shown: boolean) => (shown ? <dd>{n}</dd> : <dd className="is-empty">—</dd>);
  const stats = Object.values(c.stats).some((v) => v > 0);
  const saves = Object.values(c.saves).some((v) => v > 0);
  const kit = [c.armor?.name, ...c.weapons.map((w) => w.name), ...c.inventory.map((x) => x.name), c.trinket, c.patch].filter(Boolean);
  const text = (list: string[]) => (list.length ? <p className="sheet-text">{list.join(" · ")}</p> : <p className="sheet-text sheet-text--empty">—</p>);
  return (
    <aside className="wizard__sheet" aria-label={t("wizard.sheet")}>
      <div className="sheet-block">
        <span className="sheet-block__title"><span>{t("wizard.sheet")}</span></span>
        <strong className="stage-title" style={{ fontSize: "var(--fs-2xl)" }}>{unnamed(c, state) && !named ? t("wizard.unnamed") : c.name}</strong>
        <span className="sheet-text">{c.classId ? className(c.classId) : "—"} · {seat ? <><span>{t("crew.seat")}</span> {seat.displayName}</> : <span>{t("crew.unassigned")}</span>}</span>
      </div>
      <div className="sheet-block">
        <span className="sheet-block__title"><span>{t("wizard.step.stats")}</span></span>
        <dl className="sheet-grid">{STATS.map((k) => <div key={k}><dt>{t(`score.short.${k}`)}</dt>{dd(c.stats[k], stats)}</div>)}</dl>
      </div>
      <div className="sheet-block">
        <span className="sheet-block__title"><span>{t("wizard.step.saves")}</span></span>
        <dl className="sheet-grid sheet-grid--3">{SAVES.map((k) => <div key={k}><dt>{t(`score.short.${k}`)}</dt>{dd(c.saves[k], saves)}</div>)}</dl>
      </div>
      <div className="sheet-block">
        <span className="sheet-block__title"><span>{t("crew.vitals")}</span></span>
        <dl className="sheet-grid sheet-grid--3">
          <div><dt>{t("ops.health")}</dt>{dd(c.health.max, c.health.max > 0)}</div>
          <div><dt>{t("ops.wounds")}</dt>{dd(c.wounds.max, c.classId !== "")}</div>
          <div><dt>{t("ops.stress")}</dt>{dd(c.stress.current, c.classId !== "")}</div>
        </dl>
      </div>
      <div className="sheet-block"><span className="sheet-block__title"><span>{t("wizard.step.skills")}</span></span>{text(skills)}</div>
      <div className="sheet-block"><span className="sheet-block__title"><span>{t("wizard.step.kit")}</span></span>{text(kit as string[])}</div>
      <div className="sheet-block">
        <span className="sheet-block__title"><span>{t("wizard.step.credits")}</span></span>
        <dl className="sheet-grid"><div><dt>{t("wizard.cr")}</dt>{dd(c.credits, c.credits > 0)}</div></dl>
      </div>
    </aside>
  );
}
