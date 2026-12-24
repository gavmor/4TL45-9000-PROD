import { expect, test, type Page } from "@playwright/test";
import { connect, enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";

// C-03-panic against the built server (PAN-02): a panic check the Warden confirmed takes the panicking player's screen,
// once the server has rolled it; nobody else's. The Warden's socket stages the table.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.12.${++n}` });
  offsiteGuard(page, baseURL!);
});

type Warden = ReturnType<typeof connect>;

/** A room with a seated Marine; this browser holds that seat, on the terminal. The Warden's panic prompts are listed: due, and a panic's entry. */
async function aboard(page: Page, context: Parameters<typeof enterRoom>[1], baseURL: string, name: string, book = true) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL, name);
  // PRD #91: these rooms play THE BOOK, so the Warden reads each entry and the terminal fills in nothing; `book`
  // false keeps a pack's own tables (the catalog server's invented ones).
  if (book) expect(await warden.emit("room:settings", { bookTables: true })).toEqual({ ok: true });
  const prompts: { id: string; characterId: string }[] = [];
  const entries: { id: string; characterId: string }[] = [];
  warden.socket.on("room:event", (e: { fact: { t: string; prompt?: { id: string; kind: string; characterId: string; payload: { stage?: string } } } }) => {
    if (e.fact.t === "prompt:raised" && e.fact.prompt?.kind === "panic") (e.fact.prompt.payload.stage === "due" ? prompts : entries).push(e.fact.prompt);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL, code, "MOTH", "DESHAWN OKAFOR");
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: name });
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  return { warden, moth, code, prompts, entries };
}

const stress = (w: Warden, characterId: string, current: number, min = 2) => w.emit("character:update", { characterId, patch: { stress: { current, min } } });

/** CALL A PANIC CHECK, then CONFIRM it: the server rolls. Returns the roll the table heard. */
async function panicCheck(warden: Warden, prompts: { id: string; characterId: string }[], characterId: string, advantage = "none") {
  const before = warden.seen.rolls.length;
  expect(await warden.emit("panic:call", { characterIds: [characterId] })).toEqual({ ok: true });
  await expect.poll(() => prompts.find((p) => p.characterId === characterId)).toBeTruthy();
  const i = prompts.findIndex((p) => p.characterId === characterId);
  const [prompt] = prompts.splice(i, 1);
  expect(await warden.emit("prompt:resolve", { promptId: prompt!.id, action: "confirm", advantage })).toMatchObject({ ok: true });
  await expect.poll(() => warden.seen.rolls.length).toBe(before + 1);
  return warden.seen.rolls.at(-1)!;
}

const d20 = (x: number) => String(x).padStart(2, "0");

test("C-03-panic: only after CONFIRM, the d20 against Stress takes the panicking player's screen, with the entry", async ({ page, context, baseURL }) => {
  const { warden, moth, prompts, entries } = await aboard(page, context, baseURL!, "BLACK SITE");
  const stressNow = page.locator(".vital").filter({ hasText: "STRESS" }).locator(".vital__value > span");
  expect(await stress(warden, moth.characterId, 19)).toEqual({ ok: true });

  // Called, not confirmed: nothing on the terminal (the Stress change after the call shows the page has caught up).
  expect(await warden.emit("panic:call", { characterIds: [moth.characterId] })).toEqual({ ok: true });
  expect(await stress(warden, moth.characterId, 20)).toEqual({ ok: true });
  await expect(stressNow).toHaveText("20");
  await expect(page.getByRole("dialog", { name: "PANIC" })).toHaveCount(0);
  await expect.poll(() => prompts.length).toBe(1);
  const before = warden.seen.rolls.length;
  expect(await warden.emit("prompt:resolve", { promptId: prompts.shift()!.id, action: "confirm" })).toMatchObject({ ok: true });

  // At Stress 20 every d20 panics; the entry is the d20 rolled.
  await expect.poll(() => warden.seen.rolls.length).toBe(before + 1);
  const roll = warden.seen.rolls.at(-1)!;
  const takeover = page.getByRole("dialog", { name: "PANIC", exact: true });
  await expect(takeover).toContainText("PANIC CHECK");
  await expect(takeover.getByRole("heading", { name: "PANIC" })).toBeFocused();
  await expect(takeover.locator(".vs-line")).toHaveText(`${d20(roll.kept!)}D20 · HOLDS IF > STRESS 20`);
  await expect(takeover.locator(".verdict")).toHaveText(`PANIC · ENTRY ${d20(roll.kept!)}`);
  // THE BOOK: the phone points to the book's page for the entry.
  await expect(takeover.locator(".pack-slot")).toHaveText(`ENTRY ${d20(roll.kept!)}Read entry ${d20(roll.kept!)} in the book: Player's Survival Guide v1.2, p. 21.`);
  // Not yet read: a reload brings it back.
  await page.reload();
  await expect(takeover.locator(".verdict")).toHaveText(`PANIC · ENTRY ${d20(roll.kept!)}`);

  await takeover.getByRole("button", { name: "UNDERSTOOD" }).click();
  await expect(takeover).toBeHidden();
  // The entry's effects as the Warden confirms them (ADJUST: lose 1d5 Sanity) log their die as a panic roll too; that
  // is a LOG line, never a second takeover (the Stress change after it shows the page has caught up).
  await expect.poll(() => entries.length).toBe(1);
  expect(await warden.emit("prompt:resolve", { promptId: entries[0]!.id, action: "confirm", effects: [{ type: "save", key: "sanity", amount: "-1d5" }] })).toMatchObject({ ok: true });
  expect(warden.seen.rolls.at(-1)).toMatchObject({ kind: "panic", label: "effect" });
  expect(await stress(warden, moth.characterId, 19)).toEqual({ ok: true });
  await expect(stressNow).toHaveText("19");
  await expect(takeover).toHaveCount(0);
  // A past panic never takes the screen again, not even after a reload.
  await page.reload();
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  await expect(takeover).toHaveCount(0);
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-panic: HELD, two dice with [+], Escape dismisses, and a crewmate's panic stays off this screen", async ({ page, context, baseURL }) => {
  const { warden, moth, code, prompts } = await aboard(page, context, baseURL!, "COLD STORAGE");
  const brandt = await seated(baseURL!, code, "DRAYMAN", "TOMÁS BRANDT", "teamster");

  // Stress 0: any d20 holds. The crewmate's panic lands first; this screen shows only its own.
  expect(await stress(warden, brandt.characterId, 20)).toEqual({ ok: true });
  expect(await stress(warden, moth.characterId, 0, 0)).toEqual({ ok: true });
  await panicCheck(warden, prompts, brandt.characterId);
  const roll = await panicCheck(warden, prompts, moth.characterId, "adv");
  const takeover = page.getByRole("dialog", { name: "PANIC", exact: true });
  await expect(takeover.locator(".verdict")).toHaveText("HELD");
  await expect(takeover).toContainText("Everyone else gets a LOG line, not this screen.");
  await expect(takeover.locator(".vs-line .die")).toHaveText(roll.dice.length === 2 && roll.dice[0] === roll.kept ? [d20(roll.dice[1]!), d20(roll.kept!)] : roll.dice.map(d20));
  await expect(takeover.locator(".vs-line .result__vs")).toHaveText("D20 · HOLDS IF > STRESS 0 · [+]");
  await expect(takeover.locator(".pack-slot")).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(takeover).toBeHidden();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  for (const x of [warden, moth, brandt]) x.socket.close();
});

