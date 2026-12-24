import { expect, test, type Locator } from "@playwright/test";
import { connect, enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";

// W-04 against a pack with a skill catalog and kit tables (e2e/catalog-pack.mjs, invented names): the editor's catalog
// check, the skill tree (PRD #85, #86: one tree on every screen, by the book in creation) and the table rolls.

test.use({ baseURL: process.env.E2E_CATALOG_URL });

/** The values of a list of inputs, read until they settle. */
const values = (inputs: Locator) => expect.poll(() => inputs.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value)));

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  // The repeat index too: --repeat-each reloads this file, restarting n, and would reuse one address until its budget ran out.
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.5.${test.info().repeatEachIndex % 256}.${++n}` });
  offsiteGuard(page, baseURL!);
});

test("W-04 editor with a catalog: a catalog skill however it is typed, at its tier, saved without what leads to it (the Warden's to give, PRD #86)", async ({ page, context, baseURL }) => {
  const { code, roomId } = await enterRoom(page, context, baseURL!, "CATALOG");
  await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/crew`);
  await page.locator(".roster-item").filter({ hasText: "DESHAWN OKAFOR" }).click();
  // Typed in any case, a catalog skill takes its tier. What leads to it is asked of a player's creation, never of the Warden's sheet (PRD #86).
  const addSkill = page.locator("#s-sk").getByRole("button", { name: /ADD/ });
  await addSkill.click();
  // The list under the field offers the catalog's own spellings (issue #7).
  await page.getByLabel("SKILL", { exact: true }).last().focus();
  await expect(page.getByRole("listbox", { name: "Known skills" }).getByRole("option", { name: "Hull Repair", exact: true })).toHaveCount(1);
  await page.getByLabel("SKILL", { exact: true }).last().fill("hull repair");
  await expect(page.getByLabel("TIER", { exact: true }).last()).toHaveValue("expert");
  await page.keyboard.press("Control+s");
  await expect(page.getByText(/LAST SAVED/)).toBeVisible();
  await page.reload();
  await page.locator(".roster-item").filter({ hasText: "DESHAWN OKAFOR" }).click();
  await values(page.getByLabel("SKILL", { exact: true })).toEqual(["Hull Repair"]);
});

