import { useEffect, useRef, useState } from "react";
import { clock, send, useNow } from "../api.js";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import { BackHome, usePageTitle } from "../shell.js";

// H-04 Warden sign-in and H-05 confirm (ACC-03): an emailed one-time link, confirmed by a POST so a mail
// scanner that prefetches the link can't use it (lesson #38).

const RESEND_MS = 60_000;
/** A dot after the @: the design's "m.hale@example" is incomplete. The server checks again. */
const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

type SignInState =
  | { kind: "form"; error?: "bad-email" | "failed" }
  | { kind: "sending" }
  | { kind: "sent"; resendAt: number; mail: boolean }
  | { kind: "limited"; until: number };

export function SignIn() {
  usePageTitle(t("signin.title"));
  const locale = useLocale();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<SignInState>({ kind: "form" });
  const now = useNow(state.kind === "sent" || state.kind === "limited");
  const input = useRef<HTMLInputElement>(null);
  const limited = state.kind === "limited" && state.until > now;

  async function sendLink() {
    if (!looksLikeEmail(email)) {
      setState({ kind: "form", error: "bad-email" });
      return input.current?.focus();
    }
    setState({ kind: "sending" });
    try {
      const res = await send<{ code?: string; retryInMs?: number; mail?: boolean }>("POST", "/api/auth/magic-link", { email, lang: locale });
      if (res.status === 200) setState({ kind: "sent", resendAt: Date.now() + RESEND_MS, mail: res.data.mail !== false });
      else if (res.status === 429) setState({ kind: "limited", until: Date.now() + (res.data.retryInMs ?? RESEND_MS) });
      else setState({ kind: "form", error: res.status === 400 ? "bad-email" : "failed" });
    } catch {
      setState({ kind: "form", error: "failed" });
    }
  }

  function differentEmail() {
    setState({ kind: "form" });
    // The input is back only after this render.
    setTimeout(() => input.current?.focus());
  }

  const badEmail = state.kind === "form" && state.error === "bad-email";
  return (
    <main id="main" className="page">
      <section className="auth panel frame" aria-labelledby="si-h">
        <span className="kicker">{t("signin.kicker")}</span>
        {state.kind !== "sent" && (
          <>
            <h1 id="si-h" className="panel__title">{t("signin.title")}</h1>
            <p className="panel__text">{t("signin.text")}</p>
          </>
        )}

        {limited && (
          <div className="notice notice--warning">
            <Icon id="sys.clock" className="icon" />
            <div className="notice__body">
              {/* Only the title is the alert: the countdown ticks every second and must not be re-announced. */}
              <span className="notice__title" role="alert">{t("signin.limited.title")}</span>
              <span className="notice__text">{t("signin.limited.text")} <strong>{clock(state.until - now)}</strong></span>
            </div>
          </div>
        )}
        {state.kind === "form" && state.error === "failed" && (
          <div className="notice notice--warning" role="alert">
            <Icon id="com.disconnected" className="icon" />
            <div className="notice__body">
              <span className="notice__title">{t("signin.failed.title")}</span>
              <span className="notice__text">{t("signin.failed.text")}</span>
            </div>
          </div>
        )}

        {state.kind === "sent" ? (
          <div className="status-block status-block--nominal">
            <span className="status-block__icon"><Icon id="com.message" className="icon" /></span>
            <div className="status-block__body">
              <h1 id="si-h" className="status-block__title">{t(state.mail ? "signin.sent.title" : "signin.sent.noMailTitle")}</h1>
              {/* The status is the text, not the block: RESEND's countdown ticks inside it. */}
              <p className="status-block__text" role="status">{state.mail ? <>{t("signin.sent.to")} <strong>{email.trim()}</strong>.</> : t("signin.sent.noMail")} {t("signin.sent.text")}</p>
              <div className="btn-row">
                <button className="btn btn--secondary" type="button" onClick={differentEmail}>{t("signin.sent.change")}</button>
                <button className="btn btn--ghost" type="button" disabled={state.resendAt > now} onClick={sendLink}>
                  {state.resendAt > now ? t("signin.sent.resendIn", { time: clock(state.resendAt - now) }) : t("signin.sent.resend")}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <form
            className="auth__form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void sendLink();
            }}
          >
            <div className="field">
              <label className="field__label" htmlFor="email">{t("signin.email")}</label>
              <input
                ref={input}
                className="input"
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                readOnly={state.kind === "sending"}
                aria-invalid={badEmail || undefined}
                aria-describedby={badEmail ? "email-err" : "email-hint"}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (badEmail) setState({ kind: "form" });
                }}
              />
              {badEmail ? (
                <span className="field__error" id="email-err" role="alert"><Icon id="roll.panic" className="icon" /><span>{t("signin.badEmail")}</span></span>
              ) : (
                <span className="field__hint" id="email-hint">{t("signin.hint")}</span>
              )}
            </div>
            {state.kind === "sending" ? (
              <button className="btn btn--primary btn--lg btn--block frame" type="submit" disabled aria-busy="true">
                <span>{t("signin.sending")}</span><span className="busy" aria-hidden="true" />
              </button>
            ) : (
              <button className="btn btn--primary btn--lg btn--block frame" type="submit" disabled={limited}>
                <Icon id="com.message" className="icon" /><span>{t("signin.send")}</span>
              </button>
            )}
          </form>
        )}

        <p className="panel__foot auth__aside">
          <span>{t("signin.rather")}</span> <a href="/warden">{t("signin.console")}</a>
        </p>
      </section>
    </main>
  );
}

