import { z } from "zod";
import { Character, cleanText, LIMITS, Room, type TRoomState } from "./entities.js";
import { CAP, FIRST_NOTE, type Fact, reduce } from "./facts.js";
import { stripControl } from "./factories.js";
import { IntentError } from "./intent-error.js";
import { type IntentName, runIntent } from "./intents.js";
import { MapFile } from "./map-intents.js";
import { SharedPuzzle, unsharePuzzle } from "./puzzle-file.js";

// REP-06 (issue #2, PRD #65): a room as one file. EXPORT ROOM (W-02) writes its characters, its map as MAP-12's file
// (objects included), its shelved decks the same way (MAP-10), its notes, its channels (OQ-37) and its puzzles (PUZ-11,
// their map links by name, puzzle-file.ts); never the log,
// seats, messages or uploads. IMPORT ROOM (W-01)
// makes a new room in the lobby from it, which players join afresh: the deckplan's image goes first, by MAP-01's upload
// in the browser, then `POST /api/rooms/:id/import` applies the rest in one write.


/** A deckplan's setup, once its image is uploaded. */
export const Setup = MapFile.pick({ pxPerCell: true, metersPerCell: true, bands: true, zones: true, objects: true });
export type TSetup = z.infer<typeof Setup>;

/** Facts staged as the Warden's own intents make them, each checked against the state the ones before it left. */
function stage(s: TRoomState, newId: () => string, now: number) {
  let state = s;
  const out: Fact[] = [];
  const add = (facts: Fact[]) => {
    for (const fact of facts) {
      state = reduce(state, { seq: 0, ts: now, actorId: null, fact });
      out.push(fact);
    }
  };
  const run = (name: IntentName, payload: unknown) => add(runIntent({ state, seatId: "", role: "warden", rng: () => 0, newId, now, pack: null }, name, payload));
  const setUp = ({ pxPerCell, metersPerCell, bands, zones, objects }: TSetup, force?: true) => {
    run("map:grid", { pxPerCell, metersPerCell, force });
    run("map:bands", { ...bands, force });
    if (zones.length || objects?.length) run("zones:import", { zones, objects, force });
  };
  return { out, add, run, setUp, state: () => state };
}

/**
 * A new deck's commit as one write (MAP-12, audit A01): with `add`, the deck in view goes to the shelf first; then
 * `publish` (its `map:set`), then an imported map's setup, then `shelve` sends it to the shelf (IMPORT ROOM's decks).
 * A refused step throws before anything is stored, so the table keeps the deck it had.
 */
export function deckFacts(s: TRoomState, publish: Fact, o: { add?: boolean; setup?: TSetup; shelve?: boolean; force?: boolean }, newId: () => string, now: number): Fact[] {
  const st = stage(s, newId, now);
  if (o.add && s.map) st.run("deck:shelve", null);
  st.add([publish]);
  if (o.setup) st.setUp(o.setup, o.force || undefined);
  if (o.shelve) st.run("deck:shelve", null);
  return st.out;
}

/**
 * What the server applies to a new room. A channel comes with no members: its seats aren't in the new room. `decks`:
 * the shelved decks' setups, in the order their images were uploaded and shelved.
 */
export const RoomImport = z
  .object({
    // As many as the room holds (no cap on its roster): the request's 8 MB bounds them (rooms-api.ts, audit A06).
    characters: z.array(Character),
    notes: z.array(z.object({ name: cleanText(0, LIMITS.note.name), text: z.string().max(LIMITS.note.text).transform(stripControl) }).strict()).max(CAP.notes),
    channels: z.array(z.object({ name: cleanText(1, 40), open: z.boolean() }).strict()).max(CAP.channels),
    map: Setup.nullable(),
    decks: z.array(Setup).max(CAP.decks).default([]),
    /** PUZ-11: the library; a clue's picture already uploaded to the new room (the browser's), else it is left out. */
    puzzles: z.array(SharedPuzzle).max(LIMITS.puzzle.library).default([])
  })
  .strict();
