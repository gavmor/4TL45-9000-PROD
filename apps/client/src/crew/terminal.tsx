import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { type TCharacter, type TRoomState, isGone, remainingOf } from "@4tl45/shared";
import { clock, hms, useNow } from "../api.js";
import { armAudio, audioUnlocked, roomSting, setBed, setLevels, sting, subscribeAudio, unlockAudio } from "../audio/bus.js";
import type { StingName } from "../audio/sounds.js";
import { useSettings } from "../settings.js";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { timeOf } from "../console/frame.js";
import { usePageTitle } from "../shell.js";
import { BACKOFF_MS, type Live, openRoom, retryNow, useLive } from "../console/live.js";
import { shortcutsOff } from "../console/console.js";
import { useRead } from "../console/comms.js";
import { CommsProgram, commsTabs, unreadOf } from "./comms.js";
import { ConfigProgram } from "./config.js";
import { CrewFile, CrewStatus } from "./crew-file.js";
import { DemandTakeover, demandFor } from "./demand.js";
import { Layer, useFresh } from "./layer.js";
import { LogList } from "./log.js";
import { NavProgram, navLabel } from "./nav.js";
import { EventTakeover, EventTicker } from "./event.js";
import { NoSignal } from "./no-signal.js";
import { PanicTakeover, isPanic } from "./panic.js";
import { PuzzleScreen, usePuzzles } from "./puzzle.js";
import { type Ask, RollPanel, RollResult } from "./roll.js";
import { SafetyButton, SafetyPanel, SafetyTicker } from "./safety.js";
import { Telemetry, yourZone } from "./telemetry.js";
import { forgetSeat, savedSeat, saveSeat } from "./seat.js";
import { WoundTakeover, isWound } from "./wound.js";

// C-03 · the crew terminal's frame (design docs/design/v2/crew/pages/C-03.html; M2): the status strip, the vitals, the
// programs behind F1–F4 (one at a time on a phone, a dashboard from 1024 px) and the link's two overlays, NO CARRIER
// (NET-01) and the room lost for good (NET-03). CREW (M3) holds the character's file and its rolls, LOG the room's
// events, NAV the deckplan (M4, nav.tsx), COMMS the channels and the line to the Warden (M5, comms.tsx); the Warden's
// ship events take the screen or run as tickers (event.tsx).

const PROGRAMS = ["crew", "nav", "comms", "log"] as const;
type Program = (typeof PROGRAMS)[number] | "config";
const PROGRAM_ICON: Record<Program, IconId> = { crew: "mod.crew", nav: "mod.nav", comms: "mod.comms", log: "mod.log", config: "mod.config" };
/** room:kicked reasons and joins refused for good, each with its own words; anything else reads as the seat lost. */
const LOST = ["KICKED", "ROOM_DELETED", "LEFT", "REPLACED"];
/** From 768 px COMMS is always on screen beside the program in front (the tablet and desktop layouts). */
const WIDE = matchMedia("(min-width: 768px)");
const subscribeWide = (f: () => void) => (WIDE.addEventListener("change", f), () => WIDE.removeEventListener("change", f));

/** The seat's character: the live one, or the dead or retired one it last had while none has taken its place (CRW-07). */
export function seatCharacter(state: TRoomState, seatId: string): TCharacter | undefined {
  const mine = state.characters.filter((c) => c.seatId === seatId) as TCharacter[];
  return mine.find((c) => !isGone(c)) ?? mine.at(-1);
}

export interface InRoom { live: Live; state: TRoomState; seatId: string; callsign: string; openSafety: () => void }

/**
 * The crew pages' way into the room (C-03, C-02): this browser's seat, back in by its token; with none, access comes
 * first (C-01). A seat lost for good says why, never retried; while the link is down, NO CARRIER covers the page.
 */
