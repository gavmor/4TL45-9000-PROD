import { expect, test, type Page } from "@playwright/test";
import { enterRoom, holdOutgoing, preRolled, seated, offsiteGuard, saveSeat } from "./console.js";

// C-03-edit against the built server (CRW-03): EDIT TRACKABLES saves only what changed, in one character:update; under
// SHEET LOCK a locked value refused goes back and the rest stays to save again; NO ANSWER offers CHECK THE SHEET.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.17.${++n}` });
  offsiteGuard(page, baseURL!);
});

const gun = { id: "w1", name: "Flare gun", damage: "1d10", woundType: "fire", antiArmor: false, shots: 2, capacity: 3, spareMags: 1, range: "close", notes: "" };
const items = [
  { id: "i1", name: "Medkit", qty: 1, notes: "", glyph: "", icon: "item.medkit" },
  { id: "i2", name: "Stimpak", qty: 2, notes: "", glyph: "", icon: null }
];

/** A seated Marine with a flare gun, two items and a condition; this browser holds that seat, the editor open. */
async function aboard(page: Page, context: Parameters<typeof enterRoom>[1], baseURL: string, name: string, before?: () => Promise<unknown>) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL, name);
  const patches: Record<string, unknown>[] = [];
  warden.socket.on("room:event", (e: { fact: { t: string; patch?: Record<string, unknown> } }) => {
    if (e.fact.t === "character:patched" && e.fact.patch) patches.push(e.fact.patch);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL, code, "MOTH", "DESHAWN OKAFOR");
  const sheet = { health: { current: 10, max: 10 }, weapons: [gun], inventory: items, conditions: [{ id: "c1", name: "Shaken", notes: "", source: "warden", effects: [] }], credits: 500 };
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: sheet })).toEqual({ ok: true });
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: name });
  await before?.();
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  patches.length = 0;
  await page.getByRole("button", { name: "EDIT TRACKABLES" }).click();
  const editor = page.getByRole("dialog", { name: "EDIT TRACKABLES" });
  await expect(editor.getByRole("heading", { name: "EDIT TRACKABLES" })).toBeFocused();
  return { warden, moth, patches, editor };
}

