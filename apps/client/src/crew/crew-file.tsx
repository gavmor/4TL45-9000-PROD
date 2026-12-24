import { useEffect, useRef, useState, type CSSProperties } from "react";
import { isGone, LIMITS, SKILL_BONUS, type TCharacter, type TRoomState } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { FailLine } from "../console/frame.js";
import { send, useIntent } from "../console/live.js";
import { packWord, usePack } from "../console/pack.js";
import { ITEM_ICONS } from "../console/crew-tables.js";
import { OverrideTag } from "../console/crew-editor.js";
import { reminderText } from "../console/ops-effects.js";
import { crewOf, useClassName } from "../console/ops-crew.js";
import { CharacterIcon } from "../console/avatar.js";
import { AvatarSheet } from "./avatar.js";
import { EditTrackables } from "./edit.js";
import { EditSkills } from "./skills.js";
import { RecoverPanel } from "./recover.js";
import { SelfDamage } from "./self-damage.js";
import { type Ask, type Key, skillName } from "./roll.js";

// C-03 · the CREW program (F1; CRW-04, CRW-05; design docs/design/v2/crew/pages/C-03.html): the character's file, its
// rolls and weapons, the personal notes, and the rest of the crew as the server shows them (public fields only). What
// the Warden put on it off the book carries the WARDEN OVERRIDE badge, with the Warden's traits (CRW-11).

const STATS = ["strength", "speed", "intellect", "combat"] as const;
const SAVES = ["sanity", "fear", "body"] as const;
const NOTES_SAVE_MS = 1000;

/** Credits as the table says them, never rounded (they are spent): 1200 → 1.2KCR, 1250 → 1.25KCR, 950 → 950CR. */
export const credits = (n: number) => (n >= 1000 ? `${n / 1000}KCR` : `${n}CR`);

/** A status worth a word (the vitals strip, the roster): amber while down, grey once gone; nothing while in play. */
export function CrewStatus({ status }: { status: TCharacter["status"] }) {
  const tone = status === "unconscious" || status === "dying" ? "warning" : status === "dead" || status === "retired" ? "offline" : null;
  return tone && (
    <span className={`status-word status-word--${tone}`}><Icon id={`vit.${status === "retired" ? "dead" : status}` as IconId} /><span>{t(`ops.status.${status}`)}</span></span>
  );
}

const LockMark = () => (
  <span className="lock-mark" title={t("file.lockedBy")}><Icon id="act.lock" /><span className="visually-hidden">{t("file.lockedBy")}</span></span>
);

function Cells({ on, n, cls }: { on: number; n: number; cls: string }) {
  return (
    <div className={`cells ${cls}`} style={{ "--n": n } as CSSProperties} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => <i key={i} className={i < on ? "cells__cell cells__cell--on" : "cells__cell"} />)}
    </div>
  );
}


export function CrewFile({ state, seatId, me, callsign, onRoll, onRolled }: {
  state: TRoomState; seatId: string; me: TCharacter | undefined; callsign: string; onRoll: (ask: Ask) => void; onRolled: (rollId: string) => void;
}) {
  useLocale();
  if (!me || me.status === "creating") {
    const creating = me?.status === "creating";
    return (
      <div className="empty">
        <h3 className="empty__title">{t(creating ? "file.creating" : "file.none")}</h3>
        <p className="empty__text">{t(creating ? "file.creatingText" : "access.noCharacter")}</p>
        <a className="btn btn--primary frame" href="/crew/character"><span>{t(creating ? "file.continue" : "file.newCharacter")}</span></a>
      </div>
    );
  }
  // Keyed by the character: another one taking the seat starts afresh, never inside the last one's open editor.
  return <File key={me.id} state={state} seatId={seatId} c={me} callsign={callsign} onRoll={onRoll} onRolled={onRolled} />;
}

