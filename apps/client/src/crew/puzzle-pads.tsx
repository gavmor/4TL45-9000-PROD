import { type ReactNode, useEffect, useRef, useState } from "react";
import { wiresCut, type TPuzzleRun } from "@4tl45/shared";
import { t } from "../i18n.js";

// What the solver works on, for each type of puzzle (issue #13, PUZ-03, PUZ-07), drawn as the device it is (Andrés,
// 2026-11-21; no design board): a riveted KEYPAD with its LCD, PASSWORD's memory dump, WIRES' terminal block, DIALS'
// knobs; the clue card a printed slip. Each pick is sent with ENTER, TRY or CUT. A watcher sees the same with nothing to
// press. The phone holds no answer: every try goes to the server (puzzle.tsx).

type Pad = { r: TPuzzleRun; state: string; canMove: boolean; solver: boolean; move: (input: string) => Promise<void>; feel: (dial: number, value: number) => void };

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "del", "0", "enter"] as const;

/** A wire by its place and colour: "3 · RED". */
export const wireName = (r: Pick<TPuzzleRun, "view">, at: number) => `${at + 1} · ${t(`puzzle.wire.${r.view.wires?.[at] ?? "red"}`)}`;
/** A move as it reads: a wire by its name, digits and words as typed. */
export const moveText = (r: TPuzzleRun, input: string) => (r.type === "wires" ? wireName(r, Number(input)) : r.type === "dials" ? input.split(",").join(" · ") : input);
/** A move's result: right, wrong, or how many are in place. */
export const moveResult = (r: TPuzzleRun, m: TPuzzleRun["moves"][number]) =>
  r.type === "wires" ? t(m.ok ? "puzzle.cutSafe" : "puzzle.cutWrong") : r.type === "dials" && !m.ok ? t("puzzle.dialsSet", { n: m.inPlace ?? 0, of: r.view.length }) : m.ok ? t("puzzle.right") : m.inPlace === null ? t("puzzle.wrong") : t("puzzle.inPlace", { n: m.inPlace });
/** An answer as the Warden and a clue card show it: WIRES' places in order, by name. */
export const answerText = (r: Pick<TPuzzleRun, "type" | "view">, code: string) => (r.type === "wires" ? [...code].map((d) => wireName(r, Number(d))).join(" → ") : code);

/** The hints given, in a line: KEYPAD's digits, WIRES' next wires, PASSWORD's words struck. */
export function hintLine(r: TPuzzleRun): string {
  if (r.type === "password") return r.struck?.length ? t(r.struck.length === 1 ? "puzzle.hintStruckOne" : "puzzle.hintStruck", { n: r.struck.length }) : "";
  if (!r.revealed.length) return "";
  if (r.type === "wires") return t("puzzle.hintLine", { list: r.revealed.map((h) => t("puzzle.hintWire", { wire: wireName(r, Number(h.digit)) })).join(" · ") });
  if (r.type === "dials") return t("puzzle.hintLine", { list: r.revealed.map((h) => t("puzzle.hintDial", { n: h.at + 1, v: h.digit })).join(" · ") });
  return t("puzzle.hintLine", { list: r.revealed.map((h) => t("puzzle.hintDigit", { n: h.at + 1, d: h.digit })).join(" · ") });
}

/**
 * The device a pad is built into: a riveted plate with a status lamp (armed, waiting, open, dead). A wrong try flashes
 * it once; the flash is its own element, keyed by the try, so the controls keep their focus.
 */
function Device({ r, state, kind, children }: { r: TPuzzleRun; state: string; kind: string; children: ReactNode }) {
  const last = r.moves.at(-1);
  return (
    <div className={`device device--${kind} device--${state}`}>
      <span className="device__lamp" aria-hidden="true" />
      {last && !last.ok && <span key={r.moves.length} className="device__flash" aria-hidden="true" />}
      {children}
    </div>
  );
}

