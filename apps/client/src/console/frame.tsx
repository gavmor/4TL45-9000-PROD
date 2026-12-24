import { asks, LIMITS } from "@4tl45/shared";
import { readKey, writeKey } from "../storage.js";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { encode } from "uqr";
import { clock, hms, two, useApi, useNow } from "../api.js";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import type { WardenView } from "../session.js";
import { usePageTitle } from "../shell.js";
import { armAudio, sting } from "../audio/bus.js";
import { DockLog } from "../crew/log.js";
import { ConsoleMenu, LangSwitch, Modal, PANELS, shortcutsOff, tabKeys } from "./console.js";
import { DockComms, commsUnread, useRead } from "./comms.js";
import { DockNotes } from "./notes.js";
import { type Ack, type Live, openRoom, retryNow, send, useLive } from "./live.js";

// The frame around every page inside a room (design W-frame): system bar, module rail, main area and dock. The dock
// keeps the safety alerts in reach even while the main area waits out a reconnect.

export type ModuleId = "ops" | "crew" | "map" | "comms" | "events" | "notes" | "replay" | "room";
const MODULES: [ModuleId, IconId][] = [
  ["ops", "mod.ops"], ["crew", "mod.crew"], ["map", "mod.nav"], ["comms", "mod.comms"],
  ["events", "mod.events"], ["notes", "mod.notes"], ["replay", "mod.replay"], ["room", "mod.room"]
];

interface RoomContext {
  live: Live;
  roomId: string;
  /** The players' join link for this room's code. */
  link: string;
  openQr: () => void;
  copy: (text: string, what: "code" | "link") => void;
  send: (name: string, payload?: unknown) => Promise<Ack>;
}
const Ctx = createContext<RoomContext | null>(null);
export const useRoom = () => useContext(Ctx)!;

/** A wall-clock time in this locale, 24 h. */
export const timeOf = (ts: number, locale: string, seconds = false) =>
  new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}), hour12: false }).format(ts);

/**
 * A failed action's words, title and text. A TIMEOUT means no answer came and the action may have landed, so it never
 * says "refused" (external review I-09): retrying a hit that did land would deal it twice. OFFLINE: an anonymous
 * safety intent the link-down page didn't queue (live.ts, SAF-01).
 */
export const failWords = (code: string | null | undefined): [string, string] =>
  code === "TIMEOUT" ? [t("room.error.noAnswer"), t("room.error.noAnswerText")]
  : code === "OFFLINE" ? [t("room.error.offline"), t("room.error.offlineText")]
  : code === "LOW_DISK" ? [t("room.error.lowDisk"), t("room.error.lowDiskText")]
  : code === "LOG_FULL" ? [t("room.error.logFull"), t("room.error.logFullText")]
  : [t("room.error.generic"), t("room.error.genericText")];
/** The refusals whose advice is the point: their one line keeps it. */
export const ADVISED = ["TIMEOUT", "OFFLINE", "LOW_DISK", "LOG_FULL"];
/** The same as one line, where only a title fits. */
export const failLine = (code: string | null | undefined) => (ADVISED.includes(code ?? "") ? failWords(code).join(" · ") : failWords(code)[0]);

/** A refusal in one line, under what asked for it; nothing without a code. */
export const FailLine = ({ code }: { code: string | null }) => (code ? <p className="inline-error" role="alert"><Icon id="roll.panic" className="px-icon" /><span>{failLine(code)}</span></p> : null);

/** PRD #71: a room's uploads past their quota, with what it holds, in one line. */
export const storageFull = ({ usedBytes = 0, limitBytes = 256 * 1024 ** 2 }: { usedBytes?: number; limitBytes?: number }) =>
  `${t("room.error.storageFull", { used: Math.round(usedBytes / 1024 ** 2), limit: Math.round(limitBytes / 1024 ** 2) })} · ${t("room.error.storageFullText")}`;

// Re-exported for the modules, which import their room tools from here.
export { shortcutsOff };

/** NET-04: a round trip this slow (ms), or none, reads LINK POOR. */
const POOR_MS = 500;

