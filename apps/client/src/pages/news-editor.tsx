import { useRef, useState } from "react";
import { send } from "../api.js";
import { t } from "../i18n.js";
import { Icon } from "../icon.js";
import { hasEs, localDate, localTime, shownStatus, type AdminPost } from "./admin-news.js";

// The H-06 editor. The server validates; this page shows its verdict next to the field it names.

interface Draft {
  slug: string;
  titleEn: string;
  titleEs: string;
  bodyEn: string;
  bodyEs: string;
  pinned: boolean;
  /** A datetime-local value (local time), or "". */
  publishAt: string;
}

const toDraft = (p: AdminPost | null): Draft => ({
  slug: p?.slug ?? "",
  titleEn: p?.titleEn ?? "",
  titleEs: p?.titleEs ?? "",
  bodyEn: p?.bodyEn ?? "",
  bodyEs: p?.bodyEs ?? "",
  pinned: p?.pinned ?? false,
  publishAt: p?.publishAt ? `${localDate(p.publishAt)}T${localTime(p.publishAt)}` : ""
});

/** A failed save or delete remembers which, so RETRY repeats that one (a failed delete once retried as a save). */
type Save = { kind: "idle" } | { kind: "saving" } | { kind: "saved"; at: string } | { kind: "error"; retry: "save" | "delete" };
type Lang = "en" | "es";

