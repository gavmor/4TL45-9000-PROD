import { useState, type CSSProperties, type Dispatch, type DragEvent, type SetStateAction, type SyntheticEvent } from "react";
import { CAP, type TGameMap, type TPoint, type TRoomState, type TZone } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import type { ZoneDraft } from "../map/deckplan.js";
import type { Failure, Refusal } from "../map/upload.js";
import { Modal } from "./console.js";
import { DecksBlock } from "./map-decks.js";
import { ADVISED, failLine, storageFull, useRoom } from "./frame.js";

// W-05's SETUP side (MAP-01…03): the deckplan, its zones with the editor, the grid scale and the range bands. During a
// live session every change goes out with `force`, which map.tsx allows only past FORCE EDIT (the fieldset is
// disabled until then).

export const MAX_POINTS = 64;
/** The upload's progress cells, as on the board. */
const CELLS = 24;

export type Upload =
  | { phase: "idle" }
  | { phase: "sending"; name: string; bytes: number; done: number; total: number; committing?: boolean }
  | ({ phase: "refused"; name: string; bytes: number; why: Refusal } & Landed)
  | ({ phase: "failed" } & Failure & Landed);
/** On a map pack that stopped midway (PRD #83): how many of its decks are in the room. */
type Landed = { landed?: number; of?: number };

export const kb = (bytes: number) => `${Math.round(bytes / 1024)} KB`;
/** A file's size as the board writes it: KB, or MB with one decimal from 1 MB up. */
const size = (bytes: number, locale: string) =>
  bytes < 1024 * 1024 ? kb(bytes) : `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / 1024 / 1024)} MB`;

/** A point on the deckplan: on the grid when SNAP is on, on a whole pixel otherwise, never off the map. */
export function placed(p: TPoint, map: TGameMap, snap: boolean): TPoint {
  const step = snap ? map.pxPerCell : 1;
  const fit = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v / step) * step));
  return { x: fit(p.x, map.width), y: fit(p.y, map.height) };
}

const fromEdge = (p: TPoint, a: TPoint, b: TPoint) => {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const len = dx * dx + dy * dy;
  const k = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - (a.x + k * dx), p.y - (a.y + k * dy));
};

/** A new point goes into the outline's nearest edge once there is a shape (so a redraw bends it there), else at the end. */
export function withPoint(points: TPoint[], p: TPoint): { points: TPoint[]; at: number } {
  if (points.length < 3) return { points: [...points, p], at: points.length };
  let at = 0;
  points.reduce((best, a, i) => {
    const d = fromEdge(p, a, points[(i + 1) % points.length]!);
    if (d < best) at = i + 1;
    return Math.min(best, d);
  }, Infinity);
  return { points: [...points.slice(0, at), p, ...points.slice(at)], at };
}

const ErrorLine = ({ text }: { text: string }) => (
  <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{text}</strong></span></div>
);
const mapError = (code: string) => (["TOO_MANY_ZONES", "GEOMETRY_LOCKED"].includes(code) ? t(`map.error.${code}`) : failLine(code));

/** What went wrong with an upload, as the board words it. */
export function UploadError({ upload }: { upload: Upload }) {
  const locale = useLocale();
  const part = "of" in upload && upload.of ? <> · <span>{t("map.share.partial", { n: upload.landed ?? 0, m: upload.of })}</span></> : null;
  if (upload.phase === "failed") return <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{t("map.failed")}</strong> · <span>{upload.code === "ROOM_STORAGE_FULL" ? storageFull(upload) : ADVISED.includes(upload.code) ? failLine(upload.code) : t("map.failedText")}</span>{part}</span></div>;
  if (upload.phase !== "refused") return null;
  const { why, name } = upload;
  if (why.kind === "big" || why.kind === "newer" || why.kind === "damaged") {
    return <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{`${t(`map.share.${why.kind}`)} · ${name}`.toUpperCase()}</strong> · <span>{t(`map.share.${why.kind}Text`)}</span>{part}</span></div>;
  }
  const title = why.kind === "file" ? `${t("map.notMapFile")} · ${name}` : why.kind === "type" ? `${t("map.wrongType")} · ${name}` : `${t("map.tooBig")} · ${name} · ${size(upload.bytes, locale)}${why.width ? ` · ${why.width} × ${why.height} PX` : ""}`;
  const text = why.kind === "size" ? t("map.tooBigText") : why.kind === "file" ? t("map.notMapFileText") : t(why.svg ? "map.wrongTypeSvg" : "map.wrongTypeText");
  return <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{title.toUpperCase()}</strong> · <span>{text}</span>{part}</span></div>;
}

