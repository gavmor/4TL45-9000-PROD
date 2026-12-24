import { expect, test } from "@playwright/test";
import { enterRoom, offsiteGuard, seated, saveSeat } from "./console.js";

// Issue #7 (PRD #77): a character's avatar, an icon from the set or an upload made small in the browser, on the roster,
// its cards and the crew file's header; the player's own to change, and the Warden's on any.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.78.${++n}` });
  offsiteGuard(page, baseURL!);
});

/** A 1×1 PNG, a picture any browser draws. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test("C-03: the player picks an icon or uploads a picture from the crew file; the console's roster and cards show it", async ({ page, context, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "FACES");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.setViewportSize({ width: 390, height: 844 });
  await saveSeat(page, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "FACES" });
  moth.socket.close();
  await page.goto("/crew");
  const face = page.getByRole("button", { name: "Change the avatar" });
  await expect(face.locator("[data-icon]")).toHaveAttribute("data-icon", "cls.marine");

  // An icon from the set, saved at once.
  await face.click();
  const sheet = page.getByRole("dialog", { name: "AVATAR" });
  await sheet.getByRole("button", { name: "MEDIC" }).click();
  await expect(sheet.getByRole("button", { name: "MEDIC" })).toHaveAttribute("aria-pressed", "true");
  await expect(face.locator("[data-icon]")).toHaveAttribute("data-icon", "tok.medic");

  // A file it can't use is refused here; a picture is cropped, made small and saved as a PNG.
  const upload = sheet.locator("input[type=file]");
  await upload.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hi") });
  await expect(sheet.getByRole("alert")).toContainText("That image can't be used");
  await upload.setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PIXEL });
  await expect(face.locator("img")).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect.poll(() => warden.seen.patched.some((x) => "avatar" in x.patch && !!(x.patch as { avatar?: { image?: string } }).avatar?.image)).toBe(true);
  await sheet.getByRole("button", { name: "DONE" }).last().click();
  await expect(sheet).toHaveCount(0);

  // The console: CREW's roster and OPS's card wear it.
  const desk = await context.newPage();
  offsiteGuard(desk, baseURL!);
  await desk.setViewportSize({ width: 1440, height: 900 });
  await desk.goto(`/warden/room/${roomId}/crew`);
  await expect(desk.locator(".roster-item").filter({ hasText: "DESHAWN OKAFOR" }).locator("img")).toHaveAttribute("src", /^data:image\/png/);
  await desk.goto(`/warden/room/${roomId}/ops`);
  await expect(desk.locator(".crew-card").filter({ hasText: "DESHAWN OKAFOR" }).locator("img")).toHaveAttribute("src", /^data:image\/png/);
  warden.socket.close();
});

test("W-04: the Warden sets a character's avatar from the editor, and takes it back to the class icon", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "FACES TOO");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/crew`);
  const item = page.locator(".roster-item").filter({ hasText: "DESHAWN OKAFOR" });
  await item.click();
  await page.getByRole("button", { name: "Change the avatar" }).click();
  const dialog = page.getByRole("dialog", { name: /AVATAR/ });
  await dialog.getByRole("button", { name: "SECURITY" }).click();
  await expect(item.locator("[data-icon]").first()).toHaveAttribute("data-icon", "tok.security");
  await dialog.getByRole("button", { name: "USE THE CLASS ICON" }).click();
  await expect(item.locator("[data-icon]").first()).toHaveAttribute("data-icon", "cls.marine");
  await dialog.getByRole("button", { name: "DONE" }).click();
  await expect(dialog).toHaveCount(0);
  for (const s of [warden, moth]) s.socket.close();
});
