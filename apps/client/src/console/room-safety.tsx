import { useState, type CSSProperties } from "react";
import { LIMITS, type TRoomState } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { failLine, timeOf, useRoom } from "./frame.js";

// W-02's safety tools (SAF-03, SAF-04): lines & veils the table reads, the players' anonymous suggestions, and the
// CHECK-IN whose tally only the Warden sees.

const MAX_ENTRIES = LIMITS.safetyList.entries;
const MAX_CHARS = LIMITS.safetyList.chars;
type Kind = "lines" | "veils";

export function RoomSafety({ state }: { state: TRoomState }) {
  const { send } = useRoom();
  const saved = state.safety;
  // The server's lists until the Warden edits them (null: nothing edited); SAVE LISTS sends both lists at once.
  const [edited, setEdited] = useState<Record<Kind, string[]> | null>(null);
  const draft = edited ?? { lines: saved.lines, veils: saved.veils };
  const dirty = edited !== null;
  const [failed, setFailed] = useState<string | null>(null);

  const edit = (kind: Kind, next: string[]) => setEdited((e) => ({ ...(e ?? { lines: saved.lines, veils: saved.veils }), [kind]: next }));
  const save = async () => {
    setFailed(null);
    const sent = draft;
    const ack = await send("safety:lists", sent);
    // Edits made while the save was on its way stay unsaved: an ack once wiped them for the older lists it confirmed.
    if (ack.ok) setEdited((now) => (now === sent ? null : now));
    else setFailed(ack.code);
  };

  return (
    <>
      <section className="room-section room-layout__wide" aria-labelledby="lv-h">
        <h2 className="section-title" id="lv-h"><Icon id="saf.lines_veils" /><span>{t("room.linesVeils")}</span><span className="section-title__meta">{t("room.linesVeilsMeta")}</span></h2>
        <div className="lv-columns">
          <ListColumn kind="lines" entries={draft.lines} onChange={(next) => edit("lines", next)} />
          <ListColumn kind="veils" entries={draft.veils} onChange={(next) => edit("veils", next)} />
        </div>
        <div className="btn-row">
          <button className="btn btn--primary btn--compact" type="button" disabled={!dirty} onClick={() => void save()}><Icon id="act.confirm" /><span>{t("room.saveLists")}</span></button>
          {dirty && <span className="field__hint">{t("room.unsaved")}</span>}
          {failed && <span className="inline-error" role="alert">{failLine(failed)}</span>}
        </div>
      </section>
      <div className="room-section room-layout__narrow">
        <Suggestions state={state} draft={draft} onAccept={(kind, text) => edit(kind, [...draft[kind], text].slice(0, MAX_ENTRIES))} />
        <CheckIn state={state} />
      </div>
    </>
  );
}

function ListColumn({ kind, entries, onChange }: { kind: Kind; entries: string[]; onChange: (next: string[]) => void }) {
  const [entry, setEntry] = useState("");
  const full = entries.length >= MAX_ENTRIES;
  const add = () => {
    const text = entry.trim();
    if (!text || full || entries.includes(text)) return;
    onChange([...entries, text]);
    setEntry("");
  };
  return (
    <div className="lv-col">
      <div className="lv-col__head"><h3 className="lv-col__title">{t(`room.${kind}`)}</h3><span className="lv-col__hint">{t(`room.${kind}Hint`)}</span></div>
      <ul className="lv-list">
        {entries.map((text) => (
          <li key={text} className="lv-entry">
            {text}
            <button className="icon-btn icon-btn--ghost" type="button" aria-label={t("room.remove", { text })} onClick={() => onChange(entries.filter((x) => x !== text))}>
              <Icon id="act.close" />
            </button>
          </li>
        ))}
      </ul>
      <form className="lv-add" noValidate onSubmit={(e) => {
        e.preventDefault();
        add();
      }}>
        <input className="input input--compact" maxLength={MAX_CHARS} placeholder={t(`room.add.${kind}`)} aria-label={t(`room.new.${kind}`)} value={entry} disabled={full} onChange={(e) => setEntry(e.target.value)} />
        <button className="btn btn--secondary btn--compact" type="submit" disabled={full || !entry.trim()}><Icon id="act.add" /><span>{t("room.addButton")}</span></button>
      </form>
      <div className="lv-col__foot"><span className="char-count">{entries.length} / {MAX_ENTRIES} · {MAX_CHARS} <span>{t("room.charsMax")}</span></span></div>
    </div>
  );
}

