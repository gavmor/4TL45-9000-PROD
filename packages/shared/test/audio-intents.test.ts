import { describe, expect, it } from "vitest";
import type { TRoomState, TTrack } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { visibleFactFor, visibleStateFor } from "../src/visibility.js";
import { apply, baseState, codeOf, scripted } from "./fixtures.js";

// AUD-01…03: the room's bed, its stingers and the BEDS and STINGERS levels, each a procedural sound or an upload of
// the right kind; the uploads themselves are the Warden's.

type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };
const act = (s: TRoomState, name: IntentName, payload: unknown, who: Who = W) =>
  runIntent({ state: s, ...who, rng: scripted(), newId: () => "x", now: 11, pack: null }, name, payload);
const DRONE: TTrack = { id: "t-bed", name: "ALIEN_HIVE_DRONE.OGG", kind: "bed", url: "/uploads/r/a.ogg", bytes: 2400 };
const SCRAPE: TTrack = { id: "t-sting", name: "VENT_SCRAPE.MP3", kind: "sting", url: "/uploads/r/b.mp3", bytes: 3100 };
const room = () => baseState([{ t: "track:added", track: DRONE }, { t: "track:added", track: SCRAPE }]);

describe("the room's audio (AUD-03)", () => {
  it("one bed at a time: a procedural one or an upload of kind bed; none stops it; the same again changes nothing", () => {
    expect(act(room(), "audio:bed", { trackId: "hum" })).toEqual([{ t: "audio:bed", bed: { trackId: "hum", url: null } }]);
    const s = apply(room(), act(room(), "audio:bed", { trackId: "t-bed" })[0]!);
    expect(s.audio.bed).toEqual({ trackId: "t-bed", url: "/uploads/r/a.ogg" });
    expect(act(s, "audio:bed", { trackId: "t-bed" })).toEqual([]);
    expect(act(s, "audio:bed", { trackId: null })).toEqual([{ t: "audio:bed", bed: null }]);
    // A stinger is no bed, nor a bed's name a stinger; an unknown sound is refused.
    for (const trackId of ["t-sting", "klaxon", "nope"]) expect(codeOf(() => act(s, "audio:bed", { trackId }))).toBe("NO_SUCH_TRACK");
    for (const trackId of ["t-bed", "hum"]) expect(codeOf(() => act(s, "audio:sting", { trackId }))).toBe("NO_SUCH_TRACK");
  });

  it("a stinger plays each time it's asked, procedural or uploaded; the levels are a patch; all of it the Warden's", () => {
    expect(act(room(), "audio:sting", { trackId: "klaxon" })).toEqual([{ t: "audio:sting", sting: { trackId: "klaxon", url: null, ts: 11 } }]);
    expect(act(room(), "audio:sting", { trackId: "t-sting" })[0]).toMatchObject({ sting: { url: "/uploads/r/b.mp3" } });
    expect(act(room(), "audio:levels", { beds: 60 })).toEqual([{ t: "audio:levels", levels: { beds: 60, stings: 100 } }]);
    expect(act(room(), "audio:levels", { stings: 100 })).toEqual([]);
    expect(codeOf(() => act(room(), "audio:levels", { beds: 101 }))).toBe("ZodError");
    for (const [name, payload] of [["audio:bed", { trackId: "hum" }], ["audio:sting", { trackId: "click" }], ["audio:levels", { beds: 1 }]] as const)
      expect(codeOf(() => act(room(), name, payload, P1))).toBe("FORBIDDEN");
  });

  it("the uploads never reach a player, live or in a sync: a sound's url only when it plays", () => {
    const added: Fact = { t: "track:added", track: DRONE };
    expect(visibleFactFor(added, P1, room())).toEqual([]);
    expect(visibleStateFor(room(), P1).tracks).toEqual([]);
    expect(JSON.stringify(visibleStateFor(room(), P1))).not.toContain("ALIEN_HIVE");
    const played = act(room(), "audio:bed", { trackId: "t-bed" })[0]!;
    expect(visibleFactFor(played, P1, apply(room(), played))).toEqual([played]);
    expect(JSON.stringify(played)).not.toContain("ALIEN_HIVE");
    expect(visibleStateFor(room(), W).tracks).toHaveLength(2);
  });
});
