import { describe, expect, it } from "vitest";
import type { TRoomState } from "../src/entities.js";
import type { Fact } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { visibleFactFor, visibleHistoryFor, visibleStateFor } from "../src/visibility.js";
import { apply, baseState, character, codeOf, scripted } from "./fixtures.js";

// Issue #12 (COM-06…08): the Warden's mail to characters. p1 plays c1, p2 plays c2 (fixtures); the room is r1.

type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };
const P2: Who = { seatId: "p2", role: "player" };
let ids = 0;
const act = (s: TRoomState, who: Who, name: IntentName, payload: unknown) => {
  const facts = runIntent({ state: s, ...who, rng: scripted(), newId: () => `m${++ids}`, now: 7, pack: null }, name, payload);
  return { facts, state: facts.reduce((st, f) => apply(st, f), s) };
};
/** What one player's sockets get of these facts, judged as the gateway does. */
const sent = (facts: Fact[], who: Who, before: TRoomState) => {
  let s = before;
  return facts.flatMap((f) => {
    const after = apply(s, f);
    const out = visibleFactFor(f, who, after, s);
    s = after;
    return out;
  });
};
const FILE = { kind: "file", name: "manifest.pdf", url: "/uploads/r1/0f9d2c3e-1111-4222-8333-944455556666.mail.pdf", bytes: 1200 };
const IMAGE = { kind: "image", name: "keycard.png", alt: "A keycard", url: "/uploads/r1/0f9d2c3e-1111-4222-8333-944455556667.mail.png", bytes: 900 };
const secret = { to: ["c1"], from: " Weyland Corp ", subject: " ORDERS ", body: "SECRET ORDERS", attachments: [FILE, IMAGE] };