function File({ state, seatId, c, callsign, onRoll, onRolled }: {
  state: TRoomState; seatId: string; c: TCharacter; callsign: string; onRoll: (ask: Ask) => void; onRolled: (rollId: string) => void;
}) {
  const locale = useLocale();
  const pack = usePack();
  const word = packWord(pack, locale);
  const className = useClassName();
  const locked = state.room.settings.sheetLock;
  const canRoll = c.status === "active";
  const { error: problem, run: act } = useIntent();
  const [avatar, setAvatar] = useState(false);
  const resting = useRef(false);
  // RECOVER (C-03-recover): the player's own, while the character lives.
  const [recovering, setRecovering] = useState(false);
  // EDIT TRACKABLES (C-03-edit): what play changes on the sheet, while the character lives.
  const [editing, setEditing] = useState(false);
  // EDIT SKILLS (PRD #85): the pack's tree, while SHEET LOCK is off and the character lives.
  const [skilling, setSkilling] = useState(false);
  // APPLY DAMAGE TO MYSELF (C-03-damage), while the Warden allows it (room setting selfDamage). Turned off while open,
  // it closes, and stays closed when the setting comes back.
  const [hurting, setHurting] = useState(false);
  const selfDamage = state.room.settings.selfDamage;
  // PAN-07: a panic check this player asked for, waiting in the Warden's queue (the one prompt a player sees).
  const requested = state.prompts.some((p) => p.kind === "panicRequest" && p.characterId === c.id);
  useEffect(() => {
    if (!selfDamage) setHurting(false);
  }, [selfDamage]);
  // The Rest Save has nothing to choose (a player's own rolls straight, ROL-05): it rolls, then shows its card. A second
  // tap while it is on its way would be a second save.
  const rest = async () => {
    if (resting.current) return;
    resting.current = true;
    const ack = await act("roll:rest", { characterId: c.id });
    resting.current = false;
    if (ack.ok && ack.id) onRolled(ack.id);
  };

  const tile = (k: Key) => {
    const n = STATS.includes(k as (typeof STATS)[number]) ? c.stats[k as (typeof STATS)[number]] : c.saves[k as (typeof SAVES)[number]];
    const marked = c.overrides?.includes(k);
    return (
      <button key={k} className="stat-tile" type="button" disabled={!canRoll} aria-label={[t("file.rollOf", { key: t(`score.${k}`), n }), marked && t("crew.override")].filter(Boolean).join(" · ")} onClick={() => onRoll({ kind: "check", key: k })}>
        <span className="stat-tile__label">
          <Icon id={`${STATS.includes(k as (typeof STATS)[number]) ? "stat" : "save"}.${k}` as IconId} /><span>{t(`score.${k}`)}</span>{locked && <LockMark />}{marked && <OverrideTag />}
        </span>
        <span className="stat-tile__value">{n}</span>
        <span className="stat-tile__roll"><Icon id="roll.dice" /><span>{t("file.roll")}</span></span>
      </button>
    );
  };

  return (
    <div className="crew-file">
      <div className="crew-id">
        {/* PRD #77: the avatar, the player's to change: a tap opens the picker. */}
        <button className="crew-id__icon" type="button" aria-label={t("avatar.change")} style={{ background: "none", color: "inherit", padding: 0, cursor: "pointer" }} onClick={() => setAvatar(true)}><CharacterIcon c={c} big /></button>
        <h3 className="crew-id__name">{c.name}</h3>
        <span className="crew-id__meta">
          {c.pronouns && <span>{c.pronouns.toUpperCase()}</span>}
          {c.classId && <span>{className(c.classId)}</span>}
          <span>{t("file.callsign", { name: callsign })}</span>
        </span>
      </div>
      {locked && <div className="locked-note"><Icon id="act.lock" /><span>{t("file.lockNote")}</span></div>}
      {c.status === "unconscious" && (
        <div className="notice notice--warning" role="status">
          <Icon id="vit.unconscious" />
          <div className="notice__body"><span className="notice__title">{t("ops.status.unconscious")}</span><span className="notice__text">{t("file.unconsciousText")}</span></div>
        </div>
      )}
      {isGone(c) && (
        <div className="diegetic-error diegetic-error--offline" role="status">
          <span className="diegetic-error__code"><Icon id="vit.dead" /><span>{t(`file.${c.status}`, { name: c.name })}</span></span>
          <p className="help">{t("file.goneText")}</p>
          <a className="btn btn--primary frame" href="/crew/character"><span>{t("file.newCharacter")}</span></a>
        </div>
      )}

      <section className="crew-section" aria-labelledby="st-h">
        <div className="crew-section__head"><h3 className="crew-section__title" id="st-h"><span>{t("file.stats")}</span></h3><span className="label">{t("file.tapToRoll")}</span></div>
        <div className="stat-grid">{STATS.map(tile)}</div>
      </section>
      <section className="crew-section" aria-labelledby="sv-h">
        <div className="crew-section__head"><h3 className="crew-section__title" id="sv-h"><span>{t("file.saves")}</span></h3></div>
        <div className="stat-grid stat-grid--saves">{SAVES.map(tile)}</div>
      </section>
      <div className="action-grid">
        <button className="btn btn--secondary btn--compact" type="button" disabled={!canRoll} onClick={() => void rest()}>
          <Icon id="roll.rest" /><span>{t("ops.restSave")}</span>
        </button>
        <button className="btn btn--secondary btn--compact" type="button" data-action="request-panic" disabled={!canRoll || requested} onClick={() => void act("panic:request", { characterId: c.id })}>
          <Icon id="roll.panic" /><span>{t(requested ? "file.panicRequested" : "file.requestPanic")}</span>
        </button>
        <button className="btn btn--secondary btn--compact" type="button" disabled={isGone(c)} onClick={() => setRecovering(true)}>
          <Icon id="vit.health" /><span>{t("file.recover")}</span>
        </button>
        {state.room.settings.selfDamage && (
          <button className="btn btn--danger btn--compact" type="button" disabled={isGone(c)} onClick={() => setHurting(true)}>
            <Icon id="act.damage" /><span>{t("file.selfDamage")}</span>
          </button>
        )}
        <button className="btn btn--ghost btn--compact" type="button" disabled={isGone(c)} onClick={() => setEditing(true)}>
          <Icon id="act.edit" /><span>{t("file.editTrackables")}</span>
        </button>
      </div>
      <FailLine code={problem} />
      {recovering && <RecoverPanel c={c} onClose={() => setRecovering(false)} />}
      {editing && <EditTrackables c={c} locked={locked} onClose={() => setEditing(false)} />}
      {skilling && !locked && pack && <EditSkills c={c} pack={pack} onClose={() => setSkilling(false)} />}
      {avatar && <AvatarSheet c={c} onClose={() => setAvatar(false)} />}
      {hurting && selfDamage && <SelfDamage c={c} state={state} onClose={() => setHurting(false)} />}

      <section className="crew-section" aria-labelledby="wp-h">
        <div className="crew-section__head"><h3 className="crew-section__title" id="wp-h"><span>{t("crew.weapons")}</span></h3><span className="label">{c.weapons.length} / 12</span></div>
        <div className="b-list">
          {c.weapons.map((w) => <Weapon key={w.id} w={w} word={word} locked={locked} canAct={canRoll}
            onFire={() => void act("weapon:fire", { characterId: c.id, weaponId: w.id })}
            onReload={() => void act("weapon:reload", { characterId: c.id, weaponId: w.id })}
            onDamage={() => onRoll({ kind: "damage", weaponId: w.id })} />)}
        </div>
      </section>
      <section className="crew-section" aria-labelledby="sk-h">
        <div className="crew-section__head"><h3 className="crew-section__title" id="sk-h"><span>{t("crew.skills")}</span>{locked && <LockMark />}</h3>
          {!locked && !isGone(c) && !!pack?.skills.length && <button className="btn btn--sm btn--ghost" type="button" onClick={() => setSkilling(true)}><Icon id="act.edit" /><span>{t("file.editSkills")}</span></button>}
        </div>
        <ul className="b-list skill-rows">
          {c.skills.map((s) => <li key={s.id} className="skill-tag"><span>{skillName(s.name, pack, locale)}</span><strong>+{SKILL_BONUS[s.tier]}</strong>{s.override && <OverrideTag />}</li>)}
        </ul>
        {/* CRW-09: the Warden keeps it; the player reads it here. */}
        {c.training && (
          <p className="field__hint" data-field="training"><Icon id="sys.clock" /> {[t("crew.training"), c.training.skill, c.training.left && `${t("crew.trainingLeft")} ${c.training.left}`].filter(Boolean).join(" · ")}</p>
        )}
      </section>
      {c.traits && c.traits.length > 0 && (
        <section className="crew-section" aria-labelledby="tr-h">
          <div className="crew-section__head"><h3 className="crew-section__title" id="tr-h"><Icon id="sys.warden" /><span>{t("crew.traits")}</span></h3><OverrideTag /></div>
          <div className="b-list">
            {c.traits.map((x) => (
              <article key={x.id} className="weapon">
                <div className="weapon__head"><Icon id="sys.warden" /><h4 className="weapon__name">{x.name.toUpperCase()}</h4></div>
                <dl className="weapon__specs">
                  {x.effect && <div><dt>{t("file.traitEffect")}</dt><dd>{x.effect}</dd></div>}
                  {x.cost && <div><dt>{t("crew.traitCost")}</dt><dd>{x.cost}</dd></div>}
                  {x.uses !== null && <div><dt>{t("file.traitUses")}</dt><dd>{t("file.traitLeft", { n: x.uses - x.used, of: x.uses })}</dd></div>}
                  {x.description && <div><dt>{t("crew.traitDescription")}</dt><dd>{x.description}</dd></div>}
                  {x.backstory && <div><dt>{t("crew.traitBackstory")}</dt><dd>{x.backstory}</dd></div>}
                </dl>
              </article>
            ))}
          </div>
        </section>
      )}
      <section className="crew-section" aria-labelledby="ar-h">
        <div className="crew-section__head"><h3 className="crew-section__title" id="ar-h"><Icon id="vit.armor" /><span>{t("file.armor")}</span>{locked && <LockMark />}</h3>{c.armor?.override && <OverrideTag />}</div>
        <div className="kv-grid">
          <div className="kv"><span className="label">{t("crew.name")}</span><span className="kv__value">{c.armor ? word(c.armor.name).toUpperCase() || "—" : "—"}</span></div>
          <div className="kv">
            <span className="label">{t("crew.ap")} · {t("crew.dr")}</span>
            <span className="kv__value">{!c.armor ? "—" : c.armor.destroyed ? t("ops.destroyed") : `${c.armor.ap} ${t("crew.ap")} · ${c.armor.dr} ${t("crew.dr")}`}</span>
          </div>
        </div>
      </section>
      <section className="crew-section" aria-labelledby="in-h">
        <div className="crew-section__head"><h3 className="crew-section__title" id="in-h"><span>{t("crew.inventory")}</span></h3><span className="label">{c.inventory.length} / 60</span></div>
        <ul className="b-list item-list">
          {c.inventory.map((it) => (
            <li key={it.id} className="item-row">
              <Icon id={(ITEM_ICONS as string[]).includes(it.icon ?? "") ? (it.icon as IconId) : "item.crate"} />
              <span className="item-row__name"><span>{word(it.name).toUpperCase()}{it.override && <> <OverrideTag /></>}</span>{it.notes && <span className="item-row__note">{word(it.notes).toUpperCase()}</span>}</span>
              <span className="item-row__qty">×{it.qty}</span>
            </li>
          ))}
        </ul>
      </section>
      <div className="kv-grid">
        <div className="kv"><span className="label"><span>{t("crew.credits")}</span></span><span className="kv__value">{credits(c.credits)}</span></div>
        <div className="kv"><span className="label"><span>{t("crew.highScore")}</span></span><span className="kv__value">{c.highScore}</span></div>
        <div className="kv"><span className="label"><Icon id="item.trinket" /><span>{t("crew.trinket")}</span></span><span className="kv__value">{word(c.trinket).toUpperCase() || "—"}</span></div>
        <div className="kv"><span className="label"><Icon id="item.patch" /><span>{t("crew.patch")}</span></span><span className="kv__value">{word(c.patch).toUpperCase() || "—"}</span></div>
      </div>
      {c.conditions.length > 0 && (
        <section className="crew-section" aria-labelledby="co-h">
          <div className="crew-section__head"><h3 className="crew-section__title" id="co-h"><span>{t("crew.conditions")}</span></h3></div>
          <ul className="b-list chip-row">
            {c.conditions.map((x) => <li key={x.id} className="cond-chip"><Icon id="vit.condition" /><span>{word(x.name).toUpperCase()}</span><small>· {[t(`file.source.${x.source}`), reminderText(x, locale)].filter(Boolean).join(" · ")}</small></li>)}
          </ul>
        </section>
      )}
      <Notes key={c.id} c={c} />
      <Roster state={state} seatId={seatId} canAct={canRoll} />
    </div>
  );
}

