import { useState } from "react";
import type { TAdv, TBookTable, TCharacter, TEffect, TPrompt, TRoomState } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { failLine, timeOf, useRoom } from "./frame.js";
import { ChipEditor, ChipList, reminderText } from "./ops-effects.js";
import { crewOf } from "./ops-crew.js";
import { type TableEntry, bookPage, entryAt, say, usePack, useTables } from "./pack.js";
import { CLASS_ICON } from "./room.js";

// PROMPTS (PAN-01…05, DMG-04, §5.6–5.8, §5.13): the engine proposes, the Warden decides. A prompt never times out:
// CONFIRM acts (with ADJUST's changes), HOLD drops it and rolls nothing. The top one answers to Shift ↵, A and H.

const SCORES = ["strength", "speed", "intellect", "combat", "sanity", "fear", "body"] as const;

export function Prompts({ state }: { state: TRoomState }) {
  const live = state.room.status === "live";
  const prompts = state.prompts;
  return (
    <section className="cpanel cpanel--danger frame ops__prompts" aria-labelledby="prompts-h">
      <div className="cpanel__head">
        <h2 className="cpanel__title" id="prompts-h"><Icon id="roll.panic" /><span>{t("ops.prompts")}</span></h2>
        <span className="cpanel__count">{prompts.length}</span>
        <span className="cpanel__tools"><span className="kbd-hint"><span>{t("ops.neverTimeOut")}</span></span></span>
      </div>
      <div className="cpanel__body" aria-live="polite">
        {!live && prompts.length === 0 ? (
          <Empty title={t("ops.noSession")} text={t("ops.noSessionText")} />
        ) : prompts.length === 0 ? (
          <Empty title={t("ops.noPrompts")} text={t("ops.noPromptsText")} />
        ) : (
          <ul className="prompt-list">
            {prompts.map((p, i) => <PromptItem key={p.id} prompt={p} state={state} top={i === 0} />)}
          </ul>
        )}
      </div>
    </section>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="cpanel-empty">
      <span className="cpanel-empty__title"><Icon id="roll.success" className="px-icon px-icon--nominal" /><span>{title}</span></span>
      <p>{text}</p>
    </div>
  );
}

const num = (v: unknown) => (typeof v === "number" ? v : 0);
const effectsOf = (p: TPrompt) => (Array.isArray(p.payload.effects) ? (p.payload.effects as TEffect[]) : []);

