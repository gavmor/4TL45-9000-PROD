import { useEffect, useState } from "react";
import { type TCharacter, isGone } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { CharEditor, type Draft } from "./crew-editor.js";
import { Dossier } from "./dossier.js";
import { failLine, shortcutsOff, useRoom } from "./frame.js";
import { StatusWord, useClassName } from "./ops-crew.js";
import { Wizard } from "./wizard.js";
import { CharacterIcon } from "./avatar.js";

// W-04 · CREW (design docs/design/v2/warden/pages/W-04.html; CRW-01…03): the roster and the full character editor.
// NEW CHARACTER (N) creates a blank one on the server and builds it in the wizard; one still in creation reopens it.

const FILTERS = ["in-play", "roster", "archived"] as const;
type Filter = (typeof FILTERS)[number];
const NO_EDITS: Draft = { patch: {}, base: {} };
/** Each room's unsaved edits, kept for this tab: every module is its own page, so OPS and back (or a reload) loses nothing. */
const kept = (roomId: string, drafts?: Record<string, Draft>): Record<string, Draft> => {
  try {
    if (drafts) sessionStorage.setItem(`atl45.drafts.${roomId}`, JSON.stringify(drafts));
    return drafts ?? (JSON.parse(sessionStorage.getItem(`atl45.drafts.${roomId}`) ?? "{}") as Record<string, Draft>);
  } catch {
    return drafts ?? {};
  }
};

export function CrewModule() {
  const { live, send, roomId } = useRoom();
  const state = live.state!;
  const chars = state.characters as TCharacter[];
  const className = useClassName();
  const [filter, setFilter] = useState<Filter>("roster");
  // OPS's EDIT (E) lands here with ?character=…; one still being created opens in the wizard.
  const [selectedId, setSelectedId] = useState<string | null>(() => new URLSearchParams(location.search).get("character"));
  const [wizardId, setWizardId] = useState<string | null>(() => (chars.find((c) => c.id === selectedId)?.status === "creating" ? selectedId : null));
  // Each character's unsaved edits, so picking another one (or the wizard, or another module) loses nothing.
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => kept(roomId));
  useEffect(() => void kept(roomId, drafts), [roomId, drafts]);
  const [making, setMaking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // REP-07: the characters whose dossier is printing.
  const [printing, setPrinting] = useState<string[] | null>(null);
  const lists: Record<Filter, TCharacter[]> = {
    "in-play": chars.filter((c) => c.seatId !== null && !isGone(c)),
    roster: chars.filter((c) => !isGone(c)),
    archived: chars.filter(isGone)
  };
  const selected = chars.find((c) => c.id === selectedId) ?? null;
  // Kept after COMMIT, for the wizard's closing panel.
  const building = chars.find((c) => c.id === wizardId) ?? null;

  // One at a time: a second click (or Space on the still-focused button) before the wizard opens would make two.
  const create = async () => {
    if (making) return;
    setFailed(null);
    setMaking(true);
    const ack = await send("character:create", { seatId: null });
    setMaking(false);
    // The ack names the character made: the wizard builds that one, never one a player created meanwhile.
    if (!ack.ok || !ack.id) return setFailed(ack.ok ? "SERVER_ERROR" : ack.code);
    setSelectedId(ack.id);
    setWizardId(ack.id);
  };

  const pick = (c: TCharacter) => {
    setSelectedId(c.id);
    if (c.status === "creating") setWizardId(c.id);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (shortcutsOff(e) || e.shiftKey || e.key.toLowerCase() !== "n") return;
      e.preventDefault();
      void create();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });

  return (
    <div className="crew-layout">
      <section className="roster" aria-labelledby="roster-h">
        <div className="roster__head">
          <div className="module-head">
            <h1 className="module-head__title" id="roster-h"><Icon id="mod.crew" /><span>{t("frame.module.crew")}</span><kbd className="kbd">2</kbd></h1>
          </div>
          <button className="btn btn--primary btn--compact frame" type="button" disabled={making} onClick={() => void create()}><Icon id="act.add" /><span>{t("crew.new")}</span><kbd className="kbd">N</kbd></button>
          <button className="btn btn--secondary btn--compact" type="button" disabled={!lists[filter].some((c) => c.status !== "creating")} onClick={() => setPrinting(lists[filter].filter((c) => c.status !== "creating").map((c) => c.id))}>
            <Icon id="act.export" /><span>{t("crew.exportCrew")}</span>
          </button>
          {failed && <p className="inline-error" role="alert">{failLine(failed)}</p>}
          <div className="seg" role="group" aria-label={t("crew.filter")}>
            {FILTERS.map((f) => (
              <button key={f} className="seg__opt" type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}><span>{t(`crew.filter.${f}`)}</span> {lists[f].length}</button>
            ))}
          </div>
        </div>
        <ul className="roster__list">
          {lists[filter].map((c) => {
            const seat = state.seats.find((s) => s.id === c.seatId);
            return (
              <li key={c.id}>
                <button className="roster-item" type="button" aria-current={c.id === selectedId || undefined} onClick={() => pick(c)}>
                  <CharacterIcon c={c} />
                  <span className="roster-item__name">{c.name}</span>
                  <StatusWord status={c.status} />
                  <span className="roster-item__meta">
                    {c.classId && <span>{className(c.classId)}</span>}
                    {seat ? <span>{c.classId && "· "}<span>{t("crew.seat")}</span> <span>{seat.displayName}</span></span> : <span className="tag tag--unassigned">{t("crew.unassigned")}</span>}
                    {c.claimable && <span className="tag tag--claimable">{t("crew.claimable")}</span>}
                    {Object.keys(drafts[c.id]?.patch ?? {}).length > 0 && <span className="tag tag--changed">{t("crew.unsaved")}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      {selected && selected.status !== "creating" ? (
        <CharEditor key={selected.id} c={selected} state={state} draft={drafts[selected.id] ?? NO_EDITS} onDraft={(f) => setDrafts((d) => ({ ...d, [selected.id]: f(d[selected.id] ?? NO_EDITS) }))} onExport={() => setPrinting([selected.id])} />
      ) : chars.length === 0 ? (
        <section className="char-editor">
          <div className="empty" style={{ padding: "var(--cs-12)" }}><h2 className="empty__title">{t("crew.empty")}</h2><p className="empty__text">{t("crew.emptyText")}</p></div>
        </section>
      ) : (
        <section className="char-editor"><div className="frame-placeholder" style={{ flex: 1 }}><span>{t("crew.pick")}</span></div></section>
      )}
      {building && <Wizard key={building.id} c={building} state={state} onClose={() => setWizardId(null)} onNew={() => void create()} />}
      {printing && <Dossier ids={printing} onDone={(code) => {
        setPrinting(null);
        if (code) setFailed(code);
      }} />}
    </div>
  );
}
