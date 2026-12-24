import { useEffect, useState } from "react";
import { type RoomEvent, type TCharacter, isGone, sessionsOf } from "@4tl45/shared";
import { hms, two } from "../api.js";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { failWords, useRoom } from "./frame.js";
import { useClassName } from "./ops-crew.js";
import { ReplayView } from "./replay-view.js";

// W-09 · REPLAY (design docs/design/v2/warden-b/pages/W-09.html; REP-01, REP-02). This slice is its ARCHIVE (REP-02):
// PAST SESSIONS, the room's ended sessions from its log (`GET /api/rooms/:id/log`, `sessionsOf`), and THE FALLEN, its
// dead and retired characters with High Score. Read only. OPEN replays a session (`replay-view.tsx`, REP-01), kept in
// the address as `?session=NN`; ARCHIVE or Esc comes back.

/** A date as the board writes it, the same in both languages. */
const day = (ts: number) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(ts);

export function ReplayModule() {
  const { live, roomId } = useRoom();
  const state = live.state!;
  const className = useClassName();
  const [log, setLog] = useState<RoomEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<number | null>(() => Number(new URLSearchParams(location.search).get("session")) || null);
  const show = (n: number | null) => {
    setOpen(n);
    history.replaceState(null, "", n === null ? location.pathname : `?session=${two(n)}`);
  };

  useEffect(() => {
    let gone = false;
    fetch(`/api/rooms/${roomId}/log`)
      .then((r) => (r.ok ? (r.json() as Promise<{ events: RoomEvent[] }>) : Promise.reject(new Error(String(r.status)))))
      .then((b) => !gone && setLog(b.events), () => !gone && setFailed(true));
    return () => void (gone = true);
  }, [roomId]);

  const sessions = log ? sessionsOf(log).filter((s) => s.endedAt !== null).reverse() : [];
  // The session a character fell or retired in: the one holding the last change of its status to dead or retired.
  const fellIn = (id: string) => {
    const e = log?.findLast((x) => (x.fact.t === "character:status" || x.fact.t === "character:patched") && x.fact.characterId === id && ["dead", "retired"].includes((x.fact.t === "character:status" ? x.fact.status : x.fact.patch.status) ?? ""));
    return e ? { seq: e.seq, n: sessionsOf(log!).find((s) => e.seq > s.from && (s.to === null || e.seq <= s.to))?.n } : { seq: 0, n: undefined };
  };
  const fallen = (state.characters as TCharacter[]).filter(isGone).map((c) => ({ c, ...fellIn(c.id) })).sort((a, b) => b.seq - a.seq);
  const words = failed ? failWords("OFFLINE") : null;
  const replaying = open !== null ? sessions.find((s) => s.n === open) : undefined;
  if (log && replaying) return <ReplayView log={log} session={replaying} onClose={() => show(null)} />;

  return (
    <div className="module">
      <div className="module-head">
        <h1 className="module-head__title"><Icon id="mod.replay" /><span>{t("frame.module.replay")}</span><kbd className="kbd">7</kbd></h1>
        <div className="module-head__meta"><span>{t("replay.meta", { room: live.state!.room.name })}</span><span>{t("replay.readOnly")}</span></div>
      </div>
      {words && <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{words[0]}</strong> · <span>{words[1]}</span></span></div>}
      {log && !sessions.length && !fallen.length ? (
        <div className="empty">
          <h2 className="empty__title">{t("replay.empty")}</h2>
          <p className="empty__text">{t("replay.emptyText")}</p>
          <a className="btn btn--secondary btn--compact" href={`/warden/room/${roomId}/room`}><Icon id="mod.room" /><span>{t("replay.goRoom")}</span><kbd className="kbd">8</kbd></a>
        </div>
      ) : log && (
        <div className="archive-layout">
          <section className="cpanel" aria-labelledby="ses-h">
            <div className="cpanel__head"><h2 className="cpanel__title" id="ses-h"><Icon id="sys.clock" /><span>{t("replay.sessions")}</span></h2><span className="cpanel__count">{sessions.length}</span></div>
            <div className="cpanel__body">
              {sessions.length ? (
                <table className="session-table">
                  <thead><tr><th>{t("replay.col.session")}</th><th>{t("replay.col.date")}</th><th className="is-num">{t("replay.col.length")}</th><th className="is-num">{t("replay.col.events")}</th><th className="is-num">{t("replay.col.deaths")}</th><th><span className="visually-hidden">{t("replay.open")}</span></th></tr></thead>
                  <tbody>
                    {sessions.map((s) => (
                      <tr key={s.n}>
                        <td>{two(s.n)}</td>
                        <td>{day(s.startedAt)}</td>
                        <td className="is-num">{hms(s.endedAt! - s.startedAt).replace(/^0(?=\d:)/, "")}</td>
                        <td className="is-num">{s.events}</td>
                        <td className="is-num"><span className="session-table__deaths">{s.deaths.length > 0 && <Icon id="vit.dead" />}{s.deaths.length}</span></td>
                        <td><button className="btn btn--sm btn--secondary" type="button" aria-label={t("replay.openN", { n: two(s.n) })} onClick={() => show(s.n)}><Icon id="mod.replay" /><span>{t("replay.open")}</span></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="field__hint">{t("replay.emptyText")}</p>}
            </div>
          </section>
          <section className="cpanel" aria-labelledby="fal-h">
            <div className="cpanel__head"><h2 className="cpanel__title" id="fal-h"><Icon id="vit.dead" /><span>{t("replay.fallen")}</span></h2><span className="cpanel__count">{fallen.length}</span></div>
            <div className="cpanel__body cpanel__body--flush">
              {fallen.length ? (
                <ul className="b-list">
                  {fallen.map(({ c, n }) => (
                    <li key={c.id} className="fallen">
                      <Icon id={c.status === "dead" ? "vit.dead" : "vit.retired"} className="px-icon px-icon--32" />
                      <span className="fallen__name">
                        <span>{c.name}</span>
                        <span className="fallen__meta">{[c.classId && className(c.classId), t(`ops.status.${c.status}`), n !== undefined && t("room.sessionN", { n: two(n) })].filter(Boolean).join(" · ")}</span>
                      </span>
                      <span className="fallen__score"><strong>{c.highScore}</strong><span>{t("crew.highScore")}</span></span>
                    </li>
                  ))}
                </ul>
              ) : <p className="field__hint" style={{ padding: "var(--cs-4)" }}>{t("replay.noFallen")}</p>}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