export function KeypadPad({ r, state, canMove, solver, move }: Pad) {
  const [typed, setTyped] = useState("");
  // The tries keep their place: one landed clears the field.
  useEffect(() => setTyped(""), [r.moves.length]);
  const press = (k: (typeof KEYS)[number]) => {
    if (!canMove) return;
    if (k === "del") return setTyped((s) => s.slice(0, -1));
    if (k !== "enter") return setTyped((s) => (s.length < r.view.length ? s + k : s));
    if (typed.length === r.view.length) void move(typed);
  };
  // The digits, Backspace and Enter on a keyboard, while this is the screen on top.
  const pressRef = useRef(press);
  pressRef.current = press;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || [...document.querySelectorAll(".layer")].at(-1)?.querySelector(".puzzle") == null) return;
      const k = /^\d$/.test(e.key) ? e.key : e.key === "Backspace" ? "del" : e.key === "Enter" && !(e.target instanceof HTMLButtonElement) ? "enter" : null;
      if (!k) return;
      e.preventDefault();
      pressRef.current(k as (typeof KEYS)[number]);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  const slots = Array.from({ length: r.view.length }, (_, i) => typed[i] ?? r.revealed.find((h) => h.at === i)?.digit ?? "");
  const hinted = (i: number) => !typed[i] && r.revealed.some((h) => h.at === i);
  return (
    <Device r={r} state={state} kind="keypad">
      <div className="device__lcd puzzle__display" role="img" aria-label={t("puzzle.entered", { code: slots.map((d) => d || "_").join(" ") })}>
        {slots.map((d, i) => <span key={i} className={hinted(i) ? "puzzle__slot puzzle__slot--hint" : "puzzle__slot"}>{d || "_"}</span>)}
      </div>
      {solver && (
        <div className="keypad" role="group" aria-label={t("puzzle.keypad")}>
          {KEYS.map((k) => (
            <button key={k} className={`keypad__key${k === "enter" ? " keypad__key--enter" : k === "del" ? " keypad__key--del" : ""}`} type="button" disabled={!canMove || (k === "enter" && typed.length !== r.view.length)} aria-label={k === "del" ? t("puzzle.del") : k === "enter" ? t("puzzle.enter") : k} onClick={() => press(k)}>
              {k === "del" ? t("puzzle.delShort") : k === "enter" ? t("puzzle.enter") : k}
            </button>
          ))}
        </div>
      )}
    </Device>
  );
}

/** Line noise around a word in the dump: the same for a run every time it draws, so nothing jumps on a re-render. */
const NOISE = "!@#$%^&*()[]{}<>?/;:.,|=+-_'\"";
function noise(seed: string, n: number): string {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return Array.from({ length: n }, (_, i) => NOISE[((h >>> (i % 24)) + i * 7) % NOISE.length]).join("");
}

/** PASSWORD: a memory dump, each word in its line of noise; pick one, and TRY sends it. */
export function PasswordPad({ r, state, canMove, solver, move }: Pad) {
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [r.moves.length]);
  const tried = (w: string) => r.moves.findLast((m) => m.input === w);
  return (
    <Device r={r} state={state} kind="term">
      <div className="term">
        <ul className="term__dump" aria-label={t("puzzle.words")}>
          {(r.view.words ?? []).map((w, i) => {
            const struck = r.struck?.includes(i);
            const m = tried(w);
            return (
              <li key={w} className="term__line">
                <span className="term__addr" aria-hidden="true">{`0x${(0xf4a0 + i * 12).toString(16).toUpperCase()}`}</span>
                <span className="term__noise" aria-hidden="true">{noise(`${r.id}${i}a`, 3)}</span>
                <button className={`term__word${struck ? " term__word--struck" : ""}${m ? " term__word--tried" : ""}`} type="button" disabled={!solver || !canMove || struck} aria-pressed={picked === w}
                  aria-label={struck ? t("puzzle.wordStruck", { w }) : m ? t("puzzle.wordTried", { w, n: m.inPlace ?? 0 }) : w} onClick={() => setPicked(w)}>
                  {struck ? ".".repeat([...w].length) : w}
                </button>
                <span className="term__noise" aria-hidden="true">{noise(`${r.id}${i}b`, 3)}</span>
                {m && !struck && <span className="term__mark" aria-hidden="true">{`${m.inPlace ?? 0}/${r.view.length}`}</span>}
              </li>
            );
          })}
        </ul>
        <p className="term__prompt" aria-hidden="true">{`> ${picked ?? ""}`}<span className="term__cursor" /></p>
      </div>
      {solver && (
        <button className="btn btn--primary btn--block puzzle__go" type="button" disabled={!canMove || !picked} onClick={() => picked && void move(picked)}>
          {picked ? t("puzzle.tryWord", { w: picked }) : t("puzzle.pickWord")}
        </button>
      )}
    </Device>
  );
}