export type TRoomImport = z.infer<typeof RoomImport>;

/** The file itself: the room's name and mode, and its map whole (the image with it). Not strict, as a map file (PRD #84). */
export const RoomFile = z
  .object({ format: z.literal("4tl45-room"), version: z.literal(1), name: cleanText(1, 60), mode: Room.shape.mode, ...RoomImport.shape, map: MapFile.nullable(), decks: z.array(MapFile).max(CAP.decks).default([]) });
export type TRoomFile = z.infer<typeof RoomFile>;

/**
 * The facts an import makes, as the Warden's own intents would: the grid, bands, zones and objects through them (their
 * checks included; the deckplan must be there), then the characters (new ids, on no seat), the notes and the channels.
 * `missing` collects the puzzles' map links found on no deck, for the Warden's notice (PUZ-11).
 */
export function roomImportFacts(s: TRoomState, file: TRoomImport, newId: () => string, now: number, missing: string[] = []): Fact[] {
  const { out, add, run, setUp, state } = stage(s, newId, now);
  if (file.decks.length) {
    // Each shelved deck takes its turn as the active one, then the room's own comes back (or none does).
    const shelved = s.decks.map((d) => d.map.id);
    const own = s.map?.id;
    if (shelved.length !== file.decks.length) throw new IntentError("NO_MAP");
    file.decks.forEach((deck, i) => {
      run("deck:switch", { deckId: shelved[i] });
      setUp(deck);
    });
    run(own ? "deck:switch" : "deck:shelve", own ? { deckId: own } : null);
  }
  if (file.map) {
    if (!state().map) throw new IntentError("NO_MAP");
    setUp(file.map);
  }
  add(file.characters.map((c): Fact => ({ t: "character:created", character: { ...c, id: newId(), seatId: null, traumaUsedInSession: null } })));
  file.notes.forEach((n, i) => {
    const noteId = i ? newId() : FIRST_NOTE;
    add([...(n.name || i ? [{ t: "note:named", noteId, name: n.name } as Fact] : []), { t: "notes:set", notes: n.text, noteId }]);
  });
  add(file.channels.map((c): Fact => ({ t: "channel:upserted", channel: { id: newId(), name: c.name, memberIds: [], open: c.open } })));
  // The puzzles last, once every deck's objects are there for their links to find by name (audit A07): a prop on a
  // shelved deck is linked on that deck. Then each deck takes its turn again, in the shelf's order, and the deck in
  // view comes back (or none does): a switch puts the deck it leaves at the shelf's end, so this keeps the order.
  const inView = state().map?.id;
  const order = state().decks.map((d) => d.map.id);
  for (const p of file.puzzles) {
    const image = p.clue?.image && "url" in p.clue.image ? p.clue.image : null;
    const back = unsharePuzzle(state(), p, image, true);
    missing.push(...back.missing);
    const before = out.length;
    run("puzzle:save", back.puzzle);
    const saved = out.slice(before).find((f) => f.t === "puzzle:saved");
    if (saved?.t !== "puzzle:saved") continue;
    for (const tokenId of back.opensFrom) {
      const deck = state().tokens.some((k) => k.id === tokenId) ? null : state().decks.find((d) => d.tokens.some((k) => k.id === tokenId));
      if (deck) run("deck:switch", { deckId: deck.map.id });
      run("token:update", { tokenId, puzzleId: saved.puzzle.id });
    }
    if (state().map?.id !== inView) run(inView ? "deck:switch" : "deck:shelve", inView ? { deckId: inView } : null);
  }
  if (state().decks.some((d, i) => d.map.id !== order[i])) {
    for (const deckId of order) run("deck:switch", { deckId });
    run(inView ? "deck:switch" : "deck:shelve", inView ? { deckId: inView } : null);
  }
  return out;
}
