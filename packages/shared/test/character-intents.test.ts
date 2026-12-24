import { describe, expect, it } from "vitest";
import packJson from "./bare-pack.js";
import type { TCharacter, TRoomState } from "../src/entities.js";
import { PLAY_FIELDS, keepMark } from "../src/character-intents.js";
import { type Fact, replay } from "../src/facts.js";
import { type IntentName, runIntent } from "../src/intents.js";
import { ContentPack } from "../src/pack.js";
import type { Rng } from "../src/rules/dice.js";
import { visibleStateFor } from "../src/visibility.js";
import { ROOM, apply, codeOf, ev, faces, scripted } from "./fixtures.js";

// Characters through the intent contract (PRD §5.12, CRW-01…03, CRW-05, CRW-07): creation in the book's order,
// every die on the server, SHEET LOCK, assign and claim.

const pack = ContentPack.parse(packJson);
type Who = { seatId: string; role: "warden" | "player" };
const W: Who = { seatId: "w", role: "warden" };
const P1: Who = { seatId: "p1", role: "player" };
const P2: Who = { seatId: "p2", role: "player" };

/** A lobby with the Warden and two players, no characters yet. */
function lobby(locked = false): TRoomState {
  const seat = (id: string, role: "warden" | "player") => ({ id, displayName: id.toUpperCase(), role, connected: true, characterId: null });
  const facts: Fact[] = [
    { t: "seat:joined", seat: seat("w", "warden") },
    { t: "seat:joined", seat: seat("p1", "player") },
    { t: "seat:joined", seat: seat("p2", "player") },
    { t: "room:settings", settings: { ...ROOM.settings, sheetLock: locked } }
  ];
  return replay(ROOM, facts.map((f, i) => ev(i + 1, f)));
}

let ids = 0;
/** Runs an intent and folds its facts, as the server does; returns both. */
function act(s: TRoomState, who: Who, name: IntentName, payload: unknown, rng: Rng = scripted()) {
  const facts = runIntent({ state: s, ...who, rng, newId: () => `id${++ids}`, now: 5, pack }, name, payload);
  return { facts, state: facts.reduce((st, f, i) => apply(st, f, 1000 + i), s) };
}
const char = (s: TRoomState, id: string) => s.characters.find((c) => c.id === id) as TCharacter;

/** Stats 30/40/35/45 and saves 20/25/15 from 2d10s (+25 and +10), then Max Health 1d10+10 = 15. */
const STATS = faces(2, 3, 7, 8, 4, 6, 10, 10);
const SAVES = faces(4, 6, 7, 8, 2, 3);
const RIFLE = { id: "w1", name: "Rifle", damage: "1d10", woundType: "gunshot", antiArmor: false, shots: 5, capacity: 5, spareMags: 2, range: "long", notes: "" };

/** Creates for P1 and rolls stats and saves, the way the wizard starts. */
function rolledFor(who: Who = P1) {
  const created = act(lobby(), who, "character:create", { name: "Ripley" });
  const id = (created.facts[0] as Extract<Fact, { t: "character:created" }>).character.id;
  const stats = act(created.state, who, "character:creation-roll", { characterId: id, step: "stats" }, scripted(...STATS));
  const saves = act(stats.state, who, "character:creation-roll", { characterId: id, step: "saves" }, scripted(...SAVES));
  return { id, state: saves.state, statsFacts: stats.facts };
}