export function CrewRoom({ titleKey, children }: { titleKey: string; children: (room: InRoom) => ReactNode }) {
  useLocale();
  usePageTitle(t(titleKey));
  const [seat] = useState(savedSeat);
  // SAFETY (C-03-safety) opens over any crew page and any takeover on it (SAF-01).
  const [safety, setSafety] = useState(false);
  // No seat in this browser: access comes first (C-01).
  useEffect(() => {
    if (seat) openRoom({ as: "player", code: seat.code, resumeToken: seat.resumeToken });
    else location.replace("/join");
  }, [seat]);
  const live = useLive();
  const state = live.state;

  // A seat that is gone is forgotten, except one another device took over (REPLACED), which still holds. Only this
  // tab's own seat: another tab may have joined elsewhere since (audit A08).
  useEffect(() => {
    if (seat && live.conn === "lost" && live.lost !== "REPLACED") forgetSeat(seat.resumeToken);
  }, [seat, live.conn, live.lost]);

  // The seat follows the room: a regenerated code is the one to come back with, and Home's REJOIN names the room and
  // the character (C-01 wrote it first). Kept only while the browser's seat is still this tab's.
  const joined = live.joined;
  const room = state?.room;
  const name = state && joined ? (seatCharacter(state, joined.seatId)?.name ?? "") : "";
  useEffect(() => {
    if (seat && joined?.resumeToken && room && savedSeat()?.resumeToken === seat.resumeToken) saveSeat({ code: room.code, resumeToken: joined.resumeToken, callsign: seat.callsign, roomName: room.name, name, lastSeen: Date.now() });
  }, [seat, joined, room?.code, room?.name, name]);

  if (!seat) return null;
  if (live.conn === "lost") return <RoomLost reason={live.lost} />;
  // PWA-01: a first connection that failed (an offline boot) says NO CARRIER and keeps redialling, never a bare CONNECTING.
  if (!state || !joined) return live.attempt > 0 ? <NoCarrier live={live} /> : <Connecting />;
  return (
    <>
      {children({ live, state, seatId: joined.seatId, callsign: seat.callsign, openSafety: () => setSafety(true) })}
      {safety && <SafetyPanel state={state} onClose={() => setSafety(false)} />}
      {/* Only a dropped link: on the first join the sync lands a moment before the ack, and NO CARRIER flashed there. */}
      {live.conn === "reconnecting" && <NoCarrier live={live} />}
    </>
  );
}

export function CrewTerminal() {
  return <CrewRoom titleKey="term.title">{(room) => <Terminal {...room} />}</CrewRoom>;
}

