import { expect, test } from "@playwright/test";
import { enterRoom, offsiteGuard } from "./console.js";
import { ROOMS, square, upload } from "./deck.js";

// W-03-later against the built server: OPS's last row. MINI-MAP (MAP-08) reveals a zone on a click and moves a token on
// a drag; TIMERS runs W-07's countdowns and its form; QUICK EVENTS opens W-07 filled in and never broadcasts; HIDE folds
// the row into a bar this browser remembers.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.29.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("W-03-later: the mini-map reveals and moves, the timers run, a quick event only fills W-07, HIDE folds the row", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "OPS ROW");
  const facts: { t: string; x?: number; zoneIds?: string[] }[] = [];
  warden.socket.on("room:event", (e: { fact: { t: string; x?: number; zoneIds?: string[] } }) => facts.push(e.fact));
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;
  const corridor = (await warden.emit("zone:save", { name: "CORRIDOR B1", polygon: square(ROOMS.corridor) })).id!;
  expect(await warden.emit("zones:reveal", { zoneIds: [corridor], revealed: true })).toEqual({ ok: true });
  const token = (await warden.emit("token:place", { kind: "crew", label: "MOTH", x: 200, y: 240 })).id!;
  await page.goto(`/warden/room/${roomId}/ops`);
  const row = page.getByRole("region", { name: "Map, timers and quick events" });
  await expect(row).toBeVisible();

  // MINI-MAP: a click reveals the hold; a drag moves the token, one token:move.
  const mini = row.locator(".mini-map");
  await mini.locator(`[data-zone="${cargo}"]`).click();
  await expect(mini.locator(`[data-zone="${cargo}"]`)).toHaveClass(/zone--revealed/);
  expect(facts.filter((f) => f.t === "zones:revealed").at(-1)?.zoneIds).toEqual([cargo]);
  const box = (await mini.locator(`[data-token="${token}"]`).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => facts.filter((f) => f.t === "token:moved").length).toBe(1);
  expect(facts.find((f) => f.t === "token:moved")!.x).toBeGreaterThan(200);

  // TIMERS: NEW TIMER pops W-07's form, Esc closes it; START runs the countdown; PAUSE, −1:00, STOP.
  await row.getByRole("button", { name: "NEW TIMER" }).click();
  const form = page.getByRole("form", { name: "NEW TIMER" });
  await expect(form.getByLabel("LABEL · ≤ 40")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await row.getByRole("button", { name: "NEW TIMER" }).click();
  await form.getByLabel("LABEL · ≤ 40").fill("REACTOR SCRAM");
  await form.getByLabel("DURATION · MM:SS").fill("10:00");
  await form.getByRole("button", { name: "START" }).click();
  await expect(form).toHaveCount(0);
  const timer = row.locator(".mini-timer").filter({ hasText: "REACTOR SCRAM" });
  await expect(timer.getByRole("timer")).toHaveText(/^(10:00|09:5\d)$/);
  await timer.getByRole("button", { name: "PAUSE" }).click();
  await expect(timer).toHaveClass(/mini-timer--paused/);
  const held = (await timer.getByRole("timer").textContent())!;
  const [m, s] = held.split(":").map(Number) as [number, number];
  await timer.getByRole("button", { name: "One minute less on REACTOR SCRAM" }).click();
  await expect(timer.getByRole("timer")).toHaveText(`${String(m - 1).padStart(2, "0")}:${String(s).padStart(2, "0")}`);
  await timer.getByRole("button", { name: "STOP" }).click();
  await expect(timer).toHaveCount(0);

  // HIDE folds the row into a bar, kept across a reload; SHOW brings it back.
  await row.getByRole("button", { name: "Hide the panels" }).click();
  const bar = page.locator("#later-bar");
  await expect(bar).toContainText("2 / 2 REVEALED");
  await page.reload();
  await expect(bar).toBeVisible();
  await bar.getByRole("button", { name: "SHOW" }).click();
  await expect(row).toBeVisible();

  // ALL opens W-07 on TIMERS; a QUICK EVENT opens it on BROADCAST, filled in, nothing sent.
  await row.getByRole("link", { name: /ALL/ }).click();
  await expect(page.getByRole("tab", { name: "TIMERS" })).toHaveAttribute("aria-selected", "true");
  await page.goto(`/warden/room/${roomId}/ops`);
  await row.getByRole("link", { name: "HULL BREACH" }).click();
  await expect(page).toHaveURL(new RegExp(`/warden/room/${roomId}/events$`));
  await expect(page.getByLabel("HEADLINE · ≤ 40")).toHaveValue("HULL BREACH");
  await expect(page.getByRole("button", { name: "HULL BREACH" })).toHaveAttribute("aria-pressed", "true");
  expect(facts.some((f) => f.t === "event:fired")).toBe(false);
});
