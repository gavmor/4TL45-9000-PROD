import { describe, expect, it } from "vitest";
import packJson from "./bare-pack.js";
import type { TRoomState } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { ContentPack } from "../src/pack.js";
import { visibleFactFor, visibleHistoryFor, visibleStateFor } from "../src/visibility.js";
import { apply, baseState, codeOf, scripted, zone } from "./fixtures.js";

// ATM-01: ship events. A preset fills the Warden's composer, so a preset and a custom event are one payload; the
// Warden's alone, to everyone or to chosen crew. ATM-03: countdowns, kept on the server's clock.

type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };
const run = (s: TRoomState, who: Who, payload: unknown) =>
  runIntent({ state: s, ...who, rng: scripted(), newId: () => "e1", now: 5, pack: null }, "event:broadcast", payload);
/** An intent at a given moment of the server's clock. */
const at = (s: TRoomState, now: number, name: IntentName, payload: unknown, who: Who = W) =>
  runIntent({ state: s, ...who, rng: scripted(), newId: () => "t1", now, pack: null }, name, payload);

describe("ship events (ATM-01)", () => {
  it("a preset and a custom event go through the same payload; the Warden's alone", () => {
    const s = baseState();
    expect(run(s, W, { templateKey: "hull-breach", headline: " HULL BREACH ", subline: "Seal the section", mode: "takeover", severity: "danger", soundId: "klaxon" })).toEqual([
      { t: "event:fired", event: { id: "e1", templateKey: "hull-breach", headline: "HULL BREACH", subline: "Seal the section", body: "", mode: "takeover", severity: "danger", soundId: "klaxon", target: "all", ts: 5 } }
    ]);
    // Custom, to two of the crew (a seat named twice counts once), its body keeping its line breaks.
    const [f] = run(s, W, { templateKey: "custom", headline: "THEY HEAR IT TOO", body: "Scratching.\nIn the vents.", mode: "ticker", severity: "warn", target: ["p1", "p2", "p1"] });
    expect(f).toMatchObject({ event: { templateKey: "custom", body: "Scratching.\nIn the vents.", soundId: null, target: ["p1", "p2"] } });
    expect(codeOf(() => run(s, P1, { templateKey: "custom", headline: "MINE", mode: "ticker", severity: "warn" }))).toBe("FORBIDDEN");
  });

  it("every preset of the generic pack goes out as the composer sends it, in both languages", () => {
    for (const p of ContentPack.parse(packJson).eventPresets) {
      for (const lang of ["en", "es"] as const) {
        const payload = { templateKey: p.templateKey, headline: p.headline[lang], subline: p.subline[lang], body: p.body[lang], mode: p.mode, severity: p.severity, soundId: p.soundId };
        expect(codeOf(() => run(baseState(), W, payload))).toBe("OK");
      }
    }
  });

  it("refuses what the composer can't send: over-long text, a sound no client plays, a seat that isn't crew", () => {
    const s = baseState();
    const ok = { templateKey: "custom", headline: "ALARM", mode: "takeover", severity: "warn" };
    for (const bad of [{ headline: "" }, { headline: "H".repeat(41) }, { subline: "S".repeat(61) }, { body: "B".repeat(401) }, { soundId: "relay" }, { mode: "popup" }, { templateKey: "Hull Breach" }, { target: [] }, { target: "everyone" }]) {
      expect(codeOf(() => run(s, W, { ...ok, ...bad }))).toBe("ZodError");
    }
    expect(codeOf(() => run(s, W, { ...ok, target: ["p1", "nobody"] }))).toBe("NO_SUCH_SEAT");
    expect(codeOf(() => run(s, W, { ...ok, target: ["w"] }))).toBe("NO_SUCH_SEAT");
  });
});

