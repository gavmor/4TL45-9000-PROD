import { expect, test } from "@playwright/test";
import { enterRoom, seated, offsiteGuard } from "./console.js";
import { upload } from "./deck.js";

// SPRITES-01 (M6's curated sprite batch, PRD #66) against the built server: PLACE TOKEN offers people for crew and
// NPCs and creatures for monsters, a character's token takes its class's bust, and the map draws its tokens in the
// SPRITE set (its shades --px-1, --px-2, --px-4) while the picker keeps PHOSPHOR (--px-3 alone).

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.54.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("SPRITES-01: PLACE TOKEN offers each kind its sprites, a character's token is its class's bust, and the map draws them in SPRITE", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "SPRITE DECK");
  await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  await page.getByRole("button", { name: "PLAY", exact: true }).click();
  const box = (await page.locator(".map-stage").boundingBox())!;
  const drawer = page.getByRole("dialog", { name: "PLACE TOKEN" });
  const offered = () => drawer.locator(".glyph-row .icon-btn").evaluateAll((all) => all.map((b) => b.getAttribute("aria-label")));

  await page.keyboard.press("t");
  expect(await offered()).toEqual(["CREW", "MARINE", "ANDROID", "SCIENTIST", "TEAMSTER", "CORPORATE", "SECURITY", "COLONIST", "MEDIC"]);
  await drawer.locator(".kind-option--npc").click();
  expect(await offered()).toEqual(["NPC", "CORPORATE", "SECURITY", "COLONIST", "MEDIC", "MARINE", "ANDROID", "SCIENTIST", "TEAMSTER"]);
  await drawer.locator(".kind-option--monster").click();
  expect(await offered()).toEqual(["MONSTER", "CREATURE", "CRAWLER", "SWARM", "HORROR"]);
  // The picker draws PHOSPHOR.
  expect(await drawer.locator('[data-icon="tok.crawler"]').innerHTML()).not.toContain("--px-1");

  // A monster: the CRAWLER, drawn in SPRITE on the map.
  await drawer.getByRole("button", { name: "CRAWLER", exact: true }).click();
  await drawer.getByLabel("LABEL").fill("THING");
  await drawer.getByLabel("LABEL").press("Enter");
  await page.mouse.click(box.x + 300, box.y + 160);
  const thing = page.getByRole("img", { name: "MONSTER THING" });
  await expect(thing.locator('[data-icon="tok.crawler"]')).toHaveCount(1);
  expect(await thing.locator('[data-icon="tok.crawler"]').innerHTML()).toMatch(/--px-1.*--px-4|--px-4.*--px-1/s);

  // A character's token takes its class's bust (MOTH's is a marine); a kind that doesn't offer the chosen icon resets it.
  await page.keyboard.press("t");
  await drawer.locator(".kind-option--crew").click();
  await drawer.getByLabel("BELONGS TO").selectOption({ label: "DESHAWN OKAFOR · MOTH" });
  await expect(drawer.getByRole("button", { name: "MARINE", exact: true })).toHaveAttribute("aria-pressed", "true");
  await drawer.locator(".kind-option--monster").click();
  await expect(drawer.locator(".glyph-row").getByRole("button", { name: "MONSTER", exact: true })).toHaveAttribute("aria-pressed", "true");
  await drawer.locator(".kind-option--crew").click();
  await drawer.getByRole("button", { name: "MARINE", exact: true }).click();
  await drawer.getByLabel("LABEL").press("Enter");
  await page.mouse.click(box.x + 200, box.y + 120);
  const okafor = page.getByRole("img", { name: "CREW OKAFOR" });
  await expect(okafor.locator('[data-icon="tok.marine"]')).toHaveCount(1);
  expect(await okafor.locator('[data-icon="tok.marine"]').innerHTML()).toContain("--px-4");
  warden.socket.close();
});