/** The canvas with no deckplan, or while one uploads: the board's dropzone. */
export function Dropzone({ upload, locked, onPick, onCancel, onDrop }: { upload: Upload; locked: boolean; onPick: () => void; onCancel: () => void; onDrop: (e: DragEvent) => void }) {
  if (upload.phase === "sending") {
    const pct = upload.total ? Math.round((upload.done / upload.total) * 100) : 0;
    const on = upload.total ? Math.round((upload.done / upload.total) * CELLS) : 0;
    return (
      <div className="dropzone">
        <h2 className="dropzone__title"><Icon id="act.upload" className="px-icon px-icon--32" /><span>{t("map.slicing")}</span></h2>
        <div className="progress" aria-live="polite">
          <div className="progress__head"><span>{`${upload.name.toUpperCase()} · ${kb(upload.bytes)}`}</span><span className="progress__value">{t("map.progress", { done: upload.done, total: upload.total, pct })}</span></div>
          <div className="cells" style={{ "--n": CELLS } as CSSProperties} aria-hidden="true">
            {Array.from({ length: CELLS }, (_, i) => <i key={i} className={i < on ? "cells__cell cells__cell--on" : "cells__cell"} />)}
          </div>
        </div>
        <p className="dropzone__text">{t("map.slicingText")}</p>
        {/* Once the commit is on its way nothing can stop it, so there is no CANCEL to press (audit A02). */}
        {!upload.committing && <button className="btn btn--ghost btn--compact" type="button" onClick={onCancel}><span>{t("map.cancelUpload")}</span></button>}
      </div>
    );
  }
  return (
    <div className="dropzone" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <h2 className="dropzone__title"><Icon id="map.deck" className="px-icon px-icon--32" /><span>{t("map.noDeckplanYet")}</span></h2>
      {upload.phase === "idle" && <p className="dropzone__text">{t("map.uploadText")}</p>}
      <UploadError upload={upload} />
      <button className="btn btn--primary frame btn--compact" type="button" disabled={locked} onClick={onPick}><Icon id="act.upload" /><span>{t("map.upload")}</span></button>
      <ul className="dropzone__rules b-list">
        <li><Icon id="map.deck" />PNG · JPEG · WEBP · GIF</li>
        <li>≤ 8 MB</li>
        <li>{t("map.ruleSide")}</li>
        <li>{t("map.ruleSvg")}</li>
      </ul>
    </div>
  );
}

function DeckplanBlock({ map, canExport, upload, sending, onPick, onRemove, onExport, onImport, onStarters }: { map: TGameMap; canExport: boolean; upload: Upload; sending: boolean; onPick: () => void; onRemove: () => void; onExport: () => void; onImport: () => void; onStarters: () => void }) {
  const { send } = useRoom();
  const [shelveFailed, setShelveFailed] = useState<string | null>(null);
  // Issue #1: a map can lose its image and keep the rest, waiting for one of the same size.
  const bare = map.tiles.length === 0;
  // MAP-10: NEW DECK shelves this deck as it is (DECKS lists it), leaving the slot for an upload, an import or a starter.
  const newDeck = async () => {
    const ack = await send("deck:shelve", null);
    setShelveFailed(ack.ok ? null : ack.code);
  };
  return (
    <section className="side-block" aria-labelledby="dp-h">
      <div className="side-block__head"><h2 className="side-block__title" id="dp-h"><Icon id="map.deck" /><span>{t("map.deckplan")}</span></h2></div>
      <dl className="readout-list">
        <dt>{t("map.file")}</dt><dd>{map.name.toUpperCase()}</dd>
        <dt>{t("map.size")}</dt><dd>{`${map.width} × ${map.height} PX`}</dd>
        <dt>{t("map.tiles")}</dt><dd>{bare ? t("map.noImage") : t("map.tileCount", { n: map.tiles.length, px: map.tileSize })}</dd>
      </dl>
      <UploadError upload={upload} />
      <div className="side-block__actions">
        <button className={bare ? "btn btn--primary btn--compact" : "btn btn--secondary btn--compact"} type="button" disabled={sending} onClick={onPick}><Icon id="act.upload" /><span>{t(bare ? "map.upload" : "map.replace")}</span></button>
        {!bare && <button className="btn btn--ghost btn--compact" type="button" disabled={sending} onClick={onRemove}><Icon id="act.delete" /><span>{t("map.removeImage")}</span></button>}
        <button className="btn btn--ghost btn--compact" type="button" disabled={sending} onClick={() => void newDeck()}><Icon id="act.add" /><span>{t("map.newDeck")}</span></button>
      </div>
      {shelveFailed && <ErrorLine text={shelveFailed === "TOO_MANY_DECKS" ? t("map.error.TOO_MANY_DECKS") : failLine(shelveFailed)} />}
      {/* MAP-12: the map as one file, and back. */}
      <div className="side-block__actions">
        <button className="btn btn--ghost btn--compact" type="button" disabled={sending || !canExport} onClick={onExport}><Icon id="act.export" /><span>{t("map.export")}</span></button>
        <button className="btn btn--ghost btn--compact" type="button" disabled={sending} onClick={onImport}><Icon id="act.upload" /><span>{t("map.import")}</span></button>
        {/* MAP-09 */}
        <button className="btn btn--ghost btn--compact" type="button" disabled={sending} onClick={onStarters}><Icon id="map.deck" /><span>{t("map.starters")}</span></button>
      </div>
    </section>
  );
}

