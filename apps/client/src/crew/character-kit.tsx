import { useState } from "react";
import { DiceFormula, keepMark, LIMITS, loadoutOf, PLAY_FIELDS, type TCharacter, type TRoomState, tablesOf } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import type { useCreation } from "../console/creation.js";
import type { Patch } from "../console/crew-editor.js";
import { newId } from "../console/crew-tables.js";
import { useClassName } from "../console/ops-crew.js";
import { entryAt, say } from "../console/pack.js";
import { creationRoll } from "../console/wizard-sheet.js";

// C-02 step 6, KIT (§5.12 step 8): the loadout on the class's d10 table, then a trinket and a patch (d100 each), all
// rolled by the server; or FORGO for ×100 credits. A pack without tables types the kit by hand, row by row.

type Wizard = ReturnType<typeof useCreation>;

/** The kit typed by hand, as the board draws it: armor, weapon rows, item rows, trinket and patch. */
export interface TypedKit {
  armor: string;
  ap: number;
  weapons: { id: string; name: string; damage: string }[];
  items: { id: string; name: string; qty: number }[];
  trinket: string;
  patch: string;
}

const blankWeapon = () => ({ id: newId(), name: "", damage: "" });
const blankItem = () => ({ id: newId(), name: "", qty: 1 });
export const typedKitOf = (c: TCharacter): TypedKit => ({
  armor: c.armor?.name ?? "",
  ap: c.armor?.ap ?? 0,
  weapons: c.weapons.length ? c.weapons.map((w) => ({ id: w.id, name: w.name, damage: w.damage })) : [blankWeapon()],
  items: c.inventory.length ? c.inventory.map((x) => ({ id: x.id, name: x.name, qty: Math.max(1, x.qty) })) : [blankItem()],
  trinket: c.trinket,
  patch: c.patch
});
const badDamage = (w: TypedKit["weapons"][number]) => w.name.trim() !== "" && !DiceFormula.safeParse(w.damage.trim()).success;
/**
 * The typed kit as a sheet patch, keeping what the sheet knew of each row (a Warden's mark only on a row still as given,
 * CRW-11); null while a weapon's damage isn't dice.
 */
export function typedKitPatch(c: TCharacter, k: TypedKit): Patch | null {
  if (k.weapons.some(badDamage)) return null;
  const blank = { woundType: "gunshot" as const, antiArmor: false, shots: null, capacity: null, spareMags: 0, range: null, notes: "" };
  return {
    armor: k.armor.trim() ? keepMark({ name: k.armor.trim(), ap: k.ap, dr: c.armor?.dr ?? 0, destroyed: false }, c.armor, PLAY_FIELDS.armor) : null,
    weapons: k.weapons.filter((w) => w.name.trim()).map((w) => {
      const was = c.weapons.find((x) => x.id === w.id);
      return keepMark({ ...blank, ...was, id: w.id, name: w.name.trim(), damage: w.damage.trim() }, was, PLAY_FIELDS.weapons);
    }),
    inventory: k.items.filter((x) => x.name.trim()).map((x) => {
      const was = c.inventory.find((y) => y.id === x.id);
      return keepMark({ glyph: "", icon: null, notes: "", ...was, id: x.id, name: x.name.trim().slice(0, 60), qty: x.qty }, was, PLAY_FIELDS.inventory);
    }),
    trinket: k.trinket.trim(),
    patch: k.patch.trim()
  };
}

/** "RIVET GUN (4 SHOTS, 1 MAG)": a weapon's magazine and spares, as the loadout gave them. */
const ammo = (n: number, m: number) => t(m === 0 ? "char.shots" : m === 1 ? "char.shotsMag" : "char.shotsMags", { n, m });

/** PRD #77: the player's one re-roll, asked in place first; the new dice stand, in the open. Once spent, a line says so. */
export function Reroll({ w, step, what, label }: { w: Wizard; step: string; what: string; label?: string }) {
  const [asking, setAsking] = useState(false);
  if (!w.canReroll) return <p className="help">{t("char.rerollUsed")}</p>;
  if (!asking) return <button className="btn btn--secondary btn--block" type="button" disabled={w.busy} onClick={() => setAsking(true)}><Icon id="roll.dice" /><span>{label ?? t("char.reroll")}</span></button>;
  return (
    <div className="notice notice--warning" role="alert">
      <Icon id="roll.dice" />
      <div className="notice__body">
        <span className="notice__text">{t("char.rerollAsk", { what })}</span>
        <div className="btn-row">
          <button className="btn btn--ghost" type="button" autoFocus onClick={() => setAsking(false)}><span>{t("wizard.keep")}</span></button>
          <button className="btn btn--primary" type="button" disabled={w.busy} onClick={() => void w.reroll(step).then(() => setAsking(false))}><Icon id="roll.dice" /><span>{t("char.rerollYes")}</span></button>
        </div>
      </div>
    </div>
  );
}

