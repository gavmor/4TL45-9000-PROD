import { useRef, useState, type ReactNode } from "react";
import { LIMITS, type TCharacter, type TRoomState, type TTrait } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { useMenu } from "./console.js";
import { FieldError, LockMark, NumInput, OverrideTag, catalogSkill, type Problems } from "./crew-editor.js";
import { TraitDialog } from "./crew-dialogs.js";
import { usePack } from "./pack.js";
import { SkillInput, useSkillNames } from "./wizard-skills.js";

// W-04's tables: skills, the Warden's traits, weapons (full width), inventory and conditions. Rows are the sheet's own;
// a new row gets a local id the server keeps. A row the Warden marked (CRW-11) carries its badge, which takes the mark off.

const TIERS = ["trained", "expert", "master"] as const;
const TYPES = ["blunt", "bleeding", "gunshot", "fire", "gore"] as const;
const RANGES = ["adjacent", "close", "long", "extreme"] as const;
export const ITEM_ICONS: IconId[] = [
  "item.armor_vest", "item.crate", "item.credits", "item.flashlight", "item.grenade", "item.keycard", "item.knife", "item.magazine",
  "item.medkit", "item.motion_tracker", "item.patch", "item.pistol", "item.rifle", "item.stim", "item.trinket"
];
export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function Section({ id, icon, title, count, lockOn, marked, onAdd, addOff, full, children }: {
  id: string; icon?: IconId; title: string; count?: string; lockOn?: boolean; marked?: boolean; onAdd: () => void; addOff?: boolean; full?: boolean; children: ReactNode;
}) {
  return (
    <section className={full ? "editor-section editor-section--full" : "editor-section"} aria-labelledby={id}>
      <h3 className="editor-section__title" id={id}>
        {icon && <Icon id={icon} />}<span>{title}</span>{lockOn && <LockMark />}{marked && <OverrideTag />}
        {count && <span className="char-count">{count}</span>}
        <button className="btn btn--ghost btn--sm" type="button" disabled={addOff} onClick={onAdd}><Icon id="act.add" /><span>{t("room.addButton")}</span></button>
      </h3>
      {children}
    </section>
  );
}

const RemoveCell = ({ what, onRemove }: { what: string; onRemove: () => void }) => (
  <td><button className="icon-btn icon-btn--ghost" type="button" aria-label={t("room.remove", { text: what || "—" })} onClick={onRemove}><Icon id="act.close" /></button></td>
);

/** Row `i`'s badge, if the Warden marked it: clearing it hands back the rows with that mark off. */
function rowMark<T extends { name: string; override?: boolean }>(rows: T[], i: number, onUnmark: (rows: T[]) => void) {
  const x = rows[i]!;
  return x.override ? <OverrideTag what={x.name} onClear={() => onUnmark(rows.map((y, j) => (j === i ? { ...y, override: undefined } : y)))} /> : null;
}

export function SkillsTable({ skills, state, problems, locked, onChange, onUnmark }: {
  skills: TCharacter["skills"]; state: TRoomState; problems: Problems; locked: boolean; onChange: (s: TCharacter["skills"]) => void; onUnmark: (s: TCharacter["skills"]) => void;
}) {
  const pack = usePack();
  const set = (i: number, k: Partial<TCharacter["skills"][number]>) => onChange(skills.map((x, j) => (j === i ? { ...x, ...k } : x)));
  const catalog = pack?.skills ?? [];
  const names = useSkillNames(state);
  return (
    <Section id="s-sk" title={t("crew.skills")} lockOn={locked} addOff={skills.length >= LIMITS.sheet.skills} onAdd={() => onChange([...skills, { id: newId(), name: "", tier: "trained", packRef: null }])}>
      <table className="editor-table">
        <thead><tr><th>{t("crew.skill")}</th><th>{t("crew.tier")}</th><th><span className="visually-hidden">{t("crew.removeCol")}</span></th></tr></thead>
        <tbody>
          {skills.map((k, i) => {
            const error = problems[`skill.${i}`];
            // The Warden may add a skill of their own; the catalog's are checked for their tier.
            const own = catalog.length > 0 && k.name.trim() !== "" && !catalogSkill(pack, k.name);
            return (
              <tr key={k.id} className={error ? "field--invalid" : undefined}>
                <td>
                  <SkillInput aria-label={t("crew.skill")} value={k.name} names={names} roomId={state.room.id} maxLength={40} aria-invalid={!!error} onChange={(name) => {
                    // A catalog skill comes at its own tier.
                    const def = catalogSkill(pack, name);
                    set(i, { name, ...(def && { tier: def.tier }) });
                  }} />
                  {error ? <FieldError text={error} /> : own ? <span className="field__hint">{t("crew.ownSkill")}</span> : null}
                  {rowMark(skills, i, onUnmark)}
                </td>
                <td>
                  <select className="input select" aria-label={t("crew.tier")} value={k.tier} onChange={(e) => set(i, { tier: e.target.value as (typeof TIERS)[number] })}>
                    {TIERS.map((x) => <option key={x} value={x}>{t(`crew.tier.${x}`)}</option>)}
                  </select>
                </td>
                <RemoveCell what={k.name} onRemove={() => onChange(skills.filter((_, j) => j !== i))} />
              </tr>
            );
          })}
        </tbody>
      </table>
    </Section>
  );
}

