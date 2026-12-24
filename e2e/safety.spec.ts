import { expect, test, type Page } from "@playwright/test";
import { enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";

// C-03-safety against the built server (SAF-01…04): X-CARD and PAUSE after a 3 s UNDO, anonymous all the way to the
// Warden's socket; the Warden's answer as a ticker; the CHECK-IN once; lines and veils with an anonymous suggestion.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.15.${++n}` });
  offsiteGuard(page, baseURL!);
});

type Fact = { t: string; signal?: { id: string; kind: string; note: string }; level?: string; suggestion?: { kind: string; text: string }; checkin?: { id: string } | null };

/** A room with a seated Marine; this browser holds that seat, on the terminal. The Warden's safety facts are listed whole. */
async function aboard(page: Page, context: Parameters<typeof enterRoom>[1], baseURL: string, name: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL, name);
  const facts: Fact[] = [];
  const raw: string[] = [];
  warden.socket.on("room:event", (e: { fact: Fact }) => {
    if (e.fact.t.startsWith("safety:")) {
      facts.push(e.fact);
      raw.push(JSON.stringify(e));
    }
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL, code, "MOTH", "DESHAWN OKAFOR");
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: name });
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  const signals = () => facts.filter((f) => f.t === "safety:signal" && f.signal).map((f) => f.signal!);
  return { warden, moth, facts, raw, signals };
}

const open = async (page: Page, name = "SAFETY") => {
  await page.locator(".status-strip").getByRole("button", { name }).click();
  const panel = page.getByRole("dialog", { name: "SAFETY" });
  await expect(panel.getByRole("heading", { name: "SAFETY" })).toBeFocused();
  return panel;
};

