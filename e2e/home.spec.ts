import { expect, test, type Page } from "@playwright/test";

// The Home flows (HOM-01…05) against the built server, with the no-offsite-requests guard (NFR-06).
/** NFR-06's one exception (#65): the About video's host, allowed only once a test has pressed PLAY VIDEO. */
const VIDEO = "https://www.youtube-nocookie.com";
let played = false;
test.beforeEach(async ({ page, baseURL }) => {
  played = false;
  // Origins, not prefixes: http://127.0.0.1:81230 must not pass for http://127.0.0.1:8123.
  const home = new URL(baseURL!).origin;
  page.on("request", (req) => {
    const origin = new URL(req.url()).origin;
    if (!req.url().startsWith("data:") && origin !== home && !(played && origin === VIDEO)) throw new Error(`offsite request: ${req.url()}`);
  });
});

/** The build version in the footer: the newest release note must be for it. */
const appVersion = async (page: Page) => (await page.locator(".site-footer").getByText(/^v\d/).textContent())!.slice(1);

const cells = (page: Page) => page.getByRole("textbox", { name: /Character \d of 6/ });

test("a bad code shows NO SUCH VESSEL inline; a good one reaches /join", async ({ page }) => {
  await page.goto("/");
  await cells(page).first().click();
  await page.keyboard.type("x4r9tt");
  await page.getByRole("button", { name: "JOIN" }).click();
  await expect(page.getByRole("alert")).toContainText("NO SUCH VESSEL");
  await expect(cells(page).first()).toHaveAttribute("aria-invalid", "true");

  // Focus returns to the cells; Backspace walks back across them and typing clears the error.
  await expect(cells(page).first()).toBeFocused();
  await cells(page).nth(5).click();
  for (let i = 0; i < 6; i++) await page.keyboard.press("Backspace");
  await expect(cells(page).first()).toHaveValue("");
  await page.keyboard.type("r7kq2m");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/join\?code=R7KQ2M$/);
});

test("?code= prefills and paste fills all six cells", async ({ page, context }) => {
  await page.goto("/?code=r7-kq2m");
  await expect(cells(page).nth(5)).toHaveValue("M");
  await expect(cells(page).first()).toHaveValue("R");

  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.evaluate(() => navigator.clipboard.writeText("ab12cd"));
  await cells(page).first().focus();
  await page.keyboard.press("Control+V");
  await expect(cells(page).nth(5)).toHaveValue("D");
});

test("news and updates: list, post, language switch", async ({ page }) => {
  await page.goto("/");
  const news = page.locator(".news-item");
  await expect(news).toHaveCount(3);
  await expect(news.first()).toContainText("PINNED");
  await expect(page.locator(".release").first()).toContainText(await appVersion(page));

  await page.getByRole("button", { name: "ES" }).click();
  await expect(news.first()).toContainText("Los planos se cortan a zoom 4×");
  await expect(news.nth(2)).toContainText("Maintenance on 3 October"); // no ES text: EN fallback
  await page.getByRole("button", { name: "EN" }).click();

  await news.first().getByRole("link", { name: "Deckplans now slice at 4× zoom", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Deckplans now slice at 4× zoom");
  await expect(page.locator(".prose .doc__lede")).toContainText("Upload one deckplan");

  const missing = await page.goto("/news/nope");
  expect(missing?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("TRANSMISSION NOT FOUND");

  await page.goto("/updates");
  await expect(page.locator(".release-full").first()).toContainText("CURRENT");
});

test("a saved seat shows REJOIN; a malformed one is ignored, not a crash", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("atl45.seat", JSON.stringify({ code: "R7KQ2M", roomName: "MV KESTREL DRIFT", callsign: "SPARROW", lastSeen: "soon" })));
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator(".seat")).toHaveCount(0);

  await page.evaluate(() => localStorage.setItem("atl45.seat", JSON.stringify({ code: "R7KQ2M", resumeToken: "t0k3n", roomName: "MV KESTREL DRIFT", callsign: "SPARROW", name: "", lastSeen: Date.now() - 2 * 86_400_000 })));
  await page.reload();
  await expect(page.locator(".seat")).toContainText("as SPARROW · last seen 2 days ago");
  await expect(page.getByRole("link", { name: "REJOIN MV KESTREL DRIFT" })).toHaveAttribute("href", "/join?code=R7KQ2M");
});

test("unknown pages get H-08 with a 404; privacy reports telemetry", async ({ page }) => {
  const res = await page.goto("/no/such/place");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("NO SUCH SECTOR");

  // A malformed %-sequence is refused by the server (so the client never has to decode one).
  expect((await page.goto("/news/%E0%A4%A"))?.status()).toBe(400);

  await page.goto("/privacy");
  await expect(page.locator(".notice__title")).toContainText("OFF");
  // It promises only what this instance does (OPS-01): DELETE ACCOUNT is in the console's settings (PRD #72).
  await expect(page.locator("main")).toContainText("from SETTINGS → DELETE ACCOUNT. Deletion is immediate.");
});