describe("countdowns (ATM-03)", () => {
  /** SELF DESTRUCT, everyone's, started at 1000 for 10:00. */
  const started = () => at(baseState(), 1000, "timer:start", { label: " SELF DESTRUCT ", durationMs: 600_000, visibility: "all" }).reduce((st, f) => apply(st, f), baseState());

  it("the Warden starts a countdown for everyone or for the Warden alone, on the server's clock", () => {
    expect(at(baseState(), 1000, "timer:start", { label: " SELF DESTRUCT ", durationMs: 600_000, visibility: "all" })).toEqual([
      { t: "timer:started", timer: { id: "t1", label: "SELF DESTRUCT", endsAt: 601_000, remainingMs: 600_000, durationMs: 600_000, visibility: "all", state: "running" } }
    ]);
    expect(codeOf(() => at(baseState(), 1000, "timer:start", { label: "MINE", durationMs: 60_000, visibility: "all" }, P1))).toBe("FORBIDDEN");
    for (const bad of [{ label: "" }, { label: "L".repeat(41) }, { durationMs: 999 }, { durationMs: 6_000_000 }, { durationMs: 1500.5 }, { visibility: "crew" }]) {
      expect(codeOf(() => at(baseState(), 1000, "timer:start", { label: "T", durationMs: 60_000, visibility: "all", ...bad }))).toBe("ZodError");
    }
    const full = Array.from({ length: 20 }, (_, i): Fact => ({ t: "timer:started", timer: { id: `x${i}`, label: "T", endsAt: 9, remainingMs: 9, durationMs: 9, visibility: "warden", state: "running" } })).reduce(
      (st, f) => apply(st, f),
      baseState()
    );
    expect(codeOf(() => at(full, 1000, "timer:start", { label: "ONE MORE", durationMs: 60_000, visibility: "all" }))).toBe("TOO_MANY_TIMERS");
  });

  it("PAUSE holds what is left, RESUME runs it from now, and a shift stays between 0:00 and 99:59", () => {
    const s = started();
    // Paused 4:00 in (6:00 left), resumed an hour later: still 6:00 to go, from then.
    const paused = at(s, 241_000, "timer:pause", { timerId: "t1", paused: true });
    expect(paused).toEqual([{ t: "timer:updated", timerId: "t1", state: "paused", endsAt: 601_000, remainingMs: 360_000 }]);
    const p = apply(s, paused[0]!);
    expect(at(p, 3_841_000, "timer:pause", { timerId: "t1", paused: true })).toEqual([]);
    expect(at(p, 3_841_000, "timer:pause", { timerId: "t1", paused: false })).toEqual([{ t: "timer:updated", timerId: "t1", state: "running", endsAt: 4_201_000, remainingMs: 360_000 }]);
    // +1:00 while paused, −1:00 while running; never below 0:00 nor past 99:59.
    expect(at(p, 9_000_000, "timer:extend", { timerId: "t1", byMs: 60_000 })).toEqual([{ t: "timer:updated", timerId: "t1", state: "paused", endsAt: 9_420_000, remainingMs: 420_000 }]);
    expect(at(s, 1000, "timer:extend", { timerId: "t1", byMs: -60_000 })).toEqual([{ t: "timer:updated", timerId: "t1", state: "running", endsAt: 541_000, remainingMs: 540_000 }]);
    expect(at(s, 1000, "timer:extend", { timerId: "t1", byMs: -5_999_000 })[0]).toMatchObject({ endsAt: 1000, remainingMs: 0 });
    expect(at(s, 1000, "timer:extend", { timerId: "t1", byMs: 5_999_000 })[0]).toMatchObject({ remainingMs: 5_999_000 });
    // Run out: −1:00 changes nothing, so nothing is logged; +1:00 is a minute from now.
    expect(at(s, 700_000, "timer:extend", { timerId: "t1", byMs: -60_000 })).toEqual([]);
    expect(at(s, 700_000, "timer:extend", { timerId: "t1", byMs: 60_000 })[0]).toMatchObject({ endsAt: 760_000, remainingMs: 60_000 });
  });

  it("STOP ends it and names who had it; an unknown timer is refused; all of it is the Warden's", () => {
    const s = started();
    expect(at(s, 2000, "timer:stop", { timerId: "t1" })).toEqual([{ t: "timer:stopped", timerId: "t1", visibility: "all" }]);
    for (const [name, payload] of [["timer:pause", { timerId: "nope", paused: true }], ["timer:extend", { timerId: "nope", byMs: 60_000 }], ["timer:stop", { timerId: "nope" }]] as const) {
      expect(codeOf(() => at(s, 2000, name, payload))).toBe("NO_SUCH_TIMER");
      expect(codeOf(() => at(s, 2000, name, payload, P1))).toBe("FORBIDDEN");
    }
  });
});