test("C-03-edit: every trackable, saved together, only what changed", async ({ page, context, baseURL }) => {
  const { warden, moth, patches, editor } = await aboard(page, context, baseURL!, "QUARTERMASTER");
  const save = editor.getByRole("button", { name: "SAVE" });
  await expect(save).toBeDisabled();

  await editor.getByRole("button", { name: "Less HEALTH" }).click();
  await editor.getByRole("button", { name: "Less HEALTH" }).click();
  await editor.getByRole("button", { name: "More STRESS", exact: true }).click();
  await editor.getByRole("button", { name: "Less Shots" }).click();
  await expect(editor.locator(".edit-row").filter({ hasText: "FLARE GUN · SHOTS" }).locator(".stepper__value")).toHaveText("1 / 3");
  await editor.getByRole("button", { name: "More Spare magazines" }).click();
  await editor.getByRole("button", { name: "More Medkit" }).click();
  await editor.getByRole("button", { name: "Remove Stimpak" }).click();
  await editor.getByLabel("New item").fill("Flare");
  await editor.getByRole("button", { name: "ADD" }).first().click();
  await editor.getByLabel("CREDITS").fill("1200");
  await editor.getByRole("button", { name: "Remove Shaken" }).click();
  await editor.locator(".chip-row").getByRole("button", { name: "ADD" }).click();
  await expect(editor.getByLabel("New condition")).toBeFocused();
  await editor.getByLabel("New condition").fill("Winded");
  await editor.getByLabel("New condition").press("Enter");
  await editor.getByLabel("PERSONAL NOTES").fill("Keep the case sealed.");
  // Changed rows say so: Health, Stress, shots, spare magazines, the Medkit, the new Flare.
  await expect(editor.locator(".edit-row--changed")).toHaveCount(6);

  await save.click();
  await expect(editor).toHaveCount(0);
  await expect(page.locator(".vital--health .vital__value")).toHaveText("8/10");
  expect(patches).toHaveLength(1);
  const p = patches[0] as { inventory: { name: string; qty: number }[]; conditions: { name: string }[] };
  expect(Object.keys(p).sort()).toEqual(["conditions", "credits", "health", "inventory", "notes", "stress", "weapons"]);
  expect(p).toMatchObject({ health: { current: 8, max: 10 }, stress: { current: 3, min: 2 }, weapons: [{ ...gun, shots: 1, spareMags: 2 }], credits: 1200, notes: "Keep the case sealed." });
  expect(p.inventory.map((x) => [x.name, x.qty])).toEqual([["Medkit", 2], ["Flare", 1]]);
  expect(p.conditions.map((x) => x.name)).toEqual(["Winded"]);
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-edit: SHEET LOCK turned on meanwhile refuses the save; the minimum goes back, the rest stays to save again", async ({ page, context, baseURL }) => {
  const { warden, moth, patches, editor } = await aboard(page, context, baseURL!, "LOCKDOWN");
  // Unlocked, the Stress minimum is the player's to change.
  await editor.getByRole("button", { name: "Less STRESS MINIMUM" }).click();
  await editor.getByRole("button", { name: "Less HEALTH" }).click();
  expect(await warden.emit("room:settings", { sheetLock: true })).toEqual({ ok: true });
  await expect(editor).toContainText("/ 10 · MAX LOCKED");

  await editor.getByRole("button", { name: "SAVE" }).click();
  const revert = editor.locator(".edit-row--revert");
  await expect(revert).toContainText("LOCKED");
  await expect(revert).toContainText("It goes back to 2. Your other changes are still here: save again.");
  await expect(revert.locator("s")).toHaveText("1");
  expect(patches).toHaveLength(0);

  // Saved again: Health, and the minimum as the sheet has it.
  await editor.getByRole("button", { name: "SAVE" }).click();
  await expect(editor).toHaveCount(0);
  expect(patches).toEqual([{ health: { current: 9, max: 10 } }]);
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-edit: what the Warden changed meanwhile stays: a hit, a raised Stress and minimum, a new condition survive the player's SAVE", async ({ page, context, baseURL }) => {
  const { warden, moth, patches, editor } = await aboard(page, context, baseURL!, "CROSSTALK");
  await editor.getByRole("button", { name: "Less HEALTH", exact: true }).click();
  await editor.getByRole("button", { name: "More STRESS", exact: true }).click();
  await editor.getByRole("button", { name: "Remove Shaken" }).click();
  // Meanwhile a hit takes 4 Health, a panic's effects raise Stress and its minimum, and a wound adds a condition.
  const conditions = [{ id: "c1", name: "Shaken", notes: "", source: "warden", effects: [] }, { id: "c2", name: "Broken arm", notes: "", source: "wound", effects: [] }];
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { health: { current: 6, max: 10 }, stress: { current: 4, min: 3 }, conditions } })).toEqual({ ok: true });
  const stress = page.locator(".vitals .vital").filter({ hasText: "STRESS" });
  await expect(stress.locator(".vital__value > span")).toHaveText("4");
  await expect.poll(() => patches.length).toBe(1);
  patches.length = 0;

  // SAVE: both sides' changes stand: the hit and the player's −1 Health, the Warden's +2 Stress and the player's +1, over
  // the Warden's minimum (deep review R-010); the condition the player removed goes, the new one stays.
  await editor.getByRole("button", { name: "SAVE" }).click();
  await expect(editor).toHaveCount(0);
  await expect.poll(() => patches.length).toBe(1);
  const p = patches[0] as { health: unknown; stress: unknown; conditions: { name: string }[] };
  expect(p.health).toEqual({ current: 5, max: 10 });
  expect(p.stress).toEqual({ current: 5, min: 3 });
  expect(p.conditions.map((x) => x.name)).toEqual(["Broken arm"]);
  await expect(stress.locator(".vital__value")).toHaveText("5 MIN 3");
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-edit: NO ANSWER, then CHECK THE SHEET shows what the server has", async ({ page, context, baseURL }) => {
  let hold!: Awaited<ReturnType<typeof holdOutgoing>>;
  const { warden, moth, patches, editor } = await aboard(page, context, baseURL!, "STATIC", async () => (hold = await holdOutgoing(page, "character:update")));
  await hold.ready();
  await editor.getByRole("button", { name: "Less HEALTH" }).click();
  await editor.getByRole("button", { name: "SAVE" }).click();
  await expect(editor.locator(".no-answer")).toContainText("NO ANSWER", { timeout: 15_000 });
  // It did land, late.
  hold.release();
  await expect.poll(() => patches.length).toBe(1);
  await editor.getByRole("button", { name: "CHECK THE SHEET" }).click();
  await expect(editor.locator(".no-answer")).toHaveCount(0);
  await expect(editor.locator(".edit-row").filter({ hasText: "HEALTH" }).first().locator(".stepper__value")).toHaveText("9");
  await expect(editor.locator(".edit-row--changed")).toHaveCount(0);
  await expect(editor.getByRole("button", { name: "SAVE" })).toBeDisabled();
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-edit: another character taking the seat closes the open editor; the last one's edits never reach it (external review F-01)", async ({ page, context, baseURL }) => {
  const { warden, moth, editor } = await aboard(page, context, baseURL!, "SECOND HAND");
  await editor.getByRole("button", { name: "Less HEALTH" }).click();
  // The Warden retires the character and seats a pre-rolled one in its place.
  expect(await warden.emit("character:status", { characterId: moth.characterId, status: "retired" })).toEqual({ ok: true });
  const next = await preRolled(warden, "TOMÁS BRANDT");
  expect(await warden.emit("character:assign", { characterId: next, seatId: moth.seen.seatId })).toEqual({ ok: true });
  await expect(page.locator(".crew-id__name")).toHaveText("TOMÁS BRANDT");
  await expect(editor).toHaveCount(0);
  // Opened again, it starts from the new character's sheet.
  await page.getByRole("button", { name: "EDIT TRACKABLES" }).click();
  await expect(editor.getByRole("heading", { name: "EDIT TRACKABLES" })).toBeFocused();
  await expect(editor.locator(".edit-row--changed")).toHaveCount(0);
  await expect(editor.getByRole("button", { name: "SAVE" })).toBeDisabled();
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-edit: a CHECK THE SHEET that gets no answer keeps the edits and NO ANSWER (external review F-05)", async ({ page, context, baseURL }) => {
  test.setTimeout(60_000);
  let hold!: Awaited<ReturnType<typeof holdOutgoing>>;
  const { warden, moth, patches, editor } = await aboard(page, context, baseURL!, "DEAD AIR", async () => (hold = await holdOutgoing(page, "(?:character:update|state:resync)")));
  await hold.ready();
  const health = editor.locator(".edit-row").filter({ hasText: "HEALTH" }).first().locator(".stepper__value");
  await editor.getByRole("button", { name: "Less HEALTH" }).click();
  await editor.getByRole("button", { name: "SAVE" }).click();
  await expect(editor.locator(".no-answer")).toContainText("NO ANSWER", { timeout: 15_000 });
  // The check is held too: once it times out (10 s), the editor must still show the player's 9 and NO ANSWER.
  await editor.getByRole("button", { name: "CHECK THE SHEET" }).click();
  await expect.poll(() => hold.count()).toBe(2);
  await page.waitForTimeout(11_000);
  await expect(editor.locator(".no-answer")).toContainText("NO ANSWER");
  await expect(health).toHaveText("9");
  // Both land late; a check that is answered brings the server's sheet in.
  hold.release();
  await expect.poll(() => patches.length).toBe(1);
  await editor.getByRole("button", { name: "CHECK THE SHEET" }).click();
  await expect(editor.locator(".no-answer")).toHaveCount(0);
  await expect(health).toHaveText("9");
  await expect(editor.getByRole("button", { name: "SAVE" })).toBeDisabled();
  for (const x of [warden, moth]) x.socket.close();
});