function Terminal({ live, state, seatId, callsign, openSafety }: InRoom) {
  useLocale();
  const [program, setProgram] = useState<Program>("crew");
  const [last, setLast] = useState<Program>("crew");
  const room = state.room;
  // The session clock and the countdowns (ATM-03) tick on the server's time.
  const now = useNow(room.status === "live" || state.timers.some((x) => x.state === "running") || state.puzzleRuns.some((r) => r.result === null));
  // A dead or retired character keeps the seat (the Warden may undo it), so it shows only while no new character has
  // taken its place, as the console's crew cards read it.
  const me = seatCharacter(state, seatId);
  const name = me?.name ?? state.seats.find((s) => s.id === seatId)?.displayName ?? callsign;
  const linkUp = live.conn === "connected";
  // COM-04: what this browser has read of each tab; F3 carries the sum of the rest.
  const comms = useRead(room.id);
  const wide = useSyncExternalStore(subscribeWide, () => WIDE.matches);
  const unread = commsTabs(state).reduce((n, x) => n + unreadOf(state, seatId, comms.read, x.key), 0);

  // The stress feedback (§7.5) reads the character's Stress from <html>; the CSS does the rest.
  useEffect(() => {
    const html = document.documentElement;
    if (me) html.dataset.stress = String(me.stress.current);
    else delete html.dataset.stress;
  }, [me?.stress.current]);

  // ATM-05 (Andrés, 2026-10-21): the lights and power where the player stands (YOUR ZONE's own reading), else the
  // ship's, on <html> as data-ambient; the CSS dims, flickers and darkens NAV, and does nothing under REDUCE FX.
  const zone = yourZone(state, me ?? null);
  const lights = zone?.env?.lights ?? state.env.lights;
  const power = zone?.env?.power ?? state.env.power;
  const ambient = lights === "off" || power === "off" ? "dark" : lights === "emergency" ? "dim" : power === "reserve" ? "flicker" : null;
  useEffect(() => {
    const html = document.documentElement;
    if (ambient) html.dataset.ambient = ambient;
    else delete html.dataset.ambient;
    return () => void delete html.dataset.ambient;
  }, [ambient]);

  // The roll panel (R, or a stat's ROLL) and the result card of the roll the server logged.
  const [ask, setAsk] = useState<Ask | null>(null);
  const [resultId, setResultId] = useState<string | null>(null);
  const result = resultId ? state.rolls.find((r) => r.id === resultId) : undefined;
  // A roll the Warden asked of this seat takes the screen until it is answered (C-03-demand).
  const demand = demandFor(state, seatId, me);
  // A panic check the Warden confirmed for this character, once the server has rolled it (C-03-panic).
  const [panic, dismissPanic] = useFresh(state.rolls, (r) => isPanic(r) && r.characterId === me?.id, "panic");
  // A wound this character took: its d10 on the damage type's column (C-03-wound).
  const [wound, dismissWound] = useFresh(state.rolls, (r) => isWound(r) && r.characterId === me?.id, "wound");
  const canRoll = me?.status === "active";
  // SAFETY on the strip and on every takeover (SAF-01); the Warden's answer to a signal as a ticker for the table (SAF-02).
  const safetyButton = <SafetyButton state={state} onOpen={openSafety} />;
  const [logOver, setLogOver] = useState(false);
  const [ticker, dismissTicker] = useFresh(state.safety.signals, (x) => x.ack !== null);
  // AUD-01/02: the bus, and a sting for what lands on this terminal. Before TAP TO ENABLE a sting is dropped, so a
  // reload never replays one.
  useEffect(armAudio, []);
  useSting(demand?.id, "tick");
  useSting(panic?.id, "alarm");
  useSting(wound?.id, "klaxon");
  useSting(ticker?.id, "click");
  // C-03-event (ATM-02): the Warden's takeovers one at a time, the rest waiting; tickers under the strip, never in the
  // way of a takeover. Each plays its sound as it shows.
  const [takeover, dismissTakeover, takeovers] = useFresh(state.events, (e) => e.mode === "takeover", "event");
  const [shipTicker, dismissShipTicker] = useFresh(state.events, (e) => e.mode === "ticker");
  useEffect(() => void (takeover?.soundId && roomSting({ trackId: takeover.soundId, url: null })), [takeover?.id]);
  // ATM-06: every takeover buzzes too, where the phone can; the alarming ones longer.
  useBuzz(demand?.id, BUZZ.short);
  useBuzz(panic?.id, BUZZ.alarm);
  useBuzz(wound?.id, BUZZ.alarm);
  useBuzz(takeover?.id, takeover?.severity === "danger" ? BUZZ.alarm : BUZZ.short);
  useEffect(() => void (shipTicker?.soundId && roomSting({ trackId: shipTicker.soundId, url: null })), [shipTicker?.id]);
  // AUD-03: the room's bed loops while the Warden keeps it on; a stinger plays as it arrives, never from a sync nor one
  // that waited out a dropped link. Each at the Warden's level, under this browser's own volume and mute.
  const { bed, lastSting, levels } = state.audio;
  useEffect(() => setLevels(levels), [levels.beds, levels.stings]);
  useEffect(() => setBed(bed?.trackId ?? null, bed?.url ?? null), [bed?.trackId, bed?.url]);
  useEffect(() => () => {
    setBed(null);
    setLevels({ beds: 100, stings: 100 });
  }, []);
  const heardSting = useRef(lastSting?.ts);
  useEffect(() => {
    if (!lastSting || lastSting.ts === heardSting.current) return;
    heardSting.current = lastSting.ts;
    if (Date.now() + live.offset - lastSting.ts < STALE_STING_MS) roomSting(lastSting);
  }, [lastSting?.ts]);
  useSting(me?.status === "dying" && me.id, "heartbeat");
  // PUZ-07: a puzzle takes the screen as it is armed, and again as it ends; the PUZZLE chip brings a minimised one back.
  const puzzles = usePuzzles(state);
  const puzzle = puzzles.shown;
  useSting(puzzle && `${puzzle.id}:${puzzle.result}`, "tick");
  useBuzz(puzzle && `${puzzle.id}:${puzzle.result}`, BUZZ.short);

  const open = (p: Program) => {
    setProgram(p);
    if (p !== "config") setLast(p);
  };
  // A program opened from the keyboard takes the focus once it shows: on a phone it is hidden until that render.
  const [focus, setFocus] = useState<Program | null>(null);
  useEffect(() => {
    if (!focus) return;
    document.getElementById(`program-${focus}`)?.focus();
    setFocus(null);
  }, [focus]);
  // F1–F4 open a program (and focus its panel on the dashboard); the browser's own F-keys stay out of the way.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // R opens the roll panel, unless the player is typing or an overlay is up.
      if ((e.key === "r" || e.key === "R") && canRoll && !shortcutsOff(e) && !e.shiftKey && !document.querySelector(".layer")) {
        e.preventDefault();
        setAsk({ kind: "check", key: null });
        return;
      }
      const i = ["F1", "F2", "F3", "F4"].indexOf(e.key);
      if (i < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      // An overlay up holds the programs where they are: the terminal behind it is inert.
      if (document.querySelector(".layer")) return;
      open(PROGRAMS[i]!);
      setFocus(PROGRAMS[i]!);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [canRoll]);

  return (
    <>
      <a className="skip-link" href="#main">{t("term.skip")}</a>
      <div className="terminal" id="main" data-program={program}>
        <div className="ambient" aria-hidden="true" />
        <header className="status-strip">
          <div className="status-strip__who">
            <span className="status-strip__name">{name}</span>
            <span className="status-strip__meta">
              <span>{room.code}</span>
              {room.status === "live" && room.sessionStartedAt != null && <><span aria-hidden="true">·</span><span>{hms(now + live.offset - room.sessionStartedAt)}</span></>}
              <span aria-hidden="true">·</span>
              {linkUp
                ? <span className="uplink uplink--ok"><Icon id="com.led" /><span>{t("term.uplink")}</span></span>
                : <span className="uplink uplink--down"><Icon id="com.disconnected" /><span>{t("term.noLink")}</span></span>}
            </span>
          </div>
          {state.encounter.active && <span className="strip-round"><Icon id="evt.round" /><span>{t("term.round", { n: state.encounter.round })}</span></span>}
          {state.timers.length > 0 && (
            <ul className="b-list">
              {state.timers.map((x) => (
                <li key={x.id} className="strip-timer">
                  <Icon id={x.state === "running" ? "evt.countdown" : "act.hold"} />
                  <span className="strip-timer__label" title={x.label}>{x.label}</span>
                  {/* A timer, live off: a ticking clock in a live region would speak every second. */}
                  <span role="timer" aria-label={t(x.state === "running" ? "term.timerLeft" : "term.timerPaused", { label: x.label })}>{clock(remainingOf(x, now + live.offset))}</span>
                </li>
              ))}
            </ul>
          )}
          <Telemetry state={state} me={me ?? null} />
          {puzzles.away.map((r) => {
            const label = puzzles.away.length > 1 ? `${t("puzzle.chip")} · ${r.name}` : t("puzzle.chip");
            return (
              <button key={r.id} className="icon-btn strip-puzzle" type="button" aria-label={label} title={label} onClick={() => puzzles.bring(r)}>
                <Icon id="sys.access" />
              </button>
            );
          })}
          {safetyButton}
          <button className="icon-btn" type="button" aria-label={t("term.config")} aria-pressed={program === "config"} onClick={() => (program === "config" ? setProgram(last) : open("config"))}>
            <Icon id="mod.config" />
          </button>
        </header>
        <div className="ticker-slot" role="status" aria-live="polite">
          {ticker && <SafetyTicker key={ticker.id} signal={ticker} onClose={() => dismissTicker(ticker.id)} />}
          {shipTicker && <EventTicker key={shipTicker.id} event={shipTicker} onDismiss={() => dismissShipTicker(shipTicker.id)} />}
        </div>
        {me && <Vitals c={me} />}
        <main className="terminal__main">
          {PROGRAMS.map((p, i) => (
            <section key={p} className={`program program--${p}`} id={`program-${p}`} tabIndex={-1} aria-labelledby={`program-${p}-h`}>
              <div className="program__head">
                <h2 className="program__title" id={`program-${p}-h`}>
                  <Icon id={PROGRAM_ICON[p]} /><span>{t(`term.program.${p}`)}</span><span className="fkey-hint">F{i + 1}</span>
                </h2>
                {p === "log" && <span className="label">{t("log.newest")}</span>}
                {p === "nav" && navLabel(state) && <span className="label">{navLabel(state)}</span>}
              </div>
              {p === "crew"
                ? <CrewFile state={state} seatId={seatId} me={me} callsign={callsign} onRoll={setAsk} onRolled={setResultId} />
                : p === "log"
                  ? <LogList log={live.log} state={state} />
                  : p === "nav"
                    ? <NavProgram state={state} me={me && !isGone(me) ? me : null} />
                    : <CommsProgram state={state} seatId={seatId} comms={comms} seen={wide || program === "comms"} />}
            </section>
          ))}
          <section className="program program--config" id="program-config" tabIndex={-1} aria-labelledby="program-config-h">
            <ConfigProgram live={live} character={me && !isGone(me) ? me.name : null} onClose={() => setProgram(last)} />
          </section>
        </main>
        <nav className="fkey-bar" aria-label={t("term.programs")}>
          {PROGRAMS.map((p, i) => (
            <button key={p} className="fkey" type="button" aria-current={program === p} aria-keyshortcuts={`F${i + 1}`} onClick={() => open(p)}>
              <span className="fkey__key">F{i + 1}</span>
              <span className="fkey__name"><Icon id={PROGRAM_ICON[p]} /><span>{t(`term.fkey.${p}`)}</span></span>
              {p === "comms" && unread > 0 && <span className="badge" aria-label={t("comms.unread", { n: unread })}>{unread}</span>}
            </button>
          ))}
        </nav>
      </div>
      <AudioChip />
      {ask && me && <RollPanel c={me} ask={ask} onClose={() => setAsk(null)} onRolled={(id) => { setAsk(null); setResultId(id); }} onLog={() => { setAsk(null); open("log"); }} />}
      {puzzle && (
        <Layer key={`${puzzle.id}:${puzzle.result}`} labelledBy="pz-h" variant="full" role="dialog" onClose={() => puzzles.put(puzzle)}>
          <PuzzleScreen run={puzzle} seatId={seatId} now={now + live.offset} titleId="pz-h" onPut={() => puzzles.put(puzzle)} safety={safetyButton} />
        </Layer>
      )}
      {demand && me && <DemandTakeover key={demand.id} d={demand} c={me} onRolled={setResultId} safety={safetyButton} />}
      {panic && <PanicTakeover key={panic.id} roll={panic} onClose={() => dismissPanic(panic.id)} safety={safetyButton} />}
      {wound && me && <WoundTakeover key={wound.id} roll={wound} c={me} onClose={() => dismissWound(wound.id)} safety={safetyButton} />}
      {takeover && (
        <Layer key={takeover.id} labelledBy="ev-h" variant="full" role="dialog" onClose={() => dismissTakeover(takeover.id)}>
          <EventTakeover event={takeover} titleId="ev-h" waiting={takeovers - 1} onDismiss={() => dismissTakeover(takeover.id)} safety={safetyButton} />
        </Layer>
      )}
      {/* A dying or dead character's terminal goes to dead hardware (C-03-no-signal), once its wounds and panic are read. */}
      {me && (me.status === "dying" || me.status === "dead") && !panic && !wound && <NoSignal c={me} state={state} safety={safetyButton} onLog={() => setLogOver(true)} />}
      {/* READ THE LOG over NO SIGNAL, which doesn't close while the character is dying. */}
      {logOver && (
        <Layer labelledBy="lo-h" role="dialog" onClose={() => setLogOver(false)}>
          <section className="sheet sheet--wide">
            <header className="sheet__head">
              <h2 className="sheet__title" id="lo-h"><Icon id="mod.log" /><span>{t("term.program.log")}</span></h2>
              <button className="icon-btn" type="button" aria-label={t("log.close")} autoFocus onClick={() => setLogOver(false)}><Icon id="act.close" /></button>
            </header>
            <div className="sheet__body"><LogList log={live.log} state={state} /></div>
          </section>
        </Layer>
      )}
      {result && me && <RollResult key={result.id} roll={result} c={me} onClose={() => setResultId(null)} />}
    </>
  );
}

