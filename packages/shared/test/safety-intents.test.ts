import { describe, expect, it } from "vitest";
import type { TRoomState } from "../src/entities.js";
import { ANONYMOUS, type IntentName, runIntent } from "../src/intents.js";
import { visibleFactFor, visibleStateFor } from "../src/visibility.js";
import { apply, baseState, codeOf, scripted } from "./fixtures.js";

// The safety tools (PRD §8.10, SAF-01…05): anonymous signals, suggestions and check-in answers; what each viewer sees.

type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };
const P2: Who = { seatId: "p2", role: "player" };

let ids = 0;
function act(s: TRoomState, who: Who, name: IntentName, payload: unknown) {
  const facts = runIntent({ state: s, ...who, rng: scripted(), newId: () => `s${++ids}`, now: 21, pack: null }, name, payload);
  return { facts, state: facts.reduce((st, f, i) => apply(st, f, 7000 + i), s) };
}

describe("X-CARD and PAUSE (SAF-01, SAF-02)", () => {
  it("a player's signal names nobody, and reaches the Warden alone until acknowledged", () => {
    const { facts, state } = act(baseState(), P1, "safety:signal", { kind: "x", note: " too much \u0007" });
    // The gateway stores these with no actor: every intent that speaks for a player anonymously must be listed.
    expect([...ANONYMOUS].sort()).toEqual(["safety:reply", "safety:signal", "safety:suggest"]);
    expect(facts).toEqual([{ t: "safety:signal", signal: { id: expect.any(String), kind: "x", note: "too much", ts: 21, ack: null } }]);
    expect(JSON.stringify(facts)).not.toContain("p1");
    for (const v of [P1, P2]) {
      expect(visibleFactFor(facts[0]!, v, state)).toEqual([]);
      expect(visibleStateFor(state, v).safety.signals).toEqual([]);
    }
    expect(visibleStateFor(state, W).safety.signals[0]!.note).toBe("too much");
    expect(codeOf(() => act(baseState(), W, "safety:signal", { kind: "pause" }))).toBe("FORBIDDEN");
  });

  it("a waiting signal is never pushed out by later ones: acknowledged ones go first, and past 50 waiting a new one is refused", () => {
    let s = baseState();
    for (let i = 0; i < 50; i++) s = act(s, P1, "safety:signal", { kind: "x" }).state;
    const first = s.safety.signals[0]!.id;
    expect(codeOf(() => act(s, P2, "safety:signal", { kind: "pause" }))).toBe("QUEUE_FULL");
    // Acknowledge the second one; the next signal then trims it, never the first, which still waits.
    const second = s.safety.signals[1]!.id;
    s = act(s, W, "safety:ack", { signalId: second, ack: "skipped" }).state;
    s = act(s, P2, "safety:signal", { kind: "pause" }).state;
    expect(s.safety.signals).toHaveLength(50);
    expect(s.safety.signals.some((x) => x.id === first)).toBe(true);
    expect(s.safety.signals.some((x) => x.id === second)).toBe(false);
  });

  it("the Warden's acknowledgement reaches the table as a ticker, without the note", () => {
    const signalled = act(baseState(), P1, "safety:signal", { kind: "pause", note: "need air" }).state;
    const id = signalled.safety.signals[0]!.id;
    expect(codeOf(() => act(signalled, P1, "safety:ack", { signalId: id, ack: "break" }))).toBe("FORBIDDEN");
    const { facts, state } = act(signalled, W, "safety:ack", { signalId: id, ack: "break" });
    // Nor the moment it was tapped (ts 0): who had a phone in hand then must not tell (leak audit 2026-10-17).
    expect(visibleFactFor(facts[0]!, P2, state)).toEqual([{ t: "safety:signal", signal: { id, kind: "pause", note: "", ts: 0, ack: "break" } }]);
    expect(codeOf(() => act(state, W, "safety:ack", { signalId: id, ack: "break" }))).toBe("ALREADY_ACKED");
    expect(codeOf(() => act(state, W, "safety:ack", { signalId: "nope", ack: "skipped" }))).toBe("NO_SUCH_SIGNAL");
  });
});