type TWeapon = TCharacter["weapons"][number];

function Weapon({ w, word, locked, canAct, onFire, onReload, onDamage }: {
  w: TWeapon; word: (s: string) => string; locked: boolean; canAct: boolean; onFire: () => void; onReload: () => void; onDamage: () => void;
}) {
  const melee = w.shots === null;
  return (
    <article className="weapon">
      <div className="weapon__head"><Icon id={melee ? "item.knife" : "item.pistol"} /><h4 className="weapon__name">{word(w.name).toUpperCase()}</h4>{locked && <LockMark />}{w.override && <OverrideTag />}</div>
      <dl className="weapon__specs">
        <div><dt>{t("file.dmg")}</dt><dd>{w.damage.toUpperCase()} · {t(`ops.woundType.${w.woundType}`)}</dd></div>
        {w.range && <div><dt>{t("crew.range")}</dt><dd>{t(`crew.rangeBand.${w.range}`)}</dd></div>}
        {w.notes && <div><dt>{t("file.note")}</dt><dd>{word(w.notes).toUpperCase()}</dd></div>}
      </dl>
      {!melee && (
        <div className="ammo">
          <span className="label">{t("file.shots")}</span>
          <span className="readout">{w.shots}{w.capacity !== null && ` / ${w.capacity}`}</span>
          {w.capacity !== null && <Cells on={w.shots ?? 0} n={w.capacity} cls="cells--sm" />}
          <span className="label">{t(w.spareMags === 1 ? "file.spare" : "file.spares", { n: w.spareMags })}</span>
        </div>
      )}
      <div className="weapon__actions">
        <button className="btn btn--primary btn--compact" type="button" disabled={!canAct || w.shots === 0} onClick={onFire}>
          <Icon id="act.fire" /><span>{t(melee ? "file.use" : "file.fire")}</span>
        </button>
        {w.capacity !== null && (
          <button className="btn btn--secondary btn--compact" type="button" disabled={!canAct || w.spareMags === 0 || w.shots === w.capacity} onClick={onReload}>
            <Icon id="act.reload" /><span>{t("file.reload")}</span>
          </button>
        )}
        <button className="btn btn--secondary btn--compact" type="button" disabled={!canAct} onClick={onDamage}><Icon id="roll.dice" /><span>{t("file.rollDamage")}</span></button>
      </div>
    </article>
  );
}

