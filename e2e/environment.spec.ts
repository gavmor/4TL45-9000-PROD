import { expect, test } from "@playwright/test";
import { connect, enterRoom, offsiteGuard } from "./console.js";
import { ROOMS, square, upload } from "./deck.js";

// W-07 · ENVIRONMENT against the built server (ATM-04): the ship's readings and a zone's own, each change sent at once.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.56.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

type EnvFact = { t: string; zoneId?: string | null; env?: Record<string, unknown> };
const envOn = (socket: ReturnType<typeof connect>["socket"]) => {
  const got: EnvFact[] = [];
  socket.on("room:event", (e: { fact: EnvFact }) => e.fact.t === "env:set" && got.push(e.fact));
  return got;
};

test("W-07 ENVIRONMENT: the global readings go out at once; a hidden zone's override stays with the Warden", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "ATMOSPHERICS");
  const toWarden = envOn(warden.socket);
  const player = connect(baseURL!);
  const toPlayer = envOn(player.socket);
  expect(await player.emit("room:join", { as: "player", code, displayName: "ALPHA" })).toEqual({ ok: true });
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;

  await page.goto(`/warden/room/${roomId}/events`);
  await page.getByRole("tab", { name: "ENVIRONMENT" }).click();
  const global = page.getByRole("button", { name: /^GLOBAL/ });
  await expect(global).toHaveAttribute("aria-current", "true");
  await expect(page.locator(".cpanel__foot")).toHaveText("EVERY CHANGE REACHES THE PLAYERS AT ONCE");

  // A choice goes out on the click, to the players too.
  const vacuum = page.getByRole("group", { name: "ATMOSPHERE" }).getByRole("button", { name: "VACUUM" });
  await vacuum.click();
  await expect(vacuum).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => toPlayer.at(-1)?.env?.atmosphere).toBe("vacuum");

  // A number goes on Enter (a decimal comma is read too); one out of range goes back to what the room holds.
  const o2 = page.getByLabel("O2 %");
  await o2.fill("14,5");
  await o2.press("Enter");
  await expect.poll(() => toWarden.at(-1)?.env?.o2).toBe(14.5);
  await expect(o2).toHaveValue("14.5");
  const sent = toWarden.length;
  await o2.fill("200");
  await o2.blur();
  await expect(o2).toHaveValue("14.5");
  await page.getByRole("button", { name: "More RADIATION" }).click();
  await expect(page.locator(".stepper__value")).toHaveText("0");
  expect(toWarden.length).toBe(sent + 1);

  // A hidden zone: every row follows the ship's until overridden, and its change never reaches a player.
  await page.getByRole("button", { name: /^CARGO HOLD/ }).click();
  await expect(page.getByRole("button", { name: /^CARGO HOLD/ })).toContainText("HIDDEN · GLOBAL READINGS");
  await expect(page.locator(".cpanel__foot")).toHaveText("PLAYERS SEE THESE ONCE CARGO HOLD IS REVEALED");
  await expect(page.locator(".tag--global")).toHaveCount(8);
  const playerSaw = toPlayer.length;
  await page.getByRole("button", { name: "OVERRIDE RADIATION" }).click();
  await expect.poll(() => toWarden.at(-1)).toMatchObject({ zoneId: cargo, env: { radiation: 0, atmosphere: null } });
  await page.getByRole("button", { name: "More RADIATION" }).click();
  await expect(page.getByRole("button", { name: /^CARGO HOLD/ })).toContainText("HIDDEN · RADIATION 1 · 1 OVERRIDE");
  await expect(page.locator(".env-row--override")).toHaveCount(1);

  // Back to global; then the room, reloaded, holds what was sent.
  await page.getByRole("button", { name: "RADIATION back to global" }).click();
  await expect(page.locator(".tag--global")).toHaveCount(8);
  await expect.poll(() => toWarden.at(-1)?.env?.radiation).toBeNull();
  expect(toPlayer.length).toBe(playerSaw);
  await page.reload();
  await page.getByRole("tab", { name: "ENVIRONMENT" }).click();
  await expect(page.getByRole("group", { name: "ATMOSPHERE" }).getByRole("button", { name: "VACUUM" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("O2 %")).toHaveValue("14.5");
  player.socket.close();
  warden.socket.close();
});

