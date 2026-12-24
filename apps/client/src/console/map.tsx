import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { readKey, writeKey } from "../storage.js";
import { two } from "../api.js";
import { asks, visibleStateFor, type TMapFile, type TPoint } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { Deckplan, Legend, MapDefs, type PlayMarks, type ZoneDraft } from "../map/deckplan.js";
import { type ReadMap, type ReadMaps, readMaps } from "../map/file.js";
import { Refused, removeImage, uploadDeckplan } from "../map/upload.js";
import { ZOOM_MAX, dragging, rulerMark, useView } from "../map/view.js";
import { Modal } from "./console.js";
import { failLine, shortcutsOff, useRoom } from "./frame.js";
import { ZoneEnvDrawer } from "./map-env.js";
import { StarterDeckplans } from "./map-starters.js";
import { type NewToken, PlaceTokenDrawer, PlaySide, PlayersReceive } from "./map-play.js";
import { Dropzone, MAX_POINTS, SetupSide, type Upload, placed, withPoint } from "./map-setup.js";
import { ExportMaps, ImportMaps } from "./map-share.js";
import { PuzzleSide } from "./map-puzzles.js";

// W-05 · MAP (`/warden/room/:id/map`): the deckplan drawn from the room's state, zoom in whole steps and pan, the
// legend, PLAYERS SEE (the players' own projection, made with the server's rule), the upload (MAP-01 in the browser)
// and SETUP (MAP-02, MAP-03: map-setup.tsx), under one geometry lock. On the map in SETUP a click opens a zone in the
// editor, or adds a point to the one being edited; a handle drags, and a double-click takes it out. In PLAY (MAP-04,
// MAP-06: map-play.tsx) a click reveals or hides a zone, a token is picked by a click and moved by a drag (one move
// per drop), PLACE TOKEN's token drops where the map is clicked next, and the ruler measures a drag in metres and its
// range band. PUZZLES (issue #13, map-puzzles.tsx) keeps PLAY's map beside the puzzles' library, runs and ACCESS
// requests. Keys: V players see, G legend, M ruler, T place a token, − = zoom, 0 recenter, Esc drops a placing.

const PAN0 = { x: 8, y: 8 };
type Mode = "setup" | "play" | "puzzles";

