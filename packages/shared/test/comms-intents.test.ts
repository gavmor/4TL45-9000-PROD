import { describe, expect, it } from "vitest";
import type { TRoomState } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { visibleFactFor, visibleStateFor } from "../src/visibility.js";
import { apply, baseState, codeOf, scripted } from "./fixtures.js";

// COM-01…03: channels the Warden opens, closes and fills; private lines between one player and the Warden; the
// Warden's view of all of it. p1 plays "Crew c1", p2 "Crew c2" (fixtures).

type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };
const P2: Who = { seatId: "p2", role: "player" };
let ids = 0;
const act = (s: TRoomState, who: Who, name: IntentName, payload: unknown) => {
  const facts = runIntent({ state: s, ...who, rng: scripted(), newId: () => `m${++ids}`, now: 7, pack: null }, name, payload);
  return { facts, state: facts.reduce((st, f) => apply(st, f), s) };
};
const wire = (x: unknown) => JSON.stringify(x);
/** ENGINEERING, with p1 in it and p2 not. */
const withChannel = () => {
  ids = 0;
  return act(baseState(), W, "comms:channel-open", { name: " ENGINEERING ", memberIds: ["p1", "p1"] });
};

describe("channels (COM-01)", () => {
  it("the Warden opens one with player seats; a player can't; a non-player or unknown seat is refused; the same again changes nothing", () => {
    const { facts, state } = withChannel();
    expect(facts).toEqual([{ t: "channel:upserted", channel: { id: "m1", name: "ENGINEERING", memberIds: ["p1"], open: true } }]);
    expect(codeOf(() => act(baseState(), P1, "comms:channel-open", { name: "MINE", memberIds: ["p1"] }))).toBe("FORBIDDEN");
    for (const memberIds of [["w"], ["nobody"]]) expect(codeOf(() => act(baseState(), W, "comms:channel-open", { name: "X", memberIds }))).toBe("NO_SUCH_SEAT");
    expect(codeOf(() => act(baseState(), W, "comms:channel-open", { name: "X", memberIds: [] }))).toBe("ZodError");
    expect(act(state, W, "comms:channel-open", { channelId: "m1", name: "ENGINEERING", memberIds: ["p1"] }).facts).toEqual([]);
    expect(codeOf(() => act(state, W, "comms:channel-open", { channelId: "nope", name: "X", memberIds: ["p1"] }))).toBe("NO_SUCH_CHANNEL");
  });

  it("twenty channels is the most a room keeps", () => {
    let s = baseState();
    for (let i = 0; i < 20; i++) s = act(s, W, "comms:channel-open", { name: `CH ${i}`, memberIds: ["p1"] }).state;
    expect(codeOf(() => act(s, W, "comms:channel-open", { name: "ONE MORE", memberIds: ["p1"] }))).toBe("TOO_MANY_CHANNELS");
  });

  it("a player never learns the name of a channel they're not in, live or in a sync", () => {
    const { facts, state } = withChannel();
    expect(wire(visibleFactFor(facts[0]!, P2, state))).not.toContain("ENGINEERING");
    expect(visibleStateFor(state, P2).channels).toEqual([]);
    expect(visibleStateFor(state, P1).channels.map((c) => c.name)).toEqual(["ENGINEERING"]);
  });

  it("closed, it takes no more messages and stays readable by its members; reopened by the Warden, it takes them again", () => {
    let { state } = withChannel();
    state = act(state, P1, "comms:message", { channelId: "m1", body: "Coolant is low." }).state;
    const closed = act(state, W, "comms:channel-close", { channelId: "m1" });
    expect(closed.facts).toEqual([{ t: "channel:upserted", channel: { id: "m1", name: "ENGINEERING", memberIds: ["p1"], open: false } }]);
    expect(act(closed.state, W, "comms:channel-close", { channelId: "m1" }).facts).toEqual([]);
    for (const who of [P1, W]) expect(codeOf(() => act(closed.state, who, "comms:message", { channelId: "m1", body: "hello?" }))).toBe("CHANNEL_CLOSED");
    expect(visibleStateFor(closed.state, P1).messages.map((m) => m.body)).toEqual(["Coolant is low."]);
    const reopened = act(closed.state, W, "comms:channel-open", { channelId: "m1", name: "ENGINEERING", memberIds: ["p1"] }).state;
    expect(codeOf(() => act(reopened, P1, "comms:message", { channelId: "m1", body: "Back." }))).toBe("OK");
  });

  it("membership decides who reads: a seat taken out loses the channel, a seat put in reads its past", () => {
    let { state } = withChannel();
    state = act(state, P1, "comms:message", { channelId: "m1", body: "Before the swap." }).state;
    const swapped = act(state, W, "comms:channel-open", { channelId: "m1", name: "ENGINEERING", memberIds: ["p2"] });
    expect(visibleFactFor(swapped.facts[0]!, P1, swapped.state)).toEqual([{ t: "channel:removed", channelId: "m1" }]);
    expect(visibleStateFor(swapped.state, P1).channels).toEqual([]);
    expect(visibleStateFor(swapped.state, P2).messages.map((m) => m.body)).toEqual(["Before the swap."]);
  });
});