type SetDraft = Dispatch<SetStateAction<ZoneDraft | null>>;

function ZoneEditor({ draft, setDraft, snap, setSnap, live, onDelete }: { draft: ZoneDraft; setDraft: SetDraft; snap: boolean; setSnap: (on: boolean) => void; live: boolean; onDelete: (zoneId: string) => void }) {
  const { send } = useRoom();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ready = draft.points.length >= 3 && draft.name.trim() !== "";
  // ↵ in the name saves, as the board's SAVE ZONE says: the editor is part of the page, not a drawer.
  const save = async (e: SyntheticEvent) => {
    e.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    const ack = await send("zone:save", { ...(draft.id ? { zoneId: draft.id } : {}), name: draft.name, polygon: draft.points, force: live });
    setSaving(false);
    if (ack.ok) setDraft(null);
    else setError(ack.code);
  };
  return (
    <form className="zone-editor" role="group" aria-label={t("map.zoneEditor", { name: draft.name.trim() || t("map.newZone") })} onSubmit={(e) => void save(e)}>
      <div className="field">
        <div className="field__head"><label className="field__label" htmlFor="zn">{t("map.name")}</label><span className="char-count">{`${draft.name.length} / 40`}</span></div>
        <input className="input input--compact" id="zn" maxLength={40} autoFocus value={draft.name} onChange={(e) => {
          const name = e.target.value;
          setDraft((d) => d && { ...d, name });
        }} />
      </div>
      <dl className="readout-list"><dt>{t("map.pointsTitle")}</dt><dd>{`${draft.points.length} / ${MAX_POINTS}`}</dd></dl>
      <div className="toggle-row toggle-row--flush">
        <span className="toggle-row__label"><Icon id="map.grid" /><span>{t("map.snap")}</span></span>
        <button className="switch" type="button" role="switch" aria-checked={snap} onClick={() => setSnap(!snap)}>
          <span className="switch__track"><span className="switch__thumb" /></span><span className="switch__state">{t(snap ? "map.on" : "map.off")}</span><span className="visually-hidden">{t("map.snapLabel")}</span>
        </button>
      </div>
      <p className="side-block__hint">{t("map.editHint")}</p>
      {error && <ErrorLine text={mapError(error)} />}
      <div className="side-block__actions">
        {/* An unsaved zone's DELETE drops the drawing; a saved one's deletes the zone. */}
        <button className="btn btn--danger btn--compact" type="button" onClick={() => (draft.id ? onDelete(draft.id) : setDraft(null))}><Icon id="act.delete" /><span>{t("map.delete")}</span></button>
        <button className="btn btn--primary btn--compact" type="submit" disabled={!ready || saving}><Icon id="act.confirm" /><span>{t("map.saveZone")}</span><kbd className="kbd">↵</kbd></button>
      </div>
    </form>
  );
}