test.describe("with a panic table", () => {
  // e2e/catalog-pack.mjs: one invented entry for every d20.
  test.use({ baseURL: process.env.E2E_CATALOG_URL });

  test("C-03-panic: a panic shows the pack entry's title and text", async ({ page, context, baseURL }) => {
    const { warden, moth, prompts } = await aboard(page, context, baseURL!, "HUM", false);
    expect(await stress(warden, moth.characterId, 20)).toEqual({ ok: true });
    const roll = await panicCheck(warden, prompts, moth.characterId);
    const slot = page.getByRole("dialog", { name: "PANIC", exact: true }).locator(".pack-slot");
    await expect(slot.locator(".pack-slot__title")).toHaveText(`ENTRY ${d20(roll.kept!)} · STATIC IN THE EARS`);
    await expect(slot).toContainText("The hum of the hull gets louder. Nothing else changes.");
    for (const x of [warden, moth]) x.socket.close();
  });
});

test("PAN-07: a player asks for a panic check; it waits through a reload, HOLD gives the button back, CONFIRM rolls it", async ({ page, context, baseURL }) => {
  const { warden, moth } = await aboard(page, context, baseURL!, "SLOW BURN");
  const requests: { id: string }[] = [];
  warden.socket.on("room:event", (e: { fact: { t: string; prompt?: { id: string; kind: string } } }) => {
    if (e.fact.t === "prompt:raised" && e.fact.prompt?.kind === "panicRequest") requests.push(e.fact.prompt);
  });
  expect(await stress(warden, moth.characterId, 20)).toEqual({ ok: true });
  const ask = page.locator("[data-action=request-panic]");
  await ask.click();
  await expect(ask).toHaveText("REQUESTED · AWAITING WARDEN");
  await expect(ask).toBeDisabled();
  await expect.poll(() => requests.length).toBe(1);
  // A request still waiting comes back with the sync.
  await page.reload();
  await expect(ask).toHaveText("REQUESTED · AWAITING WARDEN");

  // HOLD: the button comes back, and nothing took the screen.
  expect(await warden.emit("prompt:resolve", { promptId: requests[0]!.id, action: "hold" })).toEqual({ ok: true });
  await expect(ask).toHaveText("REQUEST PANIC CHECK");
  await expect(ask).toBeEnabled();
  await expect(page.getByRole("dialog", { name: "PANIC" })).toHaveCount(0);

  // CONFIRM: the server rolls; at Stress 20 the d20 panics, on this screen.
  await ask.click();
  await expect.poll(() => requests.length).toBe(2);
  expect(await warden.emit("prompt:resolve", { promptId: requests[1]!.id, action: "confirm" })).toMatchObject({ ok: true });
  await expect(page.getByRole("dialog", { name: "PANIC", exact: true })).toContainText("PANIC CHECK");
  await expect(ask).toHaveText("REQUEST PANIC CHECK");
  for (const x of [warden, moth]) x.socket.close();
});
