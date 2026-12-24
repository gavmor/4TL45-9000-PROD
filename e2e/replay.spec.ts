import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { enterRoom, seated, offsiteGuard } from "./console.js";
import { ROOMS, square, upload } from "./deck.js";

// W-09 · REPLAY's ARCHIVE (REP-02) against the built server: PAST SESSIONS from the room's log, newest first, with
// their date, length, events and deaths; THE FALLEN with the session they fell in and their High Score; the empty
// state; and the ways in (the rail's 7, the registry's REPLAY).

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.51.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("REP-02: the archive lists the ended sessions, newest first, and the fallen with their session and High Score", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "ARCHIVE");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await seated(baseURL!, code, "KAI", "LENA IBARRA", "scientist");

  // Nothing ended yet: the empty state leads to ROOM; 7 on the rail opens REPLAY, no longer LATER.
  await page.keyboard.press("7");
  await page.waitForURL(/\/replay$/);
  await expect(page.getByRole("heading", { name: "NO ENDED SESSIONS YET" })).toBeVisible();
  await expect(page.getByRole("link", { name: /GO TO ROOM/ })).toHaveAttribute("href", `/warden/room/${roomId}/room`);

  // Session 01: OKAFOR dies. Session 02: nothing. A third one still runs and isn't listed.
  for (const death of [true, false]) {
    expect(await warden.emit("session:start")).toEqual({ ok: true });
    if (death) expect(await warden.emit("character:status", { characterId: moth.characterId, status: "dead" })).toEqual({ ok: true });
    expect(await warden.emit("session:end", {})).toMatchObject({ ok: true });
  }
  expect(await warden.emit("session:start")).toEqual({ ok: true });

  await page.reload();
  const sessions = page.getByRole("region", { name: "PAST SESSIONS" });
  await expect(sessions.locator("tbody tr")).toHaveCount(2);
  await expect(sessions.locator("tbody tr td:first-child")).toHaveText(["02", "01"]);
  const today = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.now());
  await expect(sessions.locator("tbody tr").nth(1)).toContainText(today);
  await expect(sessions.locator("tbody tr td:nth-child(5)")).toHaveText(["0", "1"]);

  const fallen = page.getByRole("region", { name: "THE FALLEN" });
  await expect(fallen.locator(".fallen")).toHaveCount(1);
  await expect(fallen.locator(".fallen")).toContainText("DESHAWN OKAFOR");
  await expect(fallen.locator(".fallen__meta")).toHaveText("MARINE · DEAD · SESSION 01");

  // OPEN replays it, kept in the address; Esc comes back.
  await sessions.getByRole("button", { name: "Open session 01" }).click();
  await expect(page.getByRole("status").filter({ hasText: "READ ONLY · NOTHING HERE CHANGES THE ROOM" })).toBeVisible();
  await expect(page).toHaveURL(/\?session=01$/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "PAST SESSIONS" })).toBeVisible();

  // The registry's REPLAY opens the archive.
  await page.goto("/warden");
  await page.locator(".room-card").filter({ hasText: "ARCHIVE" }).getByRole("link", { name: "REPLAY" }).click();
  await page.waitForURL(`**/warden/room/${roomId}/replay`);
  warden.socket.close();
});

