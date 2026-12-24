import { useRef, useState, type CSSProperties } from "react";
import { Bed, LIMITS, Sting, type TTrack } from "@4tl45/shared";
import { t, useLocale } from "../i18n.js";
import { Icon } from "../icon.js";
import type { Failure } from "../map/upload.js";
import { failLine, FailLine, storageFull, useRoom } from "./frame.js";

// W-07 · SOUNDBOARD (AUD-03; design docs/design/v2/warden-b/pages/W-07.html): the room's bed (one at a time, PLAY and
// STOP), its stingers (one-shots), the Warden's uploads among them, and the BEDS and STINGERS bus levels. Everything
// here goes to every player (audio-intents.ts); each player's own volume and mute win on their side. UPLOAD SOUND asks
// BED or STINGER once a file is picked (OQ-31); the file itself is the request's body (apps/server/src/audio.ts).

const MAX_BYTES = LIMITS.trackBytes;
const CELLS = 20;
type Upload = { file: File; sent: number | null; failed: Failure | null };

/** 2.4 MB; a file under 0.1 MB reads 0.1 MB, never 0. */
const mb = (bytes: number, locale: string) => `${Math.max(0.1, bytes / 1024 / 1024).toLocaleString(locale, { maximumFractionDigits: 1 })} MB`;