describe("creating a character", () => {
  it("a player creates their own: it's in creation, linked to their seat; one live character per seat", () => {
    const { facts, state } = act(lobby(), P1, "character:create", { name: "Ripley", pronouns: " she\u0000" });
    const c = (facts[0] as Extract<Fact, { t: "character:created" }>).character;
    expect(c).toMatchObject({ seatId: "p1", status: "creating", name: "Ripley", pronouns: "she", classId: "", stress: { current: 2, min: 2 } });
    expect(state.seats.find((x) => x.id === "p1")!.characterId).toBe(c.id);
    expect(codeOf(() => act(state, P1, "character:create", {}))).toBe("HAS_CHARACTER");
    expect(codeOf(() => act(lobby(), P1, "character:create", { seatId: "p2" }))).toBe("FORBIDDEN");
    // Unnamed, it takes the seat's callsign.
    expect((act(lobby(), P2, "character:create", {}).facts[0] as Extract<Fact, { t: "character:created" }>).character.name).toBe("P2");
  });

  it("rolls stats, then saves, in the open; each step once", () => {
    const { id, state, statsFacts } = rolledFor();
    expect(char(state, id).stats).toEqual({ strength: 30, speed: 40, intellect: 35, combat: 45 });
    expect(char(state, id).saves).toEqual({ sanity: 20, fear: 25, body: 15 });
    const logs = statsFacts.filter((f) => f.t === "roll:logged").map((f) => (f as Extract<Fact, { t: "roll:logged" }>).roll);
    expect(logs).toHaveLength(4);
    expect(logs[0]).toMatchObject({ kind: "creation", key: "strength", formula: "2d10+25", dice: [2, 3], total: 30, visibility: "public", characterId: id, seatId: "p1" });
    expect(codeOf(() => act(state, P1, "character:creation-roll", { characterId: id, step: "stats" }, scripted(...STATS)))).toBe("ALREADY_ROLLED");
  });

  it("a Teamster, start to finish, matches vector 30 and commits", () => {
    const { id, state } = rolledFor();
    expect(codeOf(() => act(state, P1, "character:commit", { characterId: id }))).toBe("INCOMPLETE");
    const cls = act(state, P1, "character:creation-class", { characterId: id, classId: "teamster" });
    expect(char(cls.state, id)).toMatchObject({
      classId: "teamster",
      stats: { strength: 35, speed: 45, intellect: 40, combat: 50 },
      saves: { sanity: 30, fear: 35, body: 25 },
      wounds: { current: 0, max: 2 }
    });
    expect(codeOf(() => act(cls.state, P1, "character:creation-class", { characterId: id, classId: "marine" }))).toBe("ALREADY_CHOSEN");
    const hp = act(cls.state, P1, "character:creation-roll", { characterId: id, step: "health" }, scripted(...faces(5)));
    expect(char(hp.state, id).health).toEqual({ current: 15, max: 15 });
    const credits = act(hp.state, P1, "character:creation-roll", { characterId: id, step: "credits" }, scripted(...faces(3, 4)));
    expect(char(credits.state, id).credits).toBe(70);
    const done = act(credits.state, P1, "character:commit", { characterId: id });
    expect(char(done.state, id).status).toBe("active");
    expect(codeOf(() => act(done.state, P1, "character:creation-roll", { characterId: id, step: "credits" }))).toBe("NOT_CREATING");
  });

  it("an Android picking Speed matches vector 31; a pick the class doesn't offer is refused", () => {
    const { id, state } = rolledFor();
    expect(codeOf(() => act(state, P1, "character:creation-class", { characterId: id, classId: "android", picks: ["speed", "combat"] }))).toBe("BAD_PICKS");
    expect(codeOf(() => act(state, P1, "character:creation-class", { characterId: id, classId: "android" }))).toBe("BAD_PICKS");
    expect(codeOf(() => act(state, P1, "character:creation-class", { characterId: id, classId: "pilot" }))).toBe("NO_SUCH_CLASS");
    const a = act(state, P1, "character:creation-class", { characterId: id, classId: "android", picks: ["speed"] });
    expect(char(a.state, id)).toMatchObject({ stats: { intellect: 55, speed: 30 }, saves: { fear: 85 }, wounds: { max: 3 } });
  });

  it("the class comes after the rolls, as the book orders it", () => {
    const { state } = act(lobby(), P1, "character:create", {});
    const id = state.characters[0]!.id;
    expect(codeOf(() => act(state, P1, "character:creation-class", { characterId: id, classId: "marine" }))).toBe("ROLL_FIRST");
  });

  it("nobody rolls for someone else's character, except the Warden", () => {
    const { id, state } = rolledFor();
    expect(codeOf(() => act(state, P2, "character:creation-roll", { characterId: id, step: "health" }))).toBe("FORBIDDEN");
    expect(act(state, W, "character:creation-roll", { characterId: id, step: "health" }, scripted(0)).facts.some((f) => f.t === "roll:logged")).toBe(true);
  });
});