describe("mail (COM-06…08)", () => {
  it("the Warden sends to characters or ALL CREW, from WARDEN unless named; a player can't; bad recipients and files are refused", () => {
    ids = 0;
    const { facts } = act(baseState(), W, "comms:mail-send", secret);
    expect(facts).toEqual([{ t: "mail:sent", mail: { id: "m1", toCharacterIds: ["c1"], from: "Weyland Corp", subject: "ORDERS", body: "SECRET ORDERS", attachments: [{ ...FILE, alt: "" }, IMAGE], sentAt: 7, readBy: [] } }]);
    // ALL CREW: the characters in play on a seat now; c3 sits on no seat, c4 is dead.
    const s = baseState([{ t: "character:created", character: character("c3", null) }, { t: "character:created", character: { ...character("c4", "p2"), status: "dead" } }]);
    const all = act(s, W, "comms:mail-send", { to: "all", subject: "ALL HANDS" }).facts[0] as Extract<Fact, { t: "mail:sent" }>;
    expect(all.mail).toMatchObject({ toCharacterIds: ["c1", "c2"], from: "WARDEN", body: "", attachments: [] });
    expect(codeOf(() => act(baseState(), P1, "comms:mail-send", secret))).toBe("FORBIDDEN");
    expect(codeOf(() => act(s, W, "comms:mail-send", { ...secret, to: ["c4"] }))).toBe("NO_SUCH_CHARACTER");
    expect(codeOf(() => act(baseState([{ t: "character:assigned", characterId: "c1", seatId: null }, { t: "character:assigned", characterId: "c2", seatId: null }]), W, "comms:mail-send", { to: "all", subject: "X" }))).toBe("NO_CREW");
    // Another room's upload, a page, a deckplan's tile (not a mail's own file, which RECALL would delete): none is an attachment.
    for (const url of ["/uploads/r2/0f9d2c3e-1111-4222-8333-944455556666.mail.pdf", "/uploads/r1/0f9d2c3e-1111-4222-8333-944455556666.png", "https://evil.example/x.pdf", "/uploads/r1/0f9d2c3e-1111-4222-8333-944455556666.html"]) {
      expect(codeOf(() => act(baseState(), W, "comms:mail-send", { ...secret, attachments: [{ ...FILE, url }] }))).toMatch(/BAD_ATTACHMENT|ZodError/);
    }
    expect(codeOf(() => act(baseState(), W, "comms:mail-send", { ...secret, attachments: [{ ...IMAGE, kind: "file" }] }))).toBe("BAD_ATTACHMENT");
    expect(codeOf(() => act(baseState(), W, "comms:mail-send", { ...secret, attachments: [FILE, FILE, FILE, FILE, FILE] }))).toBe("ZodError");
    expect(codeOf(() => act(baseState(), W, "comms:mail-send", { ...secret, attachments: [{ ...FILE, bytes: 2 * 1024 * 1024 + 1 }] }))).toBe("ZodError");
    expect(codeOf(() => act(baseState(), W, "comms:mail-send", { ...secret, subject: "S".repeat(81) }))).toBe("ZodError");
    let full = baseState();
    for (let i = 0; i < 100; i++) full = act(full, W, "comms:mail-send", { to: ["c1"], subject: `M${i}` }).state;
    expect(codeOf(() => act(full, W, "comms:mail-send", { to: ["c1"], subject: "ONE MORE" }))).toBe("TOO_MANY_MAILS");
  });

  it("only its recipients ever receive a mail, live or in a resync; a recipient never learns who else got it", () => {
    ids = 0;
    const before = baseState();
    const { facts, state } = act(before, W, "comms:mail-send", { ...secret, to: ["c1", "c2"] });
    const toP1 = sent(facts, P1, before);
    expect(toP1).toEqual([{ t: "mail:sent", mail: expect.objectContaining({ toCharacterIds: ["c1"], subject: "ORDERS" }) }]);
    const solo = act(before, W, "comms:mail-send", secret);
    expect(JSON.stringify(sent(solo.facts, P2, before))).toBe("[]");
    expect(JSON.stringify(visibleStateFor(solo.state, P2))).not.toContain("SECRET ORDERS");
    expect(visibleStateFor(state, P1).mails).toEqual([expect.objectContaining({ id: "m1", toCharacterIds: ["c1"] })]);
    expect(solo.facts.flatMap((f) => visibleHistoryFor(f, P2, solo.state))).toEqual([]);
    expect(solo.facts.flatMap((f) => visibleHistoryFor(f, P1, solo.state))).toHaveLength(1);
    expect(visibleStateFor(state, W).mails).toEqual(state.mails);
  });

  it("a recipient opens it once; only they and the Warden hear of it; no one else can", () => {
    ids = 0;
    const { state } = act(baseState(), W, "comms:mail-send", { ...secret, to: ["c1", "c2"] });
    const read = act(state, P1, "comms:mail-read", { mailId: "m1" });
    expect(read.facts).toEqual([{ t: "mail:read", mailId: "m1", characterId: "c1" }]);
    expect(act(read.state, P1, "comms:mail-read", { mailId: "m1" }).facts).toEqual([]);
    expect(sent(read.facts, P1, state)).toEqual(read.facts);
    expect(sent(read.facts, P2, state)).toEqual([]);
    // Who else opened it is the Warden's alone.
    expect(visibleStateFor(read.state, P2).mails[0]!.readBy).toEqual([]);
    expect(visibleStateFor(read.state, W).mails[0]!.readBy).toEqual(["c1"]);
    const notTheirs = act(baseState(), W, "comms:mail-send", secret).state;
    expect(codeOf(() => act(notTheirs, P2, "comms:mail-read", { mailId: "m2" }))).toBe("NO_SUCH_MAIL");
    expect(codeOf(() => act(notTheirs, P2, "comms:mail-read", { mailId: "nope" }))).toBe("NO_SUCH_MAIL");
    expect(codeOf(() => act(read.state, W, "comms:mail-read", { mailId: "m1" }))).toBe("FORBIDDEN");
    // Replayed in a resync: the reader's own reading only.
    expect(read.facts.flatMap((f) => visibleHistoryFor(f, P2, read.state))).toEqual([]);
    expect(read.facts.flatMap((f) => visibleHistoryFor(f, P1, read.state))).toEqual(read.facts);
  });

  it("RECALL takes it from every inbox; a non-recipient hears nothing of it, now or replayed", () => {
    ids = 0;
    const { state } = act(baseState(), W, "comms:mail-send", secret);
    const gone = act(state, W, "comms:mail-recall", { mailId: "m1" });
    expect(gone.facts).toEqual([{ t: "mail:recalled", mailId: "m1" }]);
    expect(gone.state.mails).toEqual([]);
    expect(sent(gone.facts, P1, state)).toEqual(gone.facts);
    expect(sent(gone.facts, P2, state)).toEqual([]);
    expect(gone.facts.flatMap((f) => visibleHistoryFor(f, P1, gone.state))).toEqual([]);
    expect(codeOf(() => act(state, P1, "comms:mail-recall", { mailId: "m1" }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(gone.state, W, "comms:mail-recall", { mailId: "m1" }))).toBe("NO_SUCH_MAIL");
  });

  it("a mail is the character's: a new character on the seat starts with an empty inbox, and the mail goes where it goes", () => {
    ids = 0;
    const { state } = act(baseState(), W, "comms:mail-send", secret);
    // c1 dies: p1's inbox empties in the same event.
    const dead: Fact = { t: "character:status", characterId: "c1", status: "dead" };
    expect(sent([dead], P1, state).at(-1)).toEqual({ t: "mail:inbox", mails: [] });
    // c1 handed to p2: p2's inbox gains it, p1's loses it.
    const moved: Fact = { t: "character:assigned", characterId: "c1", seatId: "p2" };
    expect(sent([moved], P2, state).at(-1)).toEqual({ t: "mail:inbox", mails: [expect.objectContaining({ id: "m1", toCharacterIds: ["c1"] })] });
    expect(sent([moved], P1, state).at(-1)).toEqual({ t: "mail:inbox", mails: [] });
    // A change that leaves the seat's character alone sends no inbox.
    expect(sent([{ t: "character:patched", characterId: "c1", patch: { credits: 5 } }], P1, state).some((f) => f.t === "mail:inbox")).toBe(false);
    // Folded on the phone, every fact gives the same inbox as a fresh sync.
    let phone = visibleStateFor(state, P2);
    let server = state;
    for (const f of [moved, dead]) {
      const after = apply(server, f);
      for (const g of visibleFactFor(f, P2, after, server)) phone = apply(phone, g);
      server = after;
    }
    expect(phone.mails).toEqual(visibleStateFor(server, P2).mails);
    // A replay judges the mail by today's owner: handed to p2, c1's mail replays to p2 and not to p1; no inbox is replayed.
    const now = apply(state, moved);
    const past: Fact[] = [{ t: "mail:sent", mail: state.mails[0]! }];
    expect(past.flatMap((f) => visibleHistoryFor(f, P1, now))).toEqual([]);
    expect(past.flatMap((f) => visibleHistoryFor(f, P2, now)).map((f) => f.t)).toEqual(["mail:sent"]);
    expect([moved, dead].flatMap((f) => visibleHistoryFor(f, P2, now)).some((f) => f.t === "mail:inbox")).toBe(false);
  });
});
