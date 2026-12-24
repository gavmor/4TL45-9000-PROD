import { z } from "zod";
import { cleanText, Id, LIMITS } from "./entities.js";
import { CAP, type Fact } from "./facts.js";
import type { CharacterCtx } from "./character-intents.js";
import { IntentError } from "./intent-error.js";

// Safety tools (PRD §8.10, SAF-01…05). A signal, a suggestion and a check-in answer carry no sender: nothing in their
// facts names a seat, and the gateway stores them with actor = null (ANONYMOUS in intents.ts). Rate limits and the
// one-answer-per-check-in rule live in the gateway's memory, never in the log.

const Line = cleanText(1, LIMITS.safetyList.chars);

export const SafetyIntents = {
  /** SAF-01: X-CARD (skip this content) or PAUSE (I need a break), with an optional short note. The 3 s undo is the client's. */
  "safety:signal": z.object({ kind: z.enum(["x", "pause"]), note: cleanText(0, 140).default("") }).strict(),
  /** Warden only. SAF-02: the acknowledgement the table sees as a ticker (CONTENT SKIPPED / TAKING A BREAK). */
  "safety:ack": z.object({ signalId: Id, ack: z.enum(["skipped", "break"]) }).strict(),
  /** Warden only. SAF-03: the room's lines and veils, which everyone reads. */
  "safety:lists": z.object({ lines: z.array(Line).max(LIMITS.safetyList.entries), veils: z.array(Line).max(LIMITS.safetyList.entries) }).strict(),
  /** SAF-03: a player suggests a line or a veil, anonymously; only the Warden sees it, and it waits until resolved. */
  "safety:suggest": z.object({ kind: z.enum(["line", "veil"]), text: Line }).strict(),
  /** Warden only. SAF-03: DISMISS a waiting suggestion, for every console. (ACCEPT is saving its text into the lists.) */
  "safety:dismiss": z.object({ suggestionId: Id }).strict(),
  /** Warden only. SAF-04: open a CHECK-IN (a new one replaces any open one), or close it. */
  "safety:checkin": z.object({ open: z.boolean() }).strict(),
  /** SAF-04: a player's answer, counted into the tally the Warden sees. One per seat (the gateway keeps that in memory). */
  "safety:reply": z.object({ checkinId: Id, level: z.enum(["green", "amber", "red"]) }).strict()
} as const;
export type SafetyIntentName = keyof typeof SafetyIntents;

export function runSafetyIntent(ctx: CharacterCtx, name: SafetyIntentName, raw: unknown): Fact[] {
  const s = ctx.state;
  switch (name) {
    case "safety:signal": {
      if (ctx.role !== "player") throw new IntentError("FORBIDDEN");
      const p = SafetyIntents[name].parse(raw);
      // Waiting signals are never dropped, so their number is bounded here; the ones already waiting stay in view.
      if (s.safety.signals.filter((x) => x.ack === null).length >= CAP.signals) throw new IntentError("QUEUE_FULL");
      return [{ t: "safety:signal", signal: { id: ctx.newId(), kind: p.kind, note: p.note, ts: ctx.now, ack: null } }];
    }
    case "safety:ack": {
      const p = SafetyIntents[name].parse(raw);
      const signal = s.safety.signals.find((x) => x.id === p.signalId);
      if (!signal) throw new IntentError("NO_SUCH_SIGNAL");
      if (signal.ack !== null) throw new IntentError("ALREADY_ACKED");
      return [{ t: "safety:ack", signalId: signal.id, ack: p.ack }];
    }
    case "safety:lists": {
      const p = SafetyIntents[name].parse(raw);
      return [{ t: "safety:lists", lines: p.lines, veils: p.veils }];
    }
    case "safety:suggest": {
      if (ctx.role !== "player") throw new IntentError("FORBIDDEN");
      const p = SafetyIntents[name].parse(raw);
      // Already in its list, which every player reads: nothing to queue. Queued, it would wait unseen (the console lists
      // only suggestions its lists don't hold yet) and keep one of the 50 places.
      if ((p.kind === "line" ? s.safety.lines : s.safety.veils).includes(p.text)) return [];
      // A queue the Warden clears (decided 2026-10-06): a waiting suggestion is never dropped, so past 50 a new one is
      // refused, as a signal is.
      if (s.safety.suggestions.length >= CAP.suggestions) throw new IntentError("QUEUE_FULL");
      return [{ t: "safety:suggested", suggestion: { id: ctx.newId(), kind: p.kind, text: p.text, ts: ctx.now } }];
    }
    case "safety:dismiss": {
      const p = SafetyIntents[name].parse(raw);
      if (!s.safety.suggestions.some((x) => x.id === p.suggestionId)) throw new IntentError("NO_SUCH_SUGGESTION");
      return [{ t: "safety:dismissed", suggestionId: p.suggestionId }];
    }
    case "safety:checkin": {
      const p = SafetyIntents[name].parse(raw);
      if (!p.open && !s.safety.checkin) throw new IntentError("NO_CHECKIN");
      return [{ t: "safety:checkin", checkin: p.open ? { id: ctx.newId(), ts: ctx.now } : null }];
    }
    case "safety:reply": {
      if (ctx.role !== "player") throw new IntentError("FORBIDDEN");
      const p = SafetyIntents[name].parse(raw);
      if (s.safety.checkin?.id !== p.checkinId) throw new IntentError("NO_CHECKIN");
      return [{ t: "safety:tally", checkinId: p.checkinId, level: p.level }];
    }
  }
}
