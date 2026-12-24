import { useState } from "react";
import { LIMITS, isGone, type TMail, type TRoomState } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { Attachments, sizeOf } from "../crew/inbox.js";
import { Modal } from "./console.js";
import { failLine, storageFull, timeOf, useRoom } from "./frame.js";
import { Drawer } from "./ops-drawers.js";

// Issue #12 (COM-06…08) on W-06: NEW MAIL (to characters or ALL CREW, an in-fiction sender, up to four attachments
// uploaded first), SENT with each recipient's READ or UNREAD, and RECALL, asked first. A picture is re-encoded here as a
// PNG at most 2048 px a side, as a deckplan is, so nothing of the file but its pixels leaves this browser.

const MAIL = LIMITS.mail;
const IMAGES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const FILES: Record<string, string> = { pdf: "application/pdf", txt: "text/plain" };
export type Picked = { file: File; alt: string };
type Uploaded = { url: string; bytes: number; kind: "image" | "file" };

/** A refusal in words: the mail's own codes, the room's storage, else the frame's. */
export function mailFail(code: string, body: Record<string, unknown> = {}) {
  if (code === "ROOM_STORAGE_FULL") return storageFull(body);
  return ["BAD_TYPE", "BAD_SIZE", "TOO_MANY_MAILS", "NO_CREW", "BAD_ATTACHMENT"].includes(code) ? t(`mail.error.${code}`) : failLine(code);
}

export const isImage = (f: File) => IMAGES.includes(f.type);
const isDoc = (f: File) => Object.values(FILES).includes(f.type) || /\.(pdf|txt)$/i.test(f.name);

/** A picture as a PNG at most 2048 px a side, smaller until it fits a mail; null when the browser can't draw it. */
async function asPng(file: File): Promise<Blob | null> {
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) return null;
  try {
    const canvas = document.createElement("canvas");
    for (let k = Math.min(1, MAIL.imageSide / Math.max(image.width, image.height)); ; k *= 0.75) {
      [canvas.width, canvas.height] = [Math.max(1, Math.round(image.width * k)), Math.max(1, Math.round(image.height * k))];
      canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
      const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
      if (!png || png.size <= MAIL.fileBytes) return png;
    }
  } finally {
    image.close();
  }
}

/** One attachment to the room's uploads: its url, or the refusal. */
export async function upload(roomId: string, picked: Picked): Promise<Uploaded | { code: string; body?: Record<string, unknown> }> {
  const blob = isImage(picked.file) ? await asPng(picked.file) : picked.file;
  if (!blob) return { code: "BAD_TYPE" };
  if (blob.size > MAIL.fileBytes) return { code: "BAD_SIZE" };
  try {
    const res = await fetch(`/api/rooms/${roomId}/mail-files`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: blob });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok) return body as Uploaded;
    return { code: res.status === 413 ? "BAD_SIZE" : String(body.code ?? "SERVER_ERROR"), body };
  } catch {
    return { code: "OFFLINE" };
  }
}

/** The crew a mail can go to: every character not dead or retired, named with their seat's callsign. */
function crewOf(state: TRoomState) {
  return state.characters.filter((c) => !isGone(c)).map((c) => ({ id: c.id, name: c.name, seat: state.seats.find((s) => s.id === c.seatId)?.displayName ?? null }));
}