/** Shots and magazine size: a melee weapon has neither (empty). */
function OptNum({ label, value, onChange }: { label: string; value: number | null; onChange: (n: number | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input className="input input--num" aria-label={label} inputMode="numeric" placeholder="—" value={draft ?? (value === null ? "" : String(value))}
      onChange={(e) => {
        const text = e.target.value.replace(/[^\d]/g, "");
        setDraft(text);
        onChange(text === "" ? null : Math.min(999, Number(text)));
      }}
      onBlur={() => setDraft(null)} />
  );
}

export function WeaponsTable({ weapons, problems, locked, onChange, onUnmark }: {
  weapons: TCharacter["weapons"]; problems: Problems; locked: boolean; onChange: (w: TCharacter["weapons"]) => void; onUnmark: (w: TCharacter["weapons"]) => void;
}) {
  const set = (i: number, w: Partial<TCharacter["weapons"][number]>) => onChange(weapons.map((x, j) => (j === i ? { ...x, ...w } : x)));
  const fresh = { name: "", damage: "1d10", woundType: "gunshot" as const, antiArmor: false, shots: null, capacity: null, spareMags: 0, range: null, notes: "" };
  return (
    <Section id="s-wp" icon="item.pistol" title={t("crew.weapons")} lockOn={locked} full addOff={weapons.length >= LIMITS.sheet.weapons} onAdd={() => onChange([...weapons, { id: newId(), ...fresh }])}>
      <div className="editor-table__wrap">
        <table className="editor-table" style={{ minWidth: 760 }}>
          <thead>
            <tr>
              <th>{t("crew.name")}</th><th>{t("crew.damage")}</th><th>{t("crew.wound")}</th><th>{t("ops.dmg.antiArmor")}</th>
              <th>{t("crew.shotsMag")}</th><th>{t("crew.spare")}</th><th>{t("crew.range")}</th><th>{t("crew.notes")}</th>
              <th><span className="visually-hidden">{t("crew.removeCol")}</span></th>
            </tr>
          </thead>
          <tbody>
            {weapons.map((w, i) => {
              const error = problems[`weapon.${i}`];
              return (
                <tr key={w.id} className={error ? "field--invalid" : undefined}>
                  <td><input className="input" aria-label={t("crew.weapon")} value={w.name} maxLength={40} aria-invalid={!!error} onChange={(e) => set(i, { name: e.target.value })} />{error && <FieldError text={error} />}{rowMark(weapons, i, onUnmark)}</td>
                  <td><input className="input" aria-label={t("crew.damage")} value={w.damage} maxLength={20} style={{ width: "6em" }} onChange={(e) => set(i, { damage: e.target.value.trim() })} /></td>
                  <td>
                    <select className="input select" aria-label={t("crew.woundType")} value={w.woundType} onChange={(e) => set(i, { woundType: e.target.value as (typeof TYPES)[number] })}>
                      {TYPES.map((x) => <option key={x} value={x}>{t(`ops.woundType.${x}`)}</option>)}
                    </select>
                  </td>
                  <td><input className="check" type="checkbox" aria-label={t("ops.dmg.antiArmor")} checked={w.antiArmor} onChange={(e) => set(i, { antiArmor: e.target.checked })} /></td>
                  <td>
                    <div className="pair" style={{ width: "7.5em" }}>
                      <OptNum label={t("crew.shots")} value={w.shots} onChange={(shots) => set(i, { shots })} />
                      <span className="pair__sep">/</span>
                      <OptNum label={t("crew.magazine")} value={w.capacity} onChange={(capacity) => set(i, { capacity })} />
                    </div>
                  </td>
                  <td><NumInput label={t("crew.spare")} value={w.spareMags} max={99} style={{ width: "3.5em" }} onChange={(spareMags) => set(i, { spareMags })} /></td>
                  <td>
                    <select className="input select" aria-label={t("crew.range")} value={w.range ?? ""} onChange={(e) => set(i, { range: (e.target.value || null) as (typeof RANGES)[number] | null })}>
                      <option value="">—</option>
                      {RANGES.map((x) => <option key={x} value={x}>{t(`crew.rangeBand.${x}`)}</option>)}
                    </select>
                  </td>
                  <td><input className="input" aria-label={t("crew.notes")} value={w.notes} maxLength={200} onChange={(e) => set(i, { notes: e.target.value })} /></td>
                  <RemoveCell what={w.name} onRemove={() => onChange(weapons.filter((_, j) => j !== i))} />
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/** The item's icon from the approved library (ICONS-01), picked from a menu. */
function IconPicker({ value, onChange }: { value: string | null; onChange: (icon: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useMenu(open, setOpen, box);
  const current = (ITEM_ICONS as string[]).includes(value ?? "") ? (value as IconId) : "item.crate";
  return (
    <span ref={box} style={{ position: "relative", display: "inline-flex" }}>
      <button className="icon-btn icon-btn--ghost" type="button" aria-label={t("crew.itemIcon")} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Icon id={current} /></button>
      <ul className="menu" role="menu" hidden={!open} aria-label={t("crew.itemIcon")} style={{ left: 0, right: "auto", minWidth: 0, display: open ? "grid" : undefined, gridTemplateColumns: "repeat(5, 40px)" }}>
        {ITEM_ICONS.map((id) => (
          <li key={id} role="none">
            <button className="menu__item" role="menuitem" type="button" aria-label={t(`crew.icon.${id.slice(5)}`)} style={{ justifyContent: "center", padding: 0 }} onClick={() => {
              onChange(id);
              setOpen(false);
            }}><Icon id={id} /></button>
          </li>
        ))}
      </ul>
    </span>
  );
}

export function InventoryTable({ items, problems, onChange, onUnmark }: {
  items: TCharacter["inventory"]; problems: Problems; onChange: (x: TCharacter["inventory"]) => void; onUnmark: (x: TCharacter["inventory"]) => void;
}) {
  const set = (i: number, x: Partial<TCharacter["inventory"][number]>) => onChange(items.map((y, j) => (j === i ? { ...y, ...x } : y)));
  return (
    <Section id="s-inv" icon="item.crate" title={t("crew.inventory")} addOff={items.length >= LIMITS.sheet.inventory} onAdd={() => onChange([...items, { id: newId(), name: "", qty: 1, notes: "", glyph: "", icon: null }])}>
      <table className="editor-table">
        <thead><tr><th><span className="visually-hidden">{t("crew.itemIcon")}</span></th><th>{t("crew.item")}</th><th>{t("crew.qty")}</th><th>{t("crew.notes")}</th><th><span className="visually-hidden">{t("crew.removeCol")}</span></th></tr></thead>
        <tbody>
          {items.map((x, i) => {
            const error = problems[`item.${i}`];
            return (
              <tr key={x.id} className={error ? "field--invalid" : undefined}>
                <td><IconPicker value={x.icon} onChange={(icon) => set(i, { icon })} /></td>
                <td><input className="input" aria-label={t("crew.item")} value={x.name} maxLength={60} aria-invalid={!!error} onChange={(e) => set(i, { name: e.target.value })} />{error && <FieldError text={error} />}{rowMark(items, i, onUnmark)}</td>
                <td><NumInput label={t("crew.qty")} value={x.qty} max={999} style={{ width: "3.5em" }} onChange={(qty) => set(i, { qty })} /></td>
                <td><input className="input" aria-label={t("crew.notes")} value={x.notes} maxLength={200} onChange={(e) => set(i, { notes: e.target.value })} /></td>
                <RemoveCell what={x.name} onRemove={() => onChange(items.filter((_, j) => j !== i))} />
              </tr>
            );
          })}
        </tbody>
      </table>
    </Section>
  );
}

/**
 * CRW-11: the Warden's traits, each one off the book by nature (the section carries the badge). ADD and EDIT open the
 * trait panel; the uses spent this session are counted here, and START SESSION gives them back.
 */
export function TraitsTable({ traits, onChange }: { traits: TTrait[]; onChange: (x: TTrait[]) => void }) {
  const [open, setOpen] = useState<TTrait | "new" | null>(null);
  return (
    <Section id="s-trt" icon="sys.warden" title={t("crew.traits")} marked full count={`${traits.length} / ${LIMITS.sheet.traits}`} addOff={traits.length >= LIMITS.sheet.traits} onAdd={() => setOpen("new")}>
      {traits.length === 0 ? <p className="field__hint">{t("crew.traitsNone")}</p> : (
        <table className="editor-table">
          <thead><tr><th style={{ width: "40%" }}>{t("crew.trait")}</th><th>{t("crew.traitCost")}</th><th>{t("crew.traitUsed")}</th><th><span className="visually-hidden">{t("crew.traitEditCol")}</span></th><th><span className="visually-hidden">{t("crew.removeCol")}</span></th></tr></thead>
          <tbody>
            {traits.map((x, i) => (
              <tr key={x.id}>
                <td><strong>{x.name}</strong>{x.effect && <div className="field__hint">{x.effect}</div>}</td>
                <td>{x.cost || "—"}</td>
                <td>{x.uses === null ? "—" : (
                  <div className="pair" style={{ width: "6em" }}>
                    <NumInput label={t("crew.traitUsedOf", { name: x.name })} value={x.used} max={x.uses} onChange={(used) => onChange(traits.map((y, j) => (j === i ? { ...y, used } : y)))} />
                    <span className="pair__sep">/</span><span>{x.uses}</span>
                  </div>
                )}</td>
                <td><button className="icon-btn icon-btn--ghost" type="button" aria-label={t("crew.traitEdit", { name: x.name })} onClick={() => setOpen(x)}><Icon id="act.edit" /></button></td>
                <RemoveCell what={x.name} onRemove={() => onChange(traits.filter((_, j) => j !== i))} />
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {open && <TraitDialog trait={open === "new" ? null : open} onClose={() => setOpen(null)} onSave={(x) => {
        onChange(open === "new" ? [...traits, { ...x, id: newId() }] : traits.map((y) => (y.id === x.id ? x : y)));
        setOpen(null);
      }} />}
    </Section>
  );
}

export function ConditionsTable({ conditions, problems, onChange }: { conditions: TCharacter["conditions"]; problems: Problems; onChange: (x: TCharacter["conditions"]) => void }) {
  const set = (i: number, x: Partial<TCharacter["conditions"][number]>) => onChange(conditions.map((y, j) => (j === i ? { ...y, ...x } : y)));
  return (
    <Section id="s-cd" icon="vit.condition" title={t("crew.conditions")} count={`${conditions.length} / ${LIMITS.sheet.conditions}`} addOff={conditions.length >= LIMITS.sheet.conditions}
      onAdd={() => onChange([...conditions, { id: newId(), name: "", notes: "", source: "warden", effects: [] }])}>
      <table className="editor-table">
        <thead><tr><th>{t("crew.name")}</th><th>{t("crew.notes")}</th><th><span className="visually-hidden">{t("crew.removeCol")}</span></th></tr></thead>
        <tbody>
          {conditions.map((x, i) => {
            const error = problems[`condition.${i}`];
            return (
              <tr key={x.id} className={error ? "field--invalid" : undefined}>
                <td><input className="input" aria-label={t("crew.conditionName")} value={x.name} maxLength={40} aria-invalid={!!error} onChange={(e) => set(i, { name: e.target.value })} />{error && <FieldError text={error} />}</td>
                <td><input className="input" aria-label={t("crew.notes")} value={x.notes} maxLength={200} onChange={(e) => set(i, { notes: e.target.value })} /></td>
                <RemoveCell what={x.name} onRemove={() => onChange(conditions.filter((_, j) => j !== i))} />
              </tr>
            );
          })}
        </tbody>
      </table>
    </Section>
  );
}
