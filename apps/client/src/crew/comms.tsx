import { useEffect, useState } from "react";
import { LIMITS, type TChannel, type TCommsMessage, type TRoomState } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { shortName } from "../console/comms.js";
import { FailLine, timeOf } from "../console/frame.js";
import { send } from "../console/live.js";
import { Inbox, mailUnread } from "./inbox.js";

// C-03-comms · COMMS (F3; design docs/design/v2/crew/pages/C-03-comms.html): a tab per channel the player is in (the
// server sends no other), the open ones first, then the private line to the Warden in amber, then the closed ones,
// readable with no composer (COM-01…03). Unread counts (COM-04) are this browser's, as on the console; F3 shows their sum.
// INBOX (issue #12) follows the private line: the Warden's mail, its unread count the server's.

const MAX = LIMITS.message;
/** The private line's tab: everything outside a channel is between this player and the Warden. */
const WARDEN = "warden";
const INBOX = "inbox";
type Tab = { key: string; channel: TChannel | null };
export type Read = { read: Record<string, number>; mark: (key: string, at: number) => void };

export function commsTabs(state: TRoomState): Tab[] {
  const tab = (c: TChannel) => ({ key: c.id, channel: c });
  return [...state.channels.filter((c) => c.open).map(tab), { key: WARDEN, channel: null }, { key: INBOX, channel: null }, ...state.channels.filter((c) => !c.open).map(tab)];
}
const inTab = (m: TCommsMessage, key: string) => (key === WARDEN ? m.channelId === null : m.channelId === key);
export const unreadOf = (state: TRoomState, seatId: string, read: Read["read"], key: string) =>
  key === INBOX ? mailUnread(state) : state.messages.filter((m) => inTab(m, key) && m.fromSeatId !== seatId && m.sentAt > (read[key] ?? 0)).length;

/** `seen`: the program is on screen (its F-key on a phone; always from 768 px), so the tab it shows counts as read. */
export function CommsProgram({ state, seatId, comms, seen }: { state: TRoomState; seatId: string; comms: Read; seen: boolean }) {
  const locale = useLocale();
  const tabs = commsTabs(state);
  const [picked, setPicked] = useState(tabs[0]!.key);
  // A channel the player was taken out of goes with its tab.
  const tab = tabs.find((x) => x.key === picked) ?? tabs[0]!;
  const shown = state.messages.filter((m) => inTab(m, tab.key));
  const latest = shown.at(-1)?.sentAt ?? 0;
  useEffect(() => {
    if (seen && latest) comms.mark(tab.key, latest);
  }, [seen, tab.key, latest]);
  const privateLine = tab.key === WARDEN;
  const inbox = tab.key === INBOX;

  return (
    <div className="crew-section">
      <div className="chan-tabs" role="list">
        {tabs.map(({ key, channel }) => {
          const n = unreadOf(state, seatId, comms.read, key);
          const line = key === WARDEN;
          return (
            <button key={key} className={line ? "chan-tab chan-tab--private" : !channel || channel.open ? "chan-tab" : "chan-tab chan-tab--closed"} type="button" aria-current={key === tab.key} onClick={() => setPicked(key)}>
              <Icon id={key === INBOX ? "com.message" : line ? "com.private" : channel!.open ? "com.channel" : "act.lock"} />
              <span>{channel?.name ?? t(line ? "comms.crewPrivate" : "mail.inbox")}</span>
              {n > 0 && <span className={line ? "badge badge--private" : "badge"} aria-label={t("comms.unread", { n })}>{n}</span>}
            </button>
          );
        })}
      </div>
      {tabs.length === 2 && !inbox && <p className="help">{t("comms.crewNoChannels")}</p>}
      {inbox ? <Inbox state={state} /> : shown.length ? (
        <ol className="b-list msg-list" aria-live="polite">
          {shown.map((m) => {
            const warden = m.fromName === "WARDEN";
            return (
              <li key={m.id} className={privateLine ? "msg msg--private" : "msg"}>
                <time className="msg__time" dateTime={new Date(m.sentAt).toISOString()}>{timeOf(m.sentAt, locale)}</time>
                <div>
                  <div className="msg__head">
                    <span className={warden ? "msg__from msg__from--warden" : "msg__from"}>{warden && <Icon id="sys.warden" />}{warden ? m.fromName : shortName(m.fromName)}</span>
                    {privateLine && <span className="tag tag--private"><Icon id="com.private" /><span>{t("comms.private")}</span></span>}
                  </div>
                  <p className="msg__body" style={{ whiteSpace: "pre-line" }}>{m.body}</p>
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="help">{t("comms.noMessages")}</p>
      )}
      {inbox ? null : tab.channel && !tab.channel.open
        ? <p className="closed-note"><Icon id="act.lock" /><span>{t("comms.crewClosed")}</span></p>
        : <FixedComposer key={tab.key} to={tab.channel ? { channelId: tab.channel.id } : { toSeatId: state.seats.find((s) => s.role === "warden")?.id ?? "" }}
            label={tab.channel?.name ?? t("comms.crewPrivate")} placeholder={t(tab.channel ? "comms.placeholder" : "comms.crewPrivatePlaceholder")} />}
    </div>
  );
}

export type To = { channelId: string } | { toSeatId: string };

/**
 * COM-03 with its recipient fixed: the crew's tab (a channel, or the Warden on the private line) and the dock's quick
 * reply (W-dock), whose `open` is OPEN COMMS's link and makes it the dock's compact composer.
 */
export function FixedComposer({ to, label, placeholder, aria, open }: { to: To; label: string; placeholder: string; aria?: string; open?: string }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const privateTo = "toSeatId" in to;
  const submit = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    const ack = await send("comms:message", { ...to, body: text });
    setSending(false);
    setFailed(ack.ok ? null : ack.code);
    if (ack.ok) setText("");
  };
  return (
    <form className={`composer${privateTo ? " composer--private" : ""}${open ? " dock-composer" : ""}`} noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="composer__row">
        <span className="recipient__label">{t("comms.to")}</span>
        <span className={privateTo ? "tag tag--private" : "tag"}><Icon id={privateTo ? "com.private" : "com.channel"} /><span>{label}</span></span>
        <span className="char-count">{text.length} / {MAX}</span>
      </div>
      <textarea className="input input--area composer__text" maxLength={MAX} rows={2} aria-label={aria ?? t("comms.message")} value={text}
        placeholder={placeholder} onChange={(e) => setText(e.target.value)} />
      <FailLine code={failed} />
      <div className="composer__row composer__row--end">
        {open && <a className="btn btn--sm btn--ghost" href={open}><span>{t("comms.openComms")}</span><kbd className="kbd">4</kbd></a>}
        <button className={open ? "btn btn--primary btn--sm" : "btn btn--primary btn--compact"} type="submit" disabled={!text.trim() || sending}><Icon id="com.message" /><span>{t("comms.send")}</span></button>
      </div>
    </form>
  );
}
