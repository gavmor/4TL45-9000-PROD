// Renders every page of docs/web-flow.drawio to test-results/flow/page-N.png, for a visual check after editing.
// Uses the project-local Chromium and the official draw.io viewer (fetched from viewer.diagrams.net; dev only,
// never part of the app). Usage: node scripts/flow-render.mjs [diagram]

import { readFileSync } from "node:fs";
import path from "node:path";

process.env.PLAYWRIGHT_BROWSERS_PATH = "0";
const { chromium } = await import("@playwright/test");

const root = path.resolve(import.meta.dirname, "..");
const xml = readFileSync(path.resolve(root, process.argv[2] ?? "docs/web-flow.drawio"), "utf8");

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1800, height: 1400 } });
const pages = await page.evaluate((x) => {
  const doc = new DOMParser().parseFromString(x, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error(`invalid XML: ${doc.querySelector("parsererror").textContent}`);
  return doc.querySelectorAll("diagram").length;
}, xml);

for (let n = 0; n < pages; n++) {
  const cfg = JSON.stringify({ xml, page: n, nav: false, toolbar: "", resize: true });
  // HTML-escape the attribute: a raw &lt; in the XML would otherwise decode to "<" and corrupt every label.
  await page.setContent(
    `<!doctype html><body style="margin:0;background:#fff"><div class="mxgraph" data-mxgraph='${cfg.replace(/&/g, "&amp;").replace(/'/g, "&#39;")}'></div>` +
      `<script src="https://viewer.diagrams.net/js/viewer-static.min.js"></script></body>`
  );
  await page.waitForSelector(".mxgraph svg", { timeout: 30_000 });
  await page.waitForTimeout(800);
  await page.locator(".mxgraph").screenshot({ path: path.join(root, `test-results/flow/page-${n + 1}.png`) });
}
await browser.close();
console.log(`rendered ${pages} pages to test-results/flow/`);
