import type { DatabaseSync } from "node:sqlite";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Warden } from "./auth.js";
import { isoSecond } from "./db.js";
import { invalid } from "./limits.js";
import { render } from "./public.js";

// The instance owner's news editor (HOM-03, H-06). Every route answers 403 to anyone but the admin.

// Lowercase words joined by hyphens: no dots, which the SPA fallback would read as a file extension.
const Slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80);

const Post = z.object({
  slug: Slug,
  titleEn: z.string().trim().min(1).max(200),
  titleEs: z.string().trim().max(200),
  bodyEn: z.string().trim().min(1).max(50_000),
  bodyEs: z.string().trim().max(50_000),
  pinned: z.boolean(),
  status: z.enum(["draft", "published"]),
  /** Any ISO date-time; stored as UTC to the second. Null on a draft means "not scheduled yet". */
  publishAt: z.string().datetime({ offset: true }).nullable()
});

interface Row {
  slug: string;
  title_en: string;
  title_es: string;
  body_en: string;
  body_es: string;
  pinned: number;
  status: "draft" | "published";
  publish_at: string | null;
  updated_at: string;
}

const toApi = (r: Row) => ({
  slug: r.slug,
  titleEn: r.title_en,
  titleEs: r.title_es,
  bodyEn: r.body_en,
  bodyEs: r.body_es,
  pinned: r.pinned === 1,
  status: r.status,
  publishAt: r.publish_at,
  updatedAt: r.updated_at
});

/** "m.hale@example.com" → "M.HALE": the byline under a post. */
export const nameOf = (email: string) => email.split("@")[0]!.toUpperCase();

export function adminNewsRoutes(
  app: FastifyInstance,
  db: DatabaseSync,
  who: { current: (req: FastifyRequest) => Warden | null; isAdmin: (w: Warden | null) => boolean }
): void {
  const admin = (req: FastifyRequest, reply: FastifyReply): Warden | null => {
    const w = who.current(req);
    if (who.isAdmin(w)) return w;
    void reply.code(403).send({ code: "FORBIDDEN" });
    return null;
  };

  const save = (req: FastifyRequest, reply: FastifyReply, old: string | null) => {
    const w = admin(req, reply);
    if (!w) return reply;
    const parsed = Post.safeParse(req.body);
    if (!parsed.success) return invalid(reply, parsed.error);
    const p = parsed.data;
    const now = Date.now();
    // Publishing without a date publishes now.
    const publishAt = p.publishAt ? isoSecond(Date.parse(p.publishAt)) : p.status === "published" ? isoSecond(now) : null;
    const taken = p.slug !== old && db.prepare("SELECT 1 FROM news WHERE slug = ?").get(p.slug);
    if (taken) return reply.code(409).send({ code: "SLUG_TAKEN", fields: ["slug"] });
    const values = [p.slug, p.titleEn, p.titleEs, p.bodyEn, p.bodyEs, p.pinned ? 1 : 0, p.status, publishAt, isoSecond(now)];
    if (old === null) {
      db.prepare(
        "INSERT INTO news (slug, title_en, title_es, body_en, body_es, pinned, status, publish_at, updated_at, author) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).run(...values, nameOf(w.email!));
    } else {
      const res = db
        .prepare(
          "UPDATE news SET slug = ?, title_en = ?, title_es = ?, body_en = ?, body_es = ?, pinned = ?, status = ?, publish_at = ?, updated_at = ? WHERE slug = ?"
        )
        .run(...values, old);
      if (res.changes === 0) return reply.code(404).send({ code: "NOT_FOUND" });
    }
    return toApi(db.prepare("SELECT * FROM news WHERE slug = ?").get(p.slug) as unknown as Row);
  };

  app.get("/api/admin/news", async (req, reply) => {
    if (!admin(req, reply)) return reply;
    const rows = db.prepare("SELECT * FROM news ORDER BY updated_at DESC").all() as unknown as Row[];
    return rows.map(toApi);
  });

  app.post("/api/admin/news", async (req, reply) => save(req, reply, null));
  app.put<{ Params: { slug: string } }>("/api/admin/news/:slug", async (req, reply) => save(req, reply, req.params.slug));

  app.delete<{ Params: { slug: string } }>("/api/admin/news/:slug", async (req, reply) => {
    if (!admin(req, reply)) return reply;
    const res = db.prepare("DELETE FROM news WHERE slug = ?").run(req.params.slug);
    return res.changes ? { ok: true } : reply.code(404).send({ code: "NOT_FOUND" });
  });

  // The editor's PREVIEW: the same renderer (and XSS guard) as the public post page.
  app.post("/api/admin/preview", async (req, reply) => {
    if (!admin(req, reply)) return reply;
    const md = z.object({ md: z.string().max(50_000) }).safeParse(req.body);
    return md.success ? { html: render(md.data.md) } : reply.code(400).send({ code: "INVALID" });
  });
}
