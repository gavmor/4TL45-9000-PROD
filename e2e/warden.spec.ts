import { expect, test, type Page } from "@playwright/test";
import { offsiteGuard } from "./console.js";

// The Warden console's entry (W-00, W-01, ACC-03/04) against the built server, with the no-offsite-requests guard.
// Each test its own address (see TRUST_PROXY in playwright.config.ts).
let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.2.${++n}` });
  offsiteGuard(page, baseURL!);
});

/** Lets a resize reach React before asserting what it changed (or didn't). */
const settle = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const card = (page: Page, name: string) => page.locator(".room-card").filter({ has: page.getByRole("heading", { name }) });

async function createRoom(page: Page, name: string, mode: "ONE-SHOT" | "CAMPAIGN") {
  await page.getByRole("button", { name: /NEW ROOM/ }).first().click();
  const dialog = page.getByRole("dialog", { name: "NEW ROOM" });
  await expect(dialog.getByLabel("NAME · 1–60 CHARACTERS")).toBeFocused();
  await page.keyboard.type(name);
  await dialog.getByRole("radio", { name: new RegExp(`^${mode}`) }).click();
  await dialog.getByRole("button", { name: /CREATE ROOM/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(card(page, name)).toBeVisible();
}

test("W-01: a first visit is an anonymous registry; rooms are created, listed and deleted in place", async ({ page }) => {
  await page.goto("/warden");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("VESSEL REGISTRY");
  // The page names the tab, not the desk gate around it.
  await expect(page).toHaveTitle("VESSEL REGISTRY · 4TL45-9000");
  await expect(page.locator(".sysbar")).toContainText("NOT SIGNED IN · THIS BROWSER ONLY");
  await expect(page.locator(".banner--nudge")).toContainText("THESE ROOMS LIVE IN THIS BROWSER ONLY");
  await expect(page.getByRole("heading", { name: "NO ROOMS YET" })).toBeVisible();

  // N opens NEW ROOM; an empty name can't be submitted; Esc closes the panel.
  await page.keyboard.press("n");
  const dialog = page.getByRole("dialog", { name: "NEW ROOM" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: /CREATE ROOM/ })).toBeDisabled();
  await expect(page.locator("main")).toHaveAttribute("inert", "");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await createRoom(page, "THE LONG DARK", "CAMPAIGN");
  // The list refreshes in place: NEW ROOM stays, and focus comes back to it.
  await expect(page.locator(".page-head").getByRole("button", { name: /NEW ROOM/ })).toBeFocused();
  await expect(card(page, "THE LONG DARK")).toContainText("CAMPAIGN · NEVER EXPIRES");
  await expect(card(page, "THE LONG DARK")).toContainText("LOBBY");
  await createRoom(page, "DEAD MAN'S SWITCH", "ONE-SHOT");
  const oneShot = card(page, "DEAD MAN'S SWITCH");
  await expect(oneShot.locator(".expiry strong")).toHaveText(/^2[34]:\d\d:\d\d$/);
  await expect(oneShot).toContainText("0/8");
  // ENTER opens the room (its console page lands next: W-02); the code never enters a Warden.
  await expect(oneShot.getByRole("link", { name: "ENTER" })).toHaveAttribute("href", /^\/warden\/room\/[^/]+\/room$/);

  // DELETE asks in place, CANCEL first; confirming removes the card.
  await oneShot.getByRole("button", { name: "Delete DEAD MAN'S SWITCH" }).click();
  const confirm = page.getByRole("alertdialog", { name: "DELETE DEAD MAN'S SWITCH?" });
  await expect(confirm.getByRole("button", { name: /CANCEL/ })).toBeFocused();
  await confirm.getByRole("button", { name: "DELETE ROOM" }).click();
  await expect(oneShot).toHaveCount(0);
  await expect(card(page, "THE LONG DARK")).toBeVisible();
  // Its DELETE button is gone, so focus lands on NEW ROOM rather than nowhere.
  await expect(page.locator(".page-head").getByRole("button", { name: /NEW ROOM/ })).toBeFocused();

  // The same browser keeps its rooms on reload; Spanish switches in place.
  await page.reload();
  await expect(card(page, "THE LONG DARK")).toBeVisible();
  await page.getByRole("button", { name: "ES" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("REGISTRO DE NAVES");
  await expect(card(page, "THE LONG DARK")).toContainText("CAMPAÑA · NO CADUCA");
});

test("W-01: a failed load offers RETRY; too many new rooms shows a quiet countdown and keeps NEW ROOM off", async ({ page }) => {
  let fail = true;
  await page.route("**/api/rooms", async (route) => {
    if (route.request().method() === "POST") return route.fulfill({ status: 429, json: { code: "RATE_LIMITED", retryInMs: 600_000 } });
    return fail ? route.fulfill({ status: 500, json: {} }) : route.fulfill({ json: { rooms: [] } });
  });
  await page.goto("/warden");
  await expect(page.getByRole("alert")).toContainText("COULDN'T LOAD YOUR ROOMS");
  fail = false;
  await page.getByRole("button", { name: "RETRY" }).click();
  await expect(page.getByRole("heading", { name: "NO ROOMS YET" })).toBeVisible();

  await page.keyboard.press("n");
  await page.keyboard.type("ONE TOO MANY");
  await page.keyboard.press("Enter");
  // Only the title is the alert: the countdown ticks every second and must not be re-announced.
  await expect(page.getByRole("alert")).toHaveText("TOO MANY NEW ROOMS");
  await expect(page.locator(".notice--warning")).toContainText(/Try again in \d\d:\d\d\./);
  await expect(page.locator(".page-head").getByRole("button", { name: /NEW ROOM/ })).toBeDisabled();
});

test("W-01: past 20 rooms, NEW ROOM and IMPORT ROOM say why in place, and nothing is made (PRD #71)", async ({ page }) => {
  await page.goto("/warden");
  await expect(page.getByRole("heading", { name: "NO ROOMS YET" })).toBeVisible();
  // Four addresses, five rooms each: the per-address budget (15 per 30 min) stays out of it, even on a retry.
  const ids: string[] = [];
  for (let i = 0; i < 20; i++) {
    const res = await page.request.post("/api/rooms", { data: { name: `HULL ${i + 1}`, mode: "campaign" }, headers: { "x-forwarded-for": `10.0.52.${i % 4}` } });
    expect(res.status()).toBe(201);
    ids.push(((await res.json()) as { id: string }).id);
  }
  await page.goto(`/warden/room/${ids[0]}/room`);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "EXPORT ROOM" }).click();
  const file = await (await download).path();

  await page.goto("/warden");
  await expect(card(page, "HULL 20")).toBeVisible();
  await page.keyboard.press("n");
  await expect(page.getByRole("dialog", { name: "NEW ROOM" }).getByRole("textbox").first()).toBeFocused();
  await page.keyboard.type("HULL 21");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "NEW ROOM" }).getByRole("alert")).toHaveText("20 rooms is the most a Warden keeps. Delete one, then try again.");
  await page.keyboard.press("Escape");

  await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles(file);
  await expect(page.getByRole("alert")).toContainText("IMPORT FAILED · 20 rooms is the most a Warden keeps. Delete one, then try again.");
  await expect(page.locator(".room-card")).toHaveCount(20);
});

test("W-01: the mode picker and the menu work from the keyboard", async ({ page }) => {
  await page.goto("/warden");
  // N waits for the list: until it loads there is no NEW ROOM to open.
  await expect(page.locator(".page-head").getByRole("button", { name: /NEW ROOM/ })).toBeVisible();
  await page.keyboard.press("n");
  const modes = page.getByRole("radiogroup", { name: "MODE" });
  await modes.getByRole("radio", { name: /^ONE-SHOT/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(modes.getByRole("radio", { name: /^CAMPAIGN/ })).toHaveAttribute("aria-checked", "true");
  await expect(modes.getByRole("radio", { name: /^CAMPAIGN/ })).toBeFocused();
  await page.keyboard.press("Escape");

  const toggle = page.getByRole("button", { name: "Menu" });
  await toggle.click();
  await expect(page.getByRole("menuitem", { name: "VESSEL REGISTRY" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "SETTINGS" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(toggle).toBeFocused();
});

test("W-00: below 1280 px the console asks first; CONTINUE ANYWAY opens it for this tab", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/warden");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("WARDEN CONSOLE REQUIRES A DESK DISPLAY ≥ 1280 PX");
  await expect(page).toHaveTitle("WARDEN CONSOLE · 4TL45-9000");
  await expect(page.locator(".desk-gate__ruler")).toContainText("THIS WINDOW · 1024 PX");
  await expect(page.getByRole("link", { name: "BACK TO HOME" })).toHaveAttribute("href", "/");
  await page.getByRole("button", { name: "CONTINUE ANYWAY" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("VESSEL REGISTRY");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("VESSEL REGISTRY");
});

test("W-00 decides on entry: widening opens the console, narrowing an open console never hides it", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/warden");
  await expect(page.locator(".desk-gate__ruler")).toContainText("THIS WINDOW · 1024 PX");
  await page.setViewportSize({ width: 1300, height: 800 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("VESSEL REGISTRY");
  // A Warden snapping the window aside mid-session keeps the console (and, from W-02, the live connection).
  await page.setViewportSize({ width: 900, height: 800 });
  await settle(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("VESSEL REGISTRY");
});
