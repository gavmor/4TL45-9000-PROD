import { expect, test, type Browser, type Page } from "@playwright/test";
import { enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";

// CRW-09 and CRW-10 (PRD #68) against the built server: a skill in training set by the Warden in W-04 and read by
// its player on the CREW file, never by a crewmate; the biomonitor's PULSE on the phone's vitals strip, from the
// sheet (OQ-39), gone under REDUCE FX.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.34.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

/** A phone holding a seat, on its CREW file. */
async function phone(browser: Browser, baseURL: string, code: string, resumeToken: string | null, callsign: string): Promise<Page> {
  const ctx = await browser.newContext({ baseURL, locale: "en-US", viewport: { width: 390, height: 844 }, extraHTTPHeaders: { "x-forwarded-for": `10.0.34.${100 + n}` } });
  const crew = await ctx.newPage();
  await crew.goto("/join");
  await saveSeat(crew, { code, resumeToken, callsign });
  await crew.goto("/crew");
  return crew;
}

test("CRW-09: the Warden sets a skill in training in W-04; its player reads it on the CREW file; a crewmate never receives it", async ({ page, context, baseURL, browser }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "TRAINING DECK");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const kai = await seated(baseURL!, code, "KAI", "LENA IBARRA", "scientist");
  const heard: string[] = [];
  kai.socket.on("room:event", (e: unknown) => heard.push(JSON.stringify(e)));

  await page.goto(`/warden/room/${roomId}/crew?character=${moth.characterId}`);
  await expect(page.locator("#ed-h")).toHaveText(/DESHAWN OKAFOR/);
  await page.locator("#c-trs").fill("Hacking");
  await page.locator("#c-trl").fill("3 weeks");
  await page.keyboard.press("Control+s");
  await expect(page.getByText(/LAST SAVED/)).toBeVisible();

  const crew = await phone(browser, baseURL!, code, moth.seen.resumeToken, "MOTH");
  await expect(crew.locator('[data-field="training"]')).toHaveText("IN TRAINING · Hacking · TIME LEFT 3 weeks");

  // The crewmate: nothing of it live, nor in a fresh sync.
  const sync = new Promise<string>((done) => kai.socket.on("state:full-sync", (s: unknown) => done(JSON.stringify(s))));
  kai.socket.emit("state:resync", null, () => {});
  expect(await sync).not.toMatch(/Hacking|training/);
  expect(heard.join("")).not.toMatch(/Hacking|training/);

  // Cleared, it leaves the CREW file.
  await page.locator("#c-trs").fill("");
  await page.locator("#c-trl").fill("");
  await page.keyboard.press("Control+s");
  await expect(crew.locator('[data-field="training"]')).toHaveCount(0);
  warden.socket.close();
});

test("CRW-10: the biomonitor's PULSE follows the sheet on the vitals strip and is gone under REDUCE FX", async ({ page, context, baseURL, browser }) => {
  const { warden, code } = await enterRoom(page, context, baseURL!, "PULSE DECK");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const crew = await phone(browser, baseURL!, code, moth.seen.resumeToken, "MOTH");
  const pulse = crew.locator('[data-field="pulse"]');
  const bpm = async () => Number(/(\d+) BPM/.exec((await pulse.textContent()) ?? "")?.[1]);
  // Stress 2, no wounds: 64 + 8, ±3.
  await expect(pulse).toContainText("PULSE");
  expect(Math.abs((await bpm()) - 72)).toBeLessThanOrEqual(3);
  expect(await warden.emit("stress:add", { characterId: moth.characterId, amount: 3 })).toEqual({ ok: true });
  await expect.poll(async () => Math.abs((await bpm()) - 84) <= 3).toBe(true);
  // Never a live region: it ticks.
  await expect(crew.locator('[role="status"] [data-field="pulse"], [aria-live] [data-field="pulse"]')).toHaveCount(0);

  await crew.evaluate(() => localStorage.setItem("atl45.settings", JSON.stringify({ reduceFx: true })));
  await crew.reload();
  await expect(crew.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  await expect(pulse).toHaveCount(0);
  warden.socket.close();
});

test("the AUDIO chip never covers a program's last rows: they scroll clear of it", async ({ page, context, baseURL, browser }) => {
  const { warden, code } = await enterRoom(page, context, baseURL!, "CHIP DECK");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const kai = await seated(baseURL!, code, "KAI", "LENA IBARRA", "scientist");
  const crew = await phone(browser, baseURL!, code, moth.seen.resumeToken, "MOTH");
  const chip = crew.getByRole("button", { name: /AUDIO · TAP TO ENABLE/ });
  await expect(chip).toBeVisible();
  await expect(crew.locator(".mate")).toHaveCount(1);
  const program = crew.locator(".program:visible");
  await program.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  const last = (await program.evaluate((el) => (el.lastElementChild as HTMLElement).getBoundingClientRect().bottom));
  const top = (await chip.boundingBox())!.y;
  expect(last).toBeLessThanOrEqual(top);
  for (const x of [warden, moth, kai]) x.socket.close();
});