test("ABOUT MOTHERSHIP: the video loads nothing from YouTube until PLAY VIDEO, then only the no-cookie player (HOM-05)", async ({ page }) => {
  const asked: string[] = [];
  // Stands in for YouTube so the test needs no network; anything else offsite still trips the guard.
  await page.route(`${VIDEO}/**`, (route) => (asked.push(route.request().url()), route.fulfill({ contentType: "text/html", body: "<title>player</title>" })));
  await page.goto("/");
  const about = page.getByRole("region", { name: "ABOUT MOTHERSHIP®" });
  await expect(about.getByRole("link", { name: "OFFICIAL SITE" })).toHaveAttribute("href", "https://www.mothershiprpg.com/");
  await expect(page.locator("iframe")).toHaveCount(0);

  played = true;
  await page.getByRole("button", { name: "PLAY VIDEO" }).click();
  const player = page.locator("iframe");
  await expect(player).toBeFocused();
  await expect(player).toHaveAttribute("referrerpolicy", "strict-origin-when-cross-origin");
  await expect.poll(() => asked).toEqual([`${VIDEO}/embed/WbH83E83ZTU?autoplay=1`]);
  await expect(page.getByRole("button", { name: "PLAY VIDEO" })).toHaveCount(0);

  await page.getByRole("button", { name: "ES" }).click();
  await expect(page.getByRole("region", { name: "ACERCA DE MOTHERSHIP®" })).toContainText("WEB OFICIAL");
});

test("a page that crashes shows REBOOT instead of a blank screen, and REBOOT brings it back (I-04)", async ({ page }) => {
  // News in a shape the page can't draw, as after a botched deploy.
  await page.route("**/api/news", (route) => route.fulfill({ json: [{}] }));
  // OPS-02: the crash goes to this server, with the page's path and never its query.
  const relayed = page.waitForRequest((r) => new URL(r.url()).pathname === "/api/client-error");
  await page.goto("/?code=SECRET");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("THIS SCREEN CRASHED");
  const crash = (await relayed).postDataJSON() as { message: string; path: string };
  expect(crash.path).toBe("/");
  expect(JSON.stringify(crash)).not.toContain("SECRET");
  await page.unroute("**/api/news");
  await page.getByRole("button", { name: "REBOOT" }).click();
  await expect(page.locator(".news-item")).toHaveCount(3);
});

test("privacy follows a language switch, and says UNKNOWN until the instance answers (F-09, I-06)", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page.locator(".notice__title")).toContainText("OFF");
  await page.getByRole("button", { name: "ES" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("PRIVACIDAD");
  await expect(page.locator(".notice__title")).toContainText("DESACTIVADA");
  await page.getByRole("button", { name: "EN" }).click();

  await page.route("**/api/privacy", (route) => route.abort());
  await page.goto("/privacy");
  await expect(page.locator(".notice__title")).toContainText("UNKNOWN");
});

test("a rate-limited join counts down; the alert is read once, with the wait as it began (M-01)", async ({ page }) => {
  await page.route("**/api/rooms/*", (route) => route.fulfill({ status: 429, json: { code: "RATE_LIMITED", retryInMs: 4000 } }));
  await page.goto("/");
  await cells(page).first().click();
  await page.keyboard.type("x4r9tt");
  await page.getByRole("button", { name: "JOIN" }).click();
  const ticking = page.locator(".field-error__detail [aria-hidden='true']");
  await expect(ticking).toHaveText(/Try again in 00:0[34]\./);
  await expect(ticking).toHaveText(/Try again in 00:0[01]\./, { timeout: 5000 });
  await expect(page.locator(".field-error__detail .visually-hidden")).toHaveText("Try again in 00:04.");
});

test("server unreachable: banner with countdown, join disabled, release notes stay", async ({ page }) => {
  await page.route("**/api/**", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("alert")).toHaveText("SERVER UNREACHABLE");
  await expect(page.locator(".banner__text")).toContainText(/retrying in 00:1\d/);
  await expect(cells(page).first()).toBeDisabled();
  await expect(page.getByText("TRANSMISSIONS UNAVAILABLE")).toBeVisible();
  await expect(page.locator(".release").first()).toContainText(await appVersion(page));

  await page.unroute("**/api/**");
  await page.getByRole("button", { name: "RETRY NOW" }).click();
  await expect(page.locator(".banner")).toHaveCount(0);
  await expect(page.locator(".news-item")).toHaveCount(3);
});
