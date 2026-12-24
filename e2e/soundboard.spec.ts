import { expect, test } from "@playwright/test";
import { connect, enterRoom, offsiteGuard } from "./console.js";

// W-07 · SOUNDBOARD against the built server (AUD-03): the room's bed, its stingers, the bus levels and the uploads.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.57.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

type AudioFact = { t: string; bed?: { trackId: string; url: string | null } | null; sting?: { trackId: string; url: string | null }; levels?: { beds: number; stings: number } };
const audioOn = (socket: ReturnType<typeof connect>["socket"]) => {
  const got: AudioFact[] = [];
  socket.on("room:event", (e: { fact: AudioFact }) => /^(audio|track):/.test(e.fact.t) && got.push(e.fact));
  return got;
};
/** An MP3 by its first bytes (an ID3 tag), as the server sniffs it. */
const MP3 = Buffer.concat([Buffer.from("ID3", "ascii"), Buffer.alloc(2048, 1)]);

test("W-07 SOUNDBOARD: a bed and a stinger reach the players; a level goes on release; an upload asks its kind", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "SOUNDSTAGE");
  const player = connect(baseURL!);
  const toPlayer = audioOn(player.socket);
  expect(await player.emit("room:join", { as: "player", code, displayName: "ALPHA" })).toEqual({ ok: true });
  await page.goto(`/warden/room/${roomId}/events`);
  await page.getByRole("tab", { name: "SOUNDBOARD" }).click();

  // One bed at a time: PLAY turns into STOP; STOP ALL ends it.
  const stopAll = page.getByRole("button", { name: "STOP ALL" });
  await expect(stopAll).toBeDisabled();
  await page.getByRole("button", { name: "PLAY ENGINE HUM" }).click();
  await expect(page.locator(".bed-row--playing")).toContainText("ENGINE HUMPLAYING · LOOP");
  await expect.poll(() => toPlayer.at(-1)).toEqual({ t: "audio:bed", bed: { trackId: "hum", url: null } });
  await page.getByRole("button", { name: "PLAY AIR HANDLER" }).click();
  await expect(page.getByRole("button", { name: "STOP AIR HANDLER" })).toBeVisible();
  await expect(page.getByRole("button", { name: "PLAY ENGINE HUM" })).toBeVisible();
  await stopAll.click();
  await expect(page.locator(".bed-row--playing")).toHaveCount(0);
  await expect.poll(() => toPlayer.at(-1)).toEqual({ t: "audio:bed", bed: null });

  // A stinger is a one-shot for everyone.
  await page.getByRole("button", { name: /^KLAXON, play once/ }).click();
  await expect.poll(() => toPlayer.at(-1)?.sting?.trackId).toBe("klaxon");

  // A level goes out once, when the slider is let go.
  const beds = page.getByRole("slider", { name: "BEDS" });
  await beds.focus();
  const before = toPlayer.length;
  await page.keyboard.press("End");
  await expect(beds).toHaveValue("100");
  await page.keyboard.down("Home");
  await expect(page.locator(".bus-row__value").first()).toHaveText("0 %");
  expect(toPlayer.length).toBe(before);
  await page.keyboard.up("Home");
  await expect.poll(() => toPlayer.at(-1)).toEqual({ t: "audio:levels", levels: { beds: 0, stings: 100 } });

  // An upload: too big is refused here; a wrong type by the server; an MP3 asks BED or STINGER, then plays as that.
  const file = page.locator('input[type="file"]');
  await file.setInputFiles({ name: "huge.mp3", mimeType: "audio/mpeg", buffer: Buffer.alloc(8 * 1024 * 1024 + 1) });
  await expect(page.getByRole("alert")).toHaveText("TOO BIG · 8 MB AT MOST");
  await page.getByRole("button", { name: "DISMISS" }).click();
  await file.setInputFiles({ name: "notes.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("not a sound at all") });
  await page.getByRole("button", { name: "STINGER", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("NOT AN MP3 OR OGG FILE");
  await page.getByRole("button", { name: "DISMISS" }).click();
  await file.setInputFiles({ name: "vent_scrape.mp3", mimeType: "audio/mpeg", buffer: MP3 });
  await expect(page.locator(".upload-row")).toContainText("vent_scrape.mp3");
  await page.getByRole("group", { name: "PLAY IT AS" }).getByRole("button", { name: "STINGER", exact: true }).click();
  const uploaded = page.getByRole("button", { name: /^vent_scrape\.mp3, play once/ });
  await expect(uploaded).toContainText("UPLOAD · 0.1 MB");
  await expect(page.locator(".upload-row")).toHaveCount(0);
  await uploaded.click();
  await expect.poll(() => toPlayer.at(-1)?.sting?.url).toMatch(new RegExp(`^/uploads/${roomId}/.+\\.mp3$`));
  // The list of uploads is the Warden's: a player learns a file only when it plays.
  expect(toPlayer.some((f) => f.t === "track:added")).toBe(false);
  player.socket.close();
  warden.socket.close();
});
