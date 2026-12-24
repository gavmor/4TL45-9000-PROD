import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { enterRoom, offsiteGuard, phoneFor, seated } from "./console.js";
import { ROOMS, square, upload } from "./deck.js";

// Issue #13 (PUZ-01…08), phase 1, against the built server: W-05's PUZZLES makes a KEYPAD and links it to a locker; the
// player sees a lock on NAV and asks for ACCESS; the Warden DENIES, then ARMS it with a watcher; the solver's tries,
// the Warden's HINT, MINIMISE and the PUZZLE chip, the solve. A crewmate outside the run never receives it, nor the
// code, on any transport (WebSocket and long-polling).

let n = 0;
/**
 * The VAULT's code as a value on the wire. Standing alone: a random id ("47193d09-…") or a timestamp holding the same
 * digits isn't a leak, and failed CI as one (2026-12-24).
 */
const CODE = /(^|[^0-9a-z])4719([^0-9a-z]|$)/i;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.59.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("puzzles: a KEYPAD linked to a locker; ACCESS, DENY, ARM; tries, HINT, MINIMISE, solved; nothing for a crewmate", async ({ page, context, baseURL, browser }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "VAULT CHECK");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const kai = await seated(baseURL!, code, "KAI", "LENA IBARRA", "scientist");
  const vex = await seated(baseURL!, code, "VEX", "VESPER-7", "android");
  const heard: string[] = [];
  kai.socket.on("room:event", (e: { fact: { t: string } }) => heard.push(e.fact.t));
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const corridor = (await warden.emit("zone:save", { name: "CORRIDOR", polygon: square(ROOMS.corridor) })).id!;
  expect(await warden.emit("zones:reveal", { zoneIds: [corridor], revealed: true })).toEqual({ ok: true });
  expect(await warden.emit("token:place", { kind: "prop", label: "LOCKER", icon: "obj.locker", x: 300, y: 240 })).toMatchObject({ ok: true });
  const okafor = await phoneFor(browser, baseURL!, code, moth, "MOTH", `10.0.59.${100 + n}`, { program: /NAV/ });
  const vesper = await phoneFor(browser, baseURL!, code, vex, "VEX", `10.0.59.${150 + n}`, { program: /NAV/ });
  const nav = okafor.page.locator("#program-nav");

  // The library: a KEYPAD, its code set, three tries, on the clock, one hint, opened from the locker.
  await page.getByRole("button", { name: /^PUZZLES/ }).click();
  await page.getByRole("button", { name: "NEW PUZZLE" }).click();
  const editor = page.getByRole("dialog", { name: /NEW PUZZLE/ });
  await editor.getByLabel("NAME").fill("VAULT");
  await editor.getByLabel("DIGITS").fill("4719");
  await editor.getByLabel("TRIES", { exact: true }).fill("3");
  await editor.getByRole("checkbox", { name: "AGAINST THE CLOCK" }).check();
  await editor.getByLabel("CLOCK", { exact: true }).fill("05:00");
  await editor.getByRole("checkbox", { name: "LOCKER" }).check();
  await editor.getByRole("button", { name: /SAVE/ }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.locator(".puzzle-item")).toContainText(["VAULTKEYPAD4719Opens from LOCKER"]);

  // The player: a lock on the locker, never the puzzle; ACCESS asks; the Warden sees it from the rail and DENIES.
  await expect(nav.getByRole("img", { name: "PROP LOCKER · ACCESS" })).toBeVisible();
  await nav.getByRole("button", { name: "ACCESS" }).click();
  await expect(nav.getByText("ASKED")).toBeVisible();
  await expect(page.locator(".rail__item .badge")).toHaveText("1");
  await expect(page.locator(".puzzle-request")).toContainText("DESHAWN OKAFOR at LOCKER");
  await page.locator(".puzzle-request").getByRole("button", { name: "DENY" }).click();
  await expect(nav.getByText("ACCESS DENIED by the Warden.")).toBeVisible();
  await expect(page.locator(".rail__item .badge")).toHaveCount(0);

  // ACCESS again; ARM answers it, the asker solving, KAI watching.
  await nav.getByRole("button", { name: "ACCESS" }).click();
  await page.locator(".puzzle-request").getByRole("button", { name: "ARM" }).click();
  const arm = page.getByRole("dialog", { name: /ARM/ });
  await expect(arm.getByLabel("SOLVER")).toHaveValue(moth.seen.seatId!);
  await arm.getByRole("checkbox", { name: /LENA IBARRA/ }).check();
  await arm.getByRole("button", { name: /ARM IT/ }).click();
  await expect(arm).toHaveCount(0);

  // The solver's screen: the keypad, a wrong try and how many digits are in place, on the Warden's monitor too.
  const screen = okafor.page.getByRole("dialog", { name: "VAULT" });
  await expect(screen).toBeVisible();
  await expect(screen.getByText("YOU SOLVE THIS")).toBeVisible();
  // Armed is never read as denied, not even between the run and the answer.
  await expect(nav.getByText("ACCESS DENIED by the Warden.")).toHaveCount(0);
  const keypad = screen.getByRole("group", { name: "Keypad" });
  for (const d of "4710") await keypad.getByRole("button", { name: d, exact: true }).click();
  await keypad.getByRole("button", { name: "ENTER" }).click();
  await expect(screen.locator(".puzzle__result")).toHaveText("WRONG · 3 IN PLACE");
  await expect(screen.getByText("2 TRIES LEFT")).toBeVisible();
  const run = page.locator(".puzzle-run");
  await expect(run.locator(".puzzle-moves")).toContainText("47103 IN PLACE");
  await expect(run.locator(".tag")).toHaveText("RUNNING");
  await expect.poll(() => heard.filter((t) => t === "puzzle:run").length).toBeGreaterThanOrEqual(2);

  // HINT: the first digit, marked on the solver's display.
  await run.getByRole("button", { name: "HINT" }).click();
  await expect(screen.getByText("HINT · DIGIT 1 IS 4")).toBeVisible();
  // Nothing of the code on any phone yet; nothing of the run at all on a crewmate's.
  for (const wire of [okafor.wire, vesper.wire]) expect(wire.join("\n")).not.toMatch(CODE);
  expect(vesper.wire.join("\n")).not.toMatch(/puzzle:|"VAULT"|"puzzleRuns":\[\{/);
  await expect(vesper.page.getByRole("dialog")).toHaveCount(0);

  // MINIMISE: the PUZZLE chip brings it back; the right code by keyboard opens it.
  await screen.getByRole("button", { name: "MINIMISE" }).click();
  await expect(screen).toHaveCount(0);
  await okafor.page.getByRole("button", { name: "PUZZLE", exact: true }).click();
  await expect(screen).toBeVisible();
  await okafor.page.keyboard.type("4719");
  await okafor.page.keyboard.press("Enter");
  const done = okafor.page.getByRole("dialog", { name: "ACCESS GRANTED" });
  await expect(done).toBeVisible();
  await expect(run.locator(".tag")).toHaveText("SOLVED");
  await done.getByRole("button", { name: "DONE" }).click();
  await expect(done).toHaveCount(0);
  expect(vesper.wire.join("\n")).not.toMatch(CODE);
  for (const x of [okafor, vesper]) await x.close();
  for (const x of [warden, moth, kai, vex]) x.socket.close();
});

// GIVE UP: the solver asks in two taps; the Warden, warned on the rail, REFUSES, then ALLOWS it: ABANDONED on both screens.
test("puzzles: a watcher who also solves another puzzle has a PUZZLE chip for each one put away (audit A12)", async ({ page, context, baseURL, browser }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "TWO LOCKS");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const kai = await seated(baseURL!, code, "KAI", "LENA IBARRA", "scientist");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const keypad = (name: string, digits: string) => ({ name, type: "keypad", keypad: { code: digits, length: 4, feedback: "inPlace" }, attempts: 3, lockout: "fail", timeMs: null, hints: 0 });
  const alpha = (await warden.emit("puzzle:save", keypad("ALPHA", "1111"))).id!;
  const beta = (await warden.emit("puzzle:save", keypad("BETA", "2222"))).id!;
  const okafor = await phoneFor(browser, baseURL!, code, moth, "MOTH", `10.0.59.${200 + n}`, { program: /NAV/ });
  // MOTH watches ALPHA (KAI solves) and puts it away; then solves BETA and puts that away too.
  expect(await warden.emit("puzzle:arm", { puzzleId: alpha, solverSeatId: kai.seen.seatId, watcherSeatIds: [moth.seen.seatId] })).toMatchObject({ ok: true });
  const a = okafor.page.getByRole("dialog", { name: "ALPHA" });
  await a.getByRole("button", { name: "MINIMISE" }).click();
  await expect(a).toHaveCount(0);
  expect(await warden.emit("puzzle:arm", { puzzleId: beta, solverSeatId: moth.seen.seatId })).toMatchObject({ ok: true });
  const b = okafor.page.getByRole("dialog", { name: "BETA" });
  await b.getByRole("button", { name: "MINIMISE" }).click();
  await expect(b).toHaveCount(0);
  // A chip for each, named: BETA comes back to be solved, then ALPHA to be watched.
  await okafor.page.getByRole("button", { name: "PUZZLE · BETA" }).click();
  await expect(b.getByText("YOU SOLVE THIS")).toBeVisible();
  await b.getByRole("button", { name: "MINIMISE" }).click();
  await okafor.page.getByRole("button", { name: "PUZZLE · ALPHA" }).click();
  await expect(a).toBeVisible();
  await okafor.close();
  for (const x of [warden, moth, kai]) x.socket.close();
});