export function KitRolls({ c, state, w }: { c: TCharacter; state: TRoomState; w: Wizard }) {
  const locale = useLocale();
  const className = useClassName();
  const choice = loadoutOf(state, c);
  // What was rolled before this step opened shows still; what lands while it is open lands with the dice.
  const [before] = useState(() => ({ loadout: choice !== null, trinket: c.trinket !== "", patch: c.patch !== "" }));
  const loadout = creationRoll(state, c, "loadout");
  const entry = loadout && entryAt(tablesOf(w.pack, state.room.settings)?.loadouts?.[c.classId], loadout.total);
  const parts: { key: "loadout" | "trinket" | "patch"; icon: IconId; die: string; done: boolean }[] = [
    { key: "loadout", icon: "item.crate", die: "D10", done: choice !== null },
    { key: "trinket", icon: "item.trinket", die: "D100", done: c.trinket !== "" },
    { key: "patch", icon: "item.patch", die: "D100", done: c.patch !== "" }
  ];
  const gear = [
    c.armor && `${c.armor.name} (${c.armor.ap} ${t("crew.ap")})`,
    ...c.weapons.map((x) => (x.capacity !== null ? `${x.name} (${ammo(x.capacity, x.spareMags)})` : x.name)),
    ...c.inventory.map((x) => x.name)
  ].filter(Boolean).join(" · ").toUpperCase();
  const forgoOff = choice !== null || c.credits > 0;
  return (
    <>
      <ul className="b-list dice-lines">
        {parts.map((p) => {
          const r = creationRoll(state, c, p.key);
          return (
            <li key={p.key} className={p.done ? "dice-line" : "dice-line dice-line--empty"}>
              <span className="dice-line__name"><Icon id={p.icon} /><span>{t(p.key === "loadout" ? "wizard.loadout" : `crew.${p.key}`)}</span></span>
              <span className="dice-line__dice">{p.die}</span>
              <span className={r && !before[p.key] ? "dice-line__value die--landing" : "dice-line__value"}>{r ? r.total : "—"}</span>
            </li>
          );
        })}
      </ul>
      {(choice !== null || c.trinket || c.patch) && (
        <div className="pack-slot">
          {choice === "rolled" && <span className="pack-slot__title">{entry ? t("char.loadoutFrom", { n: loadout.total, cls: className(c.classId) }) : t("wizard.loadout")}{entry && ` · ${say(entry.title, locale).toUpperCase()}`}</span>}
          {choice === "rolled" && <span>{gear || "—"}</span>}
          {choice === "forgone" && <span className="pack-slot__title">{t("wizard.forgone")} · {t("wizard.forgoneText")}</span>}
          {c.trinket && <span>{t("crew.trinket")} · {c.trinket.toUpperCase()}</span>}
          {c.patch && <span>{t("crew.patch")} · {c.patch.toUpperCase()}</span>}
          <span className="help">{t("char.onSheet")}</span>
        </div>
      )}
      {parts.some((p) => !p.done) && (
        <div className="action-grid">
          {parts.filter((p) => !p.done).map((p) => (
            <button key={p.key} className={p.key === "loadout" ? "btn btn--primary btn--block frame" : "btn btn--secondary btn--block"} type="button" disabled={w.busy} onClick={() => w.roll(p.key, p.key)}>
              <Icon id="roll.dice" /><span>{t(`char.roll.${p.key}`)}</span>
            </button>
          ))}
        </div>
      )}
      {/* PRD #77: the one re-roll, on any part already rolled (a loadout forgone has nothing to throw again). */}
      {w.canReroll
        ? parts.filter((p) => p.done && (p.key !== "loadout" || choice === "rolled")).map((p) => {
            const what = t(p.key === "loadout" ? "wizard.loadout" : `crew.${p.key}`);
            return <Reroll key={p.key} w={w} step={p.key} what={what} label={`${t("char.reroll")} · ${what}`} />;
          })
        : parts.some((p) => p.done) && <p className="help">{t("char.rerollUsed")}</p>}
      {/* FORGO only while neither the loadout nor any credits are rolled (OQ-25); off, it says why. */}
      <div className="forgo">
        <button className="btn btn--secondary btn--block" type="button" disabled={forgoOff || w.busy} aria-describedby={forgoOff ? "forgo-why" : undefined} onClick={() => w.roll("credits", "forgo", { forgoLoadout: true })}>
          <Icon id="item.credits" /><span>{t("char.forgo")}</span>
        </button>
        {forgoOff
          ? <span className="forgo__reason" id="forgo-why"><Icon id="act.lock" /><span>{t(choice === "forgone" ? "wizard.err.decidedForgone" : choice === "rolled" ? "wizard.forgoRolled" : "wizard.forgoCredits")}</span></span>
          : <p className="help">{t("char.forgoHelp")}</p>}
      </div>
    </>
  );
}