/** The vitals strip: Health in cells, Wounds as pips, Stress over its minimum, armor, bleeding, a status that isn't active. */
function Vitals({ c }: { c: TCharacter }) {
  return (
    <section className="vitals" aria-label={t("term.vitals")}>
      <span className="vital vital--health">
        <Icon id="vit.health" /><span className="vital__label">{t("term.health")}</span>
        <span className="vital__value">{c.health.current}<small>/{c.health.max}</small></span>
        <div className="cells cells--health" style={{ "--n": c.health.max } as CSSProperties} aria-hidden="true">
          {Array.from({ length: c.health.max }, (_, i) => <i key={i} className={i < c.health.current ? "cells__cell cells__cell--on" : "cells__cell"} />)}
        </div>
      </span>
      <span className="vital">
        <Icon id="vit.wound" /><span className="vital__label">{t("term.wounds")}</span>
        <span className="wound-pips" role="img" aria-label={t("term.woundsOf", { n: c.wounds.current, max: c.wounds.max })}>
          {Array.from({ length: c.wounds.max }, (_, i) => <i key={i} className={i < c.wounds.current ? "wound-pip wound-pip--on" : "wound-pip"} />)}
        </span>
      </span>
      <span className="vital">
        <Icon id="vit.stress" /><span className="vital__label">{t("term.stress")}</span>
        <span className="vital__value"><span>{c.stress.current}</span><small> {t("term.min", { n: c.stress.min })}</small></span>
      </span>
      <span className="vital">
        <Icon id="vit.armor" />
        <span className="vital__value">{!c.armor ? "—" : c.armor.destroyed ? t("ops.destroyed") : <>{c.armor.ap}<small> {t("crew.ap")}</small></>}</span>
      </span>
      {c.bleeding > 0 && <span className="vital vital--bleeding"><Icon id="vit.bleeding" /><span className="vital__value">{t("term.bleeding", { n: c.bleeding })}</span></span>}
      <Pulse c={c} />
      <CrewStatus status={c.status} />
    </section>
  );
}