/** The personal notes, a trackable (CRW-03): saved a second after typing stops, and on leaving the field. */
function Notes({ c }: { c: TCharacter }) {
  const [draft, setDraft] = useState(c.notes);
  // Typed and not sent yet, and saves on their way: an echo of an older save must not replace newer text (as on W-08).
  const st = useRef({ dirty: false, pending: 0 });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // What play or the Warden changed shows, unless this phone has text of its own unsent or on its way.
  useEffect(() => {
    if (!st.current.dirty && st.current.pending === 0) setDraft(c.notes);
  }, [c.notes]);
  const save = (text: string) => {
    clearTimeout(timer.current);
    const s = st.current;
    if (!s.dirty) return;
    s.dirty = false;
    if (text === c.notes) return;
    s.pending += 1;
    void send("character:update", { characterId: c.id, patch: { notes: text } }).then((ack) => {
      s.pending -= 1;
      // Refused or unanswered: still unsent, so the next pause or blur sends it again (the whole text).
      if (!ack.ok) s.dirty = true;
    });
  };
  return (
    <section className="crew-section" aria-labelledby="nt-h">
      <div className="crew-section__head"><h3 className="crew-section__title" id="nt-h"><span>{t("file.notes")}</span></h3><span className="char-count">{draft.length} / {LIMITS.sheet.notes}</span></div>
      <textarea className="input input--area notes-area" maxLength={LIMITS.sheet.notes} aria-labelledby="nt-h" value={draft}
        onChange={(e) => {
          const text = e.target.value;
          st.current.dirty = true;
          setDraft(text);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => save(text), NOTES_SAVE_MS);
        }}
        onBlur={() => save(draft)} />
    </section>
  );
}

