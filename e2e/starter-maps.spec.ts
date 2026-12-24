import { expect, test } from "@playwright/test";
import { enterRoom, offsiteGuard } from "./console.js";

// MAP-09 · W-05's STARTER DECKPLANS, against the built server: a starter map loads as IMPORT MAP would (its image,
// zones hidden from the players, doors tied to their rooms), asked first when it replaces a map, named in Spanish
// for a Spanish table.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.53.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

type Sync = { state: { zones: { id: string; name: string; revealed: boolean }[]; tokens: { kind: string; label: string; door?: { zoneId: string | null } }[]; map: { name: string; pxPerCell: number } } };

test("W-05: STARTER DECKPLANS loads a starter map with its rooms hidden and its doors tied; on a map with zones it asks first (MAP-09)", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "STARTER DECK");
  await page.goto(`/warden/room/${roomId}/map`);
  await page.getByRole("button", { name: "STARTER DECKPLANS" }).click();
  const dialog = page.getByRole("dialog", { name: "STARTER DECKPLANS" });
  const choices = dialog.getByRole("radio");
  await expect(choices).toHaveText([
    "DERELICT CORVETTE41 × 24 M · 7 ROOMS",
    "KARPOV MINING STATION44 × 23 M · 9 ROOMS",
    "KESTREL-CLASS FREIGHTER38 × 21 M · 8 ROOMS",
    "TETHYS COLONY OUTPOST34 × 30 M · 10 ROOMS"
  ]);
  // No map to lose: nothing to warn about, and LOAD waits for a pick.
  await expect(dialog).not.toContainText("replaces this one");
  await expect(dialog.getByRole("button", { name: "LOAD DECKPLAN" })).toBeDisabled();
  await choices.nth(2).click();
  await expect(choices.nth(2)).toHaveAttribute("aria-checked", "true");
  await dialog.getByRole("button", { name: "LOAD DECKPLAN" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".module-head__meta span")).toHaveText(["KESTREL-CLASS FREIGHTER", "8 ZONES · 0 REVEALED"]);
  await expect(page.locator(".map-stage image")).toHaveCount(15);

  const sync = new Promise<Sync>((done) => warden.socket.on("state:full-sync", done));
  warden.socket.emit("state:resync", null, () => {});
  const { state } = await sync;
  expect(state.map).toMatchObject({ name: "KESTREL-CLASS FREIGHTER", pxPerCell: 32 });
  expect(state.zones.map((z) => z.name)).toContain("BRIDGE");
  expect(state.zones.every((z) => !z.revealed)).toBe(true);
  const doors = state.tokens.filter((k) => k.door);
  expect(doors.length).toBeGreaterThan(0);
  expect(doors.every((k) => state.zones.some((z) => z.id === k.door!.zoneId))).toBe(true);

  // A map with zones is replaced only once asked, in the same dialog.
  await page.getByRole("button", { name: "STARTER DECKPLANS" }).click();
  await expect(dialog).toContainText(`The imported map replaces this one: its zones (8) and tokens (${state.tokens.length}) are deleted with it.`);
  await dialog.getByRole("radio").first().click();
  await expect(dialog.getByRole("button", { name: "LOAD DECKPLAN" })).toHaveClass(/btn--danger/);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.locator(".module-head__meta span").first()).toHaveText("KESTREL-CLASS FREIGHTER");
  warden.socket.close();
});

test("W-05: the starter deckplans in Spanish name their rooms and objects in Spanish (MAP-09)", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "CUBIERTA INICIO");
  await page.evaluate(() => localStorage.setItem("atl45.locale", "es"));
  await page.goto(`/warden/room/${roomId}/map`);
  await page.getByRole("button", { name: "PLANOS DE INICIO" }).click();
  const dialog = page.getByRole("dialog", { name: "PLANOS DE INICIO" });
  await dialog.getByRole("radio", { name: /CORBETA ABANDONADA/ }).click();
  await expect(dialog.getByRole("radio", { name: /CORBETA ABANDONADA/ })).toContainText("41 × 24 M · 7 SALAS");
  await dialog.getByRole("button", { name: "CARGAR PLANO" }).click();
  // The name lands with the map, the rooms with the import after it: wait for both (a CI race).
  await expect(page.locator(".module-head__meta span")).toHaveText(["CORBETA ABANDONADA", /^7 ZONAS/]);

  const sync = new Promise<Sync>((done) => warden.socket.on("state:full-sync", done));
  warden.socket.emit("state:resync", null, () => {});
  const { state } = await sync;
  expect(state.zones.map((z) => z.name)).toContain("BODEGA CON BRECHA");
  expect(state.tokens.map((k) => k.label)).toContain("TAQUILLA");
  warden.socket.close();
});
