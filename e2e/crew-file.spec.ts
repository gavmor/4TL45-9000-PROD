import { expect, test, type Page } from "@playwright/test";
import { connect, cuttableLink, enterRoom, holdOutgoing, seated, type Roll, offsiteGuard, saveSeat } from "./console.js";

// C-03 CREW (F1), C-03-roll and C-03-result against the built server (M3): the player's file, rolls the server makes
// and the card that shows them, weapons, notes, and the rest of the crew. The Warden's socket stages the table.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.9.${++n}` });
  offsiteGuard(page, baseURL!);
});

const OUTCOME: Record<string, string> = { success: "SUCCESS", critSuccess: "CRIT SUCCESS", failure: "FAILURE", critFailure: "CRIT FAILURE" };
const KIT = {
  skills: [{ id: "s1", name: "Skill 1", tier: "trained", packRef: null }],
  weapons: [
    { id: "w1", name: "Flare gun", damage: "1d10", woundType: "fire", antiArmor: false, shots: 2, capacity: 3, spareMags: 1, range: "close", notes: "" },
    { id: "w2", name: "Baton", damage: "1d5", woundType: "blunt", antiArmor: false, shots: null, capacity: null, spareMags: 0, range: "adjacent", notes: "" }
  ],
  inventory: [{ id: "i1", name: "Medkit", qty: 1, notes: "2 uses left", glyph: "", icon: "item.medkit" }],
  armor: { name: "Vacc suit", ap: 3, dr: 0, destroyed: false },
  credits: 1250,
  trinket: "A wind-up mouse",
  patch: "Spores"
};

/** A room with a seated Marine and its kit; this browser holds that seat, as C-01 leaves it. */
async function aboard(page: Page, context: Parameters<typeof enterRoom>[1], baseURL: string, name: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL, name);
  await page.setViewportSize({ width: 390, height: 844 });
  const moth = await seated(baseURL, code, "MOTH", "DESHAWN OKAFOR");
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: KIT })).toEqual({ ok: true });
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: name });
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  // Creation logged its rolls already; the tests count from here.
  const base = warden.seen.rolls.length;
  return { warden, moth, code, base };
}

/** The last roll the table saw, once it has `count` more than `base`. */
async function lastRoll(seen: { rolls: Roll[] }, base: number, count: number) {
  await expect.poll(() => seen.rolls.length).toBe(base + count);
  return seen.rolls.at(-1)!;
}

