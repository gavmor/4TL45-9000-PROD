import { useEffect, useRef, useState } from "react";
import type { TCharacter, TContentPack } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { newId } from "../console/crew-tables.js";
import { FailLine } from "../console/frame.js";
import { useIntent } from "../console/live.js";
import { SkillTree, picksOf, treeSkills } from "../console/wizard-skills.js";
import { Layer } from "./layer.js";


/** The crew file's EDIT SKILLS (PRD #85; no board: C-03-edit's sheet): the player's own picks in creation's tree, by the book as there (PRD #86), while SHEET LOCK is off (CRW-03). */
export function EditSkills({ c, pack, onClose }: { c: TCharacter; pack: TContentPack; onClose: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const cls = pack.classes.find((x) => x.id === c.classId) ?? null;
  const [picks, setPicks] = useState(() => (cls ? picksOf(c, cls) : []));
  const { busy, error: failed, run } = useIntent();
  const save = async () => {
    if (busy) return;
    if ((await run("character:update", { characterId: c.id, patch: { skills: cls ? treeSkills(c, cls, pack, picks, newId) : c.skills } })).ok) onClose();
  };
  return (
    <Layer labelledBy="es-h" role="dialog" onClose={onClose}>
      <section className="sheet sheet--wide">
        <header className="sheet__head">
          <h2 className="sheet__title" id="es-h" tabIndex={-1} ref={title}><Icon id="act.edit" /><span>{t("file.editSkills")}</span></h2>
          <button className="icon-btn" type="button" aria-label={t("edit.close")} onClick={onClose}><Icon id="act.close" /></button>
        </header>
        <div className="sheet__body">
          {cls && <SkillTree cls={cls} pack={pack} picks={picks} onChange={setPicks} />}
          <FailLine code={failed} />
        </div>
        <footer className="sheet__foot">
          <button className="btn btn--secondary btn--compact" type="button" onClick={onClose}><span>{t("edit.cancel")}</span></button>
          <button className="btn btn--primary btn--compact frame" type="button" aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={() => void save()}>
            {!busy && <Icon id="act.confirm" />}<span>{t(busy ? "edit.saving" : "edit.save")}</span>
          </button>
        </footer>
      </section>
    </Layer>
  );
}
