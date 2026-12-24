import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { BackHome, usePageTitle, type Relay } from "../shell.js";

// H-07 Privacy (OPS-01): what this instance collects. Telemetry, owner and contact come from the server's config.
const UPDATED = "2026-10-23";
const ROWS = [
  { id: "rooms", config: false },
  { id: "seat", config: false },
  { id: "warden", config: false },
  { id: "email", config: false },
  { id: "ip", config: false },
  { id: "telemetry", config: true }
] as const;

export function Privacy({ relay }: { relay: Relay }) {
  usePageTitle(t("privacy.title"));
  const i = relay.instance;

  return (
    <main id="main" className="page">
      <article className="doc">
        <BackHome />
        <div className="doc__meta"><span>{t("privacy.updated")}</span> <time dateTime={UPDATED}>{UPDATED}</time></div>
        <h1 className="doc__title">{t("privacy.title")}</h1>
        <p className="doc__lede">{t("privacy.lede")}</p>
        <div className="notice notice--offline">
          <Icon id="act.lock" className="icon" />
          <div className="notice__body">
            <span className="notice__title">{t("privacy.telemetry.title")} {t(i ? (i.telemetry ? "shell.on" : "shell.off") : "shell.unknown")}</span>
            <span className="notice__text">{t(i ? (i.telemetry ? "privacy.telemetry.on" : "privacy.telemetry.off") : "privacy.telemetry.unknown")}</span>
          </div>
        </div>
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">{t("privacy.col.data")}</th>
                <th scope="col">{t("privacy.col.what")}</th>
                <th scope="col">{t("privacy.col.kept")}</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.id}>
                  <td className="data-table__primary">
                    {t(`privacy.row.${r.id}.data`)}
                    {r.config && <><br /><span className="tag tag--fixed">{t("privacy.dependsOnConfig")}</span></>}
                  </td>
                  <td>{t(`privacy.row.${r.id}.what`)}</td>
                  <td>{r.id === "telemetry" ? t(i ? (i.telemetry ? "privacy.row.telemetry.kept.on" : "privacy.row.telemetry.kept.off") : "privacy.row.telemetry.kept.unknown") : t(`privacy.row.${r.id}.kept`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="prose">
          <h2>{t("privacy.players.title")}</h2>
          <p>{t("privacy.players.text")}</p>
          <h2>{t("privacy.video.title")}</h2>
          <p>{t("privacy.video.text")}</p>
          <h2>{t("privacy.choices.title")}</h2>
          <ul>
            <li>{t("privacy.choices.leave")}</li>
            <li>{t("privacy.choices.rooms")}</li>
            <li>{t("privacy.choices.account")}</li>
          </ul>
          <h2>{t("privacy.contact.title")}</h2>
          {i?.owner || i?.contact ? (
            <p>
              {i.owner && <>{t("privacy.contact.owner", { owner: i.owner })} </>}
              {i.contact && <>{t("privacy.contact.write")} <a href={`mailto:${i.contact}`}>{i.contact}</a>.</>}
            </p>
          ) : (
            <p>{t("privacy.contact.none")}</p>
          )}
        </div>
      </article>
    </main>
  );
}
