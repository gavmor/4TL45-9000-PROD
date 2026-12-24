import { useEffect, useRef, useState } from "react";
import { isInPlay, LIMITS, type TCharacter, type TRoomState, type TSeat } from "@4tl45/shared";
import { hms, send as http, two, useNow } from "../api.js";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { Modal } from "./console.js";
import { failLine, failWords, shortcutsOff, timeOf, useRoom } from "./frame.js";
import { useIntent } from "./live.js";
import { RoomSafety } from "./room-safety.js";
import { SavePoints } from "./room-saves.js";
import { SkillList } from "./room-skills.js";

// W-02 · ROOM / lobby (ACC-04…07, design docs/design/v2/warden/pages/W-02.html): set the table up and manage it between
// scenes. Everything shown comes from the live state; every change is an intent the server confirms.

const DAY_MS = 24 * 3600_000;
const MAX_CREW = LIMITS.crew;
export const CLASS_ICON: Record<string, IconId> = { marine: "cls.marine", android: "cls.android", scientist: "cls.scientist", teamster: "cls.teamster" };

/** Characters still in play on a seat: the ones END SESSION offers +1 High Score (§5.13). */
const survivorsOf = (s: TRoomState) =>
  (s.characters as TCharacter[]).filter((c) => c.seatId !== null && isInPlay(c));

export function RoomModule() {
  const { live, copy, link } = useRoom();
  const state = live.state!;
  const room = state.room;

  // L copies the join link (Q, the QR, is the frame's).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "l" || e.shiftKey || shortcutsOff(e)) return;
      e.preventDefault();
      copy(link, "link");
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [copy, link]);

  return (
    <div className="module">
      <div className="module-head">
        <h1 className="module-head__title"><Icon id="mod.room" /><span>{t("frame.module.room")}</span><kbd className="kbd">8</kbd></h1>
        <div className="module-head__meta"><span>{t(`registry.mode.${room.mode}`)}</span><span>{t("room.sessionN", { n: two(room.session) })}</span></div>
      </div>
      <div className="room-layout">
        <Invite code={room.code} />
        <Session state={state} />
        <Seats state={state} />
        <Settings state={state} />
        <SavePoints state={state} />
        <RoomSafety state={state} />
      </div>
    </div>
  );
}

function Invite({ code }: { code: string }) {
  const { copy, link, openQr, roomId } = useRoom();
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  const regenerate = async () => {
    setFailed(false);
    // REST, not a socket intent: the new code reaches every socket as room:code, this one included.
    const res = await http("POST", `/api/rooms/${roomId}/code`).catch(() => null);
    if (res?.status === 200) setConfirm(false);
    else setFailed(true);
  };
  return (
    <section className="room-section room-layout__wide" aria-labelledby="inv-h">
      <h2 className="section-title" id="inv-h"><Icon id="sys.access" /><span>{t("room.invite")}</span><span className="section-title__meta">{t("room.inviteMeta")}</span></h2>
      <div className="invite">
        {/* A name on a plain div reaches no screen reader: as one image, the code is read with its label. */}
        <div className="invite-code" role="img" aria-label={t("room.codeLabel", { code })}>
          {[...code].map((ch, i) => <span key={i} className="invite-code__cell frame" aria-hidden="true">{ch}</span>)}
        </div>
        <div className="invite__actions">
          <button className="btn btn--secondary btn--compact" type="button" onClick={() => copy(link, "link")}><Icon id="act.copy" /><span>{t("frame.copyLink")}</span><kbd className="kbd">L</kbd></button>
          <button className="btn btn--secondary btn--compact" type="button" onClick={openQr}><Icon id="act.qr" /><span>{t("room.qr")}</span><kbd className="kbd">Q</kbd></button>
          <button className="btn btn--ghost btn--compact" type="button" onClick={() => {
            setFailed(false);
            setConfirm(true);
          }}><Icon id="saf.undo" /><span>{t("room.regenerate")}</span></button>
        </div>
      </div>
      {confirm && (
        <Modal onClose={() => setConfirm(false)}>
          <section className="modal modal--danger frame" role="alertdialog" aria-modal="true" aria-labelledby="rg-h" aria-describedby="rg-t">
            <h2 className="modal__title" id="rg-h"><Icon id="saf.undo" /><span>{t("room.regenerateTitle")}</span></h2>
            <p className="modal__text" id="rg-t"><strong>{code}</strong> <span>{t("room.regenerateText")}</span></p>
            {failed && <p className="inline-error" role="alert">{t("room.error.regenerate")}</p>}
            <div className="modal__actions">
              <button className="btn btn--secondary btn--compact" type="button" onClick={() => setConfirm(false)} data-autofocus><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
              <button className="btn btn--danger-solid btn--compact" type="button" onClick={() => void regenerate()}><Icon id="saf.undo" /><span>{t("room.regenerateConfirm")}</span></button>
            </div>
          </section>
        </Modal>
      )}
    </section>
  );
}