/**
 * CRW-10, the biomonitor (Andrés: on the vitals strip): purely cosmetic, a heart rate from the sheet with a moving
 * trace, gone under REDUCE FX. The default rule (PRD OQ-39): 64 + 4 per Stress + 10 per wound, ±3 every 2 s;
 * unconscious about 45; dying erratic, 130–160; dead, a flatline. Never in a live region: it ticks.
 */
function Pulse({ c }: { c: TCharacter }) {
  const { reduceFx } = useSettings();
  const [jitter, setJitter] = useState(0);
  useEffect(() => {
    if (reduceFx) return;
    const id = setInterval(() => setJitter(Math.floor(Math.random() * 7) - 3), 2000);
    return () => clearInterval(id);
  }, [reduceFx]);
  if (reduceFx) return null;
  const bpm = c.status === "dead" ? 0 : c.status === "dying" ? 145 + jitter * 5 : c.status === "unconscious" ? 45 + jitter : Math.min(190, 64 + 4 * c.stress.current + 10 * c.wounds.current + jitter);
  return (
    <span className="vital vital--pulse" data-field="pulse">
      <span className="vital__label">{t("term.pulse")}</span>
      <span className="vital__value">{bpm ? <>{bpm}<small> {t("term.bpm")}</small></> : t("term.flatline")}</span>
      <span className="pulse-trace" aria-hidden="true">
        <svg viewBox="0 0 96 12" style={bpm ? { animationDuration: `${120 / bpm}s` } : { animation: "none" }}>
          <polyline points={bpm ? "0,8 10,8 13,8 15,2 18,11 20,8 48,8 58,8 61,8 63,2 66,11 68,8 96,8" : "0,8 96,8"} fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </span>
    </span>
  );
}

