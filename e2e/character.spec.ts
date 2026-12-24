import { expect, test, type Page } from "@playwright/test";
import { connect, cuttableLink, enterRoom, holdOutgoing, seated, offsiteGuard, saveSeat } from "./console.js";

// C-02 · claim or create on a phone, against the built server with e2e/bare-pack.mjs (typed skills and kit: it has no
// catalog or tables; those are crew-catalog.spec's). The Warden's socket stages the table.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.10.${++n}` });
  offsiteGuard(page, baseURL!);
});

/** A room, and this browser in a new seat with no character, as C-01 leaves it. */
async function newSeat(page: Page, context: Parameters<typeof enterRoom>[1], baseURL: string, name: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL, name);
  await page.setViewportSize({ width: 390, height: 844 });
  const me = connect(baseURL);
  expect(await me.emit("room:join", { as: "player", code, displayName: "WREN" })).toEqual({ ok: true });
  await expect.poll(() => me.seen.resumeToken).toBeTruthy();
  await saveSeat(page, { code, resumeToken: me.seen.resumeToken, callsign: "WREN", roomName: name });
  me.socket.close();
  return { warden, code };
}

/** A character the Warden rolled ahead and left for a player to claim. */
async function preRolled(warden: Awaited<ReturnType<typeof enterRoom>>["warden"], baseURL: string, code: string, name: string) {
  const temp = await seated(baseURL, code, "TEMP", name, "teamster");
  expect(await warden.emit("character:assign", { characterId: temp.characterId, seatId: null })).toEqual({ ok: true });
  expect(await warden.emit("character:update", { characterId: temp.characterId, patch: { claimable: true } })).toEqual({ ok: true });
  temp.socket.close();
  return temp.characterId;
}

const step = (page: Page, n: number) => expect(page.locator(".step-title")).toContainText(`STEP ${n} OF 9`);
const next = (page: Page) => page.getByRole("button", { name: "NEXT" }).click();

