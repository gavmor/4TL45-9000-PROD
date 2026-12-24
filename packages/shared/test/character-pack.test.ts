import { describe, expect, it } from "vitest";
import realJson from "../../../content-packs/generic/pack.json" with { type: "json" };
import packJson from "./bare-pack.js";
import { RollLog, type TCharacter, type TRoomState } from "../src/entities.js";
import { type Fact, replay } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { ContentPack, type TContentPack } from "../src/pack.js";
import type { Rng } from "../src/rules/dice.js";
import { visibleStateFor } from "../src/visibility.js";
import { ROOM, apply, codeOf, d100s, ev, faces, scripted } from "./fixtures.js";

// Creation with a pack that has tables (CRW-02, §5.12 steps 7–8): loadout, trinket and patch rolled in the open,
// and skills checked against the catalog and its prerequisites. The tables here are our own words, not the book's.

const T = (en: string) => ({ en });
const row = (n: number, title: string, effects: unknown[] = []) => ({ from: n, to: n, title: T(title), text: T(""), effects });
const generic = ContentPack.parse(packJson);
const full = ContentPack.parse({
  ...packJson,
  classes: [
    ...packJson.classes,
    { ...packJson.classes.find((c) => c.id === "teamster")!, id: "a-class-id-of-24-chars-x" },
    // A class whose own skill the catalog names, as a real one does.
    { ...packJson.classes.find((c) => c.id === "teamster")!, id: "rigger", skills: { fixed: [{ tier: "trained", skillId: "welding" }, { tier: "trained", skillId: null }], bonus: [[{ tier: "trained", count: 1 }]] } }
  ],
  skills: [
    { id: "welding", name: T("Welding"), tier: "trained", prereqs: [] },
    { id: "hull-repair", name: T("Hull Repair"), tier: "expert", prereqs: ["welding"] },
    { id: "shipwright", name: T("Shipwright"), tier: "master", prereqs: ["hull-repair"] }
  ],
  tables: {
    loadouts: {
      teamster: Array.from({ length: 10 }, (_, n) =>
        n === 3
          ? row(3, "Work suit", [
              { type: "armor", name: T("Work suit"), ap: 4, dr: 1 },
              { type: "weapon", name: T("Rivet gun"), damage: "1d10", woundType: "bleeding", antiArmor: false, capacity: 6, range: "close", shots: 9, spareMags: 1, notes: T("loud") },
              { type: "item", name: T("Thermos"), qty: 2 }
            ])
          : n === 5
            ? row(5, "Odd kit", [{ type: "item", name: T("Flask"), qty: 1 }, { type: "stress", amount: "1d5" }])
            : row(n, `Kit ${n}`)
      ),
      "a-class-id-of-24-chars-x": Array.from({ length: 10 }, (_, n) => row(n, `Long kit ${n}`, [{ type: "item", name: T("Crate"), qty: 1 }]))
    },
    trinkets: Array.from({ length: 100 }, (_, n) => row(n, `Keepsake ${n}`)),
    patches: Array.from({ length: 100 }, (_, n) => row(n, `Patch ${n}`))
  }
});

type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };

function lobby(): TRoomState {
  const seat = (id: string, role: "warden" | "player") => ({ id, displayName: id.toUpperCase(), role, connected: true, characterId: null });
  const facts: Fact[] = [{ t: "seat:joined", seat: seat("w", "warden") }, { t: "seat:joined", seat: seat("p1", "player") }, { t: "seat:joined", seat: seat("p2", "player") }];
  return replay(ROOM, facts.map((f, i) => ev(i + 1, f)));
}

let ids = 0;
function act(s: TRoomState, who: Who, name: IntentName, payload: unknown, rng: Rng = scripted(), pack: TContentPack = full) {
  const facts = runIntent({ state: s, ...who, rng, newId: () => `id${++ids}`, now: 5, pack }, name, payload);
  return { facts, state: facts.reduce((st, f, i) => apply(st, f, 1000 + i), s) };
}
const char = (s: TRoomState, id: string) => s.characters.find((c) => c.id === id) as TCharacter;
const roll = (id: string, step: string, extra = {}) => ({ characterId: id, step, ...extra });

