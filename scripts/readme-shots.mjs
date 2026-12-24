// The README's screenshots (docs/assets/screens/): `pnpm shots:readme`, after `pnpm build`. It runs the one e2e spec
// that takes them, which every other run skips, against the built server on the generic pack.
import { spawnSync } from "node:child_process";

const run = spawnSync("pnpm exec playwright test -c e2e/playwright.config.ts readme-shots", { stdio: "inherit", shell: true, env: { ...process.env, README_SHOTS: "1" } });
process.exit(run.status ?? 1);
