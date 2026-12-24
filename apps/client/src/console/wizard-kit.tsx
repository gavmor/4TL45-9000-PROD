import type { CSSProperties } from "react";
import { type TCharacter, type TContentPack, type TRoomState, DiceFormula, PLAY_FIELDS, keepMark, loadoutOf, tablesOf } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import type { Patch } from "./crew-editor.js";
import { FieldError, NumInput } from "./crew-editor.js";
import { useClassName } from "./ops-crew.js";
import { entryAt, say } from "./pack.js";
import { failWords } from "./frame.js";
import { creationRoll } from "./wizard-sheet.js";

// W-04-wizard step 6 (§5.12 step 8): the loadout on the class's d10 table, then a trinket and a patch (d100 each),
// all rolled by the server. Forgoing the loadout is the ×100 credits roll. A pack without tables types it by hand.

export type KitPart = "loadout" | "trinket" | "patch";
export interface KitError { code: string; part: KitPart | "forgo" }
export interface KitDraft { armor: string; ap: number; dr: number; weapon: string; damage: string; items: string; trinket: string; patch: string }

/** A pack with every table this class's kit needs rolls it; any one missing and the whole kit is typed. */
export const hasTables = (tables: TContentPack["tables"] | undefined, classId: string) =>
  Boolean(tables?.loadouts?.[classId]?.length && tables.trinkets?.length && tables.patches?.length);
export const kitDone = (c: TCharacter) => c.trinket !== "" && c.patch !== "";

export const kitOf = (c: TCharacter): KitDraft => ({
  armor: c.armor?.name ?? "",
  ap: c.armor?.ap ?? 0,
  dr: c.armor?.dr ?? 0,
  weapon: c.weapons[0]?.name ?? "",
  damage: c.weapons[0]?.damage ?? "",
  items: c.inventory.map((x) => x.name).join(", "),
  trinket: c.trinket,
  patch: c.patch
});
export const badDamage = (d: KitDraft) => d.weapon.trim() !== "" && !DiceFormula.safeParse(d.damage.trim()).success;

/**
 * The typed kit as a sheet patch: the first weapon and the items by name, keeping what the sheet already had. A Warden's
 * mark stays only on a row still as given (CRW-11).
 */
export function kitPatch(c: TCharacter, d: KitDraft, newId: () => string): Patch {
  const blank = { id: newId(), woundType: "gunshot" as const, antiArmor: false, shots: null, capacity: null, spareMags: 0, range: null, notes: "" };
  const weapon = d.weapon.trim() ? [keepMark({ ...blank, ...c.weapons[0], name: d.weapon.trim(), damage: d.damage.trim() }, c.weapons[0], PLAY_FIELDS.weapons)] : [];
  // Each name once: a repeated one would be the same sheet item twice.
  const names = [...new Set(d.items.split(",").map((s) => s.trim().slice(0, 60)).filter(Boolean))];
  return {
    armor: d.armor.trim() ? keepMark({ name: d.armor.trim(), ap: d.ap, dr: d.dr, destroyed: false }, c.armor, PLAY_FIELDS.armor) : null,
    weapons: [...weapon, ...c.weapons.slice(1)],
    inventory: names.map((name) => c.inventory.find((x) => x.name === name) ?? { id: newId(), name, qty: 1, notes: "", glyph: "", icon: null }),
    trinket: d.trinket.trim(),
    patch: d.patch.trim()
  };
}

function Problem({ code, forgoneNow }: { code: string; forgoneNow: boolean }) {
  const known =
    code === "NO_TABLE" ? ["wizard.err.noTable", "wizard.err.noTableText"]
    : code === "LOADOUT_DECIDED" ? ["wizard.err.decided", forgoneNow ? "wizard.err.decidedForgone" : "wizard.err.decidedRolled"]
    : code === "ALREADY_ROLLED" ? ["wizard.err.rolled", "wizard.err.rolledText"]
    : null;
  const [title, text] = known ? [t(known[0]!), t(known[1]!)] : failWords(code);
  return <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{title}</strong> · <span>{text}</span></span></div>;
}