describe("re-roll and RESTART (issue #7, PRD #77)", () => {
  const LOW = faces(1, 1, 1, 1, 1, 1, 1, 1);
  it("a player re-rolls one step once, at once and in the open; after the class, only the dice change", () => {
    const { id, state } = rolledFor();
    const teamster = act(state, P1, "character:creation-class", { characterId: id, classId: "teamster" }).state;
    // Not thrown yet: nothing to throw again.
    expect(codeOf(() => act(teamster, P1, "character:creation-reroll", { characterId: id, step: "health" }))).toBe("ROLL_FIRST");
    const again = act(teamster, P1, "character:creation-reroll", { characterId: id, step: "stats" }, scripted(...LOW));
    // 2d10+25 = 27 each, with the Teamster's +5 kept: 32.
    expect(char(again.state, id).stats).toEqual({ strength: 32, speed: 32, intellect: 32, combat: 32 });
    expect(char(again.state, id).saves).toEqual(char(teamster, id).saves);
    expect(again.facts.filter((f) => f.t === "roll:logged").map((f) => (f as Extract<Fact, { t: "roll:logged" }>).roll)).toMatchObject(Array(4).fill({ kind: "creation", visibility: "public" }));
    // Spent: no second one, whichever step.
    expect(codeOf(() => act(again.state, P1, "character:creation-reroll", { characterId: id, step: "saves" }))).toBe("REROLL_SPENT");
    // The Warden's re-rolls are theirs to make, never the player's one.
    const warden = act(again.state, W, "character:creation-reroll", { characterId: id, step: "saves" }, scripted(...faces(1, 1, 1, 1, 1, 1)));
    expect(char(warden.state, id).saves).toEqual({ sanity: 22, fear: 22, body: 22 });
    expect(codeOf(() => act(again.state, P2, "character:creation-reroll", { characterId: id, step: "stats" }))).toBe("FORBIDDEN");
  });

  it("a player's RESTART waits for the Warden: CONFIRM starts creation from zero, HOLD drops it; the Warden's is at once", () => {
    const { id, state } = rolledFor();
    const asked = act(state, P1, "character:creation-restart", { characterId: id });
    const prompt = (asked.facts[0] as Extract<Fact, { t: "prompt:raised" }>).prompt;
    expect(prompt).toMatchObject({ kind: "creationRestart", characterId: id });
    // Nothing changed yet; the player sees their own request, another player doesn't.
    expect(char(asked.state, id).stats.strength).toBe(30);
    expect(visibleStateFor(asked.state, P1).prompts.map((p) => p.id)).toEqual([prompt.id]);
    expect(visibleStateFor(asked.state, P2).prompts).toEqual([]);
    // A repeat adds nothing.
    expect(act(asked.state, P1, "character:creation-restart", { characterId: id }).facts).toEqual([]);
    expect(act(asked.state, W, "prompt:resolve", { promptId: prompt.id, action: "hold" }).state.prompts).toEqual([]);
    const spent = act(asked.state, P1, "character:creation-reroll", { characterId: id, step: "stats" }, scripted(...LOW)).state;
    const fresh = char(act(spent, W, "prompt:resolve", { promptId: prompt.id, action: "confirm" }).state, id);
    expect(fresh).toMatchObject({ status: "creating", name: "Ripley", classId: "", stats: { strength: 0, speed: 0, intellect: 0, combat: 0 }, saves: { sanity: 0, fear: 0, body: 0 }, health: { max: 0 }, dice: null });
    // A spent re-roll stays spent.
    expect(fresh.rerolled).toBe(true);
    // The Warden restarts at once, answering a waiting request; a committed character can't go back.
    const direct = act(asked.state, W, "character:creation-restart", { characterId: id }).state;
    expect([char(direct, id).stats.strength, direct.prompts]).toEqual([0, []]);
    const done = { ...asked.state, characters: asked.state.characters.map((c) => ({ ...c, status: "active" as const })) };
    expect(codeOf(() => act(done, W, "prompt:resolve", { promptId: prompt.id, action: "confirm" }))).toBe("NOT_CREATING");
    expect(codeOf(() => act(done, P1, "character:creation-restart", { characterId: id }))).toBe("NOT_CREATING");
  });

  it("the dice a re-roll replaces are the server's alone: an edit can't set them", () => {
    const { id, state } = rolledFor();
    expect(codeOf(() => act(state, W, "character:update", { characterId: id, patch: { rerolled: false } }))).toBe("ZodError");
    expect(codeOf(() => act(state, W, "character:update", { characterId: id, patch: { dice: null } }))).toBe("ZodError");
  });
});

