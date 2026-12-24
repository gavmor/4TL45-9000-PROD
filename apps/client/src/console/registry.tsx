import { LIMITS } from "@4tl45/shared";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { clock, hms, send, useApi, useNow, type Load } from "../api.js";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import type { WardenView } from "../session.js";
import { usePageTitle } from "../shell.js";
import { Modal, PlainConsole } from "./console.js";
import { ImportRoom, refusal } from "./room-file.js";

// W-01 · Vessel registry (ACC-04, design docs/design/v2/warden/pages/W-01.html): the Warden's rooms, the only way in.

/** One row of GET /api/rooms (the server's RoomSummary). */
export interface RoomSummary {
  id: string;
  code: string;
  name: string;
  mode: "oneshot" | "campaign";
  status: "lobby" | "live" | "ended";
  kept: boolean;
  session: number;
  crew: number;
  lastActiveAt: number;
  expiresAt: number | null;
}

const SOON_MS = 6 * 3600_000;
const MODES = ["oneshot", "campaign"] as const;

/** "2 DAYS AGO" / "HACE 2 DÍAS", from the locale's own wording. */
function ago(ms: number, locale: string) {
  const s = Math.max(0, ms / 1000);
  if (s < 60) return t("registry.now");
  const units: [Intl.RelativeTimeFormatUnit, number][] = [["minute", 60], ["hour", 3600], ["day", 86400], ["week", 604800], ["month", 2629800], ["year", 31557600]];
  let [unit, size] = units[0]!;
  for (const u of units) if (s >= u[1]) [unit, size] = u;
  // Short for minutes and hours ("18H AGO"), long from days up ("2 MONTHS AGO"), as the design writes them.
  const style = unit === "minute" || unit === "hour" ? "narrow" : "long";
  return new Intl.RelativeTimeFormat(locale, { numeric: "always", style }).format(-Math.round(s / size), unit).toUpperCase();
}

