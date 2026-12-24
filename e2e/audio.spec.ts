import { expect, test, type Page } from "@playwright/test";
import { connect, enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";

// AUD-01/02 and SAF-02 against the built app: the bus plays through this browser's VOLUME and MUTE, and a safety signal
// sounds the alarm; AUD-03's room bed and stingers on the phones. The page counts every sound source it starts and
// every upload a media element plays (no hook in the app): that is what "played" means here.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.7.${test.info().repeatEachIndex % 256}.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.addInitScript(() => {
    const w = window as unknown as { __sounds: number; __plays: string[]; __buzz: number[][] };
    w.__sounds = 0;
    w.__plays = [];
    // ATM-06: what the page asks the phone to buzz (headless Chromium has no motor).
    w.__buzz = [];
    navigator.vibrate = ((pattern: VibratePattern) => (w.__buzz.push([pattern].flat()), true)) as Navigator["vibrate"];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      w.__plays.push(new URL(this.src).pathname);
      return play.apply(this);
    };
    const start = AudioScheduledSourceNode.prototype.start;
    AudioScheduledSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      w.__sounds++;
      return start.apply(this, args);
    };
  });
});

const plays = (page: Page) => page.evaluate(() => (window as unknown as { __plays: string[] }).__plays);
const buzzes = (page: Page) => page.evaluate(() => (window as unknown as { __buzz: number[][] }).__buzz);
const sounds = (page: Page) => page.evaluate(() => (window as unknown as { __sounds: number }).__sounds);
/** The browser's rule: audio starts with a gesture. A click on a heading is one, and changes nothing else. */
const unlock = async (page: Page) => {
  await page.getByRole("heading", { level: 1 }).first().click();
  await expect.poll(() => page.evaluate(() => navigator.userActivation.hasBeenActive)).toBe(true);
};

test("W-10: VOLUME clicks at its new level; muted, it stays silent; unmuting clicks", async ({ page }) => {
  await page.goto("/warden/settings");
  await unlock(page);
  await page.getByLabel("VOLUME").fill("40");
  await expect.poll(() => sounds(page)).toBeGreaterThan(0);

  await page.getByRole("switch", { name: "MUTE" }).click();
  const muted = await sounds(page);
  await page.getByLabel("VOLUME").fill("60");
  await expect(page.getByLabel("VOLUME")).toHaveValue("60");
  await page.waitForTimeout(300);
  expect(await sounds(page)).toBe(muted);

  await page.getByRole("switch", { name: "MUTE" }).click();
  await expect.poll(() => sounds(page)).toBeGreaterThan(muted);

  // SOUND TEST: each sting on its button; one ambient loop at a time.
  const beforeAlarm = await sounds(page);
  await page.getByRole("button", { name: "ALARM", exact: true }).click();
  await expect.poll(() => sounds(page)).toBeGreaterThan(beforeAlarm);
  const loops = page.getByRole("group", { name: "Ambient loops" });
  await loops.getByRole("button", { name: "ENGINE" }).click();
  await expect(loops.getByRole("button", { name: "ENGINE" })).toHaveAttribute("aria-pressed", "true");
  await loops.getByRole("button", { name: "AIR" }).click();
  await expect(loops.getByRole("button", { name: "ENGINE" })).toHaveAttribute("aria-pressed", "false");
  await expect(loops.getByRole("button", { name: "AIR" })).toHaveAttribute("aria-pressed", "true");
});