export function RoomConsole({ roomId, module, title, children }: { roomId: string; module: ModuleId; title: string; children: ReactNode }) {
  usePageTitle(title);
  useEffect(() => openRoom({ as: "warden", roomId }), [roomId]);
  const live = useLive();
  const me = useApi<{ warden: WardenView; lan?: string[] }>("/api/auth/me");
  const [qr, setQr] = useState(false);
  // LOCAL NETWORK: the address the phones use when this console is open on the server's own PC. "" is off; never
  // chosen (null), it is the address the server offers, so the first QR already works on a phone.
  const [kept, setLan] = useState(() => (LOOPBACK ? readKey("atl45.lan") : ""));
  const offer = me.state === "ok" ? me.data.lan?.[0] ?? "" : "";
  const lan = kept ?? (lanOrigin(offer) ? offer : "");
  const keepLan = (text: string) => {
    setLan(text);
    writeKey("atl45.lan", text);
  };
  const [copied, setCopied] = useState("");
  const [collapsed, setCollapsed] = useState(() => readKey("atl45.rail") === "collapsed");
  const room = live.state?.room;
  const link = room ? `${lanOrigin(lan) ?? location.origin}/?code=${room.code}` : "";

  const ctx = useMemo<RoomContext>(
    () => ({
      live,
      roomId,
      link,
      openQr: () => setQr(true),
      copy: (text, what) => {
        // No clipboard API over plain http (a LAN game), or permission refused: the old way, then say so.
        (navigator.clipboard?.writeText(text) ?? Promise.reject(new Error("no clipboard")))
          .catch(() => (copyByHand(text) ? undefined : Promise.reject(new Error("no copy"))))
          .then(
            () => setCopied(t(what === "code" ? "frame.copiedCode" : "frame.copiedLink")),
            () => setCopied(t("frame.copyFailed"))
          );
      },
      send
    }),
    [live, roomId, link]
  );

  useEffect(() => {
    if (!copied) return;
    const clear = setTimeout(() => setCopied(""), 2500);
    return () => clearTimeout(clear);
  }, [copied]);

  const toggleRail = () =>
    setCollapsed((c) => {
      writeKey("atl45.rail", c ? "expanded" : "collapsed");
      return !c;
    });

  // 1–8 open a module, [ collapses the rail, Q shows the invite, Shift+A acknowledges the oldest safety alert, ? and ,
  // open settings (W-10, where the shortcut sheet lives).
  const waiting = live.state?.safety.signals.filter((s) => s.ack === null) ?? [];

  // SAF-02: a safety signal that arrives sounds the two-tone alarm (audio unlocks on the first click or key). The ones
  // already waiting when the console opened are on screen; they don't ring again on a reload.
  useEffect(armAudio, []);
  const heard = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!live.state) return;
    const ids = waiting.map((s) => s.id);
    if (heard.current && ids.some((id) => !heard.current!.has(id))) sting("alarm");
    heard.current = new Set([...(heard.current ?? []), ...ids]);
  });

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (shortcutsOff(e)) return;
      const n = Number(e.key);
      const target = n >= 1 && n <= 8 ? MODULES[n - 1] : undefined;
      if (target && !e.shiftKey) {
        if (target[0] !== module) location.assign(`/warden/room/${roomId}/${target[0]}`);
      } else if (e.key === "[") toggleRail();
      else if (e.key.toLowerCase() === "q" && !e.shiftKey && live.state) setQr(true);
      else if (e.key === "A" && e.shiftKey && waiting[0]) void ack(waiting[0]);
      else if (e.key === "?" || e.key === ",") location.assign(e.key === "?" ? "/warden/settings#shortcuts" : "/warden/settings");
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });

  const warden = me.state === "ok" ? me.data.warden : null;
  const lost = live.conn === "lost";
  // One owner for the rail's and dock's inert, by hand as the panels' is: a React prop beside a panel's hand-set value
  // was cleared by that panel's cleanup when the room was lost under it (R-021). A lost room never comes back here.
  useEffect(() => {
    if (lost) for (const el of document.querySelectorAll<HTMLElement>(".console .rail, .console .dock")) el.inert = true;
  }, [lost]);
  // The first connect shows nothing; the overlay comes with the first scheduled redial.
  const waitingConn = live.conn === "reconnecting" || (live.conn === "connecting" && live.retryAt > 0);

  return (
    <Ctx.Provider value={ctx}>
      <a className="skip-link" href="#main">{t("shell.skip")}</a>
      <div className="console" data-rail={collapsed ? "collapsed" : "expanded"}>
        <RoomBar live={live} warden={warden} />
        <div className="console__body">
          <nav className="rail" id="rail" aria-label={t("frame.modules")}>
            <ul className="rail__list">
              {MODULES.map(([id, icon], i) => (
                <li key={id}>
                  <a className="rail__item" href={`/warden/room/${roomId}/${id}`} aria-keyshortcuts={String(i + 1)} aria-current={id === module ? "page" : undefined}>
                    <Icon id={icon} /><span className="rail__text"><span>{t(`frame.module.${id}`)}</span></span>
                    {/* PUZ-05: a player's ACCESS waits on MAP's PUZZLES, counted here from any module. */}
                    {id === "map" && !!live.state && asks(live.state) > 0 && <span className="badge" aria-label={t("puzzle.requestsWaiting", { n: asks(live.state) })}>{asks(live.state)}</span>}
                    <kbd className="kbd">{i + 1}</kbd>
                  </a>
                </li>
              ))}
            </ul>
            <button className="rail__toggle" type="button" aria-controls="rail" aria-expanded={!collapsed} title={t("frame.collapse")} onClick={toggleRail}>
              <Icon id="nav.collapse" /><span className="rail__toggle-label">{t("frame.collapseLabel")}</span><kbd className="kbd">[</kbd>
            </button>
          </nav>
          <main id="main" className="console__main">
            {lost ? (
              <RoomLost reason={live.lost} />
            ) : (
              <>
                <div className="module module--flush" inert={waitingConn}>{live.state && children}</div>
                {waitingConn && <Reconnect live={live} />}
              </>
            )}
          </main>
          <Dock live={live} />
        </div>
        <div id={PANELS} />
        <span className="visually-hidden" role="status">{copied}</span>
      </div>
      {qr && room && !lost && <QrPanel key={offer} code={room.code} link={link} lan={lan} offer={offer} onLan={keepLan} onClose={() => setQr(false)} />}
    </Ctx.Provider>
  );
}