export function Registry() {
  usePageTitle(t("registry.title"));
  const [meKey, setMeKey] = useState(0);
  const [roomsKey, setRoomsKey] = useState(0);
  // The session first: both it and the rooms list mint an anonymous Warden for a cookieless browser, so never race.
  const me = useApi<{ warden: WardenView }>("/api/auth/me", meKey);
  const [rooms, setRooms] = useState<Load<RoomSummary[]>>({ state: "loading" });
  const [creating, setCreating] = useState(false);
  const [toDelete, setToDelete] = useState<RoomSummary | null>(null);
  const [limitedUntil, setLimitedUntil] = useState(0);
  const headNewRoom = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (me.state === "error" || me.state === "missing") return setRooms({ state: "error" });
    if (me.state !== "ok") return;
    let live = true;
    // A refresh keeps the list on screen (and NEW ROOM with it); only a first load or a retry shows the skeleton.
    setRooms((r) => (r.state === "ok" ? r : { state: "loading" }));
    fetch("/api/rooms")
      .then((res) => (res.ok ? (res.json() as Promise<{ rooms: RoomSummary[] }>) : Promise.reject(new Error(String(res.status)))))
      .then((data) => live && setRooms({ state: "ok", data: data.rooms }))
      .catch(() => live && setRooms({ state: "error" }));
    return () => {
      live = false;
    };
  }, [me.state, roomsKey]);

  // Ticks while rooms are listed, so LAST ACTIVE and the expiry countdowns stay current.
  const now = useNow(limitedUntil > Date.now() || (rooms.state === "ok" && rooms.data.length > 0));
  const limited = limitedUntil > now;
  const modal = creating || toDelete !== null;
  const refresh = () => setRoomsKey((k) => k + 1);
  const retry = () => {
    setMeKey((k) => k + 1);
    refresh();
  };
  const focusNewRoom = () => headNewRoom.current;

  // N opens NEW ROOM, unless a panel is open or the Warden is typing.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if (e.key.toLowerCase() === "n" && !e.ctrlKey && !e.metaKey && !e.altKey && !typing && !modal && !limited && rooms.state === "ok") {
        e.preventDefault();
        setCreating(true);
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [modal, limited, rooms.state]);

  const warden = me.state === "ok" ? me.data.warden : null;
  const newRoom = (ref?: RefObject<HTMLButtonElement | null>) => (
    <button ref={ref} className="btn btn--primary frame" type="button" disabled={limited} onClick={() => setCreating(true)}>
      <Icon id="act.add" /><span>{t("registry.new")}</span><kbd className="kbd">N</kbd>
    </button>
  );

  return (
    <PlainConsole me={warden} title={t("registry.title")}>
      {warden && !warden.email && (
        <div className="banner banner--nudge" role="status">
          <Icon id="sys.warden" />
          <span className="banner__title">{t("registry.nudge.title")}</span>
          <span className="banner__text">{t("registry.nudge.text")}</span>
          <a className="btn btn--sm btn--secondary" href="/signin">{t("shell.signIn")}</a>
        </div>
      )}
      <div className="registry">
        <div className="page-head" style={{ padding: "var(--cs-8) 0 0" }}>
          <div className="page-head__text">
            <span className="kicker">{t("console.label")}</span>
            <h1 className="page-head__title"><span>{t("registry.title")}</span></h1>
            <p className="page-head__lede">{t("registry.lede")}</p>
          </div>
          {rooms.state === "ok" && (
            <div className="btn-row">
              {newRoom(headNewRoom)}
              <ImportRoom disabled={limited} onLimited={(ms) => setLimitedUntil(Date.now() + ms)} />
            </div>
          )}
        </div>
        {limited && (
          <div className="notice notice--warning">
            <Icon id="sys.clock" />
            <div className="notice__body">
              {/* Only the title is the alert: the countdown ticks every second and must not be re-announced. */}
              <span className="notice__title" role="alert">{t("registry.limited.title")}</span>
              <span className="notice__text">{t("registry.limited.text")} <strong>{clock(limitedUntil - now)}</strong>.</span>
            </div>
          </div>
        )}
        {rooms.state === "error" && (
          <div className="notice notice--offline" role="alert">
            <Icon id="com.disconnected" />
            <div className="notice__body">
              <span className="notice__title">{t("registry.error.title")}</span>
              <span className="notice__text">{t("registry.error.text")}</span>
            </div>
            <button className="btn btn--sm btn--secondary" type="button" onClick={retry}>
              <Icon id="saf.undo" /><span>{t("registry.retry")}</span>
            </button>
          </div>
        )}
        {rooms.state === "loading" && (
          <ul className="room-grid" aria-busy="true" aria-label={t("registry.loading")}>
            {[0, 1, 2].map((i) => (
              <li key={i} className="room-card room-card--skeleton frame" aria-hidden="true">
                <span className="skeleton skeleton--line" /><span className="skeleton skeleton--title" /><span className="skeleton" /><span className="skeleton skeleton--line" />
              </li>
            ))}
          </ul>
        )}
        {rooms.state === "ok" && rooms.data.length === 0 && (
          <div className="empty" style={{ padding: "var(--cs-12)" }}>
            <h2 className="empty__title">{t("registry.empty.title")}</h2>
            <p className="empty__text">{t("registry.empty.text")}</p>
            {newRoom()}
          </div>
        )}
        {rooms.state === "ok" && rooms.data.length > 0 && (
          <ul className="room-grid">
            {rooms.data.map((r) => <RoomCard key={r.id} room={r} now={now} onDelete={() => setToDelete(r)} />)}
          </ul>
        )}
      </div>
      {creating && (
        <NewRoom
          fallback={focusNewRoom}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            refresh();
          }}
          onLimited={(ms) => {
            setCreating(false);
            setLimitedUntil(Date.now() + ms);
          }}
        />
      )}
      {toDelete && (
        <DeleteRoom
          room={toDelete}
          fallback={focusNewRoom}
          onClose={() => setToDelete(null)}
          onDeleted={() => {
            // Gone from the list at once, in the same render that closes the panel; then the server's list.
            setRooms((r) => (r.state === "ok" ? { state: "ok", data: r.data.filter((x) => x.id !== toDelete.id) } : r));
            setToDelete(null);
            refresh();
          }}
        />
      )}
    </PlainConsole>
  );
}

