import { useEffect, useRef, useState } from "react";
import { NoAnswer } from "./refusal.js";
import { parseFormula, type TCharacter, type TRoomState } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { failLine } from "../console/frame.js";
import { useIntent } from "../console/live.js";
import { type Hit, TYPES, preview, resultOf, stepsOf } from "../console/ops-damage.js";
import { Layer } from "./layer.js";

// C-03-damage (DMG-01; design docs/design/v2/crew/pages/C-03-damage.html): APPLY DAMAGE TO MYSELF, when the Warden
// allows it (room setting selfDamage). A formula is rolled by the server first (roll:damage, a public LOG line); the
// breakdown is the rules engine's own, step by step as on the Warden's drawer; CONFIRM applies that amount.

type Type = (typeof TYPES)[number];

export function SelfDamage({ c, state, onClose }: { c: TCharacter; state: TRoomState; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const [text, setText] = useState("");
  const [type, setType] = useState<Type>("blunt");
  /** The server's roll of the formula, once previewed. */
  const [rollId, setRollId] = useState<string | null>(null);
  const { busy, error: failed, run, clear } = useIntent();

  const typed = text.trim().toLowerCase();
  const fixed = /^\d{1,3}$/.test(typed) ? Number(typed) : null;
  const formula = fixed === null && parseFormula(typed) ? typed : null;
  const roll = rollId ? state.rolls.find((r) => r.id === rollId) : undefined;
  const amount = fixed ?? roll?.total ?? null;
  const shown = amount !== null && (fixed !== null || roll !== undefined);
  const hit: Hit = { amount: amount ?? 0, type, cover: null, mode: "normal", antiArmor: false };
  const r = shown ? preview(c, hit) : null;

  const act = async (name: string, payload: object, then: (id?: string) => void) => {
    const ack = await run(name, payload);
    if (ack.ok) then(ack.id);
  };
  // A number previews at once; a formula is rolled on the server first.
  const previewIt = () => (formula ? void act("roll:damage", { characterId: c.id, formula, label: t("file.selfDamage") }, (id) => setRollId(id ?? null)) : undefined);
  const confirm = () => void act("damage:apply", { characterIds: [c.id], amount, woundType: type }, onClose);

  return (
    <Layer labelledBy="sd-h" role="dialog" onClose={onClose}>
      <section className="sheet">
        <header className="sheet__head">
          <h2 className="sheet__title" id="sd-h"><Icon id="act.damage" /><span>{t("file.selfDamage")}</span></h2>
          <button className="icon-btn" type="button" aria-label={t("self.close")} onClick={onClose}><Icon id="act.close" /></button>
        </header>
        <div className="sheet__body">
          <p className="help">{t("self.help")}</p>
          <div className="field">
            <label className="field__label" htmlFor="sd-amt">{t("self.amount")}</label>
            <input className="input" id="sd-amt" ref={input} maxLength={12} placeholder="2d10" autoComplete="off" value={text} disabled={busy || roll !== undefined} onChange={(e) => { setText(e.target.value); clear(); }} />
            {typed && fixed === null && formula === null && <span className="field__hint">{t("self.bad")}</span>}
          </div>
          <fieldset className="fieldset">
            <legend className="fieldset__legend">{t("self.type")}</legend>
            <div className="seg seg--wrap" role="group" aria-label={t("self.typeLabel")}>
              {TYPES.map((x) => <button key={x} className="seg__opt" type="button" aria-pressed={type === x} onClick={() => setType(x)}><span>{t(`ops.woundType.${x}`)}</span></button>)}
            </div>
          </fieldset>
          {r && (
            <>
              <dl className="breakdown">
                {/* After a roll its row is the damage line; the engine's own first step would repeat it. */}
                {roll && <div><dt>{t("self.rolled", { f: roll.formula.toUpperCase(), dice: roll.dice.join(" + ") })}</dt><dd>{roll.total}</dd></div>}
                {stepsOf(c, hit, r).slice(roll ? 1 : 0).map((s, i) => <div key={i}><dt>{s.note ? `${s.label} · ${s.note}` : s.label}</dt><dd>{s.value}</dd></div>)}
                <div className="is-total"><dt style={resultOf(c, r).color ? { color: resultOf(c, r).color } : undefined}>{resultOf(c, r).text}</dt><dd>{r.toHealth}</dd></div>
              </dl>
            </>
          )}
          {failed === "TIMEOUT" ? <NoAnswer /> : failed && <p className="inline-error" role="alert"><Icon id="roll.panic" /><span>{failed === "FORBIDDEN" ? t("self.off") : failLine(failed)}</span></p>}
        </div>
        <footer className="sheet__foot">
          <button className="btn btn--secondary btn--compact" type="button" onClick={onClose}><span>{t("self.cancel")}</span></button>
          {shown ? (
            <button className="btn btn--danger btn--compact" type="button" aria-disabled={busy || undefined} aria-busy={busy || undefined} disabled={failed === "TIMEOUT"} onClick={() => !busy && confirm()}>
              <Icon id="act.damage" /><span>{t("self.confirm", { n: amount })}</span>
            </button>
          ) : (
            <button className="btn btn--secondary btn--compact" type="button" disabled={!formula || busy || failed === "TIMEOUT"} onClick={previewIt}>
              <Icon id="roll.dice" /><span>{t("self.preview")}</span>
            </button>
          )}
        </footer>
      </section>
    </Layer>
  );
}
