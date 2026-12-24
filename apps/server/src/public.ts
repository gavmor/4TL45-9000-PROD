import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance } from "fastify";
import MarkdownIt from "markdown-it";
import { RoomCode } from "@4tl45/shared";
import { tooMany, type Window } from "./limits.js";

// The public API behind Home and its pages (HOM-01…04, OPS-01). Every text comes in both languages,
// so the client switches EN/ES without a refetch.

export interface Instance {
  telemetry: boolean;
  owner?: string;
  contact?: string;
  /** This version's source is served at /source.tar.gz (the AGPL's offer, OQ-40): the image packs it. */
  source: boolean;
}

// Raw HTML is escaped (html: false) and markdown-it refuses javascript:/vbscript:/data: links: the XSS guard of HOM-03.
// Images are off: a post's image would make every reader's browser fetch from another site (NFR-06).
const md = new MarkdownIt({ html: false, linkify: false }).disable("image");

const PUBLISHED = `status = 'published' AND publish_at <= strftime('%Y-%m-%dT%H:%M:%SZ', 'now')`;

/** Does `/news/:slug` name a published post? A missing one is a real 404, page and API alike (HOM-04). */
export const isPublished = (db: DatabaseSync, slug: string) => db.prepare(`SELECT 1 FROM news WHERE slug = ? AND ${PUBLISHED}`).get(slug) !== undefined;

interface NewsRow {
  slug: string;
  title_en: string;
  title_es: string;
  body_en: string;
  body_es: string;
  author: string;
  pinned: number;
  publish_at: string;
}

/** The first paragraph as plain text. */
function excerpt(body: string): string {
  const tokens = md.parse(body, {});
  const i = tokens.findIndex((t) => t.type === "paragraph_open");
  return (tokens[i + 1]?.children ?? [])
    .map((c) => (c.type === "text" || c.type === "code_inline" ? c.content : c.type.endsWith("break") ? " " : ""))
    .join("");
}

/** Rendered HTML; the first paragraph is the lede, as the H-02 design styles it. */
export function render(body: string): string {
  const tokens = md.parse(body, {});
  tokens.find((t) => t.type === "paragraph_open")?.attrJoin("class", "doc__lede");
  return md.renderer.render(tokens, md.options, {});
}

// A post with no ES text is allowed (OQ-17); readers get the EN text.
const es = (value: string, fallback: string) => value.trim() || fallback;

/** `failedJoins` is shared with the live join (gateway): one lockout per IP, whichever way it guesses. */
export function publicRoutes(app: FastifyInstance, db: DatabaseSync, instance: Instance, failedJoins: Window): void {

  // What this instance does (OPS-01): telemetry, owner, contact.
  app.get("/api/privacy", async () => instance);

  app.get("/api/news", async () => {
    const rows = db
      // Home shows the latest three: ten bounds the work without tying the API to one screen.
      .prepare(`SELECT * FROM news WHERE ${PUBLISHED} ORDER BY pinned DESC, publish_at DESC LIMIT 10`)
      .all() as unknown as NewsRow[];
    return rows.map((r) => ({
      slug: r.slug,
      date: r.publish_at.slice(0, 10),
      pinned: r.pinned === 1,
      title: { en: r.title_en, es: es(r.title_es, r.title_en) },
      excerpt: { en: excerpt(r.body_en), es: excerpt(es(r.body_es, r.body_en)) }
    }));
  });

  app.get<{ Params: { slug: string } }>("/api/news/:slug", async (req, reply) => {
    const r = db.prepare(`SELECT * FROM news WHERE slug = ? AND ${PUBLISHED}`).get(req.params.slug) as unknown as
      | NewsRow
      | undefined;
    if (!r) return reply.code(404).send({ code: "NOT_FOUND" });
    return {
      slug: r.slug,
      date: r.publish_at.slice(0, 10),
      pinned: r.pinned === 1,
      author: r.author,
      title: { en: r.title_en, es: es(r.title_es, r.title_en) },
      html: { en: render(r.body_en), es: render(es(r.body_es, r.body_en)) }
    };
  });

  app.get<{ Params: { code: string } }>("/api/rooms/:code", async (req, reply) => {
    if (failedJoins.spent(req.ip)) return tooMany(reply, failedJoins, req.ip);
    const code = RoomCode.safeParse(req.params.code.toUpperCase());
    const room = code.success
      ? (db.prepare("SELECT name FROM rooms WHERE code = ?").get(code.data) as { name: string } | undefined)
      : undefined;
    if (room) return { code: code.data, name: room.name };
    failedJoins.take(req.ip);
    return reply.code(404).send({ code: "NO_SUCH_VESSEL" });
  });
}
