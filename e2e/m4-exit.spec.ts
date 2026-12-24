import { expect, test, type Browser, type Page } from "@playwright/test";
import { enterRoom, seated, offsiteGuard, phoneFor } from "./console.js";
import { ROOMS, square, upload } from "./deck.js";

// M4's exit tests (PRD §12.1) on real browsers against the built server: fog of war over the network (MAP-05: no hidden
// tile's address reaches a phone, by request or by socket frame), one reveal seen by two players, and token ownership
// (each player moves their own token only). The self-destruct across a reconnect is e2e/strip-timers.spec.ts.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.30.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

type Seated = Awaited<ReturnType<typeof seated>>;
/** A phone on NAV for a seated player, recording every request and every socket frame it receives. */
async function navPhone(browser: Browser, baseURL: string, code: string, p: Seated, callsign: string, ip: string) {
  const phone = await phoneFor(browser, baseURL, code, p, callsign, ip, { program: /NAV/, requests: true });
  return { ...phone, nav: phone.page.locator("#program-nav") };
}

/** Deck B on the Warden's page, with the tiles' addresses the Warden's console gets. */
async function deck(page: Page, warden: Awaited<ReturnType<typeof enterRoom>>["warden"], roomId: string) {
  const urls = new Promise<string[]>((done) => warden.socket.on("room:event", (e: { fact: { t: string; map?: { tiles: { url: string }[] } } }) => e.fact.t === "map:set" && done(e.fact.map!.tiles.map((x) => x.url))));
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  return urls;
}

test("M4 exit (MAP-05): no hidden tile's address reaches a phone, by request or by socket, live or after a reload", async ({ page, context, baseURL, browser }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "FOG CHECK");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const phone = await navPhone(browser, baseURL!, code, moth, "MOTH", "10.0.30.201");
  const tiles = await deck(page, warden, roomId);
  expect(tiles).toHaveLength(6);
  // The hold touches the top-left two tiles of six (256 px each, over 600 × 480): the other four stay hidden.
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;
  expect(await warden.emit("zone:save", { name: "REACTOR ACCESS", polygon: square(ROOMS.reactor) })).toMatchObject({ ok: true });
  expect(await warden.emit("zones:reveal", { zoneIds: [cargo], revealed: true })).toEqual({ ok: true });
  await expect(phone.nav.locator(".zone-label")).toHaveText(["CARGO HOLD"]);
  await expect(phone.nav.locator(".map-svg image")).toHaveCount(2);
  const file = (url: string) => url.split("/").pop()!;
  const shown = (await phone.nav.locator(".map-svg image").evaluateAll((els) => els.map((e) => e.getAttribute("href")!))).map(file);
  const all = tiles.map(file);
  const hidden = all.filter((f) => !shown.includes(f));
  expect(hidden).toHaveLength(4);

  await phone.page.reload();
  await phone.page.getByRole("button", { name: /NAV/ }).click();
  await expect(phone.nav.locator(".map-svg image")).toHaveCount(2);
  const heard = phone.wire.join("\n");
  for (const f of shown) expect(heard).toContain(f);
  for (const f of hidden) expect(heard).not.toContain(f);
  expect(heard).not.toContain("REACTOR ACCESS");
  await phone.close();
});

test("M4 exit: one reveal reaches two players' NAV", async ({ page, context, baseURL, browser }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "TWO PHONES");
  const [moth, kai] = [await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR"), await seated(baseURL!, code, "KAI", "VESPER-7", "android")];
  await deck(page, warden, roomId);
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;
  const a = await navPhone(browser, baseURL!, code, moth, "MOTH", "10.0.30.202");
  const b = await navPhone(browser, baseURL!, code, kai, "KAI", "10.0.30.203");
  for (const x of [a, b]) await expect(x.nav.locator(".zone-label")).toHaveCount(0);
  expect(await warden.emit("zones:reveal", { zoneIds: [cargo], revealed: true })).toEqual({ ok: true });
  for (const x of [a, b]) {
    await expect(x.nav.locator(".zone-label")).toHaveText(["CARGO HOLD"]);
    await expect(x.nav.locator(".map-svg image").first()).toHaveAttribute("href", /^\/uploads\//);
  }
  await Promise.all([a.close(), b.close()]);
});

test("M4 exit: token ownership: each player moves their own token, never a crewmate's, and not while it is locked", async ({ page, context, baseURL, browser }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "OWN TOKENS");
  const moved: { tokenId: string; x: number }[] = [];
  warden.socket.on("room:event", (e: { fact: { t: string; tokenId: string; x: number } }) => e.fact.t === "token:moved" && moved.push({ tokenId: e.fact.tokenId, x: e.fact.x }));
  const [moth, kai] = [await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR"), await seated(baseURL!, code, "KAI", "VESPER-7", "android")];
  await deck(page, warden, roomId);
  const corridor = (await warden.emit("zone:save", { name: "CORRIDOR B1", polygon: square(ROOMS.corridor) })).id!;
  expect(await warden.emit("zones:reveal", { zoneIds: [corridor], revealed: true })).toEqual({ ok: true });
  const mothToken = (await warden.emit("token:place", { kind: "crew", label: "MOTH", characterId: moth.characterId, x: 200, y: 240 })).id!;
  const kaiToken = (await warden.emit("token:place", { kind: "crew", label: "KAI", characterId: kai.characterId, x: 400, y: 240 })).id!;
  const a = await navPhone(browser, baseURL!, code, moth, "MOTH", "10.0.30.204");
  await expect(a.nav.getByRole("img", { name: "You, CREW MOTH" })).toBeVisible();
  await expect(a.nav.getByRole("img", { name: "CREW KAI" })).toBeVisible();

  const drag = async (from: number, to: number) => {
    const stage = (await a.nav.locator(".map-stage").boundingBox())!;
    const zoom = Number(await a.nav.locator(".map-stage").evaluate((e) => getComputedStyle(e).getPropertyValue("--zoom")));
    await a.page.mouse.move(stage.x + from * zoom, stage.y + 240 * zoom);
    await a.page.mouse.down();
    await a.page.mouse.move(stage.x + to * zoom, stage.y + 240 * zoom, { steps: 6 });
    await a.page.mouse.up();
  };
  // KAI's token, dragged from MOTH's phone, only pans the map; MOTH's own moves.
  await drag(400, 460);
  await drag(200, 260);
  await expect.poll(() => moved.length).toBe(1);
  expect(moved[0]).toMatchObject({ tokenId: mothToken });
  await expect(a.nav.getByRole("img", { name: "CREW KAI" })).toHaveAttribute("transform", "translate(400 240)");
  // Over the wire too: KAI's token is refused to MOTH; MOTH's, locked, is refused to MOTH, and the Warden moves either.
  expect(await moth.emit("token:move", { tokenId: kaiToken, x: 300, y: 240 })).toEqual({ ok: false, code: "FORBIDDEN" });
  expect(await warden.emit("token:lock", { tokenIds: [mothToken], locked: true })).toEqual({ ok: true });
  expect(await moth.emit("token:move", { tokenId: mothToken, x: 300, y: 240 })).toEqual({ ok: false, code: "LOCKED" });
  expect(await warden.emit("token:move", { tokenId: kaiToken, x: 420, y: 240 })).toEqual({ ok: true });
  await expect(a.nav.getByRole("img", { name: "CREW KAI" })).toHaveAttribute("transform", "translate(420 240)");
  await a.close();
});