/** The first connection, before the room's state arrives. */
export function Connecting() {
  return (
    <div className="layer layer--full">
      <div className="alarm-screen alarm-screen--grey"><div className="alarm-screen__body" role="status">
        <span className="alarm-screen__kicker"><Icon id="com.uplink" />4TL45-9000</span>
        <h1 className="alarm-screen__title">{t("term.connecting")}</h1>
      </div></div>
    </div>
  );
}

/** A stinger that reaches this terminal later than this (a slow link, a resync) is dropped: a late cue is worse than none. */
const STALE_STING_MS = 3000;

/**
 * ATM-06's patterns (ms on, off, on). Only where the browser has navigator.vibrate (Android's; iOS Safari has none), and
 * only after the page has had a tap, as the browser requires: like a sting, a reload never replays one.
 */
const BUZZ = { short: [120], alarm: [200, 80, 200] };
const useBuzz = (id: string | false | undefined, pattern: number[]) => useEffect(() => void (id && "vibrate" in navigator && navigator.vibrate(pattern)), [id]);

/** A sting each time `id` changes to something. */
const useSting = (id: string | false | undefined, name: StingName) => useEffect(() => void (id && sting(name)), [id]);

/** AUDIO · TAP TO ENABLE (C-03-audio-chip, AUD-01): until a gesture unlocks the bus. Muted, nothing asks. */
function AudioChip() {
  const unlocked = useSyncExternalStore(subscribeAudio, audioUnlocked);
  const { mute } = useSettings();
  if (unlocked || mute) return null;
  return <button className="audio-chip" type="button" onClick={unlockAudio}><Icon id="aud.volume" /><span>{t("term.audioChip")}</span></button>;
}

