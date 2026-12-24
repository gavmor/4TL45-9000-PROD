import { z } from "zod";
import { cleanText, Coord, Id, lockable, Token, type TRoomState, type TToken } from "./entities.js";
import { CAP, type Fact } from "./facts.js";
import type { CharacterCtx } from "./character-intents.js";
import { IntentError } from "./intent-error.js";
import { insidePolygon } from "./visibility.js";

// Tokens on the deckplan (PRD §8.6, MAP-06): crew, NPCs, monsters and props, placed, changed, locked, hidden and removed
// by the Warden. The Warden moves any; a player moves their own character's token while it is unlocked. A hidden one is
// the Warden's alone (visibility.ts), and a player's move of one they can't see is a token that doesn't exist.

const Label = cleanText(1, 24);
/** The fallback when no icon is set: two characters at most (W-05's field). */
const Glyph = cleanText(0, 2);
/** An icon from the approved library (ICONS-01) by its id, such as map.token_monster or env.o2. */
const IconId = z.string().max(40).regex(/^[a-z]+\.[a-z0-9_]+$/);
const Fields = { kind: Token.shape.kind, label: Label, glyph: Glyph, icon: IconId.nullable(), characterId: Id.nullable(), rot: Token.shape.rot, door: Token.shape.door, blind: Token.shape.blind, puzzleId: Token.shape.puzzleId };

/**
 * MAP-14: a prop as a map file carries it (MAP-12): what it shows and where it stands, nothing of a table's play
 * (a character, a lock). Crew, NPC and monster tokens stay out of the file. A door names the zone behind it by its
 * place in the file's zones (MAP-15), since an import gives every zone a new id.
 */
export const ObjectShape = z
  .object({
    label: Label,
    glyph: Glyph.default(""),
    icon: IconId.nullable().default(null),
    x: Coord,
    y: Coord,
    rot: Token.shape.rot,
    hidden: z.boolean().default(false),
    door: z.object({ state: z.enum(["open", "closed", "locked"]), zone: z.number().int().min(0).nullable() }).strict().optional()
  })
  .strict();

/** MAP-15: the zone behind a door must be one of the room's; an OPEN door reveals it in the same intent, if still hidden. */
export function behind(s: TRoomState, door: TToken["door"], at: number): Fact[] {
  if (!door?.zoneId) return [];
  const zone = s.zones.find((z) => z.id === door.zoneId);
  if (!zone) throw new IntentError("NO_SUCH_ZONE");
  return door.state === "open" && !zone.revealed ? [{ t: "zones:revealed", zoneIds: [zone.id], revealed: true, at }] : [];
}

/**
 * Issue #11: a crew token the players see, and that can see (not NO VISION), reveals the hidden zones it stands in, as
 * it is after the intent. A zone stays revealed when it leaves. `then` is what the intent already reveals (a door).
 */
function sight(s: TRoomState, k: TToken, then: Fact[], at: number): Fact[] {
  if (k.kind !== "crew" || k.hidden || k.blind) return [];
  const done = new Set(then.flatMap((f) => (f.t === "zones:revealed" ? f.zoneIds : [])));
  const zoneIds = s.zones.filter((z) => z.mapId === k.mapId && !z.revealed && !done.has(z.id) && insidePolygon(k, z.polygon)).map((z) => z.id);
  return zoneIds.length ? [{ t: "zones:revealed", zoneIds, revealed: true, at }] : [];
}

export const TokenIntents = {
  /** Warden only (WARDEN_ONLY in intents.ts): a token on the deckplan, hidden if the table mustn't know yet. */
  "token:place": z.object({ ...Fields, glyph: Glyph.default(""), icon: IconId.nullable().default(null), characterId: Id.nullable().default(null), x: Coord, y: Coord, hidden: z.boolean().default(false) }).strict(),
  /** Warden only: what a token is and shows. */
  "token:update": z.object(Fields).partial().extend({ tokenId: Id }).strict(),
  /** Warden only. */
  "token:remove": z.object({ tokenId: Id }).strict(),
  /** Warden only: one token, or all the crew's at once (LOCK ALL CREW), in one intent. */
  "token:lock": z.object({ tokenIds: z.array(Id).min(1).max(CAP.tokens), locked: z.boolean() }).strict(),
  /** Warden only: hidden from the players, or shown to them. */
  "token:hide": z.object({ tokenId: Id, hidden: z.boolean() }).strict(),
  /** The Warden moves any token; a player their own character's, unlocked. Points are the deckplan's pixels. */
  "token:move": z.object({ tokenId: Id, x: Coord, y: Coord }).strict()
} as const;
export type TokenIntentName = keyof typeof TokenIntents;

