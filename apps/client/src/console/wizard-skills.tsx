import { type InputHTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, useId, useState } from "react";
import { type TCharacter, type TClassDef, type TContentPack, type TRoomState, skillPicksLeft as picksLeft, skillsLeft as sharedSkillsLeft } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { CLASS_ICON } from "./room.js";
import { say, usePack } from "./pack.js";

// Step 5 of creation (§5.12 step 7; PRD #85, #86), one tree for W-04's wizard, C-02 and the crew file's EDIT SKILLS:
// the class's skills plus one bonus option, by the book (a skill needs one that leads to it). More than that is the
// Warden's to give, in W-04's editor. A pack that names no skill has no tree: its skills are typed by hand.

type Skill = TCharacter["skills"][number];
type Tier = Skill["tier"];
type Def = TContentPack["skills"][number];
type Counts = Record<Tier, number>;
export interface Row { id: string; name: string; tier: Tier }

export const TIERS: Tier[] = ["trained", "expert", "master"];
const countOf = (tiers: Tier[]) => tiers.reduce<Counts>((n, x) => ((n[x] += 1), n), { trained: 0, expert: 0, master: 0 });

/** The class's own skills, as the pack names them (the generic pack names none). */
export const fixedDefs = (cls: TClassDef, pack: TContentPack | null) => cls.skills.fixed.flatMap((f) => pack?.skills.find((d) => d.id === f.skillId) ?? []);
const isFixed = (cls: TClassDef, k: Skill) => k.packRef !== null && cls.skills.fixed.some((f) => f.skillId === k.packRef);

/** Skills still to take, for step 5 and the review: -1 when the sheet holds more than the bonus allows. The server's rule. */
export const skillsLeft = (c: TCharacter, cls: TClassDef, pack: TContentPack | null) => sharedSkillsLeft(cls, c.skills, pack?.skills ?? []);

/**
 * The picks the sheet already holds: catalog ids in the tree, rows by hand (padded to the class's widest option). A
 * Warden's override (CRW-11) is no pick: the wizard leaves it as it is.
 */
export const picksOf = (c: TCharacter, cls: TClassDef) => c.skills.filter((k) => k.packRef !== null && !k.override && !isFixed(cls, k)).map((k) => k.packRef!);
export function rowsOf(c: TCharacter, cls: TClassDef, newId: () => string): Row[] {
  const rows: Row[] = c.skills.filter((k) => !k.override).map((k) => ({ id: k.id, name: k.name, tier: k.tier }));
  const open = cls.skills.fixed.filter((f) => f.skillId === null).map((f) => f.tier);
  const width = open.length + Math.max(0, ...cls.skills.bonus.map((o) => o.reduce((n, x) => n + x.count, 0)));
  const want = countOf([...open, ...(cls.skills.bonus[0] ?? []).flatMap((x) => Array<Tier>(x.count).fill(x.tier))]);
  for (const tier of TIERS) while (rows.length < width && rows.filter((r) => r.tier === tier).length < want[tier]) rows.push({ id: newId(), name: "", tier });
  while (rows.length < width) rows.push({ id: newId(), name: "", tier: "trained" });
  return rows;
}

/** What SAVE SKILLS writes: the class's named skills, the picks, and whatever the Warden added outside the catalog or by override. */
export function treeSkills(c: TCharacter, cls: TClassDef, pack: TContentPack, picks: string[], newId: () => string): Skill[] {
  const ofDef = (d: Def): Skill => c.skills.find((k) => k.packRef === d.id) ?? { id: newId(), name: d.name.en, tier: d.tier, packRef: d.id };
  const defs = pack.skills.filter((d) => picks.includes(d.id));
  const list = [...fixedDefs(cls, pack).map(ofDef), ...defs.map(ofDef)];
  return [...list, ...c.skills.filter((k) => (k.packRef === null || k.override) && !list.includes(k))];
}

/** A skill with no prerequisite, or one of them owned: an expert or master skill needs one of those leading to it. */
export const hasPrereq = (d: Def, own: Set<string>) => d.prereqs.length === 0 || d.prereqs.some((q) => own.has(q));

/** The picks after toggling one: dropping a skill drops the picks that only it led to. */
export function togglePick(pack: TContentPack, cls: TClassDef, picks: string[], id: string): string[] {
  if (!picks.includes(id)) return [...picks, id];
  const fixed = fixedDefs(cls, pack).map((d) => d.id);
  let next = picks.filter((x) => x !== id);
  for (let changed = true; changed; ) {
    const own = new Set([...fixed, ...next]);
    const kept = next.filter((x) => hasPrereq(pack.skills.find((d) => d.id === x)!, own));
    changed = kept.length !== next.length;
    next = kept;
  }
  return next;
}

