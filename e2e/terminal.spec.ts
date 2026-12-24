import { expect, test, type Page } from "@playwright/test";
import { cuttableLink, enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";

// C-03 · the crew terminal's frame against the built server (M2): a player's browser on /crew, back in its seat by the
// token C-01 stores; the Warden's socket stages what the table does.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.7.${++n}` });
  offsiteGuard(page, baseURL!);
});

/** A room with a seated Marine; this browser holds that seat, as C-01 leaves it. */
async function aboard(page: Page, context: Parameters<typeof enterRoom>[1], baseURL: string, name: string) {
  // The Warden's registry wants a desk (W-00); the player's terminal is a phone.
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code, roomId } = await enterRoom(page, context, baseURL, name);
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL, code, "MOTH", "DESHAWN OKAFOR");
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: name });
  await page.goto("/crew");
  await expect(page.locator(".status-strip__name")).toHaveText("DESHAWN OKAFOR");
  return { warden, moth, code, roomId };
}

test("C-03: the frame shows the seat's character, its vitals and the room, and F1–F4 switch programs", async ({ page, context, baseURL }) => {
  const { warden, moth, code } = await aboard(page, context, baseURL!, "SHORT HAUL");
  const strip = page.locator(".status-strip");
  await expect(strip).toContainText(code);
  await expect(strip).toContainText("UPLINK");
  await expect(page.locator("html")).toHaveAttribute("data-surface", "crew");
  await expect(page).toHaveTitle("TERMINAL · 4TL45-9000");
  const vitals = page.getByRole("region", { name: "Vitals" });
  await expect(vitals).toContainText(/HEALTH\s*\d+\/\d+/);
  await expect(vitals.getByRole("img", { name: /^Wounds 0 of \d+$/ })).toBeVisible();
  await expect(vitals).toContainText(/STRESS\s*2\s*MIN 2/);
  // SAFETY is on the strip, always there (SAF-01; the panel is safety.spec.ts).
  await expect(strip.getByRole("button", { name: "SAFETY" })).toBeEnabled();

  // One program at a time on a phone: F1–F4 and the key bar.
  const fkey = (name: string) => page.getByRole("navigation", { name: "Programs" }).getByRole("button", { name });
  await expect(fkey("F1 CREW")).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("heading", { name: "CREW F1" })).toBeVisible();
  await page.keyboard.press("F2");
  await expect(page.getByRole("heading", { name: "NAV F2" })).toBeVisible();
  // The keyboard lands in the program it opened, hidden until that render on a phone.
  await expect(page.locator("#program-nav")).toBeFocused();
  await expect(page.getByRole("heading", { name: "CREW F1" })).toBeHidden();
  await fkey("F4 LOG").click();
  await expect(fkey("F4 LOG")).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("heading", { name: "LOG F4" })).toBeVisible();
  // CONFIG opens from the strip and closes back to the program it covered.
  const config = strip.getByRole("button", { name: "Config" });
  await config.click();
  await expect(page.getByRole("heading", { name: "CONFIG", exact: true })).toBeVisible();
  await config.click();
  await expect(page.getByRole("heading", { name: "LOG F4" })).toBeVisible();

  // The table's clock and round reach the strip as they happen.
  expect(await warden.emit("session:start")).toEqual({ ok: true });
  await expect(strip).toContainText(/\d\d:\d\d:\d\d/);
  expect(await warden.emit("encounter:start")).toEqual({ ok: true });
  await expect(strip).toContainText("ROUND 1");
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03: with no seat in this browser, the terminal sends it to access first", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.removeItem("atl45.seat"));
  await page.goto("/crew");
  await expect(page).toHaveURL(/\/join$/);
});

