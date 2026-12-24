import { existsSync } from "node:fs";
import path from "node:path";
import { keptSecret } from "./auth.js";
import { loadPack, withExamples } from "./content.js";
import { openDb } from "./db.js";
import { buildServer } from "./http.js";
import { createTelemetry } from "./telemetry.js";

// Environment: PRD Appendix B. Unset paths resolve from the repo root (three levels up from src/ and from dist/),
// so `pnpm dev` (run in apps/server) and `pnpm start` (run at the root) find the same files. The image sets them all.
const env = process.env;
const root = path.resolve(import.meta.dirname, "../../..");
// OPS-02: POSTHOG_KEY and SENTRY_DSN turn it on; unset, nothing leaves the server.
const telemetry = createTelemetry(env);
const dbPath = env.DATABASE_PATH ?? path.join(root, "data/4tl45.db");
const secretFile = path.join(path.dirname(dbPath), "session-secret");
// Said at boot: a secret that changed without notice signs every Warden out and strands anonymous Wardens' rooms.
const secretFrom = env.SESSION_SECRET ? "SESSION_SECRET" : existsSync(secretFile) ? `kept in ${secretFile}` : `new, kept in ${secretFile}`;
const publicContent = loadPack(env.PUBLIC_PACK_DIR ?? path.join(root, "content-packs/generic"));
const app = await buildServer({
  telemetry,
  clientDist: env.CLIENT_DIST ?? path.join(root, "apps/client/dist"),
  content: withExamples(loadPack(env.CONTENT_PACK_DIR ?? path.join(root, "content-packs/generic")), publicContent),
  publicContent,
  // Addresses as sign-in stores them: trimmed, lower case. An empty setting is no list.
  packEmails: env.PACK_EMAILS?.trim() ? env.PACK_EMAILS.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean) : undefined,
  db: openDb(dbPath),
  uploadDir: env.UPLOAD_DIR ?? path.join(root, "data/uploads"),
  trustProxy: Number(env.TRUST_PROXY) || 0,
  logBudget: Number(env.ROOM_LOG_MB) > 0 ? Number(env.ROOM_LOG_MB) * 1024 * 1024 : undefined,
  auth: {
    // Unset: one made on the first boot and kept beside the database, so sessions survive a restart.
    secret: env.SESSION_SECRET || keptSecret(secretFile),
    publicBaseUrl: (env.PUBLIC_BASE_URL ?? "http://localhost:8080").replace(/\/+$/, ""),
    adminEmail: env.ADMIN_EMAIL
  },
  instance: {
    owner: env.INSTANCE_OWNER,
    contact: env.INSTANCE_CONTACT
  }
});

if (env.SENTRY_DSN && !telemetry.errors) app.log.warn("SENTRY_DSN is not a valid DSN: error reports are off");
app.log.info(`cookie secret: ${secretFrom}`);
app.log.info(`telemetry: analytics ${telemetry.analytics ? "on" : "off"}, error reports ${telemetry.errors ? "on" : "off"}`);
process.on("unhandledRejection", (err) => {
  app.log.error({ err }, "unhandled rejection");
  telemetry.error(err, { surface: "process" });
});

await app.listen({ port: Number(env.PORT ?? 8080), host: env.HOST ?? "0.0.0.0" });