function Session({ state }: { state: TRoomState }) {
  const { live } = useRoom();
  const room = state.room;
  const now = useNow(true) + live.offset;
  const locale = useLocale();
  const { error, run } = useIntent();
  const [ending, setEnding] = useState(false);
  const oneShot = room.mode === "oneshot";
  const SESSION_ERRORS: Record<string, [string, string]> = {
    ALREADY_LIVE: ["room.error.running", "room.error.runningText"],
    NOT_LIVE: ["room.error.noSession", "room.error.noSessionText"],
    NOT_ONESHOT: ["room.error.keepCampaign", "room.error.keepCampaignText"]
  };
  const known = error ? SESSION_ERRORS[error] : undefined;
  const shown = error ? (known ? [t(known[0]), t(known[1])] : failWords(error)) : null;
  // PRD #71: the log is never trimmed; from 80% of its budget the Warden is told to move on before it fills.
  const share = live.logSize ? live.logSize.bytes / live.logSize.budget : 0;

  return (
    <section className="room-section room-layout__narrow" aria-labelledby="ses-h">
      <h2 className="section-title" id="ses-h"><Icon id="sys.power" /><span>{t("frame.session")}</span></h2>
      <div className="session-box frame">
        <div className="session-box__state">
          <span className="session-box__number">{two(room.session)}</span>
          <span className={`room-status room-status--${room.status}`}>
            <i className={room.status === "live" ? "status-dot status-dot--pulse" : "status-dot"} />
            <span>{room.status === "ended" && room.sessionEndedAt ? t("room.endedAt", { time: timeOf(room.sessionEndedAt, locale) }) : t(room.status === "lobby" ? "room.notStarted" : `registry.status.${room.status}`)}</span>
          </span>
          {room.status === "live" && room.sessionStartedAt != null && <span className="sysbar__value">{hms(now - room.sessionStartedAt)}</span>}
        </div>
        {shown && (
          <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{shown[0]}</strong> · <span>{shown[1]}</span></span></div>
        )}
        {/* Once START SESSION has heard LOG_FULL, its alert says it all. */}
        {share >= 0.8 && error !== "LOG_FULL" && (
          <div className="notice notice--warning" role="status">
            <Icon id="roll.panic" />
            <div className="notice__body">
              <span className="notice__title">{share >= 1 ? t("room.error.logFull") : t("room.logNearly", { pct: Math.floor(share * 100) })}</span>
              <span className="notice__text">{share >= 1 ? t("room.error.logFullText") : t("room.logNearlyText", { budget: Math.round(live.logSize!.budget / 1024 ** 2) })}</span>
            </div>
          </div>
        )}
        <div className="btn-row">
          {room.status === "live" ? (
            <button className="btn btn--secondary" type="button" onClick={() => setEnding(true)}><Icon id="sys.power" /><span>{t("room.end")}</span></button>
          ) : (
            <button className="btn btn--primary frame" type="button" onClick={() => void run("session:start")}>
              <Icon id="sys.power" /><span>{room.status === "ended" ? t("room.startN", { n: two(room.session + 1) }) : t("room.start")}</span>
            </button>
          )}
        </div>
        {room.status !== "live" && <p className="field__hint">{t("room.startHint")}</p>}
        <div className="toggle-row" style={{ borderBottom: 0, paddingBottom: 0 }}>
          <span className="toggle-row__label"><Icon id="act.lock" /><span>{t("room.keep")}</span></span>
          <span className="toggle-row__hint">
            {!oneShot ? t("room.keepCampaign") : room.kept ? t("room.keptHint") : room.status === "live" ? t("room.keepLive") : (
              <><span>{t("room.keepHint")}</span> <strong>{hms(live.activeAt + DAY_MS - now)}</strong></>
            )}
          </span>
          <Switch on={oneShot ? room.kept : true} label={t("room.keep")} disabled={!oneShot} onToggle={() => void run("room:keep", { kept: !room.kept })} />
        </div>
      </div>
      {ending && <EndSession state={state} onClose={() => setEnding(false)} />}
    </section>
  );
}