test("C-03 (M2 exit): a dropped link waits on NO CARRIER, redials into the same seat, and shows what happened meanwhile", async ({ page, context, baseURL }) => {
  // The page's link runs through these routes, so the test can cut it and keep it cut.
  const link = await cuttableLink(page);
  const { warden, moth } = await aboard(page, context, baseURL!, "DEAD ZONE");
  await link.ready();

  link.cut();
  const carrier = page.getByRole("alertdialog", { name: "NO CARRIER" });
  await expect(carrier).toBeVisible();
  await expect(carrier).toContainText(/ATTEMPT \d|CONNECTING…/);
  await expect(page.locator(".status-strip")).toContainText("NO LINK");

  // Meanwhile the table moves on.
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { stress: { current: 9, min: 2 } } })).toEqual({ ok: true });
  expect(await warden.emit("session:start")).toEqual({ ok: true });
  expect(await warden.emit("encounter:start")).toEqual({ ok: true });

  // RETRY NOW waits between attempts; the backoff redials on its own once the link is back (15 s apart at most).
  await expect(carrier.getByRole("button", { name: "RETRY NOW" })).toBeVisible();
  link.restore();
  await expect(carrier).toBeHidden({ timeout: 20_000 });
  // The same seat (its character, not a new seat named MOTH) and the table as it is now.
  await expect(page.locator(".status-strip__name")).toHaveText("DESHAWN OKAFOR");
  await expect(page.locator(".status-strip")).toContainText("UPLINK");
  await expect(page.locator(".status-strip")).toContainText("ROUND 1");
  await expect(page.getByRole("region", { name: "Vitals" })).toContainText(/STRESS\s*9\s*MIN 2/);
  await expect(page.locator("html")).toHaveAttribute("data-stress", "9");
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03: a seat the Warden kicks ends on KICKED, never retried, and the browser forgets it", async ({ page, context, baseURL }) => {
  const { warden, moth } = await aboard(page, context, baseURL!, "SHORT FUSE");
  expect(await warden.emit("room:kick", { seatId: moth.seen.seatId })).toEqual({ ok: true });
  const lost = page.getByRole("alertdialog", { name: "KICKED" });
  await expect(lost).toBeVisible();
  await expect(lost).toContainText("THIS WON'T RETRY");
  await expect(lost.getByRole("link", { name: "BACK TO HOME" })).toHaveAttribute("href", "/");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("atl45.seat"))).toBeNull();
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03: a seat whose character died shows it as DEAD until a new character takes its place", async ({ page, context, baseURL }) => {
  const { warden, moth } = await aboard(page, context, baseURL!, "LAST SHIFT");
  expect(await warden.emit("character:status", { characterId: moth.characterId, status: "dead" })).toEqual({ ok: true });
  await expect(page.getByRole("region", { name: "Vitals" })).toContainText("DEAD");
  // The dead one keeps its seat for the Warden's undo; the new character is the one this terminal shows.
  expect(await warden.emit("character:create", { name: "ROSA PIKE", seatId: moth.seen.seatId })).toEqual({ ok: true, id: expect.any(String) });
  await expect(page.locator(".status-strip__name")).toHaveText("ROSA PIKE");
  await expect(page.getByRole("region", { name: "Vitals" })).not.toContainText("DEAD");
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03: a tab left on another room never rewrites nor forgets the seat a newer join saved (audit A08)", async ({ page, context, baseURL }) => {
  const a = await aboard(page, context, baseURL!, "ROOM ALPHA");
  // A second invite in the same browser: room B's seat is now the one it keeps.
  const tab = await context.newPage();
  await tab.setViewportSize({ width: 1440, height: 900 });
  const b = await enterRoom(tab, context, baseURL!, "ROOM BRAVO");
  const wren = await seated(baseURL!, b.code, "WREN", "ROSA PIKE");
  await saveSeat(tab, { code: b.code, resumeToken: wren.seen.resumeToken, callsign: "WREN", roomName: "ROOM BRAVO" });
  const kept = () => tab.evaluate(() => JSON.parse(localStorage.getItem("atl45.seat") ?? "{}").resumeToken as string);
  // Room A's code changes under its tab, then its seat is kicked: room B's seat stays.
  expect((await page.request.post(`/api/rooms/${a.roomId}/code`)).status()).toBe(200);
  await expect(page.locator(".status-strip")).not.toContainText(a.code);
  expect(await kept()).toBe(wren.seen.resumeToken);
  expect(await a.warden.emit("room:kick", { seatId: a.moth.seen.seatId })).toEqual({ ok: true });
  await expect(page.getByRole("alertdialog", { name: "KICKED" })).toBeVisible();
  expect(await kept()).toBe(wren.seen.resumeToken);
  await tab.setViewportSize({ width: 390, height: 844 });
  await tab.goto("/crew");
  await expect(tab.locator(".status-strip__name")).toHaveText("ROSA PIKE");
  for (const x of [a.warden, a.moth, b.warden, wren]) x.socket.close();
});

