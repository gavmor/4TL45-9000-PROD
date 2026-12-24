import { expect, test } from "@playwright/test";
import { enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";
import { ROOMS, square, upload } from "./deck.js";

// REP-05 (issue #2) on real browsers against the built server: SAVE STATE on W-02 names the room as it stands;
// RESTORE, asked first and never during a live session, brings the table back to it on every screen; DELETE asks too.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.43.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("REP-05: SAVE STATE, then RESTORE between sessions brings the table back on the phones; DELETE asks first", async ({ page, context, baseURL, browser }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "SAVE CHECK");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const crate = (await warden.emit("token:place", { kind: "prop", label: "CRATE", icon: "item.crate", x: 100, y: 100 })).id!;

  const ctx = await browser.newContext({ baseURL, locale: "en-US", viewport: { width: 390, height: 844 }, extraHTTPHeaders: { "x-forwarded-for": "10.0.43.201" } });
  const phone = await ctx.newPage();
  offsiteGuard(phone, baseURL!);
  await phone.goto("/join");
  await saveSeat(phone, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH" });
  await phone.goto("/crew");
  await phone.getByRole("button", { name: /NAV/ }).click();
  const onPhone = phone.locator("#program-nav").getByRole("img", { name: "PROP CRATE" });
  await expect(onPhone).toHaveAttribute("transform", "translate(100 100)");

  // SAVE STATE on ROOM, then play goes on: the crate moves.
  await page.goto(`/warden/room/${roomId}/room`);
  const saves = page.getByRole("region", { name: /SAVE POINTS/ });
  await saves.getByLabel("Save point name").fill("Before the airlock");
  await saves.getByRole("button", { name: "SAVE STATE" }).click();
  const row = saves.locator(".suggestion").filter({ hasText: "Before the airlock" });
  await expect(row).toContainText("SESSION 00");
  await expect(saves.getByLabel("Save point name")).toHaveValue("");
  expect(await warden.emit("token:move", { tokenId: crate, x: 300, y: 300 })).toEqual({ ok: true });
  await expect(onPhone).toHaveAttribute("transform", "translate(300 300)");

  // Never during a live session.
  await page.getByRole("button", { name: "START SESSION" }).click();
  await expect(row.getByRole("button", { name: "RESTORE" })).toBeDisabled();
  expect(await warden.emit("save:restore", { saveId: "00000000-0000-4000-8000-000000000000" })).toMatchObject({ ok: false, code: "ALREADY_LIVE" });
  expect(await warden.emit("session:end", {})).toMatchObject({ ok: true });

  // RESTORE asks first; CANCEL changes nothing, RESTORE brings the crate back on the phone.
  await row.getByRole("button", { name: "RESTORE" }).click();
  const ask = page.getByRole("alertdialog", { name: "RESTORE Before the airlock?" });
  await ask.getByRole("button", { name: /CANCEL/ }).click();
  await expect(ask).toHaveCount(0);
  await row.getByRole("button", { name: "RESTORE" }).click();
  await ask.getByRole("button", { name: "RESTORE", exact: true }).click();
  await expect(onPhone).toHaveAttribute("transform", "translate(100 100)");
  await expect(row).toHaveCount(1);
  // The dock's LOG has both (the Warden's only); the phone's LOG names no save.
  await page.getByRole("tab", { name: /LOG/ }).click();
  await expect(page.locator(".dock").getByText("SAVED · Before the airlock")).toBeVisible();
  await expect(page.locator(".dock").getByText("RESTORED · Before the airlock")).toBeVisible();
  await phone.getByRole("button", { name: /F4/ }).click();
  await expect(phone.locator("#program-log")).toContainText("SESSION 1 ENDED");
  await expect(phone.locator("#program-log")).not.toContainText("airlock");

  // DELETE asks too.
  await row.getByRole("button", { name: "Delete Before the airlock" }).click();
  await page.getByRole("alertdialog", { name: "DELETE Before the airlock?" }).getByRole("button", { name: "DELETE", exact: true }).click();
  await expect(saves).toContainText("No save points yet.");

  await ctx.close();
  warden.socket.close();
});