export function NewMailDrawer({ state, onClose, onSent }: { state: TRoomState; onClose: () => void; onSent: () => void }) {
  const { send, roomId } = useRoom();
  const locale = useLocale();
  const crew = crewOf(state);
  const [all, setAll] = useState(false);
  const [to, setTo] = useState<Set<string>>(new Set());
  const [from, setFrom] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<Picked[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const ready = subject.trim() !== "" && (all || to.size > 0) && !sending;
  const toggle = (id: string) => setTo((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const pick = (list: FileList | null) => {
    const next = [...(list ?? [])];
    // A type the mail can't carry is refused here, before anything is sent.
    if (next.some((f) => !isImage(f) && !isDoc(f))) return setFailed(t("mail.error.BAD_TYPE"));
    if (next.some((f) => isDoc(f) && f.size > MAIL.fileBytes)) return setFailed(t("mail.error.BAD_SIZE"));
    setFailed(null);
    setFiles((fs) => [...fs, ...next.map((file) => ({ file, alt: isImage(file) ? file.name.replace(/\.[^.]+$/, "").slice(0, MAIL.alt) : "" }))].slice(0, MAIL.files));
  };
  const submit = async () => {
    if (!ready) return;
    setSending(true);
    setFailed(null);
    const attachments = [];
    for (const f of files) {
      const got = await upload(roomId, f);
      if ("code" in got) {
        setSending(false);
        return setFailed(`${f.file.name}: ${mailFail(got.code, got.body)}`);
      }
      attachments.push({ ...got, name: (isImage(f.file) ? f.file.name.replace(/\.[^.]+$/, ".png") : f.file.name).slice(0, MAIL.fileName), alt: f.alt });
    }
    const ack = await send("comms:mail-send", { to: all ? "all" : [...to], from, subject, body, attachments });
    setSending(false);
    if (!ack.ok) return setFailed(mailFail(ack.code));
    onSent();
  };
  return (
    <Drawer title={t("mail.new")} icon="com.message" wide onClose={onClose} onSubmit={submit} foot={
      <>
        <button className="btn btn--secondary btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
        <button className="btn btn--primary btn--compact" type="submit" disabled={!ready}><Icon id="com.message" /><span>{t(sending ? "mail.sending" : "mail.send")}</span><kbd className="kbd">Ctrl ↵</kbd></button>
      </>
    }>
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("comms.to")}</legend>
        <label className="check-row">
          <input className="check" type="checkbox" checked={all} onChange={() => setAll(!all)} />
          <span>{t("mail.allCrew")} <span className="channel__meta">· {t("mail.allCrewHint")}</span></span>
        </label>
        <div className="member-list" role="group" aria-label={t("mail.recipients")}>
          {crew.map((c) => (
            <label key={c.id} className="check-row">
              <input className="check" type="checkbox" disabled={all} checked={all ? c.seat !== null : to.has(c.id)} onChange={() => toggle(c.id)} />
              <span>{c.name} <span className="channel__meta">· {c.seat ?? t("mail.noSeat")}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <div className="field__head"><label className="field__label" htmlFor="mail-from">{t("mail.from")}</label><span className="char-count">{from.length} / {MAIL.from}</span></div>
        <input className="input" id="mail-from" maxLength={MAIL.from} value={from} placeholder={t("comms.warden")} onChange={(e) => setFrom(e.target.value)} />
        <p className="side-block__hint">{t("mail.fromHint")}</p>
      </div>
      <div className="field">
        <div className="field__head"><label className="field__label" htmlFor="mail-subject">{t("mail.subject")}</label><span className="char-count">{subject.length} / {MAIL.subject}</span></div>
        <input className="input" id="mail-subject" maxLength={MAIL.subject} value={subject} data-autofocus onChange={(e) => setSubject(e.target.value)} />
      </div>
      <div className="field">
        <div className="field__head"><label className="field__label" htmlFor="mail-body">{t("mail.body")}</label><span className="char-count">{body.length} / {MAIL.body}</span></div>
        <textarea className="input input--area" id="mail-body" rows={8} maxLength={MAIL.body} value={body} onChange={(e) => setBody(e.target.value)} />
      </div>
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("mail.attachments", { n: files.length, max: MAIL.files })}</legend>
        {files.length > 0 && (
          <ul className="b-list mail__picked">
            {files.map((f, i) => (
              <li key={`${f.file.name}-${i}`} className="mail__pick">
                <span className="mail__pick-name"><span>{f.file.name}</span><span className="is-muted">{sizeOf(f.file.size, locale)}</span></span>
                {isImage(f.file) && (
                  <input className="input input--compact" maxLength={MAIL.alt} aria-label={t("mail.alt", { name: f.file.name })} placeholder={t("mail.altPlaceholder")} value={f.alt}
                    onChange={(e) => setFiles((fs) => fs.map((x, j) => (j === i ? { ...x, alt: e.target.value } : x)))} />
                )}
                <button className="icon-btn icon-btn--ghost icon-btn--danger" type="button" aria-label={t("mail.removeFile", { name: f.file.name })} onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))}><Icon id="act.delete" /></button>
              </li>
            ))}
          </ul>
        )}
        <label className={files.length >= MAIL.files ? "btn btn--sm btn--secondary is-disabled" : "btn btn--sm btn--secondary"}>
          <Icon id="act.upload" /><span>{t("mail.attach")}</span>
          <input className="visually-hidden" type="file" multiple disabled={files.length >= MAIL.files} accept={[...IMAGES, ...Object.values(FILES), ".pdf,.txt"].join(",")}
            onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
        </label>
        <p className="side-block__hint">{t("mail.attachHint")}</p>
      </fieldset>
      {failed !== null && <p className="inline-error" role="alert"><Icon id="roll.panic" /><span>{failed}</span></p>}
    </Drawer>
  );
}

/** SENT: newest first, each recipient READ or UNREAD (COM-07), RECALL asked first (COM-08). */
export function SentMail({ state }: { state: TRoomState }) {
  const locale = useLocale();
  const [recall, setRecall] = useState<TMail | null>(null);
  const nameOf = (id: string) => state.characters.find((c) => c.id === id)?.name ?? "";
  const mails = [...state.mails].reverse();
  if (!mails.length) return <p className="side-block__hint" style={{ padding: "var(--cs-4)" }}>{t("mail.noneSent")}</p>;
  return (
    <>
      <ol className="b-list msg-list">
        {mails.map((m) => (
          <li key={m.id} className="msg">
            <time className="msg__time" dateTime={new Date(m.sentAt).toISOString()}>{timeOf(m.sentAt, locale)}</time>
            <div className="mail">
              <div className="msg__head">
                <span className="msg__from">{m.from}</span>
                <span className="msg__to">→</span>
                {m.toCharacterIds.map((id) => {
                  const read = m.readBy.includes(id);
                  return <span key={id} className={read ? "tag tag--new" : "tag"}>{nameOf(id)} · {t(read ? "mail.read" : "mail.unread")}</span>;
                })}
                <button className="btn btn--sm btn--danger mail__recall" type="button" onClick={() => setRecall(m)}><Icon id="act.delete" /><span>{t("mail.recall")}</span></button>
              </div>
              <h3 className="mail__subject">{m.subject}</h3>
              {m.body && <p className="msg__body" style={{ whiteSpace: "pre-line" }}>{m.body}</p>}
              <Attachments files={m.attachments} />
            </div>
          </li>
        ))}
      </ol>
      {recall && <RecallMail mail={recall} names={recall.toCharacterIds.map(nameOf)} onClose={() => setRecall(null)} />}
    </>
  );
}

function RecallMail({ mail, names, onClose }: { mail: TMail; names: string[]; onClose: () => void }) {
  const { send } = useRoom();
  const locale = useLocale();
  const [failed, setFailed] = useState<string | null>(null);
  const recall = async () => {
    const ack = await send("comms:mail-recall", { mailId: mail.id });
    if (ack.ok) onClose();
    else setFailed(failLine(ack.code));
  };
  return (
    <Modal onClose={onClose}>
      <section className="modal modal--danger frame" role="alertdialog" aria-modal="true" aria-labelledby="mr-h" aria-describedby="mr-t">
        <h2 className="modal__title" id="mr-h"><Icon id="act.delete" /><span>{t("mail.recallTitle", { subject: mail.subject })}</span></h2>
        <p className="modal__text" id="mr-t">{t("mail.recallText", { names: new Intl.ListFormat(locale).format(names) })}</p>
        {failed && <p className="inline-error" role="alert"><Icon id="roll.panic" /><span>{failed}</span></p>}
        <div className="modal__actions">
          <button className="btn btn--secondary btn--compact" type="button" data-autofocus onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          <button className="btn btn--danger btn--compact" type="button" onClick={() => void recall()}><Icon id="act.delete" /><span>{t("mail.recall")}</span></button>
        </div>
      </section>
    </Modal>
  );
}

/** COM-05: a mail as the export writes it: when, from, to, subject, body, and its files by name. */
export const mailLines = (m: TMail, state: TRoomState) => {
  const to = m.toCharacterIds.map((id) => state.characters.find((c) => c.id === id)?.name ?? "").join(", ");
  const files = m.attachments.length ? `\n  [${m.attachments.map((a) => a.name).join(", ")}]` : "";
  return `${new Date(m.sentAt).toISOString()} [${t("mail.inbox")}] ${m.from} → ${to}: ${m.subject}${m.body ? `\n  ${m.body.replace(/\n/g, "\n  ")}` : ""}${files}`;
};
