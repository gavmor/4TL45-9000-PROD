import { useState } from "react";
import { AVATAR_ICONS, LIMITS, type TAvatar, type TCharacter } from "@4tl45/shared";
import { t } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { Modal } from "./console.js";
import { FailLine } from "./frame.js";
import { useIntent } from "./live.js";
import { useClassName } from "./ops-crew.js";
import { CLASS_ICON } from "./room.js";

// Issue #7 (PRD #77): a character's avatar, on the roster, its cards and the crew file's header. An icon from the set, or
// an upload made small on this device: cropped square, re-encoded as PNG (nothing else of the file leaves it, as a
// deckplan's tiles), kept on the sheet.

/** The data URL's longest, as the server takes it. */
const MAX = LIMITS.avatarChars;
/** Sides tried in turn until the PNG fits: a photo needs a smaller square than a drawing. */
const SIDES = [96, 64, 48];
const TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

type Wears = { classId: string; avatar?: TAvatar | null };

/** The avatar, or the class's icon where there is none. `big`: the 32 px of a header. */
export function CharacterIcon({ c, big }: { c: Wears; big?: boolean }) {
  const cls = big ? "px-icon px-icon--32" : "px-icon";
  if (c.avatar && "image" in c.avatar) return <img className={cls} src={c.avatar.image} alt="" style={{ objectFit: "cover" }} />;
  return <Icon id={c.avatar && "icon" in c.avatar ? c.avatar.icon : (CLASS_ICON[c.classId] ?? "mod.crew")} className={cls} />;
}

/** An upload as an avatar, or null when it can't be one (a type the browser can't draw, too big, too detailed). */
export async function avatarOf(file: File): Promise<string | null> {
  if (!TYPES.includes(file.type) || file.size > 8 * 1024 * 1024) return null;
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) return null;
  try {
    // The middle square of the picture.
    const side = Math.min(image.width, image.height);
    const [x, y] = [(image.width - side) / 2, (image.height - side) / 2];
    for (const n of SIDES) {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [n, n];
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image, x, y, side, side, 0, 0, n, n);
      const url = canvas.toDataURL("image/png");
      if (url.length <= MAX) return url;
    }
    return null;
  } finally {
    image.close();
  }
}

/** W-04's editor: the avatar picker in a panel, each pick saved at once (a cosmetic field, outside the editor's SAVE). */
export function AvatarDialog({ c, onClose }: { c: TCharacter; onClose: () => void }) {
  const { busy, error: failed, run } = useIntent();
  const pick = (avatar: TAvatar | null) => run("character:update", { characterId: c.id, patch: { avatar } });
  return (
    <Modal onClose={onClose}>
      <section className="modal frame" role="dialog" aria-modal="true" aria-labelledby="av-h">
        <h2 className="modal__title" id="av-h"><CharacterIcon c={c} /><span>{t("avatar.title")} · {c.name}</span></h2>
        <AvatarPicker c={c} busy={busy} onPick={(a) => void pick(a)} />
        <FailLine code={failed} />
        <div className="modal__actions">
          <button className="btn btn--primary btn--compact" type="button" data-autofocus onClick={onClose}><span>{t("avatar.done")}</span></button>
        </div>
      </section>
    </Modal>
  );
}

/** The set's icons, an upload, or back to the class's icon. Each pick goes at once (`onPick`). */
export function AvatarPicker({ c, busy, onPick }: { c: Wears; busy: boolean; onPick: (avatar: TAvatar | null) => void }) {
  const className = useClassName();
  const [refused, setRefused] = useState(false);
  const worn = c.avatar && "icon" in c.avatar ? c.avatar.icon : null;
  const nameOf = (id: string) => (id.startsWith("tok.") ? t(`map.tok.${id.slice(4)}`) : className(id.slice(4)));
  return (
    <div className="avatar-picker">
      <div className="pick-grid" role="group" aria-label={t("avatar.icons")}>
        {AVATAR_ICONS.map((id) => (
          <button key={id} className="pick" type="button" aria-pressed={worn === id} aria-label={nameOf(id)} title={nameOf(id)} disabled={busy} onClick={() => onPick({ icon: id })}>
            <Icon id={id as IconId} className="px-icon px-icon--32" />
          </button>
        ))}
      </div>
      <div className="btn-row">
        <label className="btn btn--secondary">
          <Icon id="act.upload" className="px-icon" /><span>{t("avatar.upload")}</span>
          <input className="visually-hidden" type="file" accept={TYPES.join(",")} disabled={busy} onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            const image = await avatarOf(file);
            setRefused(!image);
            if (image) onPick({ image });
          }} />
        </label>
        {c.avatar && <button className="btn btn--ghost" type="button" disabled={busy} onClick={() => onPick(null)}><span>{t("avatar.classIcon")}</span></button>}
      </div>
      {refused ? <p className="field__error" role="alert"><Icon id="roll.panic" className="px-icon" /><span>{t("avatar.refused")}</span></p> : <p className="field__hint">{t("avatar.uploadHint")}</p>}
    </div>
  );
}
