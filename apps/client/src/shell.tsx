import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { clock, useNow } from "./api.js";
import { setLocale, t, useLocale } from "./i18n.js";
import { Icon } from "./icon.js";
import { displayName, signedIn, signOut, type Session } from "./session.js";

// The frame every public page shares (design H-01…H-08): system line → header → [banner] → main → footer.

export interface Instance {
  telemetry: boolean;
  owner?: string;
  contact?: string;
  source?: boolean;
}

export interface Relay {
  instance?: Instance;
  /** null while the first check runs. */
  online: boolean | null;
  retryInMs: number;
  retryNow: () => void;
  /** Bumps on every reconnect, so pages refetch. */
  epoch: number;
}

const RETRY_MS = 15_000;

/** Asks the server for /api/privacy; while it is unreachable, retries on a visible countdown. */
export function useRelay(): Relay {
  const [instance, setInstance] = useState<Instance>();
  const [online, setOnline] = useState<boolean | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [retryAt, setRetryAt] = useState(0);
  const now = useNow(online === false);
  const wasDown = useRef(false);

  const check = useCallback(() => {
    fetch("/api/privacy")
      .then((res) => (res.ok ? (res.json() as Promise<Instance>) : Promise.reject(new Error(String(res.status)))))
      .then((data) => {
        setInstance(data);
        setOnline(true);
        if (wasDown.current) setEpoch((e) => e + 1);
        wasDown.current = false;
      })
      .catch(() => {
        wasDown.current = true;
        setOnline(false);
        setRetryAt(Date.now() + RETRY_MS);
      });
  }, []);

  useEffect(check, [check]);
  useEffect(() => {
    if (online !== false) return;
    const retry = setTimeout(check, Math.max(0, retryAt - Date.now()));
    return () => clearTimeout(retry);
  }, [online, retryAt, check]);

  // Clamped: for one frame after a drop, `now` may still be from before it.
  return { instance, online, retryInMs: Math.min(RETRY_MS, retryAt - now), retryNow: check, epoch };
}

declare const __APP_VERSION__: string;
export const VERSION = __APP_VERSION__;

export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} · 4TL45-9000`;
  }, [title]);
}

export function BackHome({ className = "btn btn--ghost doc__back" }: { className?: string }) {
  return (
    <a className={className} href="/">
      <span className="icon icon--glyph" aria-hidden="true">◂</span>
      <span>{t("shell.back")}</span>
    </a>
  );
}

interface ShellProps {
  relay: Relay;
  session: Session;
  /** The offline banner: Home only (H-01). */
  banner?: boolean;
  /** The admin surface (H-06): ADMIN · NEWS crumb and an ADMIN label. */
  admin?: boolean;
  children: ReactNode;
}

export function Shell({ relay, session, banner = false, admin = false, children }: ShellProps) {
  useLocale(); // its words follow a language change
  const down = relay.online === false;
  // Unknown until the instance answers: a failed request is no evidence that telemetry is off (OPS-01).
  const telemetry = t(relay.instance ? (relay.instance.telemetry ? "shell.on" : "shell.off") : "shell.unknown");

  return (
    <>
      <a className="skip-link" href="#main">{t("shell.skip")}</a>
      <div className="sysline" role="status" aria-label={t("shell.status")}>
        <span className="sysline__item">
          {t("shell.sys")} ▸{" "}
          {down ? (
            <span className="sysline__value sysline__value--warning">{t("shell.degraded")}</span>
          ) : (
            <span className="sysline__value sysline__value--nominal">{t("shell.nominal")}</span>
          )}
        </span>
        <span className="sysline__item">
          {t("shell.relay")} ▸{" "}
          {down ? (
            <span className="sysline__value sysline__value--offline"><i className="status-dot" /> {t("shell.unreachable")}</span>
          ) : (
            <span className="sysline__value sysline__value--nominal"><i className="status-dot status-dot--pulse" /> {t("shell.online")}</span>
          )}
        </span>
        <span className="sysline__item">{t("shell.build")} ▸ <span className="sysline__value">{VERSION}</span></span>
        <span className="sysline__item sysline__item--end">
          {t("shell.telemetry")} ▸ <span className="sysline__value sysline__value--offline">{telemetry}</span>
        </span>
      </div>
      <header className="site-header">
        <a className="site-header__brand" href="/" aria-label={t("shell.home")}>4TL45-9000</a>
        {admin && <span className="site-header__crumb">{t("admin.crumb")}</span>}
        <div className="site-header__actions">
          <LangSwitch />
          {signedIn(session) ? (
            <>
              <span className="site-header__user">
                {t(admin ? "shell.admin" : "shell.warden")} <strong>{displayName(session.email)}</strong>
              </span>
              <button className="btn btn--ghost" type="button" onClick={signOut}>{t("shell.signOut")}</button>
            </>
          ) : (
            <a className="btn btn--ghost" href="/signin">{t("shell.signIn")}</a>
          )}
          <a className="btn btn--secondary" href="/warden">{t("shell.wardenConsole")}</a>
        </div>
      </header>
      {banner && down && (
        <div className="banner banner--offline">
          <Icon id="com.disconnected" className="icon" />
          {/* Only the title is the alert: the countdown ticks every second and must not be re-announced. */}
          <span className="banner__title" role="alert">{t("shell.offline.title")}</span>
          <span className="banner__text">{t("shell.offline.text", { time: clock(relay.retryInMs) })}</span>
          <button className="btn btn--sm btn--secondary" type="button" onClick={relay.retryNow}>{t("shell.offline.retry")}</button>
        </div>
      )}
      {children}
      <footer className="site-footer">
        <a href="/privacy">{t("shell.privacy")}</a>
        {relay.instance?.source && <a href="/source.tar.gz" download>{t("shell.source")}</a>}
        <span className="site-footer__disclaimer">{t("shell.disclaimer")}</span>
        <span>v{VERSION}</span>
        <span className={`telemetry telemetry--${relay.instance?.telemetry ? "on" : "off"}`}>
          <i className="status-dot" />
          <span>{t("shell.telemetryFooter", { state: telemetry })}</span>
        </span>
      </footer>
    </>
  );
}

/** EN / ES: the public pages' switch, and the console's compact one. */
export function LangSwitch({ compact = false }: { compact?: boolean }) {
  const locale = useLocale();
  return (
    <div className={compact ? "lang-switch lang-switch--compact" : "lang-switch"} role="group" aria-label={t("shell.language")}>
      {(["en", "es"] as const).map((l) => (
        <button key={l} className="lang-switch__opt" type="button" lang={l} aria-pressed={locale === l} onClick={() => setLocale(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
