import { expect, test, type Browser, type Page } from "@playwright/test";
import { enterRoom, seated, type Roll, offsiteGuard, saveSeat } from "./console.js";

// M3's exit criteria (PRD §12.1), end to end on two screens: the Warden's console in one browser, the crew terminal on
// a phone-sized second one, both on the built server. Each link of these chains has its own spec; here they run in
// one go, the way the table will see them. The dice are the server's: the test rolls until the die it needs comes up.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.21.${++n}` });
  offsiteGuard(page, baseURL!);
});

type Seated = Awaited<ReturnType<typeof seated>>;

/** A live session with a seated Marine: the Warden on OPS here, the player's terminal in a second browser. */
async function table(page: Page, browser: Browser, context: Parameters<typeof enterRoom>[1], baseURL: string, name: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code, roomId } = await enterRoom(page, context, baseURL, name);
  // PRD #91: this room plays THE BOOK, so the Warden writes each table result's effects; the terminal fills in nothing.
  expect(await warden.emit("room:settings", { bookTables: true })).toEqual({ ok: true });
  // Creation in the book's order, every die the server's (the screens for it: character.spec.ts).
  const moth = await seated(baseURL, code, "MOTH", "DESHAWN OKAFOR");
  expect(await warden.emit("session:start")).toEqual({ ok: true });
  const phone = await browser.newContext({ baseURL, locale: "en-US", viewport: { width: 390, height: 844 }, extraHTTPHeaders: { "x-forwarded-for": `10.0.22.${n}` } });
  const crew = await phone.newPage();
  offsiteGuard(crew, baseURL);
  await crew.goto("/join");
  await saveSeat(crew, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: name });
  await crew.goto("/crew");
  await expect(crew.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/ops`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/OPS/);
  const done = async () => {
    for (const x of [warden, moth]) x.socket.close();
    await phone.close();
  };
  return { warden, moth, crew, done };
}

const stressOf = (crew: Page) => crew.locator(".vital").filter({ hasText: "STRESS" }).locator(".vital__value > span");

/**
 * Strength checks with [−] (the worse of two dice) until one is a critical failure. At Strength 10 every double but 00
 * fails, so each roll is one about one time in six: 45 rolls all miss about once in 5 000 runs.
 */
async function rollUntilCritFailure(warden: Seated | Awaited<ReturnType<typeof enterRoom>>["warden"], moth: Seated) {
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { stats: { strength: 10, speed: 10, intellect: 10, combat: 10 } } })).toEqual({ ok: true });
  for (let i = 0; i < 45; i++) {
    // Stress back to 2 now and then, so failures never overflow while we wait for the double.
    if (i % 10 === 0) expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { stress: { current: 2, min: 2 } } })).toEqual({ ok: true });
    const ack = await moth.emit("roll:check", { characterId: moth.characterId, kind: "stat", key: "strength", advantage: "dis" });
    expect(ack).toMatchObject({ ok: true });
    await expect.poll(() => moth.seen.rolls.some((r) => r.id === ack.id)).toBe(true);
    const roll = moth.seen.rolls.find((r) => r.id === ack.id)!;
    if (roll.outcome === "critFailure") return roll;
  }
  throw new Error("no critical failure in 45 rolls with [−] (odds about 1 in 5 000)");
}

test("M3 exit: creation → roll → critical failure → panic confirmed → its effects, on both screens", async ({ page, context, baseURL, browser }) => {
  const { warden, moth, crew, done } = await table(page, browser, context, baseURL!, "EXIT · PANIC");
  const crit: Roll = await rollUntilCritFailure(warden, moth);

  // The critical failure is on the Warden's feed and the player's LOG, and a panic check is due: the Warden's call.
  await expect(page.locator(".roll-feed")).toContainText("CRIT FAILURE");
  const due = page.locator(".prompt").filter({ hasText: "PANIC DUE" });
  await expect(due).toBeVisible();
  await crew.keyboard.press("F4");
  const lines = crew.locator("#program-log .log-line__text");
  await expect(lines.first()).toHaveText(`DESHAWN OKAFOR · STRENGTH [−] · CRIT FAILURE · ${crit.total} vs < ${crit.target} · +1 STRESS`);
  await expect(crew.getByRole("dialog", { name: "PANIC" })).toHaveCount(0);

  // At Stress 20 every d20 panics. CONFIRM · ROLL on the console: the server rolls, the player's screen is taken.
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { stress: { current: 20, min: 2 } } })).toEqual({ ok: true });
  await expect(stressOf(crew)).toHaveText("20");
  await due.getByRole("button", { name: /CONFIRM · ROLL/ }).click();
  await expect(due).toHaveCount(0);
  const takeover = crew.getByRole("dialog", { name: "PANIC", exact: true });
  await expect(takeover.locator(".verdict")).toHaveText(/^PANIC · ENTRY \d\d$/);
  await takeover.getByRole("button", { name: "UNDERSTOOD" }).click();
  await expect(takeover).toBeHidden();

  // The panic's effects: THE BOOK, so the Warden writes one (Stress +1) and confirms it; the
  // player's sheet shows it.
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { stress: { current: 10, min: 2 } } })).toEqual({ ok: true });
  await expect(stressOf(crew)).toHaveText("10");
  const result = page.locator(".prompt").filter({ hasText: "PANIC RESULT" });
  await result.getByRole("button", { name: /ADJUST/ }).click();
  await result.getByLabel("Add an effect").selectOption("stress");
  await result.getByRole("button", { name: /^ADD$/ }).click();
  await result.getByRole("button", { name: /^CONFIRM/ }).click();
  await expect(result).toHaveCount(0);
  await expect(stressOf(crew)).toHaveText("11");
  await done();
});

test("M3 exit: damage → wound → death save → CHECK VITALS reveals it, on both screens", async ({ page, context, baseURL, browser }) => {
  const { warden, moth, crew, done } = await table(page, browser, context, baseURL!, "EXIT · VITALS");
  const card = page.locator(".crew-card").filter({ hasText: "DESHAWN OKAFOR" });
  const health = Number((await card.locator(".vital").first().locator(".vital__value small").textContent())!.replace(/\D/g, ""));

  // APPLY DAMAGE on the console: one point past full Health is one wound; its d10 takes the player's screen.
  await card.focus();
  await page.keyboard.press("d");
  const drawer = page.getByRole("dialog", { name: "APPLY DAMAGE" });
  await drawer.getByLabel("DAMAGE", { exact: true }).fill(String(health + 1));
  await drawer.getByRole("radio", { name: "GUNSHOT" }).click();
  await page.keyboard.press("Control+Enter");
  await expect(drawer).toHaveCount(0);
  const wound = crew.getByRole("dialog", { name: /^GUNSHOT · D10 · \d+$/ });
  await expect(wound.locator(".alarm-screen__kicker")).toHaveText("WOUND");
  await expect(wound.locator(".alarm-screen__sub")).toContainText("WOUNDS 1 / 3");
  await wound.getByRole("button", { name: "UNDERSTOOD" }).click();
  await page.locator(".prompt").filter({ hasText: "WOUND" }).getByRole("button", { name: /^CONFIRM/ }).click();

  // Two more wounds reach the maximum: dying, and the death save is rolled hidden. The player reads each wound, then
  // the terminal goes to dead hardware with no die on it; the console shows only "?".
  expect(await warden.emit("damage:apply", { characterIds: [moth.characterId], amount: 2, woundType: "gore", mode: "wounds" })).toMatchObject({ ok: true });
  const signal = crew.getByRole("dialog", { name: "VITALS: NO SIGNAL" });
  for (let i = 0; i < 2; i++) {
    const next = crew.getByRole("dialog", { name: /^GORE · D10 · \d+$/ });
    await expect(next).toBeVisible();
    await next.getByRole("button", { name: "UNDERSTOOD" }).click();
  }
  await expect(signal.locator(".status-word")).toHaveText("DYING");
  await expect(signal.locator(".die, .pack-slot")).toHaveCount(0);
  await expect(card.locator(".unknown-die")).toHaveText("?");

  // CHECK VITALS (C) on the card: the d10 reaches the player's screen and the outcome waits in PROMPTS.
  await card.focus();
  await page.keyboard.press("c");
  await expect(signal.locator(".label")).toHaveText("VITALS CHECKED · DEATH SAVE D10");
  await expect(signal.locator(".die")).toHaveText(/^\d+$/);
  await expect(page.locator(".prompt").filter({ hasText: "DEATH SAVE REVEALED" })).toBeVisible();
  await done();
});

test("M3 exit: an X-CARD reaches the console with no name on it, and the answer reaches the table", async ({ page, context, baseURL, browser }) => {
  const { crew, done } = await table(page, browser, context, baseURL!, "EXIT · SAFETY");
  await crew.locator(".status-strip").getByRole("button", { name: "SAFETY" }).click();
  const panel = crew.getByRole("dialog", { name: "SAFETY" });
  await panel.getByRole("button", { name: /X-CARD/ }).click();
  await expect(panel.locator(".undo-bar")).toContainText("X-CARD SENT", { timeout: 6000 });

  // The console: pinned in the dock, anonymous, and the same in the Warden's LOG. No callsign, no name, anywhere.
  const alert = page.locator(".safety-signal");
  await expect(alert).toContainText("X-CARD");
  await expect(alert).toContainText("ANONYMOUS");
  await page.getByRole("tab", { name: "LOG" }).click();
  await expect(page.locator(".dock-log .feed-mark--safety").first()).toHaveText(/SAFETY · X-CARD$/);
  for (const who of ["MOTH", "DESHAWN"]) {
    await expect(page.locator(".safety-stack")).not.toContainText(who);
    await expect(page.locator(".dock-log .feed-mark--safety")).not.toContainText(who);
  }

  await alert.getByRole("button", { name: "SKIPPED" }).click();
  await expect(alert).toHaveCount(0);
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(crew.locator(".ticker--safety")).toContainText("CONTENT SKIPPED");
  await done();
});