test("W-04 wizard with a catalog: the skill tree and its bonus, the kit on the tables, credits that would give up the loadout", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "TREE AND TABLES");
  await page.goto(`/warden/room/${roomId}/crew`);
  await expect(page.getByText("NO CHARACTERS YET")).toBeVisible();
  await page.keyboard.press("n");
  const wizard = page.getByRole("dialog", { name: "NEW CHARACTER" });
  await expect(wizard.getByText("STEP 1 / 9")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(wizard.locator(".roll-line__total")).toHaveCount(4);
  // The totals come from the roll log; the stats land in their own patch just after: wait for NEXT, never race it.
  await expect(wizard.getByRole("button", { name: /^NEXT/ })).toBeEnabled();
  await page.keyboard.press("ArrowRight");
  await wizard.getByRole("button", { name: /ROLL SAVES/ }).click();
  await expect(wizard.locator(".roll-line__total")).toHaveCount(3);
  // The totals come from the roll log; the stats land in their own patch just after: wait for NEXT, never race it.
  await expect(wizard.getByRole("button", { name: /^NEXT/ })).toBeEnabled();
  await page.keyboard.press("ArrowRight");
  await wizard.getByRole("radio", { name: /MARINE/ }).click();
  await wizard.getByRole("button", { name: /^NEXT/ }).click();
  await wizard.getByRole("button", { name: /ROLL HEALTH/ }).click();
  await expect(wizard.locator(".roll-line__total")).toHaveCount(1);
  await wizard.getByRole("button", { name: /^NEXT/ }).click();

  // The tree, by the book (PRD #86): the Marine's own skills fixed, an expert open through one of them, another
  // waiting for what leads to it.
  await expect(wizard.locator(".skill-node--fixed")).toHaveText([/COOKING\s*CLASS/, /WELDING\s*CLASS/]);
  await expect(wizard.locator('.skill-node--fixed[aria-pressed="true"]')).toHaveCount(2);
  const node = (name: string) => wizard.locator(".skill-node").filter({ hasText: name });
  await expect(node("NAVIGATION")).toBeDisabled();
  await expect(node("NAVIGATION")).toHaveAttribute("title", "NEEDS A PREREQUISITE");
  // Pointing at a skill, one still closed included, lights its lines and the skills at their other ends.
  await node("NAVIGATION").hover();
  await expect(wizard.locator(".skill-links__hot")).toHaveCount(2);
  await expect(wizard.locator(".skill-node--linked")).toHaveText([/CARTOGRAPHY/, /DEEP SPACE ROUTING/]);
  await node("FUSION CUISINE").click();
  await expect(node("FUSION CUISINE")).toHaveAttribute("aria-pressed", "true");
  // The bonus is spent (1 expert): the 2-trained option is gone.
  await expect(node("CARTOGRAPHY")).toHaveAttribute("title", "NOT IN THIS BONUS");
  await expect(wizard.locator(".budget__value")).toHaveText("USED 1 EXPERT");
  // Tab goes down the tree as it reads: each column's cells in row order.
  const cells = await wizard.locator(".skill-cell").evaluateAll((els) => els.map((c) => [getComputedStyle(c).gridColumnStart, Number(getComputedStyle(c).gridRowStart)] as [string, number]));
  for (const [k, [column, row]] of cells.entries()) if (k > 0 && column === cells[k - 1]![0]) expect(row).toBeGreaterThan(cells[k - 1]![1]);
  await wizard.getByRole("button", { name: /^NEXT/ }).click();

  // The kit on the tables: trinket and patch first. The ×10 credits may come before the loadout and leave it open (OQ-25).
  await expect(wizard.getByText("STEP 6 / 9")).toBeVisible();
  await wizard.getByRole("button", { name: /^TRINKET$/ }).click();
  await expect(wizard.locator(".kit-card__result")).toHaveText(["A brass compass"]);
  await wizard.getByRole("button", { name: /^PATCH$/ }).click();
  await expect(wizard.locator(".kit-card__result")).toHaveCount(2);
  await wizard.getByRole("button", { name: /^NEXT/ }).click();
  await wizard.getByRole("button", { name: /ROLL CREDITS/ }).click();
  await expect(wizard.locator(".roll-line__total")).toHaveCount(1);
  await wizard.getByRole("button", { name: /BACK/ }).click();
  await expect(wizard.getByText("No longer: the credits are rolled.")).toBeVisible();
  await expect(wizard.getByRole("button", { name: /FORGO LOADOUT/ })).toBeDisabled();
  await wizard.getByRole("button", { name: /^LOADOUT$/ }).click();
  await expect(wizard.locator(".kit-card__entry")).toContainText("GALLEY KIT");
  await expect(wizard.locator(".kit-list li").filter({ hasText: "Cleaver" }).locator("[data-icon]")).toHaveAttribute("data-icon", "item.knife");
  await expect(wizard.locator(".kit-list li").filter({ hasText: "Rivet gun" })).toContainText("4/4 · 1 SPARE");
  await expect(wizard.getByRole("button", { name: /FORGO LOADOUT/ })).toBeDisabled();
  // START SESSION empties the log of rolls: the loadout stays decided, its gear on the sheet (external review F-29).
  expect(await warden.emit("session:start")).toEqual({ ok: true });
  await expect(page.locator(".status-dot--pulse")).toBeVisible();
  await expect(wizard.locator(".kit-card__entry")).toHaveCount(0);
  await expect(wizard.locator(".kit-list li").filter({ hasText: "Rivet gun" })).toBeVisible();
  // Decided, no first roll is offered again; only the Warden's RE-ROLL (PRD #77).
  await expect(wizard.getByRole("button", { name: /^LOADOUT$/ })).toHaveCount(0);
  await expect(wizard.getByRole("button", { name: "RE-ROLL · LOADOUT" })).toBeEnabled();
  await expect(wizard.getByRole("button", { name: /FORGO LOADOUT/ })).toBeDisabled();
  await wizard.getByRole("button", { name: /^NEXT/ }).click();
  await expect(wizard.getByText("This character already rolled it.", { exact: false })).toBeVisible();
  await wizard.getByRole("button", { name: /^NEXT/ }).click();
  await wizard.getByLabel(/NAME/).fill("MAX VOLKOV");
  await wizard.getByRole("button", { name: /^REVIEW/ }).click();
  await expect(wizard.getByText("ALL SET")).toBeVisible();
  await page.keyboard.press("Control+Enter");
  await wizard.getByRole("button", { name: /OPEN IN EDITOR/ }).click();
  await values(page.getByLabel("SKILL", { exact: true })).toEqual(["Cooking", "Welding", "Fusion Cuisine"]);
  await expect(page.getByRole("textbox", { name: "TRINKET" })).toHaveValue("A brass compass");
});

