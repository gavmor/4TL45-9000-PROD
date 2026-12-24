import { createRequire } from "node:module";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { enterRoom, holdOutgoing, offsiteGuard } from "./console.js";

// W-02 and the in-room frame (ACC-04…07, SAF-01…04, NET-03) against the built server: the Warden in the browser, a
// player on a plain Socket.IO client, as a phone would be. socket.io-client is the server's test dependency;
// Playwright runs specs as CommonJS, so __dirname is there.
type Ack = { ok: boolean; code?: string };
type Socket = { on(name: string, fn: (e: never) => void): void; emit(name: string, payload: unknown, ack: (a: Ack) => void): void; close(): void };
const { io } = createRequire(join(__dirname, "../apps/server/package.json"))("socket.io-client") as { io: (url: string, opts: object) => Socket };

// Each test its own address (see TRUST_PROXY in playwright.config.ts).
let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.1.${++n}` });
  offsiteGuard(page, baseURL!);
});

/** A player at the table: joins with the code and remembers the check-in it was asked. */
function player(baseURL: string) {
  const socket = io(baseURL, { transports: ["websocket"], forceNew: true });
  let checkinId: string | null = null;
  socket.on("room:event", (e: { fact: { t: string; checkin?: { id: string } | null } }) => {
    if (e.fact.t === "safety:checkin") checkinId = e.fact.checkin?.id ?? null;
  });
  const emit = (name: string, payload: unknown) => new Promise<Ack>((done) => socket.emit(name, payload, done));
  return { emit, close: () => socket.close(), checkin: () => checkinId };
}

async function enterNewRoom(page: Page, name: string) {
  await page.goto("/warden");
  await page.locator(".page-head").getByRole("button", { name: /NEW ROOM/ }).click();
  await page.keyboard.type(name);
  await page.getByRole("button", { name: /CREATE ROOM/ }).click();
  await page.locator(".room-card").filter({ hasText: name }).getByRole("link", { name: "ENTER" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/ROOM/);
  return (await page.locator(".sysbar__value--code").textContent())!;
}

test("W-02: the lobby, seats, settings and a session, live from the server", async ({ page, baseURL }) => {
  const code = await enterNewRoom(page, "DEAD MAN'S SWITCH");
  await expect(page).toHaveTitle("ROOM · 4TL45-9000");
  await expect(page.locator(".sysbar__room")).toHaveText("DEAD MAN'S SWITCH");
  await expect(page.getByRole("img", { name: `Room code ${code}` })).toBeVisible();
  await expect(page.getByRole("heading", { name: "NOBODY HAS JOINED YET" })).toBeVisible();
  await expect(page.locator(".seat-row--open")).toHaveCount(8);

  // A player joins from a phone: the seat appears, online.
  const moth = player(baseURL!);
  expect(await moth.emit("room:join", { as: "player", code, displayName: "MOTH" })).toEqual({ ok: true });
  const seat = page.locator(".seat-row").filter({ hasText: "MOTH" });
  await expect(seat).toContainText("ONLINE");
  await expect(page.locator(".sysbar")).toContainText("1/8");

  // Rename: a cancelled edit is forgotten, and focus comes back to RENAME.
  const rename = seat.getByRole("button", { name: "Rename MOTH" });
  await rename.click();
  await page.getByLabel("Seat name").fill("XYZ");
  await page.keyboard.press("Escape");
  await expect(rename).toBeFocused();
  await rename.click();
  await expect(page.getByLabel("Seat name")).toHaveValue("MOTH");
  // WARDEN is reserved; a name the server refuses (control characters only) says so; another name is saved.
  await page.getByLabel("Seat name").fill("warden");
  await expect(page.getByText("“WARDEN” IS RESERVED · PICK ANOTHER NAME")).toBeVisible();
  await page.getByLabel("Seat name").fill("\u0007");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: /THAT DIDN.T WORK/ })).toBeVisible();
  await page.getByLabel("Seat name").fill("HALBERD");
  await page.keyboard.press("Enter");
  await expect(page.locator(".seat-row").filter({ hasText: "HALBERD" })).toContainText("ONLINE");
  await expect(page.getByRole("button", { name: "Rename HALBERD" })).toBeFocused();

  // Settings are the room's: every change comes back from the server. A switch is named by its label alone.
  const lock = page.getByRole("switch", { name: "SHEET LOCK", exact: true });
  await expect(lock).toHaveAttribute("aria-checked", "false");
  await lock.click();
  await expect(lock).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "WARDEN ONLY" }).click();
  await expect(page.getByRole("button", { name: "WARDEN ONLY" })).toHaveAttribute("aria-pressed", "true");

  // SKILL LIST (issue #6): one a line, each once, saved on the server; a name over 40 characters holds SAVE.
  const skills = page.getByRole("textbox", { name: /SKILL LIST/ });
  const saveSkills = page.locator(".toggle-row").filter({ has: skills }).getByRole("button", { name: "SAVE" });
  await expect(saveSkills).toBeDisabled();
  await skills.fill(`Zero-G\n${"x".repeat(41)}`);
  await expect(skills).toHaveAttribute("aria-invalid", "true");
  await expect(saveSkills).toBeDisabled();
  await skills.fill(" Zero-G \nHacking\n\nzero-g");
  await expect(page.locator(".toggle-row").filter({ has: skills })).toContainText("2 / 100");
  await saveSkills.click();
  await expect(saveSkills).toBeDisabled();
  await page.reload();
  await expect(skills).toHaveValue("Zero-G\nHacking");

  // A session: START, the clock runs; END offers KEEP (a first session: not ticked) and ends it.
  await page.getByRole("button", { name: "START SESSION" }).click();
  await expect(page.locator(".sysbar .room-status")).toHaveText("LIVE");
  await expect(page.locator(".sysbar")).toContainText(/00:00:\d\d/);
  await page.getByRole("button", { name: "END SESSION" }).click();
  const end = page.getByRole("dialog", { name: "END SESSION 01?" });
  await expect(end.getByRole("switch", { name: "KEEP ROOM" })).toHaveAttribute("aria-checked", "false");
  await end.getByRole("button", { name: "END SESSION" }).click();
  await expect(page.locator(".sysbar .room-status")).toHaveText("ENDED");
  await expect(page.getByRole("button", { name: "START SESSION 02" })).toBeVisible();

  // KICK: in-page confirm; the seat goes, and with it the button that opened the panel, so focus lands on SEATS.
  await page.locator(".seat-row").filter({ hasText: "HALBERD" }).getByRole("button", { name: "Kick HALBERD" }).click();
  await page.getByRole("alertdialog", { name: "KICK HALBERD?" }).getByRole("button", { name: "KICK HALBERD" }).click();
  await expect(page.locator(".seat-row--open")).toHaveCount(8);
  await expect(page.locator("#seat-h")).toBeFocused();
  moth.close();
});

test("W-02: safety: anonymous signals in the dock, suggestions, lines & veils, and a check-in tally", async ({ page, baseURL }) => {
  const code = await enterNewRoom(page, "THE LONG DARK");
  const wren = player(baseURL!);
  expect(await wren.emit("room:join", { as: "player", code, displayName: "WREN" })).toEqual({ ok: true });

  // An X-CARD with a note: anonymous, pinned, counted in the system bar until SKIPPED.
  expect(await wren.emit("safety:signal", { kind: "x", note: "The thing in the vents." })).toEqual({ ok: true });
  const alert = page.locator(".safety-signal");
  await expect(alert).toContainText("X-CARD");
  await expect(alert).toContainText("ANONYMOUS · NEVER SHOWS WHO");
  await expect(alert).toContainText("The thing in the vents.");
  await expect(alert).not.toContainText("WREN");
  await expect(page.locator(".safety-indicator")).toHaveClass(/safety-indicator--waiting/);
  await page.keyboard.press("Shift+A");
  await expect(alert).toHaveCount(0);
  await expect(page.getByText("No signals waiting.")).toBeVisible();

  // Lines & veils: a draft, saved once; a suggestion accepted into it.
  await page.getByLabel("New line").fill("Spiders up close");
  await page.getByLabel("New line").press("Enter");
  expect(await wren.emit("safety:suggest", { kind: "veil", text: "Drowning" })).toEqual({ ok: true });
  await page.locator(".suggestion").filter({ hasText: "Drowning" }).getByRole("button", { name: "ACCEPT" }).click();
  await expect(page.getByText("Unsaved changes.")).toBeVisible();
  await page.getByRole("button", { name: "SAVE LISTS" }).click();
  await expect(page.getByText("Unsaved changes.")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".lv-list").first()).toContainText("Spiders up close");
  await expect(page.locator(".lv-list").nth(1)).toContainText("Drowning");

  // CHECK-IN: only the Warden sees the tally.
  await page.getByRole("button", { name: "OPEN CHECK-IN" }).click();
  await expect.poll(() => wren.checkin()).not.toBeNull();
  expect(await wren.emit("safety:reply", { checkinId: wren.checkin(), level: "green" })).toEqual({ ok: true });
  await expect(page.getByRole("img", { name: "1 green, 0 amber, 0 red, 0 waiting" })).toBeVisible();
  // Each answer is read whole ("1 GREEN 0 AMBER…"), not as the one digit that changed.
  await expect(page.locator(".tally__legend")).toHaveAttribute("aria-live", "polite");
  await expect(page.locator(".tally__legend")).toHaveAttribute("aria-atomic", "true");
  await page.getByRole("button", { name: "CLOSE CHECK-IN" }).click();
  await expect(page.getByRole("button", { name: "OPEN CHECK-IN" })).toBeVisible();

  // A full list (30 lines) has no room for a suggested line: ACCEPT waits until one goes.
  const add = page.getByLabel("New line");
  for (let i = 2; i <= 30; i++) {
    await add.fill(`Line ${i}`);
    await add.press("Enter");
  }
  await expect(add).toBeDisabled();
  expect(await wren.emit("safety:suggest", { kind: "line", text: "Spiders" })).toEqual({ ok: true });
  const accept = page.locator(".suggestion").filter({ hasText: "Spiders" }).getByRole("button", { name: "ACCEPT" });
  await expect(accept).toBeDisabled();
  await page.getByRole("button", { name: "Remove Line 2", exact: true }).click();
  await expect(accept).toBeEnabled();
  wren.close();
});

test("W-02: the invite takes the address the server offers, until the Warden turns it off", async ({ page }) => {
  await page.route("**/api/auth/me", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), lan: ["192.168.1.77"] } });
  });
  const code = await enterNewRoom(page, "HOME NETWORK");
  const port = new URL(page.url()).port;
  await page.keyboard.press("q");
  const qr = page.getByRole("dialog", { name: "INVITE" });
  const lan = qr.getByRole("switch", { name: "LOCAL NETWORK" });
  await expect(qr).toContainText(`192.168.1.77:${port}/?code=${code}`);
  await expect(lan).toHaveAttribute("aria-checked", "true");
  await lan.click();
  await expect(qr).toContainText(`127.0.0.1:${port}/?code=${code}`);
  await page.reload();
  await expect(page.getByText("LINK GOOD")).toBeVisible();
  await page.keyboard.press("q");
  await expect(qr).toContainText(`127.0.0.1:${port}/?code=${code}`);
  await expect(lan).toHaveAttribute("aria-checked", "false");
});

test("W-02: the invite: QR, copy, a regenerated code, and a deleted room that says so", async ({ page }) => {
  // This browser refuses the clipboard (plain http, or permission denied), and at first the old copy command too.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("denied")) } });
    const real = document.execCommand.bind(document);
    document.execCommand = (...args) => !(window as unknown as { noCopy?: boolean }).noCopy && real(...args);
    (window as unknown as { noCopy?: boolean }).noCopy = true;
  });
  const code = await enterNewRoom(page, "COLD STORAGE");
  await page.keyboard.press("q");
  const qr = page.getByRole("dialog", { name: "INVITE" });
  await expect(qr.getByRole("img", { name: `QR code for ${code}` })).toBeVisible();
  await expect(qr.locator("svg path")).toHaveAttribute("d", /^M\d+ \d+h1v1h-1z/);

  // LOCAL NETWORK: this console is open on the server's own PC (127.0.0.1), an address no phone can follow. The switch
  // puts the PC's network address, typed once and kept, in the link and the QR; this page's port comes with it.
  const port = new URL(page.url()).port;
  await expect(qr).toContainText(`127.0.0.1:${port}/?code=${code}`);
  const lan = qr.getByRole("switch", { name: "LOCAL NETWORK" });
  await expect(lan).toHaveAttribute("aria-checked", "false");
  const before = await qr.locator("svg path").getAttribute("d");
  await lan.click();
  const address = qr.getByLabel("This PC's network address");
  await address.fill("not an address!");
  await expect(qr.getByRole("alert")).toHaveText("That is not an address. Write it like 192.168.1.20 or 192.168.1.20:8080.");
  await expect(qr).toContainText(`127.0.0.1:${port}/?code=${code}`);
  // An address with its own port keeps it, a whole URL is taken as written, and this PC's own name is no address.
  await address.fill("192.168.1.20:9000");
  await expect(qr).toContainText(`192.168.1.20:9000/?code=${code}`);
  await address.fill("https://atlas.example/");
  await expect(qr).toContainText(`· atlas.example/?code=${code}`);
  await address.fill("localhost");
  await expect(qr.getByRole("alert")).toBeVisible();
  await expect(qr).toContainText(`127.0.0.1:${port}/?code=${code}`);
  await address.fill("192.168.1.20");
  await expect(qr).toContainText(`192.168.1.20:${port}/?code=${code}`);
  expect(await qr.locator("svg path").getAttribute("d")).not.toBe(before);
  await page.reload();
  // Q waits for the console: pressed before the page has loaded, it opens nothing.
  await expect(page.getByText("LINK GOOD")).toBeVisible();
  await page.keyboard.press("q");
  await expect(qr).toContainText(`192.168.1.20:${port}/?code=${code}`);
  await lan.click();
  await expect(qr).toContainText(`127.0.0.1:${port}/?code=${code}`);
  await page.keyboard.press("Escape");

  // COPY LINK says when it can't, instead of nothing; without the clipboard API it copies the old way.
  await page.getByRole("button", { name: /^COPY LINK/ }).click();
  await expect(page.locator(".console > [role=status]")).toHaveText("Couldn't copy. Select it by hand.");
  await page.evaluate(() => ((window as unknown as { noCopy?: boolean }).noCopy = false));
  await page.getByRole("button", { name: "Copy code" }).click();
  await expect(page.locator(".console > [role=status]")).toHaveText("Code copied.");

  // A refused REGENERATE says so; reopened, the panel starts clean; the next one goes through.
  await page.route("**/api/rooms/*/code", (route) => route.fulfill({ status: 500, json: {} }), { times: 1 });
  await page.getByRole("button", { name: "REGENERATE CODE" }).click();
  const regen = page.getByRole("alertdialog", { name: "REGENERATE THE CODE?" });
  await regen.getByRole("button", { name: "REGENERATE" }).click();
  await expect(regen.getByRole("alert")).toHaveText("Couldn't regenerate the code. Try again.");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "REGENERATE CODE" }).click();
  await expect(regen.getByRole("alert")).toHaveCount(0);
  await regen.getByRole("button", { name: "REGENERATE" }).click();
  await expect(page.locator(".sysbar__value--code")).not.toHaveText(code);
  // The new code can land before the panel closes, and an open panel stands the shortcuts down: Q waits for it.
  await expect(regen).toBeHidden();

  // Deleted from elsewhere (the registry, another tab) while its QR is open: the panel goes with it, and this console
  // never looks live again.
  await page.keyboard.press("q");
  await expect(qr).toBeVisible();
  const roomId = new URL(page.url()).pathname.split("/")[3]!;
  expect((await page.request.delete(`/api/rooms/${roomId}`)).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "THIS ROOM IS NO LONGER AVAILABLE" })).toBeVisible();
  await expect(qr).toHaveCount(0);
  // The closing panel hands nothing back: the rail and the dock stay out of reach (R-021).
  await expect(page.locator("#rail")).toHaveJSProperty("inert", true);
  await expect(page.locator(".console .dock")).toHaveJSProperty("inert", true);
  await expect(page.getByText(/^It was deleted from another browser at \d\d:\d\d\./)).toBeVisible();
  await expect(page.getByRole("link", { name: "BACK TO THE REGISTRY" })).toHaveAttribute("href", "/warden");
});

test("W-02 frame: AltGr's [ folds the rail, the dock tabs take arrows, and RECONNECTING's alert never ticks", async ({ page, context }) => {
  await enterNewRoom(page, "SIGNAL FROM KESSLER-4");
  const frame = page.locator(".console");
  await expect(frame).toHaveAttribute("data-rail", "expanded");
  // A Spanish keyboard types "[" with AltGr, which the browser reports as Ctrl+Alt; a real Ctrl+[ still stands down.
  const bracket = (init: { ctrlKey?: boolean; altKey?: boolean; modifierAltGraph?: boolean }) =>
    page.evaluate((i) => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "[", bubbles: true, ...i }));
      return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    }, init);
  await bracket({ ctrlKey: true, altKey: true, modifierAltGraph: true });
  await expect(frame).toHaveAttribute("data-rail", "collapsed");
  await bracket({ ctrlKey: true });
  await expect(frame).toHaveAttribute("data-rail", "collapsed");
  await page.keyboard.press("[");
  await expect(frame).toHaveAttribute("data-rail", "expanded");

  // The dock's tabs: one tab stop (COMMS, the first); arrows, Home and End move along them and select.
  const tab = (name: string) => page.getByRole("tab", { name });
  await expect(tab("COMMS")).toHaveAttribute("tabindex", "0");
  await tab("COMMS").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab("LOG")).toBeFocused();
  await expect(tab("LOG")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(tab("COMMS")).toBeFocused();
  await expect(page.getByRole("tabpanel", { name: "COMMS" })).toContainText("No messages here yet.");
  await page.keyboard.press("End");
  await expect(tab("NOTES")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tab("COMMS")).toBeFocused();
  await expect(tab("NOTES")).toHaveAttribute("tabindex", "-1");

  // The link drops: only the explanation is the alert, so RETRY IN's countdown is never re-announced.
  await context.setOffline(true);
  await expect(page.getByRole("alert")).toHaveText("The link to the server dropped. Edits made since then are queued and sent when it returns.", { timeout: 15_000 });
  await expect(page.locator(".reconnect")).toContainText("RETRY IN");
  await context.setOffline(false);
  // RETRY NOW redials at once, unless the backoff's own redial got there first and the panel is already gone.
  await page.getByRole("button", { name: "RETRY NOW" }).click({ timeout: 2000 }).catch(() => undefined);
  await expect(page.locator(".reconnect")).toHaveCount(0, { timeout: 20_000 });
});

test("W-02: lines added while SAVE LISTS is on its way stay, still unsaved (external review F-17)", async ({ page }) => {
  const hold = await holdOutgoing(page, "safety:lists");
  await enterNewRoom(page, "SLOW SIGNAL");
  await hold.ready();
  const add = page.getByLabel("New line");
  await add.fill("Spiders up close");
  await add.press("Enter");
  await page.getByRole("button", { name: "SAVE LISTS" }).click();
  await expect.poll(() => hold.count()).toBe(1);
  await add.fill("Vacuum");
  await add.press("Enter");
  hold.release();
  // The answer confirms the lists it sent; once the page has it, the line added since is still there, still unsaved.
  await expect.poll(() => hold.answered()).toBe(1);
  await page.waitForTimeout(300);
  await expect(page.locator(".lv-list").first()).toContainText("Vacuum");
  await expect(page.getByText("Unsaved changes.")).toBeVisible();
  await page.getByRole("button", { name: "SAVE LISTS" }).click();
  await expect(page.getByText("Unsaved changes.")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".lv-list").first()).toContainText("Spiders up close");
  await expect(page.locator(".lv-list").first()).toContainText("Vacuum");
});

test("W-02: DISMISS clears a suggestion on the server, for every console; ACCEPT clears it once the lists are saved (review D-02)", async ({ page, baseURL }) => {
  const code = await enterNewRoom(page, "QUIET VOTE");
  const wren = player(baseURL!);
  expect(await wren.emit("room:join", { as: "player", code, displayName: "WREN" })).toEqual({ ok: true });
  for (const text of ["Drowning", "Spiders"]) expect(await wren.emit("safety:suggest", { kind: "veil", text })).toEqual({ ok: true });
  const suggestion = (text: string) => page.locator(".suggestion").filter({ hasText: text });
  await suggestion("Drowning").getByRole("button", { name: "DISMISS" }).click();
  await expect(suggestion("Drowning")).toHaveCount(0);
  await suggestion("Spiders").getByRole("button", { name: "ACCEPT" }).click();
  await page.getByRole("button", { name: "SAVE LISTS" }).click();
  await expect(page.getByText("Unsaved changes.")).toHaveCount(0);
  // Another console sees the server's queue: nothing in this browser's storage keeps the dismissal.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator(".lv-list").nth(1)).toContainText("Spiders");
  await expect(page.getByText("No suggestions waiting.")).toBeVisible();
  wren.close();
});

test("NET-04: a ping unanswered for 5 s reads LINK POOR, with why in its tooltip; the next answer LINK GOOD and its latency", async ({ page, context, baseURL }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  // Every ping on the WebSocket is held: the first that goes there (on joining, or the one 10 s on) goes unanswered.
  const pings = await holdOutgoing(page, "net:ping");
  const { warden } = await enterRoom(page, context, baseURL!, "SLOW LINK");
  const link = page.locator(".conn-quality");
  await expect(link).toHaveText("LINK POOR", { timeout: 20_000 });
  await expect(link).toHaveClass(/conn-quality--poor/);
  await expect(link).toHaveAttribute("title", "NO ANSWER TO THE LAST PING");
  // The link answers again: the next ping, 10 s on, reads GOOD.
  pings.release();
  await expect(link).toHaveText("LINK GOOD", { timeout: 15_000 });
  await expect(link).toHaveClass(/conn-quality--good/);
  await expect(link).toHaveAttribute("title", /^LATENCY \d+ MS$/);
  warden.socket.close();
});