/** P1's character with stats and saves rolled; `teamster` also picks the class. */
function creating(teamster: boolean | string = true, pack: TContentPack = full) {
  const created = act(lobby(), P1, "character:create", { name: "Kane" }, scripted(), pack);
  const id = (created.facts[0] as Extract<Fact, { t: "character:created" }>).character.id;
  let s = act(created.state, P1, "character:creation-roll", roll(id, "stats"), scripted(...faces(2, 3, 7, 8, 4, 6, 10, 10)), pack).state;
  s = act(s, P1, "character:creation-roll", roll(id, "saves"), scripted(...faces(4, 6, 7, 8, 2, 3)), pack).state;
  if (teamster) s = act(s, P1, "character:creation-class", { characterId: id, classId: teamster === true ? "teamster" : teamster }, scripted(), pack).state;
  return { id, state: s };
}

describe("pack rolls in creation (CRW-02, §5.12 step 8)", () => {
  it("the loadout is a d10 on the class's table, in the open; its gear lands on the sheet, never past a full magazine", () => {
    const { id, state } = creating();
    const { facts, state: after } = act(state, P1, "character:creation-roll", roll(id, "loadout"), scripted(3));
    const logged = facts.find((f): f is Extract<Fact, { t: "roll:logged" }> => f.t === "roll:logged")!.roll;
    expect(logged).toMatchObject({ kind: "creation", key: "loadout", formula: "d10", total: 3, tableRef: { table: "loadouts:teamster", entry: 3 }, visibility: "public" });
    const c = char(after, id);
    expect(c.armor).toEqual({ name: "Work suit", ap: 4, dr: 1, destroyed: false });
    expect(c.weapons).toMatchObject([{ name: "Rivet gun", damage: "1d10", woundType: "bleeding", capacity: 6, shots: 6, spareMags: 1, range: "close", notes: "loud" }]);
    expect(c.inventory).toMatchObject([{ name: "Thermos", qty: 2, notes: "" }]);
    // Another player sees the armor, as the roster always shows, but none of the kit.
    const seen = visibleStateFor(after, { seatId: "p2", role: "player" }).characters.find((x) => x.id === id)!;
    expect(seen).not.toHaveProperty("weapons");
    expect(seen).not.toHaveProperty("inventory");
  });

  it("a loadout re-roll replaces the gear whole; a trinket's, the keepsake; credits keep the loadout's choice (PRD #77)", () => {
    const { id, state } = creating();
    const kit = act(state, P1, "character:creation-roll", roll(id, "loadout"), scripted(3)).state;
    const again = char(act(kit, W, "character:creation-reroll", roll(id, "loadout"), scripted(5)).state, id);
    // Kit 5 carries a flask and nothing else: the work suit, the rivet gun and the thermos go; its Stress isn't gear.
    expect([again.armor, again.weapons, again.inventory.map((x) => x.name), again.stress.current, again.loadout]).toEqual([null, [], ["Flask"], 2, "rolled"]);
    const keepsake = act(kit, P1, "character:creation-roll", roll(id, "trinket"), scripted(...faces(7, 1))).state;
    const swap = act(keepsake, W, "character:creation-reroll", roll(id, "trinket"), scripted(...faces(2, 1)));
    const thrown = swap.facts.find((f): f is Extract<Fact, { t: "roll:logged" }> => f.t === "roll:logged")!.roll;
    expect([char(swap.state, id).trinket, char(keepsake, id).trinket === char(swap.state, id).trinket]).toEqual([`Keepsake ${thrown.total}`, false]);
    // Forgone for ×100, a credits re-roll is ×100 again.
    const forgone = act(state, P1, "character:creation-roll", roll(id, "credits", { forgoLoadout: true }), scripted(1, 1)).state;
    const more = char(act(forgone, W, "character:creation-reroll", roll(id, "credits"), scripted(2, 2)).state, id);
    expect([more.credits, more.loadout]).toEqual([600, "forgone"]);
  });

  it("the ×10 credits come with the loadout, before or after it; only the ×100 roll forgoes it (OQ-25, 2026-10-06)", () => {
    const { id, state } = creating();
    const credits = act(state, P1, "character:creation-roll", roll(id, "credits"), scripted(1, 1)).state;
    expect(char(credits, id)).toMatchObject({ credits: 40, loadout: null });
    expect(char(act(credits, P1, "character:creation-roll", roll(id, "loadout"), scripted(3)).state, id).inventory).toHaveLength(1);
    expect(codeOf(() => act(credits, P1, "character:creation-roll", roll(id, "credits", { forgoLoadout: true }), scripted(1, 1)))).toBe("ALREADY_ROLLED");
  });

  it("the loadout needs the class and comes once; forgoing it is the ×100 credits roll", () => {
    const noClass = creating(false);
    expect(codeOf(() => act(noClass.state, P1, "character:creation-roll", roll(noClass.id, "loadout")))).toBe("ROLL_FIRST");
    const { id, state } = creating();
    const once = act(state, P1, "character:creation-roll", roll(id, "loadout"), scripted(0)).state;
    expect(codeOf(() => act(once, P1, "character:creation-roll", roll(id, "loadout"), scripted(1)))).toBe("ALREADY_ROLLED");
    expect(codeOf(() => act(once, P1, "character:creation-roll", roll(id, "credits", { forgoLoadout: true }), scripted(1, 1)))).toBe("LOADOUT_DECIDED");
    const credits = act(state, P1, "character:creation-roll", roll(id, "credits", { forgoLoadout: true }), scripted(1, 1)).state;
    expect(char(credits, id).credits).toBe(400);
    expect(codeOf(() => act(credits, P1, "character:creation-roll", roll(id, "loadout"), scripted(0)))).toBe("LOADOUT_DECIDED");
  });

  it("the choice outlasts START SESSION, which clears the log of rolls (external review F-29)", () => {
    const start = (s: TRoomState) => apply(s, { t: "session:started", session: 1 });
    const { id, state } = creating();
    // A loadout, then a new session: no second loadout, and no ×100 on top of it.
    const kit = start(act(state, P1, "character:creation-roll", roll(id, "loadout"), scripted(3)).state);
    expect(kit.rolls).toEqual([]);
    expect(codeOf(() => act(kit, P1, "character:creation-roll", roll(id, "loadout"), scripted(3)))).toBe("ALREADY_ROLLED");
    expect(codeOf(() => act(kit, P1, "character:creation-roll", roll(id, "credits", { forgoLoadout: true }), scripted(1, 1)))).toBe("LOADOUT_DECIDED");
    expect(char(kit, id).inventory).toHaveLength(1);
    // ×100 first, then a new session: still no loadout.
    const forgone = start(act(state, P1, "character:creation-roll", roll(id, "credits", { forgoLoadout: true }), scripted(1, 1)).state);
    expect(codeOf(() => act(forgone, P1, "character:creation-roll", roll(id, "loadout"), scripted(3)))).toBe("LOADOUT_DECIDED");
    // The choice is the server's: no edit, not even the Warden's, changes it.
    expect(codeOf(() => act(forgone, W, "character:update", { characterId: id, patch: { loadout: null } }))).toBe("ZodError");
    // A character made before the field still reads it from the log.
    const rolled = act(state, P1, "character:creation-roll", roll(id, "loadout"), scripted(3)).state;
    const legacy = { ...rolled, characters: (rolled.characters as TCharacter[]).map(({ loadout: _, ...c }) => c) } as TRoomState;
    expect(codeOf(() => act(legacy, P1, "character:creation-roll", roll(id, "loadout"), scripted(3)))).toBe("ALREADY_ROLLED");
  });

  it("a pack can't hand out nameless gear: a sheet holding it would fail every later edit (external review F-20)", () => {
    const loadouts = (effects: unknown[]) => ({ ...packJson, tables: { loadouts: { teamster: [row(0, "Kit", effects)] } } });
    expect(ContentPack.safeParse(loadouts([{ type: "item", name: T(" "), qty: 1 }])).success).toBe(false);
    expect(ContentPack.safeParse(loadouts([{ type: "weapon", name: T(""), damage: "1d5", woundType: "blunt", antiArmor: false, capacity: null, range: null, shots: null, spareMags: 0 }])).success).toBe(false);
    expect(ContentPack.safeParse(loadouts([{ type: "item", name: T("Crate"), qty: 1 }])).success).toBe(true);
  });

  it("a loadout lands only its gear: any other effect in the entry leaves the sheet, and the dice, alone", () => {
    const { id, state } = creating();
    const { facts, state: after } = act(state, P1, "character:creation-roll", roll(id, "loadout"), scripted(5, 4));
    expect(char(after, id).inventory.map((x) => x.name)).toEqual(["Flask"]);
    expect(char(after, id).stress).toEqual(char(state, id).stress);
    expect(facts.filter((f) => f.t === "roll:logged")).toHaveLength(1);
  });

  it("a loadout roll keeps to the roll contract for the longest class id a pack allows", () => {
    const { id, state } = creating("a-class-id-of-24-chars-x");
    const { facts } = act(state, P1, "character:creation-roll", roll(id, "loadout"), scripted(2));
    const logged = facts.find((f): f is Extract<Fact, { t: "roll:logged" }> => f.t === "roll:logged")!.roll;
    expect(logged.tableRef).toEqual({ table: "loadouts:a-class-id-of-24-chars-x", entry: 2 });
    expect(() => RollLog.parse(logged)).not.toThrow();
  });

  it("trinket and patch are a d100 each, once, and their entry lands on the sheet; the generic pack has no tables", () => {
    const { id, state } = creating();
    const t = act(state, P1, "character:creation-roll", roll(id, "trinket"), scripted(...d100s(42)));
    expect(char(t.state, id).trinket).toBe("Keepsake 42");
    expect(t.facts[0]).toMatchObject({ t: "roll:logged", roll: { key: "trinket", formula: "d100", tableRef: { table: "trinkets", entry: 42 } } });
    const p = act(t.state, P1, "character:creation-roll", roll(id, "patch"), scripted(...d100s(0)));
    expect(char(p.state, id).patch).toBe("Patch 0");
    expect(codeOf(() => act(p.state, P1, "character:creation-roll", roll(id, "trinket"), scripted(...d100s(7))))).toBe("ALREADY_ROLLED");

    const plain = creating(true, generic);
    for (const step of ["loadout", "trinket", "patch"]) {
      expect(codeOf(() => act(plain.state, P1, "character:creation-roll", roll(plain.id, step), scripted(1, 1), generic))).toBe("NO_TABLE");
    }
  });

  it("SHEET LOCK: a creating player can't reset credits, trinket or patch to roll them again; typed by hand without a table", () => {
    const { id, state } = creating();
    let s = apply(state, { t: "room:settings", settings: { ...state.room.settings, sheetLock: true } });
    s = act(s, P1, "character:creation-roll", roll(id, "credits"), scripted(...faces(1, 1))).state;
    s = act(s, P1, "character:creation-roll", roll(id, "trinket"), scripted(...d100s(42))).state;
    s = act(s, P1, "character:creation-roll", roll(id, "patch"), scripted(...d100s(7))).state;
    for (const patch of [{ credits: 0 }, { trinket: "" }, { patch: "" }, { trinket: "My lucky die" }]) {
      expect(codeOf(() => act(s, P1, "character:update", { characterId: id, patch }))).toBe("LOCKED");
    }
    // Unchanged values ride along (the kit step sends them whole), and the Warden may change any of them.
    expect(act(s, P1, "character:update", { characterId: id, patch: { trinket: "Keepsake 42" } }).facts).toHaveLength(1);
    expect(char(act(s, W, "character:update", { characterId: id, patch: { credits: 0 } }).state, id).credits).toBe(0);
    // A pack with no tables types the kit by hand, lock or not.
    const plain = creating(true, generic);
    const lockedPlain = apply(plain.state, { t: "room:settings", settings: { ...plain.state.room.settings, sheetLock: true } });
    expect(char(act(lockedPlain, P1, "character:update", { characterId: plain.id, patch: { trinket: "My lucky die" } }, scripted(), generic).state, plain.id).trinket).toBe("My lucky die");
  });
});

