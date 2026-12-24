import { expect, test, type Page } from "@playwright/test";
import { enterRoom, offsiteGuard, seated, saveSeat } from "./console.js";

// PWA-01 against the built server, the legacy build's PWA test kept (PRD §12.1): installable (the manifest, its icons,
// the iOS touch icon and tags), and an offline shell (public/sw.js) that boots with the uplink down: Home, and a phone's
// terminal, which says NO CARRIER and keeps redialling. The suite blocks service workers; this file allows them.

test.use({ serviceWorkers: "allow" });

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.36.${++n}` });
  offsiteGuard(page, baseURL!);
});

/** The worker installed, active and in control of the page, before the network goes. */
const controlled = (page: Page) =>
  page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener("controllerchange", r, { once: true }));
  });

test("PWA-01: installable, with every icon served, and Home boots offline from the cached shell", async ({ page, context }) => {
  const manifest = (await (await page.request.get("/manifest.webmanifest")).json()) as { name: string; display: string; theme_color: string; icons: { src: string; purpose: string }[] };
  expect(manifest).toMatchObject({ name: "4TL45-9000", display: "standalone", theme_color: "#1d2d3d" });
  expect(manifest.icons.some((i) => i.purpose === "maskable")).toBe(true);
  for (const icon of manifest.icons) expect((await page.request.get(icon.src)).ok(), icon.src).toBe(true);
  for (const file of ["/apple-touch-icon-180.png", "/favicon-32.png"]) expect((await page.request.get(file)).ok(), file).toBe(true);

  await page.goto("/");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/apple-touch-icon-180.png");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#1d2d3d");
  await controlled(page);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  // A missing file is never answered with the shell, online or not (§11.3 #27).
  await context.setOffline(false);
  expect((await page.request.get("/assets/nothing-here.js")).status()).toBe(404);
});

test("PWA-01: a phone that boots offline says NO CARRIER, and joins once the uplink is back", async ({ browser, page, context, baseURL }) => {
  const { warden, code } = await enterRoom(page, context, baseURL!, "OFFLINE DECK");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const phone = await browser.newContext({ baseURL, locale: "en-US", viewport: { width: 390, height: 844 }, serviceWorkers: "allow", extraHTTPHeaders: { "x-forwarded-for": `10.0.36.${100 + n}` } });
  const crew = await phone.newPage();
  offsiteGuard(crew, baseURL!);
  await crew.goto("/join");
  await saveSeat(crew, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "OFFLINE DECK" });
  await crew.goto("/crew");
  await expect(crew.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  await controlled(crew);

  await phone.setOffline(true);
  await crew.reload();
  await expect(crew.getByRole("heading", { name: "NO CARRIER" })).toBeVisible();
  await phone.setOffline(false);
  await expect(crew.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR", { timeout: 20_000 });
  await phone.close();
  for (const x of [warden, moth]) x.socket.close();
});