test("C-03 CREW: the file, then a check rolled by the server: the panel's target, [+], and a card that reads as the table's roll", async ({ page, context, baseURL }) => {
  const { warden, moth, base } = await aboard(page, context, baseURL!, "LONG HAUL");
  const file = page.locator(".crew-file");
  await expect(file).toContainText("CALLSIGN MOTH");
  await expect(file).toContainText("1.25KCR");
  await expect(file).toContainText("A WIND-UP MOUSE");
  await expect(file).toContainText("3 AP · 0 DR");
  await expect(file.locator(".skill-tag")).toHaveText(["SKILL 1+10"]);
  await expect(file.locator(".item-row")).toContainText("MEDKIT");

  // A stat's ROLL opens the panel on it; a skill adds its bonus to the target, strictly under (§5.3).
  const tile = page.getByRole("button", { name: /^Roll STRENGTH, \d+$/ });
  const str = Number(await tile.locator(".stat-tile__value").textContent());
  await tile.click();
  const panel = page.getByRole("dialog", { name: "ROLL · STRENGTH" });
  // The panel takes the focus on the stat it opened with, so ↵ rolls at once.
  await expect(panel.getByRole("button", { name: /^STR \d+$/ })).toBeFocused();
  await expect(panel.locator(".target-readout__value")).toHaveText(`< ${str}`);
  await panel.getByRole("button", { name: "SKILL 1 +10" }).click();
  await expect(panel.locator(".target-readout__value")).toHaveText(`< ${str + 10}`);
  await expect(panel.locator(".target-readout__math")).toHaveText(`STRENGTH ${str} + SKILL 1 10`);
  // [+] and [−] together cancel each other.
  await panel.getByRole("button", { name: "[+]" }).click();
  await panel.getByRole("button", { name: "[−]" }).click();
  await expect(panel).toContainText("[+] and [−] together cancel");
  await panel.getByRole("button", { name: "[−]" }).click();
  await expect(panel.locator(".target-readout__math")).toContainText("[+] TWO DICE, BETTER KEPT");
  await page.keyboard.press("Enter");

  const r = await lastRoll(warden.seen, base, 1);
  const card = page.getByRole("dialog", { name: "STRENGTH + SKILL 1 · [+]" });
  await expect(card).toBeVisible();
  expect(r).toMatchObject({ target: str + 10, kept: expect.any(Number) });
  expect(r.dice).toHaveLength(2);
  // The dropped die, then the kept one by the target: "23 VS < 52".
  const dropped = r.dice[r.dice.indexOf(r.kept!) === 0 ? 1 : 0];
  await expect(card.locator(".result__dice .die")).toHaveText([String(dropped), String(r.kept), `< ${r.target}`]);
  await expect(card.locator(".die--kept")).toHaveText(String(r.kept));
  await expect(card.locator(".result__outcome")).toHaveText(OUTCOME[r.outcome!]!);
  // Only the Stress the roll changed shows (§5.6).
  if (r.stress) await expect(card.locator(".result__stress")).toContainText(`+${r.stress} STRESS`);
  else await expect(card.locator(".result__stress")).toHaveCount(0);
  // A tap closes it, and the focus goes back where it was.
  await card.click();
  await expect(card).toBeHidden();
  await expect(tile).toBeFocused();

  // R opens the panel with nothing picked: ↵ presses the focused choice (STR) and rolls nothing; CANCEL keeps its own ↵.
  await page.keyboard.press("r");
  await expect(page.getByRole("dialog", { name: "ROLL" }).getByRole("button", { name: /ROLL D100/ })).toBeDisabled();
  await page.keyboard.press("Enter");
  const strPanel = page.getByRole("dialog", { name: "ROLL · STRENGTH" });
  await expect(strPanel.getByRole("button", { name: /ROLL D100/ })).toBeEnabled();
  await strPanel.getByRole("button", { name: "CANCEL" }).focus();
  await page.keyboard.press("Enter");
  await expect(strPanel).toBeHidden();
  await expect(tile).toBeFocused();

  // A save takes a skill too, ↵ on a choice rolls it, and its card names both.
  await page.keyboard.press("r");
  await page.getByRole("dialog", { name: "ROLL" }).getByRole("button", { name: /^SAN \d+$/ }).click();
  await page.getByRole("dialog", { name: "ROLL · SANITY" }).getByRole("button", { name: "SKILL 1 +10" }).click();
  await page.keyboard.press("Enter");
  await lastRoll(warden.seen, base, 2);
  const saveCard = page.getByRole("dialog", { name: "SANITY SAVE + SKILL 1" });
  await expect(saveCard).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(saveCard).toBeHidden();

  // The Rest Save has nothing to choose: it rolls, against the worst save, and shows its card.
  await page.getByRole("button", { name: "REST SAVE" }).click();
  const rest = await lastRoll(warden.seen, base, 3);
  const restCard = page.getByRole("dialog", { name: /^REST SAVE · VS WORST SAVE · \w+ \d+$/ });
  await expect(restCard.locator(".die--landing")).toHaveText(String(rest.total));
  // It closes by itself after 6 s.
  await expect(restCard).toBeHidden({ timeout: 8000 });
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03 CREW: FIRE and RELOAD count the magazine, a melee weapon is USEd, damage with [+] shows both rolls and the one kept", async ({ page, context, baseURL }) => {
  const { warden, moth, base } = await aboard(page, context, baseURL!, "HOT ZONE");
  const flare = page.locator(".weapon").filter({ hasText: "FLARE GUN" });
  await expect(flare.locator(".readout")).toHaveText("2 / 3");
  await flare.getByRole("button", { name: "FIRE" }).click();
  await expect(flare.locator(".readout")).toHaveText("1 / 3");
  await flare.getByRole("button", { name: "RELOAD" }).click();
  await expect(flare.locator(".readout")).toHaveText("3 / 3");
  await expect(flare).toContainText("0 SPARE MAGS");
  await expect(flare.getByRole("button", { name: "RELOAD" })).toBeDisabled();
  const baton = page.locator(".weapon").filter({ hasText: "BATON" });
  await expect(baton.getByRole("button", { name: "USE" })).toBeEnabled();
  await expect(baton.getByRole("button", { name: "RELOAD" })).toHaveCount(0);

  await flare.getByRole("button", { name: "ROLL DAMAGE" }).click();
  const panel = page.getByRole("dialog", { name: "ROLL DAMAGE · FLARE GUN" });
  await expect(panel.locator(".target-readout__value")).toHaveText("1D10");
  await panel.getByRole("button", { name: "[+]" }).click();
  await panel.getByRole("button", { name: /ROLL DAMAGE/ }).click();
  const r = await lastRoll(warden.seen, base, 3);
  const card = page.getByRole("dialog", { name: "DAMAGE · FLARE GUN · 1D10 · [+]" });
  await expect(card.locator(".dmg-roll")).toHaveCount(2);
  await expect(card.locator(".dmg-roll--kept")).toHaveCount(1);
  await expect(card.locator(".dmg-roll--kept .dmg-roll__total")).toHaveText(String(r.total));
  await expect(card.locator(".result__outcome")).toHaveText(`${r.total} FIRE`);
  expect(Math.max(...r.dice)).toBe(r.total);
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03 CREW: notes save as typed and outlast a reload; SHEET LOCK shows its padlocks; a dead character can't roll", async ({ page, context, baseURL }) => {
  const { warden, moth } = await aboard(page, context, baseURL!, "QUIET DECK");
  const notes = page.getByRole("textbox", { name: "PERSONAL NOTES" });
  await notes.fill("Keep the sample case sealed.");
  await expect(page.locator("#program-crew .char-count")).toHaveText("28 / 4000");
  await expect.poll(() => warden.seen.patched.some((x) => x.characterId === moth.characterId && x.patch.notes === "Keep the sample case sealed.")).toBe(true);
  await page.reload();
  await expect(notes).toHaveValue("Keep the sample case sealed.");

  expect(await warden.emit("room:settings", { sheetLock: true })).toEqual({ ok: true });
  await expect(page.locator(".locked-note")).toContainText("SHEET LOCK");
  await expect(page.locator(".stat-tile .lock-mark")).toHaveCount(7);

  // A roll panel open when the character goes down closes: its roll can't happen any more.
  await page.getByRole("button", { name: /^Roll STRENGTH/ }).click();
  const panel = page.getByRole("dialog", { name: "ROLL · STRENGTH" });
  await expect(panel).toBeVisible();
  expect(await warden.emit("character:status", { characterId: moth.characterId, status: "dead" })).toEqual({ ok: true });
  await expect(page.locator(".crew-file")).toContainText("DESHAWN OKAFOR IS DEAD");
  await expect(panel).toBeHidden();
  await expect(page.getByRole("button", { name: /^Roll STRENGTH/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: "REST SAVE" })).toBeDisabled();
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03 CREW: the roster shows the crew's public fields; a dying crewmate's CHECK VITALS reveals the save", async ({ page, context, baseURL }) => {
  const { warden, moth, code } = await aboard(page, context, baseURL!, "SICK BAY");
  // A character the Warden took off its seat has no player: not crew.
  const ghost = await seated(baseURL!, code, "GHOST", "NOBODY HOME");
  expect(await warden.emit("character:assign", { characterId: ghost.characterId, seatId: null })).toEqual({ ok: true });
  const wren = await seated(baseURL!, code, "WREN", "LENA IBARRA", "scientist");
  const mate = page.locator(".mate").filter({ hasText: "LENA IBARRA" });
  await expect(mate).toContainText("WREN");
  await expect(page.locator(".mate")).toHaveCount(1);
  await expect(mate.getByRole("button", { name: "CHECK VITALS" })).toHaveCount(0);
  expect(await warden.emit("damage:apply", { characterIds: [wren.characterId], amount: 99, woundType: "gunshot", mode: "wounds" })).toMatchObject({ ok: true });
  await expect(mate).toContainText("DYING");
  await mate.getByRole("button", { name: "CHECK VITALS" }).click();
  await expect(mate.getByRole("button", { name: "CHECK VITALS" })).toHaveCount(0);
  expect(await warden.emit("character:status", { characterId: wren.characterId, status: "dead" })).toEqual({ ok: true });
  await expect(mate).toContainText("DEAD");
  for (const x of [warden, moth, ghost, wren]) x.socket.close();
});

