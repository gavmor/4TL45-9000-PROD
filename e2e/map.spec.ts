import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { enterRoom, offsiteGuard } from "./console.js";
import { DECK, ROOMS, png, square, upload } from "./deck.js";

// W-05 · MAP, first slice, against the built server: the upload sliced in the browser (MAP-01), the map drawn from
// the room's state with whole-step zoom and pan, PLAYERS SEE, and the geometry lock with FORCE EDIT (MAP-02).

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.24.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});


test("W-05: a deckplan is sliced in the browser into 256 px tiles; a file it can't use is refused before anything is sent", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "DECK B");
  const sent: string[] = [];
  page.on("request", (req) => req.method() !== "GET" && req.url().includes("/maps") && sent.push(`${req.method()} ${new URL(req.url()).pathname}`));
  // 3 opens MAP from the rail.
  await page.keyboard.press("3");
  await expect(page).toHaveURL(new RegExp(`/warden/room/${roomId}/map$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/MAP/);
  await expect(page.locator(".module-head__meta")).toHaveText("NO DECKPLAN");
  await expect(page.locator(".dropzone")).toContainText("NO DECKPLAN YET");

  const input = page.locator('input[type="file"][accept^="image/"]');
  await input.setInputFiles({ name: "deck.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
  await expect(page.getByRole("alert")).toHaveText("WRONG TYPE · DECK.SVG · SVG files are refused. Use PNG, JPEG, WebP or GIF.");
  await input.setInputFiles({ name: "huge.png", mimeType: "image/png", buffer: Buffer.alloc(9 * 1024 * 1024) });
  await expect(page.getByRole("alert")).toHaveText("TOO BIG · HUGE.PNG · 9 MB · The limit is 8 MB and 8192 px a side. Shrink it and try again.");
  await input.setInputFiles({ name: "wide.png", mimeType: "image/png", buffer: png(9000, 2, () => [0, 0, 0]) });
  await expect(page.getByRole("alert")).toContainText(/^TOO BIG · WIDE\.PNG · \d+ KB · 9000 × 2 PX · /);
  expect(sent).toEqual([]);

  // A real one: opened, six slices (the right column 88 px wide, the bottom row 224 px tall, as the server demands
  // exactly), then published.
  const map = new Promise<{ tiles: unknown[] }>((done) => warden.socket.on("room:event", (e: { fact: { t: string; map?: { tiles: unknown[] } } }) => e.fact.t === "map:set" && done(e.fact.map!)));
  await upload(page);
  expect((await map).tiles).toHaveLength(6);
  expect(sent.filter((s) => s.includes("/tiles/"))).toHaveLength(6);
  expect(sent.at(-1)).toMatch(/\/commit$/);
  await expect(page.locator(".map-stage image").first()).toHaveAttribute("href", /^\/uploads\//);
  const deckplan = page.getByRole("region", { name: "DECKPLAN" });
  await expect(deckplan.locator("dd")).toHaveText(["KESTREL-B.PNG", "600 × 480 PX", "6 × 256 PX"]);
  await expect(page.locator(".module-head__meta span")).toHaveText(["kestrel-b.png", "0 ZONES · 0 REVEALED"]);
  await expect(page.locator(".map-toolbar__readout")).toHaveText("1 CELL · 32 PX · 1 M");
  warden.socket.close();
});

test("W-05: CANCEL UPLOAD holds until the commit; once the commit goes there is nothing to cancel (audit A02)", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "DECK C");
  const sent: string[] = [];
  page.on("request", (req) => req.method() !== "GET" && req.url().includes("/maps") && sent.push(`${req.method()} ${new URL(req.url()).pathname}`));
  await page.goto(`/warden/room/${roomId}/map`);
  const input = page.locator('input[type="file"][accept^="image/"]');
  const cancel = page.getByRole("button", { name: "CANCEL UPLOAD" });
  // Cancelled while the server opens the upload: the answer comes back, and nothing more is sent.
  let open!: () => void;
  const opening = new Promise<void>((done) => (open = done));
  await page.route("**/api/rooms/*/maps", async (route) => (await opening, route.continue()), { times: 1 });
  await input.setInputFiles({ name: "cancelled.png", mimeType: "image/png", buffer: DECK });
  await cancel.click();
  const opened = page.waitForResponse((r) => r.request().method() === "POST" && /\/maps$/.test(r.url()));
  open();
  await opened;
  await expect(page.locator(".dropzone")).toContainText("NO DECKPLAN YET");
  expect(sent.filter((s) => s.includes("/tiles/") || s.endsWith("/commit"))).toEqual([]);
  // Held at its commit: no CANCEL on screen; let go, the deck lands.
  let commit!: () => void;
  const committing = new Promise<void>((done) => (commit = done));
  await page.route("**/api/rooms/*/maps/*/commit", async (route) => (await committing, route.continue()), { times: 1 });
  await input.setInputFiles({ name: "kestrel-b.png", mimeType: "image/png", buffer: DECK });
  await expect.poll(() => sent.some((s) => s.endsWith("/commit"))).toBe(true);
  await expect(page.locator(".dropzone")).toContainText("6 / 6");
  await expect(cancel).toHaveCount(0);
  commit();
  await expect(page.locator(".map-stage image")).toHaveCount(6);
  warden.socket.close();
});

test("a full room's refusal says how full it is, on W-05's upload and on SOUNDBOARD's (PRD #71)", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "DECK B");
  // The server's refusal (apps/server/test/maps.test.ts fills a room for real): 256 MB is too much to write here.
  const full = { code: "ROOM_STORAGE_FULL", usedBytes: 250 * 1024 ** 2, limitBytes: 256 * 1024 ** 2 };
  await page.route("**/tiles/**", (route) => route.fulfill({ status: 409, json: full }));
  await page.route("**/audio?**", (route) => route.fulfill({ status: 409, json: full }));
  const line = "ROOM STORAGE FULL · 250 OF 256 MB IN USE · Try a smaller file, or EXPORT ROOM and carry on in a new room.";

  await page.goto(`/warden/room/${roomId}/map`);
  await page.locator('input[type="file"][accept^="image/"]').setInputFiles({ name: "kestrel-b.png", mimeType: "image/png", buffer: DECK });
  await expect(page.getByRole("alert")).toHaveText(`UPLOAD FAILED · ${line}`);

  await page.goto(`/warden/room/${roomId}/events`);
  await page.getByRole("tab", { name: "SOUNDBOARD" }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "vent.mp3", mimeType: "audio/mpeg", buffer: Buffer.concat([Buffer.from("ID3"), Buffer.alloc(64)]) });
  await page.getByRole("group", { name: "PLAY IT AS" }).getByRole("button", { name: "STINGER", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(line);
  warden.socket.close();
});

test("W-05: zoom in whole steps, pan, the legend; PLAYERS SEE draws only what a phone receives", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "DECK B");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;
  expect(await warden.emit("zone:save", { name: "MEDBAY", polygon: square(ROOMS.medbay) })).toMatchObject({ ok: true });
  expect(await warden.emit("zones:reveal", { zoneIds: [cargo], revealed: true })).toEqual({ ok: true });
  expect(await warden.emit("token:place", { kind: "crew", label: "OKAFOR", x: 200, y: 120 })).toMatchObject({ ok: true });
  expect(await warden.emit("token:place", { kind: "monster", label: "THE CRAWLER", x: 380, y: 120, hidden: true })).toMatchObject({ ok: true });

  await page.getByRole("button", { name: "PLAY", exact: true }).click();
  const svg = page.locator(".map-svg");
  await expect(svg.locator(".zone--revealed")).toHaveCount(1);
  await expect(svg.locator(".zone--hidden")).toHaveCount(1);
  await expect(page.getByRole("img", { name: "CREW OKAFOR" })).toBeVisible();
  await expect(page.getByRole("img", { name: "MONSTER THE CRAWLER, hidden" })).toBeVisible();
  await expect(page.locator(".module-head__meta")).toContainText("2 ZONES · 1 REVEALED");

  // Whole steps, 1× to 4×; 0 recenters; a drag pans.
  const stage = page.locator(".map-stage");
  await page.keyboard.press("=");
  await expect(page.locator(".map-zoom")).toHaveText("2×");
  for (let i = 0; i < 3; i++) await page.keyboard.press("=");
  await expect(page.locator(".map-zoom")).toHaveText("4×");
  await expect(page.getByRole("button", { name: "Zoom in" })).toBeDisabled();
  await page.keyboard.press("0");
  await expect(stage).toHaveAttribute("style", /--pan-x: 8px; --pan-y: 8px/);
  for (let i = 0; i < 3; i++) await page.keyboard.press("-");
  await expect(page.locator(".map-zoom")).toHaveText("1×");
  await expect(stage).toHaveAttribute("style", /--zoom: 1;/);
  await page.keyboard.press("0");
  // Grabbed on the deckplan (the galley), dragged 100 px left and 50 up.
  const box = (await page.locator(".map-canvas").boundingBox())!;
  await page.mouse.move(box.x + 200, box.y + 400);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + 350, { steps: 4 });
  await page.mouse.up();
  await expect(stage).toHaveAttribute("style", /--pan-x: -92px; --pan-y: -42px/);
  await expect(page.locator(".map-legend")).toBeVisible();
  await page.keyboard.press("g");
  await expect(page.locator(".map-legend")).toHaveCount(0);

  // PLAYERS SEE: the players' own projection, the server's rule: the hidden zone and the hidden monster aren't drawn.
  await page.keyboard.press("v");
  await expect(page.locator(".player-view-bar")).toContainText("Exactly what each phone receives");
  await expect(svg.locator(".zone")).toHaveCount(1);
  await expect(svg).toContainText("CARGO HOLD");
  await expect(svg).not.toContainText("MEDBAY");
  await expect(svg.locator(".token")).toHaveCount(1);
  await expect(page.getByRole("img", { name: "MONSTER THE CRAWLER, hidden" })).toHaveCount(0);
  const side = page.getByRole("complementary", { name: "What the crew receives" });
  await expect(side.locator("dd")).toHaveText(["1 OF 2", "1 OF 2", "GLOBAL"]);
  await expect(side).toContainText("Hidden, not sent: THE CRAWLER.");
  await page.keyboard.press("v");
  await expect(page.locator(".player-view-bar")).toHaveCount(0);
  await expect(svg.locator(".token")).toHaveCount(2);
  warden.socket.close();
});

test("W-05: while a session is live a new deckplan waits for FORCE EDIT, and a replacement asks before it clears the zones", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "DECK B");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  expect(await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).toMatchObject({ ok: true });
  expect(await warden.emit("session:start")).toEqual({ ok: true });

  const notice = page.locator(".notice--warning");
  await expect(notice).toContainText("GEOMETRY LOCKED · SESSION 01 IS LIVE");
  await page.getByRole("button", { name: "SETUP" }).click();
  const replace = page.getByRole("button", { name: "REPLACE" });
  await expect(replace).toBeDisabled();
  await notice.getByRole("button", { name: "FORCE EDIT" }).click();
  const force = page.getByRole("alertdialog", { name: "FORCE EDIT THE GEOMETRY?" });
  await expect(force).toContainText("Session 01 is live.");
  await force.getByRole("button", { name: "FORCE EDIT" }).click();
  await expect(notice).toHaveCount(0);
  await expect(replace).toBeEnabled();

  await replace.click();
  const ask = page.getByRole("alertdialog", { name: "REPLACE THE DECKPLAN?" });
  await expect(ask).toContainText("zones (1) and tokens (0)");
  const chooser = page.waitForEvent("filechooser");
  await ask.getByRole("button", { name: "REPLACE" }).click();
  await (await chooser).setFiles({ name: "kestrel-c.png", mimeType: "image/png", buffer: DECK });
  await expect(page.locator(".module-head__meta span")).toHaveText(["kestrel-c.png", "0 ZONES · 0 REVEALED"]);
  warden.socket.close();
});

test("W-05 SETUP: a zone traced on the map comes back from save and reload with identical geometry (MAP-02)", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "DECK B");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const stage = page.locator(".map-stage");
  const box = (await stage.boundingBox())!;
  const click = (x: number, y: number) => page.mouse.click(box.x + x, box.y + y);
  const saved = () => new Promise<{ name: string; polygon: { x: number; y: number }[] }>((done) => warden.socket.on("room:event", (e: { fact: { t: string; zone?: { name: string; polygon: { x: number; y: number }[] } } }) => e.fact.t === "zone:upserted" && done(e.fact.zone!)));

  // ADD ZONE, a name, four clicks a little off the 32 px grid: each lands on it.
  await page.getByRole("button", { name: "ADD ZONE" }).click();
  const editor = page.getByRole("group", { name: /^Zone editor/ });
  await editor.getByLabel("NAME").fill("CARGO HOLD");
  for (const [x, y] of [[163, 61], [318, 66], [322, 190], [158, 195]] as const) await click(x, y);
  await expect(editor.locator("dd")).toHaveText("4 / 64");
  const first = saved();
  await editor.getByLabel("NAME").press("Enter");
  const square = [{ x: 160, y: 64 }, { x: 320, y: 64 }, { x: 320, y: 192 }, { x: 160, y: 192 }];
  expect(await first).toEqual({ name: "CARGO HOLD", polygon: square, id: expect.any(String), mapId: expect.any(String), revealed: false, revealedAt: null, env: null });
  await expect(editor).toHaveCount(0);

  // A reload draws the same outline.
  await page.reload();
  await expect(page.locator(".map-svg .zone--outline")).toHaveAttribute("points", "160,64 320,64 320,192 160,192");
  await expect(page.locator(".zone-item")).toHaveText(["CARGO HOLD4 POINTS"]);

  // A click on the zone opens it; a handle drags (snapped); a click near an edge bends it there; a double-click takes
  // that point out again.
  await click(240, 130);
  await expect(editor.getByLabel("NAME")).toHaveValue("CARGO HOLD");
  const reload = (await stage.boundingBox())!;
  await page.mouse.move(reload.x + 320, reload.y + 192);
  await page.mouse.down();
  await page.mouse.move(reload.x + 350, reload.y + 226, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator(".map-svg .zone--editing")).toHaveAttribute("points", "160,64 320,64 352,224 160,192");
  await page.mouse.click(reload.x + 240, reload.y + 70);
  await expect(editor.locator("dd")).toHaveText("5 / 64");
  await expect(page.locator(".map-svg .zone--editing")).toHaveAttribute("points", "160,64 256,64 320,64 352,224 160,192");
  await page.mouse.dblclick(reload.x + 256, reload.y + 64);
  await expect(editor.locator("dd")).toHaveText("4 / 64");
  const second = saved();
  await editor.getByRole("button", { name: "SAVE ZONE" }).click();
  expect((await second).polygon).toEqual([{ x: 160, y: 64 }, { x: 320, y: 64 }, { x: 352, y: 224 }, { x: 160, y: 192 }]);

  // With SNAP off a point stays where it was clicked; an unsaved zone's DELETE drops it; a saved one's list DELETE goes.
  await page.getByRole("button", { name: "ADD ZONE" }).click();
  await editor.getByRole("switch", { name: /Snap to grid/ }).click();
  await click(101, 377);
  await expect(page.locator(".map-svg .zone-handle")).toHaveAttribute("x", "97");
  await editor.getByRole("button", { name: "DELETE" }).click();
  await expect(editor).toHaveCount(0);
  // A saved zone is deleted only once asked: CANCEL keeps it.
  await page.getByRole("button", { name: "Delete CARGO HOLD" }).click();
  const ask = page.getByRole("alertdialog", { name: "DELETE CARGO HOLD?" });
  await expect(ask).toContainText("Tokens on it stay where they are.");
  await ask.getByRole("button", { name: "CANCEL" }).click();
  await expect(page.locator(".zone-item")).toHaveCount(1);
  await page.getByRole("button", { name: "Delete CARGO HOLD" }).click();
  await ask.getByRole("button", { name: "DELETE" }).click();
  await expect(page.locator(".zone-item")).toHaveCount(0);
  warden.socket.close();
});

test("W-05 SETUP: grid scale and range bands, refused when they don't rise; a live session locks them until FORCE EDIT (MAP-03)", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "DECK B");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  await page.getByLabel("PX PER CELL").fill("24");
  await page.getByLabel("PX PER CELL").press("Enter");
  await page.getByLabel("METRES PER CELL").fill("1,5");
  await page.getByLabel("METRES PER CELL").press("Tab");
  await expect(page.locator(".map-toolbar__readout")).toHaveText("1 CELL · 24 PX · 1.5 M");
  await page.getByLabel("CLOSE ≤").fill("0.5");
  await page.getByLabel("CLOSE ≤").press("Enter");
  await expect(page.getByRole("alert")).toHaveText("THE BANDS RISE: ADJACENT < CLOSE < LONG, IN METRES ABOVE 0");
  await expect(page.getByLabel("CLOSE ≤")).toHaveValue("10");
  await page.getByLabel("LONG ≤").fill("120");
  await page.getByLabel("LONG ≤").press("Enter");
  await expect(page.getByRole("alert")).toHaveCount(0);

  expect(await warden.emit("session:start")).toEqual({ ok: true });
  await expect(page.getByLabel("LONG ≤")).toBeDisabled();
  await expect(page.getByRole("button", { name: "ADD ZONE" })).toBeDisabled();
  await page.locator(".notice--warning").getByRole("button", { name: "FORCE EDIT" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "FORCE EDIT" }).click();
  await page.getByLabel("LONG ≤").fill("150");
  await page.getByLabel("LONG ≤").press("Enter");
  await expect(page.getByLabel("LONG ≤")).toHaveValue("150");
  await expect(page.getByRole("alert")).toHaveCount(0);
  warden.socket.close();
});

/** Every fact of type `t` the socket hears from now on. */
function heard(socket: { socket: { on(name: string, fn: (e: never) => void): void } }, t: string) {
  const facts: Record<string, unknown>[] = [];
  socket.socket.on("room:event", (e: { fact: Record<string, unknown> & { t: string } }) => e.fact.t === t && facts.push(e.fact));
  return facts;
}

test("W-05 PLAY: a click reveals or hides a zone; checked zones reveal in ONE intent; a reveal pings (MAP-04)", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "DECK B");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  for (const [name, room] of [["CARGO HOLD", ROOMS.cargo], ["MEDBAY", ROOMS.medbay], ["GALLEY", ROOMS.galley]] as const) {
    expect(await warden.emit("zone:save", { name, polygon: square(room) })).toMatchObject({ ok: true });
  }
  const reveals = heard(warden, "zones:revealed");
  await page.getByRole("button", { name: "PLAY", exact: true }).click();
  const box = (await page.locator(".map-stage").boundingBox())!;
  const side = page.getByRole("complementary", { name: "Zones and tokens" });

  // A click on the map reveals the zone under it, and it pings.
  await page.mouse.click(box.x + 220, box.y + 120);
  await expect(page.locator(".map-svg .zone--revealed")).toHaveCount(1);
  await expect(page.locator(".map-svg .zone--ping")).toHaveCount(1);
  await expect(side.locator(".side-block__meta").first()).toHaveText("1 / 3 REVEALED");

  // Two boxes, one REVEAL SELECTED: one intent, one fact naming both.
  await side.getByRole("checkbox", { name: "Select MEDBAY" }).check();
  await side.getByRole("checkbox", { name: "Select GALLEY" }).check();
  await side.getByRole("button", { name: /REVEAL SELECTED/ }).click();
  await expect(page.locator(".map-svg .zone--revealed")).toHaveCount(3);
  expect(reveals).toHaveLength(2);
  expect(reveals[1]!.zoneIds).toHaveLength(2);
  await expect(side.getByRole("checkbox", { name: "Select MEDBAY" })).not.toBeChecked();
  await expect(side.getByRole("button", { name: "REVEAL ALL" })).toBeDisabled();
  // A row's toggle hides its zone again.
  await side.locator(".zone-item").filter({ hasText: "GALLEY" }).getByRole("button", { name: "REVEALED" }).click();
  await expect(page.locator(".map-svg .zone--revealed")).toHaveCount(2);
  warden.socket.close();
});

test("W-05 PLAY: PLACE TOKEN drops a token where the map is clicked; it is picked, dragged (one move), locked, hidden, removed (MAP-06)", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "DECK B");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  expect(await warden.emit("character:create", { name: "Deshawn Okafor" })).toMatchObject({ ok: true });
  const moves = heard(warden, "token:moved");
  await page.getByRole("button", { name: "PLAY", exact: true }).click();
  const box = (await page.locator(".map-stage").boundingBox())!;
  const side = page.getByRole("complementary", { name: "Zones and tokens" });

  // T opens W-05-token; a character gives the token its name; Ctrl ↵ places it, and the next click drops it.
  await page.keyboard.press("t");
  const drawer = page.getByRole("dialog", { name: "PLACE TOKEN" });
  await drawer.getByLabel("BELONGS TO").selectOption({ label: "Deshawn Okafor" });
  await expect(drawer.getByLabel("LABEL")).toHaveValue("OKAFOR");
  // ↵ in the label places it, as the board shows (Ctrl ↵ does too, below).
  await drawer.getByLabel("LABEL").press("Enter");
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Click the map to drop OKAFOR." })).toHaveCount(1);
  await page.mouse.click(box.x + 200, box.y + 120);
  const token = page.getByRole("img", { name: "CREW OKAFOR" });
  await expect(token).toHaveAttribute("transform", "translate(200 120)");
  await expect(side.locator(".token-item--selected")).toContainText("OKAFOR");
  await expect(side.locator(".token-item")).toContainText("Deshawn Okafor");

  // A drag moves it: one token:move when it is let go, wherever the pointer passed on the way.
  await page.mouse.move(box.x + 200, box.y + 120);
  await page.mouse.down();
  await page.mouse.move(box.x + 260, box.y + 130, { steps: 5 });
  await page.mouse.move(box.x + 300, box.y + 140, { steps: 5 });
  await page.mouse.up();
  await expect(token).toHaveAttribute("transform", "translate(300 140)");
  await expect.poll(() => moves.length).toBe(1);
  expect(moves[0]).toMatchObject({ x: 300, y: 140 });

  // Lock, LOCK ALL CREW's other way, hide, remove.
  await side.getByRole("button", { name: "Lock OKAFOR" }).click();
  await expect(page.locator(".map-svg .token--locked")).toHaveCount(1);
  await expect(side.getByRole("button", { name: "UNLOCK ALL CREW" })).toBeVisible();
  await side.getByRole("button", { name: "UNLOCK ALL CREW" }).click();
  await expect(page.locator(".map-svg .token--locked")).toHaveCount(0);
  await side.getByRole("button", { name: "Hide OKAFOR" }).click();
  await expect(page.getByRole("img", { name: "CREW OKAFOR, hidden" })).toBeVisible();
  await expect(side.locator(".side-block__meta").nth(1)).toHaveText("1 · 1 HIDDEN");
  await side.getByRole("button", { name: "Remove OKAFOR" }).click();
  await expect(side.locator(".token-item")).toHaveCount(0);

  // Esc drops a placing: the next click places nothing.
  await page.keyboard.press("t");
  await drawer.getByLabel("LABEL").fill("CRATE");
  await drawer.getByLabel("LABEL").press("Control+Enter");
  await page.keyboard.press("Escape");
  await page.mouse.click(box.x + 40, box.y + 40);
  await expect(page.getByRole("img", { name: /CRATE/ })).toHaveCount(0);
  warden.socket.close();
});

test("W-05 PLAY: a crew token reveals the zone it enters, unless the Warden turns its flashlight off (issue #11)", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "DECK B");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  for (const [name, room] of [["CARGO HOLD", ROOMS.cargo], ["MEDBAY", ROOMS.medbay]] as const) {
    expect(await warden.emit("zone:save", { name, polygon: square(room) })).toMatchObject({ ok: true });
  }
  expect(await warden.emit("token:place", { kind: "crew", label: "OKAFOR", x: 40, y: 20 })).toMatchObject({ ok: true });
  await page.getByRole("button", { name: "PLAY", exact: true }).click();
  const box = (await page.locator(".map-stage").boundingBox())!;
  const side = page.getByRole("complementary", { name: "Zones and tokens" });
  const revealed = side.locator(".side-block__meta").first();
  const drag = async (from: [number, number], to: [number, number]) => {
    await page.mouse.move(box.x + from[0], box.y + from[1]);
    await page.mouse.down();
    await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 5 });
    await page.mouse.up();
  };

  // NO VISION: dragged into the hold, the fog stays.
  const sight = side.getByRole("button", { name: "OKAFOR can see" });
  await expect(sight).toHaveAttribute("aria-pressed", "true");
  await sight.click();
  await expect(sight).toHaveAttribute("aria-pressed", "false");
  await expect(side.locator(".token-item")).toContainText("NO VISION");
  await drag([40, 20], [200, 120]);
  await expect(page.getByRole("img", { name: "CREW OKAFOR" })).toHaveAttribute("transform", "translate(200 120)");
  await expect(revealed).toHaveText("0 / 2 REVEALED");
  // Sight back where it stands: the hold opens; walked on into the medbay, that opens too, and the hold stays open.
  await sight.click();
  await expect(revealed).toHaveText("1 / 2 REVEALED");
  await drag([200, 120], [380, 120]);
  await expect(revealed).toHaveText("2 / 2 REVEALED");
  warden.socket.close();
});

test("W-05 PLAY: a prop is one of MAP-14's objects, named for it; a picked door turns a quarter at a time, a chair never", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "DECK B");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  await page.getByRole("button", { name: "PLAY", exact: true }).click();
  const box = (await page.locator(".map-stage").boundingBox())!;
  const side = page.getByRole("complementary", { name: "Zones and tokens" });
  const drawer = page.getByRole("dialog", { name: "PLACE TOKEN" });
  const place = async (object: string, x: number, y: number) => {
    await page.keyboard.press("t");
    await drawer.locator(".kind-option--prop").click();
    await drawer.getByRole("button", { name: object, exact: true }).click();
    await expect(drawer.getByLabel("LABEL")).toHaveValue(object);
    await drawer.getByLabel("LABEL").press("Enter");
    await page.mouse.click(box.x + x, box.y + y);
    await expect(side.locator(".token-item--selected")).toContainText(object);
  };

  await place("SLIDING DOOR", 200, 120);
  const door = page.getByRole("img", { name: "PROP SLIDING DOOR" });
  const angle = side.locator(".token-item__more .side-block__meta");
  await expect(angle).toHaveText("0°");
  for (const deg of [90, 180, 270]) {
    await side.getByRole("button", { name: "Turn SLIDING DOOR 90°" }).click();
    await expect(angle).toHaveText(`${deg}°`);
    await expect(door.locator(`g[transform="rotate(${deg})"]`)).toHaveCount(1);
  }
  await side.getByRole("button", { name: "Turn SLIDING DOOR 90°" }).click();
  await expect(angle).toHaveText("0°");
  await expect(door.locator('g[transform^="rotate"]')).toHaveCount(0);

  // The furniture stands upright: picked, a chair has no TURN.
  await place("CHAIR", 300, 200);
  await expect(page.getByRole("img", { name: "PROP CHAIR" })).toBeVisible();
  // Its panel opens (any prop can have a puzzle, issue #13), with no TURN in it.
  await expect(side.locator(".token-item--selected .token-puzzle")).toBeVisible();
  await expect(side.getByRole("button", { name: /^Turn CHAIR/ })).toHaveCount(0);
  warden.socket.close();
});

test("W-05 PLAY: the ruler measures a drag in metres, with its range band (M)", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "DECK B");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  expect(await warden.emit("token:place", { kind: "crew", label: "OKAFOR", x: 40, y: 60 })).toMatchObject({ ok: true });
  await page.getByRole("button", { name: "PLAY", exact: true }).click();
  await page.keyboard.press("m");
  await expect(page.getByRole("button", { name: "Ruler" })).toHaveAttribute("aria-pressed", "true");
  const box = (await page.locator(".map-stage").boundingBox())!;
  // Pressed on OKAFOR the ruler starts at the token's centre, and leaves it where it is. 160 px at the new
  // deckplan's 32 px cells of 1 m: 5 m, CLOSE.
  await page.mouse.move(box.x + 44, box.y + 63);
  await page.mouse.down();
  await page.mouse.move(box.x + 40, box.y + 220, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator(".ruler-label")).toHaveText("5.0 M · CLOSE");
  await expect(page.getByRole("img", { name: "CREW OKAFOR" })).toHaveAttribute("transform", "translate(40 60)");
  await page.keyboard.press("m");
  await expect(page.locator(".ruler")).toHaveCount(0);
  warden.socket.close();
});

test("W-05: in Spanish", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "CUBIERTA B");
  await page.evaluate(() => localStorage.setItem("atl45.locale", "es"));
  await page.goto(`/warden/room/${roomId}/map`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/MAPA/);
  await expect(page.locator(".module-head__meta")).toHaveText("SIN PLANO");
  await expect(page.locator(".dropzone")).toContainText("AÚN NO HAY PLANO");
  await expect(page.locator(".dropzone__rules")).toContainText("≤ 8192 PX POR LADO");
  warden.socket.close();
});

test("W-05: REMOVE IMAGE keeps the zones; an image of the same size comes back onto them, another size starts empty (issue #1)", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "BARE DECK");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  expect(await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).toMatchObject({ ok: true });
  await page.getByRole("button", { name: "SETUP" }).click();
  await page.getByRole("button", { name: "REMOVE IMAGE" }).click();
  const ask = page.getByRole("alertdialog", { name: "REMOVE THE IMAGE?" });
  await expect(ask).toContainText("An image of 600 × 480 PX keeps them all.");
  await ask.getByRole("button", { name: "REMOVE IMAGE" }).click();
  await expect(ask).toBeHidden();
  await expect(page.locator(".readout-list dd").filter({ hasText: "NO IMAGE" })).toBeVisible();
  await expect(page.locator(".map-stage image")).toHaveCount(0);
  await expect(page.locator(".module-head__meta span").nth(1)).toHaveText("1 ZONE · 0 REVEALED");

  // Same size: the zone stays.
  await page.getByRole("button", { name: "UPLOAD DECKPLAN" }).click();
  const again = page.getByRole("alertdialog", { name: "UPLOAD A NEW IMAGE?" });
  await expect(again).toContainText("An image of 600 × 480 PX keeps this map's zones (1) and tokens (0).");
  const chooser = page.waitForEvent("filechooser");
  await again.getByRole("button", { name: "UPLOAD DECKPLAN" }).click();
  await (await chooser).setFiles({ name: "kestrel-b2.png", mimeType: "image/png", buffer: DECK });
  await expect(page.locator(".map-stage image")).toHaveCount(6);
  await expect(page.locator(".module-head__meta span")).toHaveText(["kestrel-b2.png", "1 ZONE · 0 REVEALED"]);

  // Another size starts empty.
  await page.getByRole("button", { name: "REMOVE IMAGE" }).click();
  await page.getByRole("alertdialog", { name: "REMOVE THE IMAGE?" }).getByRole("button", { name: "REMOVE IMAGE" }).click();
  await expect(page.locator(".map-stage image")).toHaveCount(0);
  await page.locator('input[type="file"][accept^="image/"]').setInputFiles({ name: "small.png", mimeType: "image/png", buffer: png(256, 256, () => [20, 20, 20]) });
  await expect(page.locator(".module-head__meta span")).toHaveText(["small.png", "0 ZONES · 0 REVEALED"]);
  warden.socket.close();
});

test("W-05: SHOW GRID draws a readable grid over the image, kept in this browser (MAP-13)", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "GRID DECK");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const toggle = page.getByRole("button", { name: "Show grid" });
  const grid = page.locator(".map-stage path.map-grid");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(grid).not.toHaveClass(/map-grid--strong/);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(grid).toHaveClass(/map-grid--strong/);
  await page.reload();
  await expect(page.locator(".map-stage image")).toHaveCount(6);
  await expect(grid).toHaveClass(/map-grid--strong/);
  warden.socket.close();
});

test("W-05: EXPORT MAP writes one file; IMPORT MAP brings it into another room with identical geometry (MAP-12)", async ({ page, context, baseURL }) => {
  const { warden, roomId } = await enterRoom(page, context, baseURL!, "EXPORT DECK");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const cargo = square(ROOMS.cargo);
  const engine = [{ x: 288, y: 288 }, { x: 432, y: 288 }, { x: 432, y: 432 }, { x: 360, y: 432 }, { x: 360, y: 384 }, { x: 288, y: 384 }];
  expect(await warden.emit("zone:save", { name: "CARGO HOLD", polygon: cargo })).toMatchObject({ ok: true });
  const engineering = (await warden.emit("zone:save", { name: "ENGINEERING", polygon: engine })).id!;
  expect(await warden.emit("map:grid", { pxPerCell: 24, metersPerCell: 1.5 })).toEqual({ ok: true });
  expect(await warden.emit("map:bands", { adjacent: 2, close: 12, long: 120 })).toEqual({ ok: true });
  // MAP-14: the objects travel with it, turned as they were; a monster doesn't.
  const hatch = await warden.emit("token:place", { kind: "prop", label: "HATCH", icon: "obj.door", x: 100, y: 120, door: { state: "locked", zoneId: engineering } });
  expect(await warden.emit("token:update", { tokenId: hatch.id, rot: 90 })).toEqual({ ok: true });
  expect(await warden.emit("token:place", { kind: "monster", label: "THING", x: 50, y: 50, hidden: true })).toMatchObject({ ok: true });
  await page.getByRole("button", { name: "SETUP" }).click();
  // EXPORT MAP asks for a credit line first (PRD #83); with one deck there is nothing else to choose.
  await page.getByRole("button", { name: "EXPORT MAP" }).click();
  const exporter = page.getByRole("dialog", { name: "EXPORT MAP" });
  await expect(exporter.getByRole("group", { name: "What to export" })).toHaveCount(0);
  await exporter.getByLabel("TITLE").fill("Kestrel, deck B");
  await exporter.getByLabel("AUTHOR").fill("Hale");
  await exporter.getByLabel("NOTE").fill("For the salvage one-shot.");
  const download = page.waitForEvent("download");
  await exporter.getByRole("button", { name: "EXPORT", exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("kestrel-b.map.json");
  const saved = await file.path();
  await expect(exporter).toHaveCount(0);

  // A file that isn't one is refused here, nothing sent.
  const other = await enterRoom(page, context, baseURL!, "IMPORT DECK");
  await page.goto(`/warden/room/${other.roomId}/map`);
  const importer = page.locator('input[type="file"][accept=".json,application/json"]');
  await importer.setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from('{"hello":1}') });
  await expect(page.getByRole("alert")).toContainText("NOT A MAP FILE · NOTES.JSON · IMPORT MAP takes a file EXPORT MAP wrote. Nothing was sent.");
  // Each other refusal says what is wrong with the file and what to do (PRD #83).
  await importer.setInputFiles({ name: "next.map.json", mimeType: "application/json", buffer: Buffer.from('{"format":"4tl45-map","version":2}') });
  await expect(page.getByRole("alert")).toContainText("NEWER FILE · NEXT.MAP.JSON · A newer version of 4TL45-9000 wrote this file.");
  await importer.setInputFiles({ name: "cut.map.json", mimeType: "application/json", buffer: Buffer.from('{"format":"4tl45-map","version":1,"name":"x"}') });
  await expect(page.getByRole("alert")).toContainText("DAMAGED FILE · CUT.MAP.JSON · It is a map file, but its contents don't hold together.");

  // A good file shows what it holds and who made it before anything changes; an empty room has only IMPORT.
  await importer.setInputFiles(saved);
  const incoming = page.getByRole("dialog", { name: "IMPORT THIS MAP?" });
  await expect(incoming).toContainText("Kestrel, deck B");
  await expect(incoming).toContainText("BY Hale");
  await expect(incoming).toContainText("For the salvage one-shot.");
  await expect(incoming.getByRole("list", { name: "In this file" }).getByRole("listitem")).toHaveText([/kestrel-b\.png.*2 ZONES · 1 OBJECTS/]);
  await expect(incoming.getByRole("button", { name: "REPLACE THIS DECK" })).toHaveCount(0);
  await expect(page.locator(".map-stage image")).toHaveCount(0);
  await incoming.getByRole("button", { name: "IMPORT", exact: true }).click();
  await expect(page.locator(".map-stage image")).toHaveCount(6);
  await expect(page.locator(".module-head__meta span")).toHaveText(["kestrel-b.png", "2 ZONES · 0 REVEALED"]);
  // Identical geometry, grid and bands, read from the room itself.
  type Sync = { state: { zones: { name: string; polygon: unknown; revealed: boolean }[]; tokens: Record<string, unknown>[]; map: { pxPerCell: number; metersPerCell: number; bands: unknown } } };
  const sync = new Promise<Sync>((done) => other.warden.socket.on("state:full-sync", done));
  other.warden.socket.emit("state:resync", null, () => {});
  const { state } = await sync;
  expect(state.zones.map((z) => [z.name, z.polygon, z.revealed])).toEqual([["CARGO HOLD", cargo, false], ["ENGINEERING", engine, false]]);
  expect(state.map).toMatchObject({ pxPerCell: 24, metersPerCell: 1.5, bands: { adjacent: 2, close: 12, long: 120 } });
  expect(state.tokens.map((k) => [k.kind, k.label, k.icon, k.x, k.y, k.rot])).toEqual([["prop", "HATCH", "obj.door", 100, 120, 90]]);
  // MAP-15: the door still opens onto ENGINEERING, now that zone's id in this room.
  const imported = (state.zones as { id?: string; name: string }[]).find((z) => z.name === "ENGINEERING")!.id;
  expect(state.tokens[0]!.door).toEqual({ state: "locked", zoneId: imported });

  // With a deck in view the same file can join it: ADD AS A NEW DECK shelves the one there, losing nothing.
  type Decks = { state: { map: { name: string } | null; zones: unknown[]; decks: { map: { name: string }; zones: unknown[] }[] } };
  const decksOf = async (who: typeof warden) => {
    const got = new Promise<Decks>((done) => who.socket.on("state:full-sync", done));
    who.socket.emit("state:resync", null, () => {});
    return (await got).state;
  };
  await page.getByRole("button", { name: "SETUP" }).click();
  await importer.setInputFiles(saved);
  await expect(incoming.getByRole("button", { name: "REPLACE THIS DECK" })).toBeVisible();
  await expect(incoming).toContainText("REPLACE THIS DECK deletes its zones (2) and tokens (1).");
  // A commit that fails leaves the deck in view: ADD shelves it in the commit's own write (audit A01).
  await page.route("**/api/rooms/*/maps/*/commit", (route) => route.fulfill({ status: 500, json: {} }), { times: 1 });
  await incoming.getByRole("button", { name: "ADD AS A NEW DECK" }).click();
  await expect(page.getByRole("alert")).toContainText("UPLOAD FAILED");
  await expect.poll(async () => {
    const s = await decksOf(other.warden);
    return [s.map?.name, s.zones.length, s.decks.length];
  }).toEqual(["kestrel-b.png", 2, 0]);
  await importer.setInputFiles(saved);
  await incoming.getByRole("button", { name: "ADD AS A NEW DECK" }).click();
  await expect(page.getByRole("region", { name: "DECKS" }).locator(".zone-item")).toHaveCount(2);
  await expect.poll(async () => (await decksOf(other.warden)).decks.map((d) => d.zones.length)).toEqual([2]);

  // EXPORT MAP now offers every deck as one pack, maps only; another room takes them all at once.
  await page.getByRole("button", { name: "EXPORT MAP" }).click();
  await exporter.getByRole("button", { name: "ALL DECKS (2)" }).click();
  await expect(exporter).toContainText("maps only");
  await expect(exporter.getByLabel("AUTHOR")).toHaveValue("Hale");
  await exporter.getByLabel("TITLE").fill("Kestrel: both decks");
  const packed = page.waitForEvent("download");
  await exporter.getByRole("button", { name: "EXPORT", exact: true }).click();
  const pack = await packed;
  expect(pack.suggestedFilename()).toBe("kestrel-both-decks.maps.json");
  const third = await enterRoom(page, context, baseURL!, "PACK DECK");
  await page.goto(`/warden/room/${third.roomId}/map`);
  await importer.setInputFiles(await pack.path());
  const incomingPack = page.getByRole("dialog", { name: "IMPORT THIS MAP PACK?" });
  await expect(incomingPack).toContainText("Kestrel: both decks");
  await expect(incomingPack.getByRole("list", { name: "In this file" }).getByRole("listitem")).toHaveCount(2);
  await incomingPack.getByRole("button", { name: "ADD 2 DECKS" }).click();
  await expect.poll(async () => {
    const s = await decksOf(third.warden);
    return [s.map?.name, s.zones.length, s.decks.map((d) => [d.map.name, d.zones.length])];
  }).toEqual(["kestrel-b.png", 2, [["kestrel-b.png", 2]]]);

  // A pack that stops at its second deck says how far it got; the first stays, and a deck is still in view.
  let commits = 0;
  await page.route("**/api/rooms/*/maps/*/commit", (route) => (++commits === 2 ? route.fulfill({ status: 500, json: {} }) : route.continue()));
  await page.getByRole("button", { name: "SETUP" }).click();
  await importer.setInputFiles(await pack.path());
  await incomingPack.getByRole("button", { name: "ADD 2 DECKS" }).click();
  await expect(page.getByRole("alert")).toContainText("1 of 2 decks were imported. The rest were not.");
  await expect.poll(async () => {
    const s = await decksOf(third.warden);
    return [s.map?.name, s.decks.length];
  }).toEqual(["kestrel-b.png", 2]);
  await page.unroute("**/api/rooms/*/maps/*/commit");

  // A pack the shelf can't hold is refused in the dialog, before anything is sent; a file over the limit says so.
  const one = JSON.parse(readFileSync(saved!, "utf8")) as Record<string, unknown>;
  await importer.setInputFiles({ name: "fleet.maps.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ format: "4tl45-maps", version: 1, maps: Array.from({ length: 11 }, () => one) })) });
  await expect(incomingPack.getByRole("alert")).toHaveText("TOO MANY DECKS · A room holds the deck in view and 10 on the shelf. Delete some decks first.");
  await expect(incomingPack.getByRole("button", { name: "ADD 11 DECKS" })).toBeDisabled();
  await page.keyboard.press("Escape");
  const vast = test.info().outputPath("vast.map.json");
  (await import("node:fs")).writeFileSync(vast, JSON.stringify({ format: "4tl45-map", version: 1, pad: "x".repeat(133 * 1024 * 1024) }));
  await importer.setInputFiles(vast);
  await expect(page.getByRole("alert")).toContainText("TOO BIG · VAST.MAP.JSON · A map file or a map pack holds up to 132 MB. Nothing was sent.");
  expect((await decksOf(third.warden)).decks).toHaveLength(2);
  for (const x of [warden, other.warden, third.warden]) x.socket.close();
});
