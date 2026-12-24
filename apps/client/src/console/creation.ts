import { useEffect, useRef, useState } from "react";
import { type TCharacter, type TRoomState, tablesOf } from "@4tl45/shared";
import { t } from "../i18n.js";
import type { Patch } from "./crew-editor.js";
import { newId } from "./crew-tables.js";
import { failWords } from "./frame.js";
import type { Ack } from "./live.js";
import { usePack } from "./pack.js";
import { type ClassDraft, draftReady } from "./wizard-class.js";
import { type KitPart, hasTables, kitDone } from "./wizard-kit.js";
import { unnamed } from "./wizard-sheet.js";
import { type Row, picksOf, rowsOf, skillsLeft, treeSkills } from "./wizard-skills.js";

// Guided creation's steps and rules (CRW-02, §5.12), shared by the Warden's W-04-wizard and the player's C-02: what each
// step needs, which one comes next, and the intents that move it. Every die is the server's; the two only draw it.

export const STEPS = ["stats", "saves", "class", "health", "skills", "kit", "credits", "identity", "review"] as const;
export type Step = (typeof STEPS)[number];
export const ROLLS = { stats: "stats", saves: "saves", health: "health", credits: "credits" } as const;
export interface Problem { code: string; part?: KitPart | "forgo"; vars?: Record<string, string> }

const PROBLEMS: Record<string, [string, string]> = {
  BAD_PICK: ["wizard.err.pick", "wizard.err.pickText"],
  BAD_PICKS: ["wizard.err.pick", "wizard.err.pickServer"],
  ALREADY_ROLLED: ["wizard.err.rolled", "wizard.err.rolledText"],
  ROLL_FIRST: ["wizard.err.order", "wizard.err.orderText"],
  INCOMPLETE: ["wizard.err.missing", "wizard.err.missingText"],
  SKILL_BUDGET: ["wizard.err.budget", "wizard.err.budgetText"],
  LOCKED: ["wizard.err.locked", "wizard.err.lockedText"],
  IMPOSSIBLE_SHEET: ["room.error.generic", "crew.fail.IMPOSSIBLE_SHEET"],
  NO_SUCH_SKILL: ["room.error.generic", "crew.fail.NO_SUCH_SKILL"],
  MISSING_PREREQ: ["room.error.generic", "crew.fail.MISSING_PREREQ"],
  REROLL_SPENT: ["wizard.err.rerollSpent", "wizard.err.rerollSpentText"],
  CANNOT_REROLL: ["wizard.err.cannotReroll", "wizard.err.cannotRerollText"]
};
/** What a refused step says, title and text, by its code; anything else is the generic error (or NO ANSWER). */
export function problemWords(p: Problem): [string, string] {
  const known = PROBLEMS[p.code];
  return known ? [t(known[0]), t(known[1], p.vars)] : failWords(p.code);
}

