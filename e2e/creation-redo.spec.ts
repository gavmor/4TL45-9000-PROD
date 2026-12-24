import { expect, test, type Page } from "@playwright/test";
import { type Roll, connect, enterRoom, offsiteGuard, saveSeat } from "./console.js";

// Issue #7 (PRD #77): a creation step thrown again, and creation from zero. A player's one re-roll is at once; their
// START OVER waits for the Warden's CONFIRM in OPS. The Warden's wizard re-rolls and restarts directly.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.77.${++n}` });
  offsiteGuard(page, baseURL!);
});

const step = (page: Page, k: number) => expect(page.locator(".step-title")).toContainText(`STEP ${k} OF 9`);
const strengthRolls = (rolls: Roll[]) => rolls.filter((r) => (r as Roll & { key: string }).key === "strength").length;

test("C-02: one re-roll, asked first and at once; START OVER waits for the Warden's CONFIRM in OPS", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "SECOND CHANCE");
  await page.setViewportSize({ width: 390, height: 844 });
  const me = connect(baseURL!);
  expect(await me.emit("room:join", { as: "player", code, displayName: "WREN" })).toEqual({ ok: true });
  await expect.poll(() => me.seen.resumeToken).toBeTruthy();
  await saveSeat(page, { code, resumeToken: me.seen.resumeToken, callsign: "WREN", roomName: "SECOND CHANCE" });
  me.socket.close();
  await page.goto("/crew/character");
  await page.getByRole("button", { name: "CREATE A CHARACTER" }).click();
  await step(page, 1);
  await page.getByRole("button", { name: "ROLL STATS" }).click();
  await expect(page.getByText("ROLLED IN THE OPEN")).toBeVisible();

  // The one re-roll asks first; KEEP keeps it.
  const reroll = page.getByRole("button", { name: "RE-ROLL · YOUR ONE" });
  await reroll.click();
  await page.getByRole("button", { name: "KEEP" }).click();
  await reroll.click();
  await expect(page.getByRole("alert")).toContainText("Use your one re-roll on STATS?");
  await page.getByRole("button", { name: "RE-ROLL NOW" }).click();
  await expect(page.getByText("Your one re-roll is used.")).toBeVisible();
  await expect(page.getByRole("button", { name: /RE-ROLL/ })).toHaveCount(0);
  // Thrown again in the open: the table saw both.
  await expect.poll(() => strengthRolls(warden.seen.rolls)).toBe(2);

  // START OVER: asked, then waiting for the Warden; nothing changes meanwhile.
  await page.getByRole("button", { name: "START OVER" }).click();
  await page.getByRole("button", { name: "ASK THE WARDEN" }).click();
  await expect(page.getByText("RESTART REQUESTED · the Warden decides")).toBeVisible();
  await expect(page.locator(".dice-line__value").first()).toHaveText(/^\d+$/);

  // OPS: the request in PROMPTS, no ADJUST; CONFIRM.
  const desk = await context.newPage();
  offsiteGuard(desk, baseURL!);
  await desk.setViewportSize({ width: 1440, height: 900 });
  await desk.goto(`/warden/room/${roomId}/ops`);
  const prompt = desk.locator(".prompt").filter({ hasText: "RESTART REQUESTED" });
  await expect(prompt).toContainText("Start over from step 1");
  await expect(prompt.getByRole("button", { name: /ADJUST/ })).toHaveCount(0);
  await prompt.getByRole("button", { name: /CONFIRM/ }).click();
  await expect(prompt).toHaveCount(0);

  // The phone is back at step 1, its old dice gone; the re-roll stays spent.
  await step(page, 1);
  await expect(page.locator(".dice-line__value")).toHaveText(["—", "—", "—", "—"]);
  await expect(page.locator(".dice-line__dice").first()).toHaveText("2D10+25");
  await expect(page.getByText("RESTART REQUESTED")).toHaveCount(0);
  await page.getByRole("button", { name: "ROLL STATS" }).click();
  await expect(page.getByText("Your one re-roll is used.")).toBeVisible();
  warden.socket.close();
});

test("W-04 wizard: the Warden re-rolls a step as often as they like, and RESTART asks first", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "DO OVER");
  await page.goto(`/warden/room/${roomId}/crew`);
  await expect(page.getByText("NO CHARACTERS YET")).toBeVisible();
  await page.keyboard.press("n");
  const wizard = page.getByRole("dialog", { name: "NEW CHARACTER" });
  await expect(wizard.getByText("STEP 1 / 9")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(wizard.locator(".roll-line__total")).toHaveCount(4);

  // Once thrown, the step's button throws it again, twice over.
  for (const k of [2, 3]) {
    await wizard.getByRole("button", { name: "RE-ROLL" }).click();
    await expect.poll(() => strengthRolls(warden.seen.rolls)).toBe(k);
  }
  await expect(wizard.locator(".roll-line__total")).toHaveCount(4);

  // RESTART asks first; KEEP keeps the sheet.
  await wizard.getByRole("button", { name: "RESTART" }).click();
  await expect(wizard.getByRole("alert")).toContainText("over from step 1?");
  await wizard.getByRole("button", { name: "KEEP" }).click();
  await expect(wizard.locator(".roll-line__total")).toHaveCount(4);
  await wizard.getByRole("button", { name: "RESTART" }).click();
  await wizard.getByRole("button", { name: "RESTART FROM STEP 1" }).click();
  await expect(wizard.getByText("STEP 1 / 9")).toBeVisible();
  await expect(wizard.locator(".roll-line__total")).toHaveCount(0);
  await expect(wizard.getByRole("button", { name: "ROLL STATS" })).toBeVisible();
  warden.socket.close();
});