export function NewsEditor({ post }: { post: AdminPost | null }) {
  const [saved, setSaved] = useState(post);
  const [d, setD] = useState(() => toDraft(post));
  const [save, setSave] = useState<Save>({ kind: "idle" });
  const [errors, setErrors] = useState<{ fields: string[]; slugTaken: boolean }>({ fields: [], slugTaken: false });
  const [confirm, setConfirm] = useState<"delete" | "discard" | null>(null);
  const [mode, setMode] = useState<Record<Lang, "write" | "preview">>({ en: "write", es: "write" });
  const [preview, setPreview] = useState<Record<Lang, string>>({ en: "", es: "" });
  const lastStatus = useRef<AdminPost["status"]>(post?.status ?? "draft");
  // The confirm panel hands focus back to whatever opened it.
  const opener = useRef<HTMLElement | null>(null);
  const ask = (what: "delete" | "discard") => {
    opener.current = document.activeElement as HTMLElement | null;
    setConfirm(what);
  };

  const dirty = JSON.stringify(d) !== JSON.stringify(toDraft(saved));
  const missing = !hasEs(d);
  const status = saved ? shownStatus(saved) : "draft";
  const bad = (field: string) => errors.fields.includes(field);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setD((x) => ({ ...x, [key]: value }));
    if (bad(key)) setErrors((e) => ({ fields: e.fields.filter((f) => f !== key), slugTaken: key === "slug" ? false : e.slugTaken }));
  };

  async function doSave(nextStatus: AdminPost["status"]) {
    lastStatus.current = nextStatus;
    const sent = d;
    // A date the picker takes but no clock can (a five-digit year) is the field's error, not a save stuck in SAVING.
    const at = d.publishAt ? new Date(d.publishAt) : null;
    if (at && Number.isNaN(at.getTime())) return setErrors({ fields: ["publishAt"], slugTaken: false });
    setSave({ kind: "saving" });
    const body = { ...d, status: nextStatus, publishAt: at ? at.toISOString() : null };
    try {
      const res = await send<AdminPost & { fields?: string[] }>(
        saved ? "PUT" : "POST",
        saved ? `/api/admin/news/${encodeURIComponent(saved.slug)}` : "/api/admin/news",
        body
      );
      if (res.status === 200) {
        setSaved(res.data);
        // Typing that went on during the request is kept (still unsaved); an untouched draft takes the server's copy.
        setD((cur) => (JSON.stringify(cur) === JSON.stringify(sent) ? toDraft(res.data) : cur));
        setErrors({ fields: [], slugTaken: false });
        setSave({ kind: "saved", at: res.data.updatedAt });
        history.replaceState(null, "", `/admin/news?edit=${encodeURIComponent(res.data.slug)}`);
      } else if (res.status === 400 || res.status === 409) {
        setErrors({ fields: res.data.fields ?? [], slugTaken: res.status === 409 });
        setSave({ kind: "idle" });
      } else setSave({ kind: "error", retry: "save" });
    } catch {
      setSave({ kind: "error", retry: "save" });
    }
  }

  async function doDelete() {
    try {
      const res = await send("DELETE", `/api/admin/news/${encodeURIComponent(saved!.slug)}`);
      if (res.status === 200 || res.status === 404) return location.assign("/admin/news");
    } catch {
      /* falls through to the error notice */
    }
    setConfirm(null);
    setSave({ kind: "error", retry: "delete" });
  }

  async function showPreview(lang: Lang) {
    setMode((m) => ({ ...m, [lang]: "preview" }));
    setPreview((p) => ({ ...p, [lang]: "" }));
    const res = await send<{ html: string }>("POST", "/api/admin/preview", { md: lang === "en" ? d.bodyEn : d.bodyEs }).catch(() => null);
    setPreview((p) => ({ ...p, [lang]: res?.status === 200 ? res.data.html : `<p>${t("admin.previewFailed")}</p>` }));
  }

  const fieldError = (id: string, key: string) => (
    <span className="field__error" id={id} role="alert"><Icon id="roll.panic" className="icon" /><span>{t(key)}</span></span>
  );

  const pane = (lang: Lang) => {
    const isMissing = lang === "es" && missing;
    const m = isMissing ? "write" : mode[lang];
    const title = lang === "en" ? "titleEn" : "titleEs";
    const body = lang === "en" ? "bodyEn" : "bodyEs";
    return (
      <section className={`lang-pane frame${isMissing ? " lang-pane--missing" : ""}`} aria-labelledby={`${lang}-h`} lang={lang}>
        <div className="lang-pane__head">
          <h2 id={`${lang}-h`} className="lang-pane__name">{t(`admin.lang.${lang}`)}</h2>
          {isMissing ? (
            <span className="tag tag--missing"><Icon id="roll.panic" className="icon" /><span>{t("admin.missing")}</span></span>
          ) : (
            <div className="seg" role="group" aria-label={t(`admin.mode.${lang}`)}>
              <button className="seg__opt" type="button" aria-pressed={m === "write"} onClick={() => setMode((x) => ({ ...x, [lang]: "write" }))}>{t("admin.write")}</button>
              <button className="seg__opt" type="button" aria-pressed={m === "preview"} onClick={() => void showPreview(lang)}>{t("admin.preview")}</button>
            </div>
          )}
        </div>
        <div className="field">
          <label className="field__label" htmlFor={`t-${lang}`}>{t("admin.field.title")}</label>
          <input className="input" id={`t-${lang}`} value={d[title]} placeholder={lang === "es" ? t("admin.placeholder.title") : undefined} aria-invalid={bad(title) || undefined} aria-describedby={bad(title) ? `t-${lang}-err` : undefined} onChange={(e) => set(title, e.target.value)} />
          {bad(title) && fieldError(`t-${lang}-err`, "admin.error.titleEn")}
        </div>
        <div className="field">
          {m === "write" ? (
            <>
              <label className="field__label" htmlFor={`b-${lang}`}>{t("admin.field.body")}</label>
              <textarea className="input input--area" id={`b-${lang}`} value={d[body]} placeholder={lang === "es" ? t("admin.placeholder.body") : undefined} aria-invalid={bad(body) || undefined} aria-describedby={bad(body) ? `b-${lang}-err` : undefined} onChange={(e) => set(body, e.target.value)} />
              {bad(body) && fieldError(`b-${lang}-err`, "admin.error.bodyEn")}
            </>
          ) : (
            <>
              <span className="field__label">{t("admin.preview")}</span>
              <div className="md-preview prose" aria-busy={!preview[lang] || undefined} dangerouslySetInnerHTML={{ __html: preview[lang] }} />
            </>
          )}
        </div>
      </section>
    );
  };

  return (
    <main id="main" className="page page--wide">
      <form
        className="editor"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void doSave(saved?.status ?? "draft");
        }}
      >
        <div className="editor__bar">
          <div className="editor__heading">
            <a
              className="btn btn--ghost doc__back"
              href="/admin/news"
              onClick={(e) => {
                if (!dirty) return;
                e.preventDefault();
                ask("discard");
              }}
            >
              <span className="icon icon--glyph" aria-hidden="true">◂</span><span>{t("admin.allPosts")}</span>
            </a>
            <h1 className="editor__title">{t(saved ? "admin.editTitle" : "admin.newTitle")}</h1>
            {save.kind === "saving" && (
              <span className="editor__status editor__status--saving" role="status"><span>{t("admin.saving")}</span><span className="busy" aria-hidden="true" /></span>
            )}
            {/* SAVED only while the draft is what was saved; typing since shows LAST SAVED, the design's editing state. */}
            {save.kind === "saved" && !dirty && (
              <span className="editor__status editor__status--saved" role="status"><Icon id="roll.success" className="icon" /><span>{t("admin.savedAt", { time: localTime(save.at) })}</span></span>
            )}
            {save.kind === "error" && (
              <span className="editor__status editor__status--error" role="alert"><Icon id="roll.panic" className="icon" /><span>{t("admin.notSaved")}</span></span>
            )}
            {(save.kind === "idle" || (save.kind === "saved" && dirty)) && saved && (
              <span className="editor__status">{t("admin.lastSaved", { time: localTime(saved.updatedAt) })}</span>
            )}
          </div>
          <div className="btn-row">
            {saved && (
              <button className="btn btn--danger" type="button" onClick={() => ask("delete")}>
                <Icon id="act.delete" className="icon" /><span>{t("admin.delete")}</span>
              </button>
            )}
            <button className="btn btn--secondary" type="button" disabled={save.kind === "saving"} onClick={() => void doSave(saved?.status === "published" ? "draft" : "published")}>
              {t(saved?.status === "published" ? "admin.unpublish" : "admin.publish")}
            </button>
            {save.kind === "saving" ? (
              <button className="btn btn--primary frame" type="button" disabled aria-busy="true"><span>{t("admin.saving")}</span><span className="busy" aria-hidden="true" /></button>
            ) : (
              <button className="btn btn--primary frame" type="submit">{t("admin.save")}</button>
            )}
          </div>
        </div>

        {confirm && (
          <div className="confirm" role="alertdialog" aria-labelledby="cf-title" aria-describedby="cf-text">
            <h2 id="cf-title" className="confirm__title">
              {confirm === "delete" && <Icon id="act.delete" className="icon" />}
              <span>{t(confirm === "delete" ? "admin.confirmDelete.title" : "admin.discard.title")}</span>
            </h2>
            <p id="cf-text" className="confirm__text">
              {confirm === "delete" ? t("admin.confirmDelete.text", { title: saved?.titleEn ?? "" }) : t("admin.discard.text")}
            </p>
            <div className="btn-row">
              <button
                className="btn btn--secondary"
                type="button"
                autoFocus
                onClick={() => {
                  setConfirm(null);
                  opener.current?.focus();
                }}
              >
                {t(confirm === "delete" ? "admin.cancel" : "admin.discard.keep")}
              </button>
              {confirm === "delete" ? (
                <button className="btn btn--danger" type="button" onClick={() => void doDelete()}><Icon id="act.delete" className="icon" /><span>{t("admin.confirmDelete.button")}</span></button>
              ) : (
                <a className="btn btn--danger" href="/admin/news">{t("admin.discard.button")}</a>
              )}
            </div>
          </div>
        )}

        {save.kind === "error" && (
          <div className="notice notice--warning" role="alert">
            <Icon id="com.disconnected" className="icon" />
            <div className="notice__body">
              <span className="notice__title">{t(save.retry === "delete" ? "admin.error.deleteTitle" : "admin.error.title")}</span>
              <span className="notice__text">{t("admin.error.text")}</span>
            </div>
            <button className="btn btn--sm btn--secondary" type="button" onClick={() => void (save.retry === "delete" ? doDelete() : doSave(lastStatus.current))}>
              <Icon id="mod.replay" className="icon" /><span>{t("shell.offline.retry")}</span>
            </button>
          </div>
        )}
        {missing && (
          <div className="notice notice--warning" role="status">
            <Icon id="roll.panic" className="icon" />
            <div className="notice__body">
              <span className="notice__title">{t("admin.missingEs.title")}</span>
              <span className="notice__text">{t("admin.missingEs.text")}</span>
            </div>
          </div>
        )}

        <div className="editor__meta">
          <div className="field">
            <label className="field__label" htmlFor="slug">{t("admin.field.slug")}</label>
            <input className="input" id="slug" value={d.slug} spellCheck={false} aria-invalid={bad("slug") || undefined} aria-describedby={bad("slug") ? "slug-err" : "slug-hint"} onChange={(e) => set("slug", e.target.value)} />
            {bad("slug") ? fieldError("slug-err", errors.slugTaken ? "admin.error.slugTaken" : "admin.error.slug") : <span className="field__hint" id="slug-hint">/news/{d.slug}</span>}
          </div>
          <div className="field">
            <label className="field__label" htmlFor="pub">{t("admin.field.publishAt")}</label>
            <input className="input" id="pub" type="datetime-local" max="9999-12-31T23:59" value={d.publishAt} aria-invalid={bad("publishAt") || undefined} onChange={(e) => set("publishAt", e.target.value)} />
            {bad("publishAt") && fieldError("pub-err", "admin.error.publishAt")}
          </div>
          <div className="field">
            <span className="field__label" id="pin-l">{t("admin.field.pin")}</span>
            <button className="switch" type="button" role="switch" aria-checked={d.pinned} aria-labelledby="pin-l" onClick={() => set("pinned", !d.pinned)}>
              <span className="switch__track"><span className="switch__thumb" /></span>
              <span>{t(d.pinned ? "admin.pin.on" : "admin.pin.off")}</span>
            </button>
          </div>
          <div className="field">
            <span className="field__label">{t("admin.col.status")}</span>
            <span style={{ minHeight: "var(--control-h)", display: "flex", alignItems: "center" }}>
              <span className={`tag tag--${status}`}>{t(`admin.status.${status}`)}</span>
            </span>
          </div>
        </div>

        <div className="editor__langs">
          {pane("en")}
          {pane("es")}
        </div>
      </form>
    </main>
  );
}
