import { z } from "zod";
import { cleanText, Id, type TRoomState } from "./entities.js";
import { CAP, type Fact, type TRestoredParts } from "./facts.js";
import { momentOf, stateAt } from "./replay.js";
import type { CharacterCtx } from "./character-intents.js";
import { IntentError } from "./intent-error.js";

// REP-05 (issue #2, PRD #65): save points. Rooms already live in the database under their Warden; a save point names
// a place in the room's own log (a fact, no new table), and RESTORE brings the table back to it between sessions
// (REP-03's `state:restored`), asked first on the console. REP-03's RESUME FROM HERE restores the same way from a
// moment of an ended session, W-09's replay cursor. All of them are the Warden's.

const SaveName = cleanText(1, 40);

export const SaveIntents = {
  /** SAVE STATE: the room as it stands now, named. */
  "save:mark": z.object({ name: SaveName }).strict(),
  "save:delete": z.object({ saveId: Id }).strict(),
  /** Never while a session is live (ALREADY_LIVE): START SESSION follows a restore. A save, or an event of an ended
   * session (REP-03). */
  "save:restore": z.union([z.object({ saveId: Id }).strict(), z.object({ seq: z.number().int().positive() }).strict()])
} as const;
export type SaveIntentName = keyof typeof SaveIntents;

/**
 * The table as it was at the save, on today's seats (OQ-37): a character keeps its seat only if that seat is still
 * here, each seat takes back the character it had then (or none), and a channel keeps only members still seated.
 * Characters made after the save are gone with it.
 */
export function restored(now: TRoomState, then: TRoomState): TRestoredParts {
  const seated = new Set(now.seats.map((x) => x.id));
  const characters = then.characters.map((c) => (c.seatId && !seated.has(c.seatId) ? { ...c, seatId: null } : c));
  const seats = now.seats.map((x) => {
    const had = then.seats.find((y) => y.id === x.id)?.characterId ?? null;
    return { ...x, characterId: characters.some((c) => c.id === had && c.seatId === x.id) ? had : null };
  });
  const channels = then.channels.map((c) => ({ ...c, memberIds: c.memberIds.filter((id) => seated.has(id)) }));
  const { deathSaves, prompts, map, zones, tokens, env, encounter, decks } = then;
  // Today's messages, kept: carried so each player's view of them follows the restored channels. MAP-10's decks as then.
  return { seats, characters, deathSaves, prompts, map, zones, tokens, env, channels, encounter, messages: now.messages, decks };
}

export function runSaveIntent(ctx: CharacterCtx, name: SaveIntentName, raw: unknown): Fact[] {
  const s = ctx.state;
  switch (name) {
    case "save:mark": {
      const { name: label } = SaveIntents[name].parse(raw);
      if (s.saves.length >= CAP.saves) throw new IntentError("TOO_MANY_SAVES");
      return [{ t: "save:marked", save: { id: ctx.newId(), name: label, at: ctx.now, session: s.room.session } }];
    }
    case "save:delete": {
      const { saveId } = SaveIntents[name].parse(raw);
      if (!s.saves.some((x) => x.id === saveId)) throw new IntentError("NO_SUCH_SAVE");
      return [{ t: "save:removed", saveId }];
    }
    case "save:restore": {
      const point = SaveIntents[name].parse(raw);
      if (s.room.status === "live") throw new IntentError("ALREADY_LIVE");
      // An unknown save is refused before the log is read: the read is the whole log (deep review R-004).
      if ("saveId" in point && !s.saves.some((x) => x.id === point.saveId)) throw new IntentError("NO_SUCH_SAVE");
      const log = ctx.log?.() ?? [];
      if ("seq" in point) {
        const m = momentOf(log, point.seq);
        if (!m) throw new IntentError("NO_SUCH_MOMENT");
        return [{ t: "state:restored", saveId: "", from: { session: m.session, at: m.at }, parts: restored(s, m.state) }];
      }
      const { saveId } = point;
      // The room as it stood at the save: its log replayed up to the save's own fact.
      const at = log.find((e) => e.fact.t === "save:marked" && e.fact.save.id === saveId);
      if (!at) throw new IntentError("NO_SUCH_SAVE");
      return [{ t: "state:restored", saveId, parts: restored(s, stateAt(log, at.seq)) }];
    }
  }
}