export function MapModule() {
  const { live, roomId, send } = useRoom();
  const locale = useLocale();
  const state = live.state!;
  const { map, room } = state;
  const isLive = room.status === "live";
  const [mode, setMode] = useState<Mode>(isLive ? "play" : "setup");
  const [playersSee, setPlayersSee] = useState(false);
  const [legend, setLegend] = useState(true);
  // SHOW GRID (MAP-13): kept in this browser.
  const [grid, setGrid] = useState(() => readKey("atl45.mapGrid") === "on");
  const toggleGrid = () =>
    setGrid((on) => {
      writeKey("atl45.mapGrid", on ? "off" : "on");
      return !on;
    });
  const [upload, setUpload] = useState<Upload>({ phase: "idle" });
  const [forced, setForced] = useState(false);
  const [confirm, setConfirm] = useState<"force" | "replace" | "remove" | null>(null);
  // PRD #83: EXPORT MAP's dialog, and a shared file read and waiting for the Warden's word.
  const [exporting, setExporting] = useState(false);
  const [incoming, setIncoming] = useState<Extract<ReadMaps, { maps: ReadMap[] }> | null>(null);
  const [removeFailed, setRemoveFailed] = useState<string | null>(null);
  const [starters, setStarters] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const importer = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const view = useView(canvas, PAN0);
  const { zoom, pan, setPan, setZoom } = view;
  const handle = useRef<number | null>(null);
  const [draft, setDraft] = useState<ZoneDraft | null>(null);
  const [snap, setSnap] = useState(true);
  // PLAY: the zones checked for a bulk reveal, the zone in focus, the token picked (one selection for the list and
  // the map), PLACE TOKEN's drawer and the token it is placing, the ruler, a token on its way, the zones pinging.
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [focused, setFocused] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  // W-05-env: the zone whose readings EDIT ENVIRONMENT is changing.
  const [envOf, setEnvOf] = useState<string | null>(null);
  const [placing, setPlacing] = useState<NewToken | null>(null);
  const [rulerOn, setRulerOn] = useState(false);
  const [ruler, setRuler] = useState<{ from: TPoint; to: TPoint } | null>(null);
  const [moving, setMoving] = useState<{ id: string; x: number; y: number } | null>(null);
  const [ping, setPing] = useState<ReadonlySet<string>>(new Set());
  const measuring = useRef(false);
  const carry = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const seen = useRef<Set<string> | null>(null);

  // MAP-02: while a session is live the geometry (the deckplan included) changes only after FORCE EDIT, asked again
  // each session.
  useEffect(() => setForced(false), [isLive, room.session]);
  const locked = isLive && map !== null && !forced;
  const sending = upload.phase === "sending";
  const look = !map ? "setup" : playersSee ? "player" : mode === "puzzles" ? "play" : mode;
  const shown = useMemo(() => (look === "player" ? visibleStateFor(state, { seatId: "", role: "player" }) : state), [look, state]);
  // The editor is SETUP's (shown, disabled, while the geometry is locked), and a zone deleted elsewhere closes it.
  const editing = look === "setup" ? draft : null;
  useEffect(() => {
    if (draft && (look !== "setup" || (draft.id && !state.zones.some((z) => z.id === draft.id)))) setDraft(null);
  }, [look, state.zones, draft]);
  // A zone just revealed pings (the board's sweep; off under REDUCE FX); those shown when the page opened don't.
  useEffect(() => {
    const now = new Set(state.zones.filter((z) => z.revealed).map((z) => z.id));
    const fresh = seen.current ? [...now].filter((id) => !seen.current!.has(id)) : [];
    seen.current = now;
    if (!fresh.length) return;
    setPing(new Set(fresh));
    setTimeout(() => setPing(new Set()), 1000);
  }, [state.zones]);
  // A dragged token keeps its new place until the room has it there (or it is gone); a picked one that goes, goes.
  useEffect(() => {
    if (moving && !state.tokens.some((k) => k.id === moving.id && (k.x !== moving.x || k.y !== moving.y))) setMoving(null);
    if (picked && !state.tokens.some((k) => k.id === picked)) setPicked(null);
  }, [state.tokens, moving, picked]);
  useEffect(() => {
    if (look === "play") return;
    setPlacing(null);
    setRuler(null);
  }, [look]);

  // Whole steps around the canvas's centre, so what is in the middle stays there.
  const zoomTo = (next: number) => view.zoomTo(next);
  const recenter = () => setPan(PAN0);

  /**
   * An upload; `imported`, a map file's (MAP-12): a new map with its grid, bands and zones, and with `add` the deck in
   * view to the shelf first, all one write on the server (audit A01). Resolves to whether it landed.
   */
  const start = async (file: File, imported?: TMapFile, add?: boolean): Promise<boolean> => {
    const ctl = new AbortController();
    abort.current = ctl;
    setUpload({ phase: "sending", name: file.name, bytes: file.size, done: 0, total: 0 });
    try {
      const setup = imported && { pxPerCell: imported.pxPerCell, metersPerCell: imported.metersPerCell, bands: imported.bands, zones: imported.zones, objects: imported.objects };
      // Live, an upload gets here only past FORCE EDIT, or with no deckplan to lose.
      const failed = await uploadDeckplan(roomId, file, {
        force: isLive, fresh: !!imported, noImage: imported?.noImage, add, setup, signal: ctl.signal,
        progress: (p) => setUpload((u) => (u.phase === "sending" ? { ...u, ...p } : u)),
        committing: () => {
          abort.current = null;
          setUpload((u) => (u.phase === "sending" ? { ...u, committing: true } : u));
        }
      });
      setUpload(failed ? { phase: "failed", ...failed } : { phase: "idle" });
      if (!failed) {
        setZoom(1);
        recenter();
      }
      return !failed;
    } catch (err) {
      setUpload(err instanceof Refused ? { phase: "refused", name: file.name, bytes: file.size, why: err.why } : ctl.signal.aborted ? { phase: "idle" } : { phase: "failed", code: "OFFLINE" });
      return false;
    }
  };
  // A deckplan that has zones or tokens loses them to a new one: asked first.
  // On a map with no image (issue #1) the same question says what one of its size keeps.
  const pick = () => (map && (state.zones.length || state.tokens.length) ? setConfirm("replace") : picker.current?.click());
  // MAP-12, PRD #83: a shared file is read first and shown (ImportMaps); nothing changes until the Warden says how.
  const pickImport = () => importer.current?.click();
  const importFile = async (file: File) => {
    const read = await readMaps(file);
    if ("error" in read) return setUpload({ phase: "refused", name: file.name, bytes: file.size, why: { kind: read.error } });
    setUpload({ phase: "idle" });
    setIncoming(read);
  };
  /**
   * Each map as a new deck: the one in view goes to the shelf in the same write (MAP-10, audit A01), so nothing is
   * lost, and an upload that doesn't land leaves the table as it was.
   */
  const addDecks = async (maps: ReadMap[]) => {
    setIncoming(null);
    for (const [i, m] of maps.entries()) {
      if (await start(m.image, m.map, true)) continue;
      // A pack that stops midway says how far it got.
      if (maps.length > 1) setUpload((u) => (u.phase === "idle" || u.phase === "sending" ? u : { ...u, landed: i, of: maps.length }));
      return;
    }
  };
  const remove = async () => {
    const code = map && (await removeImage(roomId, map.id, isLive));
    setRemoveFailed(code ?? null);
    if (!code) setConfirm(null);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (shortcutsOff(e)) return;
      if (e.key.toLowerCase() === "v" && map) setPlayersSee((v) => !v);
      else if (e.key.toLowerCase() === "g") setLegend((v) => !v);
      else if (e.key.toLowerCase() === "m" && map && look !== "setup") toggleRuler();
      else if (e.key.toLowerCase() === "t" && map && look === "play") setDrawer(true);
      else if (e.key === "Escape" && (placing || ruler)) {
        setPlacing(null);
        setRuler(null);
      }
      else if (e.key === "-" && map) zoomTo(zoom - 1);
      else if ((e.key === "=" || e.key === "+") && map) zoomTo(zoom + 1);
      else if (e.key === "0" && map) recenter();
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });

  const panBy = (e: ReactKeyboardEvent) => void (map && view.panKey(e));
  /** The centre of the token under the pointer, if there is one: a ruler's end snaps to it. */
  const onToken = (e: ReactPointerEvent): TPoint | null => {
    const id = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-token]")?.getAttribute("data-token");
    const k = tokens.find((x) => x.id === id);
    return k ? { x: k.x, y: k.y } : null;
  };
  /** Where the pointer is on the deckplan: snapped for the editor, a whole pixel for tokens and the ruler. */
  const at = (e: ReactPointerEvent, grid = false): TPoint => {
    const box = stage.current!.getBoundingClientRect();
    return placed({ x: (e.clientX - box.left) / zoom, y: (e.clientY - box.top) / zoom }, map!, grid);
  };
  // A drag anywhere on the canvas pans, but never from a control over it (the players' view bar, the legend); in the
  // editor a drag from a handle moves that point instead.
  const grab = (e: ReactPointerEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    if (!map || sending || (target !== e.currentTarget && !target.closest(".map-stage"))) return;
    // A drag never selects the labels' text, and a click on the map leaves the focus where it was (the zone's name).
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const point = editing && !locked ? target.closest("[data-point]") : null;
    // With the ruler on, a press measures, even on a token (from a crew member to a monster is what it's for).
    const token = look === "play" && !placing && !rulerOn ? target.closest("[data-token]")?.getAttribute("data-token") : null;
    if (point) handle.current = Number(point.getAttribute("data-point"));
    else if (token) carry.current = { id: token, x: e.clientX, y: e.clientY, moved: false };
    else if (rulerOn && look !== "setup") {
      measuring.current = true;
      const p = onToken(e) ?? at(e);
      setRuler({ from: p, to: p });
    } else view.grab(e);
  };
  const move = (e: ReactPointerEvent) => {
    if (measuring.current) {
      const p = at(e);
      setRuler((r) => r && { ...r, to: p });
      return;
    }
    const c = carry.current;
    if (c) {
      if (!dragging(c, e)) return;
      c.moved = true;
      setMoving({ id: c.id, ...at(e) });
      return;
    }
    const i = handle.current;
    if (i !== null) {
      const p = at(e, snap);
      setDraft((d) => d && { ...d, points: d.points.map((q, j) => (j === i ? p : q)), active: i });
      return;
    }
    view.drag(e);
  };
  // A token let go: moved, it goes where it was dropped (one token:move, PRD §10.7); not moved, it was picked.
  const release = (e: ReactPointerEvent) => {
    if (measuring.current) {
      measuring.current = false;
      const end = onToken(e);
      if (end) setRuler((r) => r && { ...r, to: end });
    }
    const c = carry.current;
    carry.current = null;
    if (c) {
      if (!c.moved) return setPicked((p) => (p === c.id ? null : c.id));
      const p = at(e);
      setMoving({ id: c.id, ...p });
      void send("token:move", { tokenId: c.id, ...p }).then((ack) => !ack.ok && setMoving(null));
      return;
    }
    const d = view.release();
    handle.current = null;
    if (!d || d.moved || !map) return;
    if (look === "play") return clickPlay(e);
    // A click, not a drag: in the editor it adds a point; elsewhere in SETUP, on a zone, it opens that zone.
    if (look !== "setup" || locked) return;
    if (editing) {
      if (editing.points.length >= MAX_POINTS) return;
      const p = at(e, snap);
      setDraft((z) => {
        if (!z) return z;
        const next = withPoint(z.points, p);
        return { ...z, points: next.points, active: next.at };
      });
      return;
    }
    // The canvas holds the pointer while pressed, so the zone is the one under it, not the event's target.
    const id = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-zone]")?.getAttribute("data-zone");
    const zone = state.zones.find((z) => z.id === id);
    if (zone) setDraft({ id: zone.id, name: zone.name, points: zone.polygon, active: null });
  };
  // In PLAY a click drops the token being placed, or else reveals or hides the zone under it (MAP-04).
  const clickPlay = (e: ReactPointerEvent) => {
    if (placing) {
      const k = placing;
      setPlacing(null);
      void send("token:place", { ...k, ...at(e) }).then((ack) => ack.ok && ack.id && setPicked(ack.id));
      return;
    }
    const id = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-zone]")?.getAttribute("data-zone");
    const zone = state.zones.find((z) => z.id === id);
    if (zone) void send("zones:reveal", { zoneIds: [zone.id], revealed: !zone.revealed });
  };
  // A zone named in the list comes into focus, and into view if it was off the canvas.
  const focusZone = (zoneId: string) => {
    setFocused((f) => (f === zoneId ? null : zoneId));
    const z = state.zones.find((x) => x.id === zoneId);
    const box = canvas.current?.getBoundingClientRect();
    if (!z || !box) return;
    const [xs, ys] = [z.polygon.map((p) => p.x), z.polygon.map((p) => p.y)];
    const [cx, cy] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    const [sx, sy] = [pan.x + cx * zoom, pan.y + cy * zoom];
    if (sx < 0 || sy < 0 || sx > box.width || sy > box.height) setPan({ x: box.width / 2 - cx * zoom, y: box.height / 2 - cy * zoom });
  };
  const toggleRuler = () => {
    setRulerOn((on) => !on);
    setRuler(null);
  };
  const unpoint = (e: ReactMouseEvent) => {
    const point = editing && !locked ? document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-point]") : null;
    if (!point) return;
    const i = Number(point.getAttribute("data-point"));
    setDraft((d) => d && { ...d, points: d.points.filter((_, j) => j !== i), active: null });
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file && !sending && !locked) void start(file);
  };

  const zones = state.zones.length;
  const revealed = state.zones.filter((z) => z.revealed).length;
  const session = two(room.session);
  const marks: PlayMarks = {
    focused,
    ping,
    token: picked,
    ruler: map ? rulerMark(map, ruler, locale) : null
  };
  const tokens = moving ? shown.tokens.map((k) => (k.id === moving.id ? { ...k, x: moving.x, y: moving.y } : k)) : shown.tokens;

  return (
    <div className="map-module">
      <MapDefs />
      <div className="module-head">
        <h1 className="module-head__title"><Icon id="mod.nav" /><span>{t("frame.module.map")}</span><kbd className="kbd">3</kbd></h1>
        <div className="module-head__meta">
          {map ? <><span>{map.name}</span><span>{`${t(zones === 1 ? "map.oneZone" : "map.zones", { n: zones })} · ${t(revealed === 1 ? "map.oneRevealed" : "map.revealed", { n: revealed })}`}</span></> : <span>{t("map.noDeckplan")}</span>}
        </div>
        <div className="module-head__actions">
          <div className="seg seg--icons" role="group" aria-label={t("map.mode")}>
            <button className="seg__opt" type="button" aria-pressed={look === "setup"} onClick={() => {
              setMode("setup");
              setPlayersSee(false);
            }}><Icon id="act.edit" /><span>{t("map.setup")}</span></button>
            <button className="seg__opt" type="button" aria-pressed={mode === "play" && (look === "play" || look === "player")} onClick={() => setMode("play")}><Icon id="map.reveal" /><span>{t("map.play")}</span></button>
            <button className="seg__opt" type="button" aria-pressed={mode === "puzzles"} onClick={() => {
              setMode("puzzles");
              setPlayersSee(false);
            }}><Icon id="sys.access" /><span>{t("puzzle.mode")}</span>{asks(state) > 0 && <span className="badge" aria-label={t("puzzle.requestsWaiting", { n: asks(state) })}>{asks(state)}</span>}</button>
          </div>
          {map && (
            <button className={`btn btn--compact ${playersSee ? "btn--primary" : "btn--secondary"}`} type="button" aria-pressed={playersSee} onClick={() => setPlayersSee((v) => !v)}>
              <Icon id="roll.open" /><span>{t("map.playersSee")}</span><kbd className="kbd">V</kbd>
            </button>
          )}
        </div>
      </div>
      <div className="map-module__notices">
        {locked && (
          <div className="notice notice--warning" role="status">
            <Icon id="act.lock" />
            <div className="notice__body"><span className="notice__title">{t("map.locked", { n: session })}</span><span className="notice__text">{t("map.lockedText")}</span></div>
            <div className="notice__action"><button className="btn btn--sm btn--secondary" type="button" onClick={() => setConfirm("force")}><Icon id="act.unlock" /><span>{t("map.forceEdit")}</span></button></div>
          </div>
        )}
      </div>
      <div className="map-layout">
        <section className="cpanel map-view" aria-label={t("map.view")}>
          <div className="map-toolbar" role="toolbar" aria-label={t("map.tools")}>
            <div className="map-toolbar__group">
              <button className="icon-btn" type="button" disabled={!map || zoom === 1} aria-label={t("map.zoomOut")} title={t("map.zoomOutKey")} onClick={() => zoomTo(zoom - 1)}><Icon id="map.zoom_out" /></button>
              <span className="map-zoom" aria-live="polite">{`${zoom}×`}</span>
              <button className="icon-btn" type="button" disabled={!map || zoom === ZOOM_MAX} aria-label={t("map.zoomIn")} title={t("map.zoomInKey")} onClick={() => zoomTo(zoom + 1)}><Icon id="map.zoom_in" /></button>
              <button className="icon-btn" type="button" disabled={!map} aria-label={t("map.recenter")} title={t("map.recenterKey")} onClick={recenter}><Icon id="map.recenter" /></button>
            </div>
            <span className="map-toolbar__sep" />
            <div className="map-toolbar__group">
              <button className="icon-btn" type="button" disabled={!map || look === "setup"} aria-pressed={rulerOn} aria-label={t("map.ruler")} title={t("map.rulerKey")} onClick={toggleRuler}><Icon id="map.ruler" /></button>
              <button className="icon-btn" type="button" aria-pressed={legend} aria-label={t("map.legend")} title={t("map.legendKey")} onClick={() => setLegend((v) => !v)}><Icon id="map.zone" /></button>
              <button className="icon-btn" type="button" disabled={!map || look === "player"} aria-pressed={grid} aria-label={t("map.showGrid")} title={t("map.showGrid")} onClick={toggleGrid}><Icon id="map.grid" /></button>
            </div>
            <span className="map-toolbar__spacer" />
            {map && <span className="map-toolbar__readout">{t("map.scale", { px: map.pxPerCell, m: new Intl.NumberFormat(locale).format(map.metersPerCell) })}</span>}
          </div>
          <div
            className="map-canvas"
            ref={canvas}
            {...(map && !sending ? { role: "region", tabIndex: 0, "aria-label": t("map.stage") } : {})}
            onPointerDown={grab}
            onPointerMove={move}
            onPointerUp={release}
            onPointerCancel={() => {
              view.release();
              handle.current = carry.current = null;
              measuring.current = false;
              setMoving(null);
            }}
            onDoubleClick={unpoint}
            onKeyDown={panBy}
            style={placing ? { cursor: "crosshair" } : undefined}
          >
            {map && !sending ? (
              <>
                <div className="map-stage" ref={stage} style={{ "--zoom": zoom, "--pan-x": `${pan.x}px`, "--pan-y": `${pan.y}px`, width: map.width, height: map.height } as CSSProperties}>
                  <Deckplan map={shown.map!} zones={shown.zones} tokens={tokens} look={look} label={t("map.deckplanLabel", { name: map.name })} edit={editing} marks={look === "setup" ? undefined : marks} grid={grid} />
                </div>
                {legend && <Legend />}
                {playersSee && (
                  <div className="player-view-bar" role="status">
                    <Icon id="roll.open" /><span>{t("map.playersSee")}</span><span className="player-view-bar__text">{t("map.playersSeeText")}</span>
                    <button className="btn btn--sm" type="button" onClick={() => setPlayersSee(false)}><span>{t("map.exit")}</span><kbd className="kbd">V</kbd></button>
                  </div>
                )}
              </>
            ) : (
              <Dropzone upload={upload} locked={locked} onPick={pick} onCancel={() => abort.current?.abort()} onDrop={drop} />
            )}
          </div>
        </section>
        {look === "player" ? <PlayersReceive state={state} shown={shown} onExit={() => setPlayersSee(false)} /> : mode === "puzzles" ? <PuzzleSide state={state} /> : look === "setup" ? (
          <SetupSide state={state} draft={editing} setDraft={setDraft} snap={snap} setSnap={setSnap} locked={locked} upload={upload} sending={sending} onPick={pick} onExport={() => setExporting(true)} onImport={pickImport} onStarters={() => setStarters(true)} onRemove={() => {
            setRemoveFailed(null);
            setConfirm("remove");
          }} />
        ) : (
          <PlaySide state={state} checked={checked} setChecked={setChecked} focused={focused} onFocus={focusZone} picked={picked} onPick={setPicked} onPlace={() => setDrawer(true)} onEditEnv={setEnvOf} />
        )}
      </div>
      <input ref={importer} type="file" accept=".json,application/json" hidden onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void importFile(file);
      }} />
      <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void start(file);
      }} />
      <span className="visually-hidden" role="status">{placing ? t("map.dropNow", { label: placing.label }) : ""}</span>
      {look === "play" && state.zones.some((z) => z.id === envOf) && <ZoneEnvDrawer zone={state.zones.find((z) => z.id === envOf)!} ship={state.env} onClose={() => setEnvOf(null)} />}
      {drawer && <PlaceTokenDrawer state={state} onClose={() => setDrawer(false)} onPlace={(k) => {
        setDrawer(false);
        setPlacing(k);
      }} />}
      {starters && <StarterDeckplans replaces={map && (state.zones.length || state.tokens.length) ? { zones, tokens: state.tokens.length } : null} onClose={() => setStarters(false)} onLoad={(s) => {
        setStarters(false);
        void start(s.image, s.map);
      }} />}
      {confirm === "force" && (
        <Modal onClose={() => setConfirm(null)}>
          <section className="modal frame" role="alertdialog" aria-modal="true" aria-labelledby="fe-h" aria-describedby="fe-t">
            <h2 className="modal__title" id="fe-h"><Icon id="act.unlock" /><span>{t("map.forceTitle")}</span></h2>
            <p className="modal__text" id="fe-t">{t("map.forceText", { n: session })}</p>
            <div className="modal__actions">
              <button className="btn btn--secondary btn--compact" type="button" data-autofocus onClick={() => setConfirm(null)}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
              <button className="btn btn--primary btn--compact" type="button" onClick={() => {
                setForced(true);
                setConfirm(null);
              }}><Icon id="act.unlock" /><span>{t("map.forceEdit")}</span></button>
            </div>
          </section>
        </Modal>
      )}
      {exporting && <ExportMaps state={state} onClose={() => setExporting(false)} />}
      {incoming && <ImportMaps read={incoming} state={state} onClose={() => setIncoming(null)} onAdd={(maps) => void addDecks(maps)} onReplace={(m) => {
        setIncoming(null);
        void start(m.image, m.map);
      }} />}
      {confirm === "replace" && (
        <Modal onClose={() => setConfirm(null)}>
          <section className="modal frame" role="alertdialog" aria-modal="true" aria-labelledby="rp-h" aria-describedby="rp-t">
            <h2 className="modal__title" id="rp-h"><Icon id="act.upload" /><span>{t(map?.tiles.length === 0 ? "map.reimageTitle" : "map.replaceTitle")}</span></h2>
            <p className="modal__text" id="rp-t">{map?.tiles.length === 0 ? t("map.reimageText", { zones, tokens: state.tokens.length, w: map.width, h: map.height }) : t("map.replaceText", { zones, tokens: state.tokens.length })}</p>
            <div className="modal__actions">
              <button className="btn btn--secondary btn--compact" type="button" data-autofocus onClick={() => setConfirm(null)}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
              <button className="btn btn--danger btn--compact" type="button" onClick={() => {
                setConfirm(null);
                picker.current?.click();
              }}><Icon id="act.upload" /><span>{t(map?.tiles.length === 0 ? "map.upload" : "map.replaceGo")}</span></button>
            </div>
          </section>
        </Modal>
      )}
      {confirm === "remove" && map && (
        <Modal onClose={() => setConfirm(null)}>
          <section className="modal frame" role="alertdialog" aria-modal="true" aria-labelledby="ri-h" aria-describedby="ri-t">
            <h2 className="modal__title" id="ri-h"><Icon id="act.delete" /><span>{t("map.removeTitle")}</span></h2>
            <p className="modal__text" id="ri-t">{t("map.removeText", { zones, tokens: state.tokens.length, w: map.width, h: map.height })}</p>
            {removeFailed && <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{failLine(removeFailed)}</strong></span></div>}
            <div className="modal__actions">
              <button className="btn btn--secondary btn--compact" type="button" data-autofocus onClick={() => setConfirm(null)}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
              <button className="btn btn--danger btn--compact" type="button" onClick={() => void remove()}><Icon id="act.delete" /><span>{t("map.removeImage")}</span></button>
            </div>
          </section>
        </Modal>
      )}
    </div>
  );
}