function RoomBar({ live, warden }: { live: Live; warden: WardenView | null }) {
  const { copy, openQr } = useRoom();
  const room = live.state?.room;
  const now = useNow(room?.status === "live");
  const crew = live.state?.seats.filter((s) => s.role === "player") ?? [];
  const waiting = live.state?.safety.signals.filter((s) => s.ack === null).length ?? 0;
  // A lost room still has a server that answered: the link is fine, the room is gone (W-frame room-lost).
  const linkUp = live.conn === "connected" || live.conn === "lost";
  // NET-04: a slow or unanswered ping turns the link amber; its tooltip says how slow.
  const poor = linkUp && live.latency !== null && live.latency >= POOR_MS;
  const quality = !linkUp ? "lost" : poor ? "poor" : "good";
  const latency = live.latency === null ? undefined : live.latency === Infinity ? t("frame.noPing") : t("frame.latency", { n: live.latency });
  return (
    <header className="sysbar">
      <a className="sysbar__mark" href="/warden" aria-label={t("console.markLabel")}>4TL45</a>
      {room && (
        <>
          <span className="sysbar__item"><span className="sysbar__label">{t("frame.room")}</span><strong className="sysbar__value sysbar__room">{room.name}</strong></span>
          <span className="sysbar__item">
            <span className="sysbar__label">{t("frame.code")}</span><strong className="sysbar__value sysbar__value--code">{room.code}</strong>
            <button className="icon-btn icon-btn--ghost" type="button" aria-label={t("frame.copyCode")} title={t("frame.copyCode")} onClick={() => copy(room.code, "code")}><Icon id="act.copy" /></button>
            <button className="icon-btn icon-btn--ghost" type="button" aria-label={t("frame.showQr")} title={t("frame.showQrKey")} onClick={openQr}><Icon id="act.qr" /></button>
          </span>
          <span className="sysbar__item"><span className="sysbar__label">{t("frame.session")}</span><strong className="sysbar__value">{two(room.session)}</strong></span>
          {room.status === "live" && room.sessionStartedAt != null && (
            <span className="sysbar__item"><Icon id="sys.clock" /><strong className="sysbar__value">{hms(now + live.offset - room.sessionStartedAt)}</strong></span>
          )}
          <span className={`room-status room-status--${room.status}`}>
            <i className={room.status === "live" ? "status-dot status-dot--pulse" : "status-dot"} /><span>{t(`registry.status.${room.status}`)}</span>
          </span>
        </>
      )}
      <span className="sysbar__spacer" />
      {room && (
        <span className="sysbar__item">
          <Icon id="com.crew_online" />
          <strong className="sysbar__value">{crew.filter((s) => s.connected).length}/{LIMITS.crew}</strong><span className="sysbar__label">{t("frame.online")}</span>
        </span>
      )}
      <span className={`conn-quality conn-quality--${quality}`} title={linkUp ? latency : undefined}>
        <Icon id={linkUp ? "com.uplink" : "com.disconnected"} /><span>{t({ good: "frame.linkGood", poor: "frame.linkPoor", lost: "frame.reconnecting" }[quality])}</span>
      </span>
      <a className={waiting ? "safety-indicator safety-indicator--waiting" : "safety-indicator"} href="#safety" aria-label={t("frame.safetyLabel", { n: waiting })}>
        <Icon id="saf.alert" /><span>{t("frame.safety")}</span><span className="safety-indicator__count">{waiting}</span>
      </a>
      {/* No Warden badge in a room (W-frame): the bar is full; the menu still signs in or out. */}
      <LangSwitch compact />
      <ConsoleMenu me={warden} />
    </header>
  );
}

