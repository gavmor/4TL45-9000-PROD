import { describe, expect, it } from "vitest";
import { type IntentName, Intents, RoomJoin, WARDEN_ONLY, crewName, runIntent } from "../src/intents.js";
import { type Fact, reduce, replay } from "../src/facts.js";
import { visibleFactFor, visibleHistoryFor, visibleStateFor } from "../src/visibility.js";
import { ROOM, baseState, codeOf as code } from "./fixtures.js";

// The M2 intents (PRD §10.7): roles, targets and the facts they produce. Pure, so no server needed.

const seat = (id: string, role: "warden" | "player" = "player") => ({ id, displayName: id, role, connected: true, characterId: null });
const state = (patch: Partial<typeof ROOM> = {}) =>
  replay({ ...ROOM, ...patch }, [
    { seq: 1, ts: 1, actorId: null, fact: { t: "room:created", room: { ...ROOM, ...patch } } },
    { seq: 2, ts: 2, actorId: "warden", fact: { t: "seat:joined", seat: seat("warden", "warden") } },
    { seq: 3, ts: 3, actorId: "p1", fact: { t: "seat:joined", seat: seat("p1") } }
  ]);
/** M2 intents need no dice, ids or pack; the slots are filled with inert values. */
const deps = { rng: () => 0, newId: () => "x", now: 1, pack: null };
const warden = (s = state()) => ({ ...deps, state: s, seatId: "warden", role: "warden" as const });
const player = { ...deps, state: state(), seatId: "p1", role: "player" as const };

