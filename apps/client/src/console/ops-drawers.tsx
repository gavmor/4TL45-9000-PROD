import { useRef, useState, type CSSProperties, type ReactNode, type SyntheticEvent } from "react";
import { type TAdv, type TRoomState, isGone } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { Modal } from "./console.js";
import { failWords, timeOf, useRoom } from "./frame.js";
import { crewOf, targetLine, type Crew } from "./ops-crew.js";
import { usePack } from "./pack.js";
import { CLASS_ICON } from "./room.js";

// W-03's drawers: the shell (Esc closes, Ctrl ↵ confirms, focus stays inside), the targets every one of them picks
// from, and DEMAND A ROLL (ROL-04) and CALL A PANIC CHECK (PAN-03).


export function Drawer({ title, meta, icon, wide, onClose, onSubmit, foot, children }: {
  title: string;
  /** Beside the title: "21:14 · OKAFOR". */
  meta?: string;
  icon: IconId;
  wide?: boolean;
  onClose: () => void;
  /** Ctrl ↵ and the footer's submit button. While its answer is on the way, another submit is ignored. */
  onSubmit?: () => Promise<unknown> | void;
  foot: ReactNode;
  children: ReactNode;
}) {
  // One submit at a time: a double click or a repeated Ctrl ↵ before the first answer once dealt the same hit twice.
  const busy = useRef(false);
  const run = async () => {
    if (!onSubmit || busy.current) return;
    busy.current = true;
    try {
      await onSubmit();
    } finally {
      busy.current = false;
    }
  };
  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    void run();
  };
  return (
    <Modal drawer onClose={onClose}>
      <form className={wide ? "drawer drawer--wide" : "drawer"} role="dialog" aria-modal="true" aria-labelledby="dlg-h" noValidate onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          if ((e.ctrlKey || e.metaKey) && onSubmit) {
            e.preventDefault();
            void run();
          } else if (e.target instanceof HTMLInputElement) {
            // Ctrl ↵ applies a drawer, as its button says: a reflexive Enter after typing an amount must not deal the
            // damage (or call the panic) before the breakdown has been read.
            e.preventDefault();
          }
        }}>
        <header className="drawer__head">
          <h2 className="drawer__title" id="dlg-h"><Icon id={icon} /><span>{title}</span></h2>
          {meta && <span className="kbd-hint">{meta}</span>}
          <div className="drawer__close">
            <span className="kbd-hint"><kbd className="kbd">Esc</kbd></span>
            <button className="icon-btn" type="button" aria-label={t("frame.close")} onClick={onClose}><Icon id="act.close" /></button>
          </div>
        </header>
        <div className="drawer__body">{children}</div>
        <footer className="drawer__foot">{foot}</footer>
      </form>
    </Modal>
  );
}

export const CancelButton = ({ onClose, label = t("registry.cancel"), primary }: { onClose: () => void; label?: string; primary?: boolean }) => (
  <button className={primary ? "btn btn--primary btn--compact" : "btn btn--ghost btn--compact"} type="button" onClick={onClose} data-autofocus={primary || undefined}>
    <span>{label}</span><kbd className="kbd">Esc</kbd>
  </button>
);

/** The crew a drawer can act on: in play, not dead. */
export const targetsOf = (state: TRoomState) => crewOf(state).filter((x) => !isGone(x.character));