/** What a prompt shows: its kind, reference, entry and text, from the payload and the pack's tables. */
function useReading(p: TPrompt, c: TCharacter | undefined) {
  const pack = usePack();
  const locale = useLocale();
  const tables = useTables();
  const entry = (title: string | undefined, text: string | undefined) => ({
    entry: title ?? t("ops.prompt.noEntry"),
    text: text ?? t("ops.prompt.noEntryText")
  });
  /** A table result: its entry, or, with none (THE BOOK, PRD #91), where to read it; its reference names the page. */
  const read = (table: TBookTable, ref: string, n: number, e: TableEntry | null) => {
    const page = bookPage(pack, table);
    const shown = e ? entry(say(e.title, locale), say(e.text, locale)) : page ? { entry: t("ops.prompt.bookEntry"), text: t("ops.prompt.bookEntryText", { n, page }) } : entry(undefined, undefined);
    return { ref: page ? `${ref} · ${page}` : ref, ...shown };
  };
  const name = c?.name ?? "—";
  switch (p.kind) {
    case "panic": {
      if (p.payload.stage === "due") {
        const note = typeof p.payload.note === "string" && p.payload.note ? `“${p.payload.note}” · ` : "";
        const ref = t(p.reason === "called" ? "ops.prompt.ref.called" : "ops.prompt.ref.critFailure", { n: c?.stress.current ?? 0 });
        return { kind: t("ops.prompt.kind.panicDue"), icon: "roll.panic" as IconId, ref, entry: t("ops.prompt.panicCheck"), text: note + t("ops.prompt.panicDueText") };
      }
      const n = num(p.payload.entry);
      const e = entryAt(tables?.panic, n);
      return { kind: t("ops.prompt.kind.panicResult"), icon: "roll.panic" as IconId, ...read("panic", t("ops.prompt.ref.panic", { n }), n, e) };
    }
    case "panicRequest":
      // PAN-07: the player asked; CONFIRM rolls it as a due one, HOLD declines without a word to them.
      return { kind: t("ops.prompt.kind.panicRequest"), icon: "roll.panic" as IconId, ref: t("ops.prompt.ref.requested", { n: c?.stress.current ?? 0 }), entry: t("ops.prompt.panicCheck"), text: t("ops.prompt.panicRequestText") };
    case "creationRestart":
      // PRD #77: the player asked to start their character over; CONFIRM does, HOLD keeps the sheet.
      return { kind: t("ops.prompt.kind.creationRestart"), icon: "act.reload" as IconId, ref: t("ops.prompt.ref.restart"), entry: t("ops.prompt.restartEntry"), text: t("ops.prompt.restartText", { name }) };
    case "woundEffects": {
      const type = String(p.payload.woundType ?? p.reason);
      const n = num(p.payload.entry);
      const e = entryAt(tables?.wounds?.[type as "gunshot"], n);
      return { kind: t("ops.prompt.kind.wound"), icon: "vit.wound" as IconId, ...read("wounds", t("ops.prompt.ref.wound", { type: t(`ops.woundType.${type}`), n }), n, e) };
    }
    case "deathSave": {
      const n = num(p.payload.result);
      const e = entryAt(tables?.death, n);
      return { kind: t("ops.prompt.kind.deathSave"), icon: "vit.dying" as IconId, ...read("death", t("ops.prompt.ref.deathSave", { n }), n, e) };
    }
    case "trauma": {
      const cls = String(p.payload.trauma);
      return {
        kind: t("ops.prompt.kind.trauma"), icon: (CLASS_ICON[cls] ?? "roll.panic") as IconId, ref: t("ops.prompt.ref.trauma", { cls: cls.toUpperCase() }),
        entry: t(`ops.prompt.trauma.${cls === "marine" ? "marine" : "scientist"}`), text: t(`ops.prompt.trauma.${cls === "marine" ? "marine" : "scientist"}Text`, { name })
      };
    }
    default: {
      const n = num(p.payload.amount);
      return { kind: t("ops.prompt.kind.stressOverflow"), icon: "vit.stress" as IconId, ref: t("ops.prompt.ref.overflow", { total: 20 + n, n }), entry: t("ops.prompt.overflowEntry", { n }), text: t("ops.prompt.overflowText") };
    }
  }
}