test("SAF-02: a safety signal sounds the alarm; a reconnect doesn't ring it again; muted, nothing does", async ({ page, context, baseURL }) => {
  const { code } = await enterRoom(page, context, baseURL!, "ALARM TEST");
  await unlock(page);
  const before = await sounds(page);
  const p = connect(baseURL!);
  expect(await p.emit("room:join", { as: "player", code, displayName: "MOTH" })).toEqual({ ok: true });
  expect(await p.emit("safety:signal", { kind: "x" })).toEqual({ ok: true });
  const count = page.locator(".safety-indicator__count");
  await expect(count).toHaveText("1");
  await expect.poll(() => sounds(page)).toBeGreaterThan(before);

  // The link drops and comes back with a full sync of the same waiting signal: it doesn't ring again.
  const rang = await sounds(page);
  await context.setOffline(true);
  await expect(page.locator(".reconnect")).toBeVisible({ timeout: 15_000 });
  await context.setOffline(false);
  await page.getByRole("button", { name: "RETRY NOW" }).click({ timeout: 2000 }).catch(() => undefined);
  await expect(page.locator(".reconnect")).toHaveCount(0, { timeout: 20_000 });
  await expect(count).toHaveText("1");
  await page.waitForTimeout(300);
  expect(await sounds(page)).toBe(rang);

  // Muted, a new signal shows but plays nothing.
  await page.evaluate(() => localStorage.setItem("atl45.settings", JSON.stringify({ mute: true })));
  await page.reload();
  await expect(count).toHaveText("1");
  await unlock(page);
  expect(await p.emit("safety:signal", { kind: "pause" })).toEqual({ ok: true });
  await expect(count).toHaveText("2");
  await page.waitForTimeout(300);
  expect(await sounds(page)).toBe(0);
  p.socket.close();
});

test("C-03-audio-chip: AUDIO · TAP TO ENABLE until a tap, then what lands on the terminal stings; muted, it asks nothing", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL!, "LOUD ROOM");
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "LOUD ROOM" });
  await page.goto("/crew");
  const chip = page.getByRole("button", { name: "AUDIO · TAP TO ENABLE" });
  await expect(chip).toBeVisible();
  // The press unlocks audio and the chip goes at once, so the release lands on the page: no hit check for it.
  await chip.click({ force: true });
  await expect(chip).toHaveCount(0);

  // A demand takes the screen, with a sting.
  const before = await sounds(page);
  expect(await warden.emit("roll:demand", { seatIds: "all", request: { kind: "save", key: "fear", skillAllowed: false } })).toEqual({ ok: true, id: expect.any(String) });
  await expect(page.getByRole("heading", { name: "FEAR SAVE" })).toBeVisible();
  await expect.poll(() => sounds(page)).toBeGreaterThan(before);

  // Muted in this browser, a reload doesn't ask for audio at all.
  await page.evaluate(() => localStorage.setItem("atl45.settings", JSON.stringify({ mute: true })));
  await page.reload();
  await expect(page.getByRole("heading", { name: "FEAR SAVE" })).toBeVisible();
  await expect(chip).toHaveCount(0);
  for (const x of [warden, moth]) x.socket.close();
});