const tokenOf = (s: TRoomState, id: string) => {
  const k = s.tokens.find((x) => x.id === id);
  if (!k) throw new IntentError("NO_SUCH_TOKEN");
  return k;
};

/** A point a token can stand on: on the deckplan. */
function onMap(s: TRoomState, x: number, y: number) {
  if (!s.map) throw new IntentError("NO_MAP");
  if (x < 0 || y < 0 || x > s.map.width || y > s.map.height) throw new IntentError("OUT_OF_MAP");
  return s.map;
}

const character = (s: TRoomState, id: string | null | undefined) => {
  if (id && !s.characters.some((c) => c.id === id)) throw new IntentError("NO_SUCH_CHARACTER");
};
/** PUZ-05: a token, not crew or an NPC, opens onto one of the room's puzzles. */
const linkable = (s: TRoomState, kind: TToken["kind"], puzzleId: string | null | undefined) => {
  if (puzzleId && (!lockable(kind) || !s.puzzles.some((p) => p.id === puzzleId))) throw new IntentError("NO_SUCH_PUZZLE");
};

export function runTokenIntent(ctx: CharacterCtx, name: TokenIntentName, raw: unknown): Fact[] {
  const s = ctx.state;
  switch (name) {
    case "token:place": {
      const p = TokenIntents[name].parse(raw);
      const map = onMap(s, p.x, p.y);
      character(s, p.characterId);
      linkable(s, p.kind, p.puzzleId);
      // Every sync carries the tokens whole, so a deckplan holds a bounded number.
      if (s.tokens.length >= CAP.tokens) throw new IntentError("TOO_MANY_TOKENS");
      const token: TToken = { id: ctx.newId(), mapId: map.id, ...p, locked: false };
      const opens = behind(s, p.door, ctx.now);
      return [{ t: "token:placed", token }, ...opens, ...sight(s, token, opens, ctx.now)];
    }
    case "token:update": {
      const { tokenId, ...asked } = TokenIntents[name].parse(raw);
      const k = tokenOf(s, tokenId);
      character(s, asked.characterId);
      linkable(s, asked.kind ?? k.kind, asked.puzzleId === undefined && asked.kind ? k.puzzleId : asked.puzzleId);
      const opens = behind(s, asked.door, ctx.now);
      // Only what changes: a save of the same fields logs nothing (and an open door saved again reveals nothing).
      const patch = Object.fromEntries(Object.entries(asked).filter(([key, v]) => v !== undefined && JSON.stringify(v) !== JSON.stringify(k[key as keyof TToken])));
      if (!Object.keys(patch).length) return [];
      return [{ t: "token:updated", tokenId, patch: patch as Extract<Fact, { t: "token:updated" }>["patch"] }, ...opens, ...sight(s, { ...k, ...patch }, opens, ctx.now)];
    }
    case "token:remove": {
      const { tokenId } = TokenIntents[name].parse(raw);
      tokenOf(s, tokenId);
      return [{ t: "token:removed", tokenId }];
    }
    case "token:lock": {
      const { tokenIds, locked } = TokenIntents[name].parse(raw);
      const asked = new Set(tokenIds);
      for (const id of asked) tokenOf(s, id);
      return s.tokens.filter((k) => asked.has(k.id) && k.locked !== locked).map((k): Fact => ({ t: "token:locked", tokenId: k.id, locked }));
    }
    case "token:hide": {
      const { tokenId, hidden } = TokenIntents[name].parse(raw);
      const k = tokenOf(s, tokenId);
      return k.hidden === hidden ? [] : [{ t: "token:hidden", tokenId, hidden }, ...sight(s, { ...k, hidden }, [], ctx.now)];
    }
    case "token:move": {
      const { tokenId, x, y } = TokenIntents[name].parse(raw);
      const k = tokenOf(s, tokenId);
      // A player never learns of a token they can't see: hidden is the same as gone.
      if (ctx.role !== "warden" && k.hidden) throw new IntentError("NO_SUCH_TOKEN");
      if (ctx.role !== "warden") {
        const own = s.characters.some((c) => c.id === k.characterId && c.seatId === ctx.seatId);
        if (!own) throw new IntentError("FORBIDDEN");
        if (k.locked) throw new IntentError("LOCKED");
      }
      onMap(s, x, y);
      return k.x === x && k.y === y ? [] : [{ t: "token:moved", tokenId, x, y }, ...sight(s, { ...k, x, y }, [], ctx.now)];
    }
  }
}
