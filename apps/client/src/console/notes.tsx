import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { readKey, writeKey } from "../storage.js";
import { CAP, LIMITS, notesOf, type TNote } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { Modal, tabKeys } from "./console.js";
import { failLine, timeOf, useRoom } from "./frame.js";

// NOT-01…03: the Warden's private notes, as W-08 (the NOTES module, with the quick reference) and as W-dock's NOTES
// tab. The server keeps the room's notes, each named (`notes:set`, `note:add`, `note:rename`, `note:delete`; never in a
// player's payload). Typing autosaves after 800 ms, and a pending save goes out at once when the panel closes, another
// note opens or the page goes away. An echo of an older save never overwrites newer typing: the server's text is
// taken only while nothing is unsent or on its way. Several notes (NOT-03, Andrés 2026-10-21; no board): W-07's tab
// row inside the editor, NEW NOTE, RENAME and DELETE (asked first); the dock edits the note open here, or picks one.

const MAX = LIMITS.note.text;
const NAME_MAX = LIMITS.note.name;
const DEBOUNCE_MS = 800;
type Status = "editing" | "saving" | "saved" | "offline";
const STATUS_ICON: Record<Status, IconId> = { editing: "act.edit", saving: "sys.clock", saved: "act.confirm", offline: "com.disconnected" };
/** "974 / 20 000": grouped by a space in both languages, as on the boards. */
const count = (n: number) => `${n.toLocaleString("en").replace(/,/g, " ")} / ${MAX.toLocaleString("en").replace(/,/g, " ")}`;
/** A note's tab: its name, or NOTE n by its place. */
const nameOf = (notes: TNote[], n: TNote) => n.name || t("notes.untitled", { n: notes.indexOf(n) + 1 });

// The note open in this tab, shared by W-08 and the dock across the console's page loads (sessionStorage, per room);
// a gone one, or none kept, falls back to the first.
const opened = new Set<() => void>();
const keyOf = (roomId: string) => `atl45.note.${roomId}`;
const openNote = (roomId: string, id: string) => {
  writeKey(keyOf(roomId), id, true);
  memory.set(roomId, id);
  opened.forEach((fn) => fn());
};
const memory = new Map<string, string>();
const readOpen = (roomId: string) => readKey(keyOf(roomId), true) ?? memory.get(roomId) ?? null;
function useOpenNote(roomId: string, notes: TNote[]): TNote {
  const id = useSyncExternalStore((fn) => (opened.add(fn), () => opened.delete(fn)), () => readOpen(roomId));
  return notes.find((n) => n.id === id) ?? notes[0]!;
}

