import { expect, test } from "@playwright/test";
import { enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";
import { ROOMS, square, upload } from "./deck.js";

// C-03-log against the built server (LOG-01): the crew LOG from the room's event log as this seat may see it (the
// sync's tail, then each event as it arrives), newest first, filtered; safety lines name nobody.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.19.${++n}` });
  offsiteGuard(page, baseURL!);
});

test("C-03-log: what happened, from the sync and live, newest first, filtered; safety names nobody", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL!, "BLACK BOX");
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { health: { current: 10, max: 10 } } })).toEqual({ ok: true });
  // Before the page opens: a roll, which comes with the sync.
  expect(await moth.emit("roll:check", { characterId: moth.characterId, kind: "stat", key: "speed" })).toMatchObject({ ok: true });
  const roll = moth.seen.rolls.at(-1)!;
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "BLACK BOX" });
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  await page.keyboard.press("F4");
  const program = page.locator("#program-log");
  await expect(program.locator(".label")).toHaveText("NEWEST FIRST");
  const lines = program.locator(".log-line__text");
  const outcome = { critSuccess: "CRIT SUCCESS", success: "SUCCESS", failure: "FAILURE", critFailure: "CRIT FAILURE" }[roll.outcome as "success"];
  // Creation was rolled in the open too (CREATION · SPEED…); the check is its own line.
  await expect(lines.filter({ hasText: /^DESHAWN OKAFOR · SPEED/ })).toHaveText(new RegExp(`^DESHAWN OKAFOR · SPEED · ${outcome} · ${roll.total} vs < ${roll.target}`));

  // Live, newest on top: a hit, a Stress change from the Warden, a crewmate joining.
  expect(await warden.emit("damage:apply", { characterIds: [moth.characterId], amount: 3, woundType: "blunt" })).toMatchObject({ ok: true });
  await expect(lines.first()).toHaveText("DESHAWN OKAFOR · 3 BLUNT · −3 HEALTH");
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { stress: { current: 5, min: 2 } } })).toEqual({ ok: true });
  await expect(lines.first()).toHaveText("DESHAWN OKAFOR · STRESS 5");
  const brandt = await seated(baseURL!, code, "DRAYMAN", "TOMÁS BRANDT", "teamster");
  await expect(lines.filter({ hasText: "DRAYMAN joined" })).toHaveCount(1);

  // A signal answered by the Warden: a violet SAFETY line, nobody's name.
  const signal = new Promise<string>((done) => warden.socket.on("room:event", (e: { fact: { t: string; signal?: { id: string } } }) => e.fact.t === "safety:signal" && e.fact.signal && done(e.fact.signal.id)));
  expect(await moth.emit("safety:signal", { kind: "x", note: "" })).toMatchObject({ ok: true });
  const signalId = await signal;
  expect(await warden.emit("safety:ack", { signalId, ack: "skipped" })).toEqual({ ok: true });
  const safety = program.locator(".log-line--safety");
  await expect(safety).toHaveText(/SAFETY · CONTENT SKIPPED$/);
  await expect(safety).not.toContainText("OKAFOR");

  // Filters: ROLLS has the rolls alone; EVENTS everything else; COMMS nothing yet.
  await program.getByRole("button", { name: "ROLLS" }).click();
  await expect(lines.filter({ hasText: "3 BLUNT" })).toHaveCount(0);
  await expect(lines.filter({ hasText: /^DESHAWN OKAFOR · SPEED/ })).toHaveCount(1);
  await program.getByRole("button", { name: "EVENTS" }).click();
  await expect(lines.filter({ hasText: "SPEED" })).toHaveCount(0);
  await expect(lines.filter({ hasText: "DRAYMAN joined" })).toHaveCount(1);
  await expect(lines.filter({ hasText: "3 BLUNT" })).toHaveCount(1);
  await program.getByRole("button", { name: "COMMS" }).click();
  await expect(program).toContainText("Nothing here yet.");

  // A reload brings the same lines back, from the sync's tail.
  await program.getByRole("button", { name: "ALL" }).click();
  const before = await lines.allTextContents();
  await page.reload();
  await page.keyboard.press("F4");
  await expect(lines).toHaveText(before);
  for (const x of [warden, moth, brandt]) x.socket.close();
});

