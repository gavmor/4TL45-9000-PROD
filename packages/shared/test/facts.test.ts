import { describe, expect, it } from "vitest";
import { RoomState } from "../src/entities.js";
import { type Fact, type RoomEvent, reduce, replay } from "../src/facts.js";
import { ROOM, apply, baseState, ev } from "./fixtures.js";

describe("reduce", () => {
  it("builds a schema-valid state from the log", () => {
    const s = baseState();
    expect(RoomState.safeParse(s).success).toBe(true);
    expect(s.seats.find((x) => x.id === "p1")?.characterId).toBe("c1");
    expect(s.characters.find((c) => c.id === "c1")?.seatId).toBe("p1");
  });

  it("ignores unknown facts so an older client survives a newer server", () => {
    const s = baseState();
    const unknown = { seq: 50, ts: 1, actorId: null, fact: { t: "from:the-future" } } as unknown as RoomEvent;
    expect(reduce(s, unknown)).toBe(s);
  });

  it("is deterministic: replaying the same log twice gives equal state", () => {
    const log = [
      { t: "session:started", session: 1 },
      { t: "notes:set", notes: "hold the line" },
      { t: "encounter:started" },
      { t: "encounter:round", round: 3 }
    ].map((f, i) => ev(i + 1, f as Fact));
    expect(replay(ROOM, log)).toEqual(replay(ROOM, log));
    expect(replay(ROOM, log).encounter).toEqual({ active: true, round: 3 });
  });

  it("a session's start time is its event's, for the console clock; ending it clears it", () => {
    const live = reduce(baseState(), { seq: 90, ts: 123_456, actorId: null, fact: { t: "session:started", session: 1 } });
    expect(live.room).toMatchObject({ status: "live", session: 1, sessionStartedAt: 123_456 });
    const ended = reduce(live, { seq: 91, ts: 200_000, actorId: null, fact: { t: "session:ended", session: 1 } });
    expect(ended.room).toMatchObject({ status: "ended", sessionStartedAt: null, sessionEndedAt: 200_000 });
  });

  it("a seat that drops keeps the time it was last seen", () => {
    const off = reduce(baseState(), { seq: 90, ts: 77_000, actorId: null, fact: { t: "seat:connection", seatId: "p1", connected: false } });
    expect(off.seats.find((x) => x.id === "p1")).toMatchObject({ connected: false, lastSeenAt: 77_000 });
    const back = reduce(off, { seq: 91, ts: 80_000, actorId: null, fact: { t: "seat:connection", seatId: "p1", connected: true } });
    expect(back.seats.find((x) => x.id === "p1")).toMatchObject({ connected: true, lastSeenAt: 77_000 });
  });

  it("reassigning a character frees its old seat", () => {
    const s = apply(baseState(), { t: "character:assigned", characterId: "c1", seatId: "p2" });
    expect(s.seats.find((x) => x.id === "p1")?.characterId).toBeNull();
    expect(s.seats.find((x) => x.id === "p2")?.characterId).toBe("c1");
  });

  it("caps the roll tail at 500", () => {
    let s = baseState();
    for (let i = 0; i < 510; i += 1) {
      s = apply(s, {
        t: "roll:logged",
        roll: {
          id: `r${i}`, seatId: null, characterId: null, actorName: "W", kind: "free", key: null, label: "", skill: null,
          formula: "1d10", dice: [5], kept: null, target: null, advantage: "none", total: 5, outcome: null, tableRef: null,
          visibility: "public", demandId: null, ts: i
        }
      });
    }
    expect(s.rolls).toHaveLength(500);
    expect(s.rolls[0]?.id).toBe("r10");
  });

  it("a session start clears the session tails and goes live", () => {
    const s = apply(baseState([{ t: "timer:started", timer: { id: "t", label: "T", endsAt: 9, remainingMs: 9, durationMs: 9, visibility: "all", state: "running" } }]), {
      t: "session:started",
      session: 2
    });
    expect(s.room.status).toBe("live");
    expect(s.timers).toEqual([]);
  });
});
