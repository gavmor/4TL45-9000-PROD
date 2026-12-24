import { expect, test, type Page } from "@playwright/test";
import { connect, enterRoom, offsiteGuard } from "./console.js";

// C-01 · crew access against the built server (ACC-01, ACC-06): a player's browser from Home's JOIN to the terminal;
// the Warden's socket and plain sockets stage the table.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.8.${++n}` });
  offsiteGuard(page, baseURL!);
});

/** A room made at a desk (W-00 wants one), then a phone. */
async function room(page: Page, context: Parameters<typeof enterRoom>[1], baseURL: string, name: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const r = await enterRoom(page, context, baseURL, name);
  await page.setViewportSize({ width: 390, height: 844 });
  return r;
}

const form = (page: Page) => page.locator(".access-form");

test("C-01: from Home's JOIN to the terminal: boot, the code checked, a callsign, ACCESS GRANTED, then aboard", async ({ page, context, baseURL }) => {
  const { warden, code } = await room(page, context, baseURL!, "LONG HAUL");
  await page.goto("/");
  await page.getByRole("textbox", { name: "Character 1 of 6" }).click();
  await page.keyboard.type(code);
  await page.getByRole("button", { name: "JOIN" }).click();
  await expect(page).toHaveURL(`/join?code=${code}`);
  await expect(page).toHaveTitle("SHIP ACCESS · 4TL45-9000");
  // The boot self-test prints, and any key skips it.
  await expect(page.locator(".boot")).toContainText("CREW TERMINAL · BUILD");
  await page.keyboard.press("Space");
  // The invite's code is already in: the callsign is next.
  await expect(form(page)).toContainText(code);
  await page.getByRole("button", { name: "CONNECT" }).click();
  await expect(page.getByRole("alert")).toContainText("CALLSIGN REQUIRED");
  await page.getByLabel("CALLSIGN · WHAT THE TABLE CALLS YOU").fill("WREN");
  await page.getByRole("button", { name: "CONNECT" }).click();
  const granted = page.getByRole("status");
  await expect(granted).toContainText("ACCESS GRANTED");
  await expect(granted).toContainText("LONG HAUL · NO SESSION RUNNING.");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("WELCOME ABOARD");
  await expect.poll(() => warden.seen.seats.map((s) => s.displayName)).toContain("WREN");

  // A new seat has no character yet: CONTINUE leads to claim or create (C-02).
  await page.getByRole("link", { name: "CONTINUE" }).click();
  await expect(page).toHaveURL(/\/crew\/character$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("YOUR CHARACTER");
  await expect(page.locator(".wizard__count")).toHaveText(`WREN · ${code}`);
  // Home remembers the seat for REJOIN, which leads back here.
  await page.goto("/");
  await expect(page.getByRole("link", { name: "REJOIN LONG HAUL" })).toHaveAttribute("href", `/join?code=${code}`);
  warden.socket.close();
});

test("C-01: a wrong code says NO SUCH VESSEL; a paste fills the six cells; a saved seat rejoins, unless an invite names another room", async ({ page, context, baseURL }) => {
  const { warden, code } = await room(page, context, baseURL!, "SALT FLATS");
  await page.goto("/join");
  await page.keyboard.press("Escape"); // skips the boot
  const cells = page.getByRole("group", { name: "ACCESS CODE · 6 CHARACTERS" });
  await expect(cells.getByRole("textbox")).toHaveCount(6);
  await expect(cells.getByRole("textbox").first()).toBeFocused();
  await page.keyboard.type("ZZZZZZ");
  await page.getByRole("button", { name: "NEXT" }).click();
  await expect(page.getByRole("alert")).toContainText("NO SUCH VESSEL");
  // A paste lands whole, whatever cell it hits; lower case comes in upper.
  await cells.getByRole("textbox").first().evaluate((el, text) => {
    const data = new DataTransfer();
    data.setData("text", text);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, code.toLowerCase());
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "NEXT" }).click();
  await page.getByLabel("CALLSIGN · WHAT THE TABLE CALLS YOU").fill("SPARROW");
  await page.getByRole("button", { name: "CONNECT" }).click();
  await expect(page.getByRole("status")).toContainText("ACCESS GRANTED");

  // This browser holds a seat now: access offers it back.
  await page.goto("/join");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("WELCOME BACK");
  await expect(form(page)).toContainText("SALT FLATS");
  await expect(form(page)).toContainText(code);
  await expect(form(page)).toContainText("SPARROW");
  await page.getByRole("link", { name: "REJOIN" }).click();
  await expect(page.locator(".status-strip__name")).toHaveText("SPARROW");
  // An invite to another room wins over the saved seat.
  await page.goto("/join?code=QQQQQQ");
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("CALLSIGN · WHAT THE TABLE CALLS YOU")).toHaveValue("SPARROW");
  await expect(form(page)).toContainText("QQQQQQ");
  warden.socket.close();
});

