import { expect, test } from "@playwright/test";
import { connect, enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";

// CRW-11 · WARDEN OVERRIDE in W-04's editor, against the catalog pack (e2e/catalog-pack.mjs, invented names): what the
// Warden gives off the book is marked, a trait is written with its guidance, the player's file shows both, and a
// crewmate's sync carries none of it.

test.use({ baseURL: process.env.E2E_CATALOG_URL });

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.23.${++n}` });
  offsiteGuard(page, baseURL!);
});

test("CRW-11: WARDEN OVERRIDE marks a skill past its prerequisites, a stat and a trait; the player sees them, a crewmate never", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { code, roomId } = await enterRoom(page, context, baseURL!, "OVERRIDES");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/crew`);
  await page.locator(".roster-item").filter({ hasText: "DESHAWN OKAFOR" }).click();

  // On, what changes is the Warden's: a master skill with none of its chain, and a typed Combat.
  await page.getByRole("switch", { name: "WARDEN OVERRIDE" }).click();
  await expect(page.getByText("WARDEN OVERRIDE IS ON")).toBeVisible();
  await page.locator("#s-sk").getByRole("button", { name: /ADD/ }).click();
  await page.getByLabel("SKILL", { exact: true }).last().fill("Starship Design");
  await expect(page.locator('section[aria-labelledby="s-sk"] tbody tr').last()).toContainText("WARDEN OVERRIDE");
  await page.locator('[id="f-char.combat"]').fill("70");
  await expect(page.getByRole("button", { name: "Take the Warden override mark off COMBAT" })).toBeVisible();

  // A trait, written beside the guidance, with two uses a session.
  await page.locator("#s-trt").getByRole("button", { name: /ADD/ }).click();
  const dialog = page.getByRole("dialog", { name: "ADD TRAIT" });
  await expect(dialog.getByText("WRITING A TRAIT")).toBeVisible();
  await expect(dialog.getByLabel("NAME")).toBeFocused();
  await dialog.getByLabel("NAME").fill("Old debt");
  await dialog.getByLabel("USES PER SESSION").selectOption("2");
  await dialog.getByLabel("EFFECT · ONE RULE").fill("Once, reroll a Fear Save.");
  await dialog.getByLabel("COST OR DRAWBACK").fill("Owes the Company.");
  await dialog.getByRole("button", { name: "ADD TRAIT" }).click();
  await expect(dialog).toBeHidden();
  await page.getByLabel("Uses of Old debt spent this session").fill("1");
  await page.keyboard.press("Control+s");
  await expect(page.getByText(/LAST SAVED/)).toBeVisible();
  await expect(page.locator(".field__error")).toHaveCount(0);

  // The player's own file shows every mark and the trait with what is left of it.
  const phone = await context.newPage();
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto("/");
  await saveSeat(phone, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "OVERRIDES" });
  await phone.goto("/crew");
  const file = phone.locator(".crew-file");
  await expect(file.locator(".stat-tile").filter({ hasText: "COMBAT" })).toContainText("WARDEN OVERRIDE");
  await expect(file.locator(".skill-tag").filter({ hasText: "STARSHIP DESIGN" })).toContainText("WARDEN OVERRIDE");
  await expect(file.getByRole("heading", { name: "OLD DEBT" })).toBeVisible();
  await expect(file).toContainText("1 OF 2 LEFT THIS SESSION");
  await expect(file.locator(".stat-tile").filter({ hasText: "STRENGTH" })).not.toContainText("WARDEN OVERRIDE");

  // A crewmate's fresh sync holds the character's card and nothing of the Warden's marks.
  const mate = connect(baseURL!);
  let sync = "";
  mate.socket.on("state:full-sync", (s: never) => (sync = JSON.stringify(s)));
  expect(await mate.emit("room:join", { as: "player", code, displayName: "VASQUEZ" })).toEqual({ ok: true });
  await expect.poll(() => sync).toContain("DESHAWN OKAFOR");
  expect(sync).not.toMatch(/"override"|"overrides"|"traits"|Old debt|Owes the Company/);
  mate.socket.close();

  // The badge takes its mark off; the skill keeps its own.
  await page.getByRole("button", { name: "Take the Warden override mark off COMBAT" }).click();
  await page.keyboard.press("Control+s");
  await expect(page.getByText(/LAST SAVED/)).toBeVisible();
  await expect(file.locator(".skill-tag").filter({ hasText: "STARSHIP DESIGN" })).toContainText("WARDEN OVERRIDE");
  await expect(file.locator(".stat-tile").filter({ hasText: "COMBAT" })).toContainText("70");
  await expect(file.locator(".stat-tile").filter({ hasText: "COMBAT" })).not.toContainText("WARDEN OVERRIDE");
});