test("C-02 with a catalog: the phone's skill tree (the console's own: fixed, picked, waiting for a prerequisite) and the kit on the tables", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL!, "PHONE TREE");
  await page.setViewportSize({ width: 390, height: 844 });
  const me = connect(baseURL!);
  expect(await me.emit("room:join", { as: "player", code, displayName: "WREN" })).toEqual({ ok: true });
  await expect.poll(() => me.seen.resumeToken).toBeTruthy();
  await saveSeat(page, { code, resumeToken: me.seen.resumeToken, callsign: "WREN", roomName: "PHONE TREE" });
  me.socket.close();
  await page.goto("/crew/character");
  await page.getByRole("button", { name: "CREATE A CHARACTER" }).click();
  const next = () => page.getByRole("button", { name: "NEXT" }).click();
  await page.getByRole("button", { name: "ROLL STATS" }).click();
  await expect(page.getByRole("button", { name: "NEXT" })).toBeEnabled();
  await next();
  await page.getByRole("button", { name: "ROLL SAVES" }).click();
  await expect(page.getByRole("button", { name: "NEXT" })).toBeEnabled();
  await next();
  await page.getByRole("button", { name: /MARINE/ }).click();
  await next();
  await page.getByRole("button", { name: "ROLL HEALTH" }).click();
  await expect(page.getByRole("button", { name: "NEXT" })).toBeEnabled();
  await next();

  // The same tree as the console's (Andrés, 2026-11-16), scrolled sideways on a phone, by the book (PRD #86): the
  // Marine's own skills fixed, a skill nothing leads to yet closed. A tap on it still lights its lines.
  await expect(page.locator(".skill-node--fixed")).toHaveText([/COOKING\s*CLASS/, /WELDING\s*CLASS/]);
  await expect(page.locator('.skill-node--fixed[aria-pressed="true"]')).toHaveCount(2);
  const chip = (name: string) => page.getByRole("button", { name: new RegExp(`^${name}`) });
  await expect(page.locator(".budget__count")).toHaveText("2 OF 3 PICKS");
  await expect(chip("NAVIGATION")).toBeDisabled();
  await chip("NAVIGATION").click({ force: true });
  await expect(page.locator(".skill-links__hot")).toHaveCount(2);
  await expect(chip("NAVIGATION")).toHaveAttribute("aria-pressed", "false");
  await chip("FUSION CUISINE").click();
  await expect(chip("FUSION CUISINE")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".budget__count")).toHaveText("3 OF 3 PICKS");
  // The bonus is spent (1 expert): the 2-trained option is gone.
  await expect(chip("CARTOGRAPHY")).toBeDisabled();
  await next();

  // The kit on the tables; once the loadout is rolled FORGO says why it is off.
  await expect(page.locator(".step-title")).toContainText("STEP 6 OF 9");
  await page.getByRole("button", { name: "ROLL TRINKET" }).click();
  await expect(page.locator(".pack-slot")).toContainText("TRINKET · A BRASS COMPASS");
  await page.getByRole("button", { name: "ROLL LOADOUT" }).click();
  await expect(page.locator(".pack-slot")).toContainText("FROM THE MARINE TABLE · GALLEY KIT");
  await expect(page.locator(".pack-slot")).toContainText("GALLEY APRON (1 AP) · CLEAVER · RIVET GUN (4 SHOTS, 1 MAG) · SPICE TIN");
  await expect(page.getByRole("button", { name: /FORGO THE LOADOUT/ })).toBeDisabled();
  await expect(page.locator(".forgo__reason")).toHaveText("No longer: the loadout is rolled.");
  await page.getByRole("button", { name: "ROLL PATCH" }).click();
  await expect(page.getByRole("button", { name: "NEXT" })).toBeEnabled();
  warden.socket.close();
});