test("REP-01: the replay shows the room at the cursor, steps, jumps, plays and filters, and sends nothing", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "REPLAY");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;

  // Session 01: a roll, a reveal, an event, an anonymous X-CARD, a death; each a moment apart.
  expect(await warden.emit("session:start")).toEqual({ ok: true });
  const beats: [string, () => Promise<unknown>][] = [
    ["roll", () => moth.emit("roll:check", { characterId: moth.characterId, kind: "stat", key: "speed" })],
    ["reveal", () => warden.emit("zones:reveal", { zoneIds: [cargo], revealed: true })],
    ["event", () => warden.emit("event:broadcast", { templateKey: "custom", headline: "HULL BREACH", subline: "", body: "", mode: "takeover", severity: "danger", soundId: "klaxon" })],
    ["safety", () => moth.emit("safety:signal", { kind: "x" })],
    ["death", () => warden.emit("character:status", { characterId: moth.characterId, status: "dead" })]
  ];
  for (const [, beat] of beats) {
    await page.waitForTimeout(120);
    expect(await beat()).toMatchObject({ ok: true });
  }
  await page.waitForTimeout(120);
  expect(await warden.emit("session:end", {})).toMatchObject({ ok: true });

  // Every payload the console sends while replaying, on WebSocket frames and long-polling posts alike (the lesson of
  // recordWire): from the view's first paint on, no intent, only the link's own ping.
  const sent: string[] = [];
  page.on("websocket", (ws) => ws.on("framesent", (f) => sent.push(String(f.payload))));
  page.on("request", (req) => req.url().includes("/socket.io/") && req.method() === "POST" && sent.push(req.postData() ?? ""));
  await page.goto(`/warden/room/${roomId}/replay?session=01`);
  const status = page.locator(".replay-banner__state");
  await expect(status).toHaveText("READ ONLY · NOTHING HERE CHANGES THE ROOM");
  // The console's own join came before; the record starts with the replay.
  expect(sent.some((f) => f.includes('"room:join"'))).toBe(true);
  sent.length = 0;
  const map = page.getByRole("region", { name: "MAP AT THE CURSOR" });
  const feed = page.getByRole("region", { name: "AT THE CURSOR", exact: true });
  const crew = page.locator(".snap-card").filter({ hasText: "DESHAWN OKAFOR" });

  // At the start: nothing revealed, nothing logged, OKAFOR whole.
  await expect(map).toContainText("0 ZONES REVEALED");
  await expect(feed).toContainText("Nothing yet at this point of the session.");
  await expect(page.locator(".tl-mark--roll")).toHaveCount(1);
  await expect(page.locator(".tl-mark--death")).toHaveCount(1);

  // → steps to the roll; JUMP TO NEXT EVENT lands on the broadcast, the reveal applied on the way.
  await page.keyboard.press("ArrowRight");
  await expect(feed.locator(".feed-mark--cursor")).toContainText("DESHAWN OKAFOR");
  await page.getByRole("button", { name: "EVENT", exact: true }).click();
  await expect(feed.locator(".feed-mark--cursor")).toContainText("HULL BREACH");
  await expect(map).toContainText("1 ZONE REVEALED");
  // ← steps back past it: the reveal is the cursor again.
  await page.keyboard.press("ArrowLeft");
  await expect(feed.locator(".feed-mark--cursor")).not.toContainText("HULL BREACH");
  await expect(map).toContainText("1 ZONE REVEALED");

  // SHOW drops a lane from the timeline.
  await page.getByRole("group", { name: "Timeline filters" }).getByRole("button", { name: "ROLLS" }).click();
  await expect(page.locator(".tl-mark--roll")).toHaveCount(0);

  // Space plays at 4× to the end, then reads PAUSED; the end is the room as it ended: OKAFOR dead.
  await page.getByRole("button", { name: "4×" }).click();
  // Space on a focused button presses that button, as anywhere; from the timeline it plays.
  await page.getByRole("slider", { name: "Session timeline" }).focus();
  await page.keyboard.press(" ");
  await expect(status).toHaveText(/PLAYING · 4×|PAUSED/);
  await expect(status).toHaveText("PAUSED", { timeout: 10_000 });
  await expect(feed.locator(".feed-mark").first()).toContainText("SESSION 1 ENDED");
  await expect(feed).toContainText("DEAD");
  await expect(crew).toBeVisible();

  // Nothing was sent but the link's ping: the live room is untouched.
  expect(sent.filter((f) => /42\d*\["(?!net:ping)/.test(f))).toEqual([]);

  // REP-04: EXPORT TRANSCRIPT writes the session as the LOG reads it, timed from its start.
  const text = async (click: () => Promise<void>) => {
    const download = page.waitForEvent("download");
    await click();
    const file = await download;
    return { name: file.suggestedFilename(), body: readFileSync(await file.path(), "utf8") };
  };
  const transcript = await text(() => page.getByRole("button", { name: "EXPORT TRANSCRIPT" }).click());
  expect(transcript.name).toBe(`transcript-${code}-session-01.txt`);
  expect(transcript.body).toMatch(/^4TL45-9000 · REPLAY · SESSION 01 · TRANSCRIPT\n\n00:00:00 {2}/);
  expect(transcript.body).toContain("HULL BREACH");
  expect(transcript.body).toContain("DEAD");
  expect(transcript.body).not.toContain("[object");
  // LOG-03: the dock's LOG exports the session's whole log, dated.
  await page.getByRole("tab", { name: /LOG/ }).click();
  const dock = await text(() => page.locator(".dock").getByRole("button", { name: "EXPORT" }).click());
  expect(dock.name).toBe(`log-${code}-session-01.txt`);
  expect(dock.body).toMatch(/^4TL45-9000 · REPLAY · SESSION 01 · LOG\n\n\d{4}-\d\d-\d\d \d\d:\d\d:\d\d {2}SESSION 1 STARTED/);
  expect(dock.body).toContain("HULL BREACH");
  expect(dock.body).toContain("SESSION 1 ENDED");
  expect(dock.body).not.toContain("[object");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "PAST SESSIONS" })).toBeVisible();
  warden.socket.close();
});

