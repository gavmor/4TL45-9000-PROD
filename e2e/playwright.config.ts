import { defineConfig } from "@playwright/test";

// Runs against the built artifact (pnpm build first). Chromium is project-local: PLAYWRIGHT_BROWSERS_PATH=0.
process.env.PLAYWRIGHT_BROWSERS_PATH = "0";
const port = 8123;
// A second server with an invented catalog pack (e2e/catalog-pack.mjs): skills with prerequisites and kit tables, the
// paths the generic pack can't reach. Its specs read the address from here (the workers inherit this environment).
const catalogPort = 8124;
process.env.E2E_CATALOG_URL = `http://127.0.0.1:${catalogPort}`;

const server = (p: number, data: string, pack: string) => ({
  PORT: String(p),
  HOST: "127.0.0.1",
  LOG_LEVEL: "warn",
  DATABASE_PATH: `test-results/${data}/4tl45.db`,
  UPLOAD_DIR: `test-results/${data}/uploads`,
  ADMIN_EMAIL: "admin@example.com",
  PUBLIC_BASE_URL: `http://127.0.0.1:${p}`,
  CLIENT_DIST: "apps/client/dist",
  CONTENT_PACK_DIR: pack,
  // The console specs give each test its own X-Forwarded-For, so the per-address budgets (10 anonymous Wardens and
  // 15 rooms per 30 min) never run out as the suite grows. Everything else still comes from 127.0.0.1. Each spec has
  // its own subnet, 10.0.<n>.x: a new spec takes one that `grep -o "10\.0\.[0-9]*\." e2e/*.ts` doesn't list.
  TRUST_PROXY: "1"
});

export default defineConfig({
  testDir: ".",
  outputDir: "../test-results/e2e",
  // One server and one database for every spec: run them in sequence so their data never races.
  workers: 1,
  // A stray test.only would turn CI's gate into one test, and CI would stay green.
  forbidOnly: !!process.env.CI,
  // A failure that happens only on the runner leaves its trace (CI uploads test-results on failure).
  // The built client registers PWA-01's service worker; Playwright's routing can't see what a worker answers, so the
  // suite blocks it and pwa.spec allows it.
  use: { baseURL: `http://127.0.0.1:${port}`, locale: "en-US", trace: "retain-on-failure", serviceWorkers: "block" },
  webServer: [
    {
      // On the generic pack without its skill tree (e2e/bare-pack.mjs): the typed-skill paths. The tree is the second server's.
      command: "node e2e/bare-pack.mjs && node e2e/seed.mjs && node apps/server/dist/index.js",
      cwd: "..",
      url: `http://127.0.0.1:${port}/healthz`,
      reuseExistingServer: false,
      // The README's screenshots (pnpm shots:readme) show the app as it ships: the generic pack itself.
      env: server(port, "e2e-data", process.env.README_SHOTS ? "content-packs/generic" : "test-results/e2e-bare-pack")
    },
    {
      command: "node e2e/catalog-pack.mjs && node e2e/seed.mjs && node apps/server/dist/index.js",
      cwd: "..",
      url: `http://127.0.0.1:${catalogPort}/healthz`,
      reuseExistingServer: false,
      // A 1 MB log budget (PRD #71), so log-budget.spec can fill one; its other specs' rooms stay far below it.
      env: { ...server(catalogPort, "e2e-catalog-data", "test-results/e2e-catalog-pack"), ROOM_LOG_MB: "1" }
    }
  ]
});
