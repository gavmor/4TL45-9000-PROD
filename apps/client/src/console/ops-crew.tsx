import { useRef, useState } from "react";
import { two } from "../api.js";
import { type TCharacter, type TRoomState, type TSeat, isGone } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { useMenu } from "./console.js";
import { say, usePack } from "./pack.js";
import { reminderText } from "./ops-effects.js";
import { CharacterIcon } from "./avatar.js";

// W-03's crew cards (CRW-04, DMG-04): vitals at a glance and the quick actions on each character in play.

const STRESS_MAX = 20;

export interface Crew {
  character: TCharacter;
  seat: TSeat;
}

/** OPS shows each player seat's live character, or the dead one it last had (W-03 character-dead). */
export function crewOf(state: TRoomState): Crew[] {
  return state.seats
    .filter((s) => s.role === "player")
    .flatMap((seat) => {
      const mine = (state.characters as TCharacter[]).filter((c) => c.seatId === seat.id && c.status !== "creating" && c.status !== "retired");
      const character = mine.find((c) => c.status !== "dead") ?? mine.at(-1);
      return character ? [{ character, seat }] : [];
    });
}


/** "AP 7 · HEALTH 14/14 · WOUNDS 1/3", "DYING · WOUNDS 2/2", "OFFLINE · AP 5": a target's line in the drawers. */
export function targetLine({ character: c, seat }: Crew): string {
  const armor = c.armor && !c.armor.destroyed ? `AP ${c.armor.ap}` : null;
  if (!seat.connected) return [t("room.offline"), armor].filter(Boolean).join(" · ");
  const wounds = c.wounds.current > 0 || c.status === "dying" ? t("ops.woundsOf", { n: c.wounds.current, max: c.wounds.max }) : null;
  if (c.status !== "active") return [t(`ops.status.${c.status}`), wounds].filter(Boolean).join(" · ");
  return [armor, t("ops.healthOf", { n: c.health.current, max: c.health.max }), wounds].filter(Boolean).join(" · ");
}

export function useClassName() {
  const pack = usePack();
  const locale = useLocale();
  return (classId: string) => {
    const cls = pack?.classes.find((x) => x.id === classId);
    return (cls ? say(cls.name, locale) : classId).toUpperCase();
  };
}

const STATUS_ICON: Record<TCharacter["status"], IconId> = {
  creating: "act.edit", active: "roll.success", unconscious: "vit.unconscious", dying: "vit.dying", dead: "vit.dead", retired: "vit.dead"
};
export const StatusWord = ({ status }: { status: TCharacter["status"] }) => (
  <span className={`status-word status-word--${status}`}><Icon id={STATUS_ICON[status]} /><span>{t(`ops.status.${status}`)}</span></span>
);

export type CrewAction = "damage" | "demand" | "panic" | "edit" | "vitals" | "stressUp" | "stressDown" | "recoverHealth" | "recoverWound" | "recoverBleeding";

export function CrewCard({ crew, selected, live, pending, onSelect, onAction }: {
  crew: Crew;
  selected: boolean;
  /** No session: the live actions are off (W-03 lobby). */
  live: boolean;
  /** A hidden death save waits for CHECK VITALS. */
  pending: boolean;
  onSelect: () => void;
  onAction: (a: CrewAction) => void;
}) {
  const { character: c, seat } = crew;
  const className = useClassName();
  const locale = useLocale();
  const gone = isGone(c);
  const off = !live || gone;
  const keyBtn = (action: CrewAction, icon: IconId, key: string, label: string, danger = false) => (
    <button className={danger ? "key-btn key-btn--danger" : "key-btn"} type="button" title={`${label} (${key})`} aria-label={label} aria-keyshortcuts={key} disabled={off} onClick={() => onAction(action)}>
      <Icon id={icon} /><span className="key-btn__key" aria-hidden="true">{key}</span>
    </button>
  );
  return (
    <li className={gone ? "crew-card frame crew-card--dead" : "crew-card frame"} aria-selected={selected} tabIndex={0} onFocus={onSelect} onClick={onSelect}>
      <div className="crew-card__head">
        <CharacterIcon c={c} />
        <h3 className="crew-card__name">{c.name}</h3>
        <span className={seat.connected ? "led led--online" : "led led--offline"}><Icon id="com.led" /><span>{t(seat.connected ? "room.online" : "room.offline")}</span></span>
      </div>
      <div className="crew-card__sub">
        <span>{className(c.classId)}</span><span>· {seat.displayName}</span>
        <StatusWord status={c.status} />
      </div>
      <Vitals c={c} gone={gone} off={off} onAction={onAction} />
      {c.conditions.length > 0 && (
        <ul className="chip-list">{c.conditions.map((x) => <li key={x.id} className="chip chip--condition" title={reminderText(x, locale) || undefined}><Icon id="vit.condition" />{x.name}</li>)}</ul>
      )}
      {pending && (
        <div className="death-save">
          <span className="unknown-die" aria-hidden="true">?</span>
          <span className="death-save__title"><Icon id="vit.dying" /><span>{t("ops.deathSavePending")}</span></span>
          <button className="btn btn--secondary btn--compact" type="button" title={t("ops.checkVitalsHint")} disabled={!live} onClick={() => onAction("vitals")}>
            <Icon id="vit.dying" /><span>{t("ops.checkVitals")}</span><kbd className="kbd">C</kbd>
          </button>
        </div>
      )}
      <div className="crew-card__actions">
        {keyBtn("damage", "act.damage", "D", t("ops.applyDamage"))}
        {keyBtn("demand", "roll.demand", "R", t("ops.demandRoll"))}
        {keyBtn("panic", "roll.panic", "P", t("ops.callPanic"), true)}
        <RecoverMenu c={c} disabled={off} onAction={onAction} />
        <button className="key-btn" type="button" title={`${t("ops.edit")} (E)`} aria-label={t("ops.edit")} aria-keyshortcuts="E" onClick={() => onAction("edit")}>
          <Icon id="act.edit" /><span className="key-btn__key" aria-hidden="true">E</span>
        </button>
      </div>
    </li>
  );
}

