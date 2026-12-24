// Fresh e2e database: one room, a few news posts and ready-made sign-in tokens (a test can't read the
// server log for an emailed link). Runs before the built server starts.
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { openDb } from "../apps/server/src/db.ts";
import { addRoom } from "../apps/server/test/fixtures.ts";

const file = path.resolve(process.env.DATABASE_PATH ?? "test-results/e2e-data/4tl45.db");
rmSync(path.dirname(file), { recursive: true, force: true });
mkdirSync(path.dirname(file), { recursive: true });

const db = openDb(file);
addRoom(db, { code: "R7KQ2M", name: "MV KESTREL DRIFT" });

const add = db.prepare(
  "INSERT INTO news (slug, title_en, title_es, body_en, body_es, author, pinned, status, publish_at, updated_at) VALUES (?, ?, ?, ?, ?, 'M.HALE', ?, 'published', ?, ?)"
);
add.run(
  "deckplans-4x",
  "Deckplans now slice at 4× zoom",
  "Los planos se cortan a zoom 4×",
  "Upload one deckplan image and it is cut into tiles you can reveal zone by zone, pixel-exact up to 4×.\n\n## What changed\n\n- Uploads are sliced into 256 px tiles.\n- Zoom steps are pixel-exact.\n\n> Tip: set the grid scale before tracing zones.",
  "Sube una imagen de plano y se corta en teselas que puedes revelar zona a zona, exactas hasta 4×.\n\n## Qué cambia\n\n- Las subidas se cortan en teselas de 256 px.",
  1,
  "2026-09-22T12:00:00Z",
  "2026-09-22T21:04:00Z"
);
add.run("spanish", "Spanish translation complete", "Traducción al español completa", "Every screen now switches between English and Spanish without a reload.", "Cada pantalla cambia entre inglés y español sin recargar.", 0, "2026-09-08T12:00:00Z", "2026-09-08T10:12:00Z");
add.run("maintenance", "Maintenance on 3 October", "", "Rooms stay intact. Live sessions pause for about ten minutes starting 04:00 UTC.", "", 0, "2026-08-30T12:00:00Z", "2026-08-30T08:00:00Z");

// One token per test that signs in, so the tests stay independent. `requested_by` "elsewhere" is another browser.
const token = db.prepare("INSERT INTO magic_tokens (token, email, expires_at, used_at, requested_by) VALUES (?, ?, ?, NULL, ?)");
const hour = Date.now() + 60 * 60_000;
token.run("e2e-admin-signin", "admin@example.com", hour, null);
token.run("e2e-admin-editor", "admin@example.com", hour, null);
token.run("e2e-other-browser", "other@example.com", hour, "elsewhere");
token.run("e2e-admin-race", "admin@example.com", hour, null);
token.run("e2e-admin-retry", "admin@example.com", hour, null);
token.run("e2e-expired", "admin@example.com", Date.now() - 1000, null);
token.run("e2e-delete-account", "gone@example.com", hour, null);
db.close();
