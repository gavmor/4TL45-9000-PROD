import { expect, test } from "@playwright/test";
import { enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";
import { ROOMS, square, upload } from "./deck.js";

// C-03-nav · NAV (MAP-07) against the built server: the deckplan as a phone receives it, the own token ringed and
// moved by a drag (back where it was when locked), whole-step zoom by buttons and by a pinch, and the ruler.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.26.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("C-03-nav: revealed zones only, the own token ringed and dragged (back when locked), zoom and pinch, the ruler", async ({ page, context, baseURL, browser }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "NAV TEST");
  const moved: { x: number; y: number }[] = [];
  warden.socket.on("room:event", (e: { fact: { t: string; x: number; y: number } }) => e.fact.t === "token:moved" && moved.push({ x: e.fact.x, y: e.fact.y }));
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");

  // The phone, touch-capable so a real two-finger pinch can reach it.
  const phone = await browser.newContext({ baseURL, locale: "en-US", viewport: { width: 390, height: 844 }, hasTouch: true, extraHTTPHeaders: { "x-forwarded-for": `10.0.26.${100 + n}` } });
  const crew = await phone.newPage();
  offsiteGuard(crew, baseURL!);
  await crew.goto("/join");
  await saveSeat(crew, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "NAV TEST" });
  await crew.goto("/crew");
  await expect(crew.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  await crew.getByRole("button", { name: /NAV/ }).click();
  const nav = crew.locator("#program-nav");
  await expect(nav).toContainText("NO DECKPLAN YET");

  // The Warden uploads deck B, traces two rooms, reveals the corridor, and places MOTH's token, a drone and a hidden crawler.
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;
  const corridor = (await warden.emit("zone:save", { name: "CORRIDOR B1", polygon: square(ROOMS.corridor) })).id!;
  // The deckplan's name only once a room of it is revealed (OQ-30): a neutral DECKPLAN until then.
  const head = nav.locator(".program__head .label");
  await expect(head).toHaveText("DECKPLAN · 0 ZONES");
  expect(await warden.emit("zones:reveal", { zoneIds: [corridor], revealed: true })).toEqual({ ok: true });
  await expect(head).toHaveText("KESTREL-B.PNG · 1 ZONE");
  const mine = (await warden.emit("token:place", { kind: "crew", label: "MOTH", characterId: moth.characterId, x: 200, y: 240 })).id!;
  expect(await warden.emit("token:place", { kind: "monster", label: "DRONE", x: 228, y: 120 })).toMatchObject({ ok: true });
  expect(await warden.emit("token:place", { kind: "monster", label: "CRAWLER", x: 400, y: 240, hidden: true })).toMatchObject({ ok: true });

  // Only what the phone receives: the corridor, not the hold; its tiles; the visible tokens, the own one ringed.
  const svg = nav.locator(".map-svg");
  await expect(svg.locator(".zone-label")).toHaveText(["CORRIDOR B1"]);
  await expect(nav.getByRole("img", { name: "You, CREW MOTH" })).toHaveClass(/token--self/);
  await expect(nav.getByRole("img", { name: "MONSTER DRONE" })).toBeVisible();
  await expect(nav.getByText("CRAWLER")).toHaveCount(0);
  await expect(nav.locator(".nav-zone-env")).toHaveText("YOUR ZONE · CORRIDOR B1");
  await expect(nav.locator(".map-svg image").first()).toHaveAttribute("href", /^\/uploads\//);

  // A reveal sweeps in.
  expect(await warden.emit("zones:reveal", { zoneIds: [cargo], revealed: true })).toEqual({ ok: true });
  await expect(svg.locator(".scan-sweep .zone-label")).toHaveText("CARGO HOLD");

  // Whole steps, by the buttons and by a pinch (its fingers twice as far apart: twice the zoom).
  const zoom = nav.locator(".map-zoom");
  await expect(zoom).toHaveText("1×");
  await expect(nav.getByRole("button", { name: "Zoom out" })).toBeDisabled();
  await nav.getByRole("button", { name: "Zoom in" }).click();
  await expect(zoom).toHaveText("2×");
  await nav.getByRole("button", { name: "Zoom out" }).click();
  await expect(zoom).toHaveText("1×");
  const box = (await nav.locator(".map-canvas").boundingBox())!;
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  const cdp = await phone.newCDPSession(crew);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", d: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }] });
  await touch("touchStart", 40);
  await touch("touchMove", 60);
  await touch("touchMove", 80);
  await touch("touchEnd", 0);
  await expect(zoom).toHaveText("2×");
  await nav.getByRole("button", { name: "Zoom out" }).click();
  await nav.getByRole("button", { name: "Recenter" }).click();
  await expect(zoom).toHaveText("1×");

  /** A deckplan point on the phone's screen, at 1×. */
  const onScreen = async (x: number, y: number) => {
    const stage = (await nav.locator(".map-stage").boundingBox())!;
    return [stage.x + x, stage.y + y] as const;
  };
  const dragFrom = async (from: readonly [number, number], to: readonly [number, number]) => {
    await crew.mouse.move(...(await onScreen(...from)));
    await crew.mouse.down();
    await crew.mouse.move(...(await onScreen(...to)), { steps: 6 });
    await crew.mouse.up();
  };

  // The ruler: from MOTH to the drone, in metres and its band, the ends on the tokens.
  await nav.getByRole("button", { name: "Ruler" }).click();
  await expect(nav.locator(".help")).toContainText("Drag from your token. ADJACENT < 1 M · CLOSE ≤ 10 M · LONG ≤ 100 M · EXTREME beyond.");
  await dragFrom([202, 238], [226, 122]);
  await expect(svg.locator(".ruler-label")).toHaveText(/^3\.[89] M · CLOSE$/);
  await nav.getByRole("button", { name: "Ruler" }).click();
  await expect(svg.locator(".ruler")).toHaveCount(0);

  // A drag moves the own token: one token:move, where it was dropped.
  await dragFrom([200, 240], [300, 240]);
  await expect.poll(() => moved.at(-1)).toEqual({ x: 300, y: 240 });
  await expect(nav.locator(".nav-zone-env")).toHaveText("YOUR ZONE · CORRIDOR B1");

  // Locked, it goes back: a ghost where it was dropped, TOKEN LOCKED, and nothing sent.
  expect(await warden.emit("token:lock", { tokenIds: [mine], locked: true })).toEqual({ ok: true });
  await expect(nav.getByRole("img", { name: "You, CREW MOTH, locked" })).toBeVisible();
  await dragFrom([300, 240], [400, 240]);
  await expect(nav.getByRole("alert")).toHaveText("TOKEN LOCKED · The Warden pinned your token. It goes back where it was.");
  await expect(svg.locator(".token--reverting")).toHaveAttribute("transform", "translate(400 240)");
  await expect(nav.getByRole("img", { name: "You, CREW MOTH, locked" })).toHaveAttribute("transform", "translate(300 240)");
  expect(moved).toHaveLength(1);
  await expect(nav.getByRole("alert")).toHaveCount(0, { timeout: 5000 });

  await phone.close();
});

