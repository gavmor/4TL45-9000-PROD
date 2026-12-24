import { expect, test } from "@playwright/test";
import { enterRoom, holdOutgoing, seated, offsiteGuard, saveSeat } from "./console.js";

// C-03-damage against the built server (DMG-01): APPLY DAMAGE TO MYSELF, only while the Warden allows it. A formula is
// rolled by the server (roll:damage) before the preview; the breakdown is the engine's; CONFIRM applies that amount.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.18.${++n}` });
  offsiteGuard(page, baseURL!);
});

test("C-03-damage: only when allowed; a formula rolled by the server, previewed, then applied as rolled", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL!, "SELF HARM");
  const hits: { amount: number; woundType: string; stoppedBy: string | null }[] = [];
  warden.socket.on("room:event", (e: { fact: { t: string; amount: number; woundType: string; stoppedBy: string | null } }) => {
    if (e.fact.t === "damage:applied") hits.push({ amount: e.fact.amount, woundType: e.fact.woundType, stoppedBy: e.fact.stoppedBy });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { health: { current: 20, max: 20 }, wounds: { current: 0, max: 3 } } })).toEqual({ ok: true });
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "SELF HARM" });
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  const button = page.getByRole("button", { name: "APPLY DAMAGE TO MYSELF" });
  await expect(page.getByRole("button", { name: "RECOVER" })).toBeVisible();
  await expect(button).toHaveCount(0);

  expect(await warden.emit("room:settings", { selfDamage: true })).toEqual({ ok: true });
  await button.click();
  const panel = page.getByRole("dialog", { name: "APPLY DAMAGE TO MYSELF" });
  const amount = panel.getByLabel("AMOUNT OR FORMULA");
  await expect(amount).toBeFocused();
  await amount.fill("lots");
  await expect(panel).toContainText("A number, or dice such as 2d10.");
  await expect(panel.getByRole("button", { name: "ROLL AND PREVIEW" })).toBeDisabled();

  // 2d6, gore: the server rolls, the preview follows that total, CONFIRM applies it.
  await amount.fill("2d6");
  await panel.getByRole("button", { name: "GORE" }).click();
  const before = warden.seen.rolls.length;
  await panel.getByRole("button", { name: "ROLL AND PREVIEW" }).click();
  await expect.poll(() => warden.seen.rolls.length).toBe(before + 1);
  const roll = warden.seen.rolls.at(-1)!;
  await expect(panel.locator(".breakdown > div").first()).toHaveText(`2D6 ROLLED · ${roll.dice.join(" + ")}${roll.total}`);
  await expect(amount).toBeDisabled();
  await panel.getByRole("button", { name: `CONFIRM · ${roll.total} DAMAGE` }).click();
  await expect(panel).toHaveCount(0);
  expect(hits).toEqual([{ amount: roll.total, woundType: "gore", stoppedBy: null }]);
  await expect(page.locator(".vital--health .vital__value")).toHaveText(`${20 - roll.total}/20`);

  // A number previews at once, without a roll; armor it doesn't reach stops it, as the engine says.
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { armor: { name: "Vest", ap: 3, dr: 0, destroyed: false } } })).toEqual({ ok: true });
  await button.click();
  await amount.fill("2");
  await expect(panel.locator(".breakdown .is-total")).toContainText("STOPPED");
  await panel.getByRole("button", { name: "CONFIRM · 2 DAMAGE" }).click();
  await expect(panel).toHaveCount(0);
  expect(hits.at(-1)).toEqual({ amount: 2, woundType: "blunt", stoppedBy: "armor" });
  expect(warden.seen.rolls.length).toBe(before + 1);

  // Turned off while it is open: it closes, and the button goes. Back on, the button returns and the panel stays shut
  // until it is asked for.
  await button.click();
  await expect(panel).toBeVisible();
  expect(await warden.emit("room:settings", { selfDamage: false })).toEqual({ ok: true });
  await expect(panel).toHaveCount(0);
  await expect(button).toHaveCount(0);
  expect(await warden.emit("room:settings", { selfDamage: true })).toEqual({ ok: true });
  await expect(button).toBeVisible();
  await expect(panel).toHaveCount(0);
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-damage: the amount can't change while its roll is on the way (external review F-06)", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL!, "LAG SPIKE");
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  expect(await warden.emit("room:settings", { selfDamage: true })).toEqual({ ok: true });
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "LAG SPIKE" });
  const hold = await holdOutgoing(page, "roll:damage");
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  await hold.ready();
  await page.getByRole("button", { name: "APPLY DAMAGE TO MYSELF" }).click();
  const panel = page.getByRole("dialog", { name: "APPLY DAMAGE TO MYSELF" });
  const amount = panel.getByLabel("AMOUNT OR FORMULA");
  await amount.fill("1d10");
  await panel.getByRole("button", { name: "ROLL AND PREVIEW" }).click();
  await expect.poll(() => hold.count()).toBe(1);
  // On its way: the field holds the formula being rolled.
  await expect(amount).toBeDisabled();
  await expect(amount).toHaveValue("1d10");
  const before = warden.seen.rolls.length;
  hold.release();
  await expect.poll(() => warden.seen.rolls.length).toBe(before + 1);
  const roll = warden.seen.rolls.at(-1)!;
  await expect(panel.locator(".breakdown > div").first()).toHaveText(`1D10 ROLLED · ${roll.dice.join(" + ")}${roll.total}`);
  await expect(panel.getByRole("button", { name: `CONFIRM · ${roll.total} DAMAGE` })).toBeVisible();
  for (const x of [warden, moth]) x.socket.close();
});