export function Targets({ crew, picked, onChange, everyone }: {
  crew: Crew[];
  picked: string[];
  onChange: (ids: string[]) => void;
  /** Demand and panic offer EVERYONE IN PLAY, which also takes whoever joins later. */
  everyone?: { on: boolean; set: (on: boolean) => void };
}) {
  const toggle = (id: string) => onChange(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return (
    <fieldset className="fieldset">
      <legend className="fieldset__legend"><span>{t("ops.targets")}</span></legend>
      {everyone && (
        <button className="switch" type="button" role="switch" aria-checked={everyone.on} onClick={() => everyone.set(!everyone.on)}>
          <span className="switch__track"><span className="switch__thumb" /></span><span>{t("ops.everyone")}</span>
        </button>
      )}
      <div className="choice-grid choice-grid--cols">
        {crew.map((x) => (
          <button key={x.character.id} className={x.seat.connected ? "choice" : "choice choice--offline"} type="button" aria-pressed={everyone?.on || picked.includes(x.character.id)}
            disabled={everyone?.on} onClick={() => toggle(x.character.id)}>
            <span className="choice__mark" />
            {CLASS_ICON[x.character.classId] && <Icon id={CLASS_ICON[x.character.classId]!} />}
            <span className="choice__text">{x.character.name}<span className="choice__sub">{targetLine(x)}</span></span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const WHAT = [
  ["stat", "strength", "stat.strength"], ["stat", "speed", "stat.speed"], ["stat", "intellect", "stat.intellect"], ["stat", "combat", "stat.combat"],
  ["save", "sanity", "save.sanity"], ["save", "fear", "save.fear"], ["save", "body", "save.body"], ["rest", null, "roll.rest"]
] as const;

export function DemandDrawer({ state, initial, preset, onClose }: { state: TRoomState; initial: string[]; preset?: string; onClose: () => void }) {
  const { send } = useRoom();
  const crew = targetsOf(state);
  const [everyone, setEveryone] = useState(initial.length === 0);
  const [picked, setPicked] = useState(initial);
  // ROL-08's /demand names a stat or save (rest for the rest save).
  const [what, setWhat] = useState(Math.max(0, WHAT.findIndex((w) => (w[1] ?? "rest") === preset)));
  const [skill, setSkill] = useState(true);
  const [advantage, setAdvantage] = useState<TAdv>("none");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The demand this drawer sent, as its ack names it: one issued meanwhile (another console) is never the one followed.
  const [sent, setSent] = useState<string | null>(null);
  const [kind, key] = [WHAT[what]![0], WHAT[what]![1]];
  // §5.8, PAN-05: with an Android in play, a Fear Save offers [−] for the crew close to it, picked by the Warden.
  const pack = usePack();
  const android = (x: Crew) => (pack?.classes.find((k) => k.id === x.character.classId)?.trauma.key ?? x.character.classId) === "android";
  const androids = crew.filter(android);
  const nearby = crew.filter((x) => !android(x) && (everyone || picked.includes(x.character.id)));
  const [close, setClose] = useState<string[]>([]);
  const fear = kind === "save" && key === "fear" && androids.length > 0 && nearby.length > 0;

  const submit = async () => {
    setError(null);
    const chosen = crew.filter((x) => picked.includes(x.character.id));
    if (!everyone && chosen.length === 0) return setError("NO_CREW");
    const request = { kind, key, skillAllowed: kind === "rest" ? false : skill, advantage, label: label.trim() };
    const disSeatIds = fear ? nearby.filter((x) => close.includes(x.character.id)).map((x) => x.seat.id) : [];
    const ack = await send("roll:demand", { seatIds: everyone ? "all" : chosen.map((x) => x.seat.id), request, ...(disSeatIds.length ? { disSeatIds } : {}) });
    if (ack.ok) setSent(ack.id ?? null);
    else setError(ack.code);
  };

  if (sent) return <DemandProgress state={state} demandId={sent} onClose={onClose} />;
  const whatLabel = (i: number) => (WHAT[i]![0] === "rest" ? t("ops.restSave") : WHAT[i]![0] === "save" ? t("ops.roll.save", { key: t(`score.${WHAT[i]![1]}`) }) : t(`score.${WHAT[i]![1]}`));
  return (
    <Drawer title={t("ops.demandRoll")} icon="roll.demand" onClose={onClose} onSubmit={submit}
      foot={<><CancelButton onClose={onClose} /><button className="btn btn--primary btn--compact" type="submit"><Icon id="roll.demand" /><span>{t("ops.sendDemand")}</span><kbd className="kbd">Ctrl ↵</kbd></button></>}>
      {error && <Problem code={error} />}
      <Targets crew={crew} picked={picked} onChange={setPicked} everyone={{ on: everyone, set: setEveryone }} />
      <fieldset className="fieldset">
        <legend className="fieldset__legend"><span>{t("ops.whatToRoll")}</span></legend>
        <div className="choice-grid choice-grid--cols" role="radiogroup" aria-label={t("ops.whatToRoll")}>
          {WHAT.map(([, , icon], i) => (
            <button key={i} className="choice" type="button" role="radio" aria-checked={what === i} onClick={() => setWhat(i)}><Icon id={icon} /><span>{whatLabel(i)}</span></button>
          ))}
        </div>
      </fieldset>
      {fear && (
        <fieldset className="fieldset">
          <legend className="fieldset__legend"><span>{t("ops.androidClose", { names: androids.map((x) => x.character.name).join(", ") })}</span></legend>
          <div className="choice-grid choice-grid--cols">
            {nearby.map((x) => (
              <button key={x.character.id} className="choice" type="button" aria-pressed={close.includes(x.character.id)}
                onClick={() => setClose((ids) => (ids.includes(x.character.id) ? ids.filter((id) => id !== x.character.id) : [...ids, x.character.id]))}>
                <span className="choice__mark" /><span className="choice__text">{x.character.name}</span>
              </button>
            ))}
          </div>
          <p className="help">{t("ops.androidHelp")}</p>
        </fieldset>
      )}
      <div className="field-row">
        <fieldset className="fieldset">
          <legend className="fieldset__legend"><span>{t("ops.skill")}</span></legend>
          <button className="switch" type="button" role="switch" aria-checked={kind !== "rest" && skill} disabled={kind === "rest"} onClick={() => setSkill((s) => !s)}>
            <span className="switch__track"><span className="switch__thumb" /></span><span>{t("ops.skillAllowed")}</span>
          </button>
        </fieldset>
        <fieldset className="fieldset">
          <legend className="fieldset__legend"><span>{t("ops.advantage")}</span></legend>
          <AdvantageSeg value={advantage} onChange={setAdvantage} />
        </fieldset>
      </div>
      <div className="field">
        <label className="field__label" htmlFor="dm-label">{t("ops.labelPlayersSee")}</label>
        <input className="input" id="dm-label" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} />
        <span className="char-count">{label.length} / 40</span>
      </div>
    </Drawer>
  );
}

export function AdvantageSeg({ value, onChange }: { value: TAdv; onChange: (a: TAdv) => void }) {
  return (
    <div className="seg seg--icons" role="group" aria-label={t("ops.advantage")}>
      {(["none", "adv", "dis"] as const).map((a) => (
        <button key={a} className="seg__opt" type="button" aria-pressed={value === a} onClick={() => onChange(a)}>
          {a === "none" ? <span>{t("ops.none")}</span> : <><Icon id={a === "adv" ? "roll.advantage" : "roll.disadvantage"} />{a === "adv" ? "[+]" : "[−]"}</>}
        </button>
      ))}
    </div>
  );
}

function Problem({ code }: { code: string }) {
  const known = code === "NO_CREW" || code === "QUEUE_FULL";
  const [title, text] = known ? [t(`ops.error.${code}`), t(`ops.error.${code}Text`)] : failWords(code);
  return (
    <div className="inline-error" role="alert"><Icon id="roll.panic" /><span>
      <strong>{title}</strong> · <span>{text}</span>
    </span></div>
  );
}

/** After SEND: the answers arrive as rolls carrying the demand's id (W-03-demand waiting / answered). */
function DemandProgress({ state, demandId, onClose }: { state: TRoomState; demandId: string; onClose: () => void }) {
  const locale = useLocale();
  const d = state.demands.find((x) => x.id === demandId);
  // Cleared while followed (a new session, from another console): nothing to draw. OPS opens each drawer afresh, so R
  // then brings a new one (closing it from an effect raced an R pressed in between).
  if (!d) return null;
  const r = d.request;
  const rows = d.seatIds.map((seatId) => {
    const seat = state.seats.find((s) => s.id === seatId);
    const character = crewOf(state).find((x) => x.seat.id === seatId)?.character;
    // Answered is the demand's own record; the roll shows its dice while the log holds it. The Warden may roll the
    // answer for the character, signed by the Warden's seat.
    const roll = state.rolls.find((x) => x.demandId === d.id && (x.seatId === seatId || (character !== undefined && x.characterId === character.id)));
    // A seat close to an Android rolls with a [−] more (§5.8).
    return { seatId, name: character?.name ?? seat?.displayName ?? "—", online: seat?.connected ?? false, roll, answered: d.doneBy.includes(seatId), close: !!d.disSeatIds?.includes(seatId) };
  });
  const done = rows.filter((x) => x.answered).length;
  const what = r.kind === "rest" ? t("ops.restSave") : r.kind === "save" ? t("ops.roll.save", { key: t(`score.${r.key}`) }) : t(`score.${r.key}`);
  const meta = [what, r.skillAllowed ? t("ops.skillAllowed") : null, r.advantage === "adv" ? "[+]" : r.advantage === "dis" ? "[−]" : null, t("ops.sentAt", { time: timeOf(d.ts, locale) })].filter(Boolean).join(" · ");
  return (
    <Drawer title={t("ops.demandRoll")} icon="roll.demand" onClose={onClose}
      foot={<>{done < rows.length && <span className="drawer__foot-note"><span>{t("ops.demandKeepsUpdating")}</span></span>}<CancelButton onClose={onClose} label={t("frame.close")} primary /></>}>
      <div className="inline-error" style={{ borderColor: "var(--c-line-strong)", background: "none" }}>
        <Icon id="roll.demand" className="px-icon px-icon--warning" />
        <span>{r.label && <><strong style={{ color: "var(--c-ink)" }}>{r.label.toUpperCase()}</strong> · </>}<span>{meta}</span></span>
      </div>
      <div className="progress-line" style={{ "--p": `${rows.length ? Math.round((done / rows.length) * 100) : 0}%` } as CSSProperties}>
        <span>{done} / {rows.length}</span><span className="progress-line__bar" /><span>{t("ops.answered")}</span>
      </div>
      <ul className="answer-list" aria-live="polite">
        {rows.map((x) => (
          <li key={x.seatId} className={x.answered ? "answer" : "answer answer--waiting"}>
            <span className="answer__name">{x.name}{x.close && " [−]"}</span>
            <span className="answer__dice">{x.roll ? `d100 ${x.roll.dice.join(" · ")}${x.roll.kept !== null && x.roll.dice.length > 1 ? ` ${t("ops.keep")} ${x.roll.kept}` : ""}${x.roll.target !== null ? ` · < ${x.roll.target}` : ""}` : !x.answered && !x.online ? <span>{t("ops.offlineRollsWhenBack")}</span> : null}</span>
            {x.roll?.outcome ? <Outcome outcome={x.roll.outcome} />
              : x.answered ? <span className="outcome"><Icon id="act.confirm" /><span>{t("ops.answeredOne")}</span></span>
              : <span className="outcome outcome--waiting"><Icon id="sys.clock" /><span>{t("ops.waiting")}</span></span>}
          </li>
        ))}
      </ul>
    </Drawer>
  );
}

const OUTCOME = { critSuccess: ["crit-success", "roll.crit_success"], success: ["success", "roll.success"], failure: ["failure", "roll.failure"], critFailure: ["crit-failure", "roll.crit_failure"] } as const;
export function Outcome({ outcome }: { outcome: keyof typeof OUTCOME }) {
  const [cls, icon] = OUTCOME[outcome];
  return <span className={`outcome outcome--${cls}`}><Icon id={icon} /><span>{t(`ops.outcome.${outcome}`)}</span></span>;
}

export function PanicDrawer({ state, initial, onClose }: { state: TRoomState; initial: string[]; onClose: () => void }) {
  const { send } = useRoom();
  const crew = targetsOf(state);
  // Nobody named (ROL-08's /panic all) is everyone in play.
  const [everyone, setEveryone] = useState(initial.length === 0);
  const [picked, setPicked] = useState(initial);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const count = everyone ? crew.length : crew.filter((x) => picked.includes(x.character.id)).length;
  const submit = async () => {
    setError(null);
    if (count === 0) return setError("NO_CREW");
    const ack = await send("panic:call", { characterIds: everyone ? "all" : picked.filter((id) => crew.some((x) => x.character.id === id)), reason: reason.trim() });
    if (ack.ok) onClose();
    else setError(ack.code);
  };
  return (
    <Drawer title={t("ops.callPanicTitle")} icon="roll.panic" onClose={onClose} onSubmit={submit}
      foot={<><CancelButton onClose={onClose} /><button className="btn btn--danger-solid btn--compact" type="submit"><Icon id="roll.panic" /><span>{t("ops.callPanicN", { n: count })}</span><kbd className="kbd">Ctrl ↵</kbd></button></>}>
      <p className="modal__text">{t("ops.panicHow")}</p>
      {error && <Problem code={error} />}
      <Targets crew={crew} picked={picked} onChange={setPicked} everyone={{ on: everyone, set: setEveryone }} />
      <div className="field">
        <label className="field__label" htmlFor="pn-reason">{t("ops.reasonPlayersSee")}</label>
        <input className="input" id="pn-reason" value={reason} maxLength={80} onChange={(e) => setReason(e.target.value)} />
        <span className="char-count">{reason.length} / 80</span>
      </div>
    </Drawer>
  );
}