test("AUD-03 on the phones: the room's bed and stingers play, at the Warden's levels; a reload replays no stinger; an upload streams; muted, no stinger", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "SOUND ROOM");
  // An MP3 by its first bytes (the server sniffs them); the page asks to play it, whatever the browser makes of it.
  const res = await page.request.post(`/api/rooms/${roomId}/audio?name=DRONE.MP3&kind=bed`, { headers: { "content-type": "audio/mpeg" }, data: Buffer.concat([Buffer.from("ID3", "ascii"), Buffer.alloc(2048, 1)]) });
  expect(res.status()).toBe(201);
  const { trackId } = (await res.json()) as { trackId: string };
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "SOUND ROOM" });
  await page.goto("/crew");
  const chip = page.getByRole("button", { name: "AUDIO · TAP TO ENABLE" });
  await chip.click({ force: true });
  await expect(chip).toHaveCount(0);

  // The bed starts; a stinger plays over it.
  expect(await warden.emit("audio:bed", { trackId: "hum" })).toEqual({ ok: true });
  await expect.poll(() => sounds(page)).toBeGreaterThan(0);
  expect(await warden.emit("audio:bed", { trackId: null })).toEqual({ ok: true });
  const beforeSting = await sounds(page);
  expect(await warden.emit("audio:sting", { trackId: "klaxon" })).toMatchObject({ ok: true });
  await expect.poll(() => sounds(page)).toBeGreaterThan(beforeSting);

  // A reload syncs the last stinger but never plays it.
  await page.reload();
  await chip.click({ force: true });
  await expect(chip).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(await sounds(page)).toBe(0);

  // STINGERS at 0: an event's sound is silent too. The takeover is the sign the level landed first.
  expect(await warden.emit("audio:levels", { stings: 0 })).toEqual({ ok: true });
  expect(await warden.emit("event:broadcast", { templateKey: "custom", headline: "HULL BREACH", subline: "", body: "", mode: "takeover", severity: "danger", soundId: "klaxon" })).toMatchObject({ ok: true });
  await expect(page.getByRole("heading", { name: "HULL BREACH" })).toBeVisible();
  await page.waitForTimeout(300);
  expect(await sounds(page)).toBe(0);

  // An uploaded bed streams from its url, which the player learned only now.
  expect(await warden.emit("audio:bed", { trackId })).toEqual({ ok: true });
  await expect.poll(() => plays(page)).toEqual([expect.stringMatching(new RegExp(`^/uploads/${roomId}/[0-9a-f-]+[.]mp3$`))]);
  expect(await warden.emit("audio:bed", { trackId: null })).toEqual({ ok: true });

  // Muted in this browser, the Warden's stinger plays nothing.
  expect(await warden.emit("audio:levels", { stings: 100 })).toEqual({ ok: true });
  await page.evaluate(() => localStorage.setItem("atl45.settings", JSON.stringify({ mute: true })));
  await page.reload();
  // Muted, there's no chip to tap: a key is the gesture.
  await page.keyboard.press("Shift");
  await expect.poll(() => page.evaluate(() => navigator.userActivation.hasBeenActive)).toBe(true);
  expect(await warden.emit("audio:sting", { trackId: "klaxon" })).toMatchObject({ ok: true });
  expect(await warden.emit("roll:demand", { seatIds: "all", request: { kind: "save", key: "fear", skillAllowed: false } })).toMatchObject({ ok: true });
  await expect(page.getByRole("heading", { name: "FEAR SAVE" })).toBeVisible();
  await page.waitForTimeout(300);
  expect(await sounds(page)).toBe(0);
  for (const x of [warden, moth]) x.socket.close();
});

test("ATM-06: every takeover buzzes the phone, the alarming ones longer; a ticker doesn't", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL!, "BUZZ ROOM");
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "BUZZ ROOM" });
  await page.goto("/crew");
  await page.getByRole("button", { name: "AUDIO · TAP TO ENABLE" }).click({ force: true });
  const event = (headline: string, mode: string, severity: string) => ({ templateKey: "custom", headline, subline: "", body: "", mode, severity });

  // A ticker is no takeover: no buzz.
  expect(await warden.emit("event:broadcast", event("DISTANT SIGNAL", "ticker", "warn"))).toMatchObject({ ok: true });
  await expect(page.getByText("DISTANT SIGNAL").first()).toBeVisible();
  // A warning takeover: one short buzz; a danger one: the long pattern, once it takes the screen.
  expect(await warden.emit("event:broadcast", event("PRESSURE ALARM", "takeover", "warn"))).toMatchObject({ ok: true });
  const alarm = page.getByRole("dialog", { name: "PRESSURE ALARM" });
  await expect(alarm).toBeVisible();
  await expect.poll(() => buzzes(page)).toEqual([[120]]);
  expect(await warden.emit("event:broadcast", event("HULL BREACH", "takeover", "danger"))).toMatchObject({ ok: true });
  await alarm.getByRole("button", { name: "UNDERSTOOD" }).click();
  const breach = page.getByRole("dialog", { name: "HULL BREACH" });
  await expect(breach).toBeVisible();
  await expect.poll(() => buzzes(page)).toEqual([[120], [200, 80, 200]]);
  await breach.getByRole("button", { name: "UNDERSTOOD" }).click();
  // A demand takes the screen: a short buzz.
  expect(await warden.emit("roll:demand", { seatIds: "all", request: { kind: "save", key: "fear", skillAllowed: false } })).toMatchObject({ ok: true });
  await expect(page.getByRole("heading", { name: "FEAR SAVE" })).toBeVisible();
  await expect.poll(() => buzzes(page)).toEqual([[120], [200, 80, 200], [120]]);
  for (const x of [warden, moth]) x.socket.close();
});