test("LOG-01 (M4): reveals, ship events and countdowns as lines; a hide and a Warden-only countdown on the Warden's alone", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "DECK LOG");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;
  const medbay = (await warden.emit("zone:save", { name: "MEDBAY", polygon: square(ROOMS.medbay) })).id!;
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.setViewportSize({ width: 390, height: 844 });
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "DECK LOG" });
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  await page.keyboard.press("F4");
  const lines = page.locator("#program-log .log-line__text");

  expect(await warden.emit("zones:reveal", { zoneIds: [cargo, medbay], revealed: true })).toEqual({ ok: true });
  await expect(lines.first()).toHaveText("REVEALED · CARGO HOLD · MEDBAY");
  expect(await warden.emit("event:broadcast", { templateKey: "power-loss", headline: "MAIN POWER OFFLINE", mode: "ticker", severity: "warn" })).toMatchObject({ ok: true });
  await expect(lines.first()).toHaveText("EVENT · MAIN POWER OFFLINE");
  const scram = (await warden.emit("timer:start", { label: "REACTOR SCRAM", durationMs: 600_000, visibility: "all" })).id!;
  await expect(lines.first()).toHaveText("TIMER · REACTOR SCRAM · 10:00 started");
  const o2 = (await warden.emit("timer:start", { label: "O2 CYCLE", durationMs: 900_000, visibility: "warden" })).id!;
  expect(await warden.emit("timer:pause", { timerId: o2, paused: true })).toEqual({ ok: true });
  expect(await warden.emit("zones:reveal", { zoneIds: [medbay], revealed: false })).toEqual({ ok: true });
  expect(await warden.emit("timer:extend", { timerId: scram, byMs: 60_000 })).toEqual({ ok: true });
  expect(await warden.emit("timer:pause", { timerId: scram, paused: true })).toEqual({ ok: true });
  await expect(lines.first()).toHaveText("TIMER · REACTOR SCRAM · paused");
  expect(await warden.emit("timer:stop", { timerId: scram })).toEqual({ ok: true });
  await expect(lines.first()).toHaveText("TIMER · REACTOR SCRAM · stopped");
  // The Warden's countdown and the hide never reached this phone; a shift has no line.
  await expect(lines.nth(1)).toHaveText("TIMER · REACTOR SCRAM · paused");
  await expect(lines.nth(2)).toHaveText("TIMER · REACTOR SCRAM · 10:00 started");
  await expect(page.locator("#program-log")).not.toContainText("O2 CYCLE");
  await expect(page.locator("#program-log")).not.toContainText("HIDDEN");
  // The same lines come back from the sync after a reload, judged by today's map: MEDBAY is hidden again, so its name
  // never resurfaces; the zones' tracing, replayed as shapes, is no reveal.
  await page.reload();
  await page.keyboard.press("F4");
  await expect(lines.first()).toHaveText("TIMER · REACTOR SCRAM · stopped");
  await expect(lines.filter({ hasText: "REVEALED" })).toHaveText(["REVEALED · CARGO HOLD"]);

  // The Warden's dock: everything, the Warden-only countdown grey.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/warden/room/${roomId}/ops`);
  await page.getByRole("tab", { name: "LOG" }).click();
  const dock = page.locator(".dock-log");
  await expect(dock.locator(".feed-mark").first()).toContainText("TIMER · REACTOR SCRAM · stopped");
  await expect(dock).toContainText("HIDDEN · MEDBAY");
  await expect(dock).toContainText("TIMER · REACTOR SCRAM · 10:00");
  await expect(dock.locator(".feed-mark--hidden").filter({ hasText: "O2 CYCLE" })).toHaveText([/TIMER · O2 CYCLE · paused/, /TIMER · O2 CYCLE · 15:00 · WARDEN ONLY/]);
});