const ack = (signal: { id: string; kind: "x" | "pause" }) => send("safety:ack", { signalId: signal.id, ack: signal.kind === "x" ? "skipped" : "break" });

const TABS = ["comms", "log", "notes"] as const;
type Tab = (typeof TABS)[number];
const TAB_ICON: Record<Tab, IconId> = { comms: "mod.comms", log: "mod.log", notes: "mod.notes" };

function Dock({ live }: { live: Live }) {
  const locale = useLocale();
  const [tab, setTab] = useState<Tab>("comms");
  const me = live.joined?.seatId ?? "";
  const { read } = useRead(live.state?.room.id ?? "");
  const unread = live.state ? commsUnread(live.state, me, read) : 0;
  const waiting = live.state?.safety.signals.filter((s) => s.ack === null) ?? [];
  const tabKey = tabKeys(TABS, tab, setTab, "dock-tab-");
  return (
    <aside className="dock" aria-label={t("frame.dock")}>
      {/* SAF-01/02: anonymous, never who; the note only the Warden sees; pinned until acknowledged. */}
      <section className="safety-stack" id="safety" aria-live="assertive" aria-labelledby="safety-h" tabIndex={-1}>
        <h2 className="dock__heading" id="safety-h"><Icon id="saf.alert" className="px-icon px-icon--safety" /><span>{t("frame.safetyAlerts")}</span></h2>
        {waiting.length === 0 ? (
          <p className="safety-empty"><Icon id="roll.success" className="px-icon px-icon--nominal" /><span>{t("frame.noSignals")}</span></p>
        ) : (
          <ul className="safety-list">
            {waiting.map((s) => (
              <li key={s.id} className="safety-signal">
                <div className="safety-signal__band" aria-hidden="true" />
                <div className="safety-signal__head">
                  <span className="safety-signal__kind"><Icon id={s.kind === "x" ? "saf.xcard" : "saf.pause"} /><span>{t(s.kind === "x" ? "frame.xcard" : "frame.pause")}</span></span>
                  <time className="safety-signal__time" dateTime={new Date(s.ts).toISOString()}>{timeOf(s.ts, locale)}</time>
                </div>
                <p className="safety-signal__meaning">{t(s.kind === "x" ? "frame.xcardMeaning" : "frame.pauseMeaning")}</p>
                <span className="safety-signal__anon"><Icon id="saf.anonymous" /><span>{t("frame.anonymous")}</span></span>
                {s.note && (
                  <p className="safety-signal__note"><span className="safety-signal__note-label">{t("frame.noteLabel")}</span><span>{s.note}</span></p>
                )}
                <div className="safety-signal__actions">
                  <button className="btn btn--safety btn--compact" type="button" onClick={() => void ack(s)}>
                    <Icon id="act.confirm" /><span>{t(s.kind === "x" ? "frame.skipped" : "frame.break")}</span>
                  </button>
                  <span className="kbd-hint"><kbd className="kbd">Shift</kbd><kbd className="kbd">A</kbd></span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="dock__tabs" role="tablist" aria-label={t("frame.dockTabs")} onKeyDown={tabKey}>
        {TABS.map((id) => (
          <button key={id} id={`dock-tab-${id}`} className="dock__tab" type="button" role="tab" aria-selected={tab === id} aria-controls="dock-panel" tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>
            <Icon id={TAB_ICON[id]} /><span>{t(`frame.tab.${id}`)}</span>
            {id === "comms" && unread > 0 && <span className="badge" aria-label={t("comms.unread", { n: unread })}>{unread}</span>}
          </button>
        ))}
      </div>
      <div className="dock__panel" id="dock-panel" role="tabpanel" aria-labelledby={`dock-tab-${tab}`}>
        {live.state && (tab === "comms" ? <DockComms state={live.state} me={me} /> : tab === "log" ? <DockLog log={live.log} state={live.state} /> : <DockNotes />)}
      </div>
    </aside>
  );
}

function Reconnect({ live }: { live: Live }) {
  const locale = useLocale();
  const now = useNow(true);
  return (
    <div className="reconnect">
      <div className="reconnect__panel frame">
        <h2 className="reconnect__title"><Icon id="com.disconnected" className="px-icon px-icon--32" /><span>{t("frame.reconnecting")}</span></h2>
        {/* Only the text is the alert: RETRY IN ticks every second and must not be re-announced (as on W-01). */}
        <p className="modal__text" role="alert">{t("frame.reconnectText")}</p>
        <dl className="readout-list">
          <dt>{t("frame.queued")}</dt><dd>{live.queued}</dd>
          <dt>{t("frame.lastSync")}</dt><dd>{live.lastSync ? timeOf(live.lastSync, locale, true) : "—"}</dd>
          <dt>{t("frame.retryIn")}</dt><dd>{clock(live.retryAt - now)}</dd>
        </dl>
        <div className="btn-row">
          <button className="btn btn--primary btn--compact" type="button" onClick={retryNow}><Icon id="saf.undo" /><span>{t("frame.retryNow")}</span></button>
        </div>
      </div>
    </div>
  );
}

/** NET-03: a room that can't be rejoined says why and leads back to the registry; it never looks live. */
function RoomLost({ reason }: { reason: string | null }) {
  const known = ["ROOM_DELETED", "NO_SUCH_VESSEL", "FORBIDDEN", "REPLACED"];
  const locale = useLocale();
  // Mounted the moment the room is lost, so this is when it went.
  const [at] = useState(() => Date.now());
  return (
    <div className="room-lost" role="alert">
      <div className="room-lost__panel frame">
        <span className="kicker">{t("frame.lost")}</span>
        <h1 className="reconnect__title"><Icon id="com.disconnected" className="px-icon px-icon--32" /><span>{t("frame.lostTitle")}</span></h1>
        <p className="modal__text">{t(`frame.lost.${known.includes(reason ?? "") ? reason : "other"}`, { time: timeOf(at, locale) })}</p>
        <div className="btn-row">
          <a className="btn btn--primary frame" href="/warden"><Icon id="mod.registry" /><span>{t("registry.back")}</span></a>
        </div>
      </div>
    </div>
  );
}

/** This console is open on the server's own PC: its address means "this device" to a phone. */
const LOOPBACK = /^(localhost|127\.|\[::1\]$)/.test(location.hostname);

/** What the Warden typed as this PC's network address (an address, with or without its port, or a whole URL) as an origin. */
function lanOrigin(text: string): string | null {
  const typed = text.trim();
  if (!/^(https?:\/\/)?[\w.-]+(:\d+)?\/?$/.test(typed)) return null;
  const url = new URL(typed.includes("://") ? typed : `http://${typed}`);
  // This PC's own name is what the switch is there to replace.
  if (/^(localhost|127\.)/.test(url.hostname)) return null;
  // A bare address is this same server: its port is the one this page came from.
  if (!typed.includes("://") && !url.port) url.port = location.port;
  return url.origin;
}

/** Copying without the clipboard API (plain http): a selected, off-screen field and the old command. */
function copyByHand(text: string): boolean {
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.style.cssText = "position:fixed;top:0;left:-9999px";
  // Inside the open dialog when there is one: the page behind it is inert and can't hold a selection.
  (document.querySelector("[aria-modal='true']") ?? document.body).append(field);
  const back = document.activeElement as HTMLElement | null;
  field.select();
  let done = false;
  try {
    done = document.execCommand("copy");
  } catch {
    done = false;
  }
  field.remove();
  back?.focus();
  return done;
}

function QrPanel({ code, link, lan, offer, onLan, onClose }: { code: string; link: string; lan: string; offer: string; onLan: (text: string) => void; onClose: () => void }) {
  const { copy } = useRoom();
  // The switch stays on while the field is being typed, even when what it holds is no address yet.
  const [on, setOn] = useState(lan !== "");
  const [typed, setTyped] = useState(lan || offer);
  const bad = on && typed.trim() !== "" && lanOrigin(typed) === null;
  const set = (next: boolean, text: string) => {
    setOn(next);
    setTyped(text);
    onLan(next && lanOrigin(text) ? text.trim() : "");
  };
  // Dark on paper, with two modules of quiet zone inside the box's own margin, so any phone can read it.
  const path = useMemo(() => {
    const { data, size } = encode(link, { ecc: "M", border: 2 });
    let d = "";
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (data[y]![x]) d += `M${x} ${y}h1v1h-1z`;
    return { d, size };
  }, [link]);
  return (
    <Modal onClose={onClose}>
      <section className="modal frame" role="dialog" aria-modal="true" aria-labelledby="qr-h">
        <h2 className="modal__title" id="qr-h"><Icon id="act.qr" /><span>{t("frame.invite")}</span></h2>
        <div className="qr-box" role="img" aria-label={t("frame.qrLabel", { code })}>
          <svg viewBox={`0 0 ${path.size} ${path.size}`} shapeRendering="crispEdges" width="100%" height="100%" aria-hidden="true"><path d={path.d} fill="currentColor" /></svg>
        </div>
        <p className="modal__text" style={{ textAlign: "center" }}>
          <span>{t("frame.codeWord")}</span> <strong>{code}</strong> · <span>{link.replace(/^https?:\/\//, "")}</span>
        </p>
        {LOOPBACK && (
          <div className="field">
            <button className="switch" type="button" role="switch" aria-checked={on} onClick={() => set(!on, typed)}>
              <span className="switch__track"><span className="switch__thumb" /></span><span>{t("frame.lan")}</span>
            </button>
            {on && <input className="input" aria-label={t("frame.lanAddress")} aria-invalid={bad} aria-describedby="lan-hint" placeholder="192.168.1.20" value={typed} onChange={(e) => set(true, e.target.value)} />}
            {bad ? <p className="field__error" id="lan-hint" role="alert">{t("frame.lanBad")}</p> : <p className="field__hint" id="lan-hint">{t("frame.lanHint")}</p>}
          </div>
        )}
        <div className="modal__actions">
          <button className="btn btn--secondary btn--compact" type="button" onClick={() => copy(link, "link")}><Icon id="act.copy" /><span>{t("frame.copyLink")}</span></button>
          <button className="btn btn--primary btn--compact" type="button" onClick={onClose} data-autofocus><span>{t("frame.close")}</span><kbd className="kbd">Esc</kbd></button>
        </div>
      </section>
    </Modal>
  );
}

