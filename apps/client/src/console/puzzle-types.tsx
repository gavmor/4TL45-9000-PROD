import { useState } from "react";
import { LIMITS, type TMailAttachment, type TPuzzle } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { FieldError } from "./crew-editor.js";
import { useRoom } from "./frame.js";
import { isImage, mailFail, upload } from "./mail.js";
import { FILL_LENGTHS, fillWords } from "./puzzle-words.js";

// The editor's own fields for each type of puzzle (issue #13, PUZ-03) and the clue card (PUZ-07): KEYPAD's code,
// PASSWORD's words (typed, or FILLed from the language's list) and its password, WIRES' colours, which to cut and in
// what order, and what a wrong cut costs; DIALS' targets and tolerances. All of it is a draft of strings until SAVE
// checks it whole.

const PUZ = LIMITS.puzzle;
type Settings = Pick<TPuzzle, "keypad" | "password" | "wires" | "dials">;
type Wires = NonNullable<TPuzzle["wires"]>;
export type WireColor = Wires["wires"][number];
export const WIRE_COLORS: WireColor[] = ["red", "blue", "yellow", "white", "black", "green"];

/** A number field's value within [min, max], or null when it is neither. */
export const whole = (text: string, min: number, max: number) => (/^\d{1,3}$/.test(text.trim()) && +text >= min && +text <= max ? +text : null);
/** PASSWORD's words as typed: letters only, upper case, split on anything else. */
export const wordsOf = (text: string) => text.toLocaleUpperCase().split(/[^\p{L}]+/u).filter(Boolean);

export type Draft = {
  type: TPuzzle["type"];
  random: boolean;
  code: string;
  length: string;
  inPlace: boolean;
  words: string;
  /** The password, or "" for a random one each run. */
  password: string;
  wires: WireColor[];
  cut: number[];
  ordered: boolean;
  wrong: "try" | "fail" | "secs";
  wrongS: string;
  clueText: string;
  clueImage: TMailAttachment | null;
  clueAnswer: boolean;
  dials: { target: string; tolerance: string }[];
};

export function draftOf(p: TPuzzle | null): Draft {
  const w = p?.wires;
  return {
    type: p?.type ?? "keypad",
    random: p?.keypad ? p.keypad.code === null : false,
    code: p?.keypad?.code ?? "",
    length: String(p?.keypad?.length ?? 4),
    inPlace: p?.keypad ? p.keypad.feedback === "inPlace" : true,
    words: p?.password?.words.join(" ") ?? "",
    password: p?.password?.password ?? "",
    wires: w?.wires ?? ["red", "blue", "yellow", "white"],
    cut: w?.cut ?? [],
    ordered: w?.ordered ?? true,
    wrong: typeof w?.wrong === "number" ? "secs" : (w?.wrong ?? "try"),
    wrongS: typeof w?.wrong === "number" ? String(w.wrong) : "30",
    clueText: p?.clue?.text ?? "",
    clueImage: p?.clue?.image ?? null,
    clueAnswer: p?.clue?.answer ?? false,
    dials: p?.dials?.dials.map((x) => ({ target: String(x.target), tolerance: String(x.tolerance) })) ?? [{ target: "40", tolerance: "3" }, { target: "70", tolerance: "3" }]
  };
}

/** What's wrong with PASSWORD's words, as a message key, or null. */
function wordsBad(words: string[]): string | null {
  if (words.length < 6 || words.length > 16) return "puzzle.wordsCount";
  if (words.some((w) => [...w].length < 4 || [...w].length > 12)) return "puzzle.wordsLetters";
  if (words.some((w) => [...w].length !== [...words[0]!].length)) return "puzzle.wordsLength";
  return new Set(words).size !== words.length ? "puzzle.wordsDup" : null;
}

/** The type's settings from the draft, or null while something is wrong (each field says what). */
export function settingsOf(d: Draft, timed: boolean): Settings | null {
  if (d.type === "password") {
    const words = wordsOf(d.words);
    return wordsBad(words) ? null : { password: { words, password: words.includes(d.password) ? d.password : null } };
  }
  if (d.type === "dials") {
    const dials = d.dials.map((x) => ({ target: whole(x.target, 0, 100), tolerance: whole(x.tolerance, 0, 25) }));
    return dials.every((x) => x.target !== null && x.tolerance !== null) ? { dials: { dials: dials as { target: number; tolerance: number }[] } } : null;
  }
  if (d.type === "wires") {
    const secs = whole(d.wrongS, 5, PUZ.lockS);
    if (!d.cut.length || (d.wrong === "secs" && (secs === null || !timed))) return null;
    return { wires: { wires: d.wires, cut: d.cut, ordered: d.ordered, wrong: d.wrong === "secs" ? secs! : d.wrong } };
  }
  const code = d.random ? null : /^\d{3,8}$/.test(d.code) ? d.code : undefined;
  const length = whole(d.length, 3, 8);
  if (code === undefined || length === null) return null;
  return { keypad: { code, length: code?.length ?? length, feedback: d.inPlace ? "inPlace" : "none" } };
}