export function TypedKitFields({ kit, onChange }: { kit: TypedKit; onChange: (k: TypedKit) => void }) {
  const set = (k: Partial<TypedKit>) => onChange({ ...kit, ...k });
  const row = <K extends "weapons" | "items">(key: K, i: number, r: Partial<TypedKit[K][number]>) => set({ [key]: kit[key].map((x, j) => (j === i ? { ...x, ...r } : x)) } as Partial<TypedKit>);
  const drop = (key: "weapons" | "items", i: number) => set({ [key]: kit[key].filter((_, j) => j !== i) } as Partial<TypedKit>);
  return (
    <div className="crew-section">
      <p className="help">{t("char.typedKitHelp")}</p>
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("file.armor")}</legend>
        <div className="typed-row">
          <input className="input" value={kit.armor} maxLength={40} aria-label={t("char.armorName")} onChange={(e) => set({ armor: e.target.value })} />
          <input className="input input--narrow" type="number" inputMode="numeric" min={0} max={99} value={kit.ap} aria-label={t("crew.ap")} onChange={(e) => set({ ap: Math.max(0, Math.min(99, Math.trunc(Number(e.target.value) || 0))) })} />
          <span className="label">{t("crew.ap")}</span>
        </div>
      </fieldset>
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("char.weapons")}</legend>
        <div className="typed-rows">
          {kit.weapons.map((x, i) => (
            <div key={x.id} className="typed-row">
              <input className="input" value={x.name} maxLength={40} aria-label={t("char.weapon")} onChange={(e) => row("weapons", i, { name: e.target.value })} />
              <input className="input input--narrow" value={x.damage} maxLength={20} placeholder="1d10" aria-label={t("char.damage")} aria-invalid={badDamage(x) || undefined} onChange={(e) => row("weapons", i, { damage: e.target.value })} />
              <button className="icon-btn icon-btn--ghost" type="button" aria-label={t("char.remove")} onClick={() => drop("weapons", i)}><Icon id="act.delete" /></button>
            </div>
          ))}
          {kit.weapons.some(badDamage) && <span className="field__error"><Icon id="roll.panic" /><span>{t("crew.err.formula")}</span></span>}
          <button className="btn btn--sm btn--ghost" type="button" disabled={kit.weapons.length >= LIMITS.sheet.weapons} onClick={() => set({ weapons: [...kit.weapons, blankWeapon()] })}><Icon id="act.add" /><span>{t("char.addWeapon")}</span></button>
        </div>
      </fieldset>
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("char.items")}</legend>
        <div className="typed-rows">
          {kit.items.map((x, i) => (
            <div key={x.id} className="typed-row">
              <input className="input" value={x.name} maxLength={60} aria-label={t("char.item")} onChange={(e) => row("items", i, { name: e.target.value })} />
              <input className="input input--narrow" type="number" inputMode="numeric" min={1} max={999} value={x.qty} aria-label={t("char.qty")} onChange={(e) => row("items", i, { qty: Math.max(1, Math.min(999, Math.trunc(Number(e.target.value) || 1))) })} />
              <button className="icon-btn icon-btn--ghost" type="button" aria-label={t("char.remove")} onClick={() => drop("items", i)}><Icon id="act.delete" /></button>
            </div>
          ))}
          <button className="btn btn--sm btn--ghost" type="button" disabled={kit.items.length >= LIMITS.sheet.inventory} onClick={() => set({ items: [...kit.items, blankItem()] })}><Icon id="act.add" /><span>{t("char.addItem")}</span></button>
        </div>
      </fieldset>
      <div className="field">
        <label className="field__label" htmlFor="mk-tr">{t("char.trinketPatch")}</label>
        <input className="input" id="mk-tr" value={kit.trinket} maxLength={80} placeholder={t("wizard.trinketPlaceholder")} aria-label={t("crew.trinket")} onChange={(e) => set({ trinket: e.target.value })} />
        <input className="input" value={kit.patch} maxLength={80} placeholder={t("wizard.patchPlaceholder")} aria-label={t("crew.patch")} onChange={(e) => set({ patch: e.target.value })} />
      </div>
    </div>
  );
}