function useNotes(noteId: string) {
  const { live, send, roomId } = useRoom();
  const server = notesOf(live.state!).find((n) => n.id === noteId)?.text ?? "";
  // Text not saved yet, kept for this tab: every module is its own page (as crew.tsx keeps its drafts).
  const key = `atl45.unsent.${roomId}.${noteId}`;
  const [unsent] = useState(() => readKey(key, true) || null);
  const [text, setText] = useState(unsent ?? server);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const st = useRef({ text: unsent ?? server, dirty: unsent !== null, pending: 0, timer: undefined as ReturnType<typeof setTimeout> | undefined });

  useEffect(() => {
    const s = st.current;
    if (!s.dirty && s.pending === 0 && server !== s.text) {
      s.text = server;
      setText(server);
    }
  }, [server]);

  const flush = () => {
    const s = st.current;
    clearTimeout(s.timer);
    s.timer = undefined;
    if (!s.dirty) return;
    s.dirty = false;
    s.pending += 1;
    setSaving(true);
    void send("notes:set", { noteId, notes: s.text }).then((ack) => {
      s.pending -= 1;
      // A refusal or no answer keeps the text unsent: the next keystroke or close sends it again (the whole text, so
      // a save that did land is only repeated). A deleted note's save is refused for good: nothing to keep.
      if (!ack.ok && ack.code !== "NO_SUCH_NOTE") s.dirty = true;
      setFailed(ack.ok ? null : ack.code);
      if (ack.ok) setSavedAt(Date.now());
      if (!s.dirty && s.pending === 0) writeKey(key, "", true);
      if (s.pending === 0) setSaving(false);
    });
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;

  // Closing the panel (a dock tab, the module, another note) or leaving the page sends what is waiting.
  useEffect(() => {
    const out = () => flushRef.current();
    out();
    addEventListener("pagehide", out);
    return () => {
      removeEventListener("pagehide", out);
      out();
    };
  }, []);

  const edit = (value: string) => {
    const s = st.current;
    s.text = value;
    s.dirty = true;
    writeKey(key, value, true);
    setText(value);
    clearTimeout(s.timer);
    s.timer = setTimeout(() => flushRef.current(), DEBOUNCE_MS);
  };

  const waiting = st.current.dirty || saving;
  const status: Status = live.conn !== "connected" && waiting ? "offline" : saving ? "saving" : savedAt && !st.current.dirty ? "saved" : "editing";
  return { text, edit, status, savedAt, failed };
}

function SaveStatus({ status, savedAt, failed }: { status: Status; savedAt: number; failed: string | null }) {
  const locale = useLocale();
  if (failed && status !== "offline") return <span className="save-status save-status--offline" role="status"><Icon id="com.disconnected" /><span>{failLine(failed)}</span></span>;
  return (
    <span className={`save-status save-status--${status}`} role="status">
      <Icon id={STATUS_ICON[status]} />
      <span>{t(`notes.status.${status}`, { time: timeOf(savedAt, locale) })}</span>
    </span>
  );
}

/** W-dock's NOTES tab: the open note, compact, with FULL PAGE (6); with several, a menu to pick another. */
export function DockNotes() {
  const { roomId, live } = useRoom();
  const notes = notesOf(live.state!);
  const note = useOpenNote(roomId, notes);
  return <DockNote key={note.id} roomId={roomId} notes={notes} note={note} />;
}

function DockNote({ roomId, notes, note }: { roomId: string; notes: TNote[]; note: TNote }) {
  const n = useNotes(note.id);
  return (
    <div className="dock-tab">
      <div className="dock-notes__head">
        <SaveStatus status={n.status} savedAt={n.savedAt} failed={n.failed} />
        <a className="btn btn--sm btn--ghost" href={`/warden/room/${roomId}/notes`}><span>{t("notes.fullPage")}</span><kbd className="kbd">6</kbd></a>
      </div>
      {notes.length > 1 && (
        <select className="input input--compact select" aria-label={t("notes.pick")} value={note.id} onChange={(e) => openNote(roomId, e.target.value)}>
          {notes.map((x) => <option key={x.id} value={x.id}>{nameOf(notes, x)}</option>)}
        </select>
      )}
      <textarea className="notes-text dock-notes__text" maxLength={MAX} aria-label={t("notes.editor")} value={n.text} onChange={(e) => n.edit(e.target.value)} />
      <span className="char-count">{count(n.text.length)}</span>
    </div>
  );
}

const REFERENCE = ["checks", "stress", "panic", "damage", "death", "rounds"] as const;

/** W-08 · NOTES (`/warden/room/:id/notes`): the notes' tabs and the open one's editor fill the page, the quick reference beside it. */
export function NotesModule() {
  const { live, send, roomId } = useRoom();
  const notes = notesOf(live.state!);
  const note = useOpenNote(roomId, notes);
  const [asking, setAsking] = useState<"rename" | "delete" | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // The open note's edits waiting on a dropped link: the board's notice, above the editor.
  const [offline, setOffline] = useState(false);
  // The first two sections open, as on the board.
  const [open, setOpen] = useState<Set<string>>(() => new Set(REFERENCE.slice(0, 2)));
  const toggle = (id: string) => setOpen((o) => new Set(o.has(id) ? [...o].filter((x) => x !== id) : [...o, id]));

  const add = async () => {
    const ack = await send("note:add", { name: t("notes.untitled", { n: notes.length + 1 }) });
    setFailed(ack.ok ? null : ack.code);
    // The ack names the new note: it opens, as a screen follows what its intent made.
    if (ack.ok && ack.id) openNote(roomId, ack.id);
  };
  const tabKey = tabKeys(notes.map((n) => n.id), note.id, (id) => openNote(roomId, id), "note-tab-");

  return (
    <div className="notes-layout">
      <div className="module-head">
        <h1 className="module-head__title"><Icon id="mod.notes" /><span>{t("frame.module.notes")}</span><kbd className="kbd">6</kbd></h1>
        <div className="module-head__meta"><span>{t("notes.private")}</span><span>{t("notes.kept")}</span></div>
      </div>
      {offline && (
        <div className="notice notice--offline" role="status">
          <Icon id="com.disconnected" />
          <div className="notice__body"><span className="notice__title">{t("notes.offlineTitle")}</span><span className="notice__text">{t("notes.offlineText")}</span></div>
        </div>
      )}
      <section className="cpanel notes-editor" aria-label={t("notes.editor")}>
        <div className="module-tabs" role="tablist" aria-label={t("notes.tabs")} onKeyDown={tabKey}>
          {notes.map((x) => (
            <button key={x.id} id={`note-tab-${x.id}`} className="module-tab" type="button" role="tab" aria-selected={x.id === note.id} aria-controls="note-panel" tabIndex={x.id === note.id ? 0 : -1} onClick={() => openNote(roomId, x.id)}>
              <span>{nameOf(notes, x)}</span>
            </button>
          ))}
          <button className="btn btn--sm btn--ghost" type="button" disabled={notes.length >= CAP.notes} onClick={() => void add()}><Icon id="act.add" /><span>{t("notes.new")}</span></button>
        </div>
        <NoteEditor key={note.id} noteId={note.id} name={nameOf(notes, note)} last={notes.length === 1} onAsk={setAsking} onOffline={setOffline} failed={failed} />
      </section>
      {/* NOT-02: generic mechanics in our own words; nothing from the books. */}
      <section className="cpanel ref-panel" aria-labelledby="ref-h">
        <div className="cpanel__head"><h2 className="cpanel__title" id="ref-h"><Icon id="mod.log" /><span>{t("notes.ref")}</span></h2></div>
        <div className="cpanel__body">
          <ul className="b-list">
            {REFERENCE.map((id) => (
              <li key={id} className="ref-section">
                <h3 className="ref-section__heading">
                  <button className="ref-section__toggle" type="button" aria-expanded={open.has(id)} aria-controls={`ref-${id}`} onClick={() => toggle(id)}><span>{t(`notes.ref.${id}`)}</span></button>
                </h3>
                <div className="ref-section__body" id={`ref-${id}`} hidden={!open.has(id)}>
                  <p>{t(`notes.ref.${id}.1`)}</p>
                  <p>{t(`notes.ref.${id}.2`)}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>
      {asking === "rename" && <RenameNote note={note} shown={nameOf(notes, note)} onClose={() => setAsking(null)} />}
      {asking === "delete" && <DeleteNote note={note} shown={nameOf(notes, note)} onClose={() => setAsking(null)} />}
    </div>
  );
}


function NoteEditor({ noteId, name, last, onAsk, onOffline, failed }: {
  noteId: string; name: string; last: boolean; onAsk: (a: "rename" | "delete") => void; onOffline: (off: boolean) => void; failed: string | null;
}) {
  const n = useNotes(noteId);
  useEffect(() => onOffline(n.status === "offline"), [n.status]);
  return (
    <>
      <div className="cpanel__head">
        <h2 className="cpanel__title"><Icon id="act.lock" /><span>{t("notes.wardenOnly")}</span></h2>
        <span className="cpanel__tools">
          <button className="btn btn--sm btn--ghost" type="button" aria-label={t("notes.renameOf", { name })} onClick={() => onAsk("rename")}><Icon id="act.edit" /><span>{t("notes.rename")}</span></button>
          <button className="btn btn--sm btn--ghost" type="button" aria-label={t("notes.deleteOf", { name })} disabled={last} onClick={() => onAsk("delete")}><Icon id="act.delete" /><span>{t("notes.delete")}</span></button>
          <SaveStatus status={n.status} savedAt={n.savedAt} failed={n.failed ?? failed} />
        </span>
      </div>
      <textarea className="notes-text" id="note-panel" role="tabpanel" maxLength={MAX} spellCheck aria-label={t("notes.textLabel")} value={n.text} onChange={(e) => n.edit(e.target.value)} />
      <div className="cpanel__foot"><span className="char-count">{count(n.text.length)}</span></div>
    </>
  );
}

function RenameNote({ note, shown, onClose }: { note: TNote; shown: string; onClose: () => void }) {
  const { send } = useRoom();
  const [name, setName] = useState(shown);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    const ack = await send("note:rename", { noteId: note.id, name: name.trim() });
    if (ack.ok) onClose();
    else setError(failLine(ack.code));
  };
  return (
    <Modal onClose={onClose}>
      <form className="modal frame" role="dialog" aria-modal="true" aria-labelledby="nr-h" noValidate onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}>
        <h2 className="modal__title" id="nr-h"><Icon id="act.edit" /><span>{t("notes.renameTitle")}</span></h2>
        <div className="field">
          <label className="field__label" htmlFor="note-name">{t("notes.name")}</label>
          <input className="input" id="note-name" maxLength={NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} data-autofocus aria-invalid={!!error} aria-describedby={error ? "nr-err" : undefined} />
          <span className="char-count">{name.length} / {NAME_MAX}</span>
          {error && <p className="inline-error" id="nr-err" role="alert">{error}</p>}
        </div>
        <div className="modal__actions">
          <button className="btn btn--ghost btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          <button className="btn btn--primary btn--compact" type="submit"><Icon id="act.confirm" /><span>{t("notes.save")}</span><kbd className="kbd">↵</kbd></button>
        </div>
      </form>
    </Modal>
  );
}

function DeleteNote({ note, shown, onClose }: { note: TNote; shown: string; onClose: () => void }) {
  const { send } = useRoom();
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    const ack = await send("note:delete", { noteId: note.id });
    if (ack.ok) onClose();
    else setError(failLine(ack.code));
  };
  return (
    <Modal onClose={onClose}>
      <section className="modal frame" role="alertdialog" aria-modal="true" aria-labelledby="nd-h" aria-describedby="nd-t">
        <h2 className="modal__title" id="nd-h"><Icon id="act.delete" /><span>{t("notes.deleteTitle", { name: shown })}</span></h2>
        <p className="modal__text" id="nd-t">{t("notes.deleteText")}</p>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="modal__actions">
          <button className="btn btn--secondary btn--compact" type="button" data-autofocus onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          <button className="btn btn--danger btn--compact" type="button" onClick={() => void remove()}><Icon id="act.delete" /><span>{t("notes.delete")}</span></button>
        </div>
      </section>
    </Modal>
  );
}
