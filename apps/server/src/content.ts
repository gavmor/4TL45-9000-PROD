import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ContentPack, type TContentPack } from "@4tl45/shared";

export interface LoadedPack {
  pack: TContentPack;
  /** Immutable per boot (PRD §6.2). */
  etag: string;
}

/** Loads and validates `<dir>/pack.json`. Throws on an invalid pack: the server must not boot with one. */
export function loadPack(dir: string): LoadedPack {
  const file = path.resolve(dir, "pack.json");
  const raw = readFileSync(file, "utf8");
  const parsed = ContentPack.safeParse(JSON.parse(raw));
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`invalid content pack ${file}: ${issues}`);
  }
  return { pack: parsed.data, etag: `"${createHash("sha256").update(raw).digest("base64url").slice(0, 16)}"` };
}

/** PUZ-11: a pack with no example puzzles of its own (a private one, say) offers the generic pack's, in its EXAMPLES. */
export function withExamples(own: LoadedPack, from: LoadedPack): LoadedPack {
  if (own.pack.puzzles?.length || !from.pack.puzzles?.length) return own;
  return { pack: { ...own.pack, puzzles: from.pack.puzzles }, etag: `"${createHash("sha256").update(own.etag + from.etag).digest("base64url").slice(0, 16)}"` };
}
