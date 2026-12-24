import { useEffect, useState } from "react";
import { type TBookTable, type TContentPack, tablesOf } from "@4tl45/shared";
import { type Locale, t } from "../i18n.js";
import { savedSeat } from "../crew/seat.js";
import { useLive } from "./live.js";

// The server's content pack (PRD §6): class names, table entries and cover presets for the console. Fetched once a
// page; a pack may lack a table and a room playing THE BOOK has none (PRD #91), so every lookup can come back empty. A private pack reaches only a Warden
// signed in by email and their rooms' seats (PRD #78): a phone shows its seat's resume token, anyone else gets the
// generic pack.

type Entries = NonNullable<TContentPack["tables"]["panic"]>;
export type TableEntry = Entries[number];

let pack: Promise<TContentPack | null> | null = null;

export function usePack(): TContentPack | null {
  const [value, setValue] = useState<TContentPack | null>(null);
  useEffect(() => {
    // The crew's pages ask as their seat; the console, as its Warden (a seat saved in this browser is not its room).
    const token = location.pathname.startsWith("/warden") ? undefined : savedSeat()?.resumeToken;
    pack ??= fetch("/api/content", token ? { headers: { "x-resume-token": token } } : undefined)
      .then((res) => (res.ok ? (res.json() as Promise<TContentPack>) : null))
      .catch(() => null);
    let live = true;
    void pack.then((p) => live && setValue(p));
    return () => {
      live = false;
    };
  }, []);
  return value;
}

/**
 * The tables the room in view plays (PRD #91): the pack's, or none while it plays THE BOOK, when a roll shows its entry
 * number and the book's page instead. Read tables through this, never `pack.tables`.
 */
export function useTables(): TContentPack["tables"] | undefined {
  const p = usePack();
  return tablesOf(p, useLive().state?.room.settings);
}

/** Where the book prints `table` ("Player's Survival Guide v1.2, p. 21"), or null when the pack names no page for it. */
export function bookPage(p: TContentPack | null, table: TBookTable): string | null {
  const page = p?.book?.pages[table];
  return page ? t("book.page", { title: p.book!.title, page }) : null;
}

/** Pack text in this language; a pack's Spanish is optional. */
export const say = (text: { en: string; es?: string | undefined }, locale: Locale) => (locale === "es" && text.es ? text.es : text.en);

type Words = { en: string; es?: string | undefined };
const spanish = new WeakMap<TContentPack, Map<string, string>>();
/**
 * A sheet's word as this table reads it. What a pack gives a sheet (a condition, gear, a trinket, a patch, their notes)
 * is kept as the pack's English, one string; a Spanish table gets the pack's own Spanish for it, and anything typed or
 * edited reads as written.
 */
export function packWord(p: TContentPack | null, locale: Locale): (s: string) => string {
  if (!p || locale !== "es") return (s) => s;
  let words = spanish.get(p);
  if (!words) {
    const found = new Map<string, string>();
    const add = (w: Words | undefined) => w?.es && !found.has(w.en) && found.set(w.en, w.es);
    const { panic, death, wounds, loadouts, trinkets, patches } = p.tables;
    const entries = [panic, death, trinkets, patches, ...Object.values(wounds ?? {}), ...Object.values(loadouts ?? {})].flatMap((x) => x ?? []);
    for (const e of entries) {
      add(e.title);
      for (const f of e.effects) {
        if (!("name" in f)) continue;
        add(f.name);
        add("notes" in f ? f.notes : undefined);
      }
    }
    for (const x of [...(p.catalog?.weapons ?? []), ...(p.catalog?.armor ?? [])]) {
      add(x.name);
      add(x.notes);
    }
    spanish.set(p, (words = found));
  }
  return (s) => words.get(s) ?? s;
}

export { entryAt } from "@4tl45/shared";
