import { expect, test, type Browser } from "@playwright/test";
import { enterRoom, seated, offsiteGuard, phoneFor } from "./console.js";
import { ROOMS, square, upload } from "./deck.js";

// MAP-15 (issue #4) on real browsers against the built server: a door names the zone behind it; while it is CLOSED (or
// LOCKED) that zone, and the props inside it, reach no phone by any socket payload; OPEN on W-05 reveals it on two
// phones at once, the props with it. A door's state shows on every map, written on its plate.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.41.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

type Seated = Awaited<ReturnType<typeof seated>>;
/** A phone on NAV for a seated player, recording every socket payload it receives. */
async function navPhone(browser: Browser, baseURL: string, code: string, p: Seated, callsign: string, ip: string) {
  const phone = await phoneFor(browser, baseURL, code, p, callsign, ip, { program: /NAV/ });
  return { ...phone, nav: phone.page.locator("#program-nav") };
}

test("MAP-15: a CLOSED door's zone and the props inside reach no phone; OPEN on W-05 reveals them on two phones at once", async ({ page, context, baseURL, browser }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "DOOR CHECK");
  const phones = [
    await navPhone(browser, baseURL!, code, await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR"), "MOTH", "10.0.41.201"),
    await navPhone(browser, baseURL!, code, await seated(baseURL!, code, "KAI", "LENA IBARRA", "scientist"), "KAI", "10.0.41.202")
  ];
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const corridor = (await warden.emit("zone:save", { name: "CORRIDOR", polygon: square(ROOMS.corridor) })).id!;
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;
  expect(await warden.emit("zones:reveal", { zoneIds: [corridor], revealed: true })).toEqual({ ok: true });
  // The door stands in the wall between them (in no zone); the console inside the hold.
  expect(await warden.emit("token:place", { kind: "prop", label: "DOOR", icon: "obj.door", x: 228, y: 204, door: { state: "closed", zoneId: cargo } })).toMatchObject({ ok: true });
  expect(await warden.emit("token:place", { kind: "prop", label: "SECRET CONSOLE", icon: "obj.console", x: 200, y: 100 })).toMatchObject({ ok: true });

  for (const p of phones) {
    await expect(p.nav.getByRole("img", { name: "PROP DOOR · CLOSED" })).toBeVisible();
    await expect(p.nav.locator(".zone-label")).toHaveText(["CORRIDOR"]);
    await expect(p.nav.getByRole("img", { name: /SECRET CONSOLE/ })).toHaveCount(0);
    for (const secret of ["CARGO HOLD", cargo, "SECRET CONSOLE"]) expect(p.wire.filter((f) => f.includes(secret)), secret).toEqual([]);
  }

  // LOCKED on W-05: the phones read it; still nothing of the hold.
  await page.getByRole("button", { name: "PLAY", exact: true }).click();
  const side = page.getByRole("complementary", { name: "Zones and tokens" });
  await side.locator(".token-item").filter({ hasText: /^DOOR/ }).locator(".token-item__name").click();
  const state = side.getByRole("group", { name: "DOOR: door state" });
  await expect(side.getByLabel("ZONE BEHIND")).toHaveValue(cargo);
  await state.getByRole("button", { name: "LOCKED" }).click();
  for (const p of phones) await expect(p.nav.getByRole("img", { name: "PROP DOOR · LOCKED" })).toBeVisible();
  for (const p of phones) for (const secret of ["CARGO HOLD", cargo, "SECRET CONSOLE"]) expect(p.wire.filter((f) => f.includes(secret)), secret).toEqual([]);

  // OPEN: the hold and its console arrive on both phones; the console shows it revealed.
  await state.getByRole("button", { name: "OPEN" }).click();
  await Promise.all(phones.map(async (p) => {
    await expect(p.nav.getByRole("img", { name: "PROP DOOR · OPEN" })).toBeVisible();
    await expect(p.nav.locator(".zone-label")).toHaveText(["CORRIDOR", "CARGO HOLD"]);
    await expect(p.nav.getByRole("img", { name: "PROP SECRET CONSOLE" })).toBeVisible();
  }));
  await expect(side.locator(".zone-item").filter({ hasText: "CARGO HOLD" }).getByRole("button", { name: "REVEALED" })).toBeVisible();
  // A door's zone is never named to a phone, even once open.
  for (const p of phones) expect(p.wire.filter((f) => f.includes(cargo) && f.includes("zoneId")), "the door's zone").toEqual([]);

  for (const p of phones) await p.close();
  warden.socket.close();
});