/** Why a skill can't be picked now (the bonus has no room for its tier, or nothing leads to it), as its tag's key; null if it can. */
export function blockOf(pack: TContentPack, cls: TClassDef, picks: string[], d: Def): string | null {
  if (picks.includes(d.id)) return null;
  const pickedTiers = picks.flatMap((id) => pack.skills.find((x) => x.id === id)?.tier ?? []);
  if (picksLeft(cls, [...pickedTiers, d.tier]) < 0) return "wizard.tagNotInBonus";
  return hasPrereq(d, new Set([...fixedDefs(cls, pack).map((x) => x.id), ...picks])) ? null : "wizard.tagNeedsPrereq";
}

const tierList = (n: Counts) => TIERS.filter((x) => n[x] > 0).map((x) => `${n[x]} ${t(`crew.tier.${x}`)}`).join(" · ");

export function Budget({ cls, pack, picked }: { cls: TClassDef; pack: TContentPack | null; picked: Tier[] }) {
  const locale = useLocale();
  const named = fixedDefs(cls, pack).map((d) => say(d.name, locale).toUpperCase());
  const open = countOf(cls.skills.fixed.filter((f) => f.skillId === null).map((f) => f.tier));
  const bonus = cls.skills.bonus.map((o) => tierList(countOf(o.flatMap((x) => Array<Tier>(x.count).fill(x.tier))))).join(` ${t("wizard.or")} `);
  return (
    <div className="budget">
      {CLASS_ICON[cls.id] && <Icon id={CLASS_ICON[cls.id]!} />}
      <span>
        {named.length > 0 && <span>{t("wizard.classSkills", { list: named.join(", ") })} </span>}
        {tierList(open) && <span>{t("wizard.chooseSkills", { list: tierList(open) })}</span>}
      </span>
      <span>
        {bonus && <span>{t("wizard.bonus", { list: bonus })} · </span>}
        <span className="budget__value">{picked.length ? t("wizard.used", { list: tierList(countOf(picked)) }) : t("wizard.usedNone")}</span>
      </span>
    </div>
  );
}

const mean = (xs: number[], or: number) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : or);

/**
 * Rows that keep links short (a few barycentre passes): each deeper skill as near as it can be to the skills that lead
 * to it, and the trained column reordered toward the skills it leads to.
 */
function layout(skills: Def[]) {
  const rows = new Map<string, number>();
  const col = (tier: Tier) => skills.filter((d) => d.tier === tier);
  const n = Math.max(1, ...TIERS.map((x) => col(x).length));
  let trained = col("trained");
  const place = (list: Def[], want: (d: Def) => number) => {
    const sorted = list.map((d, i) => ({ d, at: want(d), i })).sort((a, b) => a.at - b.at || a.i - b.i);
    // In order, each at its wanted row or the next free one, leaving room for the rest.
    let last = -1;
    sorted.forEach(({ d, at }, i) => rows.set(d.id, (last = Math.min(Math.max(last + 1, Math.round(at)), n - (sorted.length - i)))));
  };
  const from = (d: Def) => mean(d.prereqs.flatMap((q) => rows.get(q) ?? []), rows.get(d.id) ?? 0);
  for (let pass = 0; pass < 4; pass++) {
    trained.forEach((d, i) => rows.set(d.id, i));
    place(col("expert"), from);
    place(col("master"), from);
    const to = (d: Def) => mean(skills.filter((x) => x.prereqs.includes(d.id)).map((x) => rows.get(x.id)!), rows.get(d.id)!);
    trained = [...trained].sort((a, b) => to(a) - to(b));
  }
  trained.forEach((d, i) => rows.set(d.id, i));
  place(col("expert"), from);
  place(col("master"), from);
  return { n, rows };
}

