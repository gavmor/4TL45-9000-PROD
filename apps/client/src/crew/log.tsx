import { isValidElement, useState, type ReactNode } from "react";
import { Bed, type RoomEvent, Sting, type TRollLog, type TRoomState, isGone, sessionsOf } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { clock, hms, saveFile, two } from "../api.js";
import { failLine, timeOf } from "../console/frame.js";
import { rollDice, rollTitle } from "../console/ops-rolls.js";
import { eventIcon } from "./event.js";

// C-03-log (LOG-01; design docs/design/v2/crew/pages/C-03-log.html): the crew LOG, a plain-text mirror of what happened
// at the table, rendered from the room's event log as this seat may see it (the server's sync tail, then each event),
// keyed by seq, newest first. Safety lines are violet and never name anyone. The Warden's dock LOG (LOG-02, W-dock) is
// the same lines from the Warden's unfiltered log: hidden rolls and death saves grey with HIDDEN.
// Map reveals, ship events and countdowns have their lines (M4); a Warden-only countdown is the Warden's, grey.
// Comms (M5): a message's arrival, never its text: "VESPER-7 in ENGINEERING", "PRIVATE · WARDEN · new message". The
// room's audio: its bed and stingers by name; an upload's name only in the Warden's log (a player never has it).
// Mail (issue #12): a mail's arrival and sender.

const FILTERS = ["all", "rolls", "events", "comms"] as const;
type Filter = (typeof FILTERS)[number];
type Kind = "rolls" | "events" | "comms" | "safety";
interface Line { seq: number; ts: number; icon: IconId; kind: Kind; text: ReactNode; hidden?: boolean; private?: boolean }

const OUTCOME_ICON: Record<NonNullable<TRollLog["outcome"]>, IconId> = { critSuccess: "roll.crit_success", success: "roll.success", failure: "roll.failure", critFailure: "roll.crit_failure" };
const who = (name: string) => <strong>{name.toUpperCase()}</strong>;

/** "VANCE · INTELLECT · SUCCESS · 31 vs < 52 · +1 STRESS". */
function rollLine(r: TRollLog): ReactNode {
  const parts = [rollTitle(r)];
  if (r.outcome) parts.push(t(`ops.outcome.${r.outcome}`));
  parts.push(r.target !== null ? `${r.total} vs ${r.kind === "panic" ? t("ops.roll.aboveStress", { n: r.target }) : `< ${r.target}`}` : rollDice(r));
  if (r.stress) parts.push(t("log.stressDelta", { d: r.stress > 0 ? `+${r.stress}` : `−${-r.stress}` }));
  return <>{who(r.actorName)} · {parts.join(" · ")}</>;
}

/**
 * Each event as a LOG line, or none for what the table doesn't read (prompts, the map's bookkeeping, settings…). The
 * Warden's log has what a player's never does: hidden rolls, unrevealed death saves, safety signals as they arrive.
 */
