import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { enterRoom, holdOutgoing, preRolled, seated, offsiteGuard } from "./console.js";

// W-03 · OPS against the built server: the Warden in the browser; the crew, and a second Warden socket that stages
// what the table would do (a session, a hit).

// Each test its own address (see TRUST_PROXY in playwright.config.ts).
let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.3.${++n}` });
  offsiteGuard(page, baseURL!);
});

/** A room with one seated Marine and a live session; the browser on OPS. */
async function table(page: Page, context: BrowserContext, baseURL: string, name: string) {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL, name);
  // PRD #91: this room plays THE BOOK, so the Warden reads each entry and the terminal fills in nothing.
  expect(await warden.emit("room:settings", { bookTables: true })).toEqual({ ok: true });
  const moth = await seated(baseURL, code, "MOTH", "DESHAWN OKAFOR");
  expect(await warden.emit("session:start")).toEqual({ ok: true });
  await page.goto(`/warden/room/${roomId}/ops`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/OPS/);
  return { warden, moth, code, roomId };
}

test("W-03: a hit previewed and applied, its wound prompt confirmed, the feed, Stress, dice and the encounter", async ({ page, context, baseURL }) => {
  const { warden, moth } = await table(page, context, baseURL!, "SALVAGE RIGHTS");
  const card = page.locator(".crew-card").filter({ hasText: "DESHAWN OKAFOR" });
  await expect(card).toContainText("ONLINE");
  await expect(card).toContainText("MARINE");
  await expect(page.getByText("NO PROMPTS WAITING")).toBeVisible();
  const health = Number((await card.locator(".vital").first().locator(".vital__value small").textContent())!.replace(/\D/g, ""));

  // D on the selected card: one point more than full Health is exactly one wound, and the breakdown says so first.
  await page.keyboard.press("d");
  const drawer = page.getByRole("dialog", { name: "APPLY DAMAGE" });
  await expect(drawer.getByRole("button", { name: /DESHAWN OKAFOR/ })).toHaveAttribute("aria-pressed", "true");
  await expect(drawer.getByRole("button", { name: /CONFIRM DAMAGE/ })).toBeDisabled();
  await drawer.getByLabel("DAMAGE", { exact: true }).fill(String(health + 1));
  await drawer.getByRole("radio", { name: "GUNSHOT" }).click();
  const breakdown = drawer.locator(".breakdown__target");
  await expect(breakdown).toContainText(`${health} → 0`);
  await expect(breakdown).toContainText("WOUND 1 / 3");
  await expect(breakdown.locator(".breakdown__result")).toHaveText(`RESULT · HEALTH ${health - 1}/${health} · WOUNDS 1/3 · 1 WOUND ROLL(S)`);
  await page.keyboard.press("Control+Enter");
  await expect(drawer).toHaveCount(0);
  await expect(card.locator(".vital").first()).toContainText(`${health - 1}/ ${health}`);
  await expect(page.locator(".roll-feed")).toContainText("WOUND · GUNSHOT");

  // The wound waits in PROMPTS, to be read in the book (THE BOOK, with its page); Shift ↵ confirms the top one.
  const prompt = page.locator(".prompt").filter({ hasText: "WOUND" });
  await expect(prompt).toContainText("IN THE BOOK");
  await expect(prompt).toContainText("Player's Survival Guide v1.2, p. 29");
  await page.keyboard.press("Shift+Enter");
  await expect(page.getByText("NO PROMPTS WAITING")).toBeVisible();

  // Stress +1 from the card; the feed's detail drawer.
  const stress = card.locator(".vital").nth(2).locator(".vital__value > span").first();
  const before = Number(await stress.textContent());
  await card.getByRole("button", { name: "Stress +1" }).click();
  await expect(stress).toHaveText(String(before + 1).padStart(2, "0"));
  await page.locator(".roll-row").filter({ hasText: "WOUND · GUNSHOT" }).click();
  const detail = page.getByRole("dialog", { name: "ROLL DETAIL" });
  await expect(detail.locator(".readout-list")).toContainText("DESHAWN OKAFOR");
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);

  // Warden dice: a formula the parser refuses says how to write one; a good one lands as LAST, hidden.
  await page.keyboard.press("/");
  await expect(page.getByLabel("Dice formula")).toBeFocused();
  await page.keyboard.type("3d200");
  await page.keyboard.press("Enter");
  await expect(page.getByText("UP TO 10 DICE OF 2–100 SIDES · E.G. 2d10+3, d100, 1d5x10")).toBeVisible();
  await page.getByLabel("Dice formula").fill("2d10");
  await expect(page.getByText("UP TO 10 DICE OF 2–100 SIDES · E.G. 2d10+3, d100, 1d5x10")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.locator(".dice-roller__result")).toContainText("HIDDEN");

  // N starts the encounter, then advances it.
  await page.locator(".crew-card").first().focus();
  await page.keyboard.press("n");
  await expect(page.locator(".encounter__value")).toHaveText("01");
  await page.keyboard.press("n");
  await expect(page.locator(".encounter__value")).toHaveText("02");
  await page.getByRole("button", { name: "END", exact: true }).click();
  await expect(page.getByRole("button", { name: /START ENCOUNTER/ })).toBeVisible();
  warden.socket.close();
  moth.socket.close();
});

test("W-03 on the terminal's own tables (PRD #91): ROOM's switch turns THE BOOK off; a wound's prompt shows our entry and the book's page", async ({ page, context, baseURL }) => {
  const { warden, moth, roomId } = await table(page, context, baseURL!, "OWN TABLES");
  await page.goto(`/warden/room/${roomId}/room`);
  const book = page.getByRole("switch", { name: "PLAY THE BOOK'S TABLES" });
  await expect(book).toHaveAttribute("aria-checked", "true");
  await book.click();
  await expect(book).toHaveAttribute("aria-checked", "false");
  await page.goto(`/warden/room/${roomId}/ops`);
  const card = page.locator(".crew-card").filter({ hasText: "DESHAWN OKAFOR" });
  await expect(card).toContainText("ONLINE");
  const health = Number((await card.locator(".vital").first().locator(".vital__value small").textContent())!.replace(/\D/g, ""));
  await page.keyboard.press("d");
  const drawer = page.getByRole("dialog", { name: "APPLY DAMAGE" });
  await drawer.getByLabel("DAMAGE", { exact: true }).fill(String(health + 1));
  await drawer.getByRole("radio", { name: "GUNSHOT" }).click();
  await page.keyboard.press("Control+Enter");
  await expect(drawer).toHaveCount(0);
  // One of the public pack's own gunshot entries, with the book's page beside the roll: nothing to look up.
  const pack = JSON.parse(readFileSync(join(__dirname, "../content-packs/generic/pack.json"), "utf8")) as { tables: { wounds: { gunshot: { title: { en: string } }[] } } };
  const prompt = page.locator(".prompt").filter({ hasText: "WOUND" });
  await expect(prompt).toContainText("Player's Survival Guide v1.2, p. 29");
  const text = (await prompt.textContent()) ?? "";
  expect(pack.tables.wounds.gunshot.some((e) => text.includes(e.title.en))).toBe(true);
  await expect(prompt).not.toContainText("IN THE BOOK");
  for (const x of [warden, moth]) x.socket.close();
});

test("W-03: a demand answered, a panic called and adjusted, an overflow picked, a death save behind CHECK VITALS", async ({ page, context, baseURL }) => {
  const { warden, moth } = await table(page, context, baseURL!, "HOLLOW CHOIR");

  // R: a demand to the selected crew member; the answer arrives in the open drawer.
  await page.keyboard.press("r");
  const demand = page.getByRole("dialog", { name: "DEMAND A ROLL" });
  await demand.getByRole("radio", { name: "SPEED" }).click();
  await demand.getByLabel("LABEL · PLAYERS SEE IT").fill("Outrun the decompression");
  await page.keyboard.press("Control+Enter");
  await expect(demand.locator(".progress-line")).toContainText("0 / 1");
  await expect.poll(() => moth.seen.demands.length).toBe(1);
  expect(await moth.emit("roll:check", { characterId: moth.characterId, demandId: moth.seen.demands[0] })).toEqual({ ok: true, id: expect.any(String) });
  await expect(demand.locator(".progress-line")).toContainText("1 / 1");
  await expect(demand.locator(".answer .outcome")).not.toHaveText("WAITING");
  await page.keyboard.press("Escape");
  // The answer was a real roll: a critical failure raised its own panic due, which would stand in for the one called
  // below (one per character). HOLD whatever it left.
  const holds = page.locator(".prompt [data-action=hold-prompt]");
  for (let left = await holds.count(); left > 0; left -= 1) {
    await holds.first().click();
    await expect(holds).toHaveCount(left - 1);
  }

  // At Stress 20 a panic check always panics. P calls one with a reason; ADJUST grants [+]; CONFIRM · ROLL rolls it.
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { stress: { current: 20, min: 2 } } })).toEqual({ ok: true });
  await page.keyboard.press("p");
  const panic = page.getByRole("dialog", { name: "CALL A PANIC CHECK" });
  await panic.getByLabel("REASON · PLAYERS SEE IT").fill("Something breathes in the dark");
  await panic.getByRole("button", { name: "CALL PANIC · 1" }).click();
  const due = page.locator(".prompt").filter({ hasText: "PANIC DUE" });
  await expect(due).toContainText("“Something breathes in the dark”");
  await due.getByRole("button", { name: /ADJUST/ }).click();
  await due.getByRole("button", { name: "[+]" }).click();
  await due.getByRole("button", { name: /CONFIRM · ROLL/ }).click();
  await expect(due).toHaveCount(0);
  await expect(page.locator(".roll-feed")).toContainText("PANIC CHECK [+]");

  // The result is the book's to read (THE BOOK): ADJUST writes one effect, Stress +1, which overflows.
  const result = page.locator(".prompt").filter({ hasText: "PANIC RESULT" });
  await result.getByRole("button", { name: /ADJUST/ }).click();
  await result.getByLabel("Add an effect").selectOption("stress");
  await result.getByRole("button", { name: /^ADD$/ }).click();
  await expect(result.locator(".chip-editor__row")).toHaveCount(1);
  await result.getByRole("button", { name: /^CONFIRM/ }).click();
  await expect(result).toHaveCount(0);

  // Nothing proposed which score pays: CONFIRM with none picked says so; a pick resolves it.
  const overflow = page.locator(".prompt").filter({ hasText: "STRESS OVERFLOW" });
  await expect(overflow).toContainText("PICK WHAT LOSES 1");
  await overflow.getByRole("button", { name: /^CONFIRM/ }).click();
  await expect(overflow.getByRole("alert")).toHaveText("PICK A STAT OR SAVE FIRST");
  await overflow.getByRole("button", { name: /^STR/ }).click();
  await overflow.getByRole("button", { name: /^CONFIRM/ }).click();
  await expect(overflow).toHaveCount(0);

  // Max wounds: dying, and the death save is a hidden die until CHECK VITALS (C) reveals it as a prompt.
  expect(await warden.emit("damage:apply", { characterIds: [moth.characterId], amount: 3, woundType: "gore", mode: "wounds" })).toEqual({ ok: true, id: expect.any(String) });
  const card = page.locator(".crew-card").filter({ hasText: "DESHAWN OKAFOR" });
  await expect(card).toContainText("DYING");
  await expect(card.locator(".death-save")).toContainText("DEATH SAVE PENDING");
  await expect(card.locator(".unknown-die")).toHaveText("?");
  await card.focus();
  await page.keyboard.press("c");
  await expect(card.locator(".death-save")).toHaveCount(0);
  await expect(page.locator(".prompt").filter({ hasText: "DEATH SAVE REVEALED" })).toBeVisible();
  warden.socket.close();
  moth.socket.close();
});

/** A key as a keyboard layout sends it (a Spanish one types / and = with Shift), dispatched where OPS listens. */
const press = (page: Page, key: string, shiftKey = false) =>
  page.evaluate(({ key, shiftKey }) => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true }));
    return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  }, { key, shiftKey });

test("W-03 review: the selection keeps its character; Spanish keys; RECOVER's menu; Enter waits for Ctrl ↵; Stress in the feed", async ({ page, context, baseURL }) => {
  const { warden, moth, code } = await table(page, context, baseURL!, "COLD STORAGE");
  const vesper = await seated(baseURL!, code, "TIN MAN", "VESPER-7");
  const ibarra = await seated(baseURL!, code, "SPARROW", "LENA IBARRA");
  const card = (name: string) => page.locator(".crew-card").filter({ hasText: name });
  await card("VESPER-7").click();
  await expect(card("VESPER-7")).toHaveAttribute("aria-selected", "true");
  // A seat before it leaves: the selection stays on VESPER-7 instead of sliding onto the next card.
  expect(await moth.emit("room:leave")).toEqual({ ok: true });
  await expect(card("DESHAWN OKAFOR")).toHaveCount(0);
  await expect(card("VESPER-7")).toHaveAttribute("aria-selected", "true");
  await expect(card("LENA IBARRA")).toHaveAttribute("aria-selected", "false");

  // A Spanish keyboard: / is Shift+7 and = is Shift+0, and + has a key of its own.
  await press(page, "/", true);
  await expect(page.getByLabel("Dice formula")).toBeFocused();
  await card("VESPER-7").focus();
  const stress = card("VESPER-7").locator(".vital").nth(2).locator(".vital__value > span").first();
  const before = Number(await stress.textContent());
  await press(page, "=", true);
  await expect(stress).toHaveText(String(before + 1).padStart(2, "0"));
  await press(page, "+");
  await expect(stress).toHaveText(String(before + 2).padStart(2, "0"));

  // RECOVER on a whole, dry character: every item is off, yet the menu takes focus and the arrows move along it.
  await page.keyboard.press("v");
  const items = card("VESPER-7").getByRole("menuitem");
  await expect(items.first()).toBeFocused();
  await expect(items.first()).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(card("VESPER-7").getByRole("button", { name: "Recover" })).toBeFocused();

  // Enter in the amount waits: only Ctrl ↵ (the button's own key) deals the damage.
  const health = Number((await card("VESPER-7").locator(".vital").first().locator(".vital__value small").textContent())!.replace(/\D/g, ""));
  await page.keyboard.press("d");
  const drawer = page.getByRole("dialog", { name: "APPLY DAMAGE" });
  await drawer.getByLabel("DAMAGE", { exact: true }).fill(String(health + 1));
  await drawer.getByRole("radio", { name: "GUNSHOT" }).click();
  await drawer.getByLabel("DAMAGE", { exact: true }).press("Enter");
  // A hit would have come back within a round trip on this local server; nothing must have been sent.
  await page.waitForTimeout(500);
  await expect(drawer).toBeVisible();
  await expect(card("VESPER-7").locator(".vital").first()).toContainText(`${health}/ ${health}`);
  await page.keyboard.press("Control+Enter");
  await expect(drawer).toHaveCount(0);
  // The wound's line names its table once, with no stray separator.
  await expect(page.locator(".roll-row__title").filter({ hasText: "WOUND" }).first()).toHaveText("VESPER-7 WOUND · GUNSHOT");

  // A failed Rest Save costs 1 Stress, and the feed says so (worst save 0: it fails unless the die reads 00).
  expect(await warden.emit("character:update", { characterId: ibarra.characterId, patch: { saves: { sanity: 0, fear: 0, body: 0 } } })).toEqual({ ok: true });
  const failed = page.locator(".roll-row").filter({ hasText: "REST SAVE" }).filter({ hasText: "FAILURE" });
  for (let i = 0; i < 5 && !(await failed.count()); i++) {
    await ibarra.emit("roll:rest", { characterId: ibarra.characterId });
    await page.waitForTimeout(100);
  }
  await expect(failed.first()).toContainText("+1 STRESS");
  for (const x of [warden, vesper, ibarra]) x.socket.close();
});

test("W-03 review: the Teamster's [+] once a session, trauma for the living, Esc closes ADJUST, named conditions, readable amounts", async ({ page, context, baseURL }) => {
  const { warden, moth, code } = await table(page, context, baseURL!, "THE MUD");
  const brandt = await seated(baseURL!, code, "DRAYMAN", "TOMÁS BRANDT", "teamster");
  const prompt = (kind: string, who: string) => page.locator(".prompt").filter({ hasText: kind }).filter({ hasText: who });

  // At Stress 20 every panic check panics. The Teamster's [+] is offered once a session, then greyed out.
  for (const id of [moth.characterId, brandt.characterId]) expect(await warden.emit("character:update", { characterId: id, patch: { stress: { current: 20, min: 2 } } })).toEqual({ ok: true });
  expect(await warden.emit("panic:call", { characterIds: [brandt.characterId] })).toEqual({ ok: true });
  await prompt("PANIC DUE", "TOMÁS BRANDT").getByRole("button", { name: /ADJUST/ }).click();
  await prompt("PANIC DUE", "TOMÁS BRANDT").getByRole("button", { name: "TEAMSTER [+]" }).click();
  await prompt("PANIC DUE", "TOMÁS BRANDT").getByRole("button", { name: /CONFIRM · ROLL/ }).click();
  await expect(prompt("PANIC DUE", "TOMÁS BRANDT")).toHaveCount(0);
  await prompt("PANIC RESULT", "TOMÁS BRANDT").getByRole("button", { name: /HOLD/ }).click();
  expect(await warden.emit("panic:call", { characterIds: [brandt.characterId] })).toEqual({ ok: true });
  await prompt("PANIC DUE", "TOMÁS BRANDT").getByRole("button", { name: /ADJUST/ }).click();
  await expect(prompt("PANIC DUE", "TOMÁS BRANDT").getByRole("button", { name: "TEAMSTER [+]" })).toBeDisabled();
  await prompt("PANIC DUE", "TOMÁS BRANDT").getByRole("button", { name: /^CONFIRM/ }).click();
  await prompt("PANIC RESULT", "TOMÁS BRANDT").getByRole("button", { name: /HOLD/ }).click();

  // The Marine panics: trauma reaches the crew close by. One of them dies before CONFIRM; nobody dead is asked.
  expect(await warden.emit("panic:call", { characterIds: [moth.characterId] })).toEqual({ ok: true });
  await prompt("PANIC DUE", "DESHAWN OKAFOR").getByRole("button", { name: /^CONFIRM/ }).click();
  const trauma = prompt("TRAUMA", "DESHAWN OKAFOR");
  await expect(trauma).toContainText("TOMÁS BRANDT");
  expect(await warden.emit("character:status", { characterId: brandt.characterId, status: "dead" })).toEqual({ ok: true });
  await trauma.getByRole("button", { name: /^CONFIRM/ }).click();
  await expect(trauma).toHaveCount(0);

  // ADJUST closes on Esc; an amount the engine can't read goes back; a condition needs a name.
  const result = prompt("PANIC RESULT", "DESHAWN OKAFOR");
  await result.getByRole("button", { name: /ADJUST/ }).click();
  await expect(result.locator(".chip-editor")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(result.locator(".chip-editor")).toHaveCount(0);
  await result.getByRole("button", { name: /ADJUST/ }).click();
  await result.getByLabel("Add an effect").selectOption("stress");
  await result.getByRole("button", { name: /^ADD$/ }).click();
  const amount = result.locator(".stepper__value");
  await amount.fill("lots");
  await amount.blur();
  await expect(amount).toHaveValue("+1");
  await result.getByRole("button", { name: /Remove/ }).click();
  await result.getByLabel("Add an effect").selectOption("condition");
  await result.getByRole("button", { name: /^ADD$/ }).click();
  await result.getByRole("button", { name: /^CONFIRM/ }).click();
  await expect(result.getByRole("alert")).toHaveText("NAME EVERY CONDITION FIRST");
  await result.getByLabel("Condition name").fill("RATTLED");
  await result.getByRole("button", { name: /^CONFIRM/ }).click();
  await expect(result).toHaveCount(0);
  await expect(page.locator(".crew-card").filter({ hasText: "DESHAWN OKAFOR" }).locator(".chip--condition")).toHaveText("RATTLED");
  for (const x of [warden, moth, brandt]) x.socket.close();
});

test("W-03: a double CONFIRM, or Ctrl ↵ again, deals the hit once (external review F-18)", async ({ page, context, baseURL }) => {
  const hold = await holdOutgoing(page, "damage:apply");
  const { warden, moth } = await table(page, context, baseURL!, "TRIGGER HAPPY");
  await hold.ready();
  const card = page.locator(".crew-card").filter({ hasText: "DESHAWN OKAFOR" });
  const health = Number((await card.locator(".vital").first().locator(".vital__value small").textContent())!.replace(/\D/g, ""));
  await page.keyboard.press("d");
  const drawer = page.getByRole("dialog", { name: "APPLY DAMAGE" });
  await drawer.getByLabel("DAMAGE", { exact: true }).fill("2");
  // While the first answer is on its way, every other submit waits.
  await drawer.getByRole("button", { name: /CONFIRM DAMAGE/ }).dblclick();
  await page.keyboard.press("Control+Enter");
  await expect.poll(() => hold.count()).toBe(1);
  await page.waitForTimeout(300);
  expect(hold.count()).toBe(1);
  hold.release();
  await expect(drawer).toHaveCount(0);
  await expect(card.locator(".vital").first()).toContainText(`${health - 2}/ ${health}`);
  for (const x of [warden, moth]) x.socket.close();
});

test("W-03 external review: who bleeds on ADVANCE, a demand the Warden answers, damage [+] in two groups, targets strictly under", async ({ page, context, baseURL }) => {
  const { warden, moth } = await table(page, context, baseURL!, "LONG SHIFT");

  // F-24: an unassigned character in play bleeds on ADVANCE ROUND too, and the preview names them.
  const rosa = await preRolled(warden, "ROSA PIKE");
  expect(await warden.emit("character:update", { characterId: rosa, patch: { bleeding: 2 } })).toEqual({ ok: true });
  expect(await warden.emit("encounter:start")).toEqual({ ok: true });
  await expect(page.locator(".encounter__note")).toHaveText("On advance: ROSA PIKE bleeds 2.");

  // F-25: the Warden rolls the answer for the character; the drawer counts it answered (the roll is the Warden's).
  await page.keyboard.press("r");
  const demand = page.getByRole("dialog", { name: "DEMAND A ROLL" });
  await demand.getByRole("radio", { name: "SPEED" }).click();
  await page.keyboard.press("Control+Enter");
  await expect(demand.locator(".progress-line")).toContainText("0 / 1");
  await expect.poll(() => warden.seen.demands.length).toBe(1);
  expect(await warden.emit("roll:check", { characterId: moth.characterId, demandId: warden.seen.demands[0] })).toEqual({ ok: true, id: expect.any(String) });
  await expect(demand.locator(".progress-line")).toContainText("1 / 1");
  await expect(demand.locator(".answer .outcome")).not.toHaveText("WAITING");
  // F-27: a check succeeds strictly under its target, and says so.
  await expect(demand.locator(".answer__dice")).toContainText(" · < ");
  await page.keyboard.press("Escape");
  await expect(page.locator(".roll-row").filter({ hasText: "SPEED" }).first()).toContainText("TARGET < ");

  // F-26: damage with [+] shows both rolls with their totals, and keeps the higher.
  expect(await warden.emit("roll:damage", { formula: "2d10", advantage: "adv", visibility: "public", label: "SHOTGUN" })).toEqual({ ok: true, id: expect.any(String) });
  const dice = page.locator(".roll-row").filter({ hasText: "SHOTGUN" }).locator(".roll-row__detail strong");
  await expect(dice).toHaveText(/^2d10 → \d+ \+ \d+ = \d+ · \d+ \+ \d+ = \d+ KEEP \d+$/);
  const [a1, a2, ta, b1, b2, tb, kept] = (await dice.textContent())!.match(/\d+/g)!.slice(2).map(Number);
  expect([ta, tb, kept]).toEqual([a1! + a2!, b1! + b2!, Math.max(a1! + a2!, b1! + b2!)]);

  // A demand cleared while its drawer follows it (a new session started from another console) takes the drawer away,
  // and R opens a new one: R once did nothing, bringing back the same drawer with nothing to draw.
  await page.keyboard.press("r");
  await demand.getByRole("radio", { name: "SPEED" }).click();
  await page.keyboard.press("Control+Enter");
  await expect(demand.locator(".progress-line")).toContainText("0 / 1");
  expect(await warden.emit("session:end")).toEqual({ ok: true });
  expect(await warden.emit("session:start")).toEqual({ ok: true });
  await expect(demand).toBeHidden();
  await page.keyboard.press("r");
  await expect(demand.getByRole("radio", { name: "SPEED" })).toBeVisible();
  await page.keyboard.press("Escape");
  for (const x of [warden, moth]) x.socket.close();
});

test("W-03: an action that gets no answer says NO ANSWER, never that the server refused it (review I-09)", async ({ page, context, baseURL }) => {
  const hold = await holdOutgoing(page, "damage:apply");
  const { warden, moth } = await table(page, context, baseURL!, "DEAD AIR");
  await hold.ready();
  await page.keyboard.press("d");
  const drawer = page.getByRole("dialog", { name: "APPLY DAMAGE" });
  await drawer.getByLabel("DAMAGE", { exact: true }).fill("2");
  await page.keyboard.press("Control+Enter");
  await expect.poll(() => hold.count()).toBe(1);
  // The answer never comes: after the console's 10 s it says the hit may have landed, so nobody deals it twice.
  const alert = drawer.getByRole("alert");
  await expect(alert).toContainText("NO ANSWER", { timeout: 15_000 });
  await expect(alert).toContainText("it may have gone through");
  await expect(alert).not.toContainText("refused");
  for (const x of [warden, moth]) x.socket.close();
});

test("W-03: a Fear Save with an Android in play offers [−] for the crew close to it (§5.8, PAN-05)", async ({ page, context, baseURL }) => {
  const { warden, moth, code } = await table(page, context, baseURL!, "UNCANNY VALLEY");
  const ash = await seated(baseURL!, code, "ASH", "ASH", "android");
  await expect(page.locator(".crew-card").filter({ hasText: "ASH" })).toBeVisible();
  await page.keyboard.press("r");
  const demand = page.getByRole("dialog", { name: "DEMAND A ROLL" });
  await demand.getByRole("switch", { name: "EVERYONE IN PLAY" }).click();
  await expect(demand.getByText("[−] FOR CREW CLOSE TO ASH")).toHaveCount(0);
  await demand.getByRole("radio", { name: "FEAR SAVE" }).click();
  const near = demand.locator("fieldset").filter({ hasText: "[−] FOR CREW CLOSE TO ASH" });
  // The Android itself isn't offered: it's the crew around it.
  await expect(near.getByRole("button")).toHaveText(["DESHAWN OKAFOR"]);
  await near.getByRole("button", { name: "DESHAWN OKAFOR" }).click();
  await page.keyboard.press("Control+Enter");
  await expect(demand.locator(".progress-line")).toContainText("0 / 2");
  await expect(demand.locator(".answer__name")).toHaveText(["DESHAWN OKAFOR [−]", "ASH"]);
  await expect.poll(() => moth.seen.demands.length).toBe(1);
  expect(await moth.emit("roll:check", { characterId: moth.characterId, demandId: moth.seen.demands[0] })).toEqual({ ok: true, id: expect.any(String) });
  await expect.poll(() => moth.seen.rolls.at(-1)?.dice.length).toBe(2);
  for (const x of [warden, moth, ash]) x.socket.close();
});

test("W-03: Stress +1 at 20 raises the overflow prompt instead of refusing; presses add up (§5.6)", async ({ page, context, baseURL }) => {
  const { warden, moth } = await table(page, context, baseURL!, "PRESSURE COOKER");
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { stress: { current: 20, min: 2 } } })).toEqual({ ok: true });
  const card = page.locator(".crew-card").filter({ hasText: "DESHAWN OKAFOR" });
  const stress = card.locator(".vital").nth(2).locator(".vital__value > span").first();
  await expect(stress).toHaveText("20");
  const up = card.getByRole("button", { name: "Stress +1" });
  await up.click();
  const overflow = page.locator(".prompt").filter({ hasText: "STRESS OVERFLOW" });
  await expect(overflow).toContainText("PICK WHAT LOSES 1");
  await up.click();
  await expect(overflow).toContainText("PICK WHAT LOSES 2");
  await expect(stress).toHaveText("20");
  await expect(page.locator(".prompt").filter({ hasText: "STRESS OVERFLOW" })).toHaveCount(1);
  for (const x of [warden, moth]) x.socket.close();
});

test("PAN-07: a player's request waits on OPS as PANIC REQUESTED; CONFIRM rolls it, HOLD drops it", async ({ page, context, baseURL }) => {
  const { warden, moth } = await table(page, context, baseURL!, "SLOW BURN");
  const request = page.locator(".prompt").filter({ hasText: "PANIC REQUESTED" });
  expect(await moth.emit("panic:request", { characterId: moth.characterId })).toMatchObject({ ok: true });
  await expect(request).toContainText("DESHAWN OKAFOR");
  await expect(request).toContainText("ASKED BY THE PLAYER · STRESS 2");
  await request.getByRole("button", { name: /ADJUST/ }).click();
  await request.getByRole("button", { name: "[+]" }).click();
  const before = warden.seen.rolls.length;
  await request.getByRole("button", { name: /CONFIRM · ROLL/ }).click();
  await expect.poll(() => warden.seen.rolls.length).toBe(before + 1);
  expect(warden.seen.rolls.at(-1)).toMatchObject({ kind: "panic", advantage: "adv", characterId: moth.characterId });
  await expect(request).toHaveCount(0);

  expect(await moth.emit("panic:request", { characterId: moth.characterId })).toMatchObject({ ok: true });
  await request.getByRole("button", { name: /HOLD/ }).click();
  await expect(request).toHaveCount(0);
  expect(warden.seen.rolls).toHaveLength(before + 1);
  for (const x of [warden, moth]) x.socket.close();
});

test("W-03: a Marine's assist gives the Android's [−] to the crew close to both (§5.8, deep review R-007)", async ({ page, context, baseURL }) => {
  const { warden, moth, code } = await table(page, context, baseURL!, "CLOSE QUARTERS");
  const unit = await seated(baseURL!, code, "TIN", "UNIT NINE", "android");
  const brandt = await seated(baseURL!, code, "DRAYMAN", "TOMÁS BRANDT", "teamster");
  const prompt = (kind: string, who: string) => page.locator(".prompt").filter({ hasText: kind }).filter({ hasText: who });
  const asked: { seatIds: string[]; disSeatIds?: string[] }[] = [];
  brandt.socket.on("room:event", (e: { fact: { t: string; demand?: { seatIds: string[]; disSeatIds?: string[] } } }) => void (e.fact.t === "demand:issued" && e.fact.demand && asked.push(e.fact.demand)));

  // At Stress 20 the Marine panics; the trauma prompt names the crew close by.
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { stress: { current: 20, min: 2 } } })).toEqual({ ok: true });
  expect(await warden.emit("panic:call", { characterIds: [moth.characterId] })).toEqual({ ok: true });
  await prompt("PANIC DUE", "DESHAWN OKAFOR").getByRole("button", { name: /^CONFIRM/ }).click();
  const trauma = prompt("TRAUMA", "DESHAWN OKAFOR");
  await trauma.getByRole("button", { name: /ADJUST/ }).click();
  // ADJUST offers the Android's [−] to the close crew who aren't the Android.
  const near = trauma.getByRole("group", { name: "[−] FOR CREW CLOSE TO UNIT NINE" });
  await expect(near.getByRole("button")).toHaveText(["TOMÁS BRANDT"]);
  await near.getByRole("button", { name: "TOMÁS BRANDT" }).click();
  await trauma.getByRole("button", { name: /^CONFIRM/ }).click();
  await expect(trauma).toHaveCount(0);
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]!.disSeatIds).toEqual([brandt.seen.seatId]);
  for (const x of [warden, moth, unit, brandt]) x.socket.close();
});
