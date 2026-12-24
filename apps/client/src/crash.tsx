import { Component, type ReactNode } from "react";
import { t } from "./i18n.js";

let relayed = 0;
/**
 * OPS-02: a crash goes to this instance's server, never to a third party; the server forwards it only while its owner
 * has error reports on. A few a page, so a crash loop can't flood it. The path goes, never the query (a room code).
 */
export function relayCrash(err: unknown): void {
  if (relayed++ >= 5) return;
  const e = err instanceof Error ? err : new Error(String(err));
  const body = JSON.stringify({ message: e.message.slice(0, 500), stack: e.stack?.slice(0, 4000), path: location.pathname.slice(0, 200) });
  void fetch("/api/client-error", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => undefined);
}

// A render crash must never blank the app (§11.3 lesson 19). The fallback stands alone: no shell and no API data, which
// may be what failed. It wears H-08's look and offers REBOOT.
export class CrashScreen extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  // A crash this screen catches never reaches window's error event: it is relayed from here.
  componentDidCatch(err: unknown) {
    relayCrash(err);
  }

  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <main id="main" className="error-page">
        <span className="kicker">{t("crash.kicker")}</span>
        <h1 className="error-page__title">{t("crash.title")}</h1>
        <p className="error-page__text">{t("crash.text")}</p>
        <button className="btn btn--primary btn--lg frame" type="button" onClick={() => location.reload()}>
          {t("crash.reboot")}
        </button>
      </main>
    );
  }
}
