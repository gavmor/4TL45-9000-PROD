import { useEffect, useRef, useState, type ReactNode } from "react";
import { NoAnswer } from "./refusal.js";
import { LIMITS, merge3, type TCharacter } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { FailLine } from "../console/frame.js";
import { send, useIntent } from "../console/live.js";
import { ITEM_ICONS, newId } from "../console/crew-tables.js";
import { Layer } from "./layer.js";

// C-03-edit (CRW-03; design docs/design/v2/crew/pages/C-03-edit.html): EDIT TRACKABLES, what play changes on the
// player's own sheet: Health, Stress (its minimum while SHEET LOCK is off), ammo, inventory, credits, conditions and
// notes. SAVE sends only what changed since the editor opened, in one character:update. Under SHEET LOCK the server
// refuses the whole save if any locked value is in it (LOCKED): that one goes back, the other edits stay to save again.

type Item = TCharacter["inventory"][number];
type Condition = TCharacter["conditions"][number];

interface Draft {
  health: number;
  stress: number;
  min: number;
  /** Shots and spare magazines of each weapon that counts its shots. */
  ammo: Record<string, { shots: number; spareMags: number }>;
  inventory: Item[];
  credits: number;
  conditions: Condition[];
  notes: string;
}
const draftOf = (c: TCharacter): Draft => ({
  health: c.health.current,
  stress: c.stress.current,
  min: c.stress.min,
  ammo: Object.fromEntries(c.weapons.filter((w) => w.shots !== null).map((w) => [w.id, { shots: w.shots!, spareMags: w.spareMags }])),
  inventory: c.inventory,
  credits: c.credits,
  conditions: c.conditions,
  notes: c.notes
});
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function Stepper({ value, min, max, what, onChange, shown = String(value) }: { value: number; min: number; max: number; what: string; onChange: (n: number) => void; shown?: string }) {
  return (
    <span className="stepper">
      <button className="stepper__btn" type="button" aria-label={t("edit.less", { what })} disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
      <span className="stepper__value">{shown}</span>
      <button className="stepper__btn" type="button" aria-label={t("edit.more", { what })} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
    </span>
  );
}

function Row({ icon, label, meta, changed, children }: { icon: IconId; label: string; meta?: string; changed: boolean; children: ReactNode }) {
  return (
    <div className={changed ? "edit-row edit-row--changed" : "edit-row"}>
      <span className="edit-row__label"><Icon id={icon} /><span>{label}</span>{meta && <span className="edit-row__meta">{meta}</span>}</span>
      {children}
    </div>
  );
}