test("puzzles: GIVE UP asked, refused, asked again and allowed", async ({ page, context, baseURL, browser }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "GIVE UP");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const puzzleId = (await warden.emit("puzzle:save", { name: "VAULT", type: "keypad", keypad: { code: "4719", length: 4, feedback: "inPlace" }, attempts: 3, lockout: "fail", timeMs: null, hints: 1 })).id!;
  const okafor = await phoneFor(browser, baseURL!, code, moth, "MOTH", `10.0.59.${100 + n}`, { program: /NAV/ });
  expect(await warden.emit("puzzle:arm", { puzzleId, solverSeatId: moth.seen.seatId })).toMatchObject({ ok: true });
  await page.getByRole("button", { name: /^PUZZLES/ }).click();
  const screen = okafor.page.getByRole("dialog", { name: "VAULT" });
  const run = page.locator(".puzzle-run");
  const ask = async () => {
    await screen.getByRole("button", { name: "GIVE UP" }).click();
    await screen.getByRole("button", { name: "ASK THE WARDEN" }).click();
    await expect(screen.getByText("Asked the Warden to give up. Waiting for an answer.")).toBeVisible();
    await expect(screen.getByRole("button", { name: "GIVE UP" })).toHaveCount(0);
    await expect(page.locator(".rail__item .badge")).toHaveText("1");
  };
  // KEEP TRYING takes the question back without asking.
  await screen.getByRole("button", { name: "GIVE UP" }).click();
  await screen.getByRole("button", { name: "KEEP TRYING" }).click();
  await expect(screen.getByRole("button", { name: "GIVE UP" })).toBeVisible();
  await ask();
  await expect(run).toContainText("DESHAWN OKAFOR asks to give up.");
  await run.getByRole("button", { name: "REFUSE" }).click();
  await expect(screen.getByText("The Warden refused. Keep going.")).toBeVisible();
  await expect(page.locator(".rail__item .badge")).toHaveCount(0);
  await ask();
  await run.getByRole("button", { name: "ALLOW" }).click();
  await expect(okafor.page.getByRole("dialog", { name: "ABANDONED" })).toBeVisible();
  await expect(run.locator(".tag")).toHaveText("ABANDONED");
  await okafor.close();
  for (const x of [warden, moth]) x.socket.close();
});