function ZonesBlock({ state, draft, setDraft, snap, setSnap }: { state: TRoomState; draft: ZoneDraft | null; setDraft: SetDraft; snap: boolean; setSnap: (on: boolean) => void }) {
  const { send } = useRoom();
  const live = state.room.status === "live";
  const [error, setError] = useState<string | null>(null);
  // A zone is deleted only once asked (Andrés, 2026-10-12): its outline, reveal and environment go with it.
  const [asking, setAsking] = useState<TZone | null>(null);
  const ask = (zoneId: string) => setAsking(state.zones.find((z) => z.id === zoneId) ?? null);
  const remove = async (zoneId: string) => {
    setAsking(null);
    const ack = await send("zone:delete", { zoneId, force: live });
    setError(ack.ok ? null : ack.code);
    if (ack.ok) setDraft((d) => (d?.id === zoneId ? null : d));
  };
  return (
    <section className="side-block" aria-labelledby="zs-h">
      <div className="side-block__head">
        <h2 className="side-block__title" id="zs-h"><Icon id="map.zone" /><span>{t("map.zonesTitle")}</span></h2>
        <button className="btn btn--sm btn--secondary" type="button" disabled={state.zones.length >= CAP.zones} onClick={() => setDraft({ id: null, name: "", points: [], active: null })}><Icon id="act.add" /><span>{t("map.addZone")}</span></button>
      </div>
      <ul className="b-list">
        {state.zones.map((z) => (
          <li key={z.id} className={`zone-item zone-item--setup${draft?.id === z.id ? " zone-item--selected" : ""}`}>
            <span className="zone-item__name"><span>{z.name}</span><span className="zone-item__meta">{t("map.points", { n: z.polygon.length })}</span></span>
            <span className="zone-item__actions">
              <button className="icon-btn icon-btn--ghost" type="button" aria-label={t("map.editZone", { name: z.name })} aria-pressed={draft?.id === z.id} onClick={() => setDraft({ id: z.id, name: z.name, points: z.polygon, active: null })}><Icon id="act.edit" /></button>
              <button className="icon-btn icon-btn--ghost icon-btn--danger" type="button" aria-label={t("map.deleteZone", { name: z.name })} onClick={() => ask(z.id)}><Icon id="act.delete" /></button>
            </span>
          </li>
        ))}
      </ul>
      {error && <ErrorLine text={mapError(error)} />}
      {draft && <ZoneEditor key={draft.id ?? "new"} draft={draft} setDraft={setDraft} snap={snap} setSnap={setSnap} live={live} onDelete={ask} />}
      {asking && (
        <Modal onClose={() => setAsking(null)}>
          <section className="modal frame" role="alertdialog" aria-modal="true" aria-labelledby="zd-h" aria-describedby="zd-t">
            <h2 className="modal__title" id="zd-h"><Icon id="act.delete" /><span>{t("map.deleteTitle", { name: asking.name })}</span></h2>
            <p className="modal__text" id="zd-t">{t("map.deleteText")}</p>
            <div className="modal__actions">
              <button className="btn btn--secondary btn--compact" type="button" data-autofocus onClick={() => setAsking(null)}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
              <button className="btn btn--danger btn--compact" type="button" onClick={() => void remove(asking.id)}><Icon id="act.delete" /><span>{t("map.delete")}</span></button>
            </div>
          </section>
        </Modal>
      )}
    </section>
  );
}

/** A number for a setup field: sent when the field is left or ↵ is pressed; otherwise the room's value shows. */
function NumberInput({ id, value, unit, onCommit }: { id: string; value: number; unit: string; onCommit: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    const n = Number(text.replace(",", "."));
    setText(null);
    if (text.trim() !== "" && Number.isFinite(n) && n !== value) onCommit(n);
  };
  return (
    <div className="input-unit">
      <input className="input input--compact" id={id} inputMode="decimal" value={text ?? String(value)} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        commit();
      }} />
      <span className="input-unit__unit">{unit}</span>
    </div>
  );
}