type Props = { d: Draft; set: (patch: Partial<Draft>) => void; tried: boolean };

export function KeypadFields({ d, set, tried }: Props) {
  const codeBad = tried && !d.random && !/^\d{3,8}$/.test(d.code);
  const lengthBad = tried && d.random && whole(d.length, 3, 8) === null;
  return (
    <>
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("puzzle.code")}</legend>
        <div className="seg" role="group" aria-label={t("puzzle.code")}>
          <button className="seg__opt" type="button" aria-pressed={!d.random} onClick={() => set({ random: false })}>{t("puzzle.codeSet")}</button>
          <button className="seg__opt" type="button" aria-pressed={d.random} onClick={() => set({ random: true })}>{t("puzzle.codeRandom")}</button>
        </div>
        {d.random ? (
          <div className="field">
            <label className="field__label" htmlFor="pz-length">{t("puzzle.length")}</label>
            <input className="input input--compact" id="pz-length" inputMode="numeric" value={d.length} aria-invalid={lengthBad || undefined} onChange={(e) => set({ length: e.target.value })} />
            {lengthBad && <FieldError text={t("puzzle.lengthBad")} />}
          </div>
        ) : (
          <div className="field">
            <label className="field__label" htmlFor="pz-code">{t("puzzle.codeDigits")}</label>
            <input className="input input--compact" id="pz-code" inputMode="numeric" autoComplete="off" maxLength={8} value={d.code} aria-invalid={codeBad || undefined} onChange={(e) => set({ code: e.target.value.replace(/\D/g, "") })} />
            {codeBad && <FieldError text={t("puzzle.codeBad")} />}
          </div>
        )}
        <p className="side-block__hint">{t(d.random ? "puzzle.randomHint" : "puzzle.codeHint")}</p>
      </fieldset>
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("puzzle.feedback")}</legend>
        <div className="seg" role="group" aria-label={t("puzzle.feedback")}>
          <button className="seg__opt" type="button" aria-pressed={d.inPlace} onClick={() => set({ inPlace: true })}>{t("puzzle.feedbackInPlace")}</button>
          <button className="seg__opt" type="button" aria-pressed={!d.inPlace} onClick={() => set({ inPlace: false })}>{t("puzzle.feedbackNone")}</button>
        </div>
      </fieldset>
    </>
  );
}