test("C-03-roll: a roll with no answer in 10 s says NO ANSWER, offers the LOG and never rolls again by itself", async ({ page, context, baseURL }) => {
  test.setTimeout(60_000);
  const hold = await holdOutgoing(page, "roll:check");
  const { warden, moth, base } = await aboard(page, context, baseURL!, "DEAD AIR");
  await hold.ready();
  await page.getByRole("button", { name: /^Roll SPEED/ }).click();
  const panel = page.getByRole("dialog", { name: "ROLL · SPEED" });
  await panel.getByRole("button", { name: /ROLL D100/ }).click();
  await expect(panel.getByRole("button", { name: /ROLLING/ })).toBeDisabled();
  await expect(panel.getByRole("alert")).toHaveText("NO ANSWER The ship didn't answer, and it may have gone through. Check before you try again.", { timeout: 15_000 });
  await expect(panel.getByRole("button", { name: "CHECK THE LOG" })).toBeFocused();
  // ↵ on a choice would have sent it again: it may have landed, so nothing rolls from here.
  await panel.getByRole("button", { name: /^SPD \d+$/ }).focus();
  await page.keyboard.press("Enter");
  hold.release();
  await lastRoll(warden.seen, base, 1);
  await panel.getByRole("button", { name: "CHECK THE LOG" }).click();
  await expect(page.getByRole("heading", { name: "LOG F4" })).toBeVisible();
  await page.waitForTimeout(500);
  expect(warden.seen.rolls).toHaveLength(base + 1);
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-roll under NO CARRIER: Escape leaves the panel beneath, which keeps the terminal inert and the focus once the link is back", async ({ page, context, baseURL }) => {
  test.setTimeout(60_000);
  // The page's link runs through these routes, so the test can cut it and keep it cut.
  const link = await cuttableLink(page);
  const { warden, moth } = await aboard(page, context, baseURL!, "LOOSE WIRE");
  await link.ready();
  const tile = page.getByRole("button", { name: /^Roll INTELLECT/ });
  await tile.click();
  const panel = page.getByRole("dialog", { name: "ROLL · INTELLECT" });
  const int = panel.getByRole("button", { name: /^INT \d+$/ });
  await expect(int).toBeFocused();

  link.cut();
  const carrier = page.getByRole("alertdialog", { name: "NO CARRIER" });
  await expect(carrier).toBeVisible();
  // Escape belongs to the top layer, and NO CARRIER has nothing to close.
  await page.keyboard.press("Escape");
  link.restore();
  await expect(carrier).toBeHidden({ timeout: 20_000 });
  await expect(panel).toBeVisible();
  await expect(int).toBeFocused();
  await expect(page.locator("#root")).toHaveJSProperty("inert", true);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page.locator("#root")).toHaveJSProperty("inert", false);
  await expect(tile).toBeFocused();
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03 CREW: a seat with no character says so", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL!, "EMPTY BUNK");
  await page.setViewportSize({ width: 390, height: 844 });
  const p = connect(baseURL!);
  expect(await p.emit("room:join", { as: "player", code, displayName: "NEW HAND" })).toEqual({ ok: true });
  await expect.poll(() => p.seen.resumeToken).toBeTruthy();
  await saveSeat(page, { code, resumeToken: p.seen.resumeToken, callsign: "NEW HAND", roomName: "EMPTY BUNK" });
  p.socket.close();
  await page.goto("/crew");
  await expect(page.locator(".program--crew")).toContainText("NO CHARACTER");
  warden.socket.close();
});