test("telemetry (ATM-04): the ship's readings and the own zone's in the desktop strip and under NAV; a hidden zone's stay unseen", async ({ page, context, baseURL, browser }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "TELEMETRY");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;
  const corridor = (await warden.emit("zone:save", { name: "CORRIDOR B1", polygon: square(ROOMS.corridor) })).id!;
  expect(await warden.emit("zones:reveal", { zoneIds: [corridor], revealed: true })).toEqual({ ok: true });
  const ship = { atmosphere: "breathable", o2: 21, pressureKpa: 101, tempC: 19, radiation: 1, gravityG: 0.8, power: "reserve", lights: "emergency" };
  expect(await warden.emit("env:set", { zoneId: null, env: ship })).toEqual({ ok: true });
  expect(await warden.emit("env:set", { zoneId: corridor, env: { atmosphere: "thin", tempC: 12 } })).toEqual({ ok: true });
  expect(await warden.emit("env:set", { zoneId: cargo, env: { atmosphere: "vacuum", tempC: -40 } })).toEqual({ ok: true });
  const mine = (await warden.emit("token:place", { kind: "crew", label: "MOTH", characterId: moth.characterId, x: 200, y: 240, blind: true })).id!;

  // The dashboard: the strip carries both.
  const desk = await browser.newContext({ baseURL, locale: "en-US", viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { "x-forwarded-for": `10.0.26.${150 + n}` } });
  const crew = await desk.newPage();
  offsiteGuard(crew, baseURL!);
  await crew.goto("/join");
  await saveSeat(crew, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "TELEMETRY" });
  await crew.goto("/crew");
  const telemetry = crew.locator(".status-strip .telemetry");
  await expect(telemetry.locator("dt")).toHaveText(["GLOBAL ·", "O2", "PRES", "TEMP", "RAD", "GRAV", "POWER", "LIGHTS", "YOUR ZONE · CORRIDOR B1 ·"]);
  await expect(telemetry.locator("dd")).toHaveText(["21 %", "101 KPA", "19 °C", "1 / 10", "0.8 G", "RESERVE", "EMERGENCY", "THIN · 12 °C"]);
  const zone = crew.locator("#program-nav .nav-zone-env");
  await expect(zone.locator(".label")).toHaveText("YOUR ZONE · CORRIDOR B1");
  await expect(zone.locator("dd")).toHaveText(["THIN", "21 %", "12 °C", "101 KPA", "EMERGENCY"]);

  // A change reaches it live; a step into a hidden zone takes YOUR ZONE away, and its readings never came. MOTH has NO VISION, so
  // the step keeps it hidden (issue #11).
  expect(await warden.emit("env:set", { zoneId: corridor, env: { tempC: 5 } })).toEqual({ ok: true });
  await expect(telemetry.locator("dd").last()).toHaveText("THIN · 5 °C");
  expect(await warden.emit("token:move", { tokenId: mine, x: 200, y: 100 })).toEqual({ ok: true });
  await expect(telemetry).not.toContainText("YOUR ZONE");
  await expect(telemetry.locator("dd").last()).toHaveText("EMERGENCY");
  await expect(zone).toHaveCount(0);
  await expect(crew.locator("body")).not.toContainText("VACUUM");

  // A phone has no strip telemetry (the board's): NAV says it.
  expect(await warden.emit("token:move", { tokenId: mine, x: 200, y: 240 })).toEqual({ ok: true });
  await crew.setViewportSize({ width: 390, height: 844 });
  await expect(telemetry).toBeHidden();
  await crew.getByRole("button", { name: /NAV/ }).click();
  await expect(zone.locator("dd")).toHaveText(["THIN", "21 %", "5 °C", "101 KPA", "EMERGENCY"]);
  await desk.close();
  for (const x of [warden, moth]) x.socket.close();
});

