import { expect, test, type Page } from "@playwright/test";
import { enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";

// C-03-wound against the built server (DMG-03): each wound the server rolls takes the hit player's screen, with its d10
// on the damage type's column; nobody else's. The Warden's socket stages the table.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.13.${++n}` });
  offsiteGuard(page, baseURL!);
});

/** A room with a seated Marine (Health 10, Wounds 0 / 3); this browser holds that seat, on the terminal. The Warden's wound prompts are listed. */
async function aboard(page: Page, context: Parameters<typeof enterRoom>[1], baseURL: string, name: string, book = true) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL, name);
  // PRD #91: these rooms play THE BOOK, so the Warden reads each entry and the terminal fills in nothing; `book`
  // false keeps a pack's own tables (the catalog server's invented ones).
  if (book) expect(await warden.emit("room:settings", { bookTables: true })).toEqual({ ok: true });
  const prompts: { id: string; characterId: string }[] = [];
  warden.socket.on("room:event", (e: { fact: { t: string; prompt?: { id: string; kind: string; characterId: string } } }) => {
    if (e.fact.t === "prompt:raised" && e.fact.prompt?.kind === "woundEffects") prompts.push(e.fact.prompt);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL, code, "MOTH", "DESHAWN OKAFOR");
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { health: { current: 10, max: 10 }, wounds: { current: 0, max: 3 } } })).toEqual({ ok: true });
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: name });
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  return { warden, moth, code, prompts };
}

test("C-03-wound: a wound takes the hit player's screen with its d10 and the vitals; its effects' dice never do", async ({ page, context, baseURL }) => {
  const { warden, moth, prompts } = await aboard(page, context, baseURL!, "SLAUGHTERHOUSE");

  // 12 against Health 10: a wound, and Health starts again from 10 less the 2 that carried over.
  const ack = await warden.emit("damage:apply", { characterIds: [moth.characterId], amount: 12, woundType: "gunshot" });
  expect(ack).toMatchObject({ ok: true });
  const d10 = warden.seen.rolls.find((r) => r.id === ack.id)!.total;
  const takeover = page.getByRole("dialog", { name: `GUNSHOT · D10 · ${d10}`, exact: true });
  await expect(takeover.locator(".alarm-screen__kicker")).toHaveText("WOUND");
  await expect(takeover.getByRole("heading")).toBeFocused();
  await expect(takeover.locator(".alarm-screen__sub")).toHaveText("WOUNDS 1 / 3 · HEALTH 8 / 10");
  // THE BOOK: the phone points to the book's page for the entry.
  await expect(takeover.locator(".pack-slot")).toHaveText(`GUNSHOT WOUND ${d10}Read entry ${d10} in the book: Player's Survival Guide v1.2, p. 29.`);
  await expect(takeover.locator(".vital--bleeding")).toHaveCount(0);
  // Not yet read: a reload brings it back.
  await page.reload();
  await expect(takeover.locator(".pack-slot")).toContainText("GUNSHOT WOUND");

  await takeover.getByRole("button", { name: "UNDERSTOOD" }).click();
  await expect(takeover).toBeHidden();
  // Its effects as the Warden confirms them (ADJUST: bleeding 1d5) log their die as a wound roll too: a LOG line, never
  // a second takeover. The bleeding on the strip shows the page has caught up.
  await expect.poll(() => prompts.length).toBe(1);
  expect(await warden.emit("prompt:resolve", { promptId: prompts[0]!.id, action: "confirm", effects: [{ type: "bleeding", amount: "1d5" }] })).toMatchObject({ ok: true });
  expect(warden.seen.rolls.at(-1)).toMatchObject({ kind: "wound", label: "effect" });
  await expect(page.locator(".vitals .vital--bleeding")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // A past wound never takes the screen again, not even after a reload.
  await page.reload();
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-wound: two wounds wait their turn, the bleeding shows, Escape dismisses, and a crewmate's wound stays off this screen", async ({ page, context, baseURL }) => {
  const { warden, moth, code } = await aboard(page, context, baseURL!, "BURN WARD");
  const brandt = await seated(baseURL!, code, "DRAYMAN", "TOMÁS BRANDT", "teamster");
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { bleeding: 2 } })).toEqual({ ok: true });

  // The crewmate's wound lands first; then two wounds straight to this character's sheet, one d10 each.
  expect(await warden.emit("damage:apply", { characterIds: [brandt.characterId], amount: 1, woundType: "gunshot", mode: "wounds" })).toMatchObject({ ok: true });
  const ack = await warden.emit("damage:apply", { characterIds: [moth.characterId], amount: 2, woundType: "fire", mode: "wounds" });
  expect(ack).toMatchObject({ ok: true });
  const first = warden.seen.rolls.findIndex((r) => r.id === ack.id);
  const [a, b] = warden.seen.rolls.slice(first, first + 2).map((r) => r.total);

  const takeover = page.getByRole("dialog");
  await expect(takeover).toHaveAccessibleName(`FIRE · D10 · ${a}`);
  await expect(takeover.locator(".alarm-screen__sub")).toHaveText("WOUNDS 2 / 3 · HEALTH 10 / 10");
  await expect(takeover.locator(".vital--bleeding")).toHaveText("BLEEDING 2 A ROUND");

  await page.keyboard.press("Escape");
  await expect(takeover).toHaveAccessibleName(`FIRE · D10 · ${b}`);
  await expect(takeover.getByRole("heading")).toBeFocused();
  await takeover.getByRole("button", { name: "UNDERSTOOD" }).click();
  await expect(takeover).toHaveCount(0);
  for (const x of [warden, moth, brandt]) x.socket.close();
});

test.describe("with a wound table", () => {
  // e2e/catalog-pack.mjs: one invented gunshot entry for every d10.
  test.use({ baseURL: process.env.E2E_CATALOG_URL });

  test("C-03-wound: a wound shows the pack entry's title and text", async ({ page, context, baseURL }) => {
    const { warden, moth } = await aboard(page, context, baseURL!, "GRAZE", false);
    const ack = await warden.emit("damage:apply", { characterIds: [moth.characterId], amount: 1, woundType: "gunshot", mode: "wounds" });
    const d10 = warden.seen.rolls.find((r) => r.id === ack.id)!.total;
    const slot = page.getByRole("dialog", { name: `GUNSHOT · D10 · ${d10}`, exact: true }).locator(".pack-slot");
    await expect(slot.locator(".pack-slot__title")).toHaveText(`GUNSHOT WOUND ${d10} · A CLEAN GRAZE`);
    await expect(slot).toContainText("It stings. The suit took most of it.");
    for (const x of [warden, moth]) x.socket.close();
  });
});