describe("editing a sheet (CRW-03)", () => {
  /** P1's committed Teamster, in a room whose SHEET LOCK is `locked`. */
  function committed(locked: boolean) {
    const { id, state } = rolledFor();
    let s = act(state, P1, "character:creation-class", { characterId: id, classId: "teamster" }).state;
    s = act(s, P1, "character:creation-roll", { characterId: id, step: "health" }, scripted(...faces(5))).state;
    s = act(s, P1, "character:commit", { characterId: id }).state;
    return { id, state: apply(s, { t: "room:settings", settings: { ...s.room.settings, sheetLock: locked } }) };
  }

  it("players edit their trackables any time, and their core fields only while unlocked", () => {
    const locked = committed(true);
    expect(char(act(locked.state, P1, "character:update", { characterId: locked.id, patch: { stress: { current: 5, min: 2 }, notes: "hi" } }).state, locked.id)).toMatchObject({ stress: { current: 5 }, notes: "hi" });
    expect(codeOf(() => act(locked.state, P1, "character:update", { characterId: locked.id, patch: { stats: { strength: 99, speed: 45, intellect: 40, combat: 50 } } }))).toBe("LOCKED");
    expect(codeOf(() => act(locked.state, P1, "character:update", { characterId: locked.id, patch: { health: { current: 15, max: 20 } } }))).toBe("LOCKED");
    expect(codeOf(() => act(locked.state, P1, "character:update", { characterId: locked.id, patch: { stress: { current: 5, min: 3 } } }))).toBe("LOCKED");
    // The same Health with a new current is a trackable edit.
    expect(act(locked.state, P1, "character:update", { characterId: locked.id, patch: { health: { current: 9, max: 15 } } }).facts).toHaveLength(1);
    // The Warden edits anything, lock or not.
    expect(act(locked.state, W, "character:update", { characterId: locked.id, patch: { stats: { strength: 99, speed: 45, intellect: 40, combat: 50 } } }).facts).toHaveLength(1);
    const open = committed(false);
    expect(act(open.state, P1, "character:update", { characterId: open.id, patch: { stats: { strength: 99, speed: 45, intellect: 40, combat: 50 } } }).facts).toHaveLength(1);
  });

  it("the avatar (PRD #77): its player's and the Warden's to set, under SHEET LOCK too; the crew sees it on the roster", () => {
    const { id, state } = committed(true);
    const PNG = "data:image/png;base64,iVBORw0KGgo=";
    const icon = act(state, P1, "character:update", { characterId: id, patch: { avatar: { icon: "tok.medic" } } }).state;
    expect(char(icon, id).avatar).toEqual({ icon: "tok.medic" });
    // Another player sees it on the roster card; never sets it.
    expect(visibleStateFor(icon, P2).characters.find((c) => c.id === id)).toMatchObject({ roster: true, avatar: { icon: "tok.medic" } });
    expect(codeOf(() => act(icon, P2, "character:update", { characterId: id, patch: { avatar: { icon: "tok.marine" } } }))).toBe("FORBIDDEN");
    const image = act(icon, W, "character:update", { characterId: id, patch: { avatar: { image: PNG } } }).state;
    expect(char(image, id).avatar).toEqual({ image: PNG });
    expect(char(act(image, P1, "character:update", { characterId: id, patch: { avatar: null } }).state, id).avatar).toBeNull();
    // Only the set's icons, and only a PNG made small: no monster, no other type, nothing past its size.
    for (const avatar of [{ icon: "tok.horror" }, { image: "data:image/svg+xml;base64,PHN2Zz4=" }, { image: `data:image/png;base64,${"A".repeat(40_000)}` }, { icon: "tok.medic", image: PNG }]) {
      expect(codeOf(() => act(state, P1, "character:update", { characterId: id, patch: { avatar } }))).toBe("ZodError");
    }
  });

  it("keeps Warden fields for the Warden, other players' sheets for their owners, and sheets possible", () => {
    const { id, state } = committed(false);
    expect(codeOf(() => act(state, P1, "character:update", { characterId: id, patch: { highScore: 9 } }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(state, P2, "character:update", { characterId: id, patch: { notes: "mine now" } }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(state, P1, "character:update", { characterId: id, patch: { stress: { current: 1, min: 2 } } }))).toBe("IMPOSSIBLE_SHEET");
    expect(codeOf(() => act(state, P1, "character:update", { characterId: id, patch: { health: { current: 20, max: 15 } } }))).toBe("IMPOSSIBLE_SHEET");
    expect(codeOf(() => act(state, P1, "character:update", { characterId: id, patch: { credits: -5 } }))).toBe("ZodError");
    expect(codeOf(() => act(state, P1, "character:update", { characterId: id, patch: { id: "other" } }))).toBe("ZodError");
  });

  it("with the lock on, a character in creation takes its numbers from the dice, and only skills and loadout by hand (OQ-21)", () => {
    const { id, state } = rolledFor();
    const locked = apply(state, { t: "room:settings", settings: { ...state.room.settings, sheetLock: true } });
    const stats = char(locked, id).stats;
    for (const patch of [{ stats: { ...stats, combat: 90 } }, { health: { current: 20, max: 20 } }, { classId: "marine" }, { stress: { current: 2, min: 0 } }]) {
      expect(codeOf(() => act(locked, P1, "character:update", { characterId: id, patch }))).toBe("LOCKED");
    }
    // The Teamster's whole package (two trained, then one trained and one expert), or the locked COMMIT refuses (Q-01).
    const skills = ["trained", "trained", "trained", "expert"].map((tier, i) => ({ id: `s${i + 1}`, name: `Skill ${i + 1}`, tier, packRef: null }));
    const kit = { skills, weapons: [RIFLE], armor: { name: "Vest", ap: 7, dr: 0, destroyed: false } };
    let s = act(locked, P1, "character:update", { characterId: id, patch: kit }).state;
    expect(char(s, id)).toMatchObject(kit);
    s = act(s, P1, "character:creation-class", { characterId: id, classId: "teamster" }).state;
    s = act(s, P1, "character:creation-roll", { characterId: id, step: "health" }, scripted(0)).state;
    s = act(s, P1, "character:commit", { characterId: id }).state;
    expect(codeOf(() => act(s, P1, "character:update", { characterId: id, patch: { armor: null } }))).toBe("LOCKED");
  });

  it("ammo is a trackable: shots and spare magazines change under the lock, never past a full magazine", () => {
    const { id, state } = committed(true);
    const armed = act(state, W, "character:update", { characterId: id, patch: { weapons: [RIFLE] } }).state;
    const fired = act(armed, P1, "character:update", { characterId: id, patch: { weapons: [{ ...RIFLE, shots: 2, spareMags: 1 }] } });
    expect(char(fired.state, id).weapons[0]).toMatchObject({ shots: 2, spareMags: 1 });
    expect(codeOf(() => act(armed, P1, "character:update", { characterId: id, patch: { weapons: [{ ...RIFLE, damage: "4d10" }] } }))).toBe("LOCKED");
    expect(codeOf(() => act(armed, P1, "character:update", { characterId: id, patch: { weapons: [RIFLE, { ...RIFLE, id: "w2" }] } }))).toBe("LOCKED");
    expect(codeOf(() => act(armed, P1, "character:update", { characterId: id, patch: { weapons: [{ ...RIFLE, shots: 6 }] } }))).toBe("IMPOSSIBLE_SHEET");
  });

  it("CRW-09: a skill in training is the Warden's to set and clear; its player can't", () => {
    const { id, state } = committed(false);
    const training = { skill: "Hacking", left: "3 weeks" };
    const s = act(state, W, "character:update", { characterId: id, patch: { training } }).state;
    expect(char(s, id).training).toEqual(training);
    expect(codeOf(() => act(s, P1, "character:update", { characterId: id, patch: { training: null } }))).toBe("FORBIDDEN");
    expect(char(act(s, W, "character:update", { characterId: id, patch: { training: null } }).state, id).training).toBeNull();
    expect(codeOf(() => act(state, W, "character:update", { characterId: id, patch: { training: { skill: "x".repeat(41), left: "" } } }))).toBe("ZodError");
  });

  it("Warden overrides (CRW-11): traits and marks are the Warden's; a player's edit keeps them and never makes one", () => {
    const { id, state } = committed(false);
    const trait = { id: "t1", name: "Old debt", description: "", effect: "Once a session, reroll a Fear Save.", cost: "Owes the Company.", backstory: "", uses: 1, used: 0 };
    const vest = { name: "Vest", ap: 7, dr: 0, destroyed: false, override: true };
    const marked = { traits: [trait], overrides: ["combat" as const], weapons: [{ ...RIFLE, override: true }], armor: vest };
    const s = act(state, W, "character:update", { characterId: id, patch: marked }).state;
    expect(char(s, id)).toMatchObject(marked);
    expect(codeOf(() => act(state, P1, "character:update", { characterId: id, patch: { traits: [trait] } }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(s, P1, "character:update", { characterId: id, patch: { overrides: [] } }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(s, P1, "character:update", { characterId: id, patch: { inventory: [{ id: "i1", name: "Gift", qty: 1, notes: "", glyph: "", icon: null, override: true }] } }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(state, P1, "character:update", { characterId: id, patch: { armor: vest } }))).toBe("FORBIDDEN");
    // The Warden's own row, its mark carried as it was: a trackable edit like any other.
    expect(char(act(s, P1, "character:update", { characterId: id, patch: { weapons: [{ ...RIFLE, override: true, shots: 1 }] } }).state, id).weapons[0]).toMatchObject({ shots: 1, override: true });
    expect(codeOf(() => act(s, W, "character:update", { characterId: id, patch: { traits: [{ ...trait, used: 2 }] } }))).toBe("IMPOSSIBLE_SHEET");
    // START SESSION gives the uses back.
    const spent = act(s, W, "character:update", { characterId: id, patch: { traits: [{ ...trait, used: 1 }] } }).state;
    expect(char(apply(spent, { t: "session:started", session: 2 }), id).traits).toEqual([trait]);
    // A marked stat is the Warden's number: a player can't change it under its badge; an unmarked one is theirs (R-016).
    const stats = char(s, id).stats;
    expect(codeOf(() => act(s, P1, "character:update", { characterId: id, patch: { stats: { ...stats, combat: 99 } } }))).toBe("FORBIDDEN");
    const speed = char(act(s, P1, "character:update", { characterId: id, patch: { stats: { ...stats, speed: 50 } } }).state, id);
    expect([speed.stats.speed, speed.overrides]).toEqual([50, ["combat"]]);
  });

  it("every text a sheet edit sends loses its control characters, line breaks aside (R-017)", () => {
    const { id, state } = committed(false);
    const c = char(act(state, P1, "character:update", { characterId: id, patch: { weapons: [{ ...RIFLE, name: "Riv\u0007et\u001b" }], notes: "line one\nline\u0000 two" } }).state, id);
    expect([c.weapons[0]!.name, c.notes]).toEqual(["Rivet", "line one\nline two"]);
  });

  it("a player's edit keeps a Warden's mark only on a row left as given, what play changes aside (CRW-11)", () => {
    const { id, state } = committed(false);
    const item = { id: "i1", name: "Keycard", qty: 1, notes: "", glyph: "", icon: null, override: true };
    const vest = { name: "Vest", ap: 7, dr: 0, destroyed: false, override: true };
    const gun = { ...RIFLE, override: true };
    const s = act(state, W, "character:update", { characterId: id, patch: { inventory: [item], armor: vest, weapons: [gun] } }).state;
    const player = (patch: object) => () => act(s, P1, "character:update", { characterId: id, patch });
    // Play keeps the mark: a quantity, the ammo, a destroyed armor.
    for (const patch of [{ inventory: [{ ...item, qty: 3 }] }, { weapons: [{ ...gun, shots: 1, spareMags: 0 }] }, { armor: { ...vest, destroyed: true } }]) {
      expect(codeOf(player(patch))).toBe("OK");
    }
    // Anything else under the mark is refused: the badge would vouch for what the Warden never gave.
    for (const patch of [{ inventory: [{ ...item, name: "Plasma cannon" }] }, { weapons: [{ ...gun, damage: "4d10" }] }, { armor: { ...vest, ap: 20 } }]) {
      expect(codeOf(player(patch))).toBe("FORBIDDEN");
    }
    // Without its mark the row is the player's, like any other.
    expect(codeOf(player({ inventory: [{ ...item, name: "Plasma cannon", override: undefined }] }))).toBe("OK");
    // The wizards rebuild rows through keepMark: the mark stays only on a row still as given.
    expect(keepMark({ ...vest, destroyed: true }, vest, PLAY_FIELDS.armor).override).toBe(true);
    expect(keepMark({ ...vest, ap: 9 }, vest, PLAY_FIELDS.armor).override).toBeUndefined();
    expect(keepMark({ ...gun, name: "Flare gun" }, gun, PLAY_FIELDS.weapons).override).toBeUndefined();
  });

  it("a class must be one the pack has; names and pronouns lose their control characters", () => {
    const { id, state } = committed(false);
    expect(codeOf(() => act(state, P1, "character:update", { characterId: id, patch: { classId: "pilot" } }))).toBe("NO_SUCH_CLASS");
    expect(codeOf(() => act(state, W, "character:update", { characterId: id, patch: { classId: "pilot" } }))).toBe("NO_SUCH_CLASS");
    const renamed = act(state, P1, "character:update", { characterId: id, patch: { name: " Ellen\u0007 ", pronouns: "she\u0000" } });
    expect(renamed.facts[0]).toMatchObject({ patch: { name: "Ellen", pronouns: "she" } });
    expect(codeOf(() => act(state, P1, "character:update", { characterId: id, patch: { name: "\u0007" } }))).toBe("ZodError");
  });
});

describe("the roster (CRW-01, CRW-05, CRW-07)", () => {
  it("the Warden pre-rolls unassigned crew, assigns them, and keeps one live character per seat", () => {
    const made = act(lobby(), W, "character:create", { name: "Parker" });
    const id = made.state.characters[0]!.id;
    expect(char(made.state, id).seatId).toBeNull();
    const assigned = act(made.state, W, "character:assign", { characterId: id, seatId: "p1" });
    expect(assigned.state.seats.find((x) => x.id === "p1")!.characterId).toBe(id);
    expect(codeOf(() => act(assigned.state, P1, "character:assign", { characterId: id, seatId: null }))).toBe("FORBIDDEN");
    const second = act(assigned.state, W, "character:create", { name: "Lambert" });
    const other = second.state.characters[1]!.id;
    expect(codeOf(() => act(second.state, W, "character:assign", { characterId: other, seatId: "p1" }))).toBe("SEAT_TAKEN");
    const freed = act(second.state, W, "character:assign", { characterId: id, seatId: null });
    expect(char(freed.state, id).seatId).toBeNull();
  });

  it("a player claims a claimable character, once, if their seat has none", () => {
    const made = act(lobby(), W, "character:create", { name: "Dallas" });
    const id = made.state.characters[0]!.id;
    expect(codeOf(() => act(made.state, P1, "character:claim", { characterId: id }))).toBe("NOT_CLAIMABLE");
    const open = act(made.state, W, "character:update", { characterId: id, patch: { claimable: true } });
    const claimed = act(open.state, P1, "character:claim", { characterId: id });
    expect(char(claimed.state, id)).toMatchObject({ seatId: "p1", claimable: false });
    expect(codeOf(() => act(claimed.state, P2, "character:claim", { characterId: id }))).toBe("NOT_CLAIMABLE");
  });

  it("a dead character frees the seat for a new one; status is the Warden's", () => {
    const { state } = act(lobby(), P1, "character:create", {});
    const id = state.characters[0]!.id;
    expect(codeOf(() => act(state, P1, "character:status", { characterId: id, status: "dead" }))).toBe("FORBIDDEN");
    const dead = act(state, W, "character:status", { characterId: id, status: "dead" });
    expect(act(dead.state, P1, "character:create", {}).facts[0]!.t).toBe("character:created");
  });

  it("no character is named WARDEN, the name the console signs with, made or edited", () => {
    const { state } = act(lobby(), P1, "character:create", { name: " warden " });
    const id = state.characters[0]!.id;
    expect(char(state, id).name).toBe("CREW");
    expect(char(act(state, P1, "character:update", { characterId: id, patch: { name: "Warden" } }).state, id).name).toBe("CREW");
  });

  it("a seat that leaves releases its character to the roster, where it can be claimed again", () => {
    const { state } = act(lobby(), P1, "character:create", { name: "Ripley" });
    const id = state.characters[0]!.id;
    const gone = apply(apply(state, { t: "channel:upserted", channel: { id: "ch", name: "ENG", memberIds: ["p1", "p2"], open: true } }), { t: "seat:left", seatId: "p1" });
    expect(char(gone, id).seatId).toBeNull();
    // Nor does it stay on a channel's members.
    expect(gone.channels[0]!.memberIds).toEqual(["p2"]);
    const open = act(gone, W, "character:update", { characterId: id, patch: { claimable: true } }).state;
    expect(char(act(open, P2, "character:claim", { characterId: id }).state, id)).toMatchObject({ seatId: "p2", claimable: false });
  });

  it("the Warden undoes a death only while the seat has no new character: one live character per seat", () => {
    const { state } = act(lobby(), P1, "character:create", { name: "Ripley" });
    const first = state.characters[0]!.id;
    const dead = act(state, W, "character:status", { characterId: first, status: "dead" }).state;
    expect(char(act(dead, W, "character:status", { characterId: first, status: "active" }).state, first).status).toBe("active");
    const replaced = act(dead, P1, "character:create", { name: "Lambert" }).state;
    expect(codeOf(() => act(replaced, W, "character:status", { characterId: first, status: "active" }))).toBe("SEAT_TAKEN");
    expect(codeOf(() => act(replaced, W, "character:status", { characterId: first, status: "retired" }))).toBe("OK");
  });

  it("an older character brought back takes its seat again, even after a replacement also died (external review F-06)", () => {
    let s = act(lobby(), P1, "character:create", { name: "Ripley" }).state;
    const first = s.characters[0]!.id;
    s = act(s, W, "character:status", { characterId: first, status: "dead" }).state;
    s = act(s, P1, "character:create", { name: "Lambert" }).state;
    const second = s.characters[1]!.id;
    s = act(s, W, "character:status", { characterId: second, status: "dead" }).state;
    s = act(s, W, "character:status", { characterId: first, status: "active" }).state;
    expect(s.seats.find((x) => x.id === "p1")!.characterId).toBe(first);
    expect(codeOf(() => act(s, P1, "character:create", { name: "Kane" }))).toBe("HAS_CHARACTER");
    expect(codeOf(() => act(s, W, "character:status", { characterId: second, status: "active" }))).toBe("SEAT_TAKEN");
  });

  it("another player sees only the roster projection: no notes, no stats (CRW-05 payload)", () => {
    const { id, state } = rolledFor();
    const noted = act(state, P1, "character:update", { characterId: id, patch: { notes: "SECRET PLAN" } }).state;
    const seen = JSON.stringify(visibleStateFor(noted, { seatId: "p2", role: "player" }));
    expect(seen).not.toContain("SECRET PLAN");
    expect(seen).not.toContain('"stats"');
    expect(JSON.stringify(visibleStateFor(noted, { seatId: "p1", role: "player" }))).toContain("SECRET PLAN");
  });

  // W-04's SAVE (the ledger's save race): the edit is merged over what play did since, by the server, with the write.
  it("an update with its base keeps what play changed meanwhile, leaf by leaf", () => {
    const { id, state } = rolledFor();
    const seen = char(state, id);
    // While the Warden types a new Strength, a Minimum Stress and a note, play raises the character's Stress.
    const hit = act(state, W, "character:update", { characterId: id, patch: { stress: { ...seen.stress, current: 5 }, credits: 40 } }).state;
    const patch = { stats: { ...seen.stats, strength: 60 }, stress: { ...seen.stress, min: 3 }, notes: "ward" };
    const saved = char(act(hit, W, "character:update", { characterId: id, patch, base: { stats: seen.stats, stress: seen.stress, notes: seen.notes } }).state, id);
    expect(saved).toMatchObject({ stats: { strength: 60 }, stress: { current: 5, min: 3 }, credits: 40, notes: "ward" });
    // Without a base the patch is the whole field, as every other sender's is: its Stress, from before play raised it,
    // now sits under the new minimum, and the sheet is refused.
    expect(codeOf(() => act(hit, W, "character:update", { characterId: id, patch }))).toBe("IMPOSSIBLE_SHEET");
  });

  it("a player's update with its base merges a list row by row: what the Warden added meanwhile stays", () => {
    const { id, state } = rolledFor();
    const row = (rowId: string, name: string) => ({ id: rowId, name, qty: 1, notes: "", glyph: "", icon: null });
    const seen = act(state, P1, "character:update", { characterId: id, patch: { inventory: [row("i1", "Rope")] } }).state;
    // The player renames their rope while the Warden hands them a flare.
    const handed = act(seen, W, "character:update", { characterId: id, patch: { inventory: [row("i1", "Rope"), row("i2", "Flare")] } }).state;
    const saved = act(handed, P1, "character:update", { characterId: id, patch: { inventory: [row("i1", "Long rope")] }, base: { inventory: [row("i1", "Rope")] } }).state;
    expect(char(saved, id).inventory.map((x) => x.name)).toEqual(["Long rope", "Flare"]);
    // A base is no way round the rules: the merged sheet is checked as any patch is.
    expect(codeOf(() => act(handed, P1, "character:update", { characterId: id, patch: { inventory: [{ ...row("i1", "Rope"), override: true }] }, base: { inventory: [row("i1", "Rope")] } }))).toBe("FORBIDDEN");
    expect(codeOf(() => act(handed, P2, "character:update", { characterId: id, patch: { notes: "x" }, base: { notes: "" } }))).toBe("FORBIDDEN");
  });
});