/**
 * The rest of the crew, public fields only (CRW-05: the server sends nothing else): the other seats' characters as OPS
 * lists them, the live one or the dead one it last had. A character with no player (unassigned, or waiting to be
 * claimed) isn't crew. A crewmate in play can check on a dying one.
 */
function Roster({ state, seatId, canAct }: { state: TRoomState; seatId: string; canAct: boolean }) {
  const className = useClassName();
  const { error: problem, run } = useIntent();
  const mates = crewOf(state).filter((x) => x.seat.id !== seatId);
  if (mates.length === 0) return null;
  const check = (id: string) => run("vitals:check", { characterId: id });
  return (
    <section className="crew-section" aria-labelledby="ro-h">
      <div className="crew-section__head"><h3 className="crew-section__title" id="ro-h"><Icon id="com.crew_online" /><span>{t("file.roster")}</span></h3><span className="label">{t("file.publicOnly")}</span></div>
      <FailLine code={problem} />
      <ul className="b-list roster">
        {mates.map(({ character: m, seat }) => {
          const dying = m.status === "dying";
          const checked = state.deathSaves.some((d) => d.characterId === m.id);
          return (
            <li key={m.id} className={dying ? "mate mate--dying" : "mate"}>
              <CharacterIcon c={m} big />
              <span className="mate__name">
                <span>{m.name}</span>
                <span className="mate__meta">{[m.classId && className(m.classId), m.pronouns.toUpperCase(), seat.displayName].filter(Boolean).join(" · ")}</span>
              </span>
              <span><CrewStatus status={m.status} /></span>
              <span className="mate__vitals">
                <span><Icon id="vit.health" /><span>{m.health.current}/{m.health.max}</span></span>
                <Cells on={m.health.current} n={m.health.max} cls="cells--health" />
                <span><Icon id="vit.wound" />{m.wounds.current}/{m.wounds.max}</span>
                <span><Icon id="vit.stress" />{m.stress.current}</span>
                {m.armor && (m.armor.destroyed
                  ? <span><Icon id="vit.armor_destroyed" /><span>{t("ops.destroyed")}</span></span>
                  : <span><Icon id="vit.armor" />{m.armor.ap} {t("crew.ap")}</span>)}
                <span><Icon id="vit.high_score" />{m.highScore}</span>
              </span>
              {dying && !checked && (
                <button className="btn btn--secondary btn--compact" type="button" disabled={!canAct} onClick={() => void check(m.id)}><Icon id="vit.no_signal" /><span>{t("file.checkVitals")}</span></button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