describe("messages and private lines (COM-02, COM-03)", () => {
  it("a member writes to their channel, signed by their character; a non-member is refused as if it didn't exist; others never hear it", () => {
    const { state } = withChannel();
    const sent = act(state, P1, "comms:message", { channelId: "m1", body: " Coolant is low.\nVery low. " });
    expect(sent.facts).toEqual([{ t: "comms:sent", message: { id: "m2", channelId: "m1", toSeatId: null, fromSeatId: "p1", fromName: "Crew c1", body: "Coolant is low.\nVery low.", sentAt: 7 } }]);
    expect(codeOf(() => act(state, P2, "comms:message", { channelId: "m1", body: "let me in" }))).toBe("NO_SUCH_CHANNEL");
    expect(visibleFactFor(sent.facts[0]!, P2, sent.state)).toEqual([]);
    // COM-03: the Warden has every line, and writes to any channel, signed WARDEN.
    expect(visibleFactFor(sent.facts[0]!, W, sent.state)).toEqual(sent.facts);
    expect(act(state, W, "comms:message", { channelId: "m1", body: "Noted." }).facts[0]).toMatchObject({ message: { fromSeatId: "w", fromName: "WARDEN" } });
  });

  it("a private line joins one player and the Warden; a message names a channel or a line, never both; no one else hears it", () => {
    const s = baseState();
    const up = act(s, P1, "comms:message", { toSeatId: "w", body: "Can I lie about this?" });
    expect(up.facts[0]).toMatchObject({ message: { channelId: null, toSeatId: "w", fromSeatId: "p1" } });
    expect(visibleFactFor(up.facts[0]!, P2, up.state)).toEqual([]);
    const down = act(s, W, "comms:message", { toSeatId: "p1", body: "Yes. Roll Intellect." });
    expect(visibleStateFor(down.state, P1).messages).toHaveLength(1);
    expect(visibleStateFor(down.state, P2).messages).toEqual([]);
    // A player writes only to the Warden; the Warden only to a player.
    expect(codeOf(() => act(s, P1, "comms:message", { toSeatId: "p2", body: "psst" }))).toBe("NO_SUCH_SEAT");
    expect(codeOf(() => act(s, W, "comms:message", { toSeatId: "w", body: "me" }))).toBe("NO_SUCH_SEAT");
    for (const bad of [{ channelId: "m1", toSeatId: "w", body: "both" }, { body: "neither" }, { toSeatId: "w", body: "" }, { toSeatId: "w", body: "x".repeat(501) }])
      expect(codeOf(() => act(s, P1, "comms:message", bad))).toBe("ZodError");
  });

  it("a player with no character in play signs with their callsign", () => {
    const s = apply(baseState(), { t: "character:status", characterId: "c1", status: "dead" } as Fact);
    expect(act(s, P1, "comms:message", { toSeatId: "w", body: "Still here." }).facts[0]).toMatchObject({ message: { fromName: "ONE" } });
  });
});