test("ATM-05: the lights and power where the player stands, else the ship's, dim the phone and darken NAV; never a hidden zone's; none under REDUCE FX", async ({ page, context, baseURL, browser }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "BLACKOUT");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;
  const corridor = (await warden.emit("zone:save", { name: "CORRIDOR B1", polygon: square(ROOMS.corridor) })).id!;
  expect(await warden.emit("zones:reveal", { zoneIds: [corridor], revealed: true })).toEqual({ ok: true });
  const mine = (await warden.emit("token:place", { kind: "crew", label: "MOTH", characterId: moth.characterId, x: 200, y: 240, blind: true })).id!;
  const env = async (zoneId: string | null, readings: object) => expect(await warden.emit("env:set", { zoneId, env: readings })).toEqual({ ok: true });

  const phone = await browser.newContext({ baseURL, locale: "en-US", viewport: { width: 390, height: 844 }, extraHTTPHeaders: { "x-forwarded-for": `10.0.26.${180 + n}` } });
  const crew = await phone.newPage();
  offsiteGuard(crew, baseURL!);
  await crew.goto("/join");
  await saveSeat(crew, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "BLACKOUT" });
  await crew.goto("/crew");
  await crew.getByRole("button", { name: /NAV/ }).click();
  const html = crew.locator("html");
  const veil = crew.locator(".terminal .ambient");
  const image = crew.locator("#program-nav .map-svg image").first();
  await expect(image).toBeVisible();
  await expect(veil).toBeHidden();

  // The ship's EMERGENCY lights: dimmed, with its rare flicker.
  await env(null, { lights: "emergency" });
  await expect(html).toHaveAttribute("data-ambient", "dim");
  await expect(veil).toBeVisible();
  await expect(veil).toHaveCSS("animation-name", "ambient-flicker");
  // The own zone's lights OFF win over the ship's: darker, steady, and the deckplan near black.
  await env(corridor, { lights: "off" });
  await expect(html).toHaveAttribute("data-ambient", "dark");
  await expect(veil).toHaveCSS("opacity", "0.22");
  await expect(image).toHaveCSS("opacity", "0.2");
  // A hidden zone's blackout never reaches the phone: standing there, the ship's readings rule. MOTH has NO VISION, so
  // the step keeps it hidden (issue #11).
  await env(cargo, { lights: "off", power: "off" });
  expect(await warden.emit("token:move", { tokenId: mine, x: 200, y: 100 })).toEqual({ ok: true });
  await expect(html).toHaveAttribute("data-ambient", "dim");
  await expect(image).toHaveCSS("opacity", "1");
  // Power RESERVE alone only flickers; MAIN and ON take it all away.
  await env(null, { lights: "on", power: "reserve" });
  await expect(html).toHaveAttribute("data-ambient", "flicker");
  await expect(veil).toHaveCSS("animation-name", "ambient-flicker");
  await env(null, { power: "main" });
  await expect(html).not.toHaveAttribute("data-ambient", /.*/);
  await expect(veil).toBeHidden();

  // REDUCE FX: none of it, even in the dark.
  expect(await warden.emit("token:move", { tokenId: mine, x: 200, y: 240 })).toEqual({ ok: true });
  await crew.evaluate(() => localStorage.setItem("atl45.settings", JSON.stringify({ reduceFx: true })));
  await crew.reload();
  await crew.getByRole("button", { name: /NAV/ }).click();
  await expect(html).toHaveAttribute("data-ambient", "dark");
  await expect(veil).toBeHidden();
  await expect(image).toHaveCSS("opacity", "1");
  await phone.close();
  for (const x of [warden, moth]) x.socket.close();
});
