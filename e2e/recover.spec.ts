import { expect, test } from "@playwright/test";
import { enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";

// C-03-recover against the built server (DMG-06): the player's own RECOVER, Health by an amount or to full, a Wound
// off, the bleeding stopped; what there is nothing to do for says why. The Warden's socket stages the sheet.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.16.${++n}` });
  offsiteGuard(page, baseURL!);
});

test("C-03-recover: Health by an amount, a Wound off, the bleeding stopped; nothing to do says why", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL!, "SICKBAY");
  const recovered: { kind: string; amount: number }[] = [];
  warden.socket.on("room:event", (e: { fact: { t: string; kind: string; amount: number } }) => {
    if (e.fact.t === "recovery:applied") recovered.push({ kind: e.fact.kind, amount: e.fact.amount });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { health: { current: 5, max: 10 }, wounds: { current: 1, max: 3 } } })).toEqual({ ok: true });
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "SICKBAY" });
  await page.goto("/crew");
  const vitals = page.locator(".vitals");
  await expect(vitals.locator(".vital--health .vital__value")).toHaveText("5/10");

  const recover = page.getByRole("button", { name: "RECOVER" });
  await recover.click();
  const panel = page.getByRole("dialog", { name: "RECOVER · DESHAWN OKAFOR" });
  await expect(panel.getByRole("heading")).toBeFocused();
  // Health is picked first, to full; two steps down make it +3.
  await expect(panel.getByRole("radio", { name: /RESTORE HEALTH/ })).toBeChecked();
  await expect(panel.getByRole("button", { name: "TO FULL" })).toHaveAttribute("aria-pressed", "true");
  await panel.getByRole("button", { name: "Less" }).click();
  await panel.getByRole("button", { name: "Less" }).click();
  await expect(panel).toContainText("→ HEALTH 8 / 10");
  await expect(panel.getByRole("radio", { name: /STOP THE BLEEDING/ })).toBeDisabled();
  await expect(panel).toContainText("Not bleeding, so there's nothing to stop.");
  await panel.getByRole("button", { name: "CONFIRM · +3 HEALTH" }).click();
  await expect(panel).toHaveCount(0);
  await expect(vitals.locator(".vital--health .vital__value")).toHaveText("8/10");
  await expect(recover).toBeFocused();

  // A Wound off.
  await recover.click();
  await panel.getByRole("radio", { name: /REMOVE A WOUND/ }).check();
  await panel.getByRole("button", { name: "CONFIRM · −1 WOUND" }).click();
  await expect(vitals.getByRole("img", { name: "Wounds 0 of 3" })).toBeVisible();

  // The bleeding stopped; then the Wound has nothing left to take, and says so.
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { bleeding: 2 } })).toEqual({ ok: true });
  await expect(vitals.locator(".vital--bleeding")).toBeVisible();
  await recover.click();
  await expect(panel.getByRole("radio", { name: /REMOVE A WOUND/ })).toBeDisabled();
  await expect(panel).toContainText("No wounds, so there's nothing to remove.");
  await panel.getByRole("radio", { name: /STOP THE BLEEDING/ }).check();
  await panel.getByRole("button", { name: "CONFIRM · STOP THE BLEEDING" }).click();
  await expect(vitals.locator(".vital--bleeding")).toHaveCount(0);
  expect(recovered).toEqual([{ kind: "health", amount: 3 }, { kind: "wound", amount: 1 }, { kind: "bleeding", amount: 2 }]);

  // Escape closes it without a word to the server.
  await recover.click();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  expect(recovered).toHaveLength(3);
  for (const x of [warden, moth]) x.socket.close();
});