function Vitals({ c, gone, off, onAction }: { c: TCharacter; gone: boolean; off: boolean; onAction: (a: CrewAction) => void }) {
  const low = c.health.current <= c.health.max / 3;
  const armorDown = c.armor?.destroyed ?? false;
  return (
    <div className="crew-card__vitals">
      <div className={gone ? "vital vital--offline" : "vital"}>
        <Icon id="vit.health" /><span className="vital__label">{t("ops.health")}</span>
        <span className="vital__value">{c.health.current}<small>/ {c.health.max}</small></span>
        <div className={low ? "gauge gauge--low" : "gauge"} aria-hidden="true">
          {Array.from({ length: c.health.max }, (_, i) => <i key={i} className={i < c.health.current ? "gauge__cell gauge__cell--on" : "gauge__cell"} />)}
        </div>
      </div>
      <div className={c.wounds.current > 0 ? "vital vital--warning" : "vital"}>
        <Icon id="vit.wound" /><span className="vital__label">{t("ops.wounds")}</span>
        <span className="vital__value">
          <span className="pips" aria-hidden="true">{Array.from({ length: c.wounds.max }, (_, i) => <i key={i} className={i < c.wounds.current ? "pip pip--on" : "pip"} />)}</span>
          {c.wounds.current}<small>/ {c.wounds.max}</small>
        </span>
      </div>
      <div className={c.stress.current >= STRESS_MAX / 2 ? "vital vital--warning" : "vital"}>
        <Icon id="vit.stress" /><span className="vital__label">{t("ops.stress")}</span>
        <span className="vital__value">
          <span>{two(c.stress.current)}</span>
          <small><span>{t("ops.min")}</span> <span>{c.stress.min}</span></small>
          <span className="vital__steppers">
            <button className="key-btn key-btn--sm" type="button" aria-label={t("ops.stressDown")} title={`${t("ops.stressDown")} (−)`} aria-keyshortcuts="-" disabled={off || c.stress.current <= c.stress.min} onClick={() => onAction("stressDown")}>
              <Icon id="act.decrease" /><span className="key-btn__key" aria-hidden="true">−</span>
            </button>
            <button className="key-btn key-btn--sm" type="button" aria-label={t("ops.stressUp")} title={`${t("ops.stressUp")} (=)`} aria-keyshortcuts="=" disabled={off} onClick={() => onAction("stressUp")}>
              <Icon id="act.increase" /><span className="key-btn__key" aria-hidden="true">+</span>
            </button>
          </span>
        </span>
      </div>
      <div className={armorDown ? "vital vital--warning" : "vital"}>
        <Icon id={armorDown ? "vit.armor_destroyed" : "vit.armor"} /><span className="vital__label">{t("ops.armor")}</span>
        <span className="vital__value">{!c.armor ? "—" : armorDown ? t("ops.destroyed") : `AP ${c.armor.ap}`}</span>
      </div>
      {c.bleeding > 0 && (
        <div className="vital vital--warning">
          <Icon id="vit.bleeding" /><span className="vital__label">{t("ops.bleeding")}</span><span className="vital__value">{c.bleeding}</span>
        </div>
      )}
      {/* A wound's "death save in N rounds": ADVANCE ROUND counts it down, then the hidden save rolls (§5.11). */}
      {c.deathSaveIn != null && (
        <div className="vital vital--warning">
          <Icon id="vit.dying" /><span className="vital__label">{t("ops.deathSaveRounds")}</span><span className="vital__value">{c.deathSaveIn}</span>
        </div>
      )}
    </div>
  );
}

/**
 * RECOVER (DMG-06): Health to full, one Wound off, or the bleeding stopped. The design has the key, not the choice;
 * a menu is the smallest way to offer the three.
 */
function RecoverMenu({ c, disabled, onAction }: { c: TCharacter; disabled: boolean; onAction: (a: CrewAction) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useMenu(open, setOpen, box);
  // A menu item that can't act stays focusable (WAI-ARIA): "disabled" would leave the arrows nowhere to land.
  const item = (action: CrewAction, label: string, off: boolean) => (
    <li role="none">
      <button className="menu__item" role="menuitem" type="button" aria-disabled={off || undefined} style={off ? { opacity: 0.45, cursor: "not-allowed" } : undefined}
        onClick={() => {
          if (off) return;
          setOpen(false);
          onAction(action);
        }}><span>{label}</span></button>
    </li>
  );
  return (
    <span ref={box} className="recover" style={{ position: "relative", display: "inline-flex" }}>
      <button className="key-btn" type="button" title={`${t("ops.recover")} (V)`} aria-label={t("ops.recover")} aria-keyshortcuts="V" aria-haspopup="true" aria-expanded={open} disabled={disabled} data-recover={c.id} onClick={() => setOpen((o) => !o)}>
        <Icon id="item.medkit" /><span className="key-btn__key" aria-hidden="true">V</span>
      </button>
      <ul className="menu" role="menu" hidden={!open} aria-label={t("ops.recover")}>
        {item("recoverHealth", t("ops.recoverHealth"), c.health.current >= c.health.max)}
        {item("recoverWound", t("ops.recoverWound"), c.wounds.current === 0)}
        {item("recoverBleeding", t("ops.recoverBleeding"), c.bleeding === 0)}
      </ul>
    </span>
  );
}
