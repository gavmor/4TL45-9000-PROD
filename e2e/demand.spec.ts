import { expect, test, type Page } from "@playwright/test";
import { enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";

// C-03-demand against the built server (ROL-04): a roll the Warden asks of a seat takes the player's screen until it is
// answered, through a reload; the oldest first. The Warden's socket stages the table.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.11.${++n}` });
  offsiteGuard(page, baseURL!);
});

/** A room with a seated Marine who has one skill; this browser holds that seat, on the terminal. */
async function aboard(page: Page, context: Parameters<typeof enterRoom>[1], baseURL: string, name: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL, name);
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL, code, "MOTH", "DESHAWN OKAFOR");
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { skills: [{ id: "s1", name: "Skill 1", tier: "trained", packRef: null }] } })).toEqual({ ok: true });
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: name });
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  return { warden, moth, base: warden.seen.rolls.length };
}

const demand = (seatId: string, request: Record<string, unknown>) => ({ seatIds: [seatId], request });

test("C-03-demand: the Warden's roll takes the screen through a reload, takes a skill when allowed, and its answer shows as a card", async ({ page, context, baseURL }) => {
  const { warden, moth, base } = await aboard(page, context, baseURL!, "VALVE ROOM");
  const str = Number(await page.getByRole("button", { name: /^Roll STRENGTH/ }).locator(".stat-tile__value").textContent());
  expect(await warden.emit("roll:demand", demand(moth.seen.seatId!, { kind: "stat", key: "strength", skillAllowed: true, advantage: "adv", label: "Does the valve hold?" }))).toMatchObject({ ok: true });

  const takeover = page.getByRole("dialog", { name: "Does the valve hold?" });
  await expect(takeover).toContainText("ROLL DEMANDED");
  await expect(takeover.locator(".demand-what__value")).toHaveText("STRENGTH · [+] GRANTED");
  await expect(takeover.getByRole("heading", { name: "Does the valve hold?" })).toBeFocused();
  await expect(takeover.locator(".target-readout__value")).toHaveText(`< ${str}`);
  await takeover.getByRole("button", { name: "SKILL 1 +10" }).click();
  await expect(takeover.locator(".target-readout__value")).toHaveText(`< ${str + 10}`);
  await expect(takeover.locator(".target-readout__math")).toHaveText(`STRENGTH ${str} + SKILL 1 10 · [+] TWO DICE`);
  // Escape doesn't dismiss it, and a reload brings it back: it is the room's, not the page's.
  await page.keyboard.press("Escape");
  await expect(takeover).toBeVisible();
  await page.reload();
  await expect(takeover).toBeVisible();
  await expect(takeover).toContainText("STAYS HERE THROUGH A RELOAD UNTIL YOU ROLL");

  await takeover.getByRole("button", { name: "SKILL 1 +10" }).click();
  await takeover.getByRole("button", { name: "ROLL", exact: true }).click();
  await expect.poll(() => warden.seen.rolls.length).toBe(base + 1);
  await expect(page.getByRole("dialog", { name: "STRENGTH + SKILL 1 · [+]" })).toBeVisible();
  await expect(takeover).toBeHidden();
  expect(warden.seen.rolls.at(-1)!.dice).toHaveLength(2);
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-demand: demands queue, oldest first; a Rest Save demand rolls against the worst save; an unconscious character's waits", async ({ page, context, baseURL }) => {
  const { warden, moth, base } = await aboard(page, context, baseURL!, "LONG WATCH");
  const seat = moth.seen.seatId!;
  expect(await warden.emit("roll:demand", demand(seat, { kind: "stat", key: "speed", skillAllowed: false }))).toMatchObject({ ok: true });
  expect(await warden.emit("roll:demand", demand(seat, { kind: "rest" }))).toMatchObject({ ok: true });

  // No label: the takeover is titled by what to roll.
  const first = page.getByRole("dialog", { name: "SPEED", exact: true });
  await expect(first).toContainText("No skill for this one.");
  await expect(first.getByRole("button", { name: /^SKILL 1/ })).toHaveCount(0);
  await first.getByRole("button", { name: "ROLL", exact: true }).click();
  await expect.poll(() => warden.seen.rolls.length).toBe(base + 1);
  await expect(page.getByRole("dialog", { name: "SPEED · NO SKILL" })).toBeVisible();
  await page.keyboard.press("Escape"); // the result card
  const rest = page.getByRole("dialog", { name: "REST SAVE", exact: true });
  await expect(rest.locator(".target-readout__math")).toHaveText(/^REST SAVE · VS WORST SAVE · (SANITY|FEAR|BODY) \d+$/);
  await rest.getByRole("button", { name: "ROLL", exact: true }).click();
  await expect(page.getByRole("dialog", { name: /^REST SAVE · VS WORST SAVE/ })).toBeVisible();
  await expect(rest).toBeHidden();

  // Out cold, the demand waits; back on their feet, it takes the screen.
  expect(await warden.emit("character:status", { characterId: moth.characterId, status: "unconscious" })).toEqual({ ok: true });
  await expect(page.locator(".crew-file")).toContainText("UNCONSCIOUS");
  expect(await warden.emit("roll:demand", demand(seat, { kind: "save", key: "fear", skillAllowed: false, label: "Something moves" }))).toMatchObject({ ok: true });
  await expect.poll(() => warden.seen.demands.length).toBe(3);
  await expect(page.getByRole("dialog", { name: "Something moves" })).toHaveCount(0);
  expect(await warden.emit("character:status", { characterId: moth.characterId, status: "active" })).toEqual({ ok: true });
  await expect(page.getByRole("dialog", { name: "Something moves" }).locator(".demand-what__value")).toHaveText("FEAR SAVE");
  for (const x of [warden, moth]) x.socket.close();
});