function RoomCard({ room, now, onDelete }: { room: RoomSummary; now: number; onDelete: () => void }) {
  const locale = useLocale();
  return (
    <li className="room-card frame">
      <div className="room-card__head">
        <div className="room-card__badges">
          <span className="tag tag--mode">{t(`registry.mode.${room.mode}`)}</span>
          <span className={`room-status room-status--${room.status}`}>
            <i className={room.status === "live" ? "status-dot status-dot--pulse" : "status-dot"} /><span>{t(`registry.status.${room.status}`)}</span>
          </span>
          {room.kept && <span className="tag tag--kept"><Icon id="act.lock" /><span>{t("registry.kept")}</span></span>}
        </div>
        <h2 className="room-card__name">{room.name}</h2>
      </div>
      <dl className="room-card__stats">
        <div><dt>{t("registry.sessions")}</dt><dd>{room.session}</dd></div>
        <div><dt>{t("registry.crew")}</dt><dd>{room.crew}/{LIMITS.crew}</dd></div>
        <div><dt>{t("registry.lastActive")}</dt><dd>{ago(now - room.lastActiveAt, locale)}</dd></div>
      </dl>
      <Expiry room={room} now={now} />
      <div className="room-card__actions">
        {/* A live room opens on OPS, the others on ROOM, as the design links them. */}
        <a className="btn btn--primary btn--compact frame" href={`/warden/room/${room.id}/${room.status === "live" ? "ops" : "room"}`}>
          <Icon id="mod.registry" /><span>{t("registry.enter")}</span>
        </a>
        {/* W-09's archive (the board's note: the registry's REPLAY opens it). */}
        <a className="btn btn--secondary btn--compact" href={`/warden/room/${room.id}/replay`}>
          <Icon id="mod.replay" /><span>{t("registry.replay")}</span>
        </a>
        <button className="btn btn--danger btn--compact" type="button" aria-label={t("registry.deleteLabel", { name: room.name })} onClick={onDelete}>
          <Icon id="act.delete" /><span>{t("registry.delete")}</span>
        </button>
      </div>
    </li>
  );
}

function Expiry({ room, now }: { room: RoomSummary; now: number }) {
  // Campaigns and kept one-shots never expire; a live one-shot only starts its 24 h when the session goes quiet.
  if (room.mode === "campaign" || room.kept) {
    return <p className="expiry"><Icon id="act.lock" /><span>{t(room.mode === "campaign" ? "registry.expiry.campaign" : "registry.expiry.kept")}</span></p>;
  }
  if (room.expiresAt === null) return <p className="expiry"><Icon id="sys.clock" /><span>{t("registry.expiry.live")}</span></p>;
  const left = room.expiresAt - now;
  return (
    <p className={left < SOON_MS ? "expiry expiry--soon" : "expiry"}>
      <Icon id="sys.clock" /><span>{t("registry.expiry.in")}</span><strong>{hms(left)}</strong><span>{t("registry.expiry.rule")}</span>
    </p>
  );
}

interface PanelProps {
  onClose: () => void;
  /** Where focus goes when the panel closes and its opener is gone. */
  fallback: () => HTMLElement | null;
}

