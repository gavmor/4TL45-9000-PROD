import { describe, expect, it } from "vitest";
import { parseCommand, suggest } from "../src/command.js";
import type { Fact } from "../src/facts.js";
import { apply, baseState, character, zone } from "./fixtures.js";

// ROL-08: the Warden's command line, read against the room.

const s = baseState([
  { t: "seat:joined", seat: { id: "p3", displayName: "MOTH", role: "player", connected: true, characterId: null } },
  { t: "character:created", character: { ...character("c3", null), name: "Deshawn Hale" } },
  { t: "character:assigned", characterId: "c3", seatId: "p3" },
  { t: "character:created", character: { ...character("c4", null), name: "Unseated Roster" } },
  { t: "zone:upserted", zone: { ...zone("z1", 0, 0), name: "CARGO HOLD" } },
  { t: "zone:upserted", zone: { ...zone("z2", 50, 0), name: "CARGO BAY 2" } },
  { t: "zone:upserted", zone: { ...zone("z3", 100, 0, true), name: "BRIDGE" } }
] as Fact[]);

describe("the Warden's command line (ROL-08)", () => {
  it("/roll: a formula, hidden or open", () => {
    expect(parseCommand("/roll 2d10 hidden", s)).toEqual({ t: "roll", formula: "2d10", hidden: true });
    expect(parseCommand("/ROLL d100 open", s)).toEqual({ t: "roll", formula: "d100", hidden: false });
    expect(parseCommand("/roll 1d5x10", s)).toEqual({ t: "roll", formula: "1d5x10" });
    expect(parseCommand("/roll", s)).toEqual({ error: "MISSING" });
    expect(parseCommand("/roll banana", s)).toEqual({ error: "BAD_FORMULA", word: "banana" });
    expect(parseCommand("/roll 2d10 loud", s)).toEqual({ error: "TOO_MANY", word: "loud" });
  });

  it("/dmg: who by a word of their name or callsign, an amount or a formula, a wound type", () => {
    expect(parseCommand("/dmg hale 7 gunshot", s)).toEqual({ t: "dmg", ids: ["c3"], amount: 7, type: "gunshot" });
    expect(parseCommand("/dmg moth 1d10", s)).toEqual({ t: "dmg", ids: ["c3"], formula: "1d10" });
    expect(parseCommand("/dmg hale gunshot", s)).toEqual({ t: "dmg", ids: ["c3"], type: "gunshot" });
    expect(parseCommand("/dmg hale", s)).toEqual({ t: "dmg", ids: ["c3"] });
    expect(parseCommand("/dmg all 2", s)).toEqual({ t: "dmg", ids: ["c1", "c2", "c3"], amount: 2 });
    expect(parseCommand("/dmg crew 3", s)).toEqual({ error: "TWO_MATCH", word: "crew" });
    expect(parseCommand("/dmg c1 3", s)).toEqual({ t: "dmg", ids: ["c1"], amount: 3 });
    expect(parseCommand("/dmg zed 3", s)).toEqual({ error: "NO_ONE", word: "zed" });
    expect(parseCommand("/dmg roster 3", s)).toEqual({ error: "NO_ONE", word: "roster" });
    expect(parseCommand("/dmg hale 3 laser", s)).toEqual({ error: "BAD_TYPE", word: "laser" });
    expect(parseCommand("/dmg hale lots", s)).toEqual({ error: "BAD_AMOUNT", word: "lots" });
    expect(parseCommand("/dmg", s)).toEqual({ error: "MISSING" });
  });

  it("only the crew in play: the dead and the unseated are never named", () => {
    const dead = apply(s, { t: "character:status", characterId: "c3", status: "dead" });
    expect(parseCommand("/panic hale", dead)).toEqual({ error: "NO_ONE", word: "hale" });
    expect(suggest("/panic ", dead).map((x) => x.value)).toEqual(["all", "c1", "c2"]);
  });

  it("/panic, /demand and /stress", () => {
    expect(parseCommand("/panic all", s)).toEqual({ t: "panic", ids: "all" });
    expect(parseCommand("/panic hale", s)).toEqual({ t: "panic", ids: ["c3"] });
    expect(parseCommand("/demand all fear", s)).toEqual({ t: "demand", ids: "all", key: "fear" });
    expect(parseCommand("/demand hale", s)).toEqual({ t: "demand", ids: ["c3"] });
    expect(parseCommand("/demand hale luck", s)).toEqual({ error: "BAD_KEY", word: "luck" });
    expect(parseCommand("/stress hale +2", s)).toEqual({ t: "stress", ids: ["c3"], amount: 2 });
    expect(parseCommand("/stress all -1", s)).toEqual({ t: "stress", ids: ["c1", "c2", "c3"], amount: -1 });
    expect(parseCommand("/stress hale 0", s)).toEqual({ error: "BAD_AMOUNT", word: "0" });
    expect(parseCommand("/stress hale 21", s)).toEqual({ error: "BAD_AMOUNT", word: "21" });
    expect(parseCommand("/stress hale", s)).toEqual({ error: "MISSING" });
  });

  it("/reveal and /hide: zones by the words of their name, an exact name winning, or all", () => {
    expect(parseCommand("/reveal cargo", s)).toEqual({ t: "reveal", zoneIds: ["z1", "z2"], revealed: true });
    expect(parseCommand("/reveal cargo 2", s)).toEqual({ t: "reveal", zoneIds: ["z2"], revealed: true });
    expect(parseCommand("/reveal cargo hold", s)).toEqual({ t: "reveal", zoneIds: ["z1"], revealed: true });
    expect(parseCommand("/reveal all", s)).toEqual({ t: "reveal", zoneIds: ["z1", "z2", "z3"], revealed: true });
    expect(parseCommand("/hide bridge", s)).toEqual({ t: "reveal", zoneIds: ["z3"], revealed: false });
    expect(parseCommand("/reveal engine", s)).toEqual({ error: "NO_ZONE", word: "engine" });
    expect(parseCommand("/fly home", s)).toEqual({ error: "UNKNOWN", word: "/fly" });
  });

  it("suggests whole lines: commands, the crew in play, types, keys, the zones a command would change", () => {
    expect(suggest("2d10", s)).toEqual([]);
    expect(suggest("/", s).map((x) => x.line)).toEqual(["/roll ", "/dmg ", "/panic ", "/demand ", "/stress ", "/reveal ", "/hide "]);
    expect(suggest("/d", s).map((x) => x.line)).toEqual(["/dmg ", "/demand "]);
    expect(suggest("/dmg h", s)).toEqual([{ line: "/dmg hale ", kind: "who", value: "c3" }]);
    expect(suggest("/dmg ", s).map((x) => x.line)).toEqual(["/dmg all ", "/dmg c1 ", "/dmg c2 ", "/dmg hale "]);
    expect(suggest("/dmg hale 7 g", s).map((x) => x.line)).toEqual(["/dmg hale 7 gunshot ", "/dmg hale 7 gore "]);
    expect(suggest("/demand all f", s).map((x) => x.value)).toEqual(["fear"]);
    expect(suggest("/roll 2d10 ", s).map((x) => x.value)).toEqual(["hidden", "open"]);
    expect(suggest("/reveal ca", s).map((x) => x.line)).toEqual(["/reveal cargo hold ", "/reveal cargo bay 2 "]);
    // /hide offers what is revealed; /reveal what isn't.
    expect(suggest("/hide ", s).map((x) => x.line)).toEqual(["/hide all ", "/hide bridge "]);
    expect(suggest("/reveal b", s).map((x) => x.line)).toEqual(["/reveal cargo bay 2 "]);
  });

  it("every suggested name or zone line reads back as the command it offers", () => {
    for (const line of ["/panic ", "/reveal ", "/hide "]) for (const x of suggest(line, s)) expect(parseCommand(x.line, s), x.line).not.toHaveProperty("error");
  });

  it("names each character by a word only they answer to, when their last name or callsign is someone else's too (R-013)", () => {
    const seated = (id: string, seat: string, callsign: string, name: string) => [
      { t: "seat:joined", seat: { id: seat, displayName: callsign, role: "player", connected: true, characterId: null } },
      { t: "character:created", character: { ...character(id, null), name } },
      { t: "character:assigned", characterId: id, seatId: seat }
    ];
    const hales = baseState([...seated("c3", "p3", "MOTH", "Ada Hale"), ...seated("c4", "p4", "ROOK", "Hale Smith"), ...seated("c5", "p5", "MOTH", "Bo Hale")] as Fact[]);
    const offered = suggest("/panic ", hales).filter((x) => x.kind === "who");
    expect(offered.map((x) => x.line)).toEqual(expect.arrayContaining(["/panic ada ", "/panic smith ", "/panic bo "]));
    for (const x of offered) expect(parseCommand(x.line, hales), x.line).toEqual({ t: "panic", ids: [x.value] });
  });
});
