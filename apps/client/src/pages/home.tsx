import { useState, type CSSProperties } from "react";
import { clock, useApi, useNow, type Lang2 } from "../api.js";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { signedIn, signOut, type Session } from "../session.js";
import { usePageTitle, type Relay } from "../shell.js";
import { RELEASES } from "../releases.js";
import { savedSeat } from "../crew/seat.js";
import { useCodeCells } from "../code-cells.js";

// H-01 Home (HOM-01): JOIN WITH CODE, news, updates, Warden entry, ABOUT MOTHERSHIP (HOM-05).

export interface NewsItem {
  slug: string;
  date: string;
  pinned: boolean;
  title: Lang2;
  excerpt: Lang2;
}

function ago(ms: number, locale: string): string {
  const days = Math.round((ms - Date.now()) / 86_400_000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  return days === 0 ? rtf.format(Math.round((ms - Date.now()) / 3_600_000), "hour") : rtf.format(days, "day");
}

type JoinError = { kind: "bad" } | { kind: "limited"; until: number; wait: number };

function JoinForm({ relay }: { relay: Relay }) {
  const [error, setError] = useState<JoinError>();
  const cells = useCodeCells(new URLSearchParams(location.search).get("code") ?? "", () => setError(undefined));
  const now = useNow(error?.kind === "limited");
  const [busy, setBusy] = useState(false);
  const down = relay.online === false;
  const next = cells.next;

  async function submit(e: { preventDefault(): void }) {
    e.preventDefault();
    if (next !== -1) return cells.focus(next);
    const code = cells.code;
    setBusy(true);
    try {
      const res = await fetch(`/api/rooms/${code}`);
      if (res.ok) return location.assign(`/join?code=${code}`);
      if (res.status === 404) {
        setError({ kind: "bad" });
        cells.focus(0); // back to the cells: retyping replaces the code
      }
      else if (res.status === 429) {
        const wait = ((await res.json()) as { retryInMs: number }).retryInMs;
        setError({ kind: "limited", until: Date.now() + wait, wait });
      }
      else relay.retryNow();
    } catch {
      relay.retryNow();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="join__form" action="/join" method="get" onSubmit={submit} noValidate>
      <fieldset className={`code-input${error ? " code-input--error" : ""}`}>
        <legend className="code-input__legend">{t("home.code.legend")}</legend>
        <div className="code-input__cells">
          {cells.cells.map((_, i) => (
            <span key={i} className={`code-input__slot frame${i === next && !down ? " code-input__slot--next" : ""}`}>
              <input
                {...cells.cell(i)}
                className="code-input__cell"
                type="text"
                inputMode="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={1}
                pattern="[A-Za-z0-9]"
                aria-label={t("home.code.cell", { n: i + 1 })}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "code-error" : undefined}
                disabled={down}
              />
            </span>
          ))}
        </div>
      </fieldset>
      {error && (
        <p className="field-error" id="code-error" role="alert">
          <Icon id="roll.panic" className="icon" />
          <span>{t(error.kind === "bad" ? "home.badCode" : "home.rateLimited")}</span>
          <span className="field-error__detail">
            {error.kind === "bad" ? (
              t("home.badCode.detail")
            ) : (
              <>
                {/* The alert is read once; only the eyes get the ticking countdown. */}
                <span aria-hidden="true">{t("home.rateLimited.detail", { time: clock(error.until - now) })}</span>
                <span className="visually-hidden">{t("home.rateLimited.detail", { time: clock(error.wait) })}</span>
              </>
            )}
          </span>
        </p>
      )}
      <button className="btn btn--primary btn--lg frame boot-in" style={{ "--i": 2 } as CSSProperties} type="submit" disabled={down || busy} aria-busy={busy || undefined}>
        {t("home.join")}
      </button>
    </form>
  );
}

function News({ relay }: { relay: Relay }) {
  const locale = useLocale();
  const news = useApi<NewsItem[]>("/api/news", relay.epoch);
  if (relay.online === false || news.state === "error")
    return (
      <div className="notice notice--offline">
        <Icon id="com.disconnected" className="icon" />
        <div className="notice__body">
          <span className="notice__title">{t("home.newsOffline.title")}</span>
          <span className="notice__text">{t("home.newsOffline.text")}</span>
        </div>
      </div>
    );
  if (news.state !== "ok") return null;
  if (!news.data.length)
    return (
      <div className="empty">
        <h3 className="empty__title">{t("home.noNews.title")}</h3>
        <p className="empty__text">{t("home.noNews.text")}</p>
      </div>
    );
  return (
    <ul className="news-list">
      {news.data.slice(0, 3).map((p) => (
        <li key={p.slug} className="news-item">
          <time className="news-item__date" dateTime={p.date}>{p.date}</time>
          <div className="news-item__body">
            {p.pinned && <span className="tag tag--pinned"><span>{t("home.pinned")}</span></span>}
            <h3 className="news-item__title"><a href={`/news/${encodeURIComponent(p.slug)}`}>{p.title[locale]}</a></h3>
            <p className="news-item__excerpt">{p.excerpt[locale]}</p>
            <a className="news-item__more" href={`/news/${encodeURIComponent(p.slug)}`} aria-label={`${t("home.readMore")} ${p.title[locale]}`}>{t("home.readMore")}</a>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Updates() {
  const locale = useLocale();
  return (
    <ul className="release-list">
      {RELEASES.slice(0, 3).map((r) => {
        const notes = r.notes[locale];
        const highlights = (["new", "changed", "fixed"] as const).flatMap((s) => notes[s].map((text) => ({ s, text }))).slice(0, 2);
        return (
          <li key={r.version} className="release">
            <span className="release__version">{r.version}</span>
            <div className="release__meta">
              <time className="release__date" dateTime={r.date}>{r.date}</time>
              <ul className="release__notes">
                {highlights.map((h, n) => (
                  <li key={n}><span className={`tag tag--${h.s}`}>{t(`tag.${h.s}`)}</span><span>{h.text}</span></li>
                ))}
              </ul>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Stable, so focus moves to the player once, when it mounts, and never again on a re-render. */
const focusOnMount = (f: HTMLIFrameElement | null) => f?.focus();

/** HOM-05. The video is NFR-06's one exception (#65): nothing reaches YouTube until PLAY VIDEO. */
function About() {
  const [play, setPlay] = useState(false);
  return (
    <div className="band">
      <div className="band__grid band__grid--about">
        <section className="band__col" aria-labelledby="about-h">
          <h2 id="about-h" className="kicker">{t("home.about")}</h2>
          <h3 className="panel__title">{t("home.about.title")}</h3>
          <div className="prose">
            <p>{t("home.about.text")}</p>
            <ul>
              {(["rolls", "stress", "wounds", "terminal"] as const).map((k) => (
                <li key={k}><strong>{t(`home.about.${k}`)}</strong> {t(`home.about.${k}.text`)}</li>
              ))}
            </ul>
          </div>
          <div className="btn-row">
            <a className="btn btn--secondary" href="https://www.mothershiprpg.com/">{t("home.about.site")}</a>
          </div>
        </section>
        <section className="band__col" aria-labelledby="video-h">
          <h2 id="video-h" className="kicker">{t("home.about.video")}</h2>
          {play ? (
            // YouTube refuses an embed with no Referer, and this site's policy is same-origin.
            <iframe
              ref={focusOnMount}
              className="video frame"
              src="https://www.youtube-nocookie.com/embed/WbH83E83ZTU?autoplay=1"
              title={t("home.about.frame")}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          ) : (
            <button className="video video--poster frame" type="button" aria-label={t("home.about.play")} aria-describedby="video-hint" onClick={() => setPlay(true)}>
              <span className="video__play" aria-hidden="true">►</span>
              <span className="video__label">{t("home.about.play")}</span>
              <span className="field__hint" id="video-hint">{t("home.about.playHint")}</span>
            </button>
          )}
          <p className="field__hint">{t("home.about.credit")}</p>
        </section>
      </div>
    </div>
  );
}

export function Home({ relay, session }: { relay: Relay; session: Session }) {
  const locale = useLocale();
  const seat = savedSeat();
  usePageTitle(t("home.title"));

  return (
    <main id="main">
      <div className="page">
        <section className="join" aria-labelledby="tagline">
          <JoinForm relay={relay} />
          {seat && (
            <div className="seat">
              <div className="seat__text">
                <span className="seat__label">{t("home.seat.label")}</span>
                <span className="seat__room">{seat.roomName}</span>
                <span className="field__hint">{t("home.seat.as", { callsign: seat.callsign, when: ago(seat.lastSeen, locale) })}</span>
              </div>
              <a className="btn btn--secondary" href={`/join?code=${encodeURIComponent(seat.code)}`}>{t("home.seat.rejoin", { room: seat.roomName })}</a>
            </div>
          )}
          <h1 id="tagline" className="join__tagline boot-in" style={{ "--i": 4 } as CSSProperties}>{t("home.tagline")}</h1>
          <p className="join__intro boot-in" style={{ "--i": 5 } as CSSProperties}>{t("home.intro")}</p>
        </section>
      </div>

      <div className="band">
        <div className="band__grid">
          <section className="band__col" aria-labelledby="news-h">
            <h2 id="news-h" className="kicker">{t("home.news")}</h2>
            <News relay={relay} />
          </section>
          <section className="band__col" aria-labelledby="upd-h">
            <h2 id="upd-h" className="kicker">{t("home.updates")}</h2>
            <Updates />
            <a className="news-item__more" href="/updates">{t("home.allUpdates")}</a>
          </section>
          <section className="band__col" aria-labelledby="warden-h">
            <h2 id="warden-h" className="kicker">{t("home.warden")}</h2>
            {signedIn(session) ? (
              <div className="panel frame">
                <p className="panel__text">{t("home.warden.as")} <strong>{session.email}</strong></p>
                <p className="panel__text">
                  {t(`home.warden.rooms.${new Intl.PluralRules(locale).select(session.rooms.total) === "one" ? "one" : "other"}`, { n: session.rooms.total })}
                  {" · "}
                  {t("home.warden.live", { n: session.rooms.live })}
                </p>
                <div className="btn-row">
                  <a className="btn btn--primary frame" href="/warden">{t("home.warden.open")}</a>
                  <button className="btn btn--ghost" type="button" onClick={signOut}>{t("shell.signOut")}</button>
                </div>
              </div>
            ) : (
              <div className="panel frame">
                <p className="panel__text">{t("home.warden.text")}</p>
                <div className="btn-row">
                  <a className="btn btn--secondary" href="/warden">{t("shell.wardenConsole")}</a>
                  <a className="btn btn--ghost" href="/signin">{t("shell.signIn")}</a>
                </div>
                <p className="panel__foot">{t("home.warden.foot")}</p>
              </div>
            )}
          </section>
        </div>
      </div>
      <About />
    </main>
  );
}