function PromptItem({ prompt: p, state, top }: { prompt: TPrompt; state: TRoomState; top: boolean }) {
  const { send } = useRoom();
  const locale = useLocale();
  const pack = usePack();
  const crew = crewOf(state);
  const c = (state.characters as TCharacter[]).find((x) => x.id === p.characterId);
  const read = useReading(p, c);
  const due = p.kind === "panicRequest" || (p.kind === "panic" && p.payload.stage === "due");
  const hasEffects = p.kind === "woundEffects" || p.kind === "deathSave" || (p.kind === "panic" && !due);
  const overflow = p.kind === "stressOverflow";
  const trauma = p.kind === "trauma";
  // Trauma reaches the crew close to the character: everyone else in play unless the Warden narrows it (§5.14).
  const others = crew.filter((x) => x.character.id !== p.characterId && x.character.status !== "dead");
  const [close, setClose] = useState(() => others.map((x) => x.character.id));
  const [adjusting, setAdjusting] = useState(false);
  const [effects, setEffects] = useState<TEffect[]>(() => effectsOf(p));
  const [advantage, setAdvantage] = useState<TAdv>("none");
  const [teamster, setTeamster] = useState(false);
  const [key, setKey] = useState<string | null>(typeof p.payload.key === "string" ? p.payload.key : null);
  const [error, setError] = useState<string | null>(null);
  // The Teamster's [+] is the pack's trauma rule for the class, once a session (§5.8): the server refuses it otherwise.
  const teamsterTrauma = (pack?.classes.find((x) => x.id === c?.classId)?.trauma.key ?? c?.classId) === "teamster";
  const teamsterUsed = c?.traumaUsedInSession === state.room.session;
  // Who is close is judged when CONFIRM is pressed: someone who died since then can't be asked anything.
  const closeNow = close.filter((id) => others.some((x) => x.character.id === id));
  // A Marine's assist: who of them is also close to an Android rolls that Fear Save at [-] (§5.8, deep review R-007).
  const marine = trauma && p.payload.trauma === "marine";
  const isAndroid = (x: TCharacter) => (pack?.classes.find((k) => k.id === x.classId)?.trauma.key ?? x.classId) === "android";
  const androids = others.filter((x) => isAndroid(x.character));
  const [nearAndroid, setNearAndroid] = useState<string[]>([]);
  const disNow = marine && androids.length ? nearAndroid.filter((id) => closeNow.includes(id)) : [];
  const androidNames = androids.map((x) => x.character.name).join(", ");

  const resolve = async (action: "confirm" | "hold") => {
    setError(null);
    if (action === "confirm" && overflow && !key) return setError("PICK_A_SCORE");
    if (action === "confirm" && adjusting && effects.some((e) => e.type === "condition" && !e.name.en.trim())) return setError("UNNAMED_CONDITION");
    const options =
      action === "hold" ? {}
      : due ? { advantage, teamster: teamster && advantage !== "adv" }
      : hasEffects ? (adjusting ? { effects } : {})
      : overflow ? { key }
      : marine ? { seatIds: crew.filter((x) => closeNow.includes(x.character.id)).map((x) => x.seat.id), ...(disNow.length ? { disSeatIds: crew.filter((x) => disNow.includes(x.character.id)).map((x) => x.seat.id) } : {}) }
      : trauma ? { characterIds: closeNow }
      : {};
    const ack = await send("prompt:resolve", { promptId: p.id, action, ...options });
    if (!ack.ok) setError(ack.code);
  };
  const cancelAdjust = () => {
    setAdjusting(false);
    setEffects(effectsOf(p));
    setAdvantage("none");
    setTeamster(false);
    setClose(others.map((x) => x.character.id));
    setNearAndroid([]);
  };
  const names = others.filter((x) => close.includes(x.character.id)).map((x) => x.character.name).join(", ") || "—";

  return (
    <li className="prompt" data-prompt={p.id} onKeyDown={(e) => {
      if (e.key === "Escape" && adjusting) {
        e.preventDefault();
        cancelAdjust();
      }
    }}>
      <div className="prompt__head">
        <span className="prompt__kind"><Icon id={read.icon} /><span>{read.kind}</span></span>
        <span className="prompt__who">{c?.name ?? "—"}</span>
        {adjusting && <span className="kbd-hint"><span>{t("ops.adjusting")}</span></span>}
        <time className="prompt__time">{timeOf(p.ts, locale)}</time>
      </div>
      <h3 className="prompt__entry"><span className="prompt__ref">{read.ref}</span> <span>{read.entry}</span></h3>
      {!adjusting && <p className="prompt__text">{read.text}</p>}
      {hasEffects && (adjusting ? <ChipEditor effects={effects} onChange={setEffects} /> : <ChipList effects={effects} />)}
      {trauma && !adjusting && (
        <ul className="chip-list"><li className="chip chip--effect">
          <Icon id={p.payload.trauma === "marine" ? "save.fear" : "vit.stress"} />
          <span>{t(p.payload.trauma === "marine" ? "ops.prompt.fearSaveFor" : "ops.prompt.stressFor", { names })}</span>
        </li>
        {disNow.length > 0 && (
          <li className="chip chip--effect"><Icon id="roll.disadvantage" /><span>{t("ops.androidClose", { names: androidNames })} · {others.filter((x) => disNow.includes(x.character.id)).map((x) => x.character.name).join(", ")}</span></li>
        )}
        </ul>
      )}
      {trauma && adjusting && (
        <div className="choice-grid" role="group" aria-label={t("ops.prompt.closeCrew")}>
          {others.map((x) => (
            <button key={x.character.id} className="choice" type="button" aria-pressed={close.includes(x.character.id)}
              onClick={() => setClose((ids) => (ids.includes(x.character.id) ? ids.filter((id) => id !== x.character.id) : [...ids, x.character.id]))}>
              <span className="choice__mark" /><span>{x.character.name}</span>
            </button>
          ))}
        </div>
      )}
      {marine && adjusting && androids.length > 0 && (
        <div className="choice-grid" role="group" aria-label={t("ops.androidClose", { names: androidNames })}>
          <p className="prompt__text" style={{ gridColumn: "1 / -1" }}>{t("ops.androidClose", { names: androidNames })}</p>
          {others.filter((x) => closeNow.includes(x.character.id) && !isAndroid(x.character)).map((x) => (
            <button key={x.character.id} className="choice" type="button" aria-pressed={nearAndroid.includes(x.character.id)}
              onClick={() => setNearAndroid((ids) => (ids.includes(x.character.id) ? ids.filter((id) => id !== x.character.id) : [...ids, x.character.id]))}>
              <span className="choice__mark" /><span>{x.character.name}</span>
            </button>
          ))}
        </div>
      )}
      {due && adjusting && c && c.conditions.some((k) => reminderText(k, locale)) && (
        <ul className="chip-list" aria-label={t("roll.reminders")}>
          {c.conditions.filter((k) => reminderText(k, locale)).map((k) => <li key={k.id} className="chip chip--condition"><Icon id="vit.condition" />{k.name} · {reminderText(k, locale)}</li>)}
        </ul>
      )}
      {due && adjusting && (
        <div className="seg seg--icons" role="group" aria-label={t("ops.advantage")}>
          {(["none", "adv", "dis"] as const).map((a) => (
            <button key={a} className="seg__opt" type="button" aria-pressed={advantage === a} onClick={() => setAdvantage(a)}>
              {a === "none" ? <span>{t("ops.none")}</span> : <><Icon id={a === "adv" ? "roll.advantage" : "roll.disadvantage"} />{a === "adv" ? "[+]" : "[−]"}</>}
            </button>
          ))}
          {teamsterTrauma && (
            <button className="seg__opt" type="button" aria-pressed={teamster && advantage !== "adv"} disabled={teamsterUsed || advantage === "adv"} title={teamsterUsed ? t("ops.prompt.teamsterUsed") : advantage === "adv" ? t("ops.prompt.teamsterMoot") : undefined} onClick={() => setTeamster((v) => !v)}><span>{t("ops.prompt.teamster")}</span></button>
          )}
        </div>
      )}
      {overflow && c && (
        <div className="pick-grid" role="group" aria-label={t("ops.prompt.statOrSave")}>
          {SCORES.map((k) => (
            <button key={k} className="pick" type="button" aria-pressed={key === k} onClick={() => setKey(k)}>
              <span>{t(`score.short.${k}`)}</span><strong>{k in c.stats ? c.stats[k as keyof TCharacter["stats"]] : c.saves[k as keyof TCharacter["saves"]]}</strong>
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="prompt__error" role="alert"><Icon id="roll.panic" className="px-icon px-icon--warning" /><span>{error === "PICK_A_SCORE" ? t("ops.prompt.pickFirst") : error === "UNNAMED_CONDITION" ? t("ops.prompt.unnamedCondition") : error === "TOO_MANY_CONDITIONS" ? t("ops.prompt.conditionsFull") : error === "IMPOSSIBLE_SHEET" ? t("ops.prompt.sheetFull") : failLine(error)}</span></p>
      )}
      <div className="prompt__actions">
        <button className="btn btn--primary btn--compact" type="button" data-action="confirm-prompt" onClick={() => void resolve("confirm")}>
          <Icon id="act.confirm" /><span>{t(due ? "ops.prompt.confirmRoll" : "ops.prompt.confirm")}</span>{top && <kbd className="kbd">Shift ↵</kbd>}
        </button>
        {adjusting ? (
          <button className="btn btn--ghost btn--compact" type="button" data-action="cancel-adjust" onClick={cancelAdjust}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
        ) : !overflow && p.kind !== "creationRestart" && (
          <button className="btn btn--secondary btn--compact" type="button" data-action="adjust-prompt" onClick={() => setAdjusting(true)}>
            <Icon id="act.adjust" /><span>{t("ops.prompt.adjust")}</span>{top && <kbd className="kbd">A</kbd>}
          </button>
        )}
        {!adjusting && (
          <button className="btn btn--ghost btn--compact" type="button" data-action="hold-prompt" title={t("ops.prompt.holdHint")} onClick={() => void resolve("hold")}>
            <Icon id="act.hold" /><span>{t("ops.prompt.hold")}</span>{top && <kbd className="kbd">H</kbd>}
          </button>
        )}
      </div>
    </li>
  );
}
