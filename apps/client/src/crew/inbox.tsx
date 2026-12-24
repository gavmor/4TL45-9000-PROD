import { useEffect, useRef, useState } from "react";
import type { TMail, TMailAttachment, TRoomState } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { timeOf } from "../console/frame.js";
import { send } from "../console/live.js";

// Issue #12 (COM-06, COM-07): the crew's INBOX, a tab of COMMS (F3). The server sends only this character's mail, each
// naming only them, so everything here is theirs. Read-only: no reply, forward or compose. Opening a mail marks it read
// on the server (the Warden sees it); unread mail counts on the F3 badge.

/** Unread: the player's copy names only their own reading, so an empty `readBy` is an unopened mail. */
export const mailUnread = (state: TRoomState) => state.mails.filter((m) => !m.readBy.length).length;

/** 1.2 MB, or 340 KB under a megabyte. */
export function sizeOf(bytes: number, locale: string) {
  const mb = bytes / 1024 / 1024;
  return mb >= 1 ? `${mb.toLocaleString(locale, { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** A mail's attachments: pictures inline (a tap opens them whole), files by name and size, each a download. */
export function Attachments({ files }: { files: TMailAttachment[] }) {
  const locale = useLocale();
  const images = files.filter((a) => a.kind === "image");
  const docs = files.filter((a) => a.kind === "file");
  return (
    <>
      {images.length > 0 && (
        <div className="mail__images">
          {images.map((a) => (
            <a key={a.url} href={a.url} target="_blank" rel="noopener noreferrer"><img className="mail__image" src={a.url} alt={a.alt || a.name} /></a>
          ))}
        </div>
      )}
      {docs.length > 0 && (
        <ul className="b-list mail__files">
          {docs.map((a) => (
            <li key={a.url}>
              <a className="btn btn--sm btn--secondary" href={a.url} download={a.name}><Icon id="act.export" /><span>{a.name}</span><span className="is-muted">{sizeOf(a.bytes, locale)}</span></a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function Inbox({ state }: { state: TRoomState }) {
  const locale = useLocale();
  const [open, setOpen] = useState<string | null>(null);
  const mails = [...state.mails].reverse();
  const mail = mails.find((m) => m.id === open);
  // Opening it is reading it; a recalled one closes.
  useEffect(() => {
    if (mail && !mail.readBy.length) void send("comms:mail-read", { mailId: mail.id });
  }, [mail?.id]);
  if (mail) return <MailView m={mail} onBack={() => setOpen(null)} />;
  if (!mails.length) return <p className="help">{t("mail.empty")}</p>;
  return (
    <ol className="b-list msg-list">
      {mails.map((m) => {
        const unread = !m.readBy.length;
        const label = [m.from, m.subject, unread ? t("mail.unread") : "", m.attachments.length ? t("mail.attachedLabel", { n: m.attachments.length }) : ""].filter(Boolean).join(", ");
        return (
          <li key={m.id}>
            <button className={unread ? "msg mail-row mail-row--unread" : "msg mail-row"} type="button" aria-label={label} onClick={() => setOpen(m.id)}>
              <time className="msg__time" dateTime={new Date(m.sentAt).toISOString()}>{timeOf(m.sentAt, locale)}</time>
              <span>
                <span className="msg__head">
                  <span className="msg__from">{m.from}</span>
                  {unread && <span className="tag tag--new">{t("mail.newTag")}</span>}
                  {m.attachments.length > 0 && <span className="tag">{t("mail.attached", { n: m.attachments.length })}</span>}
                </span>
                <span className="mail-row__subject">{m.subject}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function MailView({ m, onBack }: { m: TMail; onBack: () => void }) {
  const locale = useLocale();
  // Opened, the reader lands on its subject.
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), []);
  return (
    <article className="mail" aria-labelledby="mail-subject">
      <button className="btn btn--sm btn--ghost mail__back" type="button" onClick={onBack}><Icon id="nav.prev" /><span>{t("mail.back")}</span></button>
      <div className="msg__head">
        <span className="msg__from">{m.from}</span>
        <time className="msg__time" dateTime={new Date(m.sentAt).toISOString()}>{timeOf(m.sentAt, locale)}</time>
      </div>
      <h3 className="mail__subject" id="mail-subject" tabIndex={-1} ref={head}>{m.subject}</h3>
      {m.body && <p className="msg__body" style={{ whiteSpace: "pre-line" }}>{m.body}</p>}
      <Attachments files={m.attachments} />
    </article>
  );
}