test("the crew file's EDIT SKILLS: the tree on the player's own sheet while SHEET LOCK is off (PRD #85)", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code } = await enterRoom(page, context, baseURL!, "OWN SKILLS");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.setViewportSize({ width: 390, height: 844 });
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "OWN SKILLS" });
  moth.socket.close();
  await page.goto("/crew");
  await expect(page.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  await expect(page.locator(".skill-tag")).toHaveCount(0);

  // The class's own are in; the bonus is picked by the book, as in creation (PRD #86). SAVE writes them all.
  await page.getByRole("button", { name: "EDIT SKILLS" }).click();
  const panel = page.getByRole("dialog", { name: "EDIT SKILLS" });
  await expect(panel.locator('.skill-node[aria-pressed="true"]')).toHaveText([/COOKING/, /WELDING/]);
  await expect(panel.getByRole("button", { name: /^STARSHIP DESIGN/ })).toBeDisabled();
  await panel.getByRole("button", { name: /^FUSION CUISINE/ }).click();
  await panel.getByRole("button", { name: "SAVE" }).click();
  await expect(panel).toBeHidden();
  await expect(page.locator(".skill-tag")).toHaveText([/COOKING\s*\+10/, /WELDING\s*\+10/, /FUSION CUISINE\s*\+15/]);

  // Under SHEET LOCK the skills are the Warden's to change: the button goes.
  expect(await warden.emit("room:settings", { sheetLock: true })).toEqual({ ok: true });
  await expect(page.getByRole("button", { name: "EDIT SKILLS" })).toBeHidden();
  warden.socket.close();
});

test("M7: a Spanish crew file reads the pack's own Spanish for the kit it rolled; one typed by hand reads as written", async ({ page, context, baseURL, browser }) => {
  const { warden, code } = await enterRoom(page, context, baseURL!, "KIT IN SPANISH");
  // A marine whose kit comes from the tables: loadout, trinket and patch rolled before COMMIT.
  const p = connect(baseURL!);
  expect(await p.emit("room:join", { as: "player", code, displayName: "MOTH" })).toEqual({ ok: true });
  await p.emit("character:create", { name: "DESHAWN OKAFOR" });
  await expect.poll(() => p.seen.characters.length).toBeGreaterThan(0);
  const characterId = p.seen.characters[0]!;
  for (const step of ["stats", "saves"]) await p.emit("character:creation-roll", { characterId, step });
  for (const picks of [[], ["intellect"], ["strength"]]) if ((await p.emit("character:creation-class", { characterId, classId: "marine", picks })).ok) break;
  for (const step of ["health", "loadout", "trinket", "patch"]) expect(await p.emit("character:creation-roll", { characterId, step })).toMatchObject({ ok: true });
  expect(await p.emit("character:commit", { characterId })).toEqual({ ok: true });
  // The Warden adds a condition by hand: it reads as typed in either language.
  expect(await warden.emit("character:update", { characterId, patch: { conditions: [{ id: "x1", name: "Seasick", notes: "", source: "warden", effects: [] }] } })).toEqual({ ok: true });

  const phone = await browser.newContext({ baseURL, locale: "en-US", viewport: { width: 390, height: 844 }, extraHTTPHeaders: { "x-forwarded-for": `10.5.200.${n}` } });
  const crew = await phone.newPage();
  await crew.goto("/join");
  await crew.evaluate((seat) => { localStorage.setItem("atl45.seat", JSON.stringify(seat)); localStorage.setItem("atl45.locale", "es"); }, { code, resumeToken: p.seen.resumeToken, callsign: "MOTH", roomName: "", name: "", lastSeen: Date.now() });
  await crew.goto("/crew");
  const file = crew.locator("#program-crew");
  for (const word of ["UNA BRÚJULA DE LATÓN", "TURNO DE NOCHE", "CUCHILLA", "DELANTAL DE COCINA", "LATA DE ESPECIAS", "SEASICK"]) await expect(file).toContainText(word);
  // In English, the pack's English.
  await crew.evaluate(() => localStorage.setItem("atl45.locale", "en"));
  await crew.reload();
  for (const word of ["A BRASS COMPASS", "GRAVEYARD SHIFT", "CLEAVER", "GALLEY APRON", "SPICE TIN"]) await expect(file).toContainText(word);
  await phone.close();
  for (const x of [warden, p]) x.socket.close();
});