test("W-05-env: a zone's readings on MAP's PLAY side; EDIT ENVIRONMENT holds the changes until SAVE, CANCEL sends nothing", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "COLD STORAGE");
  const toWarden = envOn(warden.socket);
  const player = connect(baseURL!);
  const toPlayer = envOn(player.socket);
  expect(await player.emit("room:join", { as: "player", code, displayName: "ALPHA" })).toEqual({ ok: true });
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;
  expect(await warden.emit("env:set", { zoneId: null, env: { atmosphere: "breathable", tempC: 19 } })).toEqual({ ok: true });
  await page.getByRole("button", { name: "PLAY", exact: true }).click();

  // Hidden, with nothing of its own: the list says GLOBAL READINGS; focused, every reading is the ship's.
  const item = page.locator(".zone-item").filter({ hasText: "CARGO HOLD" });
  await expect(item.locator(".zone-item__meta")).toHaveText("GLOBAL READINGS");
  await item.locator(".zone-item__pick").click();
  const side = page.locator(".side-block").filter({ hasText: "ZONE · CARGO HOLD" });
  await expect(side.locator(".tag--hidden")).toHaveText("HIDDEN");
  await expect(side.locator(".tag--global")).toHaveCount(8);
  await expect(side.locator("dd").first()).toHaveText("BREATHABLE");

  // Changes wait in the drawer: CANCEL sends nothing.
  await side.getByRole("button", { name: "EDIT ENVIRONMENT" }).click();
  const drawer = page.getByRole("dialog", { name: "ENVIRONMENT · CARGO HOLD" });
  await expect(drawer.locator(".drawer__foot-note")).toHaveText("PLAYERS SEE THESE ONCE CARGO HOLD IS REVEALED");
  await drawer.getByRole("button", { name: "OVERRIDE ATMOSPHERE" }).click();
  await drawer.getByRole("group", { name: "ATMOSPHERE" }).getByRole("button", { name: "THIN" }).click();
  await drawer.getByRole("button", { name: /CANCEL/ }).click();
  await expect(drawer).toBeHidden();
  const sent = toWarden.length;

  // SAVE sends what changed as one patch, to the Warden only while the zone is hidden.
  await side.getByRole("button", { name: "EDIT ENVIRONMENT" }).click();
  await drawer.getByRole("button", { name: "OVERRIDE ATMOSPHERE" }).click();
  await drawer.getByRole("group", { name: "ATMOSPHERE" }).getByRole("button", { name: "THIN" }).click();
  await drawer.getByRole("button", { name: "OVERRIDE TEMPERATURE" }).click();
  const temp = drawer.getByRole("textbox", { name: "TEMPERATURE °C" });
  await temp.fill("-4");
  await temp.press("Control+Enter");
  await expect(drawer).toBeHidden();
  await expect.poll(() => toWarden.length).toBe(sent + 1);
  expect(toWarden.at(-1)).toMatchObject({ t: "env:set", zoneId: cargo, env: { atmosphere: "thin", tempC: -4, o2: null } });
  await expect(item.locator(".zone-item__meta")).toHaveText("THIN · −4 °C · 2 OVERRIDES");
  await expect(side.locator(".tag--override")).toHaveCount(2);
  await expect(side.locator("dd").first()).toHaveText("THIN");
  // A revealed zone's change reaches the players on SAVE (the reveal first shows the page has caught up).
  expect(toPlayer.filter((f) => f.zoneId === cargo)).toEqual([]);
  await item.getByRole("button", { name: "HIDDEN" }).click();
  await expect(side.locator(".tag--revealed")).toHaveText("REVEALED");
  await side.getByRole("button", { name: "EDIT ENVIRONMENT" }).click();
  await expect(drawer.locator(".drawer__foot-note")).toHaveText("PLAYERS SEE THESE AS SOON AS YOU SAVE");
  await drawer.getByRole("button", { name: "ATMOSPHERE back to global" }).click();
  await drawer.getByRole("button", { name: /SAVE/ }).click();
  await expect.poll(() => toPlayer.filter((f) => f.t === "env:set" && f.zoneId === cargo).at(-1)?.env?.atmosphere).toBeNull();
  await expect(item.locator(".zone-item__meta")).toHaveText("−4 °C · 1 OVERRIDE");
  for (const x of [warden, player]) x.socket.close();
});
