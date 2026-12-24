import { useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { lockable, type TPuzzle, type TRoomState, type TToken } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { DOORS, KIND_ICON, OBJECTS, TURNS } from "../map/deckplan.js";
import { failLine, useRoom } from "./frame.js";
import { useClassName } from "./ops-crew.js";
import { zoneSummary } from "./env.js";
import { ZoneEnv } from "./map-env.js";
import { DecksBlock } from "./map-decks.js";
import { Drawer } from "./ops-drawers.js";
import { ArmDrawer } from "./puzzle-drawers.js";

// W-05's PLAY side (MAP-04, MAP-06): the zones and their reveal (one by one, or the checked ones in ONE intent), the
// tokens with lock, hide and remove (LOCK ALL CREW in one intent), PLACE TOKEN (W-05-token, a drawer; a prop picks one
// of MAP-14's objects), a picked door or window's TURN, a picked token's PUZZLE and ARM (PUZ-04, PUZ-05: any token but
// crew or an NPC), and PLAYERS SEE's side. Reveals and tokens are play: never locked.

/** The icons W-05-token offers a kind (SPRITES-01): its own, then people for crew and NPCs, creatures for monsters; a prop's are the objects. */
const CREW_BUSTS: IconId[] = ["tok.marine", "tok.android", "tok.scientist", "tok.teamster"];
const NPC_BUSTS: IconId[] = ["tok.corporate", "tok.security", "tok.colonist", "tok.medic"];
const ICONS: Record<TToken["kind"], IconId[]> = {
  crew: ["map.token_crew", ...CREW_BUSTS, ...NPC_BUSTS],
  npc: ["map.token_npc", ...NPC_BUSTS, ...CREW_BUSTS],
  monster: ["map.token_monster", "tok.creature", "tok.crawler", "tok.swarm", "tok.horror"],
  prop: ["map.token_prop", ...OBJECTS]
};
/** A character's token: their class's bust. */
const BUST: Record<string, IconId> = { marine: "tok.marine", android: "tok.android", scientist: "tok.scientist", teamster: "tok.teamster" };
const KINDS = ["crew", "npc", "monster", "prop"] as const;

/** A token as PLACE TOKEN fills it in; the next click on the map gives it its place. */
export interface NewToken {
  kind: TToken["kind"];
  label: string;
  icon: string | null;
  glyph: string;
  characterId: string | null;
  hidden: boolean;
  /** MAP-15: a door starts CLOSED, with no zone behind it yet. */
  door?: TToken["door"];
}

const DOOR_STATES = ["open", "closed", "locked"] as const;

const ErrorLine = ({ code }: { code: string }) => (
  <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{failLine(code)}</strong></span></div>
);

/** A token's mark: its library icon, else its glyph, else its kind's icon. */
const Mark = ({ k }: { k: Pick<TToken, "kind" | "icon" | "glyph"> }) => (k.icon || !k.glyph ? <Icon id={(k.icon ?? KIND_ICON[k.kind]) as IconId} /> : <span>{k.glyph}</span>);

export function PlaySide({ state, checked, setChecked, focused, onFocus, picked, onPick, onPlace, onEditEnv }: {
  state: TRoomState;
  checked: ReadonlySet<string>;
  setChecked: (ids: Set<string>) => void;
  focused: string | null;
  onFocus: (zoneId: string) => void;
  picked: string | null;
  onPick: (tokenId: string | null) => void;
  onPlace: () => void;
  onEditEnv: (zoneId: string) => void;
}) {
  const { send } = useRoom();
  const locale = useLocale();
  const [error, setError] = useState<string | null>(null);
  const [arming, setArming] = useState<TPuzzle | null>(null);
  const run = async (name: string, payload: unknown) => {
    const ack = await send(name, payload);
    setError(ack.ok ? null : ack.code);
    return ack.ok;
  };
  const reveal = async (zoneIds: string[], revealed: boolean, bulk = false) => {
    if ((await run("zones:reveal", { zoneIds, revealed })) && bulk) setChecked(new Set());
  };
  const { zones, tokens } = state;
  const crew = tokens.filter((k) => k.kind === "crew");
  const crewLocked = crew.length > 0 && crew.every((k) => k.locked);
  const hiddenTokens = tokens.filter((k) => k.hidden).length;
  const owner = (k: TToken) => state.characters.find((c) => c.id === k.characterId)?.name;
  const toggle = (id: string) => setChecked(new Set(checked.has(id) ? [...checked].filter((x) => x !== id) : [...checked, id]));
  return (
    <aside className="map-side" aria-label={t("map.playSide")}>
      <DecksBlock state={state} />
      <section className="side-block" aria-labelledby="zones-h">
        <div className="side-block__head">
          <h2 className="side-block__title" id="zones-h"><Icon id="map.zone" /><span>{t("map.zonesTitle")}</span></h2>
          <span className="side-block__meta">{t("map.revealedOf", { n: zones.filter((z) => z.revealed).length, total: zones.length })}</span>
        </div>
        <ul className="b-list">
          {zones.map((z) => (
            <li key={z.id} className={`zone-item${focused === z.id ? " zone-item--selected" : ""}`}>
              <input className="check" type="checkbox" checked={checked.has(z.id)} aria-label={t("map.selectZone", { name: z.name })} onChange={() => toggle(z.id)} />
              <button className="zone-item__name zone-item__pick" type="button" onClick={() => onFocus(z.id)}>
                <span>{z.name}</span>
                <span className="zone-item__meta">{zoneSummary(z, state.env, locale).join(" · ")}</span>
              </button>
              <button className="reveal-toggle" type="button" aria-pressed={z.revealed} onClick={() => void reveal([z.id], !z.revealed)}>
                <Icon id={z.revealed ? "map.reveal" : "map.fog"} /><span>{t(z.revealed ? "map.zone.revealed" : "map.zone.hidden")}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="side-block__actions">
          <button className="btn btn--primary btn--compact" type="button" disabled={!checked.size} onClick={() => void reveal([...checked], true, true)}>
            <Icon id="map.reveal" /><span>{t("map.revealSelected")}</span>{checked.size > 0 && <span className="badge">{checked.size}</span>}
          </button>
          <button className="btn btn--secondary btn--compact" type="button" disabled={!checked.size} onClick={() => void reveal([...checked], false, true)}><Icon id="map.hide" /><span>{t("map.hideSelected")}</span></button>
          <button className="btn btn--ghost btn--compact" type="button" disabled={zones.every((z) => z.revealed)} onClick={() => void reveal(zones.filter((z) => !z.revealed).map((z) => z.id), true)}><span>{t("map.revealAll")}</span></button>
        </div>
        <p className="side-block__hint">{t("map.playHint")}</p>
      </section>
      {/* W-05-env: the focused zone's readings. */}
      {zones.some((z) => z.id === focused) && <ZoneEnv zone={zones.find((z) => z.id === focused)!} ship={state.env} onEdit={() => onEditEnv(focused!)} />}
      <section className="side-block" aria-labelledby="tok-h">
        <div className="side-block__head">
          <h2 className="side-block__title" id="tok-h"><Icon id="map.token_crew" /><span>{t("map.tokensTitle")}</span></h2>
          <span className="side-block__meta">{hiddenTokens ? t("map.tokensHidden", { n: tokens.length, hidden: hiddenTokens }) : tokens.length}</span>
        </div>
        <div className="side-block__actions">
          <button className="btn btn--primary btn--compact" type="button" onClick={onPlace}><Icon id="act.add" /><span>{t("map.placeToken")}</span><kbd className="kbd">T</kbd></button>
          <button className="btn btn--secondary btn--compact" type="button" disabled={!crew.length} onClick={() => void run("token:lock", { tokenIds: crew.map((k) => k.id), locked: !crewLocked })}>
            <Icon id={crewLocked ? "act.unlock" : "act.lock"} /><span>{t(crewLocked ? "map.unlockAllCrew" : "map.lockAllCrew")}</span>
          </button>
        </div>
        <ul className="b-list">
          {tokens.map((k) => (
            <li key={k.id} className={`token-item token-item--${k.kind}${k.hidden ? " token-item--hidden" : ""}${picked === k.id ? " token-item--selected" : ""}`}>
              <span className="token-item__swatch"><Mark k={k} /></span>
              <button className="token-item__name zone-item__pick" type="button" aria-pressed={picked === k.id} onClick={() => onPick(picked === k.id ? null : k.id)}>
                <span>{k.label}</span>
                <span className="token-item__meta">
                  <span>{t(`map.kind.${k.kind}`)}</span>
                  {owner(k) && <span className="is-muted">{owner(k)}</span>}
                  {k.locked && <span>{t("map.tokenLocked")}</span>}
                  {k.hidden && <span>{t("map.tokenHidden")}</span>}
                  {k.blind && <span>{t("map.noVision")}</span>}
                  {k.puzzleId && state.puzzles.some((x) => x.id === k.puzzleId) && <span>{t("map.hasPuzzle", { name: state.puzzles.find((x) => x.id === k.puzzleId)!.name })}</span>}
                </span>
              </button>
              <span className="token-item__actions">
                {/* Issue #11: a crew token reveals the zone it stands in unless it has NO VISION. */}
                {k.kind === "crew" && (
                  <button className="icon-btn icon-btn--ghost" type="button" aria-pressed={!k.blind} aria-label={t("map.vision", { name: k.label })} title={t("map.vision", { name: k.label })} onClick={() => void run("token:update", { tokenId: k.id, blind: !k.blind })}>
                    <Icon id="item.flashlight" />
                  </button>
                )}
                <button className="icon-btn icon-btn--ghost" type="button" aria-pressed={k.locked} aria-label={t(k.locked ? "map.unlockToken" : "map.lockToken", { name: k.label })} onClick={() => void run("token:lock", { tokenIds: [k.id], locked: !k.locked })}>
                  <Icon id={k.locked ? "act.lock" : "act.unlock"} />
                </button>
                <button className="icon-btn icon-btn--ghost" type="button" aria-pressed={k.hidden} aria-label={t(k.hidden ? "map.revealToken" : "map.hideToken", { name: k.label })} onClick={() => void run("token:hide", { tokenId: k.id, hidden: !k.hidden })}>
                  <Icon id={k.hidden ? "map.hide" : "map.reveal"} />
                </button>
                <button className="icon-btn icon-btn--ghost icon-btn--danger" type="button" aria-label={t("map.removeToken", { name: k.label })} onClick={() => void run("token:remove", { tokenId: k.id })}>
                  <Icon id="act.delete" />
                </button>
              </span>
              {/* MAP-14: a picked door or window turns in the wall, a quarter at a time; MAP-15: a door opens onto its zone. */}
              {picked === k.id && ((k.icon && TURNS.has(k.icon)) || lockable(k.kind)) && (
                <div className="token-item__more">
                  {k.icon && DOORS.has(k.icon) && (
                    <>
                      <div className="seg" role="group" aria-label={t("map.doorState", { name: k.label })}>
                        {DOOR_STATES.map((st) => (
                          <button key={st} className="seg__opt" type="button" aria-pressed={(k.door?.state ?? "closed") === st} onClick={() => void run("token:update", { tokenId: k.id, door: { state: st, zoneId: k.door?.zoneId ?? null } })}>
                            {t(`map.door.${st}`)}
                          </button>
                        ))}
                      </div>
                      <label className="field__label" htmlFor={`behind-${k.id}`}>{t("map.behind")}</label>
                      <select className="input input--compact select" id={`behind-${k.id}`} value={k.door?.zoneId ?? ""} onChange={(e) => void run("token:update", { tokenId: k.id, door: { state: k.door?.state ?? "closed", zoneId: e.target.value || null } })}>
                        <option value="">{t("map.behindNone")}</option>
                        {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                      </select>
                      <p className="side-block__hint">{t("map.doorHint")}</p>
                    </>
                  )}
                  {k.icon && TURNS.has(k.icon) && (
                    <>
                      <button className="btn btn--secondary btn--compact" type="button" aria-label={t("map.turnToken", { name: k.label })} onClick={() => void run("token:update", { tokenId: k.id, rot: ((k.rot ?? 0) + 90) % 360 })}>
                        <span>{t("map.turn")}</span>
                      </button>
                      <span className="side-block__meta">{`${k.rot ?? 0}°`}</span>
                    </>
                  )}
                  {lockable(k.kind) && <TokenPuzzle k={k} state={state} run={run} onArm={setArming} />}
                </div>
              )}
            </li>
          ))}
        </ul>
        {error && <ErrorLine code={error} />}
        <p className="side-block__hint">{t("map.tokensHint")}</p>
      </section>
      {arming && <ArmDrawer state={state} puzzle={arming} onClose={() => setArming(null)} />}
    </aside>
  );
}

/** PUZ-05 on a picked token: the puzzle behind it (players see a lock and can ask for ACCESS), and ARM it from here (PUZ-04). */
function TokenPuzzle({ k, state, run, onArm }: { k: TToken; state: TRoomState; run: (name: string, payload: unknown) => Promise<boolean>; onArm: (p: TPuzzle) => void }) {
  const linked = state.puzzles.find((x) => x.id === k.puzzleId);
  return (
    <div className="token-puzzle">
      <label className="field__label" htmlFor={`puzzle-${k.id}`}>{t("map.puzzle")}</label>
      <select className="input input--compact select" id={`puzzle-${k.id}`} value={linked?.id ?? ""} onChange={(e) => void run("token:update", { tokenId: k.id, puzzleId: e.target.value || null })}>
        <option value="">{t("map.puzzleNone")}</option>
        {state.puzzles.map((x) => <option key={x.id} value={x.id}>{`${x.name} · ${t(`puzzle.type.${x.type}`)}`}</option>)}
      </select>
      {linked && <button className="btn btn--secondary btn--compact" type="button" onClick={() => onArm(linked)}><Icon id="sys.access" /><span>{t("puzzle.arm")}</span></button>}
      <p className="side-block__hint">{t(state.puzzles.length ? "map.puzzleHint" : "map.puzzleNoLibrary")}</p>
    </div>
  );
}

/** W-05-token: what the token is; PLACE TOKEN closes the drawer and the next click on the map drops it. */
export function PlaceTokenDrawer({ state, onClose, onPlace }: { state: TRoomState; onClose: () => void; onPlace: (k: NewToken) => void }) {
  const [kind, setKind] = useState<TToken["kind"]>("crew");
  const [icon, setIcon] = useState<string | null>(KIND_ICON.crew);
  const [glyph, setGlyph] = useState("");
  const [label, setLabel] = useState("");
  const [owner, setOwner] = useState("");
  const [hidden, setHidden] = useState(false);
  const [missing, setMissing] = useState(false);
  const className = useClassName();
  // The icons read as what they show: a class by its name, an object by its own, a kind's icon by the kind.
  const iconName = (id: IconId) => {
    const [set, name] = id.split(".") as [string, string];
    return set === "cls" ? className(name) : set === "obj" || set === "item" ? t(`map.obj.${name}`) : set === "tok" ? t(`map.tok.${name}`) : t(`map.kind.${name.slice("token_".length)}`);
  };
  const seatName = (seatId: string | null) => state.seats.find((s) => s.id === seatId)?.displayName;
  const characters = state.characters.filter((c) => c.status !== "retired");
  // A kind's own icon follows the kind, and so does one the new kind doesn't offer; another chosen one stays.
  const pickKind = (k: TToken["kind"]) => {
    setKind(k);
    if (icon && (Object.values(KIND_ICON).includes(icon as IconId) || !ICONS[k].includes(icon as IconId))) setIcon(KIND_ICON[k]);
  };
  // An object names itself until a label is typed.
  const pickIcon = (id: IconId) => {
    setIcon(id);
    setGlyph("");
    if (OBJECTS.includes(id) && (!label.trim() || OBJECTS.some((o) => iconName(o) === label))) setLabel(iconName(id));
  };
  // A character's token reads as them: its class's bust and, if none is typed, their last name.
  const pickOwner = (id: string) => {
    setOwner(id);
    const c = characters.find((x) => x.id === id);
    if (!c) return;
    if (c.classId && BUST[c.classId] && !glyph) setIcon(BUST[c.classId]!);
    if (!label.trim()) setLabel((c.name.split(" ").at(-1) ?? c.name).toUpperCase().slice(0, 24));
  };
  const place = () => {
    if (!label.trim()) return setMissing(true);
    const door = !glyph && icon && DOORS.has(icon) ? { door: { state: "closed" as const, zoneId: null } } : {};
    onPlace({ kind, label: label.trim(), icon: glyph ? null : icon, glyph, characterId: owner || null, hidden, ...door });
  };
  // ↵ in a field places the token, as the board shows (Andrés, 2026-10-12): this drawer only names a token, so the
  // rule that keeps a reflexive Enter from applying a drawer (Ctrl ↵) gives way here; Ctrl ↵ still works.
  const enter = (e: ReactKeyboardEvent) => {
    if (e.key !== "Enter" || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    place();
  };
  return (
    <Drawer title={t("map.placeToken")} icon="act.add" onClose={onClose} onSubmit={place} foot={
      <>
        {/* The board's CANCEL is the bordered secondary button. */}
        <button className="btn btn--secondary btn--compact" type="button" onClick={onClose}><span>{t("registry.cancel")}</span><kbd className="kbd">Esc</kbd></button>
        <button className="btn btn--primary btn--compact" type="submit"><Icon id="act.add" /><span>{t("map.placeToken")}</span><kbd className="kbd">↵</kbd></button>
      </>
    }>
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("map.kindLegend")}</legend>
        <div className="kind-grid">
          {KINDS.map((k) => (
            <button key={k} className={`kind-option kind-option--${k}`} type="button" aria-pressed={kind === k} onClick={() => pickKind(k)}>
              <Icon id={KIND_ICON[k]} className="px-icon px-icon--32" /><span>{t(`map.kind.${k}`)}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("map.iconLegend")}</legend>
        <div className="glyph-row">
          {ICONS[kind].map((id) => (
            <button key={id} className="icon-btn" type="button" aria-pressed={!glyph && icon === id} aria-label={iconName(id)} title={iconName(id)} onClick={() => pickIcon(id)}><Icon id={id} /></button>
          ))}
          <span className="field__label">{t("map.or")}</span>
          <input className="input input--compact" maxLength={2} placeholder="A1" aria-label={t("map.glyph")} value={glyph} onChange={(e) => setGlyph(e.target.value)} onKeyDown={enter} />
        </div>
      </fieldset>
      <div className="field-grid">
        <div className="field">
          <div className="field__head"><label className="field__label" htmlFor="tok-label">{t("map.label")}</label><span className="char-count">{`${label.length} / 24`}</span></div>
          <input className="input input--compact" id="tok-label" maxLength={24} data-autofocus value={label} aria-invalid={missing && !label.trim()} onChange={(e) => setLabel(e.target.value)} onKeyDown={enter} />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="tok-owner">{t("map.belongsTo")}</label>
          <select className="input input--compact select" id="tok-owner" value={owner} onChange={(e) => pickOwner(e.target.value)}>
            {characters.map((c) => <option key={c.id} value={c.id}>{seatName(c.seatId) ? `${c.name} · ${seatName(c.seatId)}` : c.name}</option>)}
            <option value="">{t("map.nobody")}</option>
          </select>
        </div>
      </div>
      <fieldset className="fieldset">
        <legend className="fieldset__legend">{t("map.visibility")}</legend>
        <div className="seg seg--icons" role="group" aria-label={t("map.visibility")}>
          <button className="seg__opt" type="button" aria-pressed={!hidden} onClick={() => setHidden(false)}><Icon id="map.reveal" /><span>{t("map.visible")}</span></button>
          <button className="seg__opt" type="button" aria-pressed={hidden} onClick={() => setHidden(true)}><Icon id="map.hide" /><span>{t("map.zone.hidden")}</span></button>
        </div>
      </fieldset>
      {missing && !label.trim() && <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{t("map.labelFirst")}</strong></span></div>}
      <p className="side-block__hint">{t("map.dropHint")}</p>
    </Drawer>
  );
}

/** PLAYERS SEE's side: how much of the room a phone receives, counted from the same projection the server sends. */
export function PlayersReceive({ state, shown, onExit }: { state: TRoomState; shown: TRoomState; onExit: () => void }) {
  const hidden = state.tokens.filter((k) => k.hidden).map((k) => k.label);
  const envZones = shown.zones.filter((z) => z.env !== null).length;
  return (
    <aside className="map-side" aria-label={t("map.receivesSide")}>
      <section className="side-block" aria-labelledby="pv-h">
        <div className="side-block__head"><h2 className="side-block__title" id="pv-h"><Icon id="roll.open" /><span>{t("map.receives")}</span></h2></div>
        <dl className="readout-list">
          <dt>{t("map.zonesTitle")}</dt><dd>{t("map.of", { n: shown.zones.length, total: state.zones.length })}</dd>
          <dt>{t("map.tokensTitle")}</dt><dd>{t("map.of", { n: shown.tokens.length, total: state.tokens.length })}</dd>
          <dt>{t("map.environment")}</dt><dd>{envZones ? t(envZones === 1 ? "map.envOneZone" : "map.envZones", { n: envZones }) : t("map.envGlobal")}</dd>
        </dl>
        <p className="side-block__hint">{t("map.receivesHint")}{hidden.length ? ` ${t("map.hiddenTokens", { names: hidden.join(", ") })}` : ""}</p>
        <div className="side-block__actions">
          <button className="btn btn--secondary btn--compact" type="button" onClick={onExit}><Icon id="act.close" /><span>{t("map.exitPlayersSee")}</span><kbd className="kbd">V</kbd></button>
        </div>
      </section>
    </aside>
  );
}
