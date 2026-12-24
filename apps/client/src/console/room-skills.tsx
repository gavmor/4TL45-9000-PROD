import { LIMITS } from "@4tl45/shared";
import { useEffect, useState } from "react";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";

// Issue #6 (PRD #75): the room's SKILL LIST, in the Warden's own words (typed on their own instance, never in the repo).
// Every typed skill field suggests it, on the phones and in W-04, and still takes any other name. No board: W-02's
// settings row, with a textarea and SAVE.

const MAX = LIMITS.roomSkills.entries;

/** One skill a line, trimmed, each once (case aside), in the Warden's order. */
const linesOf = (text: string) => {
  const seen = new Set<string>();
  return text.split("\n").map((s) => s.trim()).filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
};

export function SkillList({ saved, onSave }: { saved: string[]; onSave: (skills: string[]) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const skills = linesOf(draft ?? saved.join("\n"));
  const bad = skills.length > MAX || skills.some((s) => s.length > LIMITS.roomSkills.chars);
  const dirty = draft !== null && skills.join("\n") !== saved.join("\n");
  // Reached from an empty skill field's link (#skill-list): the page draws after the load, so it scrolls here itself.
  useEffect(() => {
    if (location.hash !== "#skill-list") return;
    const field = document.getElementById("skill-list");
    field?.scrollIntoView({ block: "center" });
    field?.focus();
  }, []);
  return (
    <div className="toggle-row">
      <label className="toggle-row__label" htmlFor="skill-list">
        <Icon id="mod.crew" /><span>{t("room.skillList")}</span><span className="char-count">{`${skills.length} / ${MAX}`}</span>
      </label>
      <span className="toggle-row__hint" id="skill-list-hint">{t("room.skillListHint")}</span>
      <textarea className="input textarea toggle-row__wide" id="skill-list" rows={6} value={draft ?? saved.join("\n")} aria-describedby="skill-list-hint" aria-invalid={bad || undefined} onChange={(e) => setDraft(e.target.value)} />
      <button className="btn btn--secondary btn--compact toggle-row__wide" type="button" disabled={!dirty || bad} onClick={() => void onSave(skills).then((ok) => ok && setDraft(null))}>
        <Icon id="act.confirm" /><span>{t("room.save")}</span>
      </button>
    </div>
  );
}
