import { expect, test } from "@playwright/test";
import { enterRoom, offsiteGuard, seated, saveSeat } from "./console.js";

// The README's screenshots (docs/assets/screens/), taken from the built server on the generic pack (playwright.config.ts gives it to
// this run), so none of the book's wording can be in them. Not a test: it runs only when asked, `pnpm shots:readme`, and writes the files again.

const OUT = "docs/assets/screens";
type Sync = { state: { zones: { id: string; name: string; polygon: { x: number; y: number }[] }[] } };

test("the README's screenshots", async ({ page, context, browser, baseURL }) => {
  test.skip(!process.env.README_SHOTS, "run with pnpm shots:readme");
  test.setTimeout(180_000);
  await context.setExtraHTTPHeaders({ "x-forwarded-for": "10.0.98.1" });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  const shot = (name: string, of = page) => of.screenshot({ path: `${OUT}/${name}.png` });

  // The public Home.
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await shot("home");

  // A room with three crew.
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "MV KESTREL DRIFT");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const wren = await seated(baseURL!, code, "WREN", "ANA REYES", "scientist");
  const kai = await seated(baseURL!, code, "KAI", "TOMAS VEGA", "teamster");
  await page.goto(`/warden/room/${roomId}/room`);
  await expect(page.getByText("LINK GOOD")).toBeVisible();
  await page.keyboard.press("q");
  await expect(page.getByRole("dialog", { name: "INVITE" })).toBeVisible();
  await shot("room-invite");
  await page.keyboard.press("Escape");

  // MAP: a starter deckplan, some of it revealed, the crew and a hidden threat on it.
  await page.goto(`/warden/room/${roomId}/map`);
  await page.getByRole("button", { name: "STARTER DECKPLANS" }).click();
  await page.getByRole("dialog").getByRole("radio", { name: /KARPOV/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "LOAD DECKPLAN" }).click();
  await expect(page.locator(".module-head__meta span").first()).toHaveText("KARPOV MINING STATION");
  // The starter's zones land a moment after its name: ask until they are there.
  let zones: Sync["state"]["zones"] = [];
  warden.socket.on("state:full-sync", (got: Sync) => (zones = got.state.zones));
  await expect.poll(() => {
    warden.socket.emit("state:resync", null, () => {});
    return zones.length;
  }).toBeGreaterThan(3);
  const centre = (z: Sync["state"]["zones"][number]) => ({
    x: Math.round(z.polygon.reduce((a, p) => a + p.x, 0) / z.polygon.length),
    y: Math.round(z.polygon.reduce((a, p) => a + p.y, 0) / z.polygon.length)
  });
  expect(await warden.emit("zones:reveal", { zoneIds: zones.slice(0, Math.ceil(zones.length / 2)).map((z) => z.id), revealed: true })).toMatchObject({ ok: true });
  const crew = [moth, wren, kai];
  for (const [i, who] of crew.entries()) {
    const at = centre(zones[i % zones.length]!);
    expect(await warden.emit("token:place", { kind: "crew", label: ["OKAFOR", "REYES", "VEGA"][i], characterId: who.characterId, x: at.x + i * 18, y: at.y })).toMatchObject({ ok: true });
  }
  expect(await warden.emit("token:place", { kind: "monster", label: "UNKNOWN", ...centre(zones.at(-1)!), hidden: true })).toMatchObject({ ok: true });
  await page.getByRole("button", { name: "PLAY", exact: true }).click();
  await shot("map");

  // A session under way: rolls in the log, some Stress, a message on a channel.
  expect(await warden.emit("session:start")).toEqual({ ok: true });
  for (const who of crew) await who.emit("roll:check", { characterId: who.characterId, kind: "stat", key: "strength" });
  await moth.emit("roll:check", { characterId: moth.characterId, kind: "save", key: "fear" });
  expect(await warden.emit("character:update", { characterId: wren.characterId, patch: { stress: { current: 6, min: 2 } } })).toEqual({ ok: true });
  const channel = await warden.emit("comms:channel-open", { name: "ENGINEERING", memberIds: [moth.seen.seatId, kai.seen.seatId] });
  expect(channel.ok).toBe(true);
  await kai.emit("comms:message", { channelId: channel.id, body: "Reactor two is cycling on its own. Not me." });
  await moth.emit("comms:message", { channelId: channel.id, body: "On my way down. Keep the hatch sealed." });
  await warden.emit("comms:message", { channelId: channel.id, body: "You both hear it knock from the other side." });

  await page.goto(`/warden/room/${roomId}/ops`);
  await expect(page.locator(".crew-card")).toHaveCount(3);
  await shot("ops");
  await page.goto(`/warden/room/${roomId}/crew`);
  await page.getByText("DESHAWN OKAFOR").first().click();
  await shot("crew");
  await page.goto(`/warden/room/${roomId}/comms`);
  await page.getByText("ENGINEERING").first().click();
  await expect(page.getByText("Keep the hatch sealed.").first()).toBeVisible();
  await shot("comms");
  await page.goto(`/warden/room/${roomId}/events`);
  await page.getByRole("button", { name: "HULL BREACH" }).first().click();
  await expect(page.getByLabel(/HEADLINE/)).not.toHaveValue("");
  await shot("events");

  // The creation wizard at its skill tree: the class's skills picked, one more, and a skill pointed at (PRD #85).
  await page.goto(`/warden/room/${roomId}/crew`);
  await expect(page.locator(".roster-item")).toHaveCount(3);
  await page.keyboard.press("n");
  const wizard = page.getByRole("dialog", { name: "NEW CHARACTER" });
  const next = wizard.getByRole("button", { name: /^NEXT/ });
  await wizard.getByRole("button", { name: /ROLL STATS/ }).click();
  await next.click();
  await wizard.getByRole("button", { name: /ROLL SAVES/ }).click();
  await next.click();
  await wizard.getByRole("radio", { name: /MARINE/ }).click();
  await next.click();
  await wizard.getByRole("button", { name: /ROLL HEALTH/ }).click();
  await next.click();
  const node = (name: string) => wizard.locator(".skill-node").filter({ hasText: name });
  await node("FIREARMS").click();
  await node("MECHANICAL REPAIR").hover();
  await expect(wizard.locator(".skill-links__hot")).not.toHaveCount(0);
  await shot("skills");

  // The crew terminal on a phone: the character, the map as the table sees it, and a ship event taking the screen.
  const phone = await browser.newContext({ baseURL, locale: "en-US", viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: "block", extraHTTPHeaders: { "x-forwarded-for": "10.0.98.2" } });
  const term = await phone.newPage();
  offsiteGuard(term, baseURL!);
  await term.goto("/join");
  await saveSeat(term, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "MV KESTREL DRIFT" });
  moth.socket.close();
  await term.goto("/crew");
  await expect(term.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  // EDIT SKILLS, while SHEET LOCK is off: the same tree on the player's own sheet.
  expect(await warden.emit("room:settings", { sheetLock: false })).toEqual({ ok: true });
  await term.getByRole("button", { name: "EDIT SKILLS" }).click();
  const tree = term.getByRole("dialog", { name: "EDIT SKILLS" });
  await tree.getByRole("button", { name: /^FIREARMS/ }).click();
  await tree.locator(".skill-tree-scroll").evaluate((e) => e.scrollTo(0, 0));
  await shot("phone-skills", term);
  await tree.getByRole("button", { name: "SAVE" }).click();
  await expect(term.locator(".skill-tag")).toHaveCount(3);
  await shot("phone-crew", term);
  await term.getByRole("button", { name: /NAV/ }).click();
  await expect(term.locator("#program-nav")).toBeVisible();
  await shot("phone-nav", term);
  expect(await warden.emit("event:broadcast", { templateKey: "custom", headline: "HULL BREACH · CARGO HOLD", subline: "SEAL THE BULKHEADS", body: "The deck shudders. Then the alarms.", mode: "takeover", severity: "danger" })).toMatchObject({ ok: true });
  await expect(term.getByRole("dialog", { name: "HULL BREACH · CARGO HOLD" })).toBeVisible();
  await shot("phone-event", term);

  // Puzzles (issue #13): two of the pack's examples ADDed, the WIRES one ARMed for the phone with REYES watching, a wire cut.
  await term.getByRole("button", { name: "UNDERSTOOD" }).click();
  await page.goto(`/warden/room/${roomId}/map`);
  await page.getByRole("button", { name: /^PUZZLES/ }).click();
  for (const name of ["MEDBAY LOCKER", "AIRLOCK OVERRIDE"]) await page.getByRole("button", { name: `Add ${name} to the library` }).click();
  const airlock = page.locator(".puzzle-item").filter({ hasText: "AIRLOCK OVERRIDE" });
  await airlock.getByRole("button", { name: "ARM" }).click();
  const arm = page.getByRole("dialog", { name: /ARM/ });
  await arm.getByLabel("SOLVER").selectOption(moth.seen.seatId!);
  // Watchers come first; the clue holders' list names the same crew.
  await arm.getByRole("checkbox", { name: /ANA REYES/ }).first().check();
  await arm.getByRole("button", { name: /ARM IT/ }).click();
  const wires = term.getByRole("dialog", { name: "AIRLOCK OVERRIDE" });
  await wires.getByRole("button", { name: "Wire 2 · BLUE", exact: true }).click();
  await wires.getByRole("button", { name: "CUT WIRE 2 · BLUE" }).click();
  await expect(wires.locator(".puzzle__result")).toHaveText("CUT · SAFE");
  await shot("phone-puzzle", term);
  // ADD scrolled the side down to the examples; the run in play is at its top.
  await page.locator(".map-side").evaluate((e) => e.scrollTo(0, 0));
  await expect(page.locator(".puzzle-run .puzzle-moves")).toBeVisible();
  await shot("puzzles");

  await phone.close();
  for (const x of [warden, wren, kai]) x.socket.close();
});