test("C-01: a full ship says SHIP FULL; a kicked device says ACCESS REVOKED", async ({ page, context, baseURL }) => {
  const { warden, code } = await room(page, context, baseURL!, "PACKED HOLD");
  await page.goto(`/join?code=${code}`);
  await page.keyboard.press("Escape");
  await page.getByLabel("CALLSIGN · WHAT THE TABLE CALLS YOU").fill("NINE");
  // Eight crew aboard from elsewhere.
  const crew = [];
  for (let i = 0; i < 8; i++) {
    const p = connect(baseURL!);
    expect(await p.emit("room:join", { as: "player", code, displayName: `CREW ${i + 1}` })).toEqual({ ok: true });
    crew.push(p);
  }
  await page.getByRole("button", { name: "CONNECT" }).click();
  await expect(page.getByRole("alert")).toContainText("SHIP FULL");
  // A seat freed: this device gets in, is kicked, and the ban holds it out.
  crew.pop()!.socket.close();
  expect(await warden.emit("room:kick", { seatId: warden.seen.seats.find((s) => s.displayName === "CREW 8")!.id })).toEqual({ ok: true });
  await page.getByRole("button", { name: "CONNECT" }).click();
  await expect(page.getByRole("status")).toContainText("ACCESS GRANTED");
  await expect.poll(() => warden.seen.seats.find((s) => s.displayName === "NINE")?.id).toBeTruthy();
  expect(await warden.emit("room:kick", { seatId: warden.seen.seats.find((s) => s.displayName === "NINE")!.id })).toEqual({ ok: true });
  // The browser still offers the kicked seat (REJOIN would end on KICKED); a new seat is refused.
  await page.goto(`/join?code=${code}`);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "USE ANOTHER CODE" }).click();
  await page.keyboard.type(code);
  await page.getByRole("button", { name: "NEXT" }).click();
  await page.getByLabel("CALLSIGN · WHAT THE TABLE CALLS YOU").fill("NINE AGAIN");
  await page.getByRole("button", { name: "CONNECT" }).click();
  await expect(page.getByRole("alert")).toContainText("ACCESS REVOKED");
  for (const x of [warden, ...crew]) x.socket.close();
});

test("C-01: too many wrong codes hold NEXT with a countdown; REDUCE FX skips the boot", async ({ page, context, baseURL }) => {
  const { warden, code } = await room(page, context, baseURL!, "SLOW CLOCK");
  await page.evaluate(() => localStorage.setItem("atl45.settings", JSON.stringify({ reduceFx: true })));
  for (let i = 0; i < 12; i++) expect((await page.request.get(`/api/rooms/ZZZZZ${String.fromCharCode(65 + i)}`)).status()).toBe(404);
  await page.goto("/join");
  // No boot under REDUCE FX: the code comes first.
  await expect(page.getByRole("group", { name: "ACCESS CODE · 6 CHARACTERS" })).toBeVisible();
  await expect(page.locator(".boot")).toHaveCount(0);
  await page.keyboard.type(code);
  await page.getByRole("button", { name: "NEXT" }).click();
  await expect(page.getByRole("alert")).toContainText("TOO MANY TRIES");
  await expect(page.getByText(/^TRY AGAIN IN \d\d:\d\d$/)).toBeVisible();
  await expect(page.getByRole("button", { name: "NEXT" })).toBeDisabled();
  warden.socket.close();
});

test("C-01: a browser that can't keep a seat says so before taking one (external review F-08)", async ({ page, context, baseURL }) => {
  const { warden, code } = await room(page, context, baseURL!, "NO STORAGE");
  // Site storage refuses the seat (blocked site data, a full quota); the rest of the page still works.
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith("atl45.seat")) throw new DOMException("refused", "QuotaExceededError");
      return set.call(this, key, value);
    };
  });
  await page.goto(`/join?code=${code}`);
  await page.keyboard.press("Space");
  await page.getByLabel("CALLSIGN · WHAT THE TABLE CALLS YOU").fill("WREN");
  await page.getByRole("button", { name: "CONNECT" }).click();
  await expect(page.getByRole("alert")).toContainText("THIS BROWSER CAN'T KEEP A SEAT");
  await expect(page).toHaveURL(/\/join/);
  // No seat was taken for a browser that would lose it.
  expect(warden.seen.seats.some((s) => s.displayName === "WREN")).toBe(false);
  warden.socket.close();
});