export function EditTrackables({ c, locked, onClose }: { c: TCharacter; locked: boolean; onClose: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  // The sheet as it was when the editor opened: what SAVE compares against, so a change made meanwhile elsewhere stays.
  const [base, setBase] = useState(c);
  const [d, setD] = useState(() => draftOf(c));
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const was = draftOf(base);
  const latest = useRef(c);
  latest.current = c;
  const { busy, error: failed, run, clear } = useIntent();
  /** The Stress minimum tried when SHEET LOCK refused the save. */
  const [reverted, setReverted] = useState<number | null>(null);
  const [newItem, setNewItem] = useState("");
  const [newCondition, setNewCondition] = useState<string | null>(null);

  // SAVE sends only what the player changed, merged leaf by leaf (lists row by row) over the sheet as it is now: a hit,
  // a panic's new minimum or a condition a wound added while this is open stays (the Warden's editor merges the same
  // way). The weapons keep the live sheet's rows and order, which is what the server's ammo-only check compares.
  const patch: Partial<TCharacter> = {};
  // Numbers merge as changes, so a hit or a Stress the Warden added meanwhile stands beside the player's (deep review R-010).
  const within = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
  if (d.health !== was.health) patch.health = { ...c.health, current: within(merge3(base.health.current, d.health, c.health.current) as number, 0, c.health.max) };
  if (d.stress !== was.stress || d.min !== was.min) {
    const s = merge3(base.stress, { current: d.stress, min: d.min }, c.stress) as TCharacter["stress"];
    const min = within(s.min, 0, 20);
    patch.stress = { min, current: within(s.current, min, 20) };
  }
  if (!same(d.ammo, was.ammo)) {
    patch.weapons = c.weapons.map((w) => {
      const mine = d.ammo[w.id];
      const then = was.ammo[w.id];
      return mine && then && !same(mine, then) ? { ...w, ...(merge3(then, mine, { shots: w.shots, spareMags: w.spareMags }) as typeof mine) } : w;
    });
  }
  if (!same(d.inventory, was.inventory)) patch.inventory = merge3(base.inventory, d.inventory, c.inventory) as Item[];
  if (d.credits !== was.credits) patch.credits = Math.max(0, merge3(base.credits, d.credits, c.credits) as number);
  if (!same(d.conditions, was.conditions)) patch.conditions = merge3(base.conditions, d.conditions, c.conditions) as Condition[];
  if (d.notes !== was.notes) patch.notes = d.notes;
  const changed = Object.keys(patch).length > 0;

  const save = async () => {
    if (busy || !changed) return;
    const ack = await run("character:update", { characterId: c.id, patch, base: Object.fromEntries(Object.keys(patch).map((k) => [k, c[k as keyof TCharacter]])) });
    if (ack.ok) return onClose();
    if (ack.code === "LOCKED" && d.min !== latest.current.stress.min) {
      // SHEET LOCK came on meanwhile: nothing was saved. The minimum goes back, which says why (no refusal line); the
      // rest stays to save again.
      clear();
      setReverted(d.min);
      set({ min: latest.current.stress.min, stress: Math.max(d.stress, latest.current.stress.min) });
      return;
    }
  };
  // NO ANSWER: the save may have landed. CHECK THE SHEET brings the server's sheet into the editor, once the server has
  // sent it: a check that gets no answer either leaves the edits and NO ANSWER as they are, to check again.
  const checking = useRef(false);
  const check = async () => {
    if (checking.current) return;
    checking.current = true;
    const ack = await send("state:resync");
    checking.current = false;
    if (!ack.ok) return;
    setBase(latest.current);
    setD(draftOf(latest.current));
    clear();
    setReverted(null);
  };

  const ranged = c.weapons.filter((w) => d.ammo[w.id]);
  const itemIcon = (it: Item) => ((ITEM_ICONS as string[]).includes(it.icon ?? "") ? (it.icon as IconId) : "item.crate");
  const addItem = () => {
    const name = newItem.trim();
    if (!name || d.inventory.length >= LIMITS.sheet.inventory) return;
    set({ inventory: [...d.inventory, { id: newId(), name, qty: 1, notes: "", glyph: "", icon: null }] });
    setNewItem("");
  };
  const addCondition = () => {
    const name = newCondition?.trim();
    if (!name || d.conditions.length >= LIMITS.sheet.conditions) return;
    set({ conditions: [...d.conditions, { id: newId(), name, notes: "", source: "other", effects: [] }] });
    setNewCondition(null);
  };

  return (
    <Layer labelledBy="et-h" role="dialog" onClose={onClose}>
      <section className="sheet sheet--wide">
        <header className="sheet__head">
          <h2 className="sheet__title" id="et-h" tabIndex={-1} ref={title}><Icon id="act.edit" /><span>{t("file.editTrackables")}</span></h2>
          <button className="icon-btn" type="button" aria-label={t("edit.close")} onClick={onClose}><Icon id="act.close" /></button>
        </header>
        <div className="sheet__body">
          <p className="help">{t("edit.help")}</p>
          <section className="crew-section" aria-labelledby="et-v">
            <div className="crew-section__head"><h3 className="crew-section__title" id="et-v"><span>{t("edit.vitals")}</span></h3></div>
            <Row icon="vit.health" label={t("term.health")} meta={t(locked ? "edit.maxLocked" : "edit.max", { max: c.health.max })} changed={d.health !== was.health}>
              <Stepper value={d.health} min={0} max={c.health.max} what={t("term.health")} onChange={(health) => set({ health })} />
            </Row>
            <Row icon="vit.stress" label={t("term.stress")} meta="0–20" changed={d.stress !== was.stress}>
              <Stepper value={d.stress} min={d.min} max={20} what={t("term.stress")} onChange={(stress) => set({ stress })} />
            </Row>
            {reverted !== null ? (
              <div className="edit-row edit-row--revert" role="alert">
                <span className="edit-row__label"><Icon id="vit.stress_min" /><span>{t("edit.min")}</span></span>
                <span className="readout"><s aria-label={t("edit.tried", { n: reverted })}>{reverted}</s> → {d.min}</span>
                <span className="edit-row__why"><Icon id="act.lock" /><span><strong>{t("edit.locked")}</strong> · <span>{t("edit.lockedWhy", { n: d.min })}</span></span></span>
              </div>
            ) : locked ? (
              <Row icon="vit.stress_min" label={t("edit.min")} meta={t("edit.locked")} changed={false}>
                <span className="readout"><Icon id="act.lock" /> {d.min}</span>
              </Row>
            ) : (
              <Row icon="vit.stress_min" label={t("edit.min")} changed={d.min !== was.min}>
                <Stepper value={d.min} min={0} max={d.stress} what={t("edit.min")} onChange={(min) => set({ min })} />
              </Row>
            )}
          </section>

          {ranged.length > 0 && (
            <section className="crew-section" aria-labelledby="et-a">
              <div className="crew-section__head"><h3 className="crew-section__title" id="et-a"><span>{t("edit.ammo")}</span></h3></div>
              {ranged.map((w) => {
                const a = d.ammo[w.id]!;
                const setAmmo = (x: Partial<typeof a>) => set({ ammo: { ...d.ammo, [w.id]: { ...a, ...x } } });
                return (
                  <div key={w.id}>
                    <Row icon="item.pistol" label={t("edit.shots", { name: w.name })} changed={a.shots !== was.ammo[w.id]?.shots}>
                      <Stepper value={a.shots} min={0} max={w.capacity ?? 99} what={t("edit.shotsWhat")} shown={w.capacity === null ? String(a.shots) : `${a.shots} / ${w.capacity}`} onChange={(shots) => setAmmo({ shots })} />
                    </Row>
                    <Row icon="item.magazine" label={t("edit.spares", { name: w.name })} changed={a.spareMags !== was.ammo[w.id]?.spareMags}>
                      <Stepper value={a.spareMags} min={0} max={99} what={t("edit.sparesWhat")} onChange={(spareMags) => setAmmo({ spareMags })} />
                    </Row>
                  </div>
                );
              })}
            </section>
          )}

          <section className="crew-section" aria-labelledby="et-i">
            <div className="crew-section__head"><h3 className="crew-section__title" id="et-i"><span>{t("crew.inventory")}</span></h3><span className="label">{d.inventory.length} / 60</span></div>
            {d.inventory.map((it, i) => (
              <Row key={it.id} icon={itemIcon(it)} label={it.name} changed={!same(it, was.inventory.find((x) => x.id === it.id))}>
                <span className="edit-row__ctl">
                  <Stepper value={it.qty} min={0} max={999} what={it.name} onChange={(qty) => set({ inventory: d.inventory.map((x, j) => (j === i ? { ...x, qty } : x)) })} />
                  <button className="icon-btn icon-btn--ghost icon-btn--danger" type="button" aria-label={t("edit.remove", { what: it.name })} onClick={() => set({ inventory: d.inventory.filter((_, j) => j !== i) })}><Icon id="act.delete" /></button>
                </span>
              </Row>
            ))}
            <div className="typed-row">
              <input className="input" placeholder={t("edit.newItem")} aria-label={t("edit.newItem")} maxLength={60} value={newItem} onChange={(e) => setNewItem(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addItem()} />
              <button className="btn btn--secondary btn--compact" type="button" disabled={!newItem.trim() || d.inventory.length >= LIMITS.sheet.inventory} onClick={addItem}><Icon id="act.add" /><span>{t("edit.add")}</span></button>
            </div>
          </section>

          <div className="kv-grid">
            <div className="field">
              <label className="field__label" htmlFor="et-cr">{t("crew.credits")}</label>
              <input className="input" id="et-cr" type="number" inputMode="numeric" min={0} max={9_999_999} value={d.credits} onChange={(e) => set({ credits: Math.min(9_999_999, Math.max(0, Math.trunc(Number(e.target.value) || 0))) })} />
            </div>
            <div className="field">
              <span className="field__label">{t("crew.conditions")}</span>
              <span className="chip-row">
                {d.conditions.map((x) => (
                  <span key={x.id} className="cond-chip"><Icon id="vit.condition" /><span>{x.name}</span>
                    <button className="icon-btn icon-btn--ghost" type="button" aria-label={t("edit.remove", { what: x.name })} onClick={() => set({ conditions: d.conditions.filter((y) => y.id !== x.id) })}><Icon id="act.close" /></button>
                  </span>
                ))}
                {/* ADD opens the name field (the column is narrow), which ADD or Enter then adds. */}
                {newCondition === null && <button className="btn btn--sm btn--ghost" type="button" disabled={d.conditions.length >= LIMITS.sheet.conditions} onClick={() => setNewCondition("")}><Icon id="act.add" /><span>{t("edit.add")}</span></button>}
              </span>
              {newCondition !== null && (
                <>
                  <input className="input" autoFocus placeholder={t("edit.newCondition")} aria-label={t("edit.newCondition")} maxLength={40} value={newCondition} onChange={(e) => setNewCondition(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCondition()} />
                  <button className="btn btn--sm btn--ghost" type="button" disabled={!newCondition.trim()} onClick={addCondition}><Icon id="act.add" /><span>{t("edit.add")}</span></button>
                </>
              )}
            </div>
          </div>
          <div className="field">
            <div className="field__head"><label className="field__label" htmlFor="et-nt">{t("file.notes")}</label><span className="char-count">{d.notes.length} / {LIMITS.sheet.notes}</span></div>
            <textarea className="input input--area notes-area" id="et-nt" maxLength={LIMITS.sheet.notes} value={d.notes} onChange={(e) => set({ notes: e.target.value })} />
          </div>
          {failed === "TIMEOUT" ? <NoAnswer /> : <FailLine code={failed} />}
        </div>
        <footer className="sheet__foot">
          <button className="btn btn--secondary btn--compact" type="button" onClick={onClose}><span>{t("edit.cancel")}</span></button>
          {failed === "TIMEOUT" ? (
            <button className="btn btn--secondary btn--compact" type="button" onClick={() => void check()}><Icon id="com.uplink" /><span>{t("edit.check")}</span></button>
          ) : (
            // One button through SAVING…, so the focus stays on it while the answer is on its way.
            <button className="btn btn--primary btn--compact frame" type="button" disabled={!changed} aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={() => void save()}>
              {!busy && <Icon id="act.confirm" />}<span>{t(busy ? "edit.saving" : "edit.save")}</span>
            </button>
          )}
        </footer>
      </section>
    </Layer>
  );
}