// Phase 2 (PUZ-03, PUZ-06, PUZ-07): a PASSWORD with a clue card that shows the answer, held by KAI; HINT strikes a word;
// SEND CLUE AS MAIL; then WIRES in order, a wrong cut costing a try. The clue reaches its holder alone; VEX gets nothing.
test("puzzles: PASSWORD with a clue card, WIRES in order; the clue reaches its holder alone", async ({ page, context, baseURL, browser }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "VAULT CHECK");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const kai = await seated(baseURL!, code, "KAI", "LENA IBARRA", "scientist");
  const vex = await seated(baseURL!, code, "VEX", "VESPER-7", "android");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const okafor = await phoneFor(browser, baseURL!, code, moth, "MOTH", `10.0.59.${100 + n}`, { program: /NAV/ });
  const ibarra = await phoneFor(browser, baseURL!, code, kai, "KAI", `10.0.59.${150 + n}`, { program: /NAV/ });
  const vesper = await phoneFor(browser, baseURL!, code, vex, "VEX", `10.0.59.${200 + n}`, { program: /NAV/ });

  // PASSWORD: six words, CRANE the password, a clue card that shows it.
  await page.getByRole("button", { name: /^PUZZLES/ }).click();
  await page.getByRole("button", { name: "NEW PUZZLE" }).click();
  const editor = page.getByRole("dialog", { name: /NEW PUZZLE/ });
  await editor.getByLabel("NAME").fill("TERMINAL");
  await editor.getByRole("button", { name: "PASSWORD", exact: true }).click();
  await editor.getByLabel("THE WORDS ON SCREEN").fill("orbit plant crane ghost vault spine");
  await editor.getByLabel("THE PASSWORD").selectOption("CRANE");
  await expect(editor.getByLabel("TRIES", { exact: true })).toHaveValue("4");
  await editor.getByLabel("TEXT", { exact: true }).fill("THE BIRD LIFTS STEEL");
  await editor.getByRole("checkbox", { name: "SHOW THIS RUN'S ANSWER ON THE CARD" }).check();
  await editor.getByRole("button", { name: /SAVE/ }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.locator(".puzzle-item")).toContainText(["TERMINALPASSWORDCRANECLUE CARD"]);

  // WIRES: four, cut 3 then 1, a wrong cut costs a try (two of them).
  await page.getByRole("button", { name: "NEW PUZZLE" }).click();
  await editor.getByLabel("NAME").fill("CHARGE");
  await editor.getByRole("button", { name: "WIRES", exact: true }).click();
  const cuts = editor.getByRole("checkbox", { name: "CUT IT" });
  await cuts.nth(2).check();
  await cuts.nth(0).check();
  await expect(editor.locator(".wire-edit__row").nth(2)).toContainText("#1");
  await editor.getByRole("button", { name: /SAVE/ }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.locator(".puzzle-item").nth(1)).toContainText("4 WIRES · CUT 3 → 1");

  // ARM the PASSWORD: MOTH solves, KAI holds the clue.
  await page.locator(".puzzle-item").first().getByRole("button", { name: "ARM" }).click();
  const arm = page.getByRole("dialog", { name: /ARM/ });
  await arm.getByLabel("SOLVER").selectOption(moth.seen.seatId!);
  await arm.getByRole("group", { name: "CLUE HOLDERS" }).getByRole("checkbox", { name: /LENA IBARRA/ }).check();
  await arm.getByRole("button", { name: /ARM IT/ }).click();
  await expect(arm).toHaveCount(0);

  // The holder sees the card and its answer, never the words; the solver the words, never the card.
  const card = ibarra.page.getByRole("dialog", { name: "TERMINAL" });
  await expect(card.getByText("CLUE CARD", { exact: true }).first()).toBeVisible();
  await expect(card.locator(".clue-card")).toContainText("THE BIRD LIFTS STEEL");
  await expect(card.locator(".clue-card")).toContainText("ANSWER · CRANE");
  await expect(card.locator(".term")).toHaveCount(0);
  const screen = okafor.page.getByRole("dialog", { name: "TERMINAL" });
  await expect(screen.getByRole("button", { name: "PLANT", exact: true })).toBeVisible();
  await expect(screen.locator(".clue-card")).toHaveCount(0);
  await screen.getByRole("button", { name: "PLANT", exact: true }).click();
  await screen.getByRole("button", { name: "TRY PLANT" }).click();
  await expect(screen.locator(".puzzle__result")).toHaveText("WRONG · 2 IN PLACE");
  await expect(screen.getByText("3 TRIES LEFT")).toBeVisible();

  // HINT strikes a wrong word; SEND CLUE AS MAIL puts the card in KAI's inbox.
  const run = page.locator(".puzzle-run").first();
  await expect(run.locator(".puzzle-run__readouts")).toContainText("CRANE");
  await run.getByRole("button", { name: "HINT" }).click();
  await expect(screen.getByText("HINT · 1 WRONG WORD STRUCK OUT")).toBeVisible();
  await expect(screen.locator(".term__word--struck")).toHaveCount(1);
  await run.getByRole("button", { name: "SEND CLUE AS MAIL" }).click();
  await expect(run.getByText("Clue sent to the holders' inboxes.")).toBeVisible();
  await expect.poll(() => ibarra.wire.join("\n")).toContain("CLUE · TERMINAL");
  for (const wire of [okafor.wire, vesper.wire]) expect(wire.join("\n")).not.toContain("THE BIRD LIFTS");
  expect(okafor.wire.join("\n")).not.toMatch(/"secret":\{|"answer":"CRANE"/);

  await screen.getByRole("button", { name: "CRANE", exact: true }).click();
  await screen.getByRole("button", { name: "TRY CRANE" }).click();
  await expect(okafor.page.getByRole("dialog", { name: "ACCESS GRANTED" })).toBeVisible();
  await expect(ibarra.page.getByRole("dialog", { name: "ACCESS GRANTED" })).toBeVisible();
  await okafor.page.getByRole("button", { name: "DONE" }).click();

  // WIRES behind a monster token (any token but crew or an NPC), set and ARMed from the token picked in PLAY.
  expect(await warden.emit("token:place", { kind: "monster", label: "TURRET", x: 300, y: 240 })).toMatchObject({ ok: true });
  expect(await warden.emit("token:place", { kind: "npc", label: "CLERK", x: 320, y: 240 })).toMatchObject({ ok: true });
  await page.getByRole("button", { name: "PLAY", exact: true }).click();
  await page.locator(".token-item").filter({ hasText: "CLERK" }).locator(".zone-item__pick").click();
  await expect(page.getByLabel("PUZZLE", { exact: true })).toHaveCount(0);
  await page.locator(".token-item").filter({ hasText: "TURRET" }).locator(".zone-item__pick").click();
  await page.getByLabel("PUZZLE", { exact: true }).selectOption({ label: "CHARGE · WIRES" });
  await expect(page.locator(".token-item").filter({ hasText: "TURRET" })).toContainText("PUZZLE CHARGE");
  await expect(okafor.page.locator("#program-nav .access-list")).toContainText("TURRET");
  // WIRES: a wire not to cut costs a try; 3 then 1 solves it.
  await page.locator(".token-puzzle").getByRole("button", { name: "ARM" }).click();
  await arm.getByLabel("SOLVER").selectOption(moth.seen.seatId!);
  await arm.getByRole("button", { name: /ARM IT/ }).click();
  const wires = okafor.page.getByRole("dialog", { name: "CHARGE" });
  await expect(wires.getByText("2 TRIES LEFT")).toBeVisible();
  await wires.getByRole("button", { name: "Wire 2 · BLUE", exact: true }).click();
  await wires.getByRole("button", { name: "CUT WIRE 2 · BLUE" }).click();
  await expect(wires.locator(".puzzle__result")).toHaveText("WRONG WIRE");
  await expect(wires.getByText("1 TRY LEFT")).toBeVisible();
  await expect(wires.getByRole("button", { name: "Wire 2 · BLUE, cut" })).toBeDisabled();
  await wires.getByRole("button", { name: "Wire 3 · YELLOW", exact: true }).click();
  await wires.getByRole("button", { name: "CUT WIRE 3 · YELLOW" }).click();
  await expect(wires.locator(".puzzle__result")).toHaveText("CUT · SAFE");
  await wires.getByRole("button", { name: "Wire 1 · RED", exact: true }).click();
  await wires.getByRole("button", { name: "CUT WIRE 1 · RED" }).click();
  await expect(okafor.page.getByRole("dialog", { name: "ACCESS GRANTED" })).toBeVisible();
  expect(okafor.wire.join("\n")).not.toContain('"secret":{');
  expect(vesper.wire.join("\n")).not.toMatch(/puzzle:|"TERMINAL"|"CHARGE"|THE BIRD/);
  for (const x of [okafor, ibarra, vesper]) await x.close();
  for (const x of [warden, moth, kai, vex]) x.socket.close();
});