export function KitStep({ c, state, pack, error, onManual, onForgo }: { c: TCharacter; state: TRoomState; pack: TContentPack | null; error: KitError | null; onManual: () => void; onForgo: () => void }) {
  const locale = useLocale();
  const className = useClassName();
  const loadout = creationRoll(state, c, "loadout");
  // The choice is the character's (the log of rolls empties each session); its roll shows the die while the log has it.
  const choice = loadoutOf(state, c);
  const gaveUp = choice === "forgone";
  const issue = (part: KitError["part"]) =>
    error?.part === part && (
      <>
        <Problem code={error.code} forgoneNow={gaveUp} />
        {error.code === "NO_TABLE" && <button className="btn btn--primary btn--compact" type="button" onClick={onManual}><Icon id="act.edit" /><span>{t("wizard.byHand")}</span></button>}
      </>
    );
  const entry = loadout && entryAt(tablesOf(pack, state.room.settings)?.loadouts?.[c.classId], loadout.total);
  const keepsake = (part: "trinket" | "patch", icon: IconId, n: number) => {
    const roll = creationRoll(state, c, part);
    return (
      <section className="kit-card frame" aria-labelledby={`k-${part}`}>
        <h3 className="kit-card__title" id={`k-${part}`}><Icon id={icon} /><span>{t(`crew.${part}`)}</span><span className="char-count" style={{ marginLeft: "auto" }}>d100</span></h3>
        <div className="dice-tray">{roll ? <span className="die die--lg" style={{ "--i": n } as CSSProperties}>{roll.total}</span> : !c[part] && <span className="die die--lg die--pending">?</span>}</div>
        {c[part] && <p className="kit-card__result">{c[part]}</p>}
        {issue(part)}
      </section>
    );
  };
  return (
    <>
      <div className="kit-grid">
        <section className="kit-card frame" aria-labelledby="k-loadout">
          <h3 className="kit-card__title" id="k-loadout"><Icon id="item.crate" /><span>{t("wizard.loadout")}</span><span className="char-count" style={{ marginLeft: "auto" }}>d10 · <span>{t("wizard.classTable", { cls: className(c.classId) })}</span></span></h3>
          {choice === "rolled" ? (
            <>
              {loadout && <div className="dice-tray"><span className="die die--lg" style={{ "--i": 0 } as CSSProperties}>{loadout.total}</span><span className="kit-card__entry">{loadout.total}{entry && ` · ${say(entry.title, locale).toUpperCase()}`}</span></div>}
              <ul className="kit-list">
                {c.armor && <li><Icon id="vit.armor" />{c.armor.name} <small>{t("crew.ap")} {c.armor.ap}{c.armor.dr > 0 && ` · ${t("crew.dr")} ${c.armor.dr}`}</small></li>}
                {c.weapons.map((w) => <li key={w.id}><Icon id={w.capacity === null ? "item.knife" : "item.pistol"} />{w.name} <small>{[w.damage, t(`ops.woundType.${w.woundType}`), w.range && t(`crew.rangeBand.${w.range}`), w.capacity !== null && `${w.shots ?? 0}/${w.capacity}`, w.spareMags > 0 && t("wizard.spare", { n: w.spareMags })].filter(Boolean).join(" · ")}</small></li>)}
                {c.inventory.map((x) => <li key={x.id}><Icon id={(x.icon ?? "item.crate") as IconId} />{x.name}</li>)}
              </ul>
            </>
          ) : gaveUp ? (
            <div className="kit-card__result"><span className="kit-card__entry">{t("wizard.forgone")}</span> <span className="sheet-text">{t("wizard.forgoneText")}</span></div>
          ) : (
            <div className="dice-tray"><span className="die die--lg die--pending">?</span></div>
          )}
          {issue("loadout")}
        </section>
        {keepsake("trinket", "item.trinket", 1)}
        {keepsake("patch", "item.patch", 2)}
      </div>
      {issue("forgo")}
      <div className="btn-row">
        <button className="btn btn--ghost btn--compact" type="button" disabled={choice !== null || c.credits > 0} title={t("wizard.forgoTitle")} onClick={onForgo}><Icon id="item.credits" /><span>{t("wizard.forgo")}</span></button>
        {choice === "rolled" ? <span className="field__hint">{t("wizard.forgoRolled")}</span> : c.credits > 0 && !gaveUp && <span className="field__hint">{t("wizard.forgoCredits")}</span>}
      </div>
    </>
  );
}

export function ManualKit({ pack, draft, onChange }: { pack: TContentPack | null; draft: KitDraft; onChange: (d: KitDraft) => void }) {
  const set = (d: Partial<KitDraft>) => onChange({ ...draft, ...d });
  return (
    <>
      <div className="notice notice--warning">
        <Icon id="mod.notes" />
        <div className="notice__body"><span className="notice__title">{t("wizard.noTables")}</span><span className="notice__text">{t("wizard.noTablesText", { pack: pack?.name ?? "" })}</span></div>
      </div>
      <div className="field-row" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)" }}>
        <section className="fieldset">
          <span className="fieldset__legend"><span>{t("wizard.loadout")}</span></span>
          <div className="field-row" style={{ gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr)" }}>
            <input className="input input--compact" value={draft.armor} maxLength={40} placeholder={t("wizard.armorPlaceholder")} aria-label={t("wizard.armorPlaceholder")} onChange={(e) => set({ armor: e.target.value })} />
            <NumInput label={t("crew.ap")} value={draft.ap} max={99} onChange={(ap) => set({ ap })} />
            <NumInput label={t("crew.dr")} value={draft.dr} max={99} onChange={(dr) => set({ dr })} />
          </div>
          <div className="field-row" style={{ gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)" }}>
            <input className="input input--compact" value={draft.weapon} maxLength={40} placeholder={t("crew.weapon")} aria-label={t("crew.weapon")} onChange={(e) => set({ weapon: e.target.value })} />
            <input className="input input--compact" value={draft.damage} maxLength={20} placeholder="1d10" aria-label={t("crew.damage")} aria-invalid={badDamage(draft) || undefined} onChange={(e) => set({ damage: e.target.value })} />
          </div>
          {badDamage(draft) && <FieldError text={t("crew.err.formula")} />}
          <input className="input input--compact" value={draft.items} maxLength={600} placeholder={t("wizard.itemsPlaceholder")} aria-label={t("crew.inventory")} onChange={(e) => set({ items: e.target.value })} />
        </section>
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--cs-6)" }}>
          <div className="field"><label className="field__label" htmlFor="m-tr">{t("crew.trinket")}</label><input className="input input--compact" id="m-tr" value={draft.trinket} maxLength={80} placeholder={t("wizard.trinketPlaceholder")} onChange={(e) => set({ trinket: e.target.value })} /></div>
          <div className="field"><label className="field__label" htmlFor="m-pa">{t("crew.patch")}</label><input className="input input--compact" id="m-pa" value={draft.patch} maxLength={80} placeholder={t("wizard.patchPlaceholder")} onChange={(e) => set({ patch: e.target.value })} /></div>
        </div>
      </div>
    </>
  );
}