export function useCreation({ c, state, send, warden, manualKit, onStep }: {
  c: TCharacter;
  state: TRoomState;
  send: (name: string, payload?: unknown) => Promise<Ack>;
  /** The Warden re-rolls and restarts at will; a player has one re-roll and asks for a RESTART (PRD #77). */
  warden: boolean;
  /** The kit typed by hand as a sheet patch, or null while it can't be saved. */
  manualKit: () => Patch | null;
  /** Each wizard's own drafts, reset as a step opens (the typed kit). */
  onStep?: (at: Step) => void;
}) {
  const pack = usePack();
  const cls = pack?.classes.find((x) => x.id === c.classId) ?? null;
  const catalog = (pack?.skills.length ?? 0) > 0;
  const [step, setStep] = useState<number | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const [classDraft, setClassDraft] = useState<ClassDraft>({ id: null, picks: [] });
  const [picks, setPicks] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [manual, setManual] = useState(false);
  const [name, setName] = useState("");
  const [pronouns, setPronouns] = useState(c.pronouns);
  // A name typed in step 8 is the character's, even one that reads like the server's default (CREW, the seat's).
  const [named, setNamed] = useState(false);

  const left = cls ? skillsLeft(c, cls, pack) : 1;
  const done: Record<Step, boolean> = {
    stats: Object.values(c.stats).some((v) => v > 0),
    saves: Object.values(c.saves).some((v) => v > 0),
    class: c.classId !== "",
    health: c.health.max > 0,
    skills: left === 0,
    kit: kitDone(c),
    credits: c.credits > 0,
    identity: named || !unnamed(c, state),
    review: false
  };
  const missing = STEPS.slice(0, 8).filter((s) => !done[s]);

  const go = (n: number) => {
    setStep(n);
    setProblem(null);
    const at = STEPS[n]!;
    if (at === "class") setClassDraft({ id: c.classId || null, picks: [] });
    if (at === "skills" && cls) {
      setPicks(picksOf(c, cls));
      setRows(rowsOf(c, cls, newId));
    }
    if (at === "kit") setManual(!hasTables(tablesOf(pack, state.room.settings), c.classId));
    if (at === "identity") {
      setName(unnamed(c, state) && !named ? "" : c.name);
      setPronouns(c.pronouns);
    }
    onStep?.(at);
  };
  // Open on the first step still to do, once the pack (class numbers, skills, tables) is here.
  useEffect(() => {
    if (pack && step === null) go(missing.length ? STEPS.indexOf(missing[0]!) : 8);
  });
  // A RESTART (the Warden's, or a player's request confirmed) empties the sheet: back to step 1, wherever this was.
  const hadStats = useRef(done.stats);
  useEffect(() => {
    if (hadStats.current && !done.stats && step !== null) go(0);
    hadStats.current = done.stats;
  });

  const act = async (name: string, payload: Record<string, unknown>, part?: KitPart | "forgo") => {
    setBusy(true);
    setProblem(null);
    const ack = await send(name, { characterId: c.id, ...payload });
    setBusy(false);
    if (!ack.ok) setProblem({ code: ack.code, ...(part && { part }) });
    return ack.ok;
  };
  const roll = (s: string, part?: KitPart | "forgo", extra: Record<string, unknown> = {}) => void act("character:creation-roll", { step: s, ...extra }, part);
  // PRD #77: a step thrown again (a player's one re-roll, spent as the dice fall), and creation from zero.
  const canReroll = warden || !c.rerolled;
  const reroll = (s: string, part?: KitPart) => act("character:creation-reroll", { step: s }, part);
  const restart = () => act("character:creation-restart", {});
  const restartWaiting = state.prompts.some((p) => p.kind === "creationRestart" && p.characterId === c.id);

  const at: Step = STEPS[step ?? 0]!;
  const skillList = (): TCharacter["skills"] =>
    !cls ? c.skills
    : catalog && pack ? treeSkills(c, cls, pack, picks, newId)
    : [...rows.filter((r) => r.name.trim()).map((r) => ({ id: r.id, name: r.name.trim(), tier: r.tier, packRef: null })), ...c.skills.filter((k) => k.override)];
  const saveSkills = () => act("character:update", { patch: { skills: skillList() } });

  const next = async () => {
    if (step === null || busy) return;
    if (at === "class" && !done.class) {
      if (!draftReady(pack, classDraft)) return;
      if (!(await act("character:creation-class", { classId: classDraft.id, picks: classDraft.picks.flat() }))) return;
    }
    if (at === "skills" && !(await saveSkills())) return;
    if (at === "kit" && manual) {
      const patch = manualKit();
      if (!patch || !(await act("character:update", { patch }))) return;
    }
    if (at === "identity") {
      const patch = { ...(name.trim() && { name: name.trim() }), pronouns: pronouns.trim() };
      if (!(await act("character:update", { patch }))) return;
      if (name.trim()) setNamed(true);
    }
    go(step + 1);
  };
  const commit = () => void act("character:commit", {});
  const canNext =
    step !== null && !busy &&
    (at in ROLLS ? done[at] : at === "class" ? done.class || draftReady(pack, classDraft) : at === "kit" && manual ? manualKit() !== null : true);

  return {
    pack, cls, catalog, step, at, go, done, missing, left, busy, problem, setProblem, classDraft, setClassDraft,
    picks, setPicks, rows, setRows, manual, setManual, name, setName, pronouns, setPronouns, named,
    act, roll, next, commit, canNext, skillList, saveSkills, canReroll, reroll, restart, restartWaiting
  };
}
