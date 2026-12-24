import { useRef, useState } from "react";
import { LIMITS, PuzzleFile, sharePuzzle, unsharePuzzle, type TMailAttachment, type TPuzzle, type TRoomState, type TSharedImage, type TSharedPuzzle } from "@4tl45/shared";
import { saveFile } from "../api.js";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { useRoom } from "./frame.js";
import { upload } from "./mail.js";
import { usePack } from "./pack.js";
import { puzzleError } from "./puzzle-drawers.js";

// Sharing puzzles (issue #13, PUZ-11; Andrés 2026-11-21): EXPORT one or ALL as a `.puzzle.json`, IMPORT one into this
// room's library, and the pack's EXAMPLES to ADD. Map links travel by name (puzzle-file.ts) and the ones this map lacks
// are listed; a clue's picture travels inside the file and is uploaded here again, as a mail's (issue #12).

const PUZ = LIMITS.puzzle;
/** 50 puzzles, each with a picture of at most 2 MB as base64. */
const MAX_FILE = 160 * 1024 * 1024;

/** A clue's picture as the file carries it: this room's upload read back as PNG data. */
async function pictureOf(image: TMailAttachment | null | undefined): Promise<TSharedImage | null> {
  if (!image) return null;
  const blob = await fetch(image.url).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
  if (!blob) return null;
  const data = await new Promise<string>((done) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.readAsDataURL(blob);
  });
  return { name: image.name, alt: image.alt, data: data.replace(/^data:[^;]+;/, "data:image/png;") };
}

/** These puzzles as they travel: links by name, pictures as data. */
export const sharedLibrary = (s: TRoomState, puzzles: TPuzzle[] = s.puzzles): Promise<TSharedPuzzle[]> =>
  Promise.all(puzzles.map(async (p) => sharePuzzle(s, p, await pictureOf(p.clue?.image))));

/** Each picture carried as data uploaded to this room (a mail's upload), so the file's puzzles name it by url; one that won't upload is left out. */
export async function withPictures(roomId: string, puzzles: TSharedPuzzle[]): Promise<TSharedPuzzle[]> {
  return Promise.all(
    puzzles.map(async (p) => {
      const image = p.clue?.image;
      if (!p.clue || !image || "url" in image) return p;
      const blob = await fetch(image.data).then((r) => r.blob());
      const got = await upload(roomId, { file: new File([blob], image.name, { type: "image/png" }), alt: image.alt });
      return { ...p, clue: { ...p.clue, image: "code" in got ? null : { kind: "image" as const, name: image.name, alt: image.alt, url: got.url, bytes: got.bytes } } };
    })
  );
}

const fileName = (name: string) => `${name.toLowerCase().replace(/[^a-z0-9ñ]+/gi, "-").replace(/^-|-$/g, "") || "puzzles"}.puzzle.json`;
/** EXPORT: one puzzle, or the whole library, as a file to save. */
export async function exportPuzzles(s: TRoomState, puzzles: TPuzzle[], name: string) {
  const file = { format: "4tl45-puzzles", version: 1, puzzles: await sharedLibrary(s, puzzles) };
  saveFile(new Blob([JSON.stringify(file)], { type: "application/json" }), fileName(name));
}

type Result = { added: number; missing: string[] } | { error: string };

/** IMPORT and ADD: each puzzle saved into this room's library, then linked to the tokens it opens from. */
function useAdd() {
  const { send, roomId, live } = useRoom();
  return async (puzzles: TSharedPuzzle[]): Promise<Result> => {
    const s = live.state!;
    if (s.puzzles.length + puzzles.length > PUZ.library) return { error: t("puzzle.error.TOO_MANY_PUZZLES") };
    const missing: string[] = [];
    let added = 0;
    const patient: typeof send = async (...a) => {
      const ack = await send(...a);
      if (ack.ok || ack.code !== "RATE_LIMITED") return ack;
      await new Promise((done) => setTimeout(done, 1000));
      return patient(...a);
    };
    for (const p of await withPictures(roomId, puzzles)) {
      const image = p.clue?.image && "url" in p.clue.image ? p.clue.image : null;
      const back = unsharePuzzle(live.state!, p, image);
      missing.push(...back.missing);
      const ack = await patient("puzzle:save", back.puzzle);
      if (!ack.ok) return { error: `${p.name}: ${puzzleError(ack.code)}` };
      added++;
      for (const tokenId of back.opensFrom) {
        const linked = await patient("token:update", { tokenId, puzzleId: ack.id });
        if (!linked.ok) return { error: `${p.name}: ${puzzleError(linked.code)}` };
      }
    }
    return { added, missing: [...new Set(missing)] };
  };
}

