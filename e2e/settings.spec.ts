import { expect, test } from "@playwright/test";
import { enterRoom, offsiteGuard } from "./console.js";

// W-10 · SETTINGS against the built server: this browser's display, language and audio, and the shortcut sheet.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.6.${++n}` });
  offsiteGuard(page, baseURL!);
});

test("W-10: , opens settings; display, language and audio stay in this browser, on every page", async ({ page }) => {
  await page.goto("/warden");
  await expect(page.locator(".page-head").getByRole("button", { name: /NEW ROOM/ })).toBeVisible();
  await page.keyboard.press(",");
  await expect(page).toHaveURL(/\/warden\/settings$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("SETTINGS");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-fx", "full");

  await page.getByRole("switch", { name: "REDUCE FX" }).click();
  await page.getByRole("switch", { name: "HIGH CONTRAST" }).click();
  await page.getByRole("group", { name: "TEXT SIZE" }).getByRole("button", { name: "3" }).click();
  await page.getByLabel("VOLUME").fill("35");
  await page.getByRole("switch", { name: "MUTE" }).click();
  await expect(html).toHaveAttribute("data-fx", "reduced");
  await expect(html).toHaveAttribute("data-contrast", "high");
  await expect(html).toHaveAttribute("data-text", "3");

  // After a reload, and on a public page too.
  await page.reload();
  await expect(page.getByRole("switch", { name: "REDUCE FX" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("switch", { name: "MUTE" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByLabel("VOLUME")).toHaveValue("35");
  await expect(page.getByRole("group", { name: "TEXT SIZE" }).getByRole("button", { name: "3" })).toHaveAttribute("aria-pressed", "true");
  await page.goto("/");
  await expect(html).toHaveAttribute("data-contrast", "high");
  await expect(html).toHaveAttribute("data-text", "3");

  // The console's language, from the page.
  await page.goto("/warden/settings");
  await page.getByRole("group", { name: "TEXT SIZE" }).getByRole("button", { name: "1" }).click();
  await page.locator(".toggle-row").getByRole("button", { name: "ES", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("AJUSTES");
  await expect(page.getByRole("switch", { name: "ALTO CONTRASTE" })).toHaveAttribute("aria-checked", "true");
});

test("W-10: ? inside a room lands on the shortcut sheet, with Shift ↵ for the top prompt", async ({ page, context, baseURL }) => {
  await enterRoom(page, context, baseURL!, "SHORTCUTS");
  await page.keyboard.press("?");
  await expect(page).toHaveURL(/\/warden\/settings#shortcuts$/);
  const sheet = page.locator("#shortcuts");
  await expect(sheet.getByRole("heading", { name: /KEYBOARD SHORTCUTS/ })).toBeInViewport();
  await expect(sheet.getByRole("row", { name: /Confirm the top prompt/ }).locator("kbd")).toHaveText(["Shift", "↵"]);
  // No review tags in the product.
  await expect(sheet.getByText(/PROPOSED|BRIEF/)).toHaveCount(0);
});

test.describe("with the system asking for reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("W-10: REDUCE FX shows on, and can't be turned off here", async ({ page }) => {
    await page.goto("/warden/settings");
    const fx = page.getByRole("switch", { name: "REDUCE FX" });
    await expect(fx).toHaveAttribute("aria-checked", "true");
    await expect(fx).toBeDisabled();
  });
});

test("W-10 DELETE ACCOUNT: the email typed back, then the account and every room go, and Home opens signed out (PRD #72)", async ({ page }) => {
  await page.goto("/signin/confirm?token=e2e-delete-account");
  await page.getByRole("button", { name: "CONFIRM SIGN-IN" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("SIGNED IN");
  expect((await page.request.post("/api/rooms", { data: { name: "LAST LIGHT", mode: "campaign" } })).status()).toBe(201);

  await page.goto("/warden/settings");
  const row = page.locator(".toggle-row").filter({ hasText: "gone@example.com" });
  await expect(row).toContainText("gone@example.com and every room it holds (1), with their logs, maps and sounds, for good. Every browser signs out.");
  await row.getByRole("button", { name: "DELETE ACCOUNT" }).click();
  const dialog = page.getByRole("alertdialog", { name: "DELETE THIS ACCOUNT?" });
  await expect(dialog.getByRole("button", { name: /CANCEL/ })).toBeFocused();
  await expect(dialog).toContainText("Every room goes (1), live ones too");
  const go = dialog.getByRole("button", { name: "DELETE ACCOUNT" });
  await expect(go).toBeDisabled();
  await dialog.getByLabel("TYPE gone@example.com TO CONFIRM").fill("gone@example");
  await expect(go).toBeDisabled();
  await dialog.getByLabel("TYPE gone@example.com TO CONFIRM").fill(" GONE@example.com");
  await go.click();

  await page.waitForURL((url) => url.pathname === "/");
  expect(await (await page.request.get("/api/auth/me?peek=1")).json()).toEqual({ warden: null });
});

test("W-10 DELETE ALL MY ROOMS: a Warden who never signed in has no email to type, and starts afresh (PRD #72)", async ({ page }) => {
  await page.goto("/warden");
  await expect(page.getByRole("heading", { name: "NO ROOMS YET" })).toBeVisible();
  for (const name of ["ONE", "TWO"]) expect((await page.request.post("/api/rooms", { data: { name, mode: "oneshot" } })).status()).toBe(201);
  await page.goto("/warden/settings");
  await expect(page.locator(".toggle-row").filter({ hasText: "DELETE ALL MY ROOMS" })).toContainText("Every room this browser holds (2)");
  await page.getByRole("button", { name: "DELETE ALL MY ROOMS" }).click();
  const dialog = page.getByRole("alertdialog", { name: "DELETE ALL YOUR ROOMS?" });
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await dialog.getByRole("button", { name: "DELETE ALL MY ROOMS" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await page.goto("/warden");
  await expect(page.getByRole("heading", { name: "NO ROOMS YET" })).toBeVisible();
});