test("C-02: CREATE runs the nine steps, every die the server's; a skill gap under SHEET LOCK holds COMMIT; then the terminal", async ({ page, context, baseURL }) => {
  const { warden } = await newSeat(page, context, baseURL!, "FRESH START");
  expect(await warden.emit("room:settings", { sheetLock: true, skills: ["Zero-G", "Hacking"] })).toEqual({ ok: true });
  await page.goto("/crew/character");
  await expect(page).toHaveTitle("CHARACTER · 4TL45-9000");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("YOUR CHARACTER");
  await expect(page.locator(".wizard__count")).toContainText("WREN");
  await expect(page.getByText("NONE READY")).toBeVisible();
  await page.getByRole("button", { name: "CREATE A CHARACTER" }).click();

  // 1 · STATS. BACK from here leaves for the terminal, which offers to continue.
  await step(page, 1);
  await expect(page.locator("#step-h")).toBeFocused();
  await expect(page.locator(".dice-line__value")).toHaveText(["—", "—", "—", "—"]);
  await expect(page.getByRole("button", { name: "NEXT" })).toBeDisabled();
  await page.getByRole("link", { name: "BACK" }).click();
  await expect(page).toHaveURL(/\/crew$/);
  await expect(page.locator(".program--crew")).toContainText("CHARACTER IN CREATION");
  await page.getByRole("link", { name: "CONTINUE CREATION" }).click();
  await step(page, 1);
  await page.getByRole("button", { name: "ROLL STATS" }).click();
  await expect(page.getByText("ROLLED IN THE OPEN")).toBeVisible();
  await expect(page.locator(".dice-line__value")).toHaveText([/^\d+$/, /^\d+$/, /^\d+$/, /^\d+$/]);
  await expect(page.locator(".dice-line__dice").first()).toHaveText(/^\d+\+\d+ \+25$/);
  await next(page);

  // 2 · SAVES, 3 · CLASS (the Marine has no stat to pick), 4 · HEALTH.
  await step(page, 2);
  await page.getByRole("button", { name: "ROLL SAVES" }).click();
  await expect(page.getByRole("button", { name: "NEXT" })).toBeEnabled();
  await next(page);
  await step(page, 3);
  await page.getByRole("button", { name: /MARINE/ }).click();
  await expect(page.getByRole("button", { name: /MARINE/ })).toHaveAttribute("aria-pressed", "true");
  await next(page);
  await step(page, 4);
  await page.getByRole("button", { name: "ROLL HEALTH" }).click();
  await expect(page.locator(".dice-tray .die--kept")).toHaveText(/^\d+$/);
  await next(page);

  // 5 · SKILLS typed (no catalog): two of the three for now.
  await step(page, 5);
  const rows = page.getByRole("combobox", { name: "SKILL" });
  // Issues #6 and #7: the Warden's SKILL LIST shows under the field once it has the focus, and a tap fills it; it is
  // never enforced ("Rigging" is on no list and still saves).
  await rows.nth(1).focus();
  const known = page.getByRole("listbox", { name: "Known skills" });
  await expect(known.getByRole("option")).toHaveText(["Hacking", "Zero-G"]);
  await known.getByRole("option", { name: "Zero-G" }).click();
  await expect(rows.nth(1)).toHaveValue("Zero-G");
  await expect(known).toBeHidden();
  await rows.nth(0).fill("Rigging");
  await next(page);

  // 6 · KIT typed (no tables).
  await step(page, 6);
  await page.getByRole("textbox", { name: "Armor name" }).fill("Plate");
  await page.getByRole("spinbutton", { name: "AP" }).fill("4");
  await page.getByRole("textbox", { name: "Weapon" }).fill("Flare gun");
  await page.getByRole("textbox", { name: "Damage" }).fill("not dice");
  await expect(page.getByText("NOT A DICE FORMULA")).toBeVisible();
  await expect(page.getByRole("button", { name: "NEXT" })).toBeDisabled();
  await page.getByRole("textbox", { name: "Damage" }).fill("1d10");
  await page.getByRole("textbox", { name: "Item" }).fill("Medkit");
  await page.getByRole("textbox", { name: "TRINKET", exact: true }).fill("A wind-up mouse");
  await page.getByRole("textbox", { name: "PATCH", exact: true }).fill("Spores");
  await next(page);

  // 7 · CREDITS, 8 · IDENTITY.
  await step(page, 7);
  await page.getByRole("button", { name: "ROLL CREDITS" }).click();
  await expect(page.locator(".dice-tray .die--kept")).toHaveText(/^\d+CR$/);
  await next(page);
  await step(page, 8);
  await page.getByLabel("NAME", { exact: true }).fill("Orla Vance");
  await page.getByLabel("PRONOUNS").fill("she/her");
  await next(page);

  // 9 · REVIEW: under SHEET LOCK the skills must match the class's package; the gap links back to step 5.
  await step(page, 9);
  await expect(page.locator(".claim-card__name")).toHaveText("Orla Vance");
  await expect(page.getByText("SHEET LOCK IS ON · SKILLS MUST ADD UP")).toBeVisible();
  await expect(page.locator(".budget__count")).toHaveText("1 PICK MISSING");
  await expect(page.getByRole("button", { name: "COMMIT · HELD" })).toBeDisabled();
  await page.getByRole("link", { name: "Step 5 · 1 bonus pick left" }).click();
  await step(page, 5);
  await page.getByRole("combobox", { name: "SKILL" }).nth(2).fill("Leadership");
  for (const n of [6, 7, 8, 9]) {
    await next(page);
    await step(page, n);
  }
  await expect(page.getByText("All nine steps are complete.")).toBeVisible();
  await page.getByRole("button", { name: "COMMIT", exact: true }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("COMMITTED");
  await expect(page.getByRole("status")).toContainText("CHARACTER COMMITTED");
  await expect(page.getByRole("status")).toContainText("Orla Vance · MARINE");
  await page.getByRole("link", { name: "OPEN THE TERMINAL" }).click();
  await expect(page.locator(".crew-id__name")).toHaveText("Orla Vance");
  await expect(page.locator(".crew-file")).toContainText("PLATE");
  await expect(page.locator(".skill-tag")).toHaveCount(3);
  warden.socket.close();
});

test("C-02: CLAIM takes a pre-rolled character into the seat; a seat that has its character is sent to the terminal", async ({ page, context, baseURL }) => {
  const { warden, code } = await newSeat(page, context, baseURL!, "SPARE BUNKS");
  await preRolled(warden, baseURL!, code, "JUNO PRATT");
  await page.goto("/crew/character");
  const card = page.locator(".claim-card").filter({ hasText: "JUNO PRATT" });
  await expect(card).toContainText("TEAMSTER");
  await card.getByRole("button", { name: "CLAIM" }).click();
  await expect(page).toHaveURL(/\/crew$/);
  await expect(page.locator(".crew-id__name")).toHaveText("JUNO PRATT");
  // With a character in the seat, this page has nothing to do.
  await page.goto("/crew/character");
  await expect(page).toHaveURL(/\/crew$/);
  warden.socket.close();
});

test("C-02: a character another player claims first is greyed out beside a refusal that names it", async ({ page, context, baseURL }) => {
  const hold = await holdOutgoing(page, "character:claim");
  const { warden, code } = await newSeat(page, context, baseURL!, "CROWDED HOLD");
  const id = await preRolled(warden, baseURL!, code, "KOS-2");
  await page.goto("/crew/character");
  await hold.ready();
  const card = page.locator(".claim-card").filter({ hasText: "KOS-2" });
  await card.getByRole("button", { name: "CLAIM" }).click();
  await expect.poll(() => hold.count()).toBe(1);
  // Someone else's claim lands while this one is on its way.
  const rival = connect(baseURL!);
  expect(await rival.emit("room:join", { as: "player", code, displayName: "RIVAL" })).toEqual({ ok: true });
  expect(await rival.emit("character:claim", { characterId: id })).toEqual({ ok: true });
  hold.release();
  await expect(page.getByRole("alert")).toContainText("THAT CHARACTER WAS JUST CLAIMED");
  await expect(page.getByRole("alert")).toContainText("Someone else took KOS-2 a moment ago.");
  await expect(card).toHaveClass(/claim-card--taken/);
  await expect(card).toContainText("CLAIMED BY SOMEONE ELSE");
  for (const x of [warden, rival]) x.socket.close();
});

test("C-02: a character marked dead while it is being made sends the seat back to the choice, never to COMMITTED", async ({ page, context, baseURL }) => {
  const { warden } = await newSeat(page, context, baseURL!, "SHORT LIFE");
  await page.goto("/crew/character");
  await page.getByRole("button", { name: "CREATE A CHARACTER" }).click();
  await step(page, 1);
  await expect.poll(() => warden.seen.characters.length).toBe(1);
  expect(await warden.emit("character:status", { characterId: warden.seen.characters[0], status: "dead" })).toEqual({ ok: true });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("YOUR CHARACTER");
  await expect(page.getByRole("button", { name: "CREATE A CHARACTER" })).toBeVisible();
  await expect(page.getByText("CHARACTER COMMITTED")).toHaveCount(0);
  warden.socket.close();
});

test("C-02: a dropped link shows NO CARRIER here too, the page inert behind it, and the page carries on once it is back", async ({ page, context, baseURL }) => {
  test.setTimeout(60_000);
  // The page's link runs through these routes, so the test can cut it and keep it cut.
  const link = await cuttableLink(page);
  const { warden } = await newSeat(page, context, baseURL!, "THIN WIRE");
  await page.goto("/crew/character");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("YOUR CHARACTER");
  await link.ready();

  link.cut();
  const carrier = page.getByRole("alertdialog", { name: "NO CARRIER" });
  await expect(carrier).toBeVisible();
  await expect(page.locator("#root")).toHaveJSProperty("inert", true);
  link.restore();
  await expect(carrier).toBeHidden({ timeout: 20_000 });
  await expect(page.locator("#root")).toHaveJSProperty("inert", false);
  await page.getByRole("button", { name: "CREATE A CHARACTER" }).click();
  await step(page, 1);
  warden.socket.close();
});
