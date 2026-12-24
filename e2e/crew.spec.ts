import { expect, test } from "@playwright/test";
import { connect, enterRoom, holdOutgoing, preRolled, seated, offsiteGuard } from "./console.js";

// W-04 · CREW against the built server (e2e/bare-pack.mjs: no skill catalog, no tables): the roster, the editor and its
// dialogs, and the creation wizard, every die the server's.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.4.${++n}` });
  offsiteGuard(page, baseURL!);
});

test("W-04: the roster and the editor: a sheet that can't save says why, Ctrl S saves, seats, CLAIMABLE and DEAD", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "CREW MANIFEST");
  await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await seated(baseURL!, code, "SPARROW", "LENA IBARRA", "scientist");
  await preRolled(warden, "ROSA PIKE");
  await page.goto(`/warden/room/${roomId}/crew`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/CREW/);
  await expect(page.getByRole("button", { name: /^ROSTER 3/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /^IN PLAY 2/ })).toBeVisible();
  await expect(page.getByText("SELECT A CHARACTER OR CREATE ONE")).toBeVisible();

  // An impossible sheet: SAVE lists the problem by its field and sends nothing.
  await page.locator(".roster-item").filter({ hasText: "DESHAWN OKAFOR" }).click();
  await expect(page.locator("#ed-h")).toHaveText(/DESHAWN OKAFOR/);
  const max = await page.getByLabel("HEALTH, maximum").inputValue();
  await page.getByLabel("HEALTH, current").fill("99");
  await expect(page.locator(".editor__status")).toHaveText("UNSAVED CHANGES");
  await page.getByRole("button", { name: /^SAVE/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "CAN'T SAVE · 1 PROBLEM" })).toBeVisible();
  await expect(page.getByText(`99 IS ABOVE MAX ${max}`)).toBeVisible();

  // Fixing the field clears its error at once, before SAVE.
  await page.getByLabel("HEALTH, current").fill(String(Number(max) - 1));
  await expect(page.getByText(`99 IS ABOVE MAX ${max}`)).toBeHidden();
  await expect(page.getByText("CAN'T SAVE")).toBeHidden();

  // Unsaved edits wait while another character is open.
  await page.getByLabel(/PRONOUNS/).fill("he/him");
  await page.locator(".roster-item").filter({ hasText: "ROSA PIKE" }).click();
  await expect(page.locator("#ed-h")).toHaveText(/ROSA PIKE/);
  await page.locator(".roster-item").filter({ hasText: "DESHAWN OKAFOR" }).click();
  await expect(page.getByLabel(/PRONOUNS/)).toHaveValue("he/him");
  await expect(page.locator(".editor__status")).toHaveText("UNSAVED CHANGES");

  // They wait through another module too (each is its own page), and the roster says whose they are.
  await page.locator("#rail").getByRole("link", { name: /OPS/ }).click();
  await expect(page.locator(".crew-card")).toHaveCount(2);
  await page.locator("#rail").getByRole("link", { name: /CREW/ }).click();
  const waiting = page.locator(".roster-item").filter({ hasText: "UNSAVED CHANGES" });
  await expect(waiting).toHaveText(/DESHAWN OKAFOR/);
  await waiting.click();
  await expect(page.getByLabel(/PRONOUNS/)).toHaveValue("he/him");

  // Saved with Ctrl S: it is the server's after a reload.
  await page.keyboard.press("Control+s");
  await expect(page.getByText(/LAST SAVED/)).toBeVisible();
  await page.reload();
  await page.locator(".roster-item").filter({ hasText: "DESHAWN OKAFOR" }).click();
  await expect(page.getByLabel("HEALTH, current")).toHaveValue(String(Number(max) - 1));
  await expect(page.getByLabel(/PRONOUNS/)).toHaveValue("he/him");

  // One live character per seat: MOTH is taken, so ASSIGN waits.
  await page.locator(".roster-item").filter({ hasText: "ROSA PIKE" }).click();
  await page.getByRole("button", { name: /ASSIGN SEAT/ }).click();
  const assign = page.getByRole("dialog", { name: "ASSIGN ROSA PIKE TO A SEAT" });
  await assign.getByRole("radio", { name: /MOTH/ }).click();
  await expect(assign.getByRole("alert")).toContainText("THAT SEAT ALREADY HAS A LIVE CHARACTER");
  await expect(assign.getByRole("button", { name: /^ASSIGN$/ })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(assign).toBeHidden();

  // CLAIMABLE is saved at once.
  const claim = page.getByRole("switch", { name: "CLAIMABLE" });
  await expect(claim).toHaveAttribute("aria-checked", "false");
  await claim.click();
  await expect(claim).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".roster-item").filter({ hasText: "ROSA PIKE" })).toContainText("CLAIMABLE");

  // DEAD asks first, then archives the character and frees the seat for ROSA.
  await page.locator(".roster-item").filter({ hasText: "LENA IBARRA" }).click();
  await page.getByLabel("Status").selectOption("dead");
  const confirm = page.getByRole("alertdialog", { name: "MARK LENA IBARRA AS DEAD?" });
  await expect(confirm).toContainText("frees the seat SPARROW");
  await confirm.getByRole("button", { name: /MARK DEAD/ }).click();
  await expect(page.getByRole("button", { name: /^ARCHIVED 1/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^IN PLAY 1/ })).toBeVisible();
  await page.locator(".roster-item").filter({ hasText: "ROSA PIKE" }).click();
  await page.getByRole("button", { name: /ASSIGN SEAT/ }).click();
  await assign.getByRole("radio", { name: /SPARROW/ }).click();
  await assign.getByRole("button", { name: /^ASSIGN$/ }).click();
  await expect(assign).toBeHidden();
  await expect(page.locator(".roster-item").filter({ hasText: "ROSA PIKE" })).toContainText("SEAT SPARROW");

  // In Spanish, as the design has it: DR is RD, and the item icons have Spanish names.
  await page.getByRole("button", { name: "ES", exact: true }).click();
  await expect(page.locator("label[for=f-armor-dr]")).toHaveText("RD");
  await page.locator("#s-inv").getByRole("button", { name: /AÑADIR/ }).click();
  await page.getByRole("button", { name: "Icono del objeto" }).click();
  await expect(page.getByRole("menuitem", { name: "Botiquín" })).toBeVisible();
});

