import { expect, test } from "@playwright/test";
import { connect, enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";

// C-03-event (ATM-02) against the built server: the Warden's takeovers one at a time with the rest waiting, tickers
// under the strip that never stand in a takeover's way, and an event to chosen crew on their phones only.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.27.${++n}` });
  offsiteGuard(page, baseURL!);
});

const event = (headline: string, mode: "takeover" | "ticker", severity: "warn" | "danger", extra: Record<string, unknown> = {}) =>
  ({ templateKey: "custom", headline, subline: "", body: "", mode, severity, ...extra });

test("C-03-event: takeovers one at a time with the rest waiting, a ticker behind them, chosen crew only", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL!, "SHIP EVENTS");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const kai = connect(baseURL!);
  const toKai: string[] = [];
  kai.socket.on("room:event", (e: { fact: { t: string; event?: { headline: string } } }) => e.fact.t === "event:fired" && toKai.push(e.fact.event!.headline));
  expect(await kai.emit("room:join", { as: "player", code, displayName: "KAI" })).toEqual({ ok: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "SHIP EVENTS" });
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");

  // A warning takes the screen, its title in focus; UNDERSTOOD gives it back.
  expect(await warden.emit("event:broadcast", event("PRESSURE ALARM · DECK B", "takeover", "warn", { subline: "MAKE FOR AIRLOCK B", body: "You hear it through the hull.\nThen the speakers." }))).toMatchObject({ ok: true });
  const alarm = page.getByRole("dialog", { name: "PRESSURE ALARM · DECK B" });
  await expect(alarm).toContainText("WARNING");
  await expect(alarm).toContainText("MAKE FOR AIRLOCK B");
  await expect(alarm.getByRole("heading", { name: "PRESSURE ALARM · DECK B" })).toBeFocused();
  await expect(alarm.getByRole("button", { name: /SAFETY/ })).toBeVisible();
  await alarm.getByRole("button", { name: "UNDERSTOOD" }).click();
  await expect(alarm).toHaveCount(0);

  // Two at once: the first says one more waits; UNDERSTOOD brings the next. A ticker meanwhile waits behind them.
  expect(await warden.emit("event:broadcast", event("HULL BREACH · CARGO HOLD", "takeover", "danger"))).toMatchObject({ ok: true });
  expect(await warden.emit("event:broadcast", event("DECOMPRESSION", "takeover", "danger"))).toMatchObject({ ok: true });
  const breach = page.getByRole("dialog", { name: "HULL BREACH · CARGO HOLD" });
  await expect(breach).toContainText("DANGER");
  await expect(breach).toContainText("1 MORE EVENT WAITING");
  // Not yet read: a reload brings back the one on screen and the one waiting.
  await page.reload();
  await expect(breach).toContainText("1 MORE EVENT WAITING");
  expect(await warden.emit("event:broadcast", event("MAIN POWER OFFLINE", "ticker", "warn", { subline: "RESERVE CELLS AT 40 %" }))).toMatchObject({ ok: true });
  await page.keyboard.press("Escape");
  const decompression = page.getByRole("dialog", { name: "DECOMPRESSION" });
  await expect(decompression).toBeVisible();
  await expect(decompression).not.toContainText("WAITING");
  await decompression.getByRole("button", { name: "UNDERSTOOD" }).click();
  await expect(decompression).toHaveCount(0);
  const ticker = page.locator(".ticker-slot .ticker");
  await expect(ticker).toContainText("MAIN POWER OFFLINE");
  await expect(ticker).toContainText("RESERVE CELLS AT 40 %");
  await ticker.getByRole("button", { name: "Dismiss" }).click();
  await expect(ticker).toHaveCount(0);

  // To KAI alone: KAI's wire has it; this phone never shows it (the next event to everyone arrives after it).
  const kaiSeat = kai.seen.seatId!;
  expect(await warden.emit("event:broadcast", event("FOR KAI ONLY", "takeover", "danger", { target: [kaiSeat] }))).toMatchObject({ ok: true });
  expect(await warden.emit("event:broadcast", event("ALL HANDS", "ticker", "warn"))).toMatchObject({ ok: true });
  await expect(page.locator(".ticker-slot")).toContainText("ALL HANDS");
  await expect(page.getByText("FOR KAI ONLY")).toHaveCount(0);
  await expect.poll(() => toKai).toContain("FOR KAI ONLY");
});
