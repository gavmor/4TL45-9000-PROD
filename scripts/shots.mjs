// Screenshots every design board state at the SITEMAP viewports: node scripts/shots.mjs [boardDir] [outDir]
// Uses the project-local Chromium (installed with PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec playwright install chromium).
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

process.env.PLAYWRIGHT_BROWSERS_PATH = "0";
const { chromium } = await import("@playwright/test");

const [dir = "docs/design/v2/public/pages", out = "test-results/shots"] = process.argv.slice(2);
const viewports = [[1440, 900], [390, 844], [768, 1024], [1920, 1080]];

const browser = await chromium.launch();
for (const [width, height] of viewports) {
  const page = await browser.newPage({ viewport: { width, height }, locale: "en-US" });
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".html"))) {
    const url = pathToFileURL(resolve(dir, file)).href;
    await page.goto(url + "?demo=0");
    const states = ((await page.locator("html").getAttribute("data-states")) ?? "default").split(" ");
    for (const state of states) {
      await page.goto(`${url}?demo=0&state=${state}`);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${out}/${width}x${height}/${file.replace(".html", "")}--${state}.png`, fullPage: true });
    }
  }
  await page.close();
}
await browser.close();
console.log(`screenshots in ${out}`);
