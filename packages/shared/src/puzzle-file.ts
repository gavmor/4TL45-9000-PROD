import { z } from "zod";
import { LIMITS, MailAttachment, Puzzle, PuzzleClue, PuzzleOutcome, type TMailAttachment, type TPuzzle, type TRoomState, type TToken, type TZone } from "./entities.js";

// Sharing puzzles (issue #13, PUZ-11; Andrés 2026-11-21): a `.puzzle.json` holds puzzles as they travel between rooms.
// Ids mean nothing elsewhere, so every map link goes by name: the tokens a puzzle opens from, and the doors, zones and
// tokens its outcomes touch; on IMPORT each name joins the same name on that room's map, and a name it can't find is
// dropped and listed. A clue's picture travels inside the file as PNG data. The same shape is EXPORT ROOM's library and
// the content pack's examples.

const PUZ = LIMITS.puzzle;
const Name = z.string().min(1).max(60);
/** A clue's picture in a file: the PNG itself, as a data URL (2 MB at most, as an upload). */
const SharedImage = z
  .object({ name: MailAttachment.shape.name, alt: MailAttachment.shape.alt, data: z.string().regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/).max(Math.ceil((LIMITS.mail.fileBytes * 4) / 3) + 32) })
  .strict();
const SharedOutcome = PuzzleOutcome.extend({ doors: z.array(Name).max(8), zones: z.array(Name).max(8), tokens: z.array(Name).max(8) });
/** A puzzle as it travels: no id, names for its map links, and its clue picture as data (or as this room's upload). */
export const SharedPuzzle = Puzzle.omit({ id: true, clue: true, outcomes: true })
  .extend({
    clue: PuzzleClue.extend({ image: z.union([MailAttachment, SharedImage]).nullable() }).nullable().optional(),
    outcomes: z.object({ solved: SharedOutcome, failed: SharedOutcome }).strict().nullable().optional(),
    opensFrom: z.array(Name).max(PUZ.library).default([])
  })
  .strict();
export type TSharedPuzzle = z.infer<typeof SharedPuzzle>;
export type TSharedImage = z.infer<typeof SharedImage>;
export const PuzzleFile = z.object({ format: z.literal("4tl45-puzzles"), version: z.literal(1), puzzles: z.array(SharedPuzzle).min(1).max(PUZ.library) }).strict();
export type TPuzzleFile = z.infer<typeof PuzzleFile>;

/** Every token and zone the room knows (the deck in view and the shelved ones), to name a link by. */
function named(s: TRoomState) {
  const tokens = [...s.tokens, ...s.decks.flatMap((d) => d.tokens)];
  const zones = [...s.zones, ...s.decks.flatMap((d) => d.zones)];
  const label = (list: { id: string }[], name: (x: never) => string) => (ids: string[]) => ids.flatMap((id) => {
    const x = list.find((y) => y.id === id);
    return x ? [name(x as never)] : [];
  });
  return { tokens, token: label(tokens, (k: TToken) => k.label), zone: label(zones, (z: TZone) => z.name) };
}

/** A room's puzzle, ready to travel: its links by name; its picture as `picture` gives it (data), or left out. */
export function sharePuzzle(s: TRoomState, p: TPuzzle, picture: TSharedImage | null): TSharedPuzzle {
  const { id, clue, outcomes, ...rest } = p;
  const n = named(s);
  const out = (o: NonNullable<TPuzzle["outcomes"]>["solved"]) => ({ ...o, doors: n.token(o.doors), zones: n.zone(o.zones), tokens: n.token(o.tokens) });
  return {
    ...rest,
    clue: clue ? { ...clue, image: picture } : null,
    outcomes: outcomes ? { solved: out(outcomes.solved), failed: out(outcomes.failed) } : null,
    opensFrom: n.tokens.filter((k) => k.puzzleId === id).map((k) => k.label)
  };
}

/**
 * A shared puzzle back in this room: each name joined to the first of the same name on the map in view (case aside),
 * and the ones it can't find listed. `image`: the picture once uploaded to this room, or null. `decks`: the shelved
 * decks too, after the one in view, as IMPORT ROOM's own file named them (audit A07); a link may then be on a shelf.
 */
export function unsharePuzzle(s: TRoomState, p: TSharedPuzzle, image: TMailAttachment | null, decks = false) {
  const missing: string[] = [];
  const find = <T extends { id: string }>(list: T[], name: (x: T) => string) => (names: string[]) =>
    names.flatMap((want) => {
      const hit = list.find((x) => name(x).toLowerCase() === want.toLowerCase());
      if (!hit) missing.push(want);
      return hit ? [hit.id] : [];
    });
  const tokens = decks ? [...s.tokens, ...s.decks.flatMap((d) => d.tokens)] : s.tokens;
  const zones = decks ? [...s.zones, ...s.decks.flatMap((d) => d.zones)] : s.zones;
  const token = find(tokens, (k) => k.label);
  const door = find(tokens.filter((k) => k.door), (k) => k.label);
  const zone = find(zones, (z) => z.name);
  const { clue, outcomes, opensFrom, ...rest } = p;
  const out = (o: NonNullable<TSharedPuzzle["outcomes"]>["solved"]) => ({ ...o, doors: door(o.doors), zones: zone(o.zones), tokens: token(o.tokens) });
  const puzzle: Omit<TPuzzle, "id"> = {
    ...rest,
    clue: clue ? { ...clue, image } : null,
    outcomes: outcomes ? { solved: out(outcomes.solved), failed: out(outcomes.failed) } : null
  };
  // A puzzle opens only from what can have one: not crew, not an NPC (PUZ-05).
  const from = find(tokens.filter((k) => k.kind !== "crew" && k.kind !== "npc"), (k) => k.label)(opensFrom);
  return { puzzle, opensFrom: from, missing: [...new Set(missing)] };
}
