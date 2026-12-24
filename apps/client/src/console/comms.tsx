import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { saveFile } from "../api.js";
import { LIMITS, type TChannel, type TCommsMessage, type TMail, type TRoomState } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { CloseChannel, MembersDrawer, OpenChannelDrawer } from "./comms-drawers.js";
import { mailLines, NewMailDrawer, SentMail } from "./mail.js";
import { FixedComposer } from "../crew/comms.js";
import { FailLine, timeOf, useRoom } from "./frame.js";

// W-06 · COMMS (`/warden/room/:id/comms`; design docs/design/v2/warden-b/pages/W-06.html, its panels W-06-channel and
// W-06-members): the channels and a private line per player on the left (COM-01, COM-02), the traffic on the right:
// ALL TRAFFIC with a filter, a channel with its MEMBERS and CLOSE, or one player's private line in amber; the composer
// writes to a channel or a player (COM-03), Ctrl ↵ sends. Unread counts (COM-04) are this browser's: what arrived
// since the view was last open. EXPORT writes what is shown as plain text (COM-05). MAIL (issue #12): NEW MAIL and SENT
// (console/mail.tsx); ALL TRAFFIC's export carries the mail too.

const MAX = LIMITS.message;
export type View = { kind: "all" } | { kind: "channel"; id: string } | { kind: "private"; seatId: string } | { kind: "mail" };
type To = { channelId: string } | { toSeatId: string };
type Filter = "all" | "private" | string;

/** Each player seat as a private line: its character's name in play, else its callsign; the callsign too. */
export function playersOf(state: TRoomState) {
  return state.seats
    .filter((s) => s.role === "player")
    .map((s) => ({ id: s.id, callsign: s.displayName, name: state.characters.find((c) => c.seatId === s.id && c.status !== "creating" && c.status !== "dead" && c.status !== "retired")?.name ?? s.displayName }));
}

/** How the traffic names a crew member, as the board does: the name's last word (DR. LENA IBARRA → IBARRA). */
export const shortName = (name: string) => name.trim().split(/\s+/).at(-1)!.toUpperCase();
/** Open channels first, then the closed ones, each in the order they were opened. */
const ordered = (channels: TChannel[]) => [...channels.filter((c) => c.open), ...channels.filter((c) => !c.open)];

/** The console signs WARDEN, a name no player may take (crewName in shared). */
const isWarden = (m: TCommsMessage) => m.fromName === "WARDEN";
/** A private line's player: whoever isn't the Warden. */
const playerOf = (m: TCommsMessage) => (isWarden(m) ? m.toSeatId ?? "" : m.fromSeatId);
const keyOf = (v: View) => (v.kind === "channel" ? v.id : v.kind === "private" ? `p:${v.seatId}` : v.kind);
/** The messages a view shows. A private line is everything sent to or from that player outside a channel. */
const inView = (m: TCommsMessage, v: View) =>
  v.kind === "mail" ? false : v.kind === "all" ? true : v.kind === "channel" ? m.channelId === v.id : m.channelId === null && (m.toSeatId === v.seatId || m.fromSeatId === v.seatId);

/** COM-04: when each view was last read in this browser, per room; one store, so W-06 and the dock agree. */
const reads = new Map<string, Record<string, number>>();
const readers = new Set<() => void>();
const subscribeRead = (f: () => void) => (readers.add(f), () => void readers.delete(f));
function readOf(key: string) {
  if (!reads.has(key)) {
    try {
      reads.set(key, JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, number>);
    } catch {
      reads.set(key, {});
    }
  }
  return reads.get(key)!;
}
export function useRead(roomId: string) {
  const key = `atl45.commsRead.${roomId}`;
  const read = useSyncExternalStore(subscribeRead, () => readOf(key));
  const mark = (k: string, at: number) => {
    const now = readOf(key);
    if ((now[k] ?? 0) >= at) return;
    const next = { ...now, [k]: at };
    reads.set(key, next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // A private window: the counts last the page.
    }
    readers.forEach((f) => f());
  };
  return { read, mark };
}
/** What arrived in a view since it was last read, other than the reader's own. */
const unreadIn = (state: TRoomState, me: string, read: Record<string, number>, v: View) =>
  state.messages.filter((m) => inView(m, v) && m.fromSeatId !== me && m.sentAt > (read[keyOf(v)] ?? 0)).length;
