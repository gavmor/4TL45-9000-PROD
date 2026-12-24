import { useSyncExternalStore } from "react";
import { readKey, writeKey } from "./storage.js";
import en from "./locales/en.json";
import es from "./locales/es.json";

// EN + ES from day one. Flat dotted keys and {{var}} interpolation; a library would be more surface than the feature.

export const LOCALES = ["en", "es"] as const;
export type Locale = (typeof LOCALES)[number];

const bundles: Record<Locale, Record<string, string>> = { en, es };
const listeners = new Set<() => void>();
const KEY = "atl45.locale";

// Storage can throw (blocked site data); the app must still boot, in the browser's language.
function initial(): Locale {
  const stored = readKey(KEY);
  if (stored === "en" || stored === "es") return stored;
  return navigator.language.toLowerCase().startsWith("es") ? "es" : "en";
}

let locale: Locale = initial();
document.documentElement.lang = locale;

export function setLocale(next: Locale): void {
  locale = next;
  writeKey(KEY, next);
  document.documentElement.lang = next;
  listeners.forEach((fn) => fn());
}

/** A missing key renders as the key itself so a gap is loud, never blank. */
export function t(key: string, vars?: Record<string, string | number>): string {
  const raw = bundles[locale][key] ?? bundles.en[key] ?? key;
  return vars ? raw.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(vars[name] ?? `{{${name}}}`)) : raw;
}

export function useLocale(): Locale {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => locale
  );
}