export function linesOf(log: RoomEvent[], state: TRoomState, warden = false): Line[] {
  const names = new Map<string, string>(state.characters.map((c) => [c.id, c.name]));
  const seats = new Map<string, string>(state.seats.map((s) => [s.id, s.displayName]));
  const seatName = (id: string) => {
    const c = state.characters.find((x) => x.seatId === id && !isGone(x));
    return c?.name ?? seats.get(id) ?? "";
  };
  const deathSaves = new Map<string, number>();
  const signals = new Map<string, "x" | "pause">(state.safety.signals.map((x) => [x.id, x.kind]));
  const safetyWord = (kind: "x" | "pause") => t(kind === "x" ? "frame.xcard" : "frame.pause");
  // Zones and countdowns by id, as the log names them (one may be gone from the state by now).
  const zones = new Map<string, string>(state.zones.map((z) => [z.id, z.name]));
  const timers = new Map<string, { label: string; state: string; warden: boolean }>(state.timers.map((x) => [x.id, { label: x.label, state: x.state, warden: x.visibility === "warden" }]));
  const zoneList = (ids: string[]) => ids.map((id) => zones.get(id)).filter(Boolean).join(" · ");
  const channels = new Map<string, string>(state.channels.map((c) => [c.id, c.name]));
  const wardenSeat = (id: string) => state.seats.some((x) => x.id === id && x.role === "warden");
  const saveNames = new Map(state.saves.map((x) => [x.id, x.name]));
  /** A sound's name: a procedural one's, an upload's (the Warden's list), or a word for a recording. */
  const sound = (kind: "bed" | "sting", id: string) =>
    (kind === "bed" ? Bed : Sting).safeParse(id).success ? t(kind === "bed" ? `sound.bed.${id}` : `events.sting.${id}`) : state.tracks.find((k) => k.id === id)?.name ?? t("log.recording");
  const out: Line[] = [];
  log.forEach((e, i) => {
    const f = e.fact;
    const line = (icon: IconId, kind: Kind, text: ReactNode, hidden?: boolean) => out.push({ seq: e.seq, ts: e.ts, icon, kind, text, hidden });
    const name = (id: string) => who(names.get(id) ?? "");
    switch (f.t) {
      case "seat:joined":
        seats.set(f.seat.id, f.seat.displayName);
        return line("com.crew_online", "events", <>{who(f.seat.displayName)} {t("log.joined")}</>);
      case "seat:renamed":
        return void seats.set(f.seatId, f.displayName);
      case "seat:connection":
        return line(f.connected ? "com.crew_online" : "com.disconnected", "events", <>{who(seatName(f.seatId))} {t(f.connected ? "log.rejoined" : "log.dropped")}</>);
      case "seat:left":
        return line("com.disconnected", "events", <>{who(f.displayName ?? seatName(f.seatId))} {t("log.left")}</>);
      case "character:created":
        return void names.set(f.character.id, f.character.name);
      case "character:set":
        return void names.set(f.character.id, f.character.name);
      case "session:started":
        return line("sys.clock", "events", t("log.sessionStarted", { n: f.session }));
      case "session:ended":
        return line("sys.clock", "events", t("log.sessionEnded", { n: f.session }));
      // REP-05: the Warden's dock only (Andrés): a player never has a save, and their copy of a restore names none.
      case "save:marked":
        saveNames.set(f.save.id, f.save.name);
        return line("mod.replay", "events", t("log.saved", { name: f.save.name }));
      case "state:restored":
        return void (warden && line("mod.replay", "events", f.from ? t("log.resumed", { n: f.from.session, time: hms(f.from.at) }) : t("log.restored", { name: saveNames.get(f.saveId) ?? "—" })));
      case "encounter:started":
        return line("evt.round", "events", t("log.encounterStarted"));
      case "encounter:round":
        return line("evt.round", "events", t("term.round", { n: f.round }));
      case "encounter:ended":
        return line("evt.round", "events", t("log.encounterEnded"));
      case "roll:logged":
        if (f.roll.visibility === "warden") return line("roll.hidden", "rolls", <>{rollLine(f.roll)} · {t("ops.hidden")}</>, true);
        return line(f.roll.kind === "panic" && f.roll.outcome === "failure" ? "roll.panic" : f.roll.outcome ? OUTCOME_ICON[f.roll.outcome] : "roll.dice", "rolls", rollLine(f.roll));
      case "demand:issued": {
        const q = f.demand.request;
        const what = q.label || (q.kind === "rest" ? t("ops.restSave") : q.kind === "save" ? t("ops.roll.save", { key: t(`score.${q.key}`) }) : t(`score.${q.key}`));
        return line("roll.demand", "rolls", t("log.demand", { what: what.toUpperCase() }));
      }
      case "damage:applied": {
        const hit = `${f.amount} ${t(`ops.woundType.${f.woundType}`)}`;
        const result = f.stoppedBy ? t(f.stoppedBy === "armor" ? "ops.dmg.stoppedArmor" : "ops.dmg.stoppedCover") : f.wounds ? t(f.wounds === 1 ? "log.wound" : "log.wounds", { n: f.wounds }) : t("log.health", { n: f.toHealth });
        return line("vit.wound", "events", <>{name(f.characterId)} · {hit} · {result}</>);
      }
      case "recovery:applied":
        return line("vit.health", "events", <>{name(f.characterId)} · {t(`log.recovered.${f.kind}`, { n: f.amount })}</>);
      case "character:status":
        return line(isGone(f) ? "vit.dead" : f.status === "dying" ? "vit.dying" : f.status === "unconscious" ? "vit.unconscious" : "vit.health", "events", <>{name(f.characterId)} · {t(`ops.status.${f.status}`)}</>);
      case "character:patched": {
        // A status the engine set (dying at max Wounds, a death save's outcome), and a Stress change of its own (the
        // Warden's steppers, an edit); the one a roll made is already on the roll's line. One line for the event.
        const { status, stress } = f.patch;
        const prev = log[i - 1]?.fact;
        const ownStress = stress && !(prev?.t === "roll:logged" && prev.roll.characterId === f.characterId && prev.roll.stress);
        const parts = [status && t(`ops.status.${status}`), ownStress && t("log.stress", { n: stress.current })].filter(Boolean);
        if (!parts.length) return;
        return line(status === "dead" ? "vit.dead" : status === "dying" ? "vit.dying" : status ? "vit.health" : "vit.stress", "events", <>{name(f.characterId)} · {parts.join(" · ")}</>);
      }
      case "deathsave:rolled":
        deathSaves.set(f.deathSave.characterId, f.deathSave.result);
        if (!f.deathSave.revealed) {
          if (warden) line("roll.hidden", "events", <>{name(f.deathSave.characterId)} · {t("ops.fx.deathSave")} · {f.deathSave.result} · {t("ops.hidden")}</>, true);
          return;
        }
        return line("vit.no_signal", "events", <>{name(f.deathSave.characterId)} · {t("ops.fx.deathSave")} · {f.deathSave.result}</>);
      case "deathsave:revealed": {
        // The Warden's only: CHECK VITALS showed the death save to the table (its roll may be older than the log's tail).
        const result = deathSaves.get(f.characterId) ?? state.deathSaves.find((x) => x.characterId === f.characterId)?.result;
        return line("vit.no_signal", "events", <>{name(f.characterId)} · {t("ops.fx.deathSave")}{result === undefined ? "" : ` · ${result}`}</>);
      }
      case "safety:signal":
        signals.set(f.signal.id, f.signal.kind);
        // The Warden's log has each signal as it arrives; a player sees one only once the Warden answered it. Never whose.
        if (!f.signal.ack) return void (warden && line("saf.alert", "safety", `${t("log.safety")} · ${safetyWord(f.signal.kind)}`));
        return line("saf.alert", "safety", `${t("log.safety")} · ${t(f.signal.ack === "break" ? "safety.break" : "safety.skipped")}`);
      case "safety:ack": {
        // The Warden's only (a player's arrives as the answered signal above).
        const kind = signals.get(f.signalId);
        return line("saf.alert", "safety", `${t("log.safety")} · ${kind ? `${safetyWord(kind)} · ` : ""}${t(f.ack === "break" ? "safety.break" : "safety.skipped")}`);
      }
      case "zone:upserted":
        return void zones.set(f.zone.id, f.zone.name);
      case "zones:revealed": {
        // The Warden's: a reveal, or a hide (a player never hears of a hide).
        const list = zoneList(f.zoneIds);
        if (!list) return;
        return line(f.revealed ? "map.reveal" : "map.hide", "events", <>{t(f.revealed ? "log.revealed" : "log.hiddenZones")} · {who(list)}</>);
      }
      case "zones:shown":
        // A player's: the zones a reveal just opened, with their names (a redrawn zone's new shape has no line).
        for (const z of f.zones) zones.set(z.id, z.name);
        if (!f.revealed) return;
        return line("map.reveal", "events", <>{t("log.revealed")} · {who(f.zones.map((z) => z.name).join(" · "))}</>);
      case "event:fired":
        return line(eventIcon(f.event.templateKey), "events", <>{t("log.event")} · {who(f.event.headline)}</>);
      case "timer:started": {
        const own = f.timer.visibility === "warden";
        timers.set(f.timer.id, { label: f.timer.label, state: f.timer.state, warden: own });
        const time = warden ? clock(f.timer.durationMs) : t("log.timerStarted", { time: clock(f.timer.durationMs) });
        return line("evt.countdown", "events", <>{t("log.timer")} · {who(f.timer.label)} · {time}{own && ` · ${t("events.wardenOnly")}`}</>, own);
      }
      case "timer:updated": {
        // A pause or a resume has its line; a shift (±1:00) keeps the state and has none.
        const x = timers.get(f.timerId);
        if (!x || x.state === f.state) return;
        x.state = f.state;
        return line(f.state === "paused" ? "act.hold" : "evt.countdown", "events", <>{t("log.timer")} · {who(x.label)} · {t(f.state === "paused" ? "log.timerPaused" : "log.timerResumed")}</>, x.warden);
      }
      case "timer:stopped": {
        const x = timers.get(f.timerId);
        if (!x) return;
        return line("act.close", "events", <>{t("log.timer")} · {who(x.label)} · {t("log.timerStopped")}</>, x.warden);
      }
      case "channel:upserted":
        return void channels.set(f.channel.id, f.channel.name);
      case "comms:sent": {
        const m = f.message;
        if (m.channelId) return line("com.channel", "comms", <>{who(m.fromName)} {t("log.in")} {channels.get(m.channelId) ?? ""}</>);
        // A private line: the Warden's log names the player at its other end; a player's other end is the Warden.
        const sent = wardenSeat(m.fromSeatId) === warden;
        const other = !warden ? t("comms.warden") : sent ? seatName(m.toSeatId ?? "") : m.fromName;
        return out.push({ seq: e.seq, ts: e.ts, icon: "com.private", kind: "comms", private: true, text: <><strong>{t("comms.private")} · {other.toUpperCase()}</strong> · {t(sent ? "log.messageSent" : "log.newMessage")}</> });
      }
      case "mail:sent":
        // Issue #12: its arrival and sender, never its subject; the Warden's log names who it went to.
        return line("com.message", "comms", warden
          ? <>{t("log.mail")} · {who(f.mail.from)} → {f.mail.toCharacterIds.map((id) => (names.get(id) ?? "").toUpperCase()).join(", ")}</>
          : <>{t("log.mail")} · {who(f.mail.from)} · {t("log.newMail")}</>);
      // PUZ-10: a puzzle armed and its end; ACCESS asked and denied. A player has these only for their own runs and requests.
      case "puzzle:run":
        if (f.cause === "armed") return line("sys.access", "events", <>{t("log.puzzle")} · {who(f.run.name)} · {t("log.puzzleArmed", { name: seatName(f.run.solverSeatId) })}</>);
        if (f.cause === "quit" || f.cause === "refused") return line("act.close", "events", <>{t("log.puzzle")} · {who(f.run.name)} · {t(f.cause === "quit" ? "log.puzzleQuit" : "log.puzzleStay", { name: seatName(f.run.solverSeatId) })}</>);
        if (f.cause === "ended" && f.run.result) return line(f.run.result === "solved" ? "roll.success" : "roll.failure", "events", <>{t("log.puzzle")} · {who(f.run.name)} · {t(`puzzle.end.${f.run.result}`)}</>);
        return;
      case "puzzle:requested":
        return line("act.lock", "events", <>{t("log.access")} · {warden ? <>{who(seatName(f.request.seatId))} · {state.tokens.find((k) => k.id === f.request.tokenId)?.label ?? "—"}</> : t("log.accessAsked")}</>);
      case "puzzle:answered":
        return void (!f.armed && line("act.lock", "events", <>{t("log.access")} · {t("puzzle.deniedShort")}</>));
      case "audio:bed":
        if (!f.bed) return line("aud.stop_all", "events", `${t("log.audio")} · ${t("log.bedStopped")}`);
        return line("aud.bed", "events", <>{t("log.audio")} · {t("log.bed")} · {who(sound("bed", f.bed.trackId))}</>);
      case "audio:sting":
        return line("aud.stinger", "events", <>{t("log.audio")} · {who(sound("sting", f.sting.trackId))}</>);
      case "safety:checkin":
        if (!f.checkin) return;
        return line("saf.checkin", "safety", `${t("log.safety")} · ${t("log.checkin")}`);
      default:
        return;
    }
  });
  return out;
}