test("C-03-safety: UNDO stops a signal; one sent reaches the Warden with its note and no sender; the answer is a ticker", async ({ page, context, baseURL }) => {
  const { warden, moth, raw, signals } = await aboard(page, context, baseURL!, "QUIET ROOM");
  const panel = await open(page);
  await expect(panel).toContainText("ANONYMOUS · THE WARDEN NEVER SEES WHO");

  // X-CARD, then UNDO inside the 3 s: nothing goes.
  await panel.getByRole("button", { name: /X-CARD/ }).click();
  await expect(panel.locator(".undo-bar")).toContainText("SENDING X-CARD");
  await expect(panel.locator(".undo-bar__count")).toHaveText("3 S");
  await panel.getByRole("button", { name: "UNDO" }).click();

  // PAUSE with a note, left to run: it is the only signal the Warden gets.
  await panel.getByLabel("OPTIONAL NOTE · ONLY THE WARDEN READS IT").fill("Too close to home");
  await panel.getByRole("button", { name: /PAUSE/ }).click();
  await expect(panel.locator(".undo-bar__count")).toHaveText("2 S");
  await expect(panel.locator(".undo-bar")).toContainText("PAUSE SENT", { timeout: 6000 });
  expect(signals()).toMatchObject([{ kind: "pause", note: "Too close to home" }]);
  // Anonymous on the Warden's own socket: no seat, no character, no callsign.
  for (const x of [moth.seen.seatId!, moth.characterId, "MOTH", "DESHAWN"]) expect(raw.join("")).not.toContain(x);

  // The Warden's answer reaches the table as a ticker, saying nobody's name.
  await panel.getByRole("button", { name: "Close" }).click();
  expect(await warden.emit("safety:ack", { signalId: signals()[0]!.id, ack: "break" })).toEqual({ ok: true });
  const ticker = page.locator(".ticker--safety");
  await expect(ticker).toContainText("TAKING A BREAK");
  await expect(ticker).toContainText("Nobody knows who asked.");
  await ticker.getByRole("button", { name: "Dismiss" }).click();
  await expect(ticker).toHaveCount(0);
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-safety: closing the panel while it counts sends the signal; UNDO is the only way back", async ({ page, context, baseURL }) => {
  const { warden, moth, signals } = await aboard(page, context, baseURL!, "NO TAKE-BACKS");
  const panel = await open(page);
  await panel.getByRole("button", { name: /X-CARD/ }).click();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect.poll(() => signals().map((s) => s.kind)).toEqual(["x"]);
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-safety: a signal counting as the page is put away goes, but a random while later, never next to the seat's drop", async ({ page, context, baseURL }) => {
  test.setTimeout(90_000);
  const { warden, moth, signals } = await aboard(page, context, baseURL!, "PUT AWAY");
  const panel = await open(page);
  await panel.getByRole("button", { name: /X-CARD/ }).click();
  await expect(panel.locator(".undo-bar")).toContainText("SENDING X-CARD");
  // The phone is locked mid-countdown (the page hidden): not UNDO, so it goes, held as a queued one is.
  const hidAt = Date.now();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(panel.locator(".undo-bar")).toContainText("X-CARD SENT", { timeout: 50_000 });
  expect(signals().map((s) => s.kind)).toEqual(["x"]);
  expect(Date.now() - hidAt).toBeGreaterThanOrEqual(9000);
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-safety: a signal queued while the link is down waits a random while after the rejoin, never landing next to it", async ({ page, context, baseURL }) => {
  test.setTimeout(120_000);
  // The page's link runs through these routes, so the test can cut it (character.spec's pattern).
  let cut = false;
  let link: { close: () => void } | null = null;
  let upgraded = false;
  await page.route(/\/socket\.io\//, (route) => (cut ? route.abort() : route.continue()));
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    if (cut) return ws.close();
    const server = ws.connectToServer();
    ws.onMessage((m) => {
      if (m === "5") upgraded = true;
      server.send(m);
    });
    server.onMessage((m) => ws.send(m));
    link = { close: () => (ws.close(), server.close()) };
  });
  const { warden, moth, signals } = await aboard(page, context, baseURL!, "BAD SIGNAL");
  // When the Warden hears the seat's link come back, and when the signal.
  const heard: { t: string; at: number }[] = [];
  warden.socket.on("room:event", (e: { fact: { t: string; connected?: boolean } }) => {
    if (e.fact.t === "safety:signal" || (e.fact.t === "seat:connection" && e.fact.connected)) heard.push({ t: e.fact.t, at: Date.now() });
  });
  await expect.poll(() => upgraded).toBe(true);
  // The page is the seat's only link, so the server marks it dropped, and back.
  moth.socket.close();
  const panel = await open(page);
  await panel.getByRole("button", { name: /X-CARD/ }).click();
  cut = true;
  link!.close();
  const carrier = page.getByRole("alertdialog", { name: "NO CARRIER" });
  // Past its UNDO the signal waits in the outbox.
  await expect(carrier.locator("dd").first()).toHaveText("1", { timeout: 8000 });
  cut = false;
  await expect(carrier).toBeHidden({ timeout: 20_000 });
  await expect.poll(() => heard.map((h) => h.t), { timeout: 10_000 }).toEqual(["seat:connection"]);
  await expect(page.getByRole("dialog", { name: "SAFETY" }).locator(".undo-bar")).toContainText("X-CARD SENT", { timeout: 50_000 });
  const [back, signal] = heard;
  expect(signal?.t).toBe("safety:signal");
  expect(signal!.at - back!.at).toBeGreaterThanOrEqual(9000);
  expect(signals().map((s) => s.kind)).toEqual(["x"]);
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-safety: the CHECK-IN marks SAFETY until it is answered, once, even across a reload; the tally is the Warden's", async ({ page, context, baseURL }) => {
  const { warden, moth, facts } = await aboard(page, context, baseURL!, "CHECK-IN");
  expect(await warden.emit("safety:checkin", { open: true })).toEqual({ ok: true });
  // The strip says so while this terminal hasn't answered.
  const strip = page.locator(".status-strip");
  await expect(strip.getByRole("button", { name: "CHECK-IN" }).locator(".status-dot")).toBeVisible();
  let panel = await open(page, "CHECK-IN");
  await expect(panel).toContainText("CHECK-IN · HOW ARE YOU?");
  await panel.getByRole("button", { name: /AMBER/ }).click();
  await expect(panel).toContainText("CHECK-IN · ANSWERED");
  await expect(panel.getByRole("button", { name: /GREEN/ })).toHaveCount(0);
  await expect.poll(() => facts.filter((f) => f.t === "safety:tally").map((f) => f.level)).toEqual(["amber"]);
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(strip.getByRole("button", { name: "SAFETY" })).toBeVisible();

  // A reload remembers it in this tab.
  await page.reload();
  await expect(strip.getByRole("button", { name: "SAFETY" })).toBeVisible();
  await expect(strip.getByRole("button", { name: "CHECK-IN" })).toHaveCount(0);
  // A tab that forgot (no storage) asks again; the server doesn't: a second answer is refused and reads as answered.
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  panel = await open(page, "CHECK-IN");
  await panel.getByRole("button", { name: /RED/ }).click();
  await expect(panel).toContainText("CHECK-IN · ANSWERED");
  expect(facts.filter((f) => f.t === "safety:tally").map((f) => f.level)).toEqual(["amber"]);
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-safety: lines and veils, an anonymous suggestion, and three a minute at most", async ({ page, context, baseURL }) => {
  const { warden, moth, facts, raw } = await aboard(page, context, baseURL!, "BOUNDARIES");
  let panel = await open(page);
  await expect(panel.locator(".kv-grid")).toContainText("None yet.");
  await panel.getByRole("button", { name: "Close" }).click();
  expect(await warden.emit("safety:lists", { lines: ["Harm to children"], veils: ["Spiders", "Suffocation"] })).toEqual({ ok: true });
  panel = await open(page);
  await expect(panel.locator(".lv-list li")).toHaveText(["Harm to children", "Spiders", "Suffocation"]);

  // A suggestion, as a veil: the Warden gets its words, never who.
  const suggest = async (text: string) => {
    await panel.getByRole("button", { name: "SUGGEST A LINE OR VEIL" }).click();
    await panel.getByRole("button", { name: "VEIL", exact: true }).click();
    await panel.getByLabel("TEXT", { exact: true }).fill(text);
    await panel.getByRole("button", { name: "SUGGEST", exact: true }).click();
  };
  await suggest("Drowning scenes");
  await expect(panel).toContainText("SUGGESTED");
  await expect.poll(() => facts.filter((f) => f.t === "safety:suggested").map((f) => f.suggestion)).toEqual([{ kind: "veil", text: "Drowning scenes", id: expect.any(String), ts: expect.any(Number) }]);
  for (const x of [moth.seen.seatId!, moth.characterId, "MOTH"]) expect(raw.join("")).not.toContain(x);

  // Signals and suggestions share three a minute per terminal: the fourth is refused, with another way to say it.
  await suggest("Teeth");
  await expect(panel).toContainText("SUGGESTED");
  await suggest("Hospitals");
  await expect(panel).toContainText("SUGGESTED");
  await panel.getByRole("button", { name: /X-CARD/ }).click();
  await expect(panel.locator(".inline-error")).toContainText("TOO MANY AT ONCE", { timeout: 6000 });
  await expect(panel.locator(".inline-error")).toContainText("tell the Warden directly");
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-safety: SAFETY is on every takeover and on C-02, and opens over it", async ({ page, context, baseURL }) => {
  const { warden, moth, signals } = await aboard(page, context, baseURL!, "ALWAYS THERE");
  // A wound takes the screen; its foot has SAFETY.
  expect(await warden.emit("damage:apply", { characterIds: [moth.characterId], amount: 1, woundType: "blunt", mode: "wounds" })).toMatchObject({ ok: true });
  const wound = page.getByRole("dialog", { name: /^BLUNT · D10 · \d$/ });
  await wound.getByRole("button", { name: "SAFETY" }).click();
  const panel = page.getByRole("dialog", { name: "SAFETY" });
  await expect(panel.getByRole("heading", { name: "SAFETY" })).toBeFocused();
  // Only the top layer takes input (external review F-07): the takeover under it and the page are inert, and Tab
  // never lands outside SAFETY (it may leave the page for the browser's own controls, as a modal dialog does).
  const layers = page.locator(".layer");
  await expect(layers).toHaveCount(2);
  await expect(layers.first()).toHaveJSProperty("inert", true);
  await expect(page.locator("#root")).toHaveJSProperty("inert", true);
  for (const key of ["Tab", "Tab", "Tab", "Tab", "Tab", "Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
    await page.keyboard.press(key);
    expect(await page.evaluate(() => {
      const a = document.activeElement;
      return !a || a === document.body || !![...document.querySelectorAll(".layer")].at(-1)?.contains(a);
    })).toBe(true);
  }
  await panel.getByRole("button", { name: /PAUSE/ }).click();
  await expect(panel.locator(".undo-bar")).toContainText("PAUSE SENT", { timeout: 6000 });
  expect(signals().map((s) => s.kind)).toEqual(["pause"]);
  // Closed, it leaves the takeover as it was, the focus back on SAFETY there.
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(wound.getByRole("button", { name: "SAFETY" })).toBeFocused();

  // Dead: NO SIGNAL has it too, and so does C-02, where it leads, in its header.
  await wound.getByRole("button", { name: "UNDERSTOOD" }).click();
  expect(await warden.emit("character:status", { characterId: moth.characterId, status: "dead" })).toEqual({ ok: true });
  const dead = page.getByRole("dialog", { name: "DESHAWN OKAFOR IS DEAD" });
  await expect(dead.getByRole("button", { name: "SAFETY" })).toBeVisible();
  await dead.getByRole("link", { name: "CREATE OR CLAIM A NEW CHARACTER" }).click();
  await page.locator(".wizard__head").getByRole("button", { name: "SAFETY" }).click();
  await expect(page.getByRole("dialog", { name: "SAFETY" })).toContainText("ANONYMOUS · THE WARDEN NEVER SEES WHO");
  for (const x of [warden, moth]) x.socket.close();
});