describe("the catalog fits the sheet", () => {
  it("a skill name past 40 characters is refused when the pack loads, since a sheet could never take it", () => {
    const long = { ...packJson, skills: [{ id: "long", name: T("S".repeat(41)), tier: "trained", prereqs: [] }] };
    expect(ContentPack.safeParse(long).success).toBe(false);
    expect(ContentPack.safeParse({ ...long, skills: [{ ...long.skills[0], name: T("S".repeat(40)) }] }).success).toBe(true);
  });
});

describe("the class's skills at a player's COMMIT (Q-01, 2026-10-06)", () => {
  it("under SHEET LOCK a player's character takes exactly its class's skills; the Warden may make any sheet", () => {
    const { id, state } = creating(true, generic);
    const ready = act(state, P1, "character:creation-roll", roll(id, "health"), scripted(4), generic).state;
    const locked = apply(ready, { t: "room:settings", settings: { ...ready.room.settings, sheetLock: true } });
    const typed = (tiers: string[]) =>
      act(locked, P1, "character:update", { characterId: id, patch: { skills: tiers.map((tier, i) => ({ id: `k${i}`, name: `Skill ${i}`, tier, packRef: null })) } }, scripted(), generic).state;
    const commit = (s: TRoomState, who: Who = P1) => () => act(s, who, "character:commit", { characterId: id }, scripted(), generic);
    // The generic Teamster's package: two trained, then one trained and one expert.
    expect(codeOf(commit(locked))).toBe("SKILL_BUDGET");
    expect(codeOf(commit(typed(Array<string>(30).fill("trained"))))).toBe("SKILL_BUDGET");
    expect(codeOf(commit(typed(["trained", "trained", "trained", "expert"])))).toBe("OK");
    expect(codeOf(commit(locked, W))).toBe("OK");
    // With the lock off, the table's own call.
    expect(codeOf(commit(ready))).toBe("OK");
  });
});

