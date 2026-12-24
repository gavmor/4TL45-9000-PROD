import { z } from "zod";
import { cleanText, Env, Id, ShipEvent, type TEnv, Timer, type TRoomState, type TShipEvent, type TTimer } from "./entities.js";
import { CAP, EMPTY_ENV, type Fact } from "./facts.js";
import { EventPreset } from "./pack.js";
import type { CharacterCtx } from "./character-intents.js";
import { IntentError } from "./intent-error.js";

// Atmosphere (PRD §8.8): ship events (ATM-01), countdowns (ATM-03) and the environment's readings (ATM-04). A preset is data in the pack (`eventPresets`)
// that fills the Warden's composer, so a preset and a custom event are one payload; `templateKey` says which (a
// preset's key, or "custom"). A countdown is stored as the server's clock reads it: a running one ends at `endsAt`, a
// paused one holds `remainingMs`, and every client counts down from the server's time.

/** The ship's readings (`zoneId` null) or a zone's, as a patch. */
const EnvPatch = z.object({ zoneId: Id.nullable(), env: Env.partial().strict() }).strict();
/** A countdown's longest: the MM:SS field's 99:59. */
const MAX_MS = 5_999_000;

export const AtmosphereIntents = {
  /** Warden only (WARDEN_ONLY in intents.ts): a takeover or a ticker, to everyone or to chosen crew (their seats). */
  "event:broadcast": z
    .object({
      templateKey: EventPreset.shape.templateKey,
      headline: cleanText(1, 40),
      subline: cleanText(0, 60).default(""),
      body: cleanText(0, 400).default(""),
      mode: ShipEvent.shape.mode,
      severity: ShipEvent.shape.severity,
      soundId: ShipEvent.shape.soundId.default(null),
      target: ShipEvent.shape.target.default("all"),
      /** A preset's readings, applied with it (THIS PRESET ALSO SETS): an `env:set` in the same intent. */
      env: EnvPatch.optional()
    })
    .strict(),
  /** Warden only: a countdown everyone sees, or only the Warden (chosen now, for good). */
  "timer:start": z.object({ label: cleanText(1, 40), durationMs: z.number().int().min(1000).max(MAX_MS), visibility: Timer.shape.visibility }).strict(),
  /** Warden only: PAUSE (true) or RESUME (false). */
  "timer:pause": z.object({ timerId: Id, paused: z.boolean() }).strict(),
  /** Warden only: ±1:00, or any shift; what is left stays between 0:00 and 99:59. */
  "timer:extend": z.object({ timerId: Id, byMs: z.number().int().min(-MAX_MS).max(MAX_MS) }).strict(),
  /** Warden only. */
  "timer:stop": z.object({ timerId: Id }).strict(),
  /**
   * Warden only (ATM-04): the ship's readings (`zoneId` null) or a zone's, as a patch: only the readings named change.
   * A null clears one: unknown for the ship, back to the ship's for a zone (W-05-env's GLOBAL).
   */
  "env:set": EnvPatch
} as const;
export type AtmosphereIntentName = keyof typeof AtmosphereIntents;


/** Unchanged, no fact; `NO_SUCH_ZONE` for a zone the room doesn't have. */
function setEnv(s: TRoomState, { zoneId, env }: z.infer<typeof EnvPatch>): Fact[] {
  const zone = zoneId === null ? null : s.zones.find((z) => z.id === zoneId);
  if (zoneId !== null && !zone) throw new IntentError("NO_SUCH_ZONE");
  // A zone with no reading of its own: each one is the ship's.
  const before = zone ? zone.env ?? EMPTY_ENV : s.env;
  const next: TEnv = { ...before, ...env };
  return JSON.stringify(next) === JSON.stringify(before) ? [] : [{ t: "env:set", zoneId, env: next }];
}

const timerOf = (s: TRoomState, id: string) => {
  const t = s.timers.find((x) => x.id === id);
  if (!t) throw new IntentError("NO_SUCH_TIMER");
  return t;
};

/** What a countdown has left at `now`: a running one counts toward `endsAt`, a paused one holds still. */
export const remainingOf = (t: TTimer, now: number) => (t.state === "running" ? Math.max(0, t.endsAt - now) : t.remainingMs);

/** A pause, a resume and a shift are one fact: the state, and what is left from now. */
const updated = (t: TTimer, now: number, state: TTimer["state"], left: number): Fact[] => [
  { t: "timer:updated", timerId: t.id, state, endsAt: now + left, remainingMs: left }
];

export function runAtmosphereIntent(ctx: CharacterCtx, name: AtmosphereIntentName, raw: unknown): Fact[] {
  const s = ctx.state;
  switch (name) {
    case "event:broadcast": {
      const p = AtmosphereIntents[name].parse(raw);
      // Chosen crew are player seats in the room: the Warden's own console never takes an event.
      const target = p.target === "all" ? "all" : [...new Set(p.target)];
      if (target !== "all" && !target.every((id) => s.seats.some((x) => x.id === id && x.role === "player"))) throw new IntentError("NO_SUCH_SEAT");
      const { env, ...rest } = p;
      const event: TShipEvent = { id: ctx.newId(), ...rest, target, ts: ctx.now };
      // The readings land before the event, so a phone's telemetry already reads them when the takeover shows.
      return [...(env ? setEnv(s, env) : []), { t: "event:fired", event }];
    }
    case "timer:start": {
      const { label, durationMs, visibility } = AtmosphereIntents[name].parse(raw);
      // Every sync carries the timers whole, so a room runs a bounded number.
      if (s.timers.length >= CAP.timers) throw new IntentError("TOO_MANY_TIMERS");
      const timer: TTimer = { id: ctx.newId(), label, endsAt: ctx.now + durationMs, remainingMs: durationMs, durationMs, visibility, state: "running" };
      return [{ t: "timer:started", timer }];
    }
    case "timer:pause": {
      const { timerId, paused } = AtmosphereIntents[name].parse(raw);
      const t = timerOf(s, timerId);
      const state = paused ? "paused" : "running";
      return t.state === state ? [] : updated(t, ctx.now, state, remainingOf(t, ctx.now));
    }
    case "timer:extend": {
      const { timerId, byMs } = AtmosphereIntents[name].parse(raw);
      const t = timerOf(s, timerId);
      const left = remainingOf(t, ctx.now);
      const next = Math.min(MAX_MS, Math.max(0, left + byMs));
      return next === left ? [] : updated(t, ctx.now, t.state, next);
    }
    case "env:set":
      return setEnv(s, AtmosphereIntents[name].parse(raw));
    case "timer:stop": {
      const t = timerOf(s, AtmosphereIntents[name].parse(raw).timerId);
      // It names who saw it, so a stop reaches only those who had the countdown, live or in a sync.
      return [{ t: "timer:stopped", timerId: t.id, visibility: t.visibility }];
    }
  }
}