const said = (r: Result) =>
  "error" in r ? r.error : [t(r.added === 1 ? "puzzle.importedOne" : "puzzle.imported", { n: r.added }), r.missing.length ? t("puzzle.importMissing", { names: r.missing.join(", ") }) : ""].filter(Boolean).join(" ");

/** The library's head: EXPORT ALL and IMPORT, and what the last of them did. */
export function ShareBar({ state }: { state: TRoomState }) {
  const input = useRef<HTMLInputElement>(null);
  const add = useAdd();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const pick = async (file: File) => {
    setResult(null);
    const parsed = file.size <= MAX_FILE ? PuzzleFile.safeParse(await file.text().then((x) => JSON.parse(x) as unknown).catch(() => null)) : null;
    if (!parsed?.success) return setResult({ error: t("puzzle.importBad", { file: file.name }) });
    setBusy(true);
    setResult(await add(parsed.data.puzzles));
    setBusy(false);
  };
  return (
    <>
      <button className="btn btn--secondary btn--compact" type="button" disabled={!state.puzzles.length} onClick={() => void exportPuzzles(state, state.puzzles, state.room.name)}><Icon id="act.export" /><span>{t("puzzle.exportAll")}</span></button>
      <button className="btn btn--secondary btn--compact" type="button" disabled={busy} aria-busy={busy || undefined} onClick={() => input.current?.click()}><Icon id="act.upload" /><span>{t(busy ? "puzzle.importing" : "puzzle.import")}</span></button>
      <input ref={input} type="file" accept=".json,application/json" hidden aria-label={t("puzzle.import")} onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (f) void pick(f);
      }} />
      {result && <p className={"error" in result ? "inline-error" : "side-block__hint"} role="status">{said(result)}</p>}
    </>
  );
}

/** EXAMPLES: the pack's puzzles in this language; ADD copies one into the library. */
export function Examples() {
  const pack = usePack();
  const locale = useLocale();
  const add = useAdd();
  const [result, setResult] = useState<Result | null>(null);
  const examples = (pack?.puzzles ?? []).filter((x) => x.locale === locale).map((x) => x.puzzle);
  if (!examples.length) return null;
  return (
    <section className="side-block" aria-labelledby="pzex-h">
      <div className="side-block__head">
        <h2 className="side-block__title" id="pzex-h"><Icon id="act.copy" /><span>{t("puzzle.examples")}</span></h2>
      </div>
      <ul className="b-list">
        {examples.map((p) => (
          <li key={p.name} className="puzzle-item">
            <span className="puzzle-item__name">{p.name}</span>
            <span className="token-item__meta"><span>{t(`puzzle.type.${p.type}`)}</span>{p.clue && <span>{t("puzzle.hasClue")}</span>}</span>
            <span className="side-block__actions">
              <button className="btn btn--secondary btn--compact" type="button" aria-label={t("puzzle.addExample", { name: p.name })} onClick={() => void add([p]).then(setResult)}><Icon id="act.add" /><span>{t("puzzle.add")}</span></button>
            </span>
          </li>
        ))}
      </ul>
      {result && <p className={"error" in result ? "inline-error" : "side-block__hint"} role="status">{said(result)}</p>}
      <p className="side-block__hint">{t("puzzle.examplesHint")}</p>
    </section>
  );
}

