import { expect, test, type Page } from "@playwright/test";
import { offsiteGuard } from "./console.js";

// Sign-in (H-04, H-05, ACC-03) and the news editor (H-06, HOM-03), against the built server.
// The seed issues the tokens a real email would carry (e2e/seed.mjs).
test.beforeEach(async ({ page, baseURL }) => {
  // Origins, not prefixes: http://127.0.0.1:81230 must not pass for http://127.0.0.1:8123.
  offsiteGuard(page, baseURL!);
});

async function signInWith(page: Page, token: string) {
  await page.goto(`/signin/confirm?token=${token}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ONE MORE STEP");
  await page.getByRole("button", { name: "CONFIRM SIGN-IN" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("SIGNED IN");
}

test("H-04: a bad address is flagged inline; a good one shows CHECK YOUR INBOX with a resend countdown", async ({ page }) => {
  // This server has no email service; the first answer is rewritten to say it has one.
  await page.route("**/api/auth/magic-link", (route) => route.fulfill({ json: { sent: true, mail: true } }), { times: 1 });
  await page.goto("/signin");
  const email = page.getByLabel("EMAIL");
  await email.fill("m.hale@example");
  await page.getByRole("button", { name: "SEND LINK" }).click();
  await expect(page.getByRole("alert")).toHaveText("THAT ADDRESS LOOKS INCOMPLETE");
  await expect(email).toHaveAttribute("aria-invalid", "true");

  await email.fill("m.hale@example.com");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("CHECK YOUR INBOX");
  await expect(page.locator(".status-block")).toContainText("m.hale@example.com");
  await expect(page.getByRole("button", { name: /RESEND IN 00:[56]\d/ })).toBeDisabled();
  // The status is the text: RESEND's countdown ticks outside it, so a screen reader doesn't read it every second.
  await expect(page.locator(".status-block").getByRole("status")).toContainText("m.hale@example.com");
  await expect(page.locator(".status-block").getByRole("status")).not.toContainText(/\d\d:\d\d/);

  await page.getByRole("button", { name: "USE A DIFFERENT EMAIL" }).click();
  await expect(page.getByLabel("EMAIL")).toBeFocused();

  // With no email service the link is in the server's log, and the page says so instead of naming an inbox.
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("THE LINK IS IN THE SERVER LOG");
  await expect(page.locator(".status-block").getByRole("status")).toContainText("docker compose logs terminal");
  await page.getByRole("button", { name: "USE A DIFFERENT EMAIL" }).click();
});

test("H-05: the link is confirmed by a POST, then the console opens signed in", async ({ page }) => {
  await page.goto("/signin/confirm?token=e2e-expired");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("LINK EXPIRED OR ALREADY USED");

  await page.goto("/signin/confirm?token=e2e-other-browser");
  await expect(page.getByText("OPENED IN A DIFFERENT BROWSER")).toBeVisible();

  await signInWith(page, "e2e-admin-signin");
  await expect(page.locator(".status-block")).toContainText("You're signed in.");
  await expect(page).toHaveURL(/\/warden$/, { timeout: 6000 });
  // W-01: the registry's system bar names the signed-in Warden.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("VESSEL REGISTRY");
  await expect(page.locator(".sysbar")).toContainText("WARDEN");
  await expect(page.locator(".sysbar")).toContainText("ADMIN");

  // The same link can't be used twice.
  await page.goto("/signin/confirm?token=e2e-admin-signin");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("LINK EXPIRED OR ALREADY USED");

  await page.goto("/");
  await expect(page.locator(".site-header__user")).toHaveText("WARDEN ADMIN");
  await expect(page.locator(".panel")).toContainText("0 rooms synced · 0 LIVE");
  await page.locator(".site-header").getByRole("button", { name: "SIGN OUT" }).click();
  await expect(page.locator(".site-header").getByRole("link", { name: "SIGN IN" })).toBeVisible();
});

test("H-04: too many links: the notice alerts once, and its countdown ticks outside the alert", async ({ page, context }) => {
  // Its own address, so the other tests keep their link budget (5 per address, 3 per email, per 15 min).
  await context.setExtraHTTPHeaders({ "x-forwarded-for": "10.0.99.1" });
  const email = "limited@example.com";
  for (let i = 0; i < 3; i++) expect((await page.request.post("/api/auth/magic-link", { data: { email, lang: "en" } })).status()).toBe(200);
  await page.goto("/signin");
  await page.getByLabel("EMAIL").fill(email);
  await page.getByRole("button", { name: "SEND LINK" }).click();
  await expect(page.getByRole("alert")).toHaveText("TOO MANY REQUESTS");
  await expect(page.locator(".notice")).toContainText(/\d\d:\d\d/);
});

test("H-06: only the admin gets in", async ({ page }) => {
  await page.goto("/admin/news");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ADMIN ONLY");
  await signInWith(page, "e2e-other-browser");
  await page.goto("/admin/news");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ADMIN ONLY");
  await expect(page.getByText("you're signed in with another email")).toBeVisible();
});

test("H-06: write, publish, translate and delete a post", async ({ page }) => {
  await signInWith(page, "e2e-admin-editor");
  await page.goto("/admin/news");
  await expect(page.locator(".site-header__crumb")).toHaveText("ADMIN · NEWS");
  await expect(page.locator("tbody tr")).toHaveCount(3);
  await page.getByRole("button", { name: "DRAFT · 0" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);

  await page.getByRole("link", { name: "NEW POST" }).click();
  await page.getByLabel("SLUG").fill("Bad Slug");
  await page.locator("#t-en").fill("Playtest night");
  await page.locator("#b-en").fill("Join us **Friday** for a one-shot.");
  await page.getByRole("button", { name: "SAVE" }).click();
  await expect(page.getByRole("alert")).toHaveText("USE LOWERCASE LETTERS, NUMBERS AND HYPHENS");
  await page.getByLabel("SLUG").fill("playtest-night");
  // A year the picker takes but no clock can is the field's error, never a save stuck in SAVING.
  await page.locator("#pub").fill("10000-01-01T00:00");
  await page.getByRole("button", { name: "SAVE" }).click();
  await expect(page.locator("#pub-err")).toBeVisible();
  await expect(page.getByRole("button", { name: "SAVE" })).toBeEnabled();
  await page.locator("#pub").fill("");
  await page.getByRole("button", { name: "PUBLISH", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: /SAVED \d\d:\d\d/ })).toBeVisible();
  await expect(page).toHaveURL(/\?edit=playtest-night$/);
  await expect(page.getByText("SPANISH TRANSLATION MISSING")).toBeVisible();

  await page.getByRole("button", { name: "PREVIEW" }).first().click();
  await expect(page.locator(".md-preview strong")).toHaveText("Friday");

  await page.locator("#t-es").fill("Noche de pruebas");
  await page.locator("#b-es").fill("Ven el **viernes** a una partida suelta.");
  await expect(page.getByText("SPANISH TRANSLATION MISSING")).toHaveCount(0);
  // Unsaved edits are guarded.
  await page.getByRole("link", { name: "ALL POSTS" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("DISCARD UNSAVED CHANGES?");
  await expect(page.getByRole("button", { name: "KEEP EDITING" })).toBeFocused();
  await page.getByRole("button", { name: "KEEP EDITING" }).click();
  await page.getByRole("button", { name: "SAVE" }).click();
  await expect(page.getByRole("status").filter({ hasText: /SAVED \d\d:\d\d/ })).toBeVisible();

  await page.goto("/");
  await page.getByRole("button", { name: "ES" }).click();
  await expect(page.locator(".news-item").nth(1)).toContainText("Noche de pruebas");
  await page.getByRole("button", { name: "EN" }).click();

  await page.goto("/admin/news?edit=playtest-night");
  await page.getByRole("button", { name: "DELETE", exact: true }).click();
  await expect(page.getByRole("button", { name: "CANCEL" })).toBeFocused();
  await page.getByRole("button", { name: "DELETE POST" }).click();
  await expect(page).toHaveURL(/\/admin\/news$/);
  await expect(page.locator("tbody tr")).toHaveCount(3);
});

test("H-06: typing done while a save is in flight is kept, not overwritten by the server's copy (F-11)", async ({ page }) => {
  await signInWith(page, "e2e-admin-race");
  await page.goto("/admin/news?new=1");
  await page.getByLabel("SLUG").fill("race-draft");
  await page.locator("#t-en").fill("Race");
  await page.locator("#b-en").fill("First");
  // Hold the save's request until more has been typed.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/api/admin/news", async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole("button", { name: "SAVE" }).click();
  await page.locator("#b-en").press("End");
  await page.locator("#b-en").pressSequentially(" and second");
  release();
  // Saved (the URL now names the post), but the newer typing is kept and shown as not saved yet.
  await expect(page).toHaveURL(/\?edit=race-draft$/);
  await expect(page.locator("#b-en")).toHaveValue("First and second");
  await expect(page.locator(".editor__status")).toHaveText(/^LAST SAVED/);
  await expect(page.locator(".editor__status--saved")).toHaveCount(0);
});

test("H-06: RETRY after a failed delete deletes again, and never saves the draft (F-12)", async ({ page }) => {
  await signInWith(page, "e2e-admin-retry");
  await page.goto("/admin/news?new=1");
  await page.getByLabel("SLUG").fill("retry-delete");
  await page.locator("#t-en").fill("Doomed");
  await page.locator("#b-en").fill("Body");
  await page.getByRole("button", { name: "SAVE" }).click();
  await expect(page.getByRole("status").filter({ hasText: /SAVED \d\d:\d\d/ })).toBeVisible();
  await page.locator("#b-en").fill("Unsaved edit");

  const methods: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/admin/news/retry-delete")) methods.push(r.method());
  });
  await page.route("**/api/admin/news/retry-delete", (route) => route.fulfill({ status: 500, json: {} }), { times: 1 });
  await page.getByRole("button", { name: "DELETE", exact: true }).click();
  await page.getByRole("button", { name: "DELETE POST" }).click();
  await expect(page.getByText("COULD NOT DELETE")).toBeVisible();
  await page.getByRole("button", { name: "RETRY NOW" }).click();
  await expect(page).toHaveURL(/\/admin\/news$/);
  expect(methods).toEqual(["DELETE", "DELETE"]);
  await expect(page.locator("tbody")).not.toContainText("Doomed");
});