const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test("REP-06: EXPORT ROOM writes one file; IMPORT ROOM makes a new room with its crew, map, objects, notes, channels and puzzles", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "MV KESTREL DRIFT");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/map`);
  // A deck on the shelf (MAP-10) travels with the room: its own zone, and that it has no image (MAP-11).
  await upload(page);
  expect(await warden.emit("zone:save", { name: "LOWER DECK", polygon: square(ROOMS.cargo) })).toMatchObject({ ok: true });
  await page.getByRole("button", { name: "SETUP" }).click();
  await page.getByRole("button", { name: "REMOVE IMAGE" }).click();
  await page.getByRole("alertdialog", { name: "REMOVE THE IMAGE?" }).getByRole("button", { name: "REMOVE IMAGE" }).click();
  await expect(page.locator(".readout-list dd").filter({ hasText: "NO IMAGE" })).toBeVisible();
  expect(await warden.emit("deck:shelve", null)).toEqual({ ok: true });
  await expect(page.locator(".dropzone")).toBeVisible();
  await upload(page);
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;
  const hatch = (await warden.emit("token:place", { kind: "prop", label: "HATCH", icon: "obj.door", x: 228, y: 204, door: { state: "locked", zoneId: cargo } })).id!;
  // PUZ-11: a puzzle travels with the room: its clue picture inside the file, its links by name (the HATCH it opens).
  const pic = (await (await page.request.post(`/api/rooms/${roomId}/mail-files`, { headers: { "content-type": "application/octet-stream" }, data: PIXEL })).json()) as { url: string; bytes: number };
  const none = { event: null, stress: 0, damage: null, wound: "blunt", confirm: false, doors: [], zones: [], tokens: [] };
  const vault = (await warden.emit("puzzle:save", { name: "VAULT", type: "keypad", keypad: { code: "4719", length: 4, feedback: "inPlace" }, attempts: 3, lockout: "fail", timeMs: null, hints: 1,
    clue: { text: "Under the desk", image: { kind: "image", name: "note.png", alt: "A note", url: pic.url, bytes: pic.bytes }, answer: false }, outcomes: { solved: { ...none, doors: [hatch] }, failed: none } })).id!;
  expect(await warden.emit("token:update", { tokenId: hatch, puzzleId: vault })).toMatchObject({ ok: true });
  expect(await warden.emit("comms:channel-open", { name: "ENGINEERING", memberIds: [moth.seen.seatId] })).toMatchObject({ ok: true });
  expect(await warden.emit("notes:set", { notes: "The twist" })).toMatchObject({ ok: true });

  await page.goto(`/warden/room/${roomId}/room`);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "EXPORT ROOM" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("MV KESTREL DRIFT.room.json");

  // Not a room file: refused, nothing made.
  await page.goto("/warden");
  const importer = page.locator('input[type="file"][accept=".json,application/json"]');
  await importer.setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from('{"hello":1}') });
  await expect(page.getByRole("alert")).toContainText("NOT A ROOM FILE · NOTES.JSON · IMPORT ROOM takes a file EXPORT ROOM wrote. Nothing was sent.");

  // The file: a new room, entered once it is ready, holding what the old one did.
  await importer.setInputFiles(await file.path());
  await page.waitForURL(/\/warden\/room\/[^/]+\/room$/);
  const newId = page.url().split("/").at(-2)!;
  expect(newId).not.toBe(roomId);
  type Fact = { t: string; map?: { tiles: unknown[] }; character?: object; zone?: { id: string; name: string }; token?: object; channel?: object };
  const { events } = (await (await page.request.get(`/api/rooms/${newId}/log`)).json()) as { events: { fact: Fact }[] };
  const facts = events.map((e) => e.fact);
  expect(facts.find((f) => f.t === "character:created")?.character).toMatchObject({ name: "DESHAWN OKAFOR", seatId: null });
  // The shelved deck came first (uploaded, shelved, then switched in for its zone); the room's own is in view.
  expect(facts.filter((f) => f.t === "map:set")).toHaveLength(2);
  // The deck with no image has none here either; the room's own has its six slices.
  expect(facts.filter((f) => f.t === "map:set").map((f) => f.map!.tiles.length)).toEqual([0, 6]);
  expect(facts.filter((f) => f.t === "zone:upserted").map((f) => f.zone!.name)).toEqual(["LOWER DECK", "CARGO HOLD"]);
  expect(facts.filter((f) => f.t.startsWith("deck:")).map((f) => f.t)).toEqual(["deck:shelved", "deck:switched", "deck:switched"]);
  const zone = facts.find((f) => f.t === "zone:upserted" && f.zone!.name === "CARGO HOLD")?.zone;
  expect(zone).toMatchObject({ name: "CARGO HOLD", polygon: square(ROOMS.cargo), revealed: false });
  expect(facts.find((f) => f.t === "token:placed")?.token).toMatchObject({ label: "HATCH", door: { state: "locked", zoneId: zone!.id } });
  expect(facts.find((f) => f.t === "channel:upserted")?.channel).toMatchObject({ name: "ENGINEERING", memberIds: [] });
  // The puzzle: saved here, its picture this room's own upload, its door and its lock the new HATCH.
  const newHatch = (facts.find((f) => f.t === "token:placed")?.token as { id: string }).id;
  const saved = (facts.find((f) => f.t === "puzzle:saved") as unknown as { puzzle: { id: string; name: string; clue: { image: { url: string } }; outcomes: { solved: { doors: string[] } } } }).puzzle;
  expect(saved).toMatchObject({ name: "VAULT", outcomes: { solved: { doors: [newHatch] } } });
  expect(saved.clue.image.url).toMatch(new RegExp(`^/uploads/${newId}/`));
  expect(facts).toContainEqual(expect.objectContaining({ t: "token:updated", tokenId: newHatch, patch: { puzzleId: saved.id } }));
  expect(facts.some((f) => f.t === "map:set")).toBe(true);
  // The log leaves the notes saves out: the note is on the new room's NOTES.
  await page.goto(`/warden/room/${newId}/notes`);
  await expect(page.locator("textarea").first()).toHaveValue("The twist");
  warden.socket.close();
});
