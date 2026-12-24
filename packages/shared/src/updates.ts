// Release notes ship as files with each release (HOM-02): content/updates/<version>.<lang>.md
//   date: 2026-09-22
//   ## NEW
//   - Map tiles at 4× zoom
// Sections are NEW, CHANGED and FIXED; items are plain text. The client bundles them at build time,
// so they stay readable when the server is unreachable (OQ-16).

export const SECTIONS = ["new", "changed", "fixed"] as const;
export type Section = (typeof SECTIONS)[number];
export type Notes = Record<Section, string[]>;

export interface Release {
  version: string;
  date: string;
  notes: { en: Notes; es: Notes };
}

export function parseNotes(text: string, file: string): { date: string; notes: Notes } {
  const notes: Notes = { new: [], changed: [], fixed: [] };
  let date = "";
  let section: Section | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const d = /^date:\s*(\d{4}-\d{2}-\d{2})$/.exec(line);
    const h = /^##\s+(\w+)$/.exec(line);
    if (d?.[1]) date = d[1];
    else if (h?.[1]) {
      section = SECTIONS.find((s) => s === h[1]!.toLowerCase());
      if (!section) throw new Error(`${file}: unknown section "${h[1]}"`);
    } else if (line.startsWith("- ") && section) notes[section].push(line.slice(2).trim());
    else throw new Error(`${file}: unexpected line "${line}"`);
  }
  if (!date) throw new Error(`${file}: missing "date: YYYY-MM-DD"`);
  return { date, notes };
}

const newestFirst = (a: string, b: string) => {
  const [x, y] = [a.split(".").map(Number), b.split(".").map(Number)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (y[i] ?? 0) - (x[i] ?? 0);
  return 0;
};

/** Builds every release, newest first, from `{ path: text }`. Throws on a malformed file or a missing language. */
export function buildReleases(files: Record<string, string>): Release[] {
  const byName = new Map(Object.entries(files).map(([p, text]) => [p.replace(/^.*[\\/]/, ""), { p, text }]));
  const versions = new Set([...byName.keys()].map((f) => /^(\d+\.\d+\.\d+)\.(en|es)\.md$/.exec(f)?.[1]).filter((v) => v !== undefined));
  return [...versions].sort(newestFirst).map((version) => {
    const read = (lang: string) => {
      const file = byName.get(`${version}.${lang}.md`);
      if (!file) throw new Error(`missing release notes: ${version}.${lang}.md`);
      return parseNotes(file.text, file.p);
    };
    const en = read("en");
    return { version, date: en.date, notes: { en: en.notes, es: read("es").notes } };
  });
}
