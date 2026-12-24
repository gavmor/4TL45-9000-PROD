const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
type Row = Record<string, unknown> & { id: string };
const rows = (x: unknown): x is Row[] => Array.isArray(x) && x.every((r) => isRecord(r) && typeof r.id === "string");

/**
 * One field three ways: an edit (`mine`) over what play did to it since (`theirs`, from `base`), leaf by leaf. Where
 * both changed the same leaf, the edit wins. A list merges row by row, by id: the edit's rows in the edit's order, a
 * row play removed kept only if the edit changed it, then the rows play added. W-04's editor previews its SAVE with it
 * and the server makes that SAVE with it (`character:update`'s `base`); the crew's EDIT TRACKABLES merges the same way.
 */
export function merge3(base: unknown, mine: unknown, theirs: unknown): unknown {
  if (equal(mine, base)) return theirs;
  if (equal(theirs, base)) return mine;
  // A number both changed: both changes stand, a hit that landed meanwhile and this edit (deep review R-010).
  if (typeof base === "number" && typeof mine === "number" && typeof theirs === "number") return theirs + (mine - base);
  if (rows(base) && rows(mine) && rows(theirs)) {
    const find = (xs: Row[], id: string) => xs.find((x) => x.id === id);
    const kept = mine.flatMap((m) => {
      const b = find(base, m.id);
      const t = find(theirs, m.id);
      return !b ? [m] : !t ? (equal(m, b) ? [] : [m]) : [merge3(b, m, t)];
    });
    return [...kept, ...theirs.filter((t) => !find(base, t.id) && !find(mine, t.id))];
  }
  if (isRecord(base) && isRecord(mine) && isRecord(theirs)) {
    const keys = new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)]);
    return Object.fromEntries([...keys].map((k) => [k, merge3(base[k], mine[k], theirs[k])]));
  }
  return mine;
}