function NewRoom({ onClose, fallback, onCreated, onLimited }: PanelProps & { onCreated: () => void; onLimited: (ms: number) => void }) {
  const [name, setName] = useState("");
  const [mode, setMode] = useState<RoomSummary["mode"]>("oneshot");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await send<{ retryInMs?: number; code?: string }>("POST", "/api/rooms", { name, mode });
      if (res.status === 201) return onCreated();
      if (res.status === 429) return onLimited(res.data.retryInMs ?? 60_000);
      setError(refusal(res.data.code) ?? t(res.status === 400 ? "registry.error.name" : "registry.error.create"));
    } catch {
      setError(t("registry.error.create"));
    }
    setBusy(false);
  };

  // A radio group: arrows move the choice (and focus) between the modes; only the chosen one is in the Tab order.
  const arrow = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = MODES[(MODES.indexOf(mode) + step + MODES.length) % MODES.length]!;
    setMode(next);
    e.currentTarget.querySelector<HTMLElement>(`[data-mode="${next}"]`)?.focus();
  };

  return (
    <Modal onClose={onClose} fallback={fallback}>
      <form className="modal frame" role="dialog" aria-modal="true" aria-labelledby="new-h" noValidate onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}>
        <h2 className="modal__title" id="new-h"><Icon id="act.add" /><span>{t("registry.new")}</span></h2>
        <div className="field">
          <label className="field__label" htmlFor="room-name">{t("registry.name")}</label>
          <input className="input" id="room-name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} data-autofocus aria-invalid={!!error} aria-describedby={error ? "room-err" : undefined} />
          <span className="char-count">{name.length} / 60</span>
          {error && <p className="inline-error" id="room-err" role="alert">{error}</p>}
        </div>
        <fieldset className="fieldset">
          <legend className="fieldset__legend" id="mode-h"><span>{t("registry.mode")}</span></legend>
          <div className="choice-grid choice-grid--cols" role="radiogroup" aria-labelledby="mode-h" onKeyDown={arrow}>
            {MODES.map((m) => (
              <button key={m} className="choice" type="button" role="radio" aria-checked={mode === m} tabIndex={mode === m ? 0 : -1} data-mode={m} onClick={() => setMode(m)}>
                <span className="choice__mark" aria-hidden="true" />
                <span className="choice__text"><span>{t(`registry.mode.${m}`)}</span><span className="choice__sub">{t(`registry.sub.${m}`)}</span></span>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="modal__actions">
          <button className="btn btn--ghost btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          <button className="btn btn--primary btn--compact" type="submit" disabled={busy || !name.trim()} aria-busy={busy}>
            <Icon id="act.add" /><span>{t("registry.create")}</span><kbd className="kbd">↵</kbd>
          </button>
        </div>
      </form>
    </Modal>
  );
}

function DeleteRoom({ room, onClose, fallback, onDeleted }: PanelProps & { room: RoomSummary; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const confirm = async () => {
    setBusy(true);
    setError(false);
    try {
      // Already gone (expired, deleted in another tab) is as good as deleted.
      const res = await send("DELETE", `/api/rooms/${room.id}`);
      if (res.status === 200 || res.status === 404) return onDeleted();
    } catch {
      /* unreachable: say so below */
    }
    setError(true);
    setBusy(false);
  };
  return (
    <Modal onClose={onClose} fallback={fallback}>
      <section className="modal modal--danger frame" role="alertdialog" aria-modal="true" aria-labelledby="del-h" aria-describedby="del-t">
        <h2 className="modal__title" id="del-h"><Icon id="act.delete" /><span>{t("registry.deleteTitle", { name: room.name })}</span></h2>
        <p className="modal__text" id="del-t">{t("registry.deleteText")}</p>
        {error && <p className="inline-error" role="alert">{t("registry.error.delete")}</p>}
        <div className="modal__actions">
          <button className="btn btn--secondary btn--compact" type="button" onClick={onClose} data-autofocus><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          <button className="btn btn--danger-solid btn--compact" type="button" onClick={confirm} disabled={busy} aria-busy={busy}>
            <Icon id="act.delete" /><span>{t("registry.deleteConfirm")}</span>
          </button>
        </div>
      </section>
    </Modal>
  );
}
