import { expect, test } from "@playwright/test";
import { cuttableLink, enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";

// Countdowns in the crew terminal's strip (ATM-03) against the built server, and M4's exit test: a self-destruct
// timer survives a reconnect (the server's clock, never restarted by the phone).

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.28.${++n}` });
  offsiteGuard(page, baseURL!);
});

/** "04:12" → seconds. */
const secs = (text: string | null) => {
  const [m, s] = (text ?? "").split(":").map(Number) as [number, number];
  return m * 60 + s;
};

test("ATM-03: the strip counts the public countdowns from the server's clock; a self-destruct survives a reconnect and a reload", async ({ page, context, baseURL }) => {
  const link = await cuttableLink(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL!, "SELF DESTRUCT");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.setViewportSize({ width: 390, height: 844 });
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "SELF DESTRUCT" });
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  await link.ready();

  // Everyone's countdown is in the strip; the Warden's own never reaches it.
  const id = ((await warden.emit("timer:start", { label: "SELF DESTRUCT", durationMs: 600_000, visibility: "all" })) as { id: string }).id;
  expect(await warden.emit("timer:start", { label: "WARDEN ONLY", durationMs: 600_000, visibility: "warden" })).toMatchObject({ ok: true });
  const chip = page.locator(".strip-timer");
  await expect(chip).toHaveCount(1);
  await expect(chip).toContainText("SELF DESTRUCT");
  const clockOf = chip.getByRole("timer", { name: "Time left on SELF DESTRUCT" });
  await expect(clockOf).toHaveText(/^(10:00|09:5\d)$/);
  await expect(page.getByText("WARDEN ONLY")).toHaveCount(0);

  // Paused, it stands still and says so.
  expect(await warden.emit("timer:pause", { timerId: id, paused: true })).toEqual({ ok: true });
  const held = chip.getByRole("timer", { name: "SELF DESTRUCT, paused" });
  await expect(held).toBeVisible();
  expect(await warden.emit("timer:pause", { timerId: id, paused: false })).toEqual({ ok: true });
  await expect(clockOf).toBeVisible();

  // The link drops; the Warden takes five minutes off while it's down; back, the strip has the server's time.
  link.cut();
  await expect(page.getByRole("alertdialog", { name: "NO CARRIER" })).toBeVisible();
  expect(await warden.emit("timer:extend", { timerId: id, byMs: -300_000 })).toEqual({ ok: true });
  link.restore();
  await expect(page.getByRole("alertdialog", { name: "NO CARRIER" })).toHaveCount(0, { timeout: 30_000 });
  await expect(clockOf).toHaveText(/^0[45]:\d\d$/);
  const before = secs(await clockOf.textContent());
  expect(before).toBeLessThanOrEqual(300);

  // A reload neither restarts it nor stops it.
  await page.reload();
  await expect(clockOf).toHaveText(/^0[45]:\d\d$/);
  await expect.poll(async () => secs(await clockOf.textContent())).toBeLessThan(before);

  // STOP takes it off the strip.
  expect(await warden.emit("timer:stop", { timerId: id })).toEqual({ ok: true });
  await expect(chip).toHaveCount(0);
});