test("W-04 wizard: built with the keyboard in the book's order, skills and kit typed (no tables), held until complete", async ({ page, context, baseURL }) => {
  const { roomId } = await enterRoom(page, context, baseURL!, "FRESH MEAT");
  await page.goto(`/warden/room/${roomId}/crew`);
  await expect(page.getByText("NO CHARACTERS YET")).toBeVisible();

  // N creates one and opens the wizard; Space rolls (focus is on the panel, not its close button).
  await page.keyboard.press("n");
  const wizard = page.getByRole("dialog", { name: "NEW CHARACTER" });
  await expect(wizard.getByText("STEP 1 / 9")).toBeVisible();
  await expect(wizard.getByRole("button", { name: /^NEXT/ })).toBeDisabled();
  await page.keyboard.press("Space");
  await expect(wizard.locator(".roll-line__total")).toHaveCount(4);
  // The totals come from the roll log; the stats land in their own patch just after: wait for NEXT, never race it.
  await expect(wizard.getByRole("button", { name: /^NEXT/ })).toBeEnabled();
  await page.keyboard.press("ArrowRight");
  await expect(wizard.getByText("STEP 2 / 9")).toBeVisible();
  await wizard.getByRole("button", { name: /ROLL SAVES/ }).click();
  await expect(wizard.locator(".roll-line__total")).toHaveCount(3);
  // The totals come from the roll log; the stats land in their own patch just after: wait for NEXT, never race it.
  await expect(wizard.getByRole("button", { name: /^NEXT/ })).toBeEnabled();
  await page.keyboard.press("ArrowRight");

  // The class: its pick is a stat; a save says it isn't offered.
  await expect(wizard.getByText("STEP 3 / 9")).toBeVisible();
  await wizard.getByRole("radio", { name: /SCIENTIST/ }).click();
  await expect(wizard.getByRole("button", { name: /^NEXT/ })).toBeDisabled();
  await wizard.locator(".pick").filter({ hasText: "SAN" }).click();
  await expect(wizard.getByRole("alert")).toContainText("THAT PICK ISN'T OFFERED");
  const spd = Number(await wizard.locator(".pick").filter({ hasText: "SPD" }).locator("strong").textContent());
  await wizard.locator(".pick").filter({ hasText: "SPD" }).click();
  await expect(wizard.locator(".wizard__sheet dl").first().locator("div").nth(1).locator("dd")).toHaveText(String(Math.min(150, spd + 5)));
  await wizard.getByRole("button", { name: /^NEXT/ }).click();
  await expect(wizard.getByText("STEP 4 / 9")).toBeVisible();
  await wizard.getByRole("button", { name: /ROLL HEALTH/ }).click();
  await expect(wizard.locator(".roll-line__total")).toHaveCount(1);
  await wizard.getByRole("button", { name: /^NEXT/ }).click();

  // Skills by hand: the Scientist's open slots plus the bonus, four rows; three typed for now.
  await expect(wizard.getByText("STEP 5 / 9")).toBeVisible();
  const skills = wizard.getByLabel("SKILL", { exact: true });
  await expect(skills).toHaveCount(4);
  for (const [k, name] of ["Cooking", "Welding", "Cartography"].entries()) await skills.nth(k).fill(name);
  await wizard.getByRole("button", { name: /^NEXT/ }).click();

  // The kit by hand, checked before it's sent.
  await expect(wizard.getByText("CONTENT PACK WITHOUT TABLES")).toBeVisible();
  await wizard.getByLabel("Armor").fill("Work overalls");
  await wizard.getByLabel("WEAPON").fill("Signal pistol");
  await wizard.getByLabel("DAMAGE").fill("1d1x");
  await expect(wizard.getByText(/NOT A DICE FORMULA/)).toBeVisible();
  await expect(wizard.getByRole("button", { name: /^NEXT/ })).toBeDisabled();
  await wizard.getByLabel("DAMAGE").fill("1d10");
  await wizard.getByLabel("INVENTORY").fill("Medkit, Flashlight, Medkit");
  await wizard.getByLabel("TRINKET").fill("A brass compass");
  await wizard.getByLabel("PATCH").fill("GRAVEYARD SHIFT");
  await wizard.getByRole("button", { name: /^NEXT/ }).click();
  await wizard.getByRole("button", { name: /ROLL CREDITS/ }).click();
  await expect(wizard.locator(".roll-line__total")).toHaveCount(1);
  await wizard.getByRole("button", { name: /^NEXT/ }).click();
  await wizard.getByRole("button", { name: /^REVIEW/ }).click();

  // REVIEW holds COMMIT until nothing is missing, and links each gap back to its step.
  await expect(wizard.getByText("SOMETHING IS MISSING BEFORE COMMIT")).toBeVisible();
  await expect(wizard.getByRole("link", { name: "Step 5 · 1 bonus pick left" })).toBeVisible();
  await expect(wizard.getByRole("link", { name: "Step 8 · name is missing" })).toBeVisible();
  await expect(wizard.getByRole("button", { name: /COMMIT/ })).toBeDisabled();
  await page.keyboard.press("Control+Enter");
  await expect(wizard.getByText("SOMETHING IS MISSING BEFORE COMMIT")).toBeVisible();
  // A name typed in step 8 counts, even the server's own default.
  await wizard.getByRole("link", { name: "Step 8 · name is missing" }).click();
  await expect(wizard.getByLabel(/NAME/)).toBeFocused();
  await wizard.getByLabel(/NAME/).fill("CREW");
  await wizard.getByRole("button", { name: /^REVIEW/ }).click();
  // Once the list is back (its skills line shows), the name is no longer on it.
  await expect(wizard.getByRole("link", { name: "Step 5 · 1 bonus pick left" })).toBeVisible();
  await expect(wizard.getByRole("link", { name: "Step 8 · name is missing" })).toHaveCount(0);
  await wizard.getByRole("link", { name: "Step 5 · 1 bonus pick left" }).click();
  await skills.nth(3).fill("Bookkeeping");
  await wizard.getByRole("button", { name: /^NEXT/ }).click();
  await expect(wizard.getByLabel("TRINKET")).toHaveValue("A brass compass");
  await wizard.getByRole("button", { name: /^NEXT/ }).click();
  await wizard.getByRole("button", { name: /^NEXT/ }).click();
  await wizard.getByLabel(/NAME/).fill("AMARA OSEI");
  await wizard.getByLabel(/PRONOUNS/).fill("she/her");
  await wizard.getByRole("button", { name: /^REVIEW/ }).click();
  await expect(wizard.getByText("ALL SET")).toBeVisible();
  await page.keyboard.press("Control+Enter");
  await expect(wizard.getByRole("status")).toContainText("AMARA OSEI JOINS THE CREW");

  // The sheet as built, in the editor.
  await wizard.getByRole("button", { name: /OPEN IN EDITOR/ }).click();
  await expect(wizard).toBeHidden();
  await expect(page.locator("#ed-h")).toHaveText(/AMARA OSEI/);
  await expect(page.locator(".roster-item").filter({ hasText: "AMARA OSEI" })).toContainText("ACTIVE");
  await expect(page.getByLabel(/PRONOUNS/)).toHaveValue("she/her");
  await expect(page.getByLabel("SKILL", { exact: true })).toHaveCount(4);
  await expect(page.getByRole("textbox", { name: "TRINKET" })).toHaveValue("A brass compass");
  // A repeated item name is one item.
  await expect(page.getByLabel("ITEM", { exact: true })).toHaveCount(2);
});

