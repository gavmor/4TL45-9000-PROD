import { expect, test } from "@playwright/test";
import { enterRoom, seated, offsiteGuard } from "./console.js";
import { ROOMS, square, upload } from "./deck.js";

// MAP-10 · several decks per room (PRD #69) against the built server: NEW DECK shelves the active deck as it is and
// leaves the slot for an upload, an import or a starter; SWITCH TO, asked first, swaps one in, live too; DELETE drops a
// shelved one; a player only ever receives the active deck.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.35.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

type Sync = { state: { map: { name: string } | null; zones: { name: string }[]; tokens: { label: string }[]; decks: { map: { name: string } }[] } };

test("MAP-10: NEW DECK shelves the deck as it is, a starter fills the slot, SWITCH TO swaps them back live, DELETE drops one; a player gets only the active deck", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "DECKS");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const heard: string[] = [];
  moth.socket.on("room:event", (e: unknown) => heard.push(JSON.stringify(e)));
  const sync = async (who: typeof warden) => {
    const got = new Promise<Sync>((done) => who.socket.on("state:full-sync", done));
    who.socket.emit("state:resync", null, () => {});
    return (await got).state;
  };

  // Deck one: the test deckplan, a revealed hold and a hidden monster.
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const hold = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;
  expect(await warden.emit("zones:reveal", { zoneIds: [hold], revealed: true })).toMatchObject({ ok: true });
  expect(await warden.emit("token:place", { kind: "monster", label: "LURKER", x: 50, y: 50, hidden: true })).toMatchObject({ ok: true });
  await page.getByRole("button", { name: "SETUP" }).click();
  const decks = page.getByRole("region", { name: "DECKS" });
  // One deck: no DECKS list, the room looks as it always did.
  await expect(page.locator(".zone-item")).toHaveText([/CARGO HOLD/]);
  await expect(decks).toHaveCount(0);

  // NEW DECK (in DECKPLAN): the slot empties, the deck is listed shelved; a starter fills the slot.
  await page.getByRole("button", { name: "NEW DECK" }).click();
  await expect(page.locator(".dropzone")).toBeVisible();
  await expect(decks.locator(".zone-item")).toHaveText([/kestrel-b\.png.*1 ZONES · 1 TOKENS/]);
  await page.getByRole("button", { name: "STARTER DECKPLANS" }).click();
  await page.getByRole("dialog").getByRole("radio", { name: /KARPOV/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "LOAD DECKPLAN" }).click();
  await expect(page.locator(".module-head__meta span").first()).toHaveText("KARPOV MINING STATION");
  let w = await sync(warden);
  expect([w.map?.name, w.decks.map((d) => d.map.name)]).toEqual(["KARPOV MINING STATION", ["kestrel-b.png"]]);

  // Live, in PLAY: SWITCH TO asks first, then the table is back on deck one as it was left.
  expect(await warden.emit("session:start")).toEqual({ ok: true });
  await page.getByRole("button", { name: "PLAY", exact: true }).click();
  const play = page.getByRole("complementary", { name: "Zones and tokens" });
  await play.getByRole("button", { name: "Switch to kestrel-b.png" }).click();
  const ask = page.getByRole("alertdialog", { name: "SWITCH TO kestrel-b.png?" });
  await expect(ask).toContainText("KARPOV MINING STATION is shelved as it is");
  await ask.getByRole("button", { name: "SWITCH TO" }).click();
  await expect(page.locator(".module-head__meta span").first()).toHaveText("kestrel-b.png");
  w = await sync(warden);
  expect([w.map?.name, w.zones.map((z) => z.name), w.tokens.map((k) => k.label), w.decks.map((d) => d.map.name)]).toEqual(["kestrel-b.png", ["CARGO HOLD"], ["LURKER"], ["KARPOV MINING STATION"]]);

  // The player: the active deck through its fog, never a shelved one, live or in a sync.
  const p = await sync(moth);
  expect(p.decks).toEqual([]);
  expect(p.zones.map((z) => z.name)).toEqual(["CARGO HOLD"]);
  expect(JSON.stringify(p) + heard.join("")).not.toMatch(/LURKER|KARPOV|FOREMAN/);

  // DELETE, in SETUP, asked first.
  await page.getByRole("button", { name: "SETUP" }).click();
  await decks.getByRole("button", { name: "Delete KARPOV MINING STATION" }).click();
  await page.getByRole("alertdialog", { name: "DELETE KARPOV MINING STATION?" }).getByRole("button", { name: "DELETE" }).click();
  // The last shelved deck gone: the room is a one-deck room again, without the list.
  await expect.poll(async () => (await sync(warden)).decks).toEqual([]);
  await expect(decks).toHaveCount(0);
  for (const x of [warden, moth]) x.socket.close();
});