// Phase 3 (PUZ-03, PUZ-09, PUZ-10): DIALS felt for free and TRY; ROLL FOR A HINT rolled by the server; a success opens
// a door (revealing its zone) with an event to the puzzle's crew; a failure's Stress waits for the Warden's CONFIRM.
test("puzzles: DIALS, ROLL FOR A HINT, a door opened on success, Stress on failure after CONFIRM", async ({ page, context, baseURL, browser }) => {
  // A dial turn locks the device 30 s, and this test waits it out once.
  test.setTimeout(120_000);
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "VAULT CHECK");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const kai = await seated(baseURL!, code, "KAI", "LENA IBARRA", "scientist");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const vault = (await warden.emit("zone:save", { name: "VAULT", polygon: square(ROOMS.corridor) })).id!;
  expect(await warden.emit("token:place", { kind: "prop", label: "HATCH", icon: "obj.door", x: 300, y: 240, door: { state: "closed", zoneId: vault } })).toMatchObject({ ok: true });
  const okafor = await phoneFor(browser, baseURL!, code, moth, "MOTH", `10.0.59.${100 + n}`, { program: /NAV/ });
  const ibarra = await phoneFor(browser, baseURL!, code, kai, "KAI", `10.0.59.${150 + n}`, { program: /NAV/ });

  // DIALS 40±3 and 70±3 (the defaults); ROLL FOR A HINT free; success: ALARM to the crew, the HATCH opens; failure: 2 Stress after CONFIRM.
  await page.getByRole("button", { name: /^PUZZLES/ }).click();
  await page.getByRole("button", { name: "NEW PUZZLE" }).click();
  const editor = page.getByRole("dialog", { name: /NEW PUZZLE/ });
  await editor.getByLabel("NAME").fill("SAFE");
  await editor.getByRole("button", { name: "DIALS", exact: true }).click();
  await editor.getByRole("checkbox", { name: "SKILLS CAN HELP WITH THIS ONE" }).check();
  await editor.getByRole("button", { name: "A FAILURE COSTS NOTHING" }).click();
  const success = editor.getByRole("group", { name: "ON SUCCESS" });
  await success.getByLabel("EVENT").selectOption("alarm");
  await success.getByRole("checkbox", { name: "HATCH" }).check();
  await editor.getByRole("group", { name: "ON FAILURE OR TIME UP" }).getByLabel("STRESS TO THE SOLVER").fill("2");
  await editor.getByRole("button", { name: /SAVE/ }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.locator(".puzzle-item")).toContainText(["SAFEDIALS40±3 · 70±3"]);

  const arm = page.getByRole("dialog", { name: /ARM/ });
  await page.locator(".puzzle-item").getByRole("button", { name: "ARM" }).click();
  await arm.getByLabel("SOLVER").selectOption(moth.seen.seatId!);
  await arm.getByRole("button", { name: /ARM IT/ }).click();
  const screen = okafor.page.getByRole("dialog", { name: "SAFE" });
  // A dial let go answers its band, free of tries; the slider's value is set as a hand would leave it (the last step a
  // key), or only moved (`hold`), never let go.
  const turn = async (n: number, v: number, hold = false) => {
    const slider = screen.getByLabel(`DIAL ${n}`);
    await slider.evaluate((el: HTMLInputElement, x) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, String(x));
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, hold ? v : v - 1);
    if (!hold) await slider.press("ArrowRight");
  };
  await turn(1, 40);
  await expect(screen.locator(".dial").first().locator(".dial__band")).toHaveText("SET");
  await expect(screen.getByText("3 TRIES LEFT")).toBeVisible();
  // Each turn locks the device 30 s: no sweeping a dial until it says SET.
  await expect(screen.locator(".puzzle__state")).toHaveText(/^LOCKED · 00:(30|29|28)$/);
  await expect(screen.getByLabel("DIAL 2")).toBeDisabled();
  await expect(screen.getByRole("button", { name: "ROLL FOR A HINT" })).toBeEnabled({ timeout: 35_000 });
  await screen.getByRole("button", { name: "ROLL FOR A HINT" }).click();
  await expect(screen.getByText(/ROLLED FOR A HINT · (SUCCESS|FAILURE)/)).toBeVisible();
  await expect(screen.getByRole("button", { name: "ROLL FOR A HINT" })).toHaveCount(0);
  // TRY takes the dials as they stand, felt or not.
  await turn(2, 70, true);
  await screen.getByRole("button", { name: "TRY", exact: true }).click();
  await expect(okafor.page.getByRole("dialog", { name: "ACCESS GRANTED" })).toBeVisible();
  // The outcome: the ALARM to the puzzle's crew, the HATCH open and the VAULT behind it revealed.
  await expect.poll(() => okafor.wire.join("\n")).toMatch(/event:fired[\s\S]*"headline":"ALARM"/);
  await expect.poll(() => okafor.wire.join("\n")).toMatch(/zones:shown[\s\S]*"name":"VAULT"/);
  expect(okafor.wire.join("\n")).not.toMatch(/"secret":\{|"outcomes":\{|"target":40/);
  // The ALARM takes the screen over the end screen, as any event; under it, ACCESS GRANTED waits.
  await okafor.page.getByRole("dialog", { name: "ALARM" }).getByRole("button", { name: "UNDERSTOOD" }).click();
  await okafor.page.getByRole("button", { name: "DONE" }).click();

  // KAI fails it: three wrong TRYs; the Stress waits for CONFIRM, then lands.
  await page.locator(".puzzle-item").getByRole("button", { name: "ARM" }).click();
  await arm.getByLabel("SOLVER").selectOption(kai.seen.seatId!);
  await arm.getByRole("button", { name: /ARM IT/ }).click();
  const kaiScreen = ibarra.page.getByRole("dialog", { name: "SAFE" });
  for (const left of ["2 TRIES LEFT", "1 TRY LEFT"]) {
    await kaiScreen.getByRole("button", { name: "TRY", exact: true }).click();
    await expect(kaiScreen.getByText(left)).toBeVisible();
  }
  await kaiScreen.getByRole("button", { name: "TRY", exact: true }).click();
  await expect(ibarra.page.getByRole("dialog", { name: "ACCESS DENIED" })).toBeVisible();
  const pending = page.locator(".puzzle-pending");
  await expect(pending).toContainText("STRESS +2");
  expect(ibarra.wire.join("\n")).not.toContain('"pending":{');
  await pending.getByRole("button", { name: "CONFIRM" }).click();
  await expect.poll(() => ibarra.wire.join("\n")).toContain('"stress":{"current":4');
  await expect(pending).toHaveCount(0);
  for (const x of [okafor, ibarra]) await x.close();
  for (const x of [warden, moth, kai]) x.socket.close();
});