/** WIRES: a terminal block, each cable sagging between its two posts; a cut one hangs apart, its copper showing. */
export function WiresPad({ r, state, canMove, solver, move }: Pad) {
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [r.moves.length]);
  const cut = wiresCut(r);
  return (
    <Device r={r} state={state} kind="wires">
      <ul className="wires" aria-label={t("puzzle.wiresLegend")}>
        {(r.view.wires ?? []).map((c, i) => {
          const isCut = cut.includes(i);
          return (
            <li key={i}>
              <button className={`wire wire--${c}${isCut ? " wire--cut" : ""}`} type="button" disabled={!solver || !canMove || isCut} aria-pressed={picked === i} onClick={() => setPicked(i)}
                aria-label={isCut ? t("puzzle.wireCutName", { wire: wireName(r, i) }) : t("puzzle.wireNamed", { wire: wireName(r, i) })}>
                <span className="wire__post" aria-hidden="true">{i + 1}</span>
                <svg className="wire__run" viewBox="0 0 240 28" preserveAspectRatio="none" aria-hidden="true">
                  {isCut ? (
                    <>
                      <path className="wire__cable" d="M0 10 C 40 22, 80 24, 104 24" />
                      <path className="wire__cable" d="M136 24 C 160 24, 200 22, 240 10" />
                      <path className="wire__copper" d="M104 24 L 112 23 M 128 23 L 136 24" />
                      <path className="wire__spark" d="M114 14 L 108 6 M 120 13 L 121 3 M 126 14 L 133 7" />
                    </>
                  ) : (
                    <path className="wire__cable" d="M0 10 C 60 26, 180 26, 240 10" />
                  )}
                </svg>
                <span className="wire__post" aria-hidden="true" />
                <span className="wire__name">{t(`puzzle.wire.${c}`)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {solver && (
        <button className="btn btn--primary btn--block puzzle__go" type="button" disabled={!canMove || picked === null} onClick={() => picked !== null && void move(String(picked))}>
          {picked !== null ? t("puzzle.cutWire", { wire: wireName(r, picked) }) : t("puzzle.pickWire")}
        </button>
      )}
    </Device>
  );
}

/** A dial's face: ticks every 10 over three quarters of a turn, the knob, and its pointer at `value`. */
function Knob({ value }: { value: number }) {
  const at = (v: number, radius: number) => {
    const a = ((-225 + v * 2.7) * Math.PI) / 180;
    return [50 + radius * Math.cos(a), 50 + radius * Math.sin(a)] as const;
  };
  return (
    <svg className="knob" viewBox="0 0 100 100" aria-hidden="true">
      {Array.from({ length: 11 }, (_, i) => {
        const [x1, y1] = at(i * 10, 47);
        const [x2, y2] = at(i * 10, i % 5 === 0 ? 39 : 42);
        return <line key={i} className="knob__tick" x1={x1} y1={y1} x2={x2} y2={y2} />;
      })}
      <circle className="knob__body" cx="50" cy="50" r="33" />
      <circle className="knob__cap" cx="50" cy="50" r="24" />
      <g className="knob__pointer" style={{ transform: `rotate(${-135 + value * 2.7}deg)` }}>
        <line x1="50" y1="50" x2="50" y2="22" />
      </g>
    </svg>
  );
}

/** DIALS: a knob a dial, turned by its slider; let go, the server says its band (COLD, WARM, HOT, SET); TRY sends them all. */
export function DialsPad({ r, state, canMove, solver, move, feel }: Pad) {
  const turned = r.turned ?? [];
  const [values, setValues] = useState(() => turned.map((x) => x.value));
  // The server's word wins: a HINT sets a dial on its target.
  const key = turned.map((x) => x.value).join(",");
  useEffect(() => setValues(turned.map((x) => x.value)), [key]);
  // Pointer-up, key-up and blur all let go: one turn sends once (a second would meet the 30 s lock it starts).
  const sent = useRef("");
  const letGo = (i: number) => {
    if (values[i] === turned[i]?.value || sent.current === `${i}:${values[i]}`) return;
    sent.current = `${i}:${values[i]}`;
    feel(i, values[i]!);
  };
  return (
    <Device r={r} state={state} kind="dials">
      <ul className="dials" aria-label={t("puzzle.dialsLegend")}>
        {turned.map((x, i) => {
          const band = values[i] === x.value ? x.band : null;
          return (
            <li key={i} className={`dial${band ? ` dial--${band}` : ""}`}>
              <Knob value={values[i] ?? 0} />
              <span className="dial__readout">
                <label className="dial__name" htmlFor={`dial-${r.id}-${i}`}>{t("puzzle.dialN", { n: i + 1 })}</label>
                <span className="dial__value">{values[i]}</span>
                <span className="dial__band">{band ? t(`puzzle.band.${band}`) : "…"}</span>
              </span>
              <input className="dial__range" id={`dial-${r.id}-${i}`} type="range" min={0} max={100} step={1} value={values[i] ?? 0} disabled={!solver || !canMove}
                aria-valuetext={band ? `${values[i]} · ${t(`puzzle.band.${band}`)}` : String(values[i])}
                onChange={(e) => setValues((v) => v.map((y, j) => (j === i ? +e.target.value : y)))} onPointerUp={() => letGo(i)} onKeyUp={() => letGo(i)} onBlur={() => letGo(i)} />
            </li>
          );
        })}
      </ul>
      {solver && <button className="btn btn--primary btn--block puzzle__go" type="button" disabled={!canMove} onClick={() => void move(values.join(","))}>{t("puzzle.tryDials")}</button>}
    </Device>
  );
}

/** The clue card: a printed slip taped down, with the Warden's text, the picture, and this run's answer when it shows one. */
export function ClueCard({ r }: { r: TPuzzleRun }) {
  const c = r.clue;
  if (!c) return null;
  return (
    <section className="clue-card" aria-labelledby={`clue-${r.id}`}>
      <h3 className="clue-card__title" id={`clue-${r.id}`}>{t("puzzle.clue")}</h3>
      {c.text && <p className="clue-card__text">{c.text}</p>}
      {c.image && <img className="clue-card__img" src={c.image.url} alt={c.image.alt} />}
      {c.answer && <p className="clue-card__answer">{t("puzzle.clueAnswerLine", { answer: answerText(r, c.answer) })}</p>}
    </section>
  );
}
