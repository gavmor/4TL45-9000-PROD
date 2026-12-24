import { useState } from "react";
import { two, useApi } from "../api.js";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { signedIn, type Session } from "../session.js";
import { BackHome, usePageTitle } from "../shell.js";
import { NewsEditor } from "./news-editor.js";

// H-06 Admin news (HOM-03): the list, and the editor at ?edit=<slug> or ?new=1 (URLs, so a reload keeps your place).

export interface AdminPost {
  slug: string;
  titleEn: string;
  titleEs: string;
  bodyEn: string;
  bodyEs: string;
  pinned: boolean;
  status: "draft" | "published";
  /** UTC ISO, or null on an undated draft. */
  publishAt: string | null;
  updatedAt: string;
}

export type Shown = "draft" | "scheduled" | "published";
export const shownStatus = (p: Pick<AdminPost, "status" | "publishAt">, now = Date.now()): Shown =>
  p.status === "draft" ? "draft" : p.publishAt && Date.parse(p.publishAt) > now ? "scheduled" : "published";
export const hasEs = (p: Pick<AdminPost, "titleEs" | "bodyEs">) => !!p.titleEs.trim() && !!p.bodyEs.trim();

/** Local "YYYY-MM-DD" and "YYYY-MM-DD HH:MM", as the design's table shows them. */
export const localDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
export const localTime = (iso: string) => {
  const d = new Date(iso);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};

type Filter = "all" | "draft" | "published" | "pinned";
const FILTERS: Filter[] = ["all", "draft", "published", "pinned"];
const matches = (f: Filter, p: AdminPost) =>
  f === "all" || (f === "pinned" ? p.pinned : shownStatus(p) === f);

export function AdminNews({ session }: { session: Session }) {
  usePageTitle(t("admin.title"));
  if (session === undefined) return <main id="main" className="page page--wide" aria-busy="true" />;
  if (!session?.admin) {
    return (
      <main id="main" className="page">
        <section className="doc" aria-labelledby="ad-h">
          <div className="status-block status-block--warning" role="alert">
            <span className="status-block__icon"><Icon id="act.lock" className="icon" /></span>
            <div className="status-block__body">
              <h1 id="ad-h" className="status-block__title">{t("admin.only.title")}</h1>
              <p className="status-block__text">{t(signedIn(session) ? "admin.only.other" : "admin.only.signIn")}</p>
              <div className="btn-row">
                {!signedIn(session) && <a className="btn btn--primary frame" href="/signin">{t("shell.signIn")}</a>}
                <BackHome className="btn btn--ghost" />
              </div>
            </div>
          </div>
        </section>
      </main>
    );
  }
  return <AdminNewsPage />;
}

function AdminNewsPage() {
  // Read once, at load (every navigation here is a full load): after a save the editor rewrites the URL to the new
  // slug, which the list fetched at load doesn't hold, and a re-render must not swap the open editor for "not found".
  const [q] = useState(() => new URLSearchParams(location.search));
  const edit = q.get("edit");
  const posts = useApi<AdminPost[]>("/api/admin/news");
  const [filter, setFilter] = useState<Filter>("all");

  if (q.has("new")) return <NewsEditor post={null} />;
  if (posts.state === "loading") return <main id="main" className="page page--wide" aria-busy="true" />;
  if (posts.state !== "ok") {
    return (
      <main id="main" className="page page--wide">
        <div className="notice notice--offline" role="alert">
          <Icon id="com.disconnected" className="icon" />
          <div className="notice__body">
            <span className="notice__title">{t("admin.loadFailed")}</span>
            <span className="notice__text">{t("home.newsOffline.text")}</span>
          </div>
          <button className="btn btn--sm btn--secondary" type="button" onClick={() => location.reload()}>
            <Icon id="mod.replay" className="icon" /><span>{t("shell.offline.retry")}</span>
          </button>
        </div>
      </main>
    );
  }
  if (edit !== null) {
    const post = posts.data.find((p) => p.slug === edit);
    if (post) return <NewsEditor post={post} />;
    return (
      <main id="main" className="page">
        <section className="doc" aria-labelledby="nf-h">
          <div className="status-block status-block--offline">
            <span className="status-block__icon"><Icon id="com.disconnected" className="icon" /></span>
            <div className="status-block__body">
              <h1 id="nf-h" className="status-block__title">{t("news.notFound.title")}</h1>
              <p className="status-block__text">{t("news.notFound.text")}</p>
              <div className="btn-row"><a className="btn btn--secondary" href="/admin/news">{t("admin.allPosts")}</a></div>
            </div>
          </div>
        </section>
      </main>
    );
  }

  const list = posts.data;
  const shown = list.filter((p) => matches(filter, p));
  return (
    <main id="main" className="page page--wide">
      <div className="page-head">
        <div className="page-head__text">
          <span className="kicker">{t("admin.kicker")}</span>
          <h1 className="page-head__title">{t("admin.title")}</h1>
        </div>
        <a className="btn btn--primary frame" href="/admin/news?new=1"><Icon id="act.add" className="icon" /><span>{t("admin.new")}</span></a>
      </div>
      {!list.length ? (
        <div className="empty">
          <h2 className="empty__title">{t("admin.empty.title")}</h2>
          <p className="empty__text">{t("admin.empty.text")}</p>
          <a className="btn btn--primary frame" href="/admin/news?new=1"><Icon id="act.add" className="icon" /><span>{t("admin.new")}</span></a>
        </div>
      ) : (
        <>
          <div className="filter-row">
            <div className="seg" role="group" aria-label={t("admin.filter")}>
              {FILTERS.map((f) => (
                <button key={f} className="seg__opt" type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {t(`admin.filter.${f}`)} · {list.filter((p) => matches(f, p)).length}
                </button>
              ))}
            </div>
            <span className="field__hint">{t("admin.pinnedHint")}</span>
          </div>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">{t("admin.col.title")}</th>
                  <th scope="col">{t("admin.col.languages")}</th>
                  <th scope="col">{t("admin.col.status")}</th>
                  <th scope="col">{t("admin.col.pin")}</th>
                  <th scope="col">{t("admin.col.publish")}</th>
                  <th scope="col">{t("admin.col.updated")}</th>
                  <th scope="col"><span className="visually-hidden">{t("admin.col.actions")}</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => {
                  const href = `/admin/news?edit=${encodeURIComponent(p.slug)}`;
                  const status = shownStatus(p);
                  return (
                    <tr key={p.slug}>
                      <td className="data-table__primary"><a href={href}>{p.titleEn}</a></td>
                      <td>
                        <span className="tag tag--published">EN <Icon id="roll.success" className="icon" /></span>{" "}
                        {hasEs(p) ? (
                          <span className="tag tag--published">ES <Icon id="roll.success" className="icon" /></span>
                        ) : (
                          <span className="tag tag--missing"><Icon id="roll.panic" className="icon" />ES <span>{t("admin.missing")}</span></span>
                        )}
                      </td>
                      <td><span className={`tag tag--${status}`}>{t(`admin.status.${status}`)}</span></td>
                      <td>{p.pinned ? <span className="tag tag--pinned"><span>{t("home.pinned")}</span></span> : <span aria-label={t("admin.notPinned")}>—</span>}</td>
                      <td className="data-table__num">{p.publishAt ? localDate(p.publishAt) : "—"}</td>
                      <td className="data-table__num">{localDate(p.updatedAt)} {localTime(p.updatedAt)}</td>
                      <td className="data-table__actions">
                        <a className="btn btn--sm btn--secondary" href={href} aria-label={`${t("admin.edit")}: ${p.titleEn}`}>{t("admin.edit")}</a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}