// Phase 4 (PUZ-11): EXPORT ALL writes a .puzzle.json; IMPORT brings it back, its links by name (the LOCKER found, the
// CRATE gone from the map listed); EXAMPLES' ADD copies one of the pack's puzzles into the library.
test("puzzles: EXPORT ALL, IMPORT by name, and an example ADDed", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "VAULT CHECK");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const locker = (await warden.emit("token:place", { kind: "prop", label: "LOCKER", icon: "obj.locker", x: 300, y: 240 })).id!;
  const crate = (await warden.emit("token:place", { kind: "prop", label: "CRATE", x: 320, y: 240, hidden: true })).id!;
  const none = { event: null, stress: 0, damage: null, wound: "blunt", confirm: false, doors: [], zones: [], tokens: [] };
  const vault = (await warden.emit("puzzle:save", { name: "VAULT", type: "keypad", keypad: { code: "4719", length: 4, feedback: "inPlace" }, attempts: 3, lockout: "fail", timeMs: null, hints: 1, outcomes: { solved: { ...none, tokens: [crate] }, failed: none } })).id!;
  expect(await warden.emit("token:update", { tokenId: locker, puzzleId: vault })).toMatchObject({ ok: true });

  await page.getByRole("button", { name: /^PUZZLES/ }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "EXPORT ALL" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("vault-check.puzzle.json");
  const json = JSON.parse(await readFile(await file.path(), "utf8")) as { format: string; puzzles: { name: string; opensFrom: string[]; outcomes: { solved: { tokens: string[] } } }[] };
  expect(json).toMatchObject({ format: "4tl45-puzzles", puzzles: [{ name: "VAULT", opensFrom: ["LOCKER"], outcomes: { solved: { tokens: ["CRATE"] } } }] });

  // Not a puzzle file: refused whole. The file, with the CRATE gone: added, the LOCKER linked, the CRATE listed.
  const importer = page.locator('input[type="file"][aria-label="IMPORT"]');
  await importer.setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from('{"hello":1}') });
  await expect(page.getByText("notes.json is not a puzzle file EXPORT wrote")).toBeVisible();
  expect(await warden.emit("token:remove", { tokenId: crate })).toMatchObject({ ok: true });
  await importer.setInputFiles(await file.path());
  await expect(page.getByText("1 puzzle added. Not on this map, so not linked: CRATE.")).toBeVisible();
  await expect(page.locator(".puzzle-item").filter({ hasText: "VAULT" })).toHaveCount(2);
  await expect(page.locator(".puzzle-item").filter({ hasText: "VAULT" }).last()).toContainText("Opens from LOCKER");

  // EXAMPLES: one of each type from the pack; ADD copies one in.
  const examples = page.getByRole("region", { name: "EXAMPLES" });
  await expect(examples.locator(".puzzle-item")).toHaveCount(4);
  await examples.getByRole("button", { name: "Add COOLANT VALVES to the library" }).click();
  await expect(examples.getByText("1 puzzle added.")).toBeVisible();
  await expect(page.locator(".puzzle-item").filter({ hasText: "COOLANT VALVES" })).toHaveCount(2);
  warden.socket.close();
});
