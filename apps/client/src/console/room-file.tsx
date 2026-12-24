import { useRef, useState } from "react";
import { RoomFile, type TCharacter, type TMapFile, type TRoomFile, type TRoomState, notesOf } from "@4tl45/shared";
import { send as http } from "../api.js";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { mapFile } from "../map/file.js";
import { uploadDeckplan } from "../map/upload.js";
import { sharedLibrary, withPictures } from "./puzzle-share.js";

// REP-06 (issue #2): a room as one file in the Warden's browser. EXPORT ROOM (W-02) writes its characters, its map as
// MAP-12's file, its notes, its channels and its puzzles (PUZ-11, their pictures inside); IMPORT ROOM (W-01) makes a new room from one: the room, then its
// deckplan by MAP-01's upload, then the rest in one `POST /api/rooms/:id/import`. A failed import takes its room away.

/** A map file is at most 12 MB (MAP-12), and a room holds its own and ten shelved; the characters, notes and channels add little. */
const MAX_FILE = 136 * 1024 * 1024;

/** The room as one file, ready to download. */
export async function exportRoom(s: TRoomState): Promise<Blob> {
  const file: TRoomFile = {
    format: "4tl45-room",
    version: 1,
    name: s.room.name,
    mode: s.room.mode,
    characters: s.characters as TCharacter[],
    notes: notesOf(s).map(({ name, text }) => ({ name, text })),
    channels: s.channels.map(({ name, open }) => ({ name, open })),
    map: s.map && (await mapFile(s.map, s.zones, s.tokens)),
    // One at a time: each draws its whole deckplan on a canvas.
    decks: await s.decks.reduce(async (done, d) => [...(await done), await mapFile(d.map, d.zones, d.tokens)], Promise.resolve<TMapFile[]>([])),
    puzzles: await sharedLibrary(s)
  };
  return new Blob([JSON.stringify(file)], { type: "application/json" });
}

/** A file read back, or null when it isn't one EXPORT ROOM wrote. */
async function readRoomFile(file: File): Promise<TRoomFile | null> {
  if (file.size > MAX_FILE) return null;
  const parsed = RoomFile.safeParse(await file.text().then((x) => JSON.parse(x) as unknown).catch(() => null));
  return parsed.success ? parsed.data : null;
}

/** Why the server won't make a room (PRD #71), or null for any other refusal. */
export const refusal = (code: string | undefined) =>
  code === "TOO_MANY_ROOMS" ? t("registry.error.tooMany") : code === "LOW_DISK" ? t("registry.error.lowDisk") : null;

type Imported = { id: string; missing: string[] } | { limited: number } | { refused: string } | { failed: true };

async function importRoom(rf: TRoomFile): Promise<Imported> {
  const made = await http<{ id?: string; retryInMs?: number }>("POST", "/api/rooms", { name: rf.name, mode: rf.mode }).catch(() => null);
  if (made?.status === 429) return { limited: made.data.retryInMs ?? 60_000 };
  const why = refusal((made?.data as { code?: string } | undefined)?.code);
  if (why) return { refused: why };
  const id = made?.status === 201 ? made.data.id : undefined;
  if (!id) return { failed: true };
  try {
    // The shelved decks first, each onto the shelf as it lands, then the room's own deckplan.
    const upload = async (m: TMapFile, shelve: boolean) => {
      const image = await fetch(m.image).then((r) => r.blob());
      const file = new File([image], m.name || "deckplan.png", { type: "image/png" });
      if (await uploadDeckplan(id, file, { force: false, fresh: true, shelve, noImage: m.noImage, signal: new AbortController().signal, progress: () => undefined })) throw new Error("upload");
    };
    for (const deck of rf.decks) await upload(deck, true);
    if (rf.map) await upload(rf.map, false);
    const { characters, notes, channels, map } = rf;
    const setup = (m: TMapFile) => ({ pxPerCell: m.pxPerCell, metersPerCell: m.metersPerCell, bands: m.bands, zones: m.zones, objects: m.objects });
    // The clue pictures go up as the new room's own uploads first; the import names them by url.
    const puzzles = await withPictures(id, rf.puzzles);
    const done = await http<{ missing?: string[] }>("POST", `/api/rooms/${id}/import`, { characters, notes, channels, map: map && setup(map), decks: rf.decks.map(setup), puzzles });
    if (done.status !== 200) throw new Error("import");
    return { id, missing: done.data.missing ?? [] };
  } catch {
    // Half a room is no room: the new one goes again.
    await http("DELETE", `/api/rooms/${id}`).catch(() => null);
    return { failed: true };
  }
}

/** W-01's IMPORT ROOM: a file EXPORT ROOM wrote becomes a new room in the lobby, entered once it is ready. */
export function ImportRoom({ disabled, onLimited }: { disabled: boolean; onLimited: (ms: number) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<[string, string] | null>(null);
  // Made, with puzzle links found on no deck: said before the room opens (PUZ-11).
  const [unlinked, setUnlinked] = useState<{ id: string; missing: string[] } | null>(null);
  const pick = async (file: File) => {
    setError(null);
    setUnlinked(null);
    const rf = await readRoomFile(file);
    if (!rf) return setError([`${t("registry.import.notFile")} · ${file.name.toUpperCase()}`, t("registry.import.notFileText")]);
    setBusy(true);
    const done = await importRoom(rf);
    setBusy(false);
    if ("id" in done && done.missing.length) return setUnlinked(done);
    if ("id" in done) return location.assign(`/warden/room/${done.id}/room`);
    if ("limited" in done) return onLimited(done.limited);
    setError([t("registry.import.failed"), "refused" in done ? done.refused : t("registry.import.failedText")]);
  };
  return (
    <>
      <button className="btn btn--secondary" type="button" disabled={disabled || busy} aria-busy={busy || undefined} onClick={() => input.current?.click()}>
        <Icon id="act.upload" /><span>{t(busy ? "registry.import.busy" : "registry.import")}</span>
      </button>
      <input ref={input} type="file" accept=".json,application/json" hidden aria-label={t("registry.import")} onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (f) void pick(f);
      }} />
      {error && <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{error[0]}</strong> · <span>{error[1]}</span></span></div>}
      {unlinked && (
        <div className="btn-row" role="status">
          <span className="field__hint">{t("puzzle.importMissing", { names: unlinked.missing.join(", ") })}</span>
          <button className="btn btn--primary btn--compact" type="button" onClick={() => location.assign(`/warden/room/${unlinked.id}/room`)}><span>{t("registry.enter")}</span></button>
        </div>
      )}
    </>
  );
}
