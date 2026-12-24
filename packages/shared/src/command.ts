import type { TCharacter, TRoomState } from "./entities.js";
import { WoundType } from "./entities.js";
import { isInPlay } from "./character-intents.js";
import { parseFormula } from "./rules/dice.js";

// ROL-08: the Warden's command line (PRD #67; OPS's WARDEN DICE field). A line starting with / is a command, read
// against the room: who by a word of their name or their seat's callsign, zones by the words of their name. Pure; the
// console runs what this returns (rolls, reveals and Stress at once; damage, panic and demands open their drawer).

export const COMMANDS = ["roll", "dmg", "panic", "demand", "stress", "reveal", "hide"] as const;
export type CommandName = (typeof COMMANDS)[number];
export const DEMAND_KEYS = ["strength", "speed", "intellect", "combat", "sanity", "fear", "body", "rest"] as const;
type Who = string[] | "all";
type Wound = (typeof WoundType.options)[number];

export type Command =
  | { t: "roll"; formula: string; hidden?: boolean }
  | { t: "dmg"; ids: string[]; amount?: number; formula?: string; type?: Wound }
  | { t: "panic"; ids: Who }
  | { t: "demand"; ids: Who; key?: (typeof DEMAND_KEYS)[number] }
  | { t: "stress"; ids: string[]; amount: number }
  | { t: "reveal"; zoneIds: string[]; revealed: boolean };
/** What went wrong, and the word it went wrong at. */
export type CommandError = { error: "UNKNOWN" | "MISSING" | "NO_ONE" | "TWO_MATCH" | "NO_ZONE" | "BAD_FORMULA" | "BAD_AMOUNT" | "BAD_TYPE" | "BAD_KEY" | "TOO_MANY"; word?: string };

/** A completion: the whole line it makes, what it offers, and its value (a command's name, an id, a key). */
export interface Suggestion {
  line: string;
  kind: "command" | "who" | "all" | "type" | "key" | "zone" | "visibility";
  value: string;
}

/** The crew a command can name: seated, made, and still alive (OPS's targets). */
const inPlay = (s: TRoomState) => {
  const seats = new Map(s.seats.filter((x) => x.role === "player").map((x) => [x.id, x.displayName]));
  return (s.characters as TCharacter[]).filter((c) => c.seatId && seats.has(c.seatId) && isInPlay(c)).map((c) => ({ c, callsign: seats.get(c.seatId!)! }));
};
const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);
/** The words a character answers to: each word of their name, and their callsign as one word. */
const answers = (x: { c: TCharacter; callsign: string }) => [...words(x.c.name), words(x.callsign).join("")];
/**
 * The word that names a character in a line: their last name, else their callsign, else another word of their name,
 * the first that no one else in play answers to (the last name when none is theirs alone).
 */
const tokenOf = (s: TRoomState, c: TCharacter) => {
  const crew = inPlay(s);
  const me = crew.find((x) => x.c.id === c.id)!;
  const own = [words(c.name).at(-1) ?? "", words(me.callsign).join(""), ...words(c.name)];
  return own.find((w) => crew.filter((x) => answers(x).includes(w)).length === 1) ?? own[0]!;
};
const named = (s: TRoomState, w: string) => {
  const all = inPlay(s).filter((x) => answers(x).some((a) => a.startsWith(w)));
  const exact = all.filter((x) => answers(x).includes(w));
  return exact.length === 1 ? exact : all;
};
const who = (s: TRoomState, w: string | undefined): Who | CommandError => {
  if (!w) return { error: "MISSING" };
  if (w === "all") return "all";
  const found = named(s, w);
  return found.length === 1 ? [found[0]!.c.id] : { error: found.length ? "TWO_MATCH" : "NO_ONE", word: w };
};
/** Zones whose name has each typed word, in order, as the start of one of its words; an exact name wins. */
const zonesNamed = (s: TRoomState, typed: string[]) => {
  const fits = (name: string) => {
    let i = 0;
    for (const w of words(name)) if (i < typed.length && w.startsWith(typed[i]!)) i++;
    return i === typed.length;
  };
  const exact = s.zones.filter((z) => words(z.name).join(" ") === typed.join(" "));
  return exact.length ? exact : s.zones.filter((z) => fits(z.name));
};
const isErr = (x: unknown): x is CommandError => typeof x === "object" && x !== null && "error" in x;