type ConfirmState =
  | { kind: "loading" }
  | { kind: "ready"; email: string; otherBrowser: boolean; failed?: boolean }
  | { kind: "confirming"; email: string; otherBrowser: boolean }
  | { kind: "success"; adopted: number }
  | { kind: "expired" }
  | { kind: "unreachable" };

const CONTINUE_MS = 3000;

export function ConfirmSignIn() {
  usePageTitle(t("confirm.kicker"));
  const locale = useLocale();
  const token = new URLSearchParams(location.search).get("token") ?? "";
  const [state, setState] = useState<ConfirmState>(token ? { kind: "loading" } : { kind: "expired" });

  // Look, don't touch: this GET has no side effects on the server.
  useEffect(() => {
    if (!token) return;
    send<{ email: string; otherBrowser: boolean }>("GET", `/api/auth/link?token=${encodeURIComponent(token)}`)
      .then((res) => setState(res.status === 200 ? { kind: "ready", ...res.data } : { kind: "expired" }))
      .catch(() => setState({ kind: "unreachable" }));
  }, [token]);

  // After success, on to the vessel registry (W-01), as the design says.
  useEffect(() => {
    if (state.kind !== "success") return;
    const go = setTimeout(() => location.assign("/warden"), CONTINUE_MS);
    return () => clearTimeout(go);
  }, [state.kind]);

  async function confirm() {
    if (state.kind !== "ready") return;
    setState({ kind: "confirming", email: state.email, otherBrowser: state.otherBrowser });
    try {
      const res = await send<{ adopted: number }>("POST", "/api/auth/callback", { token });
      setState(res.status === 200 ? { kind: "success", adopted: res.data.adopted } : { kind: "expired" });
    } catch {
      setState({ ...state, failed: true });
    }
  }

  const adoptedText = (n: number) =>
    n === 0 ? t("confirm.success.none") : t(`confirm.success.${new Intl.PluralRules(locale).select(n) === "one" ? "one" : "other"}`, { n });

  return (
    <main id="main" className="page">
      <section className="auth panel frame" aria-labelledby="cf-h" aria-busy={state.kind === "loading" || undefined}>
        <span className="kicker">{t("confirm.kicker")}</span>
        {(state.kind === "ready" || state.kind === "confirming") && (
          <>
            <h1 id="cf-h" className="panel__title">{t("confirm.title")}</h1>
            <p className="panel__text">{t("confirm.as")} <strong>{state.email}</strong>. {t("confirm.why")}</p>
            {state.otherBrowser && (
              <div className="notice notice--warning">
                <Icon id="sys.warden" className="icon" />
                <div className="notice__body">
                  <span className="notice__title">{t("confirm.other.title")}</span>
                  <span className="notice__text">{t("confirm.other.text")}</span>
                </div>
              </div>
            )}
            {state.kind === "ready" && state.failed && (
              <div className="notice notice--warning" role="alert">
                <Icon id="com.disconnected" className="icon" />
                <div className="notice__body">
                  <span className="notice__title">{t("shell.offline.title")}</span>
                  <span className="notice__text">{t("confirm.failed")}</span>
                </div>
              </div>
            )}
            {state.kind === "ready" ? (
              <form
                method="post"
                onSubmit={(e) => {
                  e.preventDefault();
                  void confirm();
                }}
              >
                <button className="btn btn--primary btn--lg btn--block frame" type="submit"><Icon id="act.lock" className="icon" /><span>{t("confirm.button")}</span></button>
              </form>
            ) : (
              <button className="btn btn--primary btn--lg btn--block frame" type="button" disabled aria-busy="true">
                <span>{t("confirm.confirming")}</span><span className="busy" aria-hidden="true" />
              </button>
            )}
          </>
        )}

        {state.kind === "success" && (
          <div className="status-block status-block--nominal" role="status">
            <span className="status-block__icon"><Icon id="roll.success" className="icon" /></span>
            <div className="status-block__body">
              <h1 id="cf-h" className="status-block__title">{t("confirm.success.title")}</h1>
              <p className="status-block__text">{adoptedText(state.adopted)}</p>
              <div className="btn-row">
                <a className="btn btn--primary frame" href="/warden"><span>{t("confirm.registry")}</span><span className="icon icon--glyph" aria-hidden="true">▸</span></a>
              </div>
            </div>
          </div>
        )}

        {(state.kind === "expired" || state.kind === "unreachable") && (
          <div className="status-block status-block--warning" role="alert">
            <span className="status-block__icon"><Icon id={state.kind === "expired" ? "sys.clock" : "com.disconnected"} className="icon" /></span>
            <div className="status-block__body">
              <h1 id="cf-h" className="status-block__title">{t(state.kind === "expired" ? "confirm.expired.title" : "shell.offline.title")}</h1>
              <p className="status-block__text">{t(state.kind === "expired" ? "confirm.expired.text" : "confirm.failed")}</p>
              <div className="btn-row">
                {state.kind === "expired" ? (
                  <a className="btn btn--primary frame" href="/signin">{t("confirm.newLink")}</a>
                ) : (
                  <button className="btn btn--primary frame" type="button" onClick={() => location.reload()}>{t("shell.offline.retry")}</button>
                )}
                <BackHome className="btn btn--ghost" />
              </div>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