describe("the environment's readings (ATM-04)", () => {
  const MAP = { id: "m1", name: "DECK A", width: 512, height: 512, tileSize: 256, tiles: [], pxPerCell: 32, metersPerCell: 1, bands: { adjacent: 1, close: 10, long: 100 } };
  /** The ship, and two zones: z1 revealed, z2 hidden. */
  const ship = () => baseState([{ t: "map:set", map: MAP }, { t: "zone:upserted", zone: zone("z1", 10, 10, true) }, { t: "zone:upserted", zone: zone("z2", 300, 300) }]);
  const NONE = { atmosphere: null, o2: null, pressureKpa: null, tempC: null, radiation: null, gravityG: null, power: null, lights: null };
  const set = (s: TRoomState, payload: unknown, who: Who = W) => at(s, 9, "env:set", payload, who);

  it("the ship's readings are a patch: only those named change, a null makes one unknown again; the Warden's alone", () => {
    const [f] = set(ship(), { zoneId: null, env: { atmosphere: "breathable", o2: 21 } });
    expect(f).toEqual({ t: "env:set", zoneId: null, env: { ...NONE, atmosphere: "breathable", o2: 21 } });
    const s = apply(ship(), f!);
    expect(set(s, { zoneId: null, env: { o2: 19 } })[0]).toMatchObject({ env: { atmosphere: "breathable", o2: 19 } });
    expect(set(s, { zoneId: null, env: { o2: null } })[0]).toMatchObject({ env: { atmosphere: "breathable", o2: null } });
    expect(set(s, { zoneId: null, env: { o2: 21 } })).toEqual([]);
    expect(codeOf(() => set(s, { zoneId: null, env: { o2: 5 } }, P1))).toBe("FORBIDDEN");
    for (const env of [{ o2: 101 }, { atmosphere: "sulphur" }, { humidity: 4 }]) expect(codeOf(() => set(s, { zoneId: null, env }))).toBe("ZodError");
  });

  it("a zone's readings override the ship's one by one; a null hands one back; an unknown zone is refused", () => {
    const [f] = set(ship(), { zoneId: "z1", env: { atmosphere: "vacuum", pressureKpa: 0 } });
    expect(f).toEqual({ t: "env:set", zoneId: "z1", env: { ...NONE, atmosphere: "vacuum", pressureKpa: 0 } });
    const s = apply(ship(), f!);
    expect(set(s, { zoneId: "z1", env: { atmosphere: null } })[0]).toMatchObject({ env: { atmosphere: null, pressureKpa: 0 } });
    expect(codeOf(() => set(s, { zoneId: "nope", env: { o2: 5 } }))).toBe("NO_SUCH_ZONE");
  });

  it("a preset's readings go out with its broadcast, in one intent and first; a hidden zone's still reach no player", () => {
    const presets = ContentPack.parse(packJson).eventPresets;
    const readings = (key: string) => presets.find((x) => x.templateKey === key)!.env!.readings;
    const breach = { templateKey: "hull-breach", headline: "HULL BREACH", mode: "takeover", severity: "danger", env: { zoneId: "z2", env: readings("hull-breach") } };
    const facts = at(ship(), 9, "event:broadcast", breach);
    expect(facts.map((f) => f.t)).toEqual(["env:set", "event:fired"]);
    expect(facts[0]).toEqual({ t: "env:set", zoneId: "z2", env: { ...NONE, atmosphere: "vacuum", pressureKpa: 0 } });
    const after = facts.reduce(apply, ship());
    expect(visibleFactFor(facts[0]!, P1, after, ship())).toEqual([]);
    expect(visibleFactFor(facts[1]!, P1, after, ship())).toHaveLength(1);
    expect(JSON.stringify(visibleStateFor(after, P1))).not.toContain("vacuum");
    // Readings it already has: the event alone. A zone that's gone refuses the whole broadcast.
    expect(at(after, 9, "event:broadcast", breach).map((f) => f.t)).toEqual(["event:fired"]);
    expect(codeOf(() => at(ship(), 9, "event:broadcast", { ...breach, env: { zoneId: "gone", env: {} } }))).toBe("NO_SUCH_ZONE");
    // A ship-wide preset sets the ship's readings.
    const power = at(ship(), 9, "event:broadcast", { templateKey: "power-loss", headline: "POWER LOSS", mode: "takeover", severity: "warn", env: { zoneId: null, env: readings("power-loss") } });
    expect(power[0]).toEqual({ t: "env:set", zoneId: null, env: { ...NONE, power: "reserve", lights: "emergency" } });
  });

  it("a hidden zone's readings reach no player, live, in a sync or replayed; a revealed zone's and the ship's do", () => {
    const s = ship();
    const hidden: Fact = { t: "env:set", zoneId: "z2", env: { ...NONE, atmosphere: "toxic", radiation: 9 } };
    const after = apply(s, hidden);
    expect(visibleFactFor(hidden, { seatId: "p1", role: "player" }, after, s)).toEqual([]);
    expect(JSON.stringify(visibleStateFor(after, { seatId: "p1", role: "player" }))).not.toContain("toxic");
    // Revealed today, a zone's readings come with it; hidden again, a replay of an old reading is dropped.
    const shown: Fact = { t: "env:set", zoneId: "z1", env: { ...NONE, tempC: -40 } };
    expect(visibleFactFor(shown, { seatId: "p1", role: "player" }, apply(s, shown), s)).toEqual([shown]);
    const rehidden = apply(apply(s, shown), { t: "zones:revealed", zoneIds: ["z1"], revealed: false, at: 9 });
    expect(visibleHistoryFor(shown, { seatId: "p1", role: "player" }, rehidden)).toEqual([]);
    const global: Fact = { t: "env:set", zoneId: null, env: { ...NONE, lights: "emergency" } };
    expect(visibleFactFor(global, { seatId: "p1", role: "player" }, apply(s, global), s)).toEqual([global]);
  });
});
