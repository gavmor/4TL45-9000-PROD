import { expect, test, type Page } from "@playwright/test";
import { enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";

// C-03-no-signal against the built server (DMG-04): at max Wounds the death save is rolled hidden and the dying
// player's terminal goes to dead hardware; CHECK VITALS shows its d10; the Warden's outcome lifts it or makes the
// character dead, with the way to C-02. The Warden's socket stages the table.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.14.${++n}` });
  offsiteGuard(page, baseURL!);
});

/** A room with a seated Marine one wound from max (Wounds 1 / 2); this browser holds that seat, on the terminal. The Warden's death saves and their outcome prompts are listed. */
async function aboard(page: Page, context: Parameters<typeof enterRoom>[1], baseURL: string, name: string, book = true) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL, name);
  // PRD #91: these rooms play THE BOOK, so the Warden reads each entry and the terminal fills in nothing; `book`
  // false keeps a pack's own tables (the catalog server's invented ones).
  if (book) expect(await warden.emit("room:settings", { bookTables: true })).toEqual({ ok: true });
  const saves: number[] = [];
  const prompts: string[] = [];
  warden.socket.on("room:event", (e: { fact: { t: string; deathSave?: { result: number }; prompt?: { id: string; kind: string } } }) => {
    if (e.fact.t === "deathsave:rolled" && e.fact.deathSave) saves.push(e.fact.deathSave.result);
    if (e.fact.t === "prompt:raised" && e.fact.prompt?.kind === "deathSave") prompts.push(e.fact.prompt.id);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL, code, "MOTH", "DESHAWN OKAFOR");
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { wounds: { current: 1, max: 2 } } })).toEqual({ ok: true });
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: name });
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  // The last wound: its d10 takes the screen first, and NO SIGNAL waits until it is read (DYING on the strip comes
  // after the wound, so the page has caught up).
  expect(await warden.emit("damage:apply", { characterIds: [moth.characterId], amount: 1, woundType: "gore", mode: "wounds" })).toMatchObject({ ok: true });
  const wound = page.getByRole("dialog", { name: /^GORE · D10 · \d$/ });
  await expect(wound).toBeVisible();
  await expect(page.locator(".vitals .status-word")).toHaveText("DYING");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await wound.getByRole("button", { name: "UNDERSTOOD" }).click();
  return { warden, moth, code, saves, prompts };
}

test("C-03-no-signal: dying is dead hardware until CHECK VITALS shows the d10; dead points to C-02", async ({ page, context, baseURL }) => {
  const { warden, moth, code, saves, prompts } = await aboard(page, context, baseURL!, "FLATLINE");
  const signal = page.getByRole("dialog", { name: "VITALS: NO SIGNAL" });
  await expect(signal).toBeVisible();
  await expect(signal.getByRole("heading")).toBeFocused();
  await expect(signal.locator(".status-word")).toHaveText("DYING");
  await expect(signal).toContainText("Your death save is already rolled, hidden.");
  // The result is the Warden's until someone checks: nowhere on this screen.
  await expect(signal.locator(".die, .pack-slot")).toHaveCount(0);
  // READ THE LOG opens the LOG over it, the wound there; closing it leaves NO SIGNAL as it was.
  await signal.getByRole("button", { name: "READ THE LOG" }).click();
  const log = page.getByRole("dialog", { name: "LOG" });
  await expect(log.locator(".log-line").first()).toContainText("DESHAWN OKAFOR · DYING");
  await expect(log).toContainText("1 GORE · WOUND");
  await log.getByRole("button", { name: "Close" }).click();
  await expect(log).toHaveCount(0);
  await expect(signal.getByRole("button", { name: "READ THE LOG" })).toBeFocused();

  // A state, not an event: Escape doesn't close it, a reload brings it back.
  await page.keyboard.press("Escape");
  await expect(signal).toBeVisible();
  await page.reload();
  await expect(signal).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);

  // A crewmate checks: the d10 shows.
  const brandt = await seated(baseURL!, code, "DRAYMAN", "TOMÁS BRANDT", "teamster");
  expect(await brandt.emit("vitals:check", { characterId: moth.characterId })).toMatchObject({ ok: true });
  await expect(signal.locator(".label")).toHaveText("VITALS CHECKED · DEATH SAVE D10");
  await expect(signal.locator(".die")).toHaveText(String(saves.at(-1)));
  await expect(signal.locator(".pack-slot")).toHaveText(`DEATH SAVE ${saves.at(-1)}Read entry ${saves.at(-1)} in the book: Player's Survival Guide v1.2, p. 29.`);

  // The Warden's outcome: dead. The file goes grey, and the way on is C-02.
  await expect.poll(() => prompts.length).toBe(1);
  expect(await warden.emit("prompt:resolve", { promptId: prompts[0]!, action: "confirm", effects: [{ type: "status", value: "dead" }] })).toMatchObject({ ok: true });
  const dead = page.getByRole("dialog", { name: "DESHAWN OKAFOR IS DEAD" });
  await expect(dead.locator(".status-word")).toHaveText("DEAD");
  await expect(dead).toContainText("The file stays in the archive. You can stay at the table with another character.");
  await dead.getByRole("link", { name: "CREATE OR CLAIM A NEW CHARACTER" }).click();
  await expect(page).toHaveURL(/\/crew\/character$/);
  for (const x of [warden, moth, brandt]) x.socket.close();
});

test.describe("with a death table", () => {
  // e2e/catalog-pack.mjs: one invented entry for every d10.
  test.use({ baseURL: process.env.E2E_CATALOG_URL });

  test("C-03-no-signal: the d10 shows the pack entry; an outcome that keeps the character alive lifts the screen", async ({ page, context, baseURL }) => {
    const { warden, moth, saves, prompts } = await aboard(page, context, baseURL!, "PULSE", false);
    const signal = page.getByRole("dialog", { name: "VITALS: NO SIGNAL" });
    expect(await warden.emit("vitals:check", { characterId: moth.characterId })).toMatchObject({ ok: true });
    await expect(signal.locator(".pack-slot__title")).toHaveText(`DEATH SAVE ${saves.at(-1)} · A THREAD OF PULSE`);
    await expect(signal.locator(".pack-slot")).toContainText("The monitor finds a beat, faint and slow.");

    await expect.poll(() => prompts.length).toBe(1);
    expect(await warden.emit("prompt:resolve", { promptId: prompts[0]!, action: "confirm", effects: [{ type: "status", value: "unconscious" }] })).toMatchObject({ ok: true });
    await expect(page.locator(".vitals .status-word")).toHaveText("UNCONSCIOUS");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    for (const x of [warden, moth]) x.socket.close();
  });
});