describe("runIntent", () => {
  it("keeps the Warden's intents for the Warden, every one of them (NFR-05, the role guard)", () => {
    for (const name of WARDEN_ONLY) expect(code(() => runIntent(player, name, {})), name).toBe("FORBIDDEN");
    // What a player may send (each checks what is theirs: a sheet, a token, a channel), written out: a new intent
    // fails here until someone decides whose it is.
    expect((Object.keys(Intents) as IntentName[]).filter((n) => !WARDEN_ONLY.has(n)).sort()).toEqual([
      "character:claim", "character:commit", "character:create", "character:creation-class", "character:creation-reroll",
      "character:creation-restart", "character:creation-roll", "character:recover", "character:update", "comms:mail-read", "comms:message", "damage:apply", "panic:request", "puzzle:access", "puzzle:feel", "puzzle:move", "puzzle:quit", "puzzle:roll", "roll:check", "roll:damage",
      "roll:free", "roll:rest", "room:leave", "safety:reply", "safety:signal", "safety:suggest", "token:move", "vitals:check",
      "weapon:fire", "weapon:reload"
    ]);
  });

  it("refuses a hostile payload to any intent, as anyone, and never crashes on one (NFR-05, Zod at the boundary)", () => {
    const at = { warden: { ...deps, state: baseState(), seatId: "w", role: "warden" as const }, player: { ...deps, state: baseState(), seatId: "p1", role: "player" as const } };
    const hostile: unknown[] = [undefined, null, 0, "x", [], {}, JSON.parse('{"__proto__":{"polluted":1}}'), { id: {}, seatId: [], characterId: 1e308, text: "x".repeat(100_000) }];
    // room:leave and session:start are the gateway's own (apps/server/test/security.test.ts sweeps them there).
    for (const name of (Object.keys(Intents) as IntentName[]).filter((n) => n !== "room:leave" && n !== "session:start"))
      for (const ctx of [at.warden, at.player])
        for (const raw of hostile) {
          const got = code(() => runIntent(ctx, name, raw));
          // OK (a payload such as {} may be valid), a ZodError or a coded refusal: anything else is a bug the gateway logs as SERVER_ERROR.
          expect(got === "OK" || got === "ZodError" || /^[A-Z_]+$/.test(got), `${name} as ${ctx.role} with ${JSON.stringify(raw)?.slice(0, 40)}: ${got}`).toBe(true);
        }
    expect(({} as { polluted?: number }).polluted).toBeUndefined();
  });

  it("saves the Warden's notes whole, keeps their line breaks, and logs nothing when nothing changed (NOT-01)", () => {
    expect(code(() => runIntent(player, "notes:set", { notes: "mine now" }))).toBe("FORBIDDEN");
    expect(runIntent(warden(), "notes:set", { notes: "Deck 3\n\tthe vents\u0007 " })).toEqual([{ t: "notes:set", notes: "Deck 3\n\tthe vents ", noteId: "main" }]);
    const saved = reduce(state(), { seq: 4, ts: 4, actorId: "warden", fact: { t: "notes:set", notes: "same" } });
    expect(runIntent(warden(saved), "notes:set", { notes: "same" })).toEqual([]);
    expect(code(() => runIntent(warden(), "notes:set", { notes: "x".repeat(20001) }))).toBe("ZodError");
  });

  it("keeps several named notes; the first is every room's, old saves land in it; none reaches a player (NOT-03)", () => {
    const at = (s: ReturnType<typeof state>, ...facts: Fact[]) => facts.reduce((x, fact, i) => reduce(x, { seq: 10 + i, ts: 10 + i, actorId: "warden", fact }), s);
    // A save from before NOT-03 names no note: it is the first one's, whose name is empty (NOTE 1 on screen).
    const old = at(state(), { t: "notes:set", notes: "Deck 3" });
    expect(old.notes).toEqual([{ id: "main", name: "", text: "Deck 3" }]);
    // A new note in a room that wrote nothing yet: the first one is kept ahead of it.
    expect(runIntent({ ...warden(), newId: () => "n2" }, "note:add", { name: " NPCs " })).toEqual([{ t: "note:named", noteId: "n2", name: "NPCs" }]);
    const two = at(state(), { t: "note:named", noteId: "n2", name: "NPCs" });
    expect(two.notes.map((n) => n.id)).toEqual(["main", "n2"]);
    expect(runIntent(warden(two), "notes:set", { noteId: "n2", notes: "Ross lies" })).toEqual([{ t: "notes:set", notes: "Ross lies", noteId: "n2" }]);
    expect(runIntent(warden(two), "note:rename", { noteId: "main", name: "PREP" })).toEqual([{ t: "note:named", noteId: "main", name: "PREP" }]);
    expect(runIntent(warden(two), "note:rename", { noteId: "n2", name: "NPCs" })).toEqual([]);
    expect(runIntent(warden(two), "note:delete", { noteId: "main" })).toEqual([{ t: "note:removed", noteId: "main" }]);
    const one = at(two, { t: "note:removed", noteId: "main" });
    expect(one.notes.map((n) => n.id)).toEqual(["n2"]);
    // The last one stays; a gone one can't be written, named or deleted; a long name or a 21st note is refused.
    expect(code(() => runIntent(warden(one), "note:delete", { noteId: "n2" }))).toBe("LAST_NOTE");
    expect(code(() => runIntent(warden(one), "notes:set", { noteId: "main", notes: "x" }))).toBe("NO_SUCH_NOTE");
    expect(code(() => runIntent(warden(one), "note:rename", { noteId: "main", name: "x" }))).toBe("NO_SUCH_NOTE");
    expect(code(() => runIntent(warden(one), "note:delete", { noteId: "main" }))).toBe("NO_SUCH_NOTE");
    expect(code(() => runIntent(warden(), "note:add", { name: "N".repeat(31) }))).toBe("ZodError");
    const full = at(state(), ...Array.from({ length: 19 }, (_, i): Fact => ({ t: "note:named", noteId: `k${i}`, name: "" })));
    expect(full.notes).toHaveLength(20);
    expect(code(() => runIntent(warden(full), "note:add", { name: "ONE MORE" }))).toBe("TOO_MANY_NOTES");
    for (const name of ["note:add", "note:rename", "note:delete"] as const) expect(code(() => runIntent({ ...player, state: two }, name, { noteId: "n2", name: "x" }))).toBe("FORBIDDEN");
    // Never a player's: not in their state, live or replayed.
    const p1 = { seatId: "p1", role: "player" as const };
    const written = at(two, { t: "notes:set", notes: "Ross lies", noteId: "n2" });
    expect(visibleStateFor(written, p1).notes).toEqual([]);
    for (const f of [{ t: "note:named", noteId: "n2", name: "NPCs" }, { t: "note:removed", noteId: "n2" }, { t: "notes:set", notes: "Ross lies", noteId: "n2" }] as Fact[]) {
      expect(visibleFactFor(f, p1, written, two)).toEqual([]);
      expect(visibleHistoryFor(f, p1, written)).toEqual([]);
    }
  });

  it("kicks and renames player seats only, and never hands out the name WARDEN", () => {
    // The callsign travels with the leave, so the LOG still names the seat once its join has left the tail.
    expect(runIntent(warden(), "room:kick", { seatId: "p1" })).toEqual([{ t: "seat:left", seatId: "p1", displayName: "p1" }]);
    expect(code(() => runIntent(warden(), "room:kick", { seatId: "warden" }))).toBe("NO_SUCH_SEAT");
    expect(code(() => runIntent(warden(), "room:kick", { seatId: "nobody" }))).toBe("NO_SUCH_SEAT");
    expect(runIntent(warden(), "room:rename-seat", { seatId: "p1", displayName: " Warden " })).toEqual([{ t: "seat:renamed", seatId: "p1", displayName: "CREW" }]);
    expect(crewName("Sparrow")).toBe("Sparrow");
  });

  it("ends only a live session; KEEP is for one-shots", () => {
    expect(code(() => runIntent(warden(), "session:end", null))).toBe("NOT_LIVE");
    const live = state({ status: "live", session: 3 });
    expect(runIntent(warden(live), "session:end", { keep: true })).toEqual([{ t: "session:ended", session: 3 }, { t: "room:kept", kept: true }]);
    const campaign = state({ status: "live", mode: "campaign" });
    expect(runIntent(warden(campaign), "session:end", { keep: true })).toEqual([{ t: "session:ended", session: 0 }]);
    expect(code(() => runIntent(warden(campaign), "room:keep", { kept: true }))).toBe("NOT_ONESHOT");
  });

  it("merges a settings patch onto the room's settings, so a toggle can't undo another made just before", () => {
    const s = replay(ROOM, [
      { seq: 1, ts: 1, actorId: null, fact: { t: "room:created", room: ROOM } },
      { seq: 2, ts: 2, actorId: "warden", fact: { t: "room:settings", settings: { ...ROOM.settings, selfDamage: true } } }
    ]);
    expect(runIntent(warden(s), "room:settings", { sheetLock: true })).toEqual([
      { t: "room:settings", settings: { ...ROOM.settings, selfDamage: true, sheetLock: true } }
    ]);
  });

  it("keeps the Warden's SKILL LIST, cleaned and capped; a player gets the list and still no crewmate's skills (issue #6)", () => {
    expect(runIntent(warden(), "room:settings", { skills: [" Zero-G\u0007 ", "Hacking"] })).toEqual([
      { t: "room:settings", settings: { ...ROOM.settings, skills: ["Zero-G", "Hacking"] } }
    ]);
    expect(code(() => runIntent(player, "room:settings", { skills: ["Mine"] }))).toBe("FORBIDDEN");
    for (const skills of [[" "], ["x".repeat(41)], Array.from({ length: 101 }, (_, i) => `S${i}`)])
      expect(code(() => runIntent(warden(), "room:settings", { skills }))).toBe("ZodError");
    // The list is public room data; a crewmate's sheet (and its skills) stays the Warden's and its owner's.
    const base = baseState([{ t: "room:settings", settings: { ...ROOM.settings, skills: ["Hacking"] } }]);
    const s = { ...base, characters: base.characters.map((c) => (c.id === "c2" ? { ...c, skills: [{ id: "k", name: "Secret Art", tier: "master" as const, packRef: null }] } : c)) };
    const seen = visibleStateFor(s, { seatId: "p1", role: "player" });
    expect(seen.room.settings.skills).toEqual(["Hacking"]);
    expect(JSON.stringify(seen)).not.toContain("Secret Art");
  });

  it("rejects malformed payloads with a ZodError (the gateway answers BAD_PAYLOAD)", () => {
    expect(code(() => runIntent(warden(), "room:settings", { sheetLock: "yes" }))).toBe("ZodError");
    expect(code(() => runIntent(warden(), "session:end", { keep: true, extra: 1 }))).toBe("ZodError");
  });
});

describe("RoomJoin", () => {
  it("takes a player's code in any case, and a Warden's room id, never a Warden's code (#55)", () => {
    expect(RoomJoin.parse({ as: "player", code: "r7kq2m", displayName: "A" })).toMatchObject({ code: "R7KQ2M" });
    expect(RoomJoin.safeParse({ as: "warden", code: "R7KQ2M" }).success).toBe(false);
    expect(RoomJoin.safeParse({ as: "player", code: "R7KQ2", displayName: "A" }).success).toBe(false);
    expect(RoomJoin.safeParse({ as: "player", code: "R7KQ2M", displayName: "\u0007" }).success).toBe(false);
  });
});