export function SkillTree({ cls, pack, picks, onChange }: { cls: TClassDef; pack: TContentPack; picks: string[]; onChange: (picks: string[]) => void }) {
  const locale = useLocale();
  const { n, rows } = layout(pack.skills);
  // In the DOM as on screen, column by column and row by row, so Tab moves down the tree as the eye does.
  const cells = [...pack.skills].sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || rows.get(a.id)! - rows.get(b.id)!);
  const fixed = new Set(fixedDefs(cls, pack).map((d) => d.id));
  const owned = new Set([...fixed, ...picks]);
  const tierOf = (id: string) => pack.skills.find((d) => d.id === id)?.tier;
  // The skill under the pointer or the focus, or the one just tapped: its lines light up, and so do the skills at their other ends.
  const [hot, setHot] = useState<string | null>(null);
  const joined = (a: Def, id: string | null) => id !== null && (a.prereqs.includes(id) || !!pack.skills.find((d) => d.id === id)?.prereqs.includes(a.id));

  const links = (from: Tier, to: Tier, column: number) => (
    <svg className="skill-links" viewBox={`0 0 1 ${n}`} preserveAspectRatio="none" aria-hidden="true" style={{ gridColumn: column, gridRow: `1 / span ${n}` }}>
      {pack.skills.filter((d) => d.tier === to).flatMap((d) =>
        d.prereqs.filter((q) => tierOf(q) === from).map((q) => (
          <line key={`${q}-${d.id}`} x1="0" y1={rows.get(q)! + 0.5} x2="1" y2={rows.get(d.id)! + 0.5} className={[owned.has(q) && owned.has(d.id) && "skill-links__on", (q === hot || d.id === hot) && "skill-links__hot"].filter(Boolean).join(" ") || undefined} />
        ))
      )}
    </svg>
  );

  return (
    <div>
      {/* One tree on every screen (Andrés, 2026-11-16): a phone keeps its width and scrolls it sideways. */}
      <div className="skill-tree-scroll">
      <div className="skill-tree-head"><span>{t("crew.tier.trained")}</span><span /><span>{t("crew.tier.expert")}</span><span /><span>{t("crew.tier.master")}</span></div>
      <div className="skill-tree" style={{ gridTemplateRows: `repeat(${n}, 1fr)` }}>
        {links("trained", "expert", 2)}
        {links("expert", "master", 4)}
        {cells.map((d) => {
          const name = say(d.name, locale).toUpperCase();
          const place = { gridColumn: TIERS.indexOf(d.tier) * 2 + 1, gridRow: rows.get(d.id)! + 1 };
          const own = fixed.has(d.id);
          const on = own || picks.includes(d.id);
          const block = own || on ? null : blockOf(pack, cls, picks, d);
          const tag = own ? "wizard.tagClass" : on ? "wizard.tagPicked" : null;
          // The class's own are in, and a skill the book doesn't open yet is dashed, its reason in its title (a tag on
          // every closed skill drowned the tree, and a phone's column has no room for it). Off, never `disabled`: the pointer,
          // the focus and a tap still light its lines, which show what leads to it.
          const off = own || block !== null;
          return (
            <div key={d.id} className="skill-cell" style={place}>
              <button className={`skill-node${own ? " skill-node--fixed" : ""}${joined(d, hot) ? " skill-node--linked" : ""}`} type="button" aria-pressed={on} aria-disabled={off || undefined} title={block ? t(block) : undefined}
                onClick={() => { setHot(d.id); if (!off) onChange(togglePick(pack, cls, picks, d.id)); }}
                onMouseEnter={() => setHot(d.id)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(d.id)} onBlur={() => setHot(null)}>
                {(own || on) && <Icon id={own ? "act.lock" : "roll.success"} />}
                <span className="skill-node__name">{name}</span>
                {tag && <span className="skill-node__tag">{t(tag)}</span>}
              </button>
            </div>
          );
        })}
      </div>
      </div>
      <p className="field__hint">{t("wizard.treeHint")}</p>
    </div>
  );
}

/**
 * Issue #6: what a typed skill field suggests, never enforces: the room's SKILL LIST, the pack's catalog in this
 * language, and the skills on the sheets this screen holds (a player's own; the Warden's, every one).
 */
export function useSkillNames(state: TRoomState): string[] {
  const pack = usePack();
  const locale = useLocale();
  const names = new Map<string, string>();
  for (const raw of [
    ...(state.room.settings.skills ?? []),
    ...(pack?.skills ?? []).map((d) => say(d.name, locale)),
    ...state.characters.flatMap((c) => ("skills" in c ? c.skills.map((k) => k.name) : []))
  ]) {
    const n = raw.trim();
    if (n && !names.has(n.toLowerCase())) names.set(n.toLowerCase(), n);
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b, locale));
}

/**
 * Issue #7 (PRD #77): a typed skill field with the known names in view. While it has the focus, the names that hold what
 * is typed list over the field, opening upward as the command line's do: above a phone's keyboard, and closing without
 * moving what lies below (a press there must land where it began). A tap, or ↓ ↑ and ↵, fills the field. Any other name
 * can still be written. With no name known at all (no pack catalog, no SKILL LIST yet), the field says so, and on the
 * Warden's screens (`roomId`) links to ROOM's SKILL LIST, rather than show nothing (Andrés at the table, 2026-10-27).
 */