const SHOWS: Record<Filter, (k: Kind) => boolean> = { all: () => true, rolls: (k) => k === "rolls", events: (k) => k === "events" || k === "safety", comms: (k) => k === "comms" };

/** The LOG's filters and list (F4, and over NO SIGNAL). */
export function LogList({ log, state }: { log: RoomEvent[]; state: TRoomState }) {
  const locale = useLocale();
  const [filter, setFilter] = useState<Filter>("all");
  const lines = linesOf(log, state).filter((l) => SHOWS[filter](l.kind)).reverse();
  return (
    <div className="crew-section">
      <div className="seg" role="group" aria-label={t("log.filter")}>
        {FILTERS.map((f) => <button key={f} className="seg__opt" type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}><span>{t(`log.${f}`)}</span></button>)}
      </div>
      {lines.length === 0 ? (
        <p className="help">{t("log.empty")}</p>
      ) : (
        <ol className="b-list log-list" aria-live="polite">
          {lines.map((l) => (
            <li key={l.seq} className={l.kind === "safety" ? "log-line log-line--safety" : l.private ? "log-line log-line--private" : "log-line"}>
              <time className="log-line__time" dateTime={new Date(l.ts).toISOString()}>{timeOf(l.ts, locale)}</time>
              <Icon id={l.icon} />
              <span className="log-line__text">{l.text}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** A LOG line's words for a text file (LOG-03, REP-04): its elements' text, in order. */
export const textOf = (n: ReactNode): string =>
  typeof n === "string" || typeof n === "number" ? String(n)
  : Array.isArray(n) ? n.map(textOf).join("")
  : isValidElement(n) ? textOf((n.props as { children?: ReactNode }).children)
  : "";

/** LOG lines as a .txt download: a heading, then one line each, oldest first. */
/** The day as this browser's clock reads it, the same clock as `timeOf` beside it (audit A15: never UTC's day). */
export const dayOf = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

export function downloadLines(file: string, heading: string, lines: Line[], time: (ts: number) => string) {
  const text = [heading, "", ...lines.map((l) => `${time(l.ts)}  ${textOf(l.text)}`)].join("\n") + "\n";
  saveFile(new Blob([text], { type: "text/plain;charset=utf-8" }), file);
}

/** W-dock's LOG tab (LOG-02): the Warden's log, unfiltered by visibility; hidden lines grey. */
export function DockLog({ log, state }: { log: RoomEvent[]; state: TRoomState }) {
  const locale = useLocale();
  const [filter, setFilter] = useState<Filter>("all");
  const [failed, setFailed] = useState(false);
  // LOG-03: the session's whole log (the dock holds only its tail): the one running, else the last one ended, else all.
  const exportLog = async () => {
    setFailed(false);
    const full = await fetch(`/api/rooms/${state.room.id}/log`).then((r) => (r.ok ? (r.json() as Promise<{ events: RoomEvent[] }>) : null)).catch(() => null);
    if (!full) return setFailed(true);
    const s = sessionsOf(full.events).at(-1);
    const events = s ? full.events.filter((e) => e.seq >= s.from && (s.to === null || e.seq <= s.to)) : full.events;
    const heading = s ? t("log.exportHeading", { room: state.room.name, n: two(s.n) }) : t("log.exportHeadingAll", { room: state.room.name });
    downloadLines(`log-${state.room.code}${s ? `-session-${two(s.n)}` : ""}.txt`, heading, linesOf(events, state, true), (ts) => `${dayOf(ts)} ${timeOf(ts, locale, true)}`);
  };
  const lines = linesOf(log, state, true).filter((l) => SHOWS[filter](l.kind)).reverse();
  return (
    <div className="dock-tab">
      <div className="btn-row">
        <div className="seg" role="group" aria-label={t("log.filter")}>
          {FILTERS.map((f) => <button key={f} className="seg__opt" type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}><span>{t(`log.${f}`)}</span></button>)}
        </div>
        <button className="btn btn--sm btn--secondary" type="button" onClick={() => void exportLog()}><Icon id="act.export" /><span>{t("log.export")}</span></button>
      </div>
      {failed && <p className="inline-error" role="alert">{failLine("OFFLINE")}</p>}
      {lines.length === 0 ? (
        <div className="cpanel-empty"><p>{t("log.empty")}</p></div>
      ) : (
        <ol className="b-list dock-log" aria-live="polite">
          {lines.map((l) => (
            <li key={l.seq} className={l.hidden ? "feed-mark feed-mark--hidden" : l.kind === "safety" ? "feed-mark feed-mark--safety" : "feed-mark"}>
              <time className="feed-mark__time" dateTime={new Date(l.ts).toISOString()}>{timeOf(l.ts, locale)}</time>
              <Icon id={l.icon} />
              <span className="feed-mark__text"><span className="feed-mark__detail">{l.text}</span></span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