export function PasswordFields({ d, set, tried }: Props) {
  const locale = useLocale();
  const words = wordsOf(d.words);
  const bad = tried ? wordsBad(words) : null;
  const first = words[0] ? [...words[0]].length : 5;
  const [letters, setLetters] = useState(FILL_LENGTHS.includes(first) ? first : 5);
  const fill = () => set({ words: fillWords(locale, letters, Math.max(10, Math.min(16, words.length)), words).join(" ") });
  return (
    <fieldset className="fieldset">
      <legend className="fieldset__legend">{t("puzzle.words")}</legend>
      <div className="field">
        <div className="field__head"><label className="field__label" htmlFor="pz-words">{t("puzzle.wordsLabel")}</label><span className="char-count">{t("puzzle.wordsCountOf", { n: words.length })}</span></div>
        <textarea className="input input--area puzzle-words" id="pz-words" rows={4} value={d.words} aria-invalid={!!bad || undefined} onChange={(e) => set({ words: e.target.value.toLocaleUpperCase() })} />
        {bad && <FieldError text={t(bad)} />}
      </div>
      <div className="side-block__actions pw-fill">
        <label className="field__label" htmlFor="pz-letters">{t("puzzle.letters")}</label>
        <select className="input input--compact select puzzle-letters" id="pz-letters" value={letters} onChange={(e) => setLetters(+e.target.value)}>
          {FILL_LENGTHS.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <button className="btn btn--secondary btn--compact" type="button" onClick={fill}><Icon id="act.add" /><span>{t("puzzle.fill")}</span></button>
      </div>
      <p className="side-block__hint">{t("puzzle.wordsHint")}</p>
      <div className="field">
        <label className="field__label" htmlFor="pz-password">{t("puzzle.password")}</label>
        <select className="input input--compact select" id="pz-password" value={words.includes(d.password) ? d.password : ""} onChange={(e) => set({ password: e.target.value })}>
          <option value="">{t("puzzle.passwordRandom")}</option>
          {[...new Set(words)].map((w) => <option key={w} value={w}>{w}</option>)}
        </select>
      </div>
    </fieldset>
  );
}

/** DIALS: 1–5 dials, each a target from 0 to 100 and how far off still counts as SET. */
export function DialsFields({ d, set, tried }: Props) {
  const at = (i: number, patch: Partial<Draft["dials"][number]>) => set({ dials: d.dials.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  return (
    <fieldset className="fieldset">
      <legend className="fieldset__legend">{t("puzzle.dialsLegend")}</legend>
      <ol className="b-list dial-edit">
        {d.dials.map((x, i) => {
          const bad = tried && (whole(x.target, 0, 100) === null || whole(x.tolerance, 0, 25) === null);
          return (
            <li key={i} className="dial-edit__row">
              <span className="field__label">{t("puzzle.dialN", { n: i + 1 })}</span>
              <label className="visually-hidden" htmlFor={`pz-dial-${i}`}>{t("puzzle.dialTargetOf", { n: i + 1 })}</label>
              <input className="input input--compact" id={`pz-dial-${i}`} inputMode="numeric" value={x.target} aria-invalid={bad || undefined} placeholder={t("puzzle.dialTarget")} onChange={(e) => at(i, { target: e.target.value })} />
              <span>±</span>
              <label className="visually-hidden" htmlFor={`pz-tol-${i}`}>{t("puzzle.dialToleranceOf", { n: i + 1 })}</label>
              <input className="input input--compact" id={`pz-tol-${i}`} inputMode="numeric" value={x.tolerance} aria-invalid={bad || undefined} onChange={(e) => at(i, { tolerance: e.target.value })} />
              <button className="icon-btn icon-btn--ghost" type="button" disabled={d.dials.length <= 1} aria-label={t("puzzle.dialRemove", { n: i + 1 })} onClick={() => set({ dials: d.dials.filter((_, j) => j !== i) })}><Icon id="act.delete" /></button>
              {bad && <FieldError text={t("puzzle.dialBad")} />}
            </li>
          );
        })}
      </ol>
      <div className="side-block__actions">
        <button className="btn btn--secondary btn--compact" type="button" disabled={d.dials.length >= 5} onClick={() => set({ dials: [...d.dials, { target: "50", tolerance: "3" }] })}><Icon id="act.add" /><span>{t("puzzle.dialAdd")}</span></button>
      </div>
      <p className="side-block__hint">{t("puzzle.dialsHint")}</p>
    </fieldset>
  );
}

export function WiresFields({ d, set, tried, timed }: Props & { timed: boolean }) {
  const secsBad = d.wrong === "secs" && (whole(d.wrongS, 5, PUZ.lockS) === null || (tried && !timed));
  const toggle = (i: number) => set({ cut: d.cut.includes(i) ? d.cut.filter((x) => x !== i) : [...d.cut, i] });
  // A wire taken out moves the ones after it up a place, and their marks with them.
  const drop = (i: number) => set({ wires: d.wires.filter((_, j) => j !== i), cut: d.cut.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)) });
  return (
    <fieldset className="fieldset">
      <legend className="fieldset__legend">{t("puzzle.wiresLegend")}</legend>
      <ol className="b-list wire-edit">
        {d.wires.map((c, i) => (
          <li key={i} className="wire-edit__row">
            <span className={`wire-swatch wire--${c}`} aria-hidden="true" />
            <label className="visually-hidden" htmlFor={`pz-wire-${i}`}>{t("puzzle.wireN", { n: i + 1 })}</label>
            <select className="input input--compact select" id={`pz-wire-${i}`} value={c} onChange={(e) => set({ wires: d.wires.map((x, j) => (j === i ? (e.target.value as WireColor) : x)) })}>
              {WIRE_COLORS.map((x) => <option key={x} value={x}>{`${i + 1} · ${t(`puzzle.wire.${x}`)}`}</option>)}
            </select>
            <label className="check-row"><input className="check" type="checkbox" checked={d.cut.includes(i)} onChange={() => toggle(i)} /><span>{t("puzzle.cutIt", { n: i + 1 })}</span></label>
            <span>{d.ordered && d.cut.includes(i) && <span className="tag">{t("puzzle.cutStep", { n: d.cut.indexOf(i) + 1 })}</span>}</span>
            <button className="icon-btn icon-btn--ghost" type="button" disabled={d.wires.length <= 3} aria-label={t("puzzle.wireRemove", { n: i + 1 })} onClick={() => drop(i)}><Icon id="act.delete" /></button>
          </li>
        ))}
      </ol>
      <div className="side-block__actions">
        <button className="btn btn--secondary btn--compact" type="button" disabled={d.wires.length >= 6} onClick={() => set({ wires: [...d.wires, WIRE_COLORS[d.wires.length % 6]!] })}><Icon id="act.add" /><span>{t("puzzle.wireAdd")}</span></button>
      </div>
      {tried && !d.cut.length && <FieldError text={t("puzzle.cutNeeded")} />}
      <label className="check-row"><input className="check" type="checkbox" checked={d.ordered} onChange={(e) => set({ ordered: e.target.checked })} /><span>{t("puzzle.ordered")}</span></label>
      <p className="side-block__hint">{t(d.ordered ? "puzzle.orderedHint" : "puzzle.anyOrderHint")}</p>
      <div className="field">
        <span className="field__label" id="pz-wrong">{t("puzzle.wrongCut")}</span>
        <div className="seg" role="group" aria-labelledby="pz-wrong">
          {(["try", "fail", "secs"] as const).map((w) => <button key={w} className="seg__opt" type="button" aria-pressed={d.wrong === w} onClick={() => set({ wrong: w })}>{t(`puzzle.wrong.${w}`)}</button>)}
        </div>
      </div>
      {d.wrong === "secs" && (
        <div className="field">
          <label className="field__label" htmlFor="pz-wrong-s">{t("puzzle.wrongSecs")}</label>
          <input className="input input--compact" id="pz-wrong-s" inputMode="numeric" value={d.wrongS} aria-invalid={secsBad || undefined} onChange={(e) => set({ wrongS: e.target.value })} />
          {secsBad && <FieldError text={t(timed ? "puzzle.wrongSecsBad" : "puzzle.wrongNeedsClock", { max: PUZ.lockS })} />}
        </div>
      )}
    </fieldset>
  );
}

/** The clue card: text, a picture (uploaded as a mail's, re-encoded as a PNG here), and this run's answer on it. */
export function ClueFields({ d, set }: { d: Draft; set: (patch: Partial<Draft>) => void }) {
  const { roomId } = useRoom();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (!isImage(file)) return setFailed(t("mail.error.BAD_TYPE"));
    setBusy(true);
    setFailed(null);
    const alt = file.name.replace(/\.[^.]+$/, "").slice(0, LIMITS.mail.alt);
    const got = await upload(roomId, { file, alt });
    setBusy(false);
    if ("code" in got) return setFailed(mailFail(got.code, got.body));
    set({ clueImage: { kind: "image", name: `${alt || "clue"}.png`.slice(0, LIMITS.mail.fileName), alt, url: got.url, bytes: got.bytes } });
  };
  return (
    <fieldset className="fieldset">
      <legend className="fieldset__legend">{t("puzzle.clue")}</legend>
      <div className="field">
        <div className="field__head"><label className="field__label" htmlFor="pz-clue">{t("puzzle.clueText")}</label><span className="char-count">{`${d.clueText.length} / ${PUZ.clue}`}</span></div>
        <textarea className="input input--area" id="pz-clue" rows={3} maxLength={PUZ.clue} value={d.clueText} onChange={(e) => set({ clueText: e.target.value })} />
      </div>
      {d.clueImage ? (
        <div className="clue-pic">
          <img className="clue-pic__img" src={d.clueImage.url} alt={d.clueImage.alt} />
          <div className="field">
            <label className="field__label" htmlFor="pz-clue-alt">{t("puzzle.clueAlt")}</label>
            <input className="input input--compact" id="pz-clue-alt" maxLength={LIMITS.mail.alt} value={d.clueImage.alt} onChange={(e) => set({ clueImage: { ...d.clueImage!, alt: e.target.value } })} />
          </div>
          <button className="btn btn--ghost btn--compact" type="button" onClick={() => set({ clueImage: null })}><Icon id="act.delete" /><span>{t("puzzle.clueDropPic")}</span></button>
        </div>
      ) : (
        <label className="btn btn--sm btn--secondary">
          <Icon id="act.upload" /><span>{t(busy ? "mail.sending" : "puzzle.cluePic")}</span>
          <input className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={busy} onChange={(e) => void pick(e.target.files?.[0])} />
        </label>
      )}
      {failed && <FieldError text={failed} />}
      <label className="check-row"><input className="check" type="checkbox" checked={d.clueAnswer} onChange={(e) => set({ clueAnswer: e.target.checked })} /><span>{t("puzzle.clueAnswer")}</span></label>
      <p className="side-block__hint">{t("puzzle.clueHint")}</p>
    </fieldset>
  );
}