function GridBlock({ map, live }: { map: TGameMap; live: boolean }) {
  const { send } = useRoom();
  const [error, setError] = useState<string | null>(null);
  const set = async (patch: { pxPerCell?: number; metersPerCell?: number }) => {
    const ack = await send("map:grid", { pxPerCell: map.pxPerCell, metersPerCell: map.metersPerCell, ...patch, force: live });
    setError(ack.ok ? null : ack.code);
  };
  return (
    <section className="side-block" aria-labelledby="gr-h">
      <div className="side-block__head"><h2 className="side-block__title" id="gr-h"><Icon id="map.grid" /><span>{t("map.grid")}</span></h2></div>
      <div className="band-list">
        <label className="band-list__label" htmlFor="px-u">{t("map.pxPerCell")}</label>
        <NumberInput id="px-u" value={map.pxPerCell} unit="PX" onCommit={(n) => void set({ pxPerCell: n })} />
        <label className="band-list__label" htmlFor="m-u">{t("map.mPerCell")}</label>
        <NumberInput id="m-u" value={map.metersPerCell} unit="M" onCommit={(n) => void set({ metersPerCell: n })} />
      </div>
      {error && <ErrorLine text={error === "BAD_PAYLOAD" ? t("map.error.grid") : mapError(error)} />}
    </section>
  );
}

function BandsBlock({ map, live }: { map: TGameMap; live: boolean }) {
  const { send } = useRoom();
  const [error, setError] = useState<string | null>(null);
  const set = async (patch: Partial<TGameMap["bands"]>) => {
    const ack = await send("map:bands", { ...map.bands, ...patch, force: live });
    setError(ack.ok ? null : ack.code);
  };
  return (
    <section className="side-block" aria-labelledby="rb-h">
      <div className="side-block__head"><h2 className="side-block__title" id="rb-h"><Icon id="map.range" /><span>{t("map.bands")}</span></h2></div>
      <div className="band-list">
        {(["adjacent", "close", "long"] as const).map((k) => [
          <label key={`${k}-l`} className="band-list__label" htmlFor={`band-${k}`}>{t(`map.band.${k}`)}</label>,
          <NumberInput key={k} id={`band-${k}`} value={map.bands[k]} unit="M" onCommit={(n) => void set({ [k]: n })} />
        ])}
        <span className="band-list__label">{t("map.band.extreme")}</span>
        <span className="band-list__value">{t("map.beyond")}</span>
      </div>
      {error && <ErrorLine text={error === "BAD_BANDS" || error === "BAD_PAYLOAD" ? t("map.error.bands") : mapError(error)} />}
    </section>
  );
}

/** The SETUP column: with no deckplan only the hint that zones need one. */
export function SetupSide({ state, draft, setDraft, snap, setSnap, locked, upload, sending, onPick, onRemove, onExport, onImport, onStarters }: {
  state: TRoomState;
  draft: ZoneDraft | null;
  setDraft: SetDraft;
  snap: boolean;
  setSnap: (on: boolean) => void;
  locked: boolean;
  upload: Upload;
  sending: boolean;
  onPick: () => void;
  onRemove: () => void;
  onExport: () => void;
  onImport: () => void;
  onStarters: () => void;
}) {
  const { map } = state;
  const live = state.room.status === "live";
  return (
    <aside className="map-side" aria-label={t("map.setupSide")}>
      {/* MAP-10: outside the lock, as nothing there loses anything. */}
      <DecksBlock state={state} setup />
      <fieldset className="fieldset map-side__fields" disabled={locked}>
        {map ? (
          <>
            <DeckplanBlock map={map} canExport={map.tiles.length > 0 || state.decks.some((d) => d.map.tiles.length > 0)} upload={upload} sending={sending} onPick={onPick} onRemove={onRemove} onExport={onExport} onImport={onImport} onStarters={onStarters} />
            <ZonesBlock state={state} draft={draft} setDraft={setDraft} snap={snap} setSnap={setSnap} />
            <GridBlock map={map} live={live} />
            <BandsBlock map={map} live={live} />
          </>
        ) : (
          <section className="side-block">
            <div className="side-block__head"><h2 className="side-block__title"><Icon id="map.zone" /><span>{t("map.zonesTitle")}</span></h2><span className="side-block__meta">0</span></div>
            <p className="side-block__hint">{t("map.zonesFirst")}</p>
            <div className="side-block__actions">
              <button className="btn btn--secondary btn--compact" type="button" disabled={sending} onClick={onImport}><Icon id="act.upload" /><span>{t("map.import")}</span></button>
              <button className="btn btn--secondary btn--compact" type="button" disabled={sending} onClick={onStarters}><Icon id="map.deck" /><span>{t("map.starters")}</span></button>
            </div>
          </section>
        )}
      </fieldset>
    </aside>
  );
}