describe("lines and veils (SAF-03)", () => {
  it("the Warden writes them, everyone reads them; players suggest anonymously and only the Warden sees it", () => {
    const listed = act(baseState(), W, "safety:lists", { lines: [" spiders "], veils: ["torture"] }).state;
    expect(visibleStateFor(listed, P2).safety).toMatchObject({ lines: ["spiders"], veils: ["torture"] });
    expect(codeOf(() => act(baseState(), P1, "safety:lists", { lines: [], veils: [] }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(baseState(), W, "safety:lists", { lines: Array(31).fill("x"), veils: [] }))).toBe("ZodError");

    const { facts, state } = act(listed, P1, "safety:suggest", { kind: "veil", text: "body horror" });
    expect(JSON.stringify(facts)).not.toContain("p1");
    expect(visibleStateFor(state, W).safety.suggestions).toMatchObject([{ kind: "veil", text: "body horror" }]);
    expect(visibleStateFor(state, P1).safety.suggestions).toEqual([]);
    expect(visibleFactFor(facts[0]!, P2, state)).toEqual([]);
  });

  it("suggestions are a queue the Warden clears: none is dropped, and past 50 waiting a new one is refused (review D-02)", () => {
    let s = baseState();
    for (let i = 0; i < 50; i++) s = act(s, P1, "safety:suggest", { kind: "line", text: `line ${i}` }).state;
    expect(codeOf(() => act(s, P2, "safety:suggest", { kind: "veil", text: "one more" }))).toBe("QUEUE_FULL");
    expect(s.safety.suggestions.map((x) => x.text).slice(0, 2)).toEqual(["line 0", "line 1"]);
    // DISMISS clears one for every console, and no player hears of it.
    const first = s.safety.suggestions[0]!.id;
    expect(codeOf(() => act(s, P1, "safety:dismiss", { suggestionId: first }))).toBe("FORBIDDEN");
    const dismissed = act(s, W, "safety:dismiss", { suggestionId: first });
    expect(dismissed.state.safety.suggestions.some((x) => x.id === first)).toBe(false);
    expect(visibleFactFor(dismissed.facts[0]!, P1, dismissed.state)).toEqual([]);
    expect(codeOf(() => act(dismissed.state, W, "safety:dismiss", { suggestionId: first }))).toBe("NO_SUCH_SUGGESTION");
    // ACCEPT is saving its text into its list: the lists saved, it leaves the queue (a veil of the same words stays).
    const withVeil = { ...dismissed.state, safety: { ...dismissed.state.safety, suggestions: [...dismissed.state.safety.suggestions.slice(1), { id: "v", kind: "veil" as const, text: "line 1", ts: 1 }] } };
    const accepted = act(withVeil, W, "safety:lists", { lines: ["line 1", "line 2"], veils: [] }).state;
    expect(accepted.safety.suggestions.map((x) => `${x.kind} ${x.text}`).filter((x) => x.endsWith(" line 1") || x.endsWith(" line 2"))).toEqual(["veil line 1"]);
    expect(act(accepted, P2, "safety:suggest", { kind: "veil", text: "one more" }).state.safety.suggestions.at(-1)).toMatchObject({ text: "one more" });
  });

  it("a suggestion its list already holds queues nothing: the console would never show it, so it would wait unseen", () => {
    const listed = act(baseState(), W, "safety:lists", { lines: ["spiders"], veils: [] }).state;
    expect(act(listed, P1, "safety:suggest", { kind: "line", text: " spiders " }).facts).toEqual([]);
    // The same words as the other kind are a new suggestion.
    expect(act(listed, P1, "safety:suggest", { kind: "veil", text: "spiders" }).state.safety.suggestions).toMatchObject([{ kind: "veil", text: "spiders" }]);
  });
});

describe("CHECK-IN (SAF-04)", () => {
  it("players answer green, amber or red; the Warden sees only the tally, players only that it's open", () => {
    const open = act(baseState(), W, "safety:checkin", { open: true });
    const id = open.state.safety.checkin!.id;
    expect(visibleFactFor(open.facts[0]!, P1, open.state)).toEqual(open.facts);
    let s = act(open.state, P1, "safety:reply", { checkinId: id, level: "green" }).state;
    const red = act(s, P2, "safety:reply", { checkinId: id, level: "red" });
    expect(JSON.stringify(red.facts)).not.toContain("p2");
    s = red.state;
    expect(visibleStateFor(s, W).safety.checkin).toMatchObject({ id, green: 1, amber: 0, red: 1 });
    expect(visibleStateFor(s, P1).safety.checkin).toMatchObject({ id, green: 0, amber: 0, red: 0 });
    expect(visibleFactFor(red.facts[0]!, P1, s)).toEqual([]);

    expect(codeOf(() => act(s, P1, "safety:reply", { checkinId: "old", level: "amber" }))).toBe("NO_CHECKIN");
    expect(codeOf(() => act(s, W, "safety:reply", { checkinId: id, level: "amber" }))).toBe("FORBIDDEN");
    const closed = act(s, W, "safety:checkin", { open: false }).state;
    expect(closed.safety.checkin).toBeNull();
    expect(codeOf(() => act(closed, W, "safety:checkin", { open: false }))).toBe("NO_CHECKIN");
  });
});