test("C-03: the seat follows a regenerated code, so a reload comes back to it (ACC-06)", async ({ page, context, baseURL }) => {
  const { warden, moth, code, roomId } = await aboard(page, context, baseURL!, "NEW CODES");
  const res = await page.request.post(`/api/rooms/${roomId}/code`);
  expect(res.status()).toBe(200);
  await expect(page.locator(".status-strip")).not.toContainText(code);
  const fresh = (await page.locator(".status-strip__meta > span").first().textContent())!;
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("atl45.seat") ?? "{}").code)).toBe(fresh);
  await page.reload();
  await expect(page.locator(".status-strip__name")).toHaveText("DESHAWN OKAFOR");
  await expect(page.locator(".status-strip")).toContainText(fresh);
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03 CONFIG (SET-01): this browser's choices reach the page, last across a reload, and the language switches in place", async ({ page, context, baseURL }) => {
  const { warden, moth } = await aboard(page, context, baseURL!, "QUIET DECK");
  await page.getByRole("button", { name: "Config" }).click();
  const config = page.locator("#program-config");
  const html = page.locator("html");
  await config.getByRole("switch", { name: "REDUCE FX" }).click();
  await config.getByRole("switch", { name: "STRESS FEEDBACK" }).click();
  await config.getByRole("switch", { name: "HIGH CONTRAST" }).click();
  await config.getByRole("switch", { name: "MUTE" }).click();
  await config.getByRole("group", { name: "TEXT SIZE" }).getByRole("button", { name: "3" }).click();
  await config.getByLabel("VOLUME").fill("30");
  await expect(html).toHaveAttribute("data-fx", "reduced");
  await expect(html).toHaveAttribute("data-stress-feedback", "off");
  await expect(html).toHaveAttribute("data-contrast", "high");
  await expect(html).toHaveAttribute("data-text", "3");
  // The link's readout: a measured latency and RESYNC.
  await expect(config).toContainText(/LATENCY\s*\d+ MS/);
  await config.getByRole("button", { name: "RESYNC" }).click();
  await expect(config).toContainText("STABLE");
  // A++ at 320 px: nothing pushes the page sideways (SET-01).
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.reload();
  await page.getByRole("button", { name: "Config" }).click();
  for (const name of ["REDUCE FX", "HIGH CONTRAST", "MUTE"]) await expect(config.getByRole("switch", { name })).toHaveAttribute("aria-checked", "true");
  await expect(config.getByRole("switch", { name: "STRESS FEEDBACK" })).toHaveAttribute("aria-checked", "false");
  await expect(config.getByLabel("VOLUME")).toHaveValue("30");
  await expect(html).toHaveAttribute("data-text", "3");
  // Spanish without a reload.
  await config.getByRole("group", { name: "LANGUAGE" }).getByRole("button", { name: "ES" }).click();
  await expect(page.getByRole("heading", { name: "CONFIGURACIÓN" })).toBeVisible();
  await expect(page.locator(".status-strip")).toContainText("ENLACE");
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03 CONFIG: LEAVE ROOM asks first; leaving gives up the seat and this browser forgets it", async ({ page, context, baseURL }) => {
  const { warden, moth } = await aboard(page, context, baseURL!, "LAST CALL");
  await page.getByRole("button", { name: "Config" }).click();
  await page.locator("#program-config").getByRole("button", { name: "LEAVE ROOM" }).click();
  const confirm = page.getByRole("alertdialog", { name: "LEAVE THE ROOM?" });
  await expect(confirm).toContainText("DESHAWN OKAFOR goes back to the roster");
  await expect(confirm.getByRole("button", { name: "STAY" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await page.locator("#program-config").getByRole("button", { name: "LEAVE ROOM" }).click();
  await confirm.getByRole("button", { name: "LEAVE ROOM" }).click();
  await expect(page).toHaveURL(/\/join$/);
  expect(await page.evaluate(() => localStorage.getItem("atl45.seat"))).toBeNull();
  // The other tab on that seat (the test's socket) hears it left.
  await expect.poll(() => moth.seen.left).toBe(true);
  for (const x of [warden, moth]) x.socket.close();
});