/** Every channel and private line a Warden can open, with the query that opens W-06 on it (the dock's rows). */
const viewsOf = (state: TRoomState) => [
  ...ordered(state.channels).map((c) => ({ v: { kind: "channel", id: c.id } as View, q: `channel=${c.id}`, name: c.name, private: false })),
  ...playersOf(state).map((p) => ({ v: { kind: "private", seatId: p.id } as View, q: `line=${p.id}`, name: p.name, private: true }))
];
/** The dock tab's badge: everything unread. */
export const commsUnread = (state: TRoomState, me: string, read: Record<string, number>) => viewsOf(state).reduce((n, x) => n + unreadIn(state, me, read, x.v), 0);

export function CommsModule() {
  const { live, roomId } = useRoom();
  const state = live.state!;
  const me = live.joined?.seatId ?? "";
  const players = playersOf(state);
  // The dock's rows open a channel (?channel=) or a private line (?line=).
  const [view, setView] = useState<View>(() => {
    const q = new URLSearchParams(location.search);
    const channel = q.get("channel"), line = q.get("line");
    return channel ? { kind: "channel", id: channel } : line ? { kind: "private", seatId: line } : q.has("mail") ? { kind: "mail" } : { kind: "all" };
  });
  const [filter, setFilter] = useState<Filter>("all");
  const [panel, setPanel] = useState<"open" | "members" | "close" | "mail" | null>(null);
  const { read, mark } = useRead(roomId);
  const channel = view.kind === "channel" ? state.channels.find((c) => c.id === view.id) : undefined;
  // A channel deleted elsewhere, or a seat gone, takes its view with it.
  useEffect(() => {
    if ((view.kind === "channel" && !channel) || (view.kind === "private" && !players.some((p) => p.id === view.seatId))) setView({ kind: "all" });
  });
  const shown = state.messages.filter((m) => inView(m, view) && (view.kind !== "all" || filter === "all" || (filter === "private" ? m.channelId === null : m.channelId === filter)));
  const latest = shown.at(-1)?.sentAt ?? 0;
  useEffect(() => {
    if (view.kind !== "all" && view.kind !== "mail" && latest) mark(keyOf(view), latest);
  }, [view, latest]);
  const unread = (v: View) => unreadIn(state, me, read, v);
  const nameOfChannel = (id: string | null) => state.channels.find((c) => c.id === id);
  const nameOfSeat = (id: string) => players.find((p) => p.id === id)?.name ?? "";
  const channels = ordered(state.channels);

  return (
    <div className="comms-layout">
      <div className="module-head">
        <h1 className="module-head__title"><Icon id="mod.comms" /><span>{t("frame.module.comms")}</span><kbd className="kbd">4</kbd></h1>
        <div className="module-head__meta">
          <span>{t("comms.counts", { channels: state.channels.length, lines: players.length })}</span>
          <span>{t("comms.ownOnly")}</span>
        </div>
      </div>
      <nav className="channel-nav" aria-label={t("comms.nav")}>
        <section className="channel-group">
          <div className="channel-group__head">
            <h2 className="channel-group__title"><Icon id="com.channel" /><span>{t("comms.channels")}</span></h2>
            <button className="btn btn--sm btn--secondary" type="button" onClick={() => setPanel("open")}><Icon id="act.add" /><span>{t("comms.openChannel")}</span></button>
          </div>
          {state.channels.length ? (
            <ul className="b-list channel-list">
              <li>
                <button className="channel" type="button" aria-current={view.kind === "all" || undefined} onClick={() => setView({ kind: "all" })}>
                  <Icon id="com.message" /><span className="channel__name"><span>{t("comms.allTraffic")}</span><span className="channel__meta"><span>{t("comms.allTrafficMeta")}</span></span></span><span />
                </button>
              </li>
              {channels.map((c) => <ChannelRow key={c.id} c={c} names={c.memberIds.map((id) => shortName(nameOfSeat(id)))} current={view.kind === "channel" && view.id === c.id} unread={unread({ kind: "channel", id: c.id })} onOpen={() => setView({ kind: "channel", id: c.id })} />)}
            </ul>
          ) : (
            <div className="channel-empty"><h3 className="channel-empty__title">{t("comms.noChannels")}</h3><p className="side-block__hint">{t("comms.noChannelsText")}</p></div>
          )}
        </section>
        <section className="channel-group">
          <div className="channel-group__head"><h2 className="channel-group__title"><Icon id="com.private" /><span>{t("comms.privateLines")}</span></h2></div>
          <ul className="b-list channel-list">
            {players.map((p) => {
              const n = unread({ kind: "private", seatId: p.id });
              return (
                <li key={p.id}>
                  <button className="channel channel--private" type="button" aria-current={(view.kind === "private" && view.seatId === p.id) || undefined} onClick={() => setView({ kind: "private", seatId: p.id })}>
                    <Icon id="com.private" />
                    <span className="channel__name"><span>{p.name}</span><span className="channel__meta"><span className="channel__kind">{t("comms.private")}</span><span>· {p.callsign}</span></span></span>
                    {n > 0 ? <span className="badge badge--private" aria-label={t("comms.unread", { n })}>{n}</span> : <span />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
        <section className="channel-group">
          <div className="channel-group__head">
            <h2 className="channel-group__title"><Icon id="com.message" /><span>{t("mail.title")}</span></h2>
            <button className="btn btn--sm btn--secondary" type="button" onClick={() => setPanel("mail")}><Icon id="act.add" /><span>{t("mail.new")}</span></button>
          </div>
          <ul className="b-list channel-list">
            <li>
              <button className="channel" type="button" aria-current={view.kind === "mail" || undefined} onClick={() => setView({ kind: "mail" })}>
                <Icon id="com.message" /><span className="channel__name"><span>{t("mail.sent")}</span><span className="channel__meta"><span>{t("mail.sentMeta", { n: state.mails.length, unread: state.mails.filter((m) => m.readBy.length < m.toCharacterIds.length).length })}</span></span></span><span />
              </button>
            </li>
          </ul>
        </section>
      </nav>
      <section className={view.kind === "private" ? "cpanel traffic traffic--private" : "cpanel traffic"} aria-label={t("comms.traffic")}>
        <div className="cpanel__head">
          {view.kind === "all" ? (
            <>
              <h2 className="cpanel__title"><Icon id="com.message" /><span>{t("comms.allTraffic")}</span></h2>
              {state.channels.length > 0 && (
                <div className="seg filter-bar" role="group" aria-label={t("comms.filter")}>
                  {([["all", t("comms.filterAll")], ...channels.map((c) => [c.id, c.name]), ["private", t("comms.filterPrivate")]] as [string, string][]).map(([id, label]) => (
                    <button key={id} className="seg__opt" type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}><span>{label}</span></button>
                  ))}
                </div>
              )}
            </>
          ) : view.kind === "mail" ? (
            <h2 className="cpanel__title"><Icon id="com.message" /><span>{t("mail.sent")}</span></h2>
          ) : view.kind === "channel" && channel ? (
            <>
              <h2 className="cpanel__title"><Icon id={channel.open ? "com.channel" : "act.lock"} /><span>{channel.name}</span></h2>
              <span className="channel__meta"><span>{channel.memberIds.map((id) => shortName(nameOfSeat(id))).join(" · ")}</span><span> · {t(channel.open ? "comms.open" : "comms.closed")}</span></span>
            </>
          ) : (
            <>
              <h2 className="cpanel__title traffic__head-private"><Icon id="com.private" /><span>{t("comms.privateOf", { name: nameOfSeat(view.kind === "private" ? view.seatId : "") })}</span></h2>
              <span className="channel__meta">{t("comms.onlyYouTwo", { name: nameOfSeat(view.kind === "private" ? view.seatId : "") })}</span>
            </>
          )}
          <span className="cpanel__tools">
            {channel?.open && (
              <>
                <button className="btn btn--sm btn--secondary" type="button" onClick={() => setPanel("members")}><Icon id="com.crew_online" /><span>{t("comms.members")}</span></button>
                <button className="btn btn--sm btn--danger" type="button" onClick={() => setPanel("close")}><Icon id="act.lock" /><span>{t("comms.close")}</span></button>
              </>
            )}
            <button className="btn btn--sm btn--secondary" type="button" onClick={() => exportText(view.kind === "mail" ? [] : shown, view.kind === "mail" || (view.kind === "all" && filter === "all") ? state.mails : [], state, nameOfSeat, live.state!.room.code)}><Icon id="act.export" /><span>{t("comms.export")}</span></button>
          </span>
        </div>
        <div className="cpanel__body cpanel__body--flush">
          {view.kind === "mail" ? <SentMail state={state} /> : shown.length ? (
            <ol className="b-list msg-list" aria-live="polite">
              {shown.map((m) => <Message key={m.id} m={m} channel={nameOfChannel(m.channelId)} lineOf={nameOfSeat} tagged={view.kind === "all"} />)}
            </ol>
          ) : (
            <p className="side-block__hint" style={{ padding: "var(--cs-4)" }}>{t("comms.noMessages")}</p>
          )}
        </div>
        {view.kind === "mail" ? null : channel && !channel.open ? (
          <p className="side-block__hint" style={{ padding: "var(--cs-4)" }}>{t("comms.closedHint")}</p>
        ) : (
          <Composer key={keyOf(view)} view={view} channels={channels} players={players} />
        )}
      </section>
      {panel === "open" && <OpenChannelDrawer players={players} onClose={() => setPanel(null)} onOpened={(id) => { setPanel(null); setView({ kind: "channel", id }); }} />}
      {panel === "members" && channel && <MembersDrawer channel={channel} players={players} onClose={() => setPanel(null)} />}
      {panel === "mail" && <NewMailDrawer state={state} onClose={() => setPanel(null)} onSent={() => { setPanel(null); setView({ kind: "mail" }); }} />}
      {panel === "close" && channel && <CloseChannel channel={channel} names={channel.memberIds.map(nameOfSeat)} onClose={() => setPanel(null)} />}
    </div>
  );
}

function ChannelRow({ c, names, current, unread, onOpen }: { c: TChannel; names: string[]; current: boolean; unread: number; onOpen: () => void }) {
  return (
    <li>
      <button className={c.open ? "channel" : "channel channel--closed"} type="button" aria-current={current || undefined} onClick={onOpen}>
        <Icon id={c.open ? "com.channel" : "act.lock"} />
        <span className="channel__name">
          <span>{c.name}</span>
          <span className="channel__meta">{c.open ? <><span>{names.join(" · ")}</span><span> · {t("comms.open")}</span></> : <span className="channel__kind">{t("comms.closedReadable")}</span>}</span>
        </span>
        {unread > 0 ? <span className="badge" aria-label={t("comms.unread", { n: unread })}>{unread}</span> : <span />}
      </button>
    </li>
  );
}

/**
 * `tagged`: ALL TRAFFIC names each message's channel or line; a channel's or a line's own view doesn't need to. `brief`:
 * the dock's narrow list, a private line's tag without its name or the arrow.
 */
function Message({ m, channel, lineOf, tagged, brief = false }: { m: TCommsMessage; channel: TChannel | undefined; lineOf: (id: string) => string; tagged: boolean; brief?: boolean }) {
  const locale = useLocale();
  const privateTo = m.channelId === null;
  const warden = isWarden(m);
  const line = privateTo ? lineOf(playerOf(m)) : "";
  return (
    <li className={privateTo ? "msg msg--private" : channel && !channel.open ? "msg msg--closed" : "msg"}>
      <time className="msg__time" dateTime={new Date(m.sentAt).toISOString()}>{timeOf(m.sentAt, locale)}</time>
      <div>
        <div className="msg__head">
          <span className={warden ? "msg__from msg__from--warden" : "msg__from"}>{warden && <Icon id="sys.warden" />}{warden ? m.fromName : shortName(m.fromName)}</span>
          {privateTo && !brief && <span className="msg__to">→ {warden ? shortName(line) : t("comms.warden")}</span>}
          {!tagged ? null : privateTo ? (
            <span className="tag tag--private"><Icon id="com.private" /><span>{t("comms.private")}</span>{!brief && <> · {shortName(line)}</>}</span>
          ) : channel && !channel.open ? (
            <span className="tag tag--hidden"><Icon id="act.lock" /><span>{channel.name} · {t("comms.closed")}</span></span>
          ) : (
            <span className="tag"><Icon id="com.channel" /><span>{channel?.name ?? ""}</span></span>
          )}
        </div>
        <p className="msg__body" style={{ whiteSpace: "pre-line" }}>{m.body}</p>
      </div>
    </li>
  );
}

/** COM-03: to a channel or a player; the view picks the first, the menu any open channel or any player. */
function Composer({ view, channels, players }: { view: View; channels: TChannel[]; players: { id: string; name: string }[] }) {
  const { send } = useRoom();
  const open = channels.filter((c) => c.open);
  const first: To | null =
    view.kind === "channel" ? { channelId: view.id }
    : view.kind === "private" ? { toSeatId: view.seatId }
    : open[0] ? { channelId: open[0].id }
    : players[0] ? { toSeatId: players[0].id }
    : null;
  // The view's own recipient until another is picked; a picked channel that closes falls back to it.
  const [picked, setTo] = useState<To | null>(null);
  const to = picked && !("channelId" in picked && !open.some((c) => c.id === picked.channelId)) ? picked : first;
  const [text, setText] = useState("");
  const [menu, setMenu] = useState(false);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const privateTo = to !== null && "toSeatId" in to;
  const player = privateTo ? players.find((p) => p.id === to.toSeatId)?.name ?? "" : "";
  const label = to === null ? "" : privateTo ? t("comms.privateOf", { name: player }) : channels.find((c) => "channelId" in to && c.id === to.channelId)?.name ?? "";
  useEffect(() => {
    if (!menu) return;
    const outside = (e: Event) => !box.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [menu]);
  const submit = async () => {
    if (!to || !text.trim() || sending) return;
    setSending(true);
    const ack = await send("comms:message", { ...to, body: text });
    setSending(false);
    setFailed(ack.ok ? null : ack.code);
    if (ack.ok) setText("");
  };
  const key = (e: ReactKeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void submit();
    } else if (e.key === "Escape" && menu) {
      e.preventDefault();
      setMenu(false);
    }
  };
  if (!to) return null;
  const pick = (next: To) => {
    setTo(next);
    setMenu(false);
  };
  return (
    <form className={privateTo ? "composer composer--private" : "composer"} noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} onKeyDown={key}>
      <div className="composer__row">
        <div className="recipient" ref={box}>
          <span className="recipient__label">{t("comms.to")}</span>
          <button className={privateTo ? "recipient__btn recipient__btn--private" : "recipient__btn"} type="button" aria-haspopup="listbox" aria-expanded={menu} onClick={() => setMenu(!menu)}>
            <Icon id={privateTo ? "com.private" : "com.channel"} /><span>{label}</span>
          </button>
          {menu && (
            <div className="recipient-menu" role="listbox" aria-label={t("comms.recipient")}>
              {channels.length > 0 && <div className="recipient-menu__group">{t("comms.channels")}</div>}
              {channels.map((c) => (
                <button key={c.id} className="recipient-menu__item" type="button" role="option" aria-selected={"channelId" in to && to.channelId === c.id} disabled={!c.open} onClick={() => pick({ channelId: c.id })}>
                  <Icon id={c.open ? "com.channel" : "act.lock"} /><span>{c.name}</span>{!c.open && <span className="is-muted">{t("comms.closed")}</span>}
                </button>
              ))}
              <div className="recipient-menu__group">{t("comms.privateLines")}</div>
              {players.map((p) => (
                <button key={p.id} className="recipient-menu__item recipient-menu__item--private" type="button" role="option" aria-selected={"toSeatId" in to && to.toSeatId === p.id} onClick={() => pick({ toSeatId: p.id })}>
                  <Icon id="com.private" /><span>{t("comms.privateOf", { name: p.name })}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <span className="char-count">{text.length} / {MAX}</span>
      </div>
      <textarea className="input input--area composer__text" maxLength={MAX} rows={2} aria-label={t("comms.message")} value={text}
        placeholder={privateTo ? t("comms.privatePlaceholder", { name: player }) : t("comms.placeholder")} onChange={(e) => setText(e.target.value)} />
      <FailLine code={failed} />
      <div className="composer__row composer__row--end">
        <span className="kbd-hint"><kbd className="kbd">Ctrl</kbd><kbd className="kbd">↵</kbd></span>
        <button className="btn btn--primary btn--compact" type="submit" disabled={!text.trim() || sending}><Icon id="com.message" /><span>{t("comms.send")}</span></button>
      </div>
    </form>
  );
}

/** COM-05: what the view shows, as plain text, one line a message; the mail among them by time (issue #12). */
function exportText(messages: TCommsMessage[], mails: TMail[], state: TRoomState, nameOfSeat: (id: string) => string, code: string) {
  const where = (m: TCommsMessage) => (m.channelId ? `#${state.channels.find((c) => c.id === m.channelId)?.name ?? ""}` : `${t("comms.private")} · ${nameOfSeat(playerOf(m))}`);
  const lines = [
    ...messages.map((m) => ({ at: m.sentAt, text: `${new Date(m.sentAt).toISOString()} [${where(m)}] ${m.fromName}: ${m.body}` })),
    ...mails.map((m) => ({ at: m.sentAt, text: mailLines(m, state) }))
  ].sort((a, b) => a.at - b.at);
  const text = lines.map((x) => x.text).join("\n") + "\n";
  saveFile(new Blob([text], { type: "text/plain;charset=utf-8" }), `comms-${code}.txt`);
}

/**
 * W-dock's COMMS tab: what is unread (each row opens W-06 there), the last messages, a quick reply to whoever wrote
 * last (their open channel, else their private line), and OPEN COMMS.
 */
export function DockComms({ state, me }: { state: TRoomState; me: string }) {
  const { read } = useRead(state.room.id);
  const base = `/warden/room/${state.room.id}/comms`;
  const players = playersOf(state);
  const nameOfSeat = (id: string) => players.find((p) => p.id === id)?.name ?? "";
  const rows = viewsOf(state).map((x) => ({ ...x, n: unreadIn(state, me, read, x.v) })).filter((x) => x.n > 0);
  const latest = state.messages.filter((m) => m.fromSeatId !== me).at(-1);
  const channel = latest && state.channels.find((c) => c.id === latest.channelId);
  const to: To | null = !latest ? null : channel?.open ? { channelId: channel.id } : latest.channelId === null ? { toSeatId: latest.fromSeatId } : null;
  return (
    <div className="dock-tab">
      {rows.length > 0 && (
        <ul className="b-list dock-channels">
          {rows.map((x) => (
            <li key={x.q}>
              <a className={x.private ? "channel channel--private" : "channel"} href={`${base}?${x.q}`}>
                <Icon id={x.private ? "com.private" : "com.channel"} />
                <span className="channel__name"><span>{x.name}</span>{x.private && <span className="channel__meta"><span className="channel__kind">{t("comms.private")}</span></span>}</span>
                <span className={x.private ? "badge badge--private" : "badge"} aria-label={t("comms.unread", { n: x.n })}>{x.n}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {state.messages.length ? (
        <ol className="b-list msg-list dock-msgs" aria-live="polite">
          {state.messages.slice(-5).map((m) => <Message key={m.id} m={m} channel={state.channels.find((c) => c.id === m.channelId)} lineOf={nameOfSeat} tagged brief />)}
        </ol>
      ) : (
        <p className="side-block__hint dock-msgs">{t("comms.noMessages")}</p>
      )}
      {to ? (
        <FixedComposer key={JSON.stringify(to)} to={to} open={base} aria={t("comms.quickReply")} placeholder={t("comms.quickReplyPlaceholder")}
          label={"channelId" in to ? channel!.name : t("comms.privateOf", { name: nameOfSeat(to.toSeatId) })} />
      ) : (
        <a className="btn btn--sm btn--ghost" href={base}><span>{t("comms.openComms")}</span><kbd className="kbd">4</kbd></a>
      )}
    </div>
  );
}
