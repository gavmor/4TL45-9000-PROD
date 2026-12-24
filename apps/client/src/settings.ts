import { useSyncExternalStore } from "react";

// SET-02 (W-10) and SET-01 (the crew's CONFIG): display and audio preferences for this browser, in every room. Never
// sent to the server; storage can throw (blocked site data), so a choice then lasts until reload. The theme reads the
// display ones from <html>: data-fx, data-contrast, data-text, data-stress-feedback.

export interface Settings {
  reduceFx: boolean;
  highContrast: boolean;
  textSize: 1 | 2 | 3;
  /** The crew terminal's flicker as Stress rises (PAN-06, §7.5); REDUCE FX stills it too. */
  stressFeedback: boolean;
  /** 0–100, for the audio bus (AUD-01). */
  volume: number;
  mute: boolean;
}

const KEY = "atl45.settings";
const listeners = new Set<() => void>();

/** Whatever storage holds, only valid values come back (it is the browser's, not ours). */
function load(): Settings {
  let raw: Partial<Record<keyof Settings, unknown>> = {};
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    /* no storage, or not JSON: defaults */
  }
  return {
    // On by default when the system asks for reduced motion (SET-01); a choice made here wins.
    reduceFx: raw.reduceFx === true || (raw.reduceFx === undefined && matchMedia("(prefers-reduced-motion: reduce)").matches),
    highContrast: raw.highContrast === true,
    textSize: raw.textSize === 2 || raw.textSize === 3 ? raw.textSize : 1,
    stressFeedback: raw.stressFeedback !== false,
    volume: typeof raw.volume === "number" && raw.volume >= 0 && raw.volume <= 100 ? Math.round(raw.volume) : 70,
    mute: raw.mute === true
  };
}

function apply(s: Settings) {
  const html = document.documentElement;
  html.dataset.fx = s.reduceFx ? "reduced" : "full";
  html.dataset.contrast = s.highContrast ? "high" : "normal";
  html.dataset.text = String(s.textSize);
  html.dataset.stressFeedback = s.stressFeedback ? "on" : "off";
}

let current = load();
apply(current);
const changed = () => {
  apply(current);
  listeners.forEach((fn) => fn());
};
// Another tab changed them: this one follows.
addEventListener("storage", (e) => {
  if (e.key !== KEY) return;
  current = load();
  changed();
});

export function setSettings(patch: Partial<Settings>): void {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* the choice lasts until reload */
  }
  changed();
}

/** For code outside React (the audio bus): the settings now, and a call on every change. */
export const getSettings = (): Settings => current;
export function subscribeSettings(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const useSettings = (): Settings => useSyncExternalStore(subscribeSettings, getSettings);

/** The system asks for reduced motion: the theme then stills everything, whatever REDUCE FX says. */
export const systemReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