test("LOG-01 (M5): a message's arrival, never its text, and the room's audio by name; an upload named on the Warden's alone", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "RADIO LOG");
  // An MP3 by its first bytes, as the server sniffs it.
  const res = await page.request.post(`/api/rooms/${roomId}/audio?name=VENT SCRAPE&kind=sting`, { headers: { "content-type": "audio/mpeg" }, data: Buffer.concat([Buffer.from("ID3", "ascii"), Buffer.alloc(2048, 1)]) });
  expect(res.status()).toBe(201);
  const { trackId } = (await res.json()) as { trackId: string };
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const kai = await seated(baseURL!, code, "KAI", "LENA IBARRA");
  const engineering = (await warden.emit("comms:channel-open", { name: "ENGINEERING", memberIds: [moth.seen.seatId, kai.seen.seatId] })).id!;
  const medical = (await warden.emit("comms:channel-open", { name: "MEDICAL", memberIds: [kai.seen.seatId] })).id!;
  await page.setViewportSize({ width: 390, height: 844 });
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "RADIO LOG" });
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  await page.keyboard.press("F4");
  const program = page.locator("#program-log");
  const lines = program.locator(".log-line__text");

  // Comms: who wrote, and where; a channel this seat isn't in leaves no line.
  expect(await kai.emit("comms:message", { channelId: medical, body: "Morphine count is low." })).toMatchObject({ ok: true });
  expect(await kai.emit("comms:message", { channelId: engineering, body: "Coolant flow is off." })).toMatchObject({ ok: true });
  await expect(lines.first()).toHaveText("LENA IBARRA in ENGINEERING");
  expect(await warden.emit("comms:message", { toSeatId: moth.seen.seatId, body: "The sample case is warm." })).toMatchObject({ ok: true });
  await expect(lines.first()).toHaveText("PRIVATE · WARDEN · new message");
  expect(await moth.emit("comms:message", { toSeatId: "warden", body: "Copy. Opening it." })).toMatchObject({ ok: true });
  await expect(lines.first()).toHaveText("PRIVATE · WARDEN · sent");

  // The room's audio: the bed by name, each stinger, an upload as a RECORDING, the bed stopped.
  expect(await warden.emit("audio:bed", { trackId: "hum" })).toEqual({ ok: true });
  await expect(lines.first()).toHaveText("AUDIO · BED · ENGINE HUM");
  expect(await warden.emit("audio:sting", { trackId: "klaxon" })).toMatchObject({ ok: true });
  await expect(lines.first()).toHaveText("AUDIO · KLAXON");
  expect(await warden.emit("audio:sting", { trackId })).toMatchObject({ ok: true });
  await expect(lines.first()).toHaveText("AUDIO · RECORDING");
  expect(await warden.emit("audio:bed", { trackId: null })).toEqual({ ok: true });
  await expect(lines.first()).toHaveText("AUDIO · BED STOPPED");
  for (const hidden of ["MEDICAL", "Morphine", "Coolant", "sample case", "VENT SCRAPE"]) await expect(program).not.toContainText(hidden);

  // COMMS holds the messages; EVENTS the audio.
  await program.getByRole("button", { name: "COMMS" }).click();
  await expect(lines).toHaveText(["PRIVATE · WARDEN · sent", "PRIVATE · WARDEN · new message", "LENA IBARRA in ENGINEERING"]);
  // A private line is amber, as the console's private lines are.
  await expect(program.locator(".log-line--private")).toHaveCount(2);
  await program.getByRole("button", { name: "EVENTS" }).click();
  await expect(lines.filter({ hasText: "AUDIO" })).toHaveText(["AUDIO · BED STOPPED", "AUDIO · RECORDING", "AUDIO · KLAXON", "AUDIO · BED · ENGINE HUM"]);
  await expect(lines.filter({ hasText: "PRIVATE" })).toHaveCount(0);

  // A reload brings them back from the sync's tail.
  await program.getByRole("button", { name: "ALL" }).click();
  const before = await lines.allTextContents();
  await page.reload();
  await page.keyboard.press("F4");
  await expect(lines).toHaveText(before);

  // The Warden's dock: every channel, each private line by its player, and the upload by its name.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/warden/room/${roomId}/ops`);
  await page.getByRole("tab", { name: "LOG" }).click();
  const dock = page.locator(".dock-log .feed-mark__text");
  await expect(dock.first()).toHaveText("AUDIO · BED STOPPED");
  await expect(dock.filter({ hasText: /^AUDIO · VENT SCRAPE$/ })).toHaveCount(1);
  await expect(dock.filter({ hasText: / in |^PRIVATE/ })).toHaveText(["PRIVATE · DESHAWN OKAFOR · new message", "PRIVATE · DESHAWN OKAFOR · sent", "LENA IBARRA in ENGINEERING", "LENA IBARRA in MEDICAL"]);
  for (const x of [warden, moth, kai]) x.socket.close();
});
