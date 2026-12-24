import { useApi, type Lang2 } from "../api.js";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { BackHome, usePageTitle, type Relay } from "../shell.js";

// H-02 News post (HOM-04). The body HTML is rendered and sanitized by the server (markdown-it, raw HTML off).

interface Post {
  slug: string;
  date: string;
  pinned: boolean;
  author: string;
  title: Lang2;
  html: Lang2;
}

export function NewsPost({ slug, relay }: { slug: string; relay: Relay }) {
  const locale = useLocale();
  const post = useApi<Post>(`/api/news/${encodeURIComponent(slug)}`, relay.epoch);
  usePageTitle(post.state === "ok" ? post.data.title[locale] : t("news.title"));

  if (post.state === "loading") return <main id="main" className="page" aria-busy="true" />;
  if (post.state !== "ok") {
    const missing = post.state === "missing";
    return (
      <main id="main" className="page">
        <section className="doc" aria-labelledby="nf-h">
          <div className="status-block status-block--offline">
            <span className="status-block__icon"><Icon id="com.disconnected" className="icon" /></span>
            <div className="status-block__body">
              <h1 id="nf-h" className="status-block__title">{t(missing ? "news.notFound.title" : "home.newsOffline.title")}</h1>
              <p className="status-block__text">{t(missing ? "news.notFound.text" : "home.newsOffline.text")}</p>
              <div className="btn-row"><BackHome className="btn btn--secondary" /></div>
            </div>
          </div>
        </section>
      </main>
    );
  }

  const p = post.data;
  return (
    <main id="main" className="page">
      <article className="doc">
        <BackHome />
        <div className="doc__meta">
          {p.pinned && <span className="tag tag--pinned"><span>{t("home.pinned")}</span></span>}
          <time dateTime={p.date}>{p.date}</time>
          <span>{t("news.by")} {p.author}</span>
        </div>
        <h1 className="doc__title">{p.title[locale]}</h1>
        <div className="prose" dangerouslySetInnerHTML={{ __html: p.html[locale] }} />
      </article>
    </main>
  );
}