test.describe("LOG-03 in a zone far from UTC", () => {
  // Whichever side of UTC's midnight the run falls on, this zone's day is another one: UTC+14 or UTC-12.
  test.use({ timezoneId: new Date().getUTCHours() >= 12 ? "Pacific/Kiritimati" : "Etc/GMT+12" });

  test("the dock's LOG EXPORT dates each line by the browser's own day, the clock beside it (audit A15)", async ({ page, context, baseURL }) => {
    const { warden, roomId } = await enterRoom(page, context, baseURL!, "FAR ZONE");
    expect(await warden.emit("session:start")).toEqual({ ok: true });
    await page.goto(`/warden/room/${roomId}/ops`);
    await page.locator(".dock").getByRole("tab", { name: /LOG/ }).click();
    const download = page.waitForEvent("download");
    await page.locator(".dock").getByRole("button", { name: "EXPORT" }).click();
    const body = readFileSync(await (await download).path(), "utf8");
    const today = await page.evaluate(() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    });
    expect(body).toContain(`\n\n${today} `);
    expect(body).toMatch(/\n\n\d{4}-\d\d-\d\d \d\d:\d\d:\d\d {2}SESSION 1 STARTED/);
    warden.socket.close();
  });
});

test("REP-03: RESUME FROM HERE, asked first and between sessions only, brings the table back to the cursor on every screen", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "RESUME");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;

  // Session 01: CARGO HOLD revealed, then OKAFOR dies.
  expect(await warden.emit("session:start")).toEqual({ ok: true });
  await page.waitForTimeout(120);
  expect(await warden.emit("zones:reveal", { zoneIds: [cargo], revealed: true })).toMatchObject({ ok: true });
  await page.waitForTimeout(120);
  expect(await warden.emit("character:status", { characterId: moth.characterId, status: "dead" })).toEqual({ ok: true });
  await page.waitForTimeout(120);
  expect(await warden.emit("session:end", {})).toMatchObject({ ok: true });

  // While a session runs, it waits.
  expect(await warden.emit("session:start")).toEqual({ ok: true });
  await page.goto(`/warden/room/${roomId}/replay?session=01`);
  const resume = page.getByRole("button", { name: "RESUME FROM HERE" });
  await expect(resume).toBeDisabled();
  await expect(resume).toHaveAttribute("title", "A session resumes from here only between sessions: end the live one first.");
  expect(await warden.emit("session:end", {})).toMatchObject({ ok: true });
  await expect(resume).toBeEnabled();

  // → steps to the reveal: OKAFOR still alive there. RESUME asks first; Esc keeps the room as it is.
  await page.getByRole("slider", { name: "Session timeline" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("region", { name: "MAP AT THE CURSOR" })).toContainText("1 ZONE REVEALED");
  await resume.click();
  const ask = page.getByRole("alertdialog", { name: /RESUME SESSION 01 FROM 00:00:0\d\?/ });
  await expect(ask).toContainText("the next session starts from here");
  await page.keyboard.press("Escape");
  await expect(ask).toBeHidden();
  await expect(page.locator(".replay-banner")).toBeVisible();

  // Confirmed: ROOM, where START SESSION follows; OKAFOR alive again on the phone, CARGO HOLD still shown to it.
  await resume.click();
  await ask.getByRole("button", { name: "RESUME FROM HERE" }).click();
  await page.waitForURL(`**/warden/room/${roomId}/room`);
  type Sync = { state: { characters: { id: string; status: string }[]; zones: { id: string }[] } };
  const sync = new Promise<Sync>((done) => moth.socket.on("state:full-sync", done));
  moth.socket.emit("state:resync", null, () => {});
  const { state } = await sync;
  expect(state.characters.find((c) => c.id === moth.characterId)?.status).toBe("active");
  expect(state.zones.map((z) => z.id)).toEqual([cargo]);
  // The Warden's LOG names the moment.
  await page.getByRole("tab", { name: /LOG/ }).click();
  await expect(page.locator(".dock")).toContainText(/RESUMED · SESSION 1 · 00:00:0\d/);
  moth.socket.close();
  warden.socket.close();
});