export function parseCommand(line: string, s: TRoomState): Command | CommandError {
  const [head, ...args] = words(line);
  const name = head?.replace(/^\//, "") as CommandName;
  switch (name) {
    case "roll": {
      const [formula, vis, extra] = args;
      if (!formula) return { error: "MISSING" };
      if (!parseFormula(formula)) return { error: "BAD_FORMULA", word: formula };
      if (extra || (vis && vis !== "hidden" && vis !== "open")) return { error: "TOO_MANY", word: extra ?? vis };
      return vis ? { t: "roll", formula, hidden: vis === "hidden" } : { t: "roll", formula };
    }
    case "dmg": {
      const ids = who(s, args[0]);
      if (isErr(ids)) return ids;
      const [, n, type, extra] = args;
      if (extra) return { error: "TOO_MANY", word: extra };
      if (type && !WoundType.options.includes(type as Wound)) return { error: "BAD_TYPE", word: type };
      const typed = type ? { type: type as Wound } : {};
      const all = ids === "all" ? inPlay(s).map((x) => x.c.id) : ids;
      // A type with no amount: /dmg hale gunshot.
      if (n && !type && WoundType.options.includes(n as Wound)) return { t: "dmg", ids: all, type: n as Wound };
      if (!n) return { t: "dmg", ids: all, ...typed };
      if (/^\d{1,3}$/.test(n)) return { t: "dmg", ids: all, amount: Number(n), ...typed };
      return parseFormula(n) ? { t: "dmg", ids: all, formula: n, ...typed } : { error: "BAD_AMOUNT", word: n };
    }
    case "panic": {
      const ids = who(s, args[0]);
      if (args[1]) return { error: "TOO_MANY", word: args[1] };
      return isErr(ids) ? ids : { t: "panic", ids };
    }
    case "demand": {
      const ids = who(s, args[0]);
      if (isErr(ids)) return ids;
      const [, key, extra] = args;
      if (extra) return { error: "TOO_MANY", word: extra };
      if (!key) return { t: "demand", ids };
      return DEMAND_KEYS.includes(key as never) ? { t: "demand", ids, key: key as (typeof DEMAND_KEYS)[number] } : { error: "BAD_KEY", word: key };
    }
    case "stress": {
      const ids = who(s, args[0]);
      if (isErr(ids)) return ids;
      const [, n, extra] = args;
      if (extra) return { error: "TOO_MANY", word: extra };
      if (!n) return { error: "MISSING" };
      const amount = /^[+-]?\d{1,2}$/.test(n) ? Number(n) : NaN;
      if (!amount || Math.abs(amount) > 20) return { error: "BAD_AMOUNT", word: n };
      return { t: "stress", ids: ids === "all" ? inPlay(s).map((x) => x.c.id) : ids, amount };
    }
    case "reveal":
    case "hide": {
      if (!args.length) return { error: "MISSING" };
      const zones = args.join(" ") === "all" ? s.zones : zonesNamed(s, args);
      return zones.length ? { t: "reveal", zoneIds: zones.map((z) => z.id), revealed: name === "reveal" } : { error: "NO_ZONE", word: args.join(" ") };
    }
    default:
      return { error: "UNKNOWN", word: head };
  }
}

/** What the word being typed can become, as whole lines; the commands themselves while the first word is typed. */
export function suggest(line: string, s: TRoomState): Suggestion[] {
  if (!line.startsWith("/")) return [];
  const parts = line.slice(1).split(" ");
  const typing = (parts.at(-1) ?? "").toLowerCase();
  const before = "/" + parts.slice(0, -1).join(" ") + (parts.length > 1 ? " " : "");
  const of = (kind: Suggestion["kind"], values: readonly string[], text: (v: string) => string = (v) => v) =>
    values.filter((v) => text(v).toLowerCase().startsWith(typing)).map((value) => ({ line: `${before}${text(value)} `, kind, value }));
  if (parts.length === 1) return of("command", COMMANDS).map((x) => ({ ...x, line: `/${x.value} ` }));
  const [name, ...args] = parts.map((p) => p.toLowerCase()) as [CommandName, ...string[]];
  const at = args.length - 1;
  const people = () => [
    ...of("all", ["all"]),
    ...inPlay(s)
      .filter(({ c, callsign }) => [...words(c.name), words(callsign).join("")].some((w) => w.startsWith(typing)))
      .map(({ c }) => ({ line: `${before}${tokenOf(s, c)} `, kind: "who" as const, value: c.id }))
  ];
  switch (name) {
    case "roll":
      return at === 1 ? of("visibility", ["hidden", "open"]) : [];
    case "dmg":
      return at === 0 ? people() : at === 2 ? of("type", WoundType.options) : [];
    case "panic":
      return at === 0 ? people() : [];
    case "demand":
      return at === 0 ? people() : at === 1 ? of("key", DEMAND_KEYS) : [];
    case "stress":
      return at === 0 ? people() : [];
    case "reveal":
    case "hide": {
      // The zone's whole name completes the line: the words typed so far pick it.
      const typed = words(args.join(" "));
      const start = "/" + name + " ";
      const zones = typed.length ? zonesNamed(s, typed) : s.zones;
      return [
        ...("all".startsWith(args.join(" ").toLowerCase()) ? [{ line: `${start}all `, kind: "all" as const, value: "all" }] : []),
        ...zones.filter((z) => z.revealed !== (name === "reveal")).map((z) => ({ line: `${start}${z.name.toLowerCase()} `, kind: "zone" as const, value: z.id }))
      ];
    }
    default:
      return [];
  }
}
