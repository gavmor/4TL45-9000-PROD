import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { two } from "../api.js";
import { createPortal } from "react-dom";
import { bleedersOf, isGone, parseCommand, parseFormula, suggest, type Suggestion, type TCharacter, type TRoomState, type TRollLog } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { failLine, shortcutsOff, useRoom } from "./frame.js";
import { CrewCard, crewOf, type CrewAction } from "./ops-crew.js";
import { DamageDrawer, type DamagePreset } from "./ops-damage.js";
import { DemandDrawer, PanicDrawer } from "./ops-drawers.js";
import { Prompts } from "./ops-prompts.js";
import { FILTERS, RollDetail, RollFeed, type Filter } from "./ops-rolls.js";
import { LaterRow } from "./ops-later.js";

// W-03 · OPS (design docs/design/v2/warden/pages/W-03.html): everything the Warden needs during play on one screen
// that never scrolls; panels scroll inside. Every change is an intent the server confirms. Keys (W-10, accepted at
// Gate 1): J/K select a crew card; D R P V E C act on it; − = (or +) its Stress; Shift ↵ A H the top prompt; N the
// encounter; / the dice; F the feed's filter. Symbols take Shift as it comes: a Spanish keyboard types / and = with it.

// `n`: each opening is a fresh drawer (see the demand drawer below); `preset`, what ROL-08's command filled in.
type Opening = { kind: "damage"; ids: string[]; preset?: DamagePreset } | { kind: "demand"; ids: string[]; preset?: string } | { kind: "panic"; ids: string[] };
type Panel = (Opening & { n: number }) | { kind: "roll"; roll: TRollLog } | null;

