import { expect, test } from "@playwright/test";
import { connect, cuttableLink, enterRoom, holdOutgoing, seated, offsiteGuard } from "./console.js";

// W-08 · NOTES and W-dock's LOG and NOTES tabs against the built server (NOT-01…03, LOG-02).

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.20.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("W-08: notes autosave, outlive a session and a reload, never reach a player; an older echo never eats newer typing", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "PRIVATE LOG");
  const held = await holdOutgoing(page, "notes:set");
  // 6 opens NOTES from the rail.
  await page.keyboard.press("6");
  await expect(page).toHaveURL(new RegExp(`/warden/room/${roomId}/notes$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/NOTES/);
  const text = page.getByLabel("Notes, up to 20 000 characters");
  const status = page.locator(".notes-editor .save-status");
  await expect(status).toHaveText("AUTOSAVES AS YOU TYPE");
  await held.ready();

  // A save on its way, held on the wire; typing goes on; the old save's echo lands and the newer text stays.
  await text.fill("BEATS: the airlock");
  await expect.poll(() => held.count()).toBe(1);
  await expect(status).toHaveText("SAVING…");
  await text.press("End");
  await page.keyboard.type(" is frozen");
  held.release();
  await expect.poll(() => held.answered()).toBeGreaterThan(0);
  await expect(text).toHaveValue("BEATS: the airlock is frozen");
  // The newer text saves after its own pause.
  await expect(status).toHaveText(/^SAVED \d\d:\d\d$/);
  await expect(page.locator(".notes-editor .char-count")).toHaveText("28 / 20 000");

  // Never in a player's payload; kept across END and START SESSION and a reload.
  const player = connect(baseURL!);
  const sync = new Promise<{ state: { notes: unknown[] } }>((done) => player.socket.on("state:full-sync", done));
  expect(await player.emit("room:join", { as: "player", code, displayName: "SNOOP" })).toEqual({ ok: true });
  expect((await sync).state.notes).toEqual([]);
  for (const intent of ["session:start", "session:end", "session:start"]) expect(await warden.emit(intent)).toEqual({ ok: true });
  await page.reload();
  await expect(text).toHaveValue("BEATS: the airlock is frozen");

  // NOT-02: the quick reference, two sections open, the rest a click away.
  const ref = page.getByRole("region", { name: "QUICK REFERENCE" });
  await expect(ref.getByRole("button", { name: "CHECKS" })).toHaveAttribute("aria-expanded", "true");
  await expect(ref).toContainText("90–99 always fails.");
  await expect(ref.getByText("At maximum wounds the character is dying.")).toBeHidden();
  await ref.getByRole("button", { name: "DEATH SAVE" }).click();
  await expect(ref.getByText("At maximum wounds the character is dying.")).toBeVisible();

  // The dock's NOTES tab is the same text; an edit there reaches this page's server copy, and FULL PAGE comes back.
  await page.goto(`/warden/room/${roomId}/ops`);
  await page.getByRole("tab", { name: "NOTES" }).click();
  const dock = page.getByRole("tabpanel").getByLabel("Warden notes");
  await expect(dock).toHaveValue("BEATS: the airlock is frozen");
  await dock.fill("Ross is alive.");
  await expect(page.locator(".dock-notes__head .save-status")).toHaveText(/^SAVED \d\d:\d\d$/);
  await page.getByRole("link", { name: /FULL PAGE/ }).click();
  await expect(text).toHaveValue("Ross is alive.");
  for (const x of [warden, player]) x.socket.close();
});

test("notes typed through a dropped link wait as ONE queued edit, and the last text is what the server gets (deep review R-006)", async ({ page, context, baseURL }) => {
  const link = await cuttableLink(page);
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "DEAD AIR");
  const saved: string[] = [];
  warden.socket.on("room:event", (e: { fact: { t: string; notes?: string } }) => void (e.fact.t === "notes:set" && saved.push(e.fact.notes ?? "")));
  await page.goto(`/warden/room/${roomId}/ops`);
  await link.ready();
  await page.getByRole("tab", { name: "NOTES" }).click();
  const dock = page.getByRole("tabpanel").getByLabel("Warden notes");

  // The dock stays usable while the console redials: three pauses in the typing, three autosaves, one queued edit.
  link.cut();
  const reconnect = page.locator(".reconnect");
  await expect(reconnect).toBeVisible();
  for (const text of ["A", "A B", "A B C"]) {
    await dock.fill(text);
    // Past the 800 ms pause that sends a save.
    await page.waitForTimeout(1100);
    await expect(reconnect.locator(".readout-list dd").first()).toHaveText("1");
  }
  link.restore();
  await expect(reconnect).toBeHidden({ timeout: 20_000 });
  await expect(page.locator(".dock-notes__head .save-status")).toHaveText(/^SAVED \d\d:\d\d$/);
  expect(saved).toEqual(["A B C"]);
  warden.socket.close();
});

test("NOT-03: several named notes: NEW NOTE, tabs, RENAME, DELETE asked first; the dock follows the open one; a player sees none", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "MANY NOTES");
  const player = connect(baseURL!);
  const heard: string[] = [];
  player.socket.on("room:event", (e: unknown) => heard.push(JSON.stringify(e)));
  expect(await player.emit("room:join", { as: "player", code, displayName: "SNOOP" })).toEqual({ ok: true });
  await page.keyboard.press("6");
  const tabs = page.getByRole("tablist", { name: "Notes" }).getByRole("tab");
  const text = page.getByLabel("Notes, up to 20 000 characters");
  const status = page.locator(".notes-editor .save-status");
  // A room starts with one note; the last one can't be deleted.
  await expect(tabs).toHaveText(["NOTE 1"]);
  await expect(page.getByRole("button", { name: "Delete NOTE 1" })).toBeDisabled();
  await text.fill("SESSION 02 · DEAD MAN'S SWITCH");
  await expect(status).toHaveText(/^SAVED \d\d:\d\d$/);

  // NEW NOTE opens it, empty.
  await page.getByRole("button", { name: "NEW NOTE" }).click();
  await expect(tabs).toHaveText(["NOTE 1", "NOTE 2"]);
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(text).toHaveValue("");
  // Typing, then another tab before the pause: the text is sent on the way out, not lost.
  await text.fill("Ross reset the switch three times.");
  await tabs.first().click();
  await expect(text).toHaveValue("SESSION 02 · DEAD MAN'S SWITCH");
  // The arrow keys walk the tabs.
  await tabs.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused();
  await expect(text).toHaveValue("Ross reset the switch three times.");

  // RENAME, in its own dialog.
  await page.getByRole("button", { name: "Rename NOTE 2" }).click();
  const rename = page.getByRole("dialog", { name: "RENAME NOTE" });
  await rename.getByLabel("NAME · ≤ 30").fill("ROSS IN B1");
  await rename.getByRole("button", { name: /SAVE/ }).click();
  await expect(rename).toBeHidden();
  await expect(tabs).toHaveText(["NOTE 1", "ROSS IN B1"]);

  // A reload keeps both, the second's text included (it went out when the tab changed).
  await page.reload();
  await expect(tabs).toHaveText(["NOTE 1", "ROSS IN B1"]);
  await tabs.nth(1).click();
  await expect(text).toHaveValue("Ross reset the switch three times.");

  // The dock edits the note open here, and its menu picks another.
  await page.keyboard.press("1");
  await expect(page).toHaveURL(new RegExp(`/warden/room/${roomId}/ops$`));
  await page.getByRole("tab", { name: "NOTES" }).click();
  const dock = page.getByRole("tabpanel").getByLabel("Warden notes");
  await expect(dock).toHaveValue("Ross reset the switch three times.");
  const pick = page.getByRole("tabpanel").getByRole("combobox", { name: "Note" });
  await expect(pick).toHaveValue(/.+/);
  await pick.selectOption({ label: "NOTE 1" });
  await expect(dock).toHaveValue("SESSION 02 · DEAD MAN'S SWITCH");

  // DELETE asks first; CANCEL keeps it; DELETE drops it and the first one opens.
  await page.keyboard.press("6");
  await tabs.nth(1).click();
  await page.getByRole("button", { name: "Delete ROSS IN B1" }).click();
  const ask = page.getByRole("alertdialog", { name: "DELETE ROSS IN B1?" });
  await ask.getByRole("button", { name: /CANCEL/ }).click();
  await expect(tabs).toHaveText(["NOTE 1", "ROSS IN B1"]);
  await page.getByRole("button", { name: "Delete ROSS IN B1" }).click();
  await ask.getByRole("button", { name: "DELETE" }).click();
  await expect(tabs).toHaveText(["NOTE 1"]);
  await expect(text).toHaveValue("SESSION 02 · DEAD MAN'S SWITCH");

  // None of it ever reached the player.
  for (const secret of ["DEAD MAN", "ROSS", "three times", "note:"]) expect(heard.filter((x) => x.includes(secret))).toEqual([]);
  for (const x of [warden, player]) x.socket.close();
});

test("W-08: in Spanish, the page and its quick reference", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "NOTAS");
  await page.evaluate(() => localStorage.setItem("atl45.locale", "es"));
  await page.goto(`/warden/room/${roomId}/notes`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/NOTAS/);
  await expect(page.locator(".module-head__meta")).toContainText("PRIVADAS · NUNCA SE MUESTRAN A LOS JUGADORES");
  await expect(page.getByRole("region", { name: "REFERENCIA RÁPIDA" })).toContainText("90–99 siempre falla.");
  warden.socket.close();
});

test("W-dock LOG: the Warden's log, unfiltered: hidden rolls grey, the crew's rolls, anonymous safety, filters, a reload", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "BLACK BOX");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/ops`);
  // COMMS is the dock's first tab; LOG is the second.
  await page.getByRole("tab", { name: "LOG" }).click();
  await expect(page.getByRole("tab", { name: "LOG" })).toHaveAttribute("aria-selected", "true");
  const lines = page.locator(".dock-log .feed-mark");

  expect(await warden.emit("roll:free", { formula: "2d10+3", visibility: "warden" })).toMatchObject({ ok: true });
  const hidden = lines.filter({ hasText: "HIDDEN ROLL" });
  await expect(hidden).toHaveClass(/feed-mark--hidden/);
  await expect(hidden).toHaveText(new RegExp(`2d10\\+3 → .*${warden.seen.rolls.at(-1)!.total} · HIDDEN$`));

  expect(await moth.emit("roll:check", { characterId: moth.characterId, kind: "stat", key: "speed" })).toMatchObject({ ok: true });
  await expect(lines.first()).toContainText("DESHAWN OKAFOR · SPEED");

  const signal = new Promise<string>((done) => warden.socket.on("room:event", (e: { fact: { t: string; signal?: { id: string } } }) => e.fact.t === "safety:signal" && e.fact.signal && done(e.fact.signal.id)));
  expect(await moth.emit("safety:signal", { kind: "x" })).toEqual({ ok: true });
  expect(await warden.emit("safety:ack", { signalId: await signal, ack: "skipped" })).toEqual({ ok: true });
  const safety = lines.filter({ hasText: "SAFETY" });
  await expect(safety).toHaveText([/SAFETY · X-CARD · CONTENT SKIPPED$/, /SAFETY · X-CARD$/]);
  await expect(safety.first()).toHaveClass(/feed-mark--safety/);
  await expect(safety).not.toContainText(["MOTH"]);

  // ROLLS keeps the rolls; EVENTS has the safety lines and no roll.
  const seg = page.locator(".dock-tab .seg");
  await seg.getByRole("button", { name: "ROLLS" }).click();
  await expect(lines.filter({ hasText: "SAFETY" })).toHaveCount(0);
  await expect(hidden).toBeVisible();
  await seg.getByRole("button", { name: "EVENTS" }).click();
  await expect(safety).toHaveCount(2);
  await expect(hidden).toHaveCount(0);

  // A reload rebuilds it from the server's log.
  await page.reload();
  await page.getByRole("tab", { name: "LOG" }).click();
  await expect(hidden).toHaveClass(/feed-mark--hidden/);
  await expect(safety).toHaveCount(2);
  for (const x of [warden, moth]) x.socket.close();
});