/** NO CARRIER (C-03-disconnected, NET-01): the link dropped; edits wait here and the redial backs off. Escape can't close it. */
function NoCarrier({ live }: { live: Live }) {
  const locale = useLocale();
  const now = useNow(true);
  const left = Math.max(0, live.retryAt - now);
  const retrying = live.retryAt === 0 || left === 0;
  const delay = BACKOFF_MS[Math.min(Math.max(live.attempt - 1, 0), BACKOFF_MS.length - 1)]!;
  const on = retrying ? 10 : Math.round((1 - left / delay) * 10);
  return (
    <Layer labelledBy="dc-h">
      <section className="sheet">
        <header className="sheet__head"><h2 className="sheet__title" id="dc-h"><Icon id="com.disconnected" /><span>{t("term.noCarrier")}</span></h2></header>
        <div className="sheet__body">
          <p className="help">{t("term.noCarrierText")}</p>
          <dl className="readout-list">
            <dt>{t("term.queued")}</dt><dd>{live.queued}</dd>
            <dt>{t("term.lastSync")}</dt><dd>{live.lastSync ? timeOf(live.lastSync, locale, true) : "—"}</dd>
            <dt>{t("term.retry")}</dt><dd>{retrying ? t("term.connectingDots") : t("term.retryIn", { s: Math.ceil(left / 1000), n: live.attempt })}</dd>
          </dl>
          <div className="retry-cells" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} className={i < on ? "is-on" : undefined} />)}</div>
          <p className="help">{t("term.backoff")}</p>
        </div>
        <footer className="sheet__foot">
          {/* One button whatever the state, so the focus stays on it while a redial is in flight. */}
          <button className="btn btn--primary btn--compact" type="button" autoFocus aria-disabled={retrying} aria-busy={retrying} onClick={() => !retrying && retryNow()}>
            {!retrying && <Icon id="com.uplink" />}<span>{t(retrying ? "term.retrying" : "term.retryNow")}</span>
          </button>
        </footer>
      </section>
    </Layer>
  );
}

/** The room is lost for good (C-03-room-lost, NET-03): never retried. */
function RoomLost({ reason }: { reason: string | null }) {
  const known = LOST.includes(reason ?? "") ? reason! : "other";
  return (
    <div className="layer layer--full" role="alertdialog" aria-modal="true" aria-labelledby="rl-h">
      <div className="alarm-screen alarm-screen--grey">
        <div className="alarm-screen__body">
          <span className="alarm-screen__kicker"><Icon id="com.disconnected" /><span>{t("term.closed")}</span></span>
          <h2 className="alarm-screen__title" id="rl-h">{t(`term.lost.${known}`)}</h2>
          <p className="help">{t(`term.lost.${known}Text`)}</p>
        </div>
        <div className="alarm-screen__foot">
          <a className="btn btn--primary btn--block btn--big frame" href="/" autoFocus><span>{t("term.home")}</span></a>
          <span className="queue-note">{t("term.noRetry")}</span>
        </div>
      </div>
    </div>
  );
}