/** POSTs the file as the body, reporting what has gone out; resolves with the HTTP status and the refusal. */
function post(roomId: string, file: File, kind: TTrack["kind"], progress: (share: number) => void): Promise<{ status: number } & Failure> {
  return new Promise((done) => {
    // fetch reports no upload progress; XHR does.
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/rooms/${roomId}/audio?${new URLSearchParams({ name: file.name.slice(0, 60), kind })}`);
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && progress(e.loaded / e.total);
    xhr.onload = () => {
      let body: Partial<Failure> = {};
      try {
        body = JSON.parse(xhr.responseText) as Partial<Failure>;
      } catch { /* an empty or non-JSON body names nothing */ }
      done({ status: xhr.status, code: "SERVER_ERROR", ...body });
    };
    xhr.onerror = () => done({ status: 0, code: "OFFLINE" });
    xhr.send(file);
  });
}

export function Soundboard() {
  const { live, send, roomId } = useRoom();
  const locale = useLocale();
  const state = live.state!;
  const { bed, levels } = state.audio;
  const [failed, setFailed] = useState<string | null>(null);
  const [upload, setUpload] = useState<Upload | null>(null);
  const [draft, setDraft] = useState<{ beds: number; stings: number } | null>(null);
  const pick = useRef<HTMLInputElement>(null);
  const run = async (name: string, payload: unknown) => {
    const ack = await send(name, payload);
    setFailed(ack.ok ? null : ack.code);
  };
  const shown = draft ?? levels;
  // A level goes out when the slider is let go, not on every step of a drag.
  const commit = () => {
    if (draft && (draft.beds !== levels.beds || draft.stings !== levels.stings)) void run("audio:levels", draft);
    setDraft(null);
  };

  const chosen = (file: File | undefined) => {
    if (!file) return;
    setUpload({ file, sent: null, failed: file.size > MAX_BYTES ? { code: "TOO_BIG" } : null });
  };
  const start = async (kind: TTrack["kind"]) => {
    if (!upload) return;
    setUpload({ ...upload, sent: 0 });
    const res = await post(roomId, upload.file, kind, (share) => setUpload((u) => u && { ...u, sent: share }));
    if (res.status === 201) setUpload(null);
    else setUpload((u) => u && { ...u, sent: null, failed: res.status === 413 ? { code: "TOO_BIG" } : res });
  };
  const uploadFail = (f: Failure) =>
    f.code === "ROOM_STORAGE_FULL" ? storageFull(f) : ["TOO_BIG", "BAD_TYPE", "TOO_MANY_TRACKS"].includes(f.code) ? t(`sound.error.${f.code}`) : failLine(f.code);

  const beds = [...Bed.options.map((id) => ({ id, name: t(`sound.bed.${id}`), meta: t("sound.procedural") })), ...uploads(state.tracks, "bed", locale)];
  const stings = [...Sting.options.map((id) => ({ id, name: t(`events.sting.${id}`), meta: t("sound.procedural") })), ...uploads(state.tracks, "sting", locale)];
  const share = upload?.sent ?? 0;

  return (
    <div className="sound-layout">
      <section className="cpanel" aria-labelledby="beds-h">
        <div className="cpanel__head">
          <h2 className="cpanel__title" id="beds-h"><Icon id="aud.bed" /><span>{t("sound.beds")}</span></h2>
          <span className="channel__meta">{t("sound.bedsMeta")}</span>
        </div>
        <div className="cpanel__body">
          <ul className="b-list">
            {beds.map((b) => {
              const playing = bed?.trackId === b.id;
              return (
                <li key={b.id} className={`bed-row${playing ? " bed-row--playing" : ""}`}>
                  <Icon id="aud.bed" />
                  <span className="bed-row__name"><span>{b.name}</span><span className="bed-row__meta">{playing && <span className="is-on">{t("sound.playing")}</span>}<span>{b.meta}</span></span></span>
                  {playing ? <button className="btn btn--sm btn--secondary" type="button" aria-label={t("sound.stopOf", { name: b.name })} onClick={() => void run("audio:bed", { trackId: null })}><Icon id="act.hold" /><span>{t("sound.stop")}</span></button>
                    : <button className="btn btn--sm btn--secondary" type="button" aria-label={t("sound.playOf", { name: b.name })} onClick={() => void run("audio:bed", { trackId: b.id })}><Icon id="aud.bed" /><span>{t("sound.play")}</span></button>}
                </li>
              );
            })}
          </ul>
        </div>
      </section>
      <section className="cpanel" aria-labelledby="sting-h">
        <div className="cpanel__head">
          <h2 className="cpanel__title" id="sting-h"><Icon id="aud.stinger" /><span>{t("sound.stings")}</span></h2>
          <span className="channel__meta">{t("sound.oneShot")}</span>
          <span className="cpanel__tools">
            <button className="btn btn--sm btn--secondary" type="button" disabled={upload?.sent != null} onClick={() => pick.current?.click()}><Icon id="act.upload" /><span>{t("sound.upload")}</span></button>
            <input ref={pick} type="file" accept=".mp3,.ogg,audio/mpeg,audio/ogg" hidden onChange={(e) => { chosen(e.target.files?.[0]); e.target.value = ""; }} />
          </span>
        </div>
        <div className="cpanel__body cpanel__body--stack">
          {upload && (
            <div className="upload-row" aria-live="polite">
              <div className="progress__head">
                <span>{upload.file.name} · {mb(upload.file.size, locale)}</span>
                {upload.sent !== null && <span className="progress__value">{t("sound.uploading", { n: Math.round(share * 100) })}</span>}
              </div>
              {upload.sent !== null ? (
                <div className="cells" style={{ "--n": CELLS } as CSSProperties} aria-hidden="true">
                  {Array.from({ length: CELLS }, (_, i) => <i key={i} className={`cells__cell${i < Math.round(share * CELLS) ? " cells__cell--on" : ""}`} />)}
                </div>
              ) : (
                <div className="btn-row">
                  {upload.failed ? <p className="inline-error" role="alert"><Icon id="roll.panic" /><span>{uploadFail(upload.failed)}</span></p> : (
                    <span className="btn-row" role="group" aria-label={t("sound.kind")}>
                      <span className="sting__meta">{t("sound.kind")}</span>
                      <button className="btn btn--sm btn--secondary" type="button" onClick={() => void start("bed")}><Icon id="aud.bed" /><span>{t("sound.asBed")}</span></button>
                      <button className="btn btn--sm btn--secondary" type="button" onClick={() => void start("sting")}><Icon id="aud.stinger" /><span>{t("sound.asSting")}</span></button>
                    </span>
                  )}
                  <button className="btn btn--sm btn--ghost" type="button" onClick={() => setUpload(null)}><span>{t(upload.failed ? "sound.dismiss" : "sound.cancel")}</span></button>
                </div>
              )}
              <span className="sting__meta">{t("sound.limits")}</span>
            </div>
          )}
          <div className="sting-grid">
            {stings.map((s) => (
              <button key={s.id} className="sting" type="button" aria-label={t("sound.stingOf", { name: s.name })} onClick={() => void run("audio:sting", { trackId: s.id })}>
                <Icon id="aud.stinger" /><span>{s.name}</span><span className="sting__meta">{s.meta}</span>
              </button>
            ))}
            {upload?.sent != null && <span className="sting sting--pending"><Icon id="act.upload" />{upload.file.name}<span className="sting__meta">{t("sound.pending")}</span></span>}
          </div>
        </div>
      </section>
      <section className="mixer frame" aria-label={t("sound.mixer")}>
        {(["beds", "stings"] as const).map((bus) => (
          <div key={bus} className="bus-row">
            <label className="bus-row__label" htmlFor={`bus-${bus}`}><Icon id="aud.volume" /><span>{t(`sound.${bus}`)}</span></label>
            <input className="range" id={`bus-${bus}`} type="range" min="0" max="100" value={shown[bus]} style={{ "--v": `${shown[bus]}%` } as CSSProperties}
              onChange={(e) => setDraft({ ...shown, [bus]: Number(e.target.value) })} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
            <span className="bus-row__value">{shown[bus]} %</span>
          </div>
        ))}
        <p className="mixer__note">{t("sound.note")}</p>
        <FailLine code={failed} />
        <button className="btn btn--secondary btn--compact" type="button" disabled={!bed} onClick={() => void run("audio:bed", { trackId: null })}><Icon id="aud.stop_all" /><span>{t("sound.stopAll")}</span></button>
      </section>
    </div>
  );
}

const uploads = (tracks: TTrack[], kind: TTrack["kind"], locale: string) =>
  tracks.filter((k) => k.kind === kind).map((k) => ({ id: k.id, name: k.name, meta: t("sound.uploaded", { size: mb(k.bytes, locale) }) }));