function EndSession({ state, onClose }: { state: TRoomState; onClose: () => void }) {
  const room = state.room;
  const candidates = survivorsOf(state);
  const [picked, setPicked] = useState(() => new Set(candidates.map((c) => c.id)));
  // Decided at Gate 1: a one-shot that has run two or more sessions is offered as kept.
  const [keep, setKeep] = useState(room.kept || room.session >= 2);
  const { error, run } = useIntent();
  const submit = async () => {
    const payload = { survivors: candidates.filter((c) => picked.has(c.id)).map((c) => c.id), ...(room.mode === "oneshot" ? { keep } : {}) };
    if ((await run("session:end", payload)).ok) onClose();
  };
  return (
    <Modal onClose={onClose}>
      <form className="modal modal--wide frame" role="dialog" aria-modal="true" aria-labelledby="es-h" noValidate onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}>
        <h2 className="modal__title" id="es-h"><Icon id="sys.power" /><span>{t("room.endTitle", { n: two(room.session) })}</span></h2>
        <p className="modal__text">{t("room.endText")}</p>
        {candidates.length ? (
          <ul className="modal__list">
            {candidates.map((c, i) => (
              <li key={c.id}>
                <label className="check-row" style={{ flex: 1 }}>
                  <input className="check" type="checkbox" checked={picked.has(c.id)} data-autofocus={i === 0 ? true : undefined}
                    onChange={() => setPicked((p) => { const n = new Set(p); if (!n.delete(c.id)) n.add(c.id); return n; })} />
                  {CLASS_ICON[c.classId] && <Icon id={CLASS_ICON[c.classId]!} />}
                  <span style={{ flex: 1 }}>{c.name}</span>
                  <span className="kbd-hint"><Icon id="vit.high_score" /><span>{t("room.highScore")}</span> {c.highScore} → {picked.has(c.id) ? c.highScore + 1 : c.highScore}</span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="field__hint">{t("room.noSurvivors")}</p>
        )}
        {room.mode === "oneshot" && (
          <div className="toggle-row" style={{ borderTop: "1px solid var(--c-line)" }}>
            <span className="toggle-row__label"><Icon id="act.lock" /><span>{t("room.keep")}</span></span>
            <span className="toggle-row__hint">{t("room.endKeepHint")}</span>
            <Switch on={keep} label={t("room.keep")} onToggle={() => setKeep((k) => !k)} />
          </div>
        )}
        {error && <p className="inline-error" role="alert">{error === "NOT_LIVE" ? t("room.error.noSession") : failLine(error)}</p>}
        <div className="modal__actions">
          <button className="btn btn--ghost btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          <button className="btn btn--primary btn--compact" type="submit"><Icon id="sys.power" /><span>{t("room.end")}</span></button>
        </div>
      </form>
    </Modal>
  );
}

export function Switch({ on, label, disabled, onToggle }: { on: boolean; label: string; disabled?: boolean; onToggle: () => void }) {
  return (
    <button className="switch" type="button" role="switch" aria-checked={on} disabled={disabled} onClick={onToggle}>
      <span className="switch__track"><span className="switch__thumb" /></span>
      {/* aria-checked says ON or OFF: the visible word would make the name "OFF SHEET LOCK". */}
      <span className="switch__state" aria-hidden="true">{t(on ? "room.on" : "room.off")}</span>
      <span className="visually-hidden">{label}</span>
    </button>
  );
}

function Seats({ state }: { state: TRoomState }) {
  const crew = state.seats.filter((s) => s.role === "player");
  const [kicking, setKicking] = useState<TSeat | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const online = crew.filter((s) => s.connected).length;
  return (
    <section className="room-section room-layout__wide" aria-labelledby="seat-h">
      {/* Focusable for the kick panel: the row whose button opened it is gone when it closes. */}
      <h2 className="section-title" id="seat-h" tabIndex={-1}>
        <Icon id="com.crew_online" /><span>{t("room.seats")}</span>
        {/* Empty or full, the design counts seats only. */}
        <span className="section-title__meta">{t(crew.length === 0 || crew.length >= MAX_CREW ? "room.seatsTaken" : "room.seatsMeta", { online, taken: crew.length })}</span>
      </h2>
      {crew.length >= MAX_CREW && (
        <div className="inline-error" role="status"><Icon id="roll.panic" /><span><strong>{t("room.full")}</strong> · <span>{t("room.fullText")}</span></span></div>
      )}
      {crew.length === 0 && (
        <div className="empty"><h3 className="empty__title">{t("room.nobody")}</h3><p className="empty__text">{t("room.nobodyText")}</p></div>
      )}
      <ul className="seat-list">
        {crew.map((seat, i) => (
          <SeatRow key={seat.id} n={i + 1} seat={seat} state={state} renaming={renaming === seat.id} onRename={() => setRenaming(seat.id)} onDone={() => setRenaming(null)} onKick={() => setKicking(seat)} />
        ))}
        {Array.from({ length: MAX_CREW - crew.length }, (_, i) => (
          <li key={`open-${i}`} className="seat-row seat-row--open">
            <span className="seat-row__num">{crew.length + i + 1}</span><span className="seat-row__name">{t("room.openSeat")}</span>
            <span className="seat-row__char seat-row__char--none">{t("room.shareCode")}</span><span /><span />
          </li>
        ))}
      </ul>
      {kicking && <Kick seat={kicking} state={state} onClose={() => setKicking(null)} />}
    </section>
  );
}

const characterOf = (state: TRoomState, seat: TSeat) => state.characters.find((c) => c.id === seat.characterId) ?? null;

function SeatRow({ n, seat, state, renaming, onRename, onDone, onKick }: { n: number; seat: TSeat; state: TRoomState; renaming: boolean; onRename: () => void; onDone: () => void; onKick: () => void }) {
  const c = characterOf(state, seat);
  const locale = useLocale();
  const [name, setName] = useState(seat.displayName);
  const { error, run, clear } = useIntent();
  const reserved = /^warden$/i.test(name.trim());
  const problem = reserved ? t("room.reserved") : error ? failLine(error) : null;
  // Each opening starts from the seat's name as it is now, not from an edit that was cancelled.
  const open = () => {
    setName(seat.displayName);
    clear();
    onRename();
  };
  const save = async () => {
    if (!name.trim() || reserved) return;
    if ((await run("room:rename-seat", { seatId: seat.id, displayName: name.trim() })).ok) onDone();
  };
  // The field closing (saved, Esc, CANCEL) takes focus with it: give it back to this row's RENAME, unless it went on
  // somewhere (another row's field).
  const renameButton = useRef<HTMLButtonElement>(null);
  const wasRenaming = useRef(false);
  useEffect(() => {
    if (wasRenaming.current && !renaming && document.activeElement === document.body) renameButton.current?.focus();
    wasRenaming.current = renaming;
  }, [renaming]);
  return (
    <li className={seat.connected ? "seat-row" : "seat-row seat-row--offline"}>
      <span className="seat-row__num">{n}</span>
      {renaming ? (
        <div className="field" style={{ gap: 4 }}>
          <input className="input input--compact" value={name} maxLength={40} autoFocus aria-label={t("room.seatName")} aria-invalid={!!problem} aria-describedby={problem ? `rn-${seat.id}` : undefined}
            style={problem ? { borderColor: "var(--c-warning)" } : undefined}
            onChange={(e) => {
              setName(e.target.value);
              clear();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void save();
              if (e.key === "Escape") onDone();
            }} />
          {problem && <span className="field__error" id={`rn-${seat.id}`} role="alert"><Icon id="roll.panic" /><span>{problem}</span></span>}
        </div>
      ) : (
        <span className="seat-row__name">{seat.displayName}</span>
      )}
      {c ? (
        <span className="seat-row__char">{CLASS_ICON[c.classId] && <Icon id={CLASS_ICON[c.classId]!} />}{c.name}</span>
      ) : (
        <span className="seat-row__char seat-row__char--none"><span>{t("room.noCharacter")}</span></span>
      )}
      <span className={seat.connected ? "led led--online" : "led led--offline"}><Icon id="com.led" /><span>{t(seat.connected ? "room.online" : "room.offline")}</span>{!seat.connected && seat.lastSeenAt && <span className="seat-row__seen">&nbsp;· {timeOf(seat.lastSeenAt, locale)}</span>}</span>
      <span className="seat-row__actions">
        {renaming ? (
          <>
            <button className="btn btn--primary btn--sm" type="button" disabled={!name.trim() || reserved} onClick={() => void save()}>{t("room.save")}</button>
            <button className="btn btn--ghost btn--sm" type="button" onClick={onDone}>{t("registry.cancel")}</button>
          </>
        ) : (
          <>
            <button ref={renameButton} className="icon-btn" type="button" aria-label={t("room.renameLabel", { name: seat.displayName })} title={t("room.rename")} onClick={open}><Icon id="act.rename" /></button>
            <button className="icon-btn" type="button" aria-label={t("room.kickLabel", { name: seat.displayName })} title={t("room.kick")} onClick={onKick}
              style={{ color: "var(--c-danger)", borderColor: "color-mix(in srgb, var(--c-danger) 60%, transparent)" }}><Icon id="act.kick" /></button>
          </>
        )}
      </span>
    </li>
  );
}

function Kick({ seat, state, onClose }: { seat: TSeat; state: TRoomState; onClose: () => void }) {
  const c = characterOf(state, seat);
  const { error, run } = useIntent();
  return (
    <Modal onClose={onClose} fallback={() => document.getElementById("seat-h")}>
      <section className="modal modal--danger frame" role="alertdialog" aria-modal="true" aria-labelledby="kk-h">
        <h2 className="modal__title" id="kk-h"><Icon id="act.kick" /><span>{t("room.kickTitle", { name: seat.displayName })}</span></h2>
        <ul className="modal__list">
          <li><Icon id="act.kick" /><span>{t("room.kickLeaves")}</span></li>
          {c && <li>{CLASS_ICON[c.classId] && <Icon id={CLASS_ICON[c.classId]!} />}<span><strong>{c.name}</strong> <span>{t("room.kickRoster")}</span></span></li>}
          <li><Icon id="sys.clock" /><span>{t("room.kickBan")}</span></li>
        </ul>
        {error && <p className="inline-error" role="alert">{failLine(error)}</p>}
        <div className="modal__actions">
          <button className="btn btn--secondary btn--compact" type="button" onClick={onClose} data-autofocus><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
          <button className="btn btn--danger-solid btn--compact" type="button" onClick={() => void run("room:kick", { seatId: seat.id }).then((a) => a.ok && onClose())}>
            <Icon id="act.kick" /><span>{t("room.kickConfirm", { name: seat.displayName })}</span>
          </button>
        </div>
      </section>
    </Modal>
  );
}

function Settings({ state }: { state: TRoomState }) {
  const settings = state.room.settings;
  const { error, run } = useIntent();
  // Only what changed: the server merges it, so a second toggle sent before the first comes back can't undo it.
  const set = (patch: Partial<typeof settings>) => void run("room:settings", patch);
  return (
    <section className="room-section room-layout__narrow" aria-labelledby="set-h">
      <h2 className="section-title" id="set-h"><Icon id="mod.config" /><span>{t("room.settings")}</span></h2>
      <div>
        <div className="toggle-row">
          <span className="toggle-row__label"><Icon id="act.lock" /><span>{t("room.sheetLock")}</span></span>
          <span className="toggle-row__hint">{t("room.sheetLockHint")}</span>
          <Switch on={settings.sheetLock} label={t("room.sheetLock")} onToggle={() => set({ sheetLock: !settings.sheetLock })} />
        </div>
        <div className="toggle-row">
          <span className="toggle-row__label"><Icon id="act.damage" /><span>{t("room.selfDamage")}</span></span>
          <span className="toggle-row__hint">{t("room.selfDamageHint")}</span>
          <Switch on={settings.selfDamage} label={t("room.selfDamage")} onToggle={() => set({ selfDamage: !settings.selfDamage })} />
        </div>
        {/* PRD #91, THE BOOK: the book's tables instead of the terminal's own; a roll then shows its entry and page. */}
        <div className="toggle-row">
          <span className="toggle-row__label"><Icon id="mod.notes" /><span>{t("room.bookTables")}</span></span>
          <span className="toggle-row__hint">{t("room.bookTablesHint")}</span>
          <Switch on={!!settings.bookTables} label={t("room.bookTables")} onToggle={() => set({ bookTables: !settings.bookTables })} />
        </div>
        <div className="toggle-row">
          <span className="toggle-row__label"><Icon id="roll.open" /><span>{t("room.visibility")}</span></span>
          <span className="toggle-row__hint">{t("room.visibilityHint")}</span>
          <div className="seg seg--icons" role="group" aria-label={t("room.visibility")}>
            {(["public", "warden"] as const).map((v) => (
              <button key={v} className="seg__opt" type="button" aria-pressed={settings.defaultRollVisibility === v} onClick={() => set({ defaultRollVisibility: v })}>
                <Icon id={v === "public" ? "roll.open" : "roll.hidden"} /><span>{t(v === "public" ? "room.open" : "room.wardenOnly")}</span>
              </button>
            ))}
          </div>
        </div>
        <SkillList saved={settings.skills ?? []} onSave={(skills) => run("room:settings", { skills }).then((a) => a.ok)} />
      </div>
      {error && <p className="inline-error" role="alert">{failLine(error)}</p>}
    </section>
  );
}
