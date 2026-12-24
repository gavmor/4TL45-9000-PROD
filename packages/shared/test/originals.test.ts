import { describe, expect, it } from "vitest";
import generic from "../../../content-packs/generic/pack.json" with { type: "json" };
import type { TPrompt, TRoomState } from "../src/entities.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { ContentPack, entryAt, tablesOf } from "../src/pack.js";
import type { Rng } from "../src/rules/index.js";
import { apply, baseState, d100s, faces, scripted } from "./fixtures.js";

// PRD #91: the public pack's own tables (our ideas, words and effects on the 1e dice), the book's pages beside them,
// and THE BOOK, where a room plays the book's tables and the terminal fills in nothing.

const pack = ContentPack.parse(generic);
const covers = (entries: { from: number; to: number }[] | undefined, lo: number, hi: number) =>
  Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).every((n) => (entries ?? []).filter((e) => n >= e.from && n <= e.to).length === 1);

describe("the public pack's own tables (PRD #91)", () => {
  it("cover every die: panic 1–20, each wound kind 0–9, death 0–9, each once; every entry in English and Spanish", () => {
    const t = pack.tables;
    expect(covers(t.panic, 1, 20)).toBe(true);
    expect(covers(t.death, 0, 9)).toBe(true);
    for (const kind of ["blunt", "bleeding", "gunshot", "fire", "gore"] as const) expect(covers(t.wounds?.[kind], 0, 9)).toBe(true);
    const entries = [...(t.panic ?? []), ...(t.death ?? []), ...Object.values(t.wounds ?? {}).flat()];
    expect(entries).toHaveLength(74);
    for (const e of entries) for (const text of [e.title, e.text]) expect(text.es, text.en).toBeTruthy();
  });

  it("give every class its trauma text, and name the book's page for each table", () => {
    for (const c of pack.classes) expect(c.trauma.text?.es, c.id).toBeTruthy();
    expect(pack.book?.pages).toMatchObject({ panic: "21", wounds: "29", death: "29", trauma: "4–5" });
  });
});

type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };
let ids = 0;
const act = (s: TRoomState, who: Who, name: IntentName, payload: unknown, rng: Rng = scripted()) => {
  const facts = runIntent({ state: s, ...who, rng, newId: () => `o${++ids}`, now: 9, pack }, name, payload);
  return facts.reduce((st, f, i) => apply(st, f, 4000 + i), s);
};
const prompts = (s: TRoomState) => s.prompts as TPrompt[];

/** c1 at 15 Stress with a panic check due, from a critical failure; then the d20 lands on 7. */
function panicked(s0: TRoomState) {
  let s = apply(apply(s0, { t: "session:started", session: 1 }), { t: "character:patched", characterId: "c1", patch: { classId: "teamster", stress: { current: 15, min: 2 }, stats: { strength: 35, speed: 35, intellect: 30, combat: 33 } } });
  s = act(s, P1, "roll:check", { characterId: "c1", kind: "stat", key: "strength", skillId: "s1" }, scripted(...d100s(55)));
  s = act(s, W, "prompt:resolve", { promptId: prompts(s).find((p) => p.kind === "panic")!.id, action: "confirm" }, scripted(...faces(7)));
  return prompts(s).find((p) => p.kind === "panic" && p.payload.stage === "effects")!;
}

describe("THE BOOK (PRD #91)", () => {
  it("a room on the terminal's tables gets the entry's effects; one playing the book gets the entry number alone", () => {
    expect(tablesOf(pack, { bookTables: true })).toEqual({});
    expect(tablesOf(pack, {})).toBe(pack.tables);
    const ours = panicked(baseState());
    expect(ours.payload).toMatchObject({ entry: 7, effects: entryAt(pack.tables.panic, 7)!.effects });
    expect((ours.payload.effects as unknown[]).length).toBeGreaterThan(0);
    const book = panicked(apply(baseState(), { t: "room:settings", settings: { ...baseState().room.settings, bookTables: true } }));
    expect(book.payload).toMatchObject({ entry: 7, effects: [] });
  });
});
