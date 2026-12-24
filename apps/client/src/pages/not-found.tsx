import { t } from "../i18n.js";
import { BackHome, usePageTitle } from "../shell.js";

// H-08 Not found (the server answers these paths with a 404).
export function NotFound() {
  usePageTitle(t("notFound.title"));
  return (
    <main id="main" className="error-page">
      <span className="kicker">{t("notFound.kicker")}</span>
      <p className="error-page__code" aria-hidden="true">404</p>
      <h1 className="error-page__title">{t("notFound.title")}</h1>
      <p className="error-page__text">{t("notFound.text")}</p>
      <BackHome className="btn btn--primary btn--lg frame" />
    </main>
  );
}