export function SkillInput({ value, names, roomId, onChange, ...field }: { value: string; names: string[]; roomId?: string; onChange: (name: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "list">) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const typed = value.trim().toLowerCase();
  const shown = open ? names.filter((n) => n.toLowerCase() !== typed && n.toLowerCase().includes(typed)) : [];
  const none = open && names.length === 0;
  const pick = (name: string) => {
    onChange(name);
    setOpen(false);
  };
  const keys = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!shown.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = shown.length;
      setActive((i) => (e.key === "ArrowDown" ? (i + 1) % n : i <= 0 ? n - 1 : i - 1));
    } else if (e.key === "Enter" && active >= 0 && active < shown.length) {
      e.preventDefault();
      pick(shown[active]!);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  };
  return (
    <span style={{ position: "relative", display: "block" }}>
      <input {...field} className="input" value={value} autoComplete="off" role="combobox" aria-autocomplete="list" aria-expanded={shown.length > 0} aria-controls={`${id}-list`}
        aria-activedescendant={shown.length && active >= 0 && active < shown.length ? `${id}-${active}` : undefined}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={keys}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }} />
      <ul className="menu" id={`${id}-list`} role="listbox" aria-label={t("skills.known")} hidden={!shown.length && !none}
        // Half a row past the fourth shows that the list goes on.
        style={{ left: 0, right: 0, top: "auto", bottom: "calc(100% + var(--cs-2))", minWidth: 0, maxHeight: "calc(var(--touch) * 5.1)", overflowY: "auto", paddingTop: 0 }}>
        {shown.length > 0 && (
          <li role="presentation" onMouseDown={(e) => e.preventDefault()}
            style={{ position: "sticky", top: 0, display: "flex", justifyContent: "space-between", padding: "var(--cs-3) var(--cs-6)", background: "var(--c-ground-deep)", borderBottom: "var(--border) solid var(--c-line)", color: "var(--c-ink-label)", fontSize: "var(--fs-xs)", letterSpacing: "var(--tracking-caps)", textTransform: "uppercase" }}>
            <span>{t("skills.known")}</span><span>{shown.length}</span>
          </li>
        )}
        {none && (
          // Kept from taking the focus, so a press on its link lands before the list closes.
          <li className="field__hint" role="presentation" style={{ padding: "var(--cs-2) var(--cs-6)" }} onMouseDown={(e) => e.preventDefault()}>
            {roomId ? <>{t("skills.noneWarden")} <a href={`/warden/room/${roomId}/room#skill-list`}>{t("skills.toSkillList")}</a></> : t("skills.noneCrew")}
          </li>
        )}
        {shown.map((n, i) => (
          <li key={n} id={`${id}-${i}`} className="menu__item" role="option" aria-selected={i === active}
            // What was typed stands out in the name; the picked row carries the accent on its edge.
            style={{ minHeight: "var(--touch)", textTransform: "none", borderTop: i ? "var(--border) solid var(--c-line-faint)" : undefined, color: typed ? "var(--c-ink-soft)" : undefined, boxShadow: i === active ? "inset 3px 0 var(--c-accent)" : undefined }}
            onMouseDown={(e) => e.preventDefault()} onClick={() => pick(n)}>
            <span>{typed ? <Marked name={n} typed={typed} /> : n}</span>
          </li>
        ))}
      </ul>
    </span>
  );
}

/** A known skill's name with what was typed (lower case, always in it) set strong. */
function Marked({ name, typed }: { name: string; typed: string }) {
  const at = name.toLowerCase().indexOf(typed);
  return <>{name.slice(0, at)}<strong style={{ color: "var(--c-ink)" }}>{name.slice(at, at + typed.length)}</strong>{name.slice(at + typed.length)}</>;
}

export function ManualSkills({ rows, state, onChange }: { rows: Row[]; state: TRoomState; onChange: (rows: Row[]) => void }) {
  const set = (i: number, r: Partial<Row>) => onChange(rows.map((x, j) => (j === i ? { ...x, ...r } : x)));
  const names = useSkillNames(state);
  return (
    <>
      <table className="editor-table">
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id}>
              <td><SkillInput value={r.name} names={names} roomId={state.room.id} maxLength={40} placeholder={t("wizard.skillName")} aria-label={t("crew.skill")} onChange={(name) => set(i, { name })} /></td>
              <td>
                <select className="input select" value={r.tier} aria-label={t("crew.tier")} onChange={(e) => set(i, { tier: e.target.value as Tier })}>
                  {TIERS.map((x) => <option key={x} value={x}>{t(`crew.tier.${x}`)}</option>)}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
