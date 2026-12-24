import { expect, test } from "@playwright/test";
import { enterRoom, seated, offsiteGuard } from "./console.js";

// A wound's "death save in N rounds" against the built server (§5.10, §5.11; Andrés at Gate 3): the count shows on
// OPS's crew card, ADVANCE ROUND counts it down, and at 0 the hidden death save rolls (the card's pending ? die).

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.31.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("a death save in 2 rounds: on OPS's card, counted down by ADVANCE ROUND, then rolled hidden", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "TWO ROUNDS");
  // PRD #91: this room plays THE BOOK, so the Warden writes each table result's effects; the terminal fills in nothing.
  expect(await warden.emit("room:settings", { bookTables: true })).toEqual({ ok: true });
  const prompts: string[] = [];
  const saves: number[] = [];
  warden.socket.on("room:event", (e: { fact: { t: string; prompt?: { id: string; kind: string }; deathSave?: { result: number } } }) => {
    if (e.fact.t === "prompt:raised" && e.fact.prompt?.kind === "woundEffects") prompts.push(e.fact.prompt.id);
    if (e.fact.t === "deathsave:rolled") saves.push(e.fact.deathSave!.result);
  });
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { health: { current: 3, max: 15 }, wounds: { current: 0, max: 3 } } })).toEqual({ ok: true });
  expect(await warden.emit("session:start")).toEqual({ ok: true });
  await page.goto(`/warden/room/${roomId}/ops`);
  const card = page.locator(".crew-card").filter({ hasText: "DESHAWN OKAFOR" });
  await expect(card).toBeVisible();

  // A hit to a wound; the Warden confirms its effect as "death save in 2 rounds" (THE BOOK: no table of the terminal's).
  expect(await warden.emit("damage:apply", { characterIds: [moth.characterId], amount: 5, woundType: "gunshot" })).toMatchObject({ ok: true });
  await expect.poll(() => prompts.length).toBe(1);
  expect(await warden.emit("prompt:resolve", { promptId: prompts[0]!, action: "confirm", effects: [{ type: "deathSave", in: "2 rounds" }] })).toMatchObject({ ok: true });
  const count = card.locator(".vital").filter({ hasText: "DEATH SAVE IN · ROUNDS" });
  await expect(count.locator(".vital__value")).toHaveText("2");
  expect(saves).toEqual([]);

  // Two rounds: one left, then none, and the hidden save rolls.
  expect(await warden.emit("encounter:start")).toMatchObject({ ok: true });
  expect(await warden.emit("encounter:advance")).toMatchObject({ ok: true });
  await expect(count.locator(".vital__value")).toHaveText("1");
  expect(await warden.emit("encounter:advance")).toMatchObject({ ok: true });
  await expect.poll(() => saves.length).toBe(1);
  await expect(count).toHaveCount(0);
  await expect(card).toContainText("DYING");
});