describe("the public pack's skill tree (PRD #85)", () => {
  it("names every class skill, and each expert or master skill is led to by skills one tier below", () => {
    const real = ContentPack.parse(realJson);
    const tier = (id: string | null) => real.skills.find((d) => d.id === id)?.tier;
    expect(real.skills.length).toBeGreaterThan(0);
    for (const c of real.classes) for (const f of c.skills.fixed) if (f.skillId !== null) expect([c.id, f.skillId, tier(f.skillId)]).toEqual([c.id, f.skillId, f.tier]);
    const below = { trained: undefined, expert: "trained", master: "expert" } as const;
    for (const d of real.skills) {
      expect([d.id, d.prereqs.length > 0]).toEqual([d.id, d.tier !== "trained"]);
      for (const q of d.prereqs) expect([d.id, q, tier(q)]).toEqual([d.id, q, below[d.tier]]);
      // Both languages, and no description: the book's wording stays out of the public pack.
      expect([d.id, !!d.name.es, d.description]).toEqual([d.id, true, undefined]);
    }
  });
});

describe("skills against the catalog (§5.12 step 7)", () => {
  const named = (ref: string | null) => full.skills.find((x) => x.id === ref)?.name.en ?? "Homebrew";
  const skill = (packRef: string | null, tier: "trained" | "expert" | "master", name = named(packRef)) => ({ id: `s-${packRef ?? name}`, name, tier, packRef });

  it("a catalog skill exists at its tier and has a prerequisite on the sheet; players pick only from the catalog", () => {
    const { id, state } = creating();
    const update = (who: Who, skills: unknown[], pack: TContentPack = full) => () => act(state, who, "character:update", { characterId: id, patch: { skills } }, scripted(), pack);
    expect(codeOf(update(P1, [skill("hull-repair", "expert")]))).toBe("MISSING_PREREQ");
    expect(codeOf(update(P1, [skill("welding", "trained"), skill("shipwright", "master")]))).toBe("MISSING_PREREQ");
    expect(codeOf(update(P1, [skill("welding", "expert")]))).toBe("NO_SUCH_SKILL");
    expect(codeOf(update(P1, [skill("lockpicking", "trained")]))).toBe("NO_SUCH_SKILL");
    expect(codeOf(update(P1, [skill(null, "trained")]))).toBe("NO_SUCH_SKILL");

    const chain = [skill("welding", "trained"), skill("hull-repair", "expert"), skill("shipwright", "master")];
    expect(char(update(P1, chain)().state, id).skills.map((k) => k.packRef)).toEqual(["welding", "hull-repair", "shipwright"]);
    // The Warden may add a homebrew skill by name; the generic pack has no catalog, so free text is fine there.
    expect(char(update(W, [...chain, skill(null, "expert")])().state, id).skills).toHaveLength(4);
    expect(char(update(P1, [skill(null, "trained")], generic)().state, id).skills).toHaveLength(1);
  });

  it("a Warden's override takes a catalog skill at any tier without its prerequisites, and spends none of the class's budget (CRW-11)", () => {
    const { id, state } = creating();
    const over = (packRef: string, tier: "trained" | "expert" | "master") => ({ ...skill(packRef, tier), override: true });
    const update = (who: Who, skills: unknown[], s = state) => () => act(s, who, "character:update", { characterId: id, patch: { skills } });
    expect(char(update(W, [over("shipwright", "master"), over("welding", "expert")])().state, id).skills).toHaveLength(2);
    // Unmarked, the Warden's skill needs nothing that leads to it (PRD #86), but its tier is the catalog's; a player
    // never marks one; the name is still the catalog's.
    expect(codeOf(update(W, [skill("shipwright", "master")]))).toBe("OK");
    expect(codeOf(update(W, [skill("welding", "expert")]))).toBe("NO_SUCH_SKILL");
    expect(codeOf(update(P1, [over("welding", "trained")]))).toBe("FORBIDDEN");
    expect(codeOf(update(W, [{ ...over("welding", "trained"), name: "Weld" }]))).toBe("NO_SUCH_SKILL");

    const { id: gid, state: g } = creating(true, generic);
    const ready = act(g, P1, "character:creation-roll", roll(gid, "health"), scripted(4), generic).state;
    const locked = apply(ready, { t: "room:settings", settings: { ...ready.room.settings, sheetLock: true } });
    const own = ["trained", "trained", "trained", "expert"].map((tier, i) => ({ id: `k${i}`, name: `Skill ${i}`, tier, packRef: null }));
    const gift = { id: "gift", name: "Gift", tier: "master", packRef: null, override: true };
    const s = act(locked, W, "character:update", { characterId: gid, patch: { skills: [...own, gift] } }, scripted(), generic).state;
    expect(codeOf(() => act(s, P1, "character:commit", { characterId: gid }, scripted(), generic))).toBe("OK");
  });

  it("a player's marked skill stays as the Warden gave it, and leads to none of the player's picks unless the class names it (CRW-11)", () => {
    const { id, state } = creating();
    const gift = { ...skill("welding", "trained"), override: true };
    const s = act(state, W, "character:update", { characterId: id, patch: { skills: [gift] } }).state;
    const player = (skills: unknown[], from = s) => () => act(from, P1, "character:update", { characterId: id, patch: { skills } });
    // Rewritten under its mark, it is no gift: refused. It once went through as a master skill with no prerequisite.
    expect(codeOf(player([{ ...gift, name: "Shipwright", tier: "master", packRef: "shipwright" }]))).toBe("FORBIDDEN");
    expect(codeOf(player([{ ...gift, tier: "expert" }]))).toBe("FORBIDDEN");
    // Kept as given it stays, but the book's picks still need the book's prerequisites, as the wizard's tree has it.
    expect(codeOf(player([gift]))).toBe("OK");
    expect(codeOf(player([gift, skill("hull-repair", "expert")]))).toBe("MISSING_PREREQ");
    // Its mark dropped in the patch, it is still the Warden's gift, the sheet says: no pick builds on it (R-008).
    expect(codeOf(player([{ ...gift, override: undefined }, skill("hull-repair", "expert")]))).toBe("MISSING_PREREQ");
    // The Warden may still build on it.
    expect(codeOf(() => act(s, W, "character:update", { characterId: id, patch: { skills: [gift, skill("hull-repair", "expert")] } }))).toBe("OK");

    // A class's own skill, given at another tier, is still the class's: the picks it leads to stand.
    const rigger = creating("rigger");
    const own = { ...skill("welding", "expert"), override: true };
    const r = act(rigger.state, W, "character:update", { characterId: rigger.id, patch: { skills: [own] } }).state;
    expect(codeOf(() => act(r, P1, "character:update", { characterId: rigger.id, patch: { skills: [own, skill("hull-repair", "expert")] } }))).toBe("OK");
  });

  it("a player can't drop the prerequisite a kept skill stands on; a skill that never had one stays editable (§5.5, R-009)", () => {
    const { id, state } = creating();
    const update = (who: Who, skills: unknown[], from: TRoomState) => () => act(from, who, "character:update", { characterId: id, patch: { skills } });
    const both = act(state, P1, "character:update", { characterId: id, patch: { skills: [skill("welding", "trained"), skill("hull-repair", "expert")] } }).state;
    expect(codeOf(update(P1, [skill("hull-repair", "expert")], both))).toBe("MISSING_PREREQ");
    // The Warden's same edit stands.
    expect(codeOf(update(W, [{ ...skill("hull-repair", "expert"), override: true }], both))).toBe("OK");
    // A sheet that held Hull Repair without Welding before (an old one) keeps it through a player's edit.
    const old = apply(state, { t: "character:patched", characterId: id, patch: { skills: [skill("hull-repair", "expert")] } });
    expect(codeOf(update(P1, [skill("hull-repair", "expert")], old))).toBe("OK");
  });

  it("a player keeps what is already on the sheet (the Warden's homebrew, a skill from before the catalog) and only new picks are checked", () => {
    const { id, state } = creating();
    const homebrew = skill(null, "expert", "Zero-G Ballet");
    const warden = act(state, W, "character:update", { characterId: id, patch: { skills: [homebrew] } }).state;
    const next = act(warden, P1, "character:update", { characterId: id, patch: { skills: [homebrew, skill("welding", "trained")] } }).state;
    expect(char(next, id).skills.map((k) => k.name)).toEqual(["Zero-G Ballet", "Welding"]);
    // Changing a kept skill is a new pick: a homebrew one renamed by a player is refused.
    expect(codeOf(() => act(warden, P1, "character:update", { characterId: id, patch: { skills: [{ ...homebrew, name: "Zero-G Tango" }] } }))).toBe("NO_SUCH_SKILL");
  });

  it("a catalog skill carries the catalog's name: one taken under another name is refused", () => {
    const { id, state } = creating();
    expect(codeOf(() => act(state, P1, "character:update", { characterId: id, patch: { skills: [skill("welding", "trained", "Gunnery")] } }))).toBe("NO_SUCH_SKILL");
  });
});