test("C-03 CREW: the echo of an older notes save never replaces newer typing (external review F-02)", async ({ page, context, baseURL }) => {
  const { warden, moth } = await aboard(page, context, baseURL!, "SLOW LINK");
  const hold = await holdOutgoing(page, "character:update");
  await page.reload();
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  await hold.ready();
  const notes = page.getByRole("textbox", { name: "PERSONAL NOTES" });
  // Two saves on their way: "A" after its pause, then "AB" after its own.
  await notes.fill("A");
  await expect.poll(() => hold.count()).toBe(1);
  await notes.press("End");
  await page.keyboard.type("B");
  await expect.poll(() => hold.count()).toBe(2);
  // The first lands and echoes while the second is still out. The page gets the echo before its answer; the old
  // code turned the field back to "A" a frame later.
  hold.releaseOne();
  await expect.poll(() => hold.answered()).toBe(1);
  await page.waitForTimeout(500);
  await expect(notes).toHaveValue("AB");
  // The rest goes; more typing saves on top, and a reload shows it all.
  hold.release();
  await expect.poll(() => warden.seen.patched.some((x) => x.characterId === moth.characterId && x.patch.notes === "AB")).toBe(true);
  await notes.press("End");
  await page.keyboard.type("C");
  await expect.poll(() => warden.seen.patched.some((x) => x.characterId === moth.characterId && x.patch.notes === "ABC")).toBe(true);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "PERSONAL NOTES" })).toHaveValue("ABC");
  for (const x of [warden, moth]) x.socket.close();
});

test("C-03-roll: a condition's [−] reminder shows on its chip and in the roll panel, never applied by itself (§5.9)", async ({ page, context, baseURL }) => {
  const { warden, moth } = await aboard(page, context, baseURL!, "SHAKY HANDS");
  const shaken = { id: "k1", name: "Shaken", notes: "", source: "panic", effects: [{ type: "rolls", mode: "dis", scope: "speed checks", duration: "1 hour" }] };
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { conditions: [shaken] } })).toEqual({ ok: true });
  await expect(page.locator(".crew-file .cond-chip")).toContainText("SHAKEN");
  await expect(page.locator(".crew-file .cond-chip")).toContainText("PANIC · [−] SPEED CHECKS · 1 HOUR");
  await page.keyboard.press("r");
  const panel = page.getByRole("dialog", { name: "ROLL" });
  await expect(panel).toContainText("CONDITIONS · CHECK BEFORE YOU ROLL");
  await expect(panel.locator(".cond-chip")).toContainText("[−] SPEED CHECKS · 1 HOUR");
  await expect(panel.getByRole("button", { name: "[−]" })).toHaveAttribute("aria-pressed", "false");
  for (const x of [warden, moth]) x.socket.close();
});