export function OpsModule() {
  const { live: liveConn, send, roomId } = useRoom();
  const state = liveConn.state!;
  const crew = crewOf(state);
  const live = state.room.status === "live";
  // The selection follows the character, not a position: a seat leaving must not slide it onto someone else.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const opened = useRef(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [problem, setProblem] = useState<string | null>(null);
  const current = crew.find((x) => x.character.id === selectedId) ?? crew[0];

  const act = async (c: TCharacter, a: CrewAction) => {
    setProblem(null);
    const intent: [string, unknown] | null =
      a === "vitals" ? ["vitals:check", { characterId: c.id }]
      // Relative, so quick presses each count; past 20 the server raises the overflow prompt (§5.6).
      : a === "stressUp" || a === "stressDown" ? ["stress:add", { characterId: c.id, amount: a === "stressUp" ? 1 : -1 }]
      : a === "recoverHealth" ? ["character:recover", { characterId: c.id, kind: "health" }]
      : a === "recoverWound" ? ["character:recover", { characterId: c.id, kind: "wound" }]
      : a === "recoverBleeding" ? ["character:recover", { characterId: c.id, kind: "bleeding" }]
      : null;
    if (a === "damage" || a === "demand" || a === "panic") return setPanel({ kind: a, ids: [c.id], n: ++opened.current });
    // EDIT opens the character in CREW (W-04): its editor, or the wizard while it is still being created.
    if (a === "edit") return location.assign(`/warden/room/${roomId}/crew?character=${encodeURIComponent(c.id)}`);
    if (!intent) return;
    const ack = await send(...intent);
    if (!ack.ok) setProblem(ack.code);
  };

  useEffect(() => {
    const click = (selector: string) => document.querySelector<HTMLButtonElement>(selector)?.click();
    const key = (e: KeyboardEvent) => {
      if (shortcutsOff(e)) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const c = current?.character;
      const can = live && c && !isGone(c);
      if (k === "Enter") {
        if (!e.shiftKey) return;
        click(".prompt-list > .prompt:first-child [data-action=confirm-prompt]");
      } else if (k === "/") document.getElementById("dice")?.focus();
      else if (k === "-" || k === "=" || k === "+") {
        if (can) void act(c, k === "-" ? "stressDown" : "stressUp");
      } else if (e.shiftKey) return;
      else if (k === "j" || k === "k") {
        if (!crew.length || !current) return;
        const next = (crew.indexOf(current) + (k === "j" ? 1 : crew.length - 1)) % crew.length;
        setSelectedId(crew[next]!.character.id);
        document.querySelectorAll<HTMLElement>(".crew-grid > .crew-card")[next]?.focus();
      } else if (k === "d" || k === "r" || k === "p") {
        if (can) setPanel({ kind: k === "d" ? "damage" : k === "r" ? "demand" : "panic", ids: [c.id], n: ++opened.current });
      } else if (k === "v") {
        if (can) click(`[data-recover="${c.id}"]`);
      } else if (k === "e") {
        if (c) void act(c, "edit");
      } else if (k === "c") {
        if (live && c && state.deathSaves.some((d) => d.characterId === c.id && !d.revealed)) void act(c, "vitals");
      } else if (k === "a") click(".prompt-list > .prompt:first-child [data-action=adjust-prompt]");
      else if (k === "h") click(".prompt-list > .prompt:first-child [data-action=hold-prompt]");
      else if (k === "n") click("[data-action=start-encounter], [data-action=advance-round]");
      else if (k === "f") setFilter((f) => FILTERS[(FILTERS.indexOf(f) + 1) % FILTERS.length]!);
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });

  const inPlay = crew.filter((x) => !isGone(x.character)).length;
  return (
    <div className="module module--fit ops">
      <div className="module-head ops__head">
        <h1 className="module-head__title"><Icon id="mod.ops" /><span>{t("frame.module.ops")}</span><kbd className="kbd">1</kbd></h1>
        <div className="module-head__meta">
          {live ? <span>{t("ops.sessionInPlay", { n: two(state.room.session), count: inPlay })}</span> : <span>{t("ops.noSessionMeta")}</span>}
          {state.encounter.active && <span>{t("ops.encounterRound", { n: two(state.encounter.round) })}</span>}
        </div>
        <div className="module-head__actions">
          <span className="kbd-hint"><kbd className="kbd">J</kbd><kbd className="kbd">K</kbd><span>{t("ops.selectCrew")}</span></span>
          <span className="kbd-hint"><kbd className="kbd">?</kbd><span>{t("ops.allShortcuts")}</span></span>
        </div>
      </div>
      <div className="ops__crew">
        {problem && <p className="inline-error" role="alert" style={{ margin: 6 }}><Icon id="roll.panic" /><span>{problem === "LOCKED" ? t("ops.error.locked") : failLine(problem)}</span></p>}
        {crew.length === 0 ? (
          <div className="cpanel-empty"><span className="cpanel-empty__title"><span>{t("ops.noCrew")}</span></span><p>{t("ops.noCrewText")}</p></div>
        ) : (
          <ul className="crew-grid" aria-label={t("ops.crewVitals")}>
            {crew.map((x) => (
              <CrewCard key={x.character.id} crew={x} selected={x === current} live={live} pending={state.deathSaves.some((d) => d.characterId === x.character.id && !d.revealed)}
                onSelect={() => setSelectedId(x.character.id)} onAction={(a) => void act(x.character, a)} />
            ))}
          </ul>
        )}
      </div>
      <Prompts state={state} />
      <RollFeed rolls={state.rolls} filter={filter} onFilter={setFilter} onOpen={(roll) => setPanel({ kind: "roll", roll })} />
      <div className="ops__tools">
        <Encounter state={state} live={live} />
        <WardenDice state={state} live={live} onOpen={(p) => setPanel({ ...p, n: ++opened.current })} />
        <LaterRow state={state} />
      </div>
      {panel?.kind === "damage" && <DamageDrawer key={panel.n} state={state} initial={panel.ids} filled={panel.preset} onClose={() => setPanel(null)} />}
      {/* Keyed by its opening: one whose demand was cleared (a new session from another console) draws nothing, and R must
          then open a new drawer, not the same one again. */}
      {panel?.kind === "demand" && <DemandDrawer key={panel.n} state={state} initial={panel.ids} preset={panel.preset} onClose={() => setPanel(null)} />}
      {panel?.kind === "panic" && <PanicDrawer key={panel.n} state={state} initial={panel.ids} onClose={() => setPanel(null)} />}
      {panel?.kind === "roll" && <RollDetail roll={panel.roll} onClose={() => setPanel(null)} />}
    </div>
  );
}

function Encounter({ state, live }: { state: TRoomState; live: boolean }) {
  const { send } = useRoom();
  const on = state.encounter.active;
  // Whoever ADVANCE ROUND will bleed, by the server's own rule: an unassigned character in play bleeds too.
  const bleeding = bleedersOf(state);
  return (
    <section className="cpanel frame" aria-labelledby="enc-h">
      <div className="cpanel__head"><h2 className="cpanel__title" id="enc-h"><Icon id="evt.round" /><span>{t("ops.encounter")}</span></h2></div>
      <div className="cpanel__body encounter">
        {on && (
          <div className="encounter__round"><span className="sysbar__label">{t("ops.round")}</span><span className="encounter__value">{two(state.encounter.round)}</span></div>
        )}
        <p className="encounter__note">
          {!on ? t("ops.encounterNote") : bleeding.length ? t("ops.onAdvance", { list: bleeding.map((c) => t("ops.bleedsN", { name: c.name, n: c.bleeding })).join(", ") }) : t("ops.nobodyBleeds")}
        </p>
        <div className="btn-row">
          {on ? (
            <>
              <button className="btn btn--primary btn--compact" type="button" data-action="advance-round" disabled={!live} onClick={() => void send("encounter:advance")}><span>{t("ops.advanceRound")}</span><kbd className="kbd">N</kbd></button>
              <button className="btn btn--ghost btn--compact" type="button" onClick={() => void send("encounter:end")}>{t("ops.end")}</button>
            </>
          ) : (
            <button className="btn btn--secondary btn--compact" type="button" data-action="start-encounter" disabled={!live} onClick={() => void send("encounter:start")}><span>{t("ops.startEncounter")}</span><kbd className="kbd">N</kbd></button>
          )}
        </div>
      </div>
    </section>
  );
}

/** WARDEN DICE, and ROL-08's command line: a line starting with / is a command (`parseCommand`), its words completed
 * from the room (`suggest`) in a listbox under the field. Rolls, reveals and Stress run at once; damage, panic and
 * demands open their drawer filled in, as D, P and R do. Crew commands wait for a session, as the cards do. */
function WardenDice({ state, live, onOpen }: { state: TRoomState; live: boolean; onOpen: (p: Opening) => void }) {
  const { send } = useRoom();
  const [formula, setFormula] = useState("");
  const [hidden, setHidden] = useState(true);
  const [invalid, setInvalid] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ error: string; word?: string } | null>(null);
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState(false);
  const [done, setDone] = useState("");
  const options = closed ? [] : suggest(formula, state);
  // The list opens upward from the field, over the panels: OPS's panels scroll inside and would clip it.
  const field = useRef<HTMLInputElement>(null);
  const r = options.length ? field.current?.getBoundingClientRect() : undefined;
  const at = Math.min(active, options.length - 1);
  const last = state.rolls.findLast((r) => r.kind === "free" && r.seatId === "warden");
  const people = new Map(state.characters.map((c) => [c.id, `${c.name} · ${state.seats.find((x) => x.id === c.seatId)?.displayName ?? ""}`]));
  const zones = new Map(state.zones.map((z) => [z.id, z.name]));
  const labelOf = (o: Suggestion) =>
    o.kind === "command" ? t(`cmd.${o.value}`)
    : o.kind === "all" ? t(o.line.startsWith("/reveal") || o.line.startsWith("/hide") ? "cmd.allZones" : "cmd.everyone")
    : o.kind === "who" ? people.get(o.value)
    : o.kind === "type" ? t(`ops.woundType.${o.value}`)
    : o.kind === "key" ? (o.value === "rest" ? t("ops.restSave") : t(`score.${o.value}`))
    : o.kind === "zone" ? zones.get(o.value)
    : t(o.value === "hidden" ? "ops.hidden" : "ops.open");
  const edit = (text: string) => {
    setFormula(text);
    setInvalid(false);
    setProblem(null);
    setClosed(false);
    setActive(0);
  };
  const finish = (code?: string) => {
    if (code) return setFailed(code);
    setDone(t("cmd.done", { line: formula.trim() }));
    setFormula("");
  };
  const roll = async () => {
    setFailed(null);
    setDone("");
    if (!formula.startsWith("/")) {
      if (!parseFormula(formula)) return setInvalid(true);
      setInvalid(false);
      const ack = await send("roll:free", { formula: formula.trim(), visibility: hidden ? "warden" : "public" });
      return ack.ok ? undefined : setFailed(ack.code);
    }
    const c = parseCommand(formula, state);
    if ("error" in c) return setProblem(c);
    if (!live && c.t !== "roll" && c.t !== "reveal") return setProblem({ error: "NOT_LIVE" });
    switch (c.t) {
      case "roll": {
        const ack = await send("roll:free", { formula: c.formula, visibility: (c.hidden ?? hidden) ? "warden" : "public" });
        return finish(ack.ok ? undefined : ack.code);
      }
      case "reveal": {
        const ack = await send("zones:reveal", { zoneIds: c.zoneIds, revealed: c.revealed });
        return finish(ack.ok ? undefined : ack.code);
      }
      case "stress": {
        // One intent for everyone named: all of them, or none (deep review R-019).
        const ack = await send("stress:add", { characterIds: c.ids, amount: c.amount });
        return finish(ack.ok ? undefined : ack.code);
      }
      case "dmg":
        setFormula("");
        return onOpen({ kind: "damage", ids: c.ids, preset: { amount: c.amount, formula: c.formula, type: c.type } });
      case "panic":
        setFormula("");
        return onOpen({ kind: "panic", ids: c.ids === "all" ? [] : c.ids });
      case "demand":
        setFormula("");
        return onOpen({ kind: "demand", ids: c.ids === "all" ? [] : c.ids, preset: c.key });
    }
  };
  // Tab completes the picked line, ↑ ↓ pick, Esc closes the list; ↵ runs what is typed.
  const keys = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!options.length) return;
    if (e.key === "Tab" && !e.shiftKey) {
      e.preventDefault();
      edit(options[at]!.line);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((at + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setClosed(true);
    }
  };
  const error = problem ? t(`cmd.error.${problem.error}`, { word: (problem.word ?? "").toUpperCase() }) : invalid ? t("ops.diceHelp") : failed ? failLine(failed) : null;
  return (
    <section className="cpanel frame" aria-labelledby="dice-h">
      <div className="cpanel__head">
        <h2 className="cpanel__title" id="dice-h"><Icon id="roll.d10" /><span>{t("ops.wardenDice")}</span></h2>
        <span className="cpanel__tools"><span className="kbd-hint"><kbd className="kbd">/</kbd><span>{t("ops.focus")}</span></span></span>
      </div>
      <div className="cpanel__body">
        <form className="dice-roller" noValidate onSubmit={(e) => {
          e.preventDefault();
          void roll();
        }}>
          <div style={{ position: "relative" }}>
            <input ref={field} className="input" id="dice" style={{ width: "100%" }} aria-label={t("ops.diceFormula")} placeholder={t("ops.dicePlaceholder")} value={formula} maxLength={80} autoComplete="off" spellCheck={false}
              role="combobox" aria-autocomplete="list" aria-expanded={options.length > 0} aria-controls="cmd-list" aria-activedescendant={options.length ? `cmd-${at}` : undefined}
              aria-invalid={!!error && !failed} aria-describedby={error ? "dice-err" : undefined} onChange={(e) => edit(e.target.value)} onKeyDown={keys} />
            {createPortal(<ul className="menu" id="cmd-list" role="listbox" aria-label={t("cmd.list")} hidden={!options.length}
              style={r ? { position: "fixed", left: r.left, right: "auto", top: "auto", bottom: innerHeight - r.top + 4, minWidth: Math.max(r.width, 440), maxHeight: Math.min(360, r.top - 16), overflowY: "auto" } : undefined}>
              {options.map((o, i) => (
                <li key={o.line} id={`cmd-${i}`} className="menu__item" role="option" aria-selected={i === at} onMouseDown={(e) => {
                  e.preventDefault();
                  edit(o.line);
                }}>
                  <span>{o.line.trim()}</span><span style={{ marginLeft: "auto", color: "var(--c-ink-label)", textTransform: "none" }}>{labelOf(o)}</span>
                </li>
              ))}
              <li className="field__hint" role="presentation" style={{ padding: "var(--cs-2) var(--cs-6)" }}>{t("cmd.keys")}</li>
            </ul>, document.body)}
          </div>
          <button className="btn btn--primary btn--compact" type="submit"><Icon id="roll.dice" /><span>{t("ops.roll")}</span><kbd className="kbd">↵</kbd></button>
          {error && <p className="field__error" role="alert" style={{ gridColumn: "1 / -1" }} id="dice-err"><Icon id="roll.panic" className="px-icon px-icon--warning" /><span>{error}</span></p>}
          <span className="visually-hidden" role="status">{done}</span>
          <div className="dice-roller__row">
            <div className="seg" role="group" aria-label={t("ops.visibility")}>
              <button className="seg__opt" type="button" aria-pressed={hidden} onClick={() => setHidden(true)}><Icon id="roll.hidden" /><span>{t("ops.hidden")}</span></button>
              <button className="seg__opt" type="button" aria-pressed={!hidden} onClick={() => setHidden(false)}><Icon id="roll.open" /><span>{t("ops.open")}</span></button>
            </div>
            {last && (
              <span className="dice-roller__result" aria-live="polite">
                <span>{t("ops.last")}</span> {last.dice.length > 1 ? `${last.formula} → ${last.dice.join(" + ")} =` : `${last.formula} →`}
                <span className="dice-roller__total">{last.total}</span> ·{" "}
                <Icon id={last.visibility === "warden" ? "roll.hidden" : "roll.open"} className={last.visibility === "warden" ? "px-icon px-icon--offline" : "px-icon"} />
                <span>{t(last.visibility === "warden" ? "ops.hidden" : "ops.open")}</span>
              </span>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}
