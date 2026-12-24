// DEMO ONLY (not kept). Regenerates screenshots/<page>-<state>-<width>.png for every page and state.
// Needs Node 18+ and Playwright:  npm i -D playwright && npx playwright install chromium
// Run from warden/:               node demo/capture.mjs            (all pages)
//                                 node demo/capture.mjs W-03 W-02  (some pages)
import { chromium } from 'playwright';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const sizes = [[1280, 800], [1366, 768], [1440, 900], [1920, 1080]];
const only = process.argv.slice(2);
const pages = readdirSync(resolve(root, 'pages')).filter(f => f.endsWith('.html')).map(f => f.replace('.html', ''))
  .filter(p => !only.length || only.includes(p));
mkdirSync(resolve(root, 'screenshots'), { recursive: true });

const browser = await chromium.launch();
for (const [w, h] of sizes) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  for (const id of pages) {
    const html = readFileSync(resolve(root, 'pages', id + '.html'), 'utf8');
    const states = (html.match(/data-states="([^"]*)"/) || [, 'default'])[1].split(/\s+/);
    for (const s of states) {
      const url = pathToFileURL(resolve(root, 'pages', id + '.html')).href + `?demo=0&state=${s}&fx=reduced`;
      await page.goto(url);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: resolve(root, 'screenshots', `${id}-${s}-${w}.png`) });
    }
  }
  await ctx.close();
}
await browser.close();
console.log('done:', pages.length, 'pages ×', sizes.length, 'widths');
