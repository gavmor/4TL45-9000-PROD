import { SECTIONS } from "@4tl45/shared/src/updates";
import { t, useLocale } from "../i18n.js";
import { RELEASES } from "../releases.js";
import { BackHome, usePageTitle } from "../shell.js";

// H-03 Updates (HOM-02): release notes newest first, 10 per page.
const PER_PAGE = 10;

export function Updates() {
  const locale = useLocale();
  usePageTitle(t("updates.title"));
  const pages = Math.max(1, Math.ceil(RELEASES.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Number(new URLSearchParams(location.search).get("page")) || 1));
  const shown = RELEASES.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const link = (p: number) => (p === 1 ? "/updates" : `/updates?page=${p}`);

  return (
    <main id="main" className="page">
      <div className="page-head">
        <div className="page-head__text">
          <BackHome />
          <h1 className="page-head__title">{t("updates.title")}</h1>
          <p className="page-head__lede">{t("updates.lede")}</p>
        </div>
      </div>
      {!shown.length ? (
        <div className="empty" style={{ marginBottom: "var(--space-24)" }}>
          <h2 className="empty__title">{t("updates.empty.title")}</h2>
          <p className="empty__text">{t("updates.empty.text")}</p>
        </div>
      ) : (
        <div className="updates-layout">
          <ul className="version-index" aria-label={t("updates.versions")}>
            {shown.map((r, i) => (
              <li key={r.version}><a href={`#v${r.version}`} aria-current={i === 0 || undefined}>{r.version}</a></li>
            ))}
          </ul>
          <div>
            {shown.map((r) => (
              <article key={r.version} className="release-full" id={`v${r.version}`}>
                <div className="release-full__head">
                  <h2 className="release-full__version">{r.version}</h2>
                  <time className="release__date" dateTime={r.date}>{r.date}</time>
                  {r === RELEASES[0] && <span className="tag tag--published">{t("updates.current")}</span>}
                </div>
                <div className="release-full__sections">
                  {SECTIONS.filter((s) => r.notes[locale][s].length).map((s) => (
                    <section key={s} className="release-full__section">
                      <h3><span className={`tag tag--${s}`}>{t(`tag.${s}`)}</span></h3>
                      <ul className="release-full__list">
                        {r.notes[locale][s].map((item, n) => <li key={n}>{item}</li>)}
                      </ul>
                    </section>
                  ))}
                </div>
              </article>
            ))}
            {pages > 1 && (
              <nav className="pagination" aria-label={t("updates.pages")}>
                <a className="pagination__link" href={link(page - 1)} aria-disabled={page === 1 || undefined}>
                  <span className="icon icon--glyph" aria-hidden="true">◂</span><span className="visually-hidden">{t("updates.prev")}</span>
                </a>
                {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
                  <a key={p} className="pagination__link" href={link(p)} aria-current={p === page ? "page" : undefined}>{p}</a>
                ))}
                <a className="pagination__link" href={link(page + 1)} aria-disabled={page === pages || undefined}>
                  <span className="icon icon--glyph" aria-hidden="true">▸</span><span className="visually-hidden">{t("updates.next")}</span>
                </a>
              </nav>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
