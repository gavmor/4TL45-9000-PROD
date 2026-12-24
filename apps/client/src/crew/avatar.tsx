import { useEffect, useRef } from "react";
import type { TAvatar, TCharacter } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { AvatarPicker, CharacterIcon } from "../console/avatar.js";
import { FailLine } from "../console/frame.js";
import { useIntent } from "../console/live.js";
import { Layer } from "./layer.js";


/** Issue #7 (PRD #77): the player's own avatar, from the crew file's header; each pick is saved at once. */
export function AvatarSheet({ c, onClose }: { c: TCharacter; onClose: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const { busy, error: failed, run } = useIntent();
  const pick = (avatar: TAvatar | null) => run("character:update", { characterId: c.id, patch: { avatar } });
  return (
    <Layer labelledBy="av-h" role="dialog" onClose={onClose}>
      <section className="sheet">
        <header className="sheet__head">
          <h2 className="sheet__title" id="av-h" tabIndex={-1} ref={title}><CharacterIcon c={c} /><span>{t("avatar.title")}</span></h2>
          <button className="icon-btn" type="button" aria-label={t("avatar.done")} onClick={onClose}><Icon id="act.close" /></button>
        </header>
        <div className="sheet__body">
          <AvatarPicker c={c} busy={busy} onPick={(a) => void pick(a)} />
          <FailLine code={failed} />
        </div>
        <footer className="sheet__foot">
          <button className="btn btn--primary btn--compact" type="button" onClick={onClose}><span>{t("avatar.done")}</span></button>
        </footer>
      </section>
    </Layer>
  );
}