function Suggestions({ state, draft, onAccept }: { state: TRoomState; draft: Record<Kind, string[]>; onAccept: (kind: Kind, text: string) => void }) {
  const { send } = useRoom();
  const listOf = (kind: "line" | "veil"): Kind => (kind === "line" ? "lines" : "veils");
  // The server's queue: DISMISS clears one for every console, SAVE LISTS clears the ones accepted into the lists. One
  // accepted into the draft and not saved yet already reads as taken.
  const open = state.safety.suggestions.filter((s) => !draft[listOf(s.kind)].includes(s.text));
  return (
    <section className="room-section" aria-labelledby="sug-h">
      <h2 className="section-title" id="sug-h"><Icon id="saf.anonymous" /><span>{t("room.suggestions")}</span><span className="section-title__meta">{t("room.anonymousMeta")}</span></h2>
      {open.length === 0 ? (
        <p className="field__hint">{t("room.noSuggestions")}</p>
      ) : (
        <ul className="suggestion-list">
          {open.map((s) => (
            <li key={s.id} className="suggestion">
              <span className="tag tag--pinned">{t(s.kind === "line" ? "room.line" : "room.veil")}</span>
              <span>{s.text}</span>
              <span className="suggestion__actions">
                {/* A full list has no room for it: accepting would drop it without a word. */}
                <button className="btn btn--secondary btn--sm" type="button" disabled={draft[listOf(s.kind)].length >= MAX_ENTRIES} onClick={() => onAccept(listOf(s.kind), s.text)}><span>{t("room.accept")}</span></button>
                <button className="btn btn--ghost btn--sm" type="button" onClick={() => void send("safety:dismiss", { suggestionId: s.id })}><span>{t("room.dismiss")}</span></button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CheckIn({ state }: { state: TRoomState }) {
  const { send } = useRoom();
  const locale = useLocale();
  const checkin = state.safety.checkin;
  const seated = state.seats.filter((s) => s.role === "player").length;
  const answered = checkin ? checkin.green + checkin.amber + checkin.red : 0;
  const waiting = Math.max(0, seated - answered);
  const counts = checkin ? { green: checkin.green, amber: checkin.amber, red: checkin.red, waiting } : null;
  return (
    <section className="room-section checkin" aria-labelledby="ci-h">
      <h2 className="section-title" id="ci-h">
        <Icon id="saf.checkin" /><span>{t("room.checkin")}</span>
        {checkin && <span className="section-title__meta">{t("room.checkinOpen", { time: timeOf(checkin.ts, locale) })}</span>}
      </h2>
      <p className="field__hint">{t("room.checkinHint")}</p>
      {counts ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--cs-4)" }}>
          <div className="tally" role="img" aria-label={t("room.tallyLabel", counts)}>
            {(["green", "amber", "red"] as const).map((k) => counts[k] > 0 && (
              <span key={k} className={`tally__seg tally__seg--${k}`} style={{ flex: counts[k] } as CSSProperties}><span>{t(`room.${k}`)}</span></span>
            ))}
            {waiting > 0 && <span className="tally__seg tally__seg--waiting" style={{ flex: waiting }}>···</span>}
          </div>
          {/* The live region: read whole on each answer ("2 GREEN 1 AMBER…"), not just the digit that changed. */}
          <ul className="tally__legend" aria-live="polite" aria-atomic="true">
            {(["green", "amber", "red"] as const).map((k) => (
              <li key={k}><strong>{counts[k]}</strong><span><i className={`tally__swatch tally__seg--${k}`} /><span>{t(`room.${k}`)}</span></span></li>
            ))}
            <li><strong>{waiting}</strong><span>{t("room.waiting")}</span></li>
          </ul>
          <div className="btn-row">
            <button className="btn btn--secondary btn--compact" type="button" onClick={() => void send("safety:checkin", { open: false })}><Icon id="act.close" /><span>{t("room.closeCheckin")}</span></button>
          </div>
        </div>
      ) : (
        <div className="btn-row">
          <button className="btn btn--secondary btn--compact" type="button" onClick={() => void send("safety:checkin", { open: true })}><Icon id="saf.checkin" /><span>{t("room.openCheckin")}</span></button>
        </div>
      )}
    </section>
  );
}