test("W-04 wizard: closing keeps the half-built character, which reopens where it stopped; OPS's EDIT lands on the editor", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "UNFINISHED");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/crew`);
  // A double click makes one character, not two.
  await page.getByRole("button", { name: /NEW CHARACTER/ }).dblclick();
  const wizard = page.getByRole("dialog", { name: "NEW CHARACTER" });
  await expect(wizard.getByText("STEP 1 / 9")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(wizard.locator(".roll-line__total")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(wizard).toBeHidden();
  const draft = page.locator(".roster-item").filter({ hasText: "CREATING" });
  await expect(draft).toHaveCount(1);
  await expect(draft).toContainText("UNASSIGNED");
  await draft.click();
  await expect(wizard.getByText("STEP 2 / 9")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto(`/warden/room/${roomId}/crew?character=${moth.characterId}`);
  await expect(page.locator("#ed-h")).toHaveText(/DESHAWN OKAFOR/);
  // One still being created opens in the wizard, where it stopped.
  await page.goto(`/warden/room/${roomId}/crew?character=${warden.seen.characters.at(-1)}`);
  await expect(wizard.getByText("STEP 2 / 9")).toBeVisible();
});

test("W-04 editor: what play changes during an edit shows through and saves, field by field (external review F-16)", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "LIVE WIRE");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const rifle = { id: "w1", name: "PULSE RIFLE", damage: "1d10", woundType: "gunshot", antiArmor: false, shots: 10, capacity: 10, spareMags: 1, range: "long", notes: "" };
  expect(await warden.emit("character:update", { characterId: moth.characterId, patch: { weapons: [rifle] } })).toEqual({ ok: true });
  await page.goto(`/warden/room/${roomId}/crew?character=${moth.characterId}`);
  await expect(page.locator("#ed-h")).toHaveText(/DESHAWN OKAFOR/);
  const current = page.getByLabel("HEALTH, current");
  const max = page.getByLabel("HEALTH, maximum");
  const health = Number(await current.inputValue());

  // The Warden raises the maximum and renames the rifle, and saves nothing yet.
  await max.fill(String(health + 5));
  await page.getByLabel("WEAPON", { exact: true }).fill("PULSE RIFLE MK2");
  await expect(page.locator(".editor__status")).toHaveText("UNSAVED CHANGES");
  // Meanwhile the table plays: a 2-point hit, and the player fires once. The open editor shows both beside the edits.
  expect(await warden.emit("damage:apply", { characterIds: [moth.characterId], amount: 2, woundType: "blunt" })).toEqual({ ok: true });
  expect(await moth.emit("weapon:fire", { characterId: moth.characterId, weaponId: "w1" })).toEqual({ ok: true, id: expect.any(String) });
  await expect(current).toHaveValue(String(health - 2));
  await expect(page.getByLabel("Shots")).toHaveValue("9");
  await expect(max).toHaveValue(String(health + 5));

  // SAVE keeps play's changes: the hit and the shot stay spent.
  await page.keyboard.press("Control+s");
  await expect(page.getByText(/LAST SAVED/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("HEALTH, current")).toHaveValue(String(health - 2));
  await expect(page.getByLabel("HEALTH, maximum")).toHaveValue(String(health + 5));
  await expect(page.getByLabel("WEAPON", { exact: true })).toHaveValue("PULSE RIFLE MK2");
  await expect(page.getByLabel("Shots")).toHaveValue("9");
  for (const x of [warden, moth]) x.socket.close();
});

test("W-04: NEW CHARACTER builds the one it made, even when a player's lands first (external review F-19)", async ({ page, context, baseURL }) => {
  const hold = await holdOutgoing(page, "character:create");
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "CROWDED BAY");
  await page.goto(`/warden/room/${roomId}/crew`);
  await expect(page.getByText("NO CHARACTERS YET")).toBeVisible();
  await hold.ready();
  await page.getByRole("button", { name: /NEW CHARACTER/ }).click();
  await expect.poll(() => hold.count()).toBe(1);
  // A player creates theirs while the Warden's request is still on its way.
  const sparrow = connect(baseURL!);
  expect(await sparrow.emit("room:join", { as: "player", code, displayName: "SPARROW" })).toEqual({ ok: true });
  expect(await sparrow.emit("character:create", { name: "LENA IBARRA" })).toMatchObject({ ok: true });
  await expect(page.locator(".roster-item").filter({ hasText: "LENA IBARRA" })).toBeVisible();
  hold.release();
  const wizard = page.getByRole("dialog", { name: "NEW CHARACTER" });
  await expect(wizard.getByText("STEP 1 / 9")).toBeVisible();
  await expect(wizard.locator(".wizard__sheet")).toContainText("UNASSIGNED");
  await expect(wizard.locator(".wizard__sheet")).not.toContainText("LENA IBARRA");
  for (const x of [warden, sparrow]) x.socket.close();
});

test("W-04: a skill field with no known skill says so, and links to ROOM's SKILL LIST (Andrés at the table, 2026-10-27)", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "NO SKILLS YET");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/crew`);
  await page.locator(".roster-item").filter({ hasText: "DESHAWN OKAFOR" }).click();
  await page.locator("#s-sk").getByRole("button", { name: /ADD/ }).click();
  // The generic pack names no skill and the room lists none: the field says why, never an empty nothing.
  await page.getByLabel("SKILL", { exact: true }).last().focus();
  const known = page.getByRole("listbox", { name: "Known skills" });
  await expect(known).toContainText("No skills listed for this room yet");
  await known.getByRole("link", { name: "ROOM · SKILL LIST" }).click();
  await expect(page).toHaveURL(new RegExp(`/warden/room/${roomId}/room#skill-list$`));
  await expect(page.locator("#skill-list")).toBeFocused();
  for (const s of [warden, moth]) s.socket.close();
});
