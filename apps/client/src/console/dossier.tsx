import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { type RoomEvent, type TCharacter, insidePolygon } from "@4tl45/shared";
import { credits } from "../crew/crew-file.js";
import { linesOf } from "../crew/log.js";
import { t, useLocale } from "../i18n.js";
import { Icon, type IconId } from "../icon.js";
import { Deckplan, MapDefs } from "../map/deckplan.js";
import { ITEM_ICONS } from "./crew-tables.js";
import { useRoom } from "./frame.js";
import { StatusWord, useClassName } from "./ops-crew.js";
import { CLASS_ICON } from "./room.js";

// REP-07 (issue #2, PRD #65): the CREW DOSSIER, one character or the whole crew, the Warden's view: the sheet, its state,
// its history from the room's whole log, and where its token stands. No board: laid out for paper in the console's own
// colors (`print-color-adjust: exact`) from its approved parts (OPS's vitals, the crew file's stat tiles, the dock LOG's
// lines; issue #5), and the browser's print dialog saves it as a PDF, with no new dependency. Each character is a
// table, so its header and footer rows repeat on every printed page (the page margins stay dark).

/** The deckplan's pixels shown on each side of the token. */
const CROP = 180;

export function Dossier({ ids, onDone }: { ids: string[]; onDone: (failed?: string) => void }) {
  const { live, roomId } = useRoom();
  const state = live.state!;
  const locale = useLocale();
  const className = useClassName();
  const [events, setEvents] = useState<RoomEvent[] | null>(null);

  useEffect(() => {
    let gone = false;
    fetch(`/api/rooms/${roomId}/log`)
      .then((r) => (r.ok ? (r.json() as Promise<{ events: RoomEvent[] }>) : Promise.reject(new Error(String(r.status)))))
      .then((b) => !gone && setEvents(b.events), () => !gone && onDone("OFFLINE"));
    return () => void (gone = true);
  }, [roomId]);

  // Laid out, with the deckplan's tiles loaded, the print dialog opens; closing it closes the dossier.
  useEffect(() => {
    if (!events) return;
    let gone = false;
    const done = () => onDone();
    addEventListener("afterprint", done);
    const tiles = (state.map?.tiles ?? []).map((x) => new Promise((ok) => Object.assign(new Image(), { onload: ok, onerror: ok, src: x.url })));
    void Promise.all(tiles).then(() => !gone && requestAnimationFrame(() => print()));
    return () => {
      gone = true;
      removeEventListener("afterprint", done);
    };
  }, [events]);

  if (!events) return null;
  const when = (ts: number) => new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(ts);
  const chars = ids.flatMap((id) => (state.characters as TCharacter[]).filter((c) => c.id === id && c.stats));
  return createPortal(
    <div className="dossier">
      <MapDefs />
      {chars.map((c) => {
        const seat = state.seats.find((s) => s.id === c.seatId)?.displayName;
        const token = state.tokens.find((k) => k.characterId === c.id);
        const zone = token && state.zones.find((z) => z.mapId === token.mapId && insidePolygon(token, z.polygon));
        // Every fact that names this character, as the LOG reads it, oldest first.
        const history = linesOf(events.filter((e) => JSON.stringify(e.fact).includes(c.id)), state, true).sort((a, b) => a.seq - b.seq);
        // Each list as OPS and the crew file draw it: an icon, the line, a tag on its right.
        const lists: [string, IconId, [IconId, string, string?][]][] = [
          ["crew.skills", "mod.crew", c.skills.map((s) => ["roll.success", s.name, t(`crew.tier.${s.tier}`)])],
          ["crew.weapons", "item.pistol", c.weapons.map((w) => [w.shots === null ? "item.knife" : "item.pistol", [w.name, w.damage, t(`ops.woundType.${w.woundType}`)].join(" · "), w.shots === null ? undefined : t("dossier.shots", { n: w.shots })])],
          ["crew.inventory", "item.crate", c.inventory.map((i) => [(ITEM_ICONS as string[]).includes(i.icon ?? "") ? (i.icon as IconId) : "item.crate", i.name, i.qty === 1 ? undefined : `×${i.qty}`])],
          ["crew.conditions", "vit.condition", c.conditions.map((x) => ["vit.condition", x.name])],
          ["crew.traits", "sys.warden", (c.traits ?? []).map((x) => ["sys.warden", x.effect ? `${x.name} · ${x.effect}` : x.name])],
          [`${t("crew.trinket")} · ${t("crew.patch")}`, "item.trinket", [c.trinket && ["item.trinket", c.trinket], c.patch && ["item.patch", c.patch]].filter((x): x is [IconId, string] => !!x)]
        ];
        const tile = (k: string, n: number, icon: string) => (
          <div key={k} className="dossier__tile"><dt><Icon id={`${icon}.${k}` as IconId} className="px-icon" /><span>{t(`score.${k}`)}</span></dt><dd>{n}</dd></div>
        );
        return (
          <table className="dossier__page" key={c.id}>
            <thead><tr><td><div className="dossier__run"><span><b className="dossier__brand">4TL45</b>{t("dossier.title")}</span><span>{`${state.room.name} · ${c.name}`}</span></div></td></tr></thead>
            <tfoot><tr><td><div className="dossier__run"><span>{t("dossier.printed", { date: when(Date.now()) })}</span></div></td></tr></tfoot>
            <tbody><tr><td className="dossier__body">
              <header className="dossier__id">
                <span className="dossier__cls"><Icon id={CLASS_ICON[c.classId] ?? "mod.crew"} className="px-icon px-icon--32" /></span>
                <div>
                  <h1 className="dossier__name">{c.name}</h1>
                  <p className="dossier__meta">
                    {[className(c.classId), c.pronouns, seat ? `${t("crew.seat")} ${seat}` : t("crew.unassigned"), `${t("crew.highScore")} ${c.highScore}`].filter(Boolean).map((x, i) => <span key={i}>{x}</span>)}
                    <StatusWord status={c.status} />
                  </p>
                </div>
              </header>
              <div className="dossier__vitals">
                <div className="vital">
                  <Icon id="vit.health" className="px-icon" /><span className="vital__label">{t("ops.health")}</span>
                  <span className="vital__value">{c.health.current}<small>/ {c.health.max}</small></span>
                  <div className={c.health.current <= c.health.max / 3 ? "gauge gauge--low" : "gauge"}>
                    {Array.from({ length: c.health.max }, (_, i) => <i key={i} className={i < c.health.current ? "gauge__cell gauge__cell--on" : "gauge__cell"} />)}
                  </div>
                </div>
                <div className={c.wounds.current > 0 ? "vital vital--warning" : "vital"}>
                  <Icon id="vit.wound" className="px-icon" /><span className="vital__label">{t("ops.wounds")}</span>
                  <span className="vital__value">
                    <span className="pips">{Array.from({ length: c.wounds.max }, (_, i) => <i key={i} className={i < c.wounds.current ? "pip pip--on" : "pip"} />)}</span>
                    {c.wounds.current}<small>/ {c.wounds.max}</small>
                  </span>
                </div>
                <div className="vital">
                  <Icon id="vit.stress" className="px-icon" /><span className="vital__label">{t("ops.stress")}</span>
                  <span className="vital__value">{c.stress.current}<small>{t("dossier.min", { n: c.stress.min })}</small></span>
                </div>
                <div className={c.armor?.destroyed ? "vital vital--warning" : "vital"}>
                  <Icon id={c.armor?.destroyed ? "vit.armor_destroyed" : "vit.armor"} className="px-icon" /><span className="vital__label">{t("ops.armor")}</span>
                  <span className="vital__value">{!c.armor ? "—" : c.armor.destroyed ? t("ops.destroyed") : t("dossier.apDr", { ap: c.armor.ap, dr: c.armor.dr })}</span>
                  {c.armor && <span className="dossier__armor">{c.armor.name}</span>}
                </div>
                {c.bleeding > 0 && (
                  <div className="vital vital--warning">
                    <Icon id="vit.bleeding" className="px-icon" /><span className="vital__label">{t("ops.woundType.bleeding")}</span><span className="vital__value">{c.bleeding}</span>
                  </div>
                )}
                <div className="vital">
                  <Icon id="item.credits" className="px-icon" /><span className="vital__label">{t("crew.credits")}</span><span className="vital__value">{credits(c.credits)}</span>
                </div>
              </div>
              <div className="dossier__scores">
                <section><h2 className="dossier__label">{t("file.stats")}</h2><dl>{(["strength", "speed", "intellect", "combat"] as const).map((k) => tile(k, c.stats[k], "stat"))}</dl></section>
                <section><h2 className="dossier__label">{t("file.saves")}</h2><dl>{(["sanity", "fear", "body"] as const).map((k) => tile(k, c.saves[k], "save"))}</dl></section>
              </div>
              <div className="dossier__cols">
                {lists.filter(([, , xs]) => xs.length).map(([key, icon, xs]) => (
                  <section key={key} className="dossier__section">
                    <h2 className="editor-section__title"><Icon id={icon} className="px-icon" /><span>{key.includes(".") ? t(key) : key}</span></h2>
                    <ul className="b-list">{xs.map(([i, text, tag], n) => <li key={n} className="dossier__row"><Icon id={i} className="px-icon" /><span>{text}</span>{tag && <span className="tag">{tag}</span>}</li>)}</ul>
                  </section>
                ))}
                <section className="dossier__section dossier__keep">
                  <h2 className="editor-section__title"><Icon id="map.token_crew" className="px-icon" /><span>{t("dossier.position")}</span></h2>
                  <p>{!token || !state.map ? t("dossier.offMap") : zone ? zone.name : t("dossier.noZone")}</p>
                  {token && state.map && (
                    <svg className="dossier__map" viewBox={`${token.x - CROP} ${token.y - CROP} ${2 * CROP} ${2 * CROP}`} style={{ "--w": `${state.map.width}px`, "--h": `${state.map.height}px` } as CSSProperties} aria-hidden="true">
                      <Deckplan map={state.map} zones={state.zones} tokens={state.tokens} look="play" label="" marks={{ focused: zone?.id ?? null, ping: new Set(), token: token.id, ruler: null }} />
                    </svg>
                  )}
                </section>
              </div>
              {c.notes && (
                <section className="dossier__section">
                  <h2 className="editor-section__title"><Icon id="mod.notes" className="px-icon" /><span>{t("crew.notes")}</span></h2>
                  <p className="dossier__notes">{c.notes}</p>
                </section>
              )}
              <section className="dossier__section">
                <h2 className="editor-section__title"><Icon id="mod.log" className="px-icon" /><span>{t("dossier.history")}</span></h2>
                {history.length ? (
                  <ol className="b-list dossier__history">
                    {history.map((l) => (
                      <li key={l.seq} className="feed-mark">
                        <time className="feed-mark__time" dateTime={new Date(l.ts).toISOString()}>{when(l.ts)}</time>
                        <Icon id={l.icon} className="px-icon" />
                        <span className="feed-mark__text"><span className="feed-mark__detail">{l.text}</span></span>
                      </li>
                    ))}
                  </ol>
                ) : <p>{t("dossier.noHistory")}</p>}
              </section>
            </td></tr></tbody>
          </table>
        );
      })}
    </div>,
    document.body
  );
}
