import { expect, test, type Page } from "@playwright/test";
import { enterRoom, seated, offsiteGuard } from "./console.js";
import { ROOMS, square, upload } from "./deck.js";

// REP-07 (issue #2) against the built server: W-04's EXPORT lays one character's dossier out for print, EXPORT CREW the
// whole list, and opens the browser's print dialog (stubbed here: a real one can't run headless). In print media only
// the dossier shows: the sheet, the state, where the token stands, and the history from the room's whole log.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.47.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const w = window as unknown as { printed: number };
    w.printed = 0;
    window.print = () => void w.printed++;
  });
});

const printed = (page: Page) => page.evaluate(() => (window as unknown as { printed: number }).printed);

test("REP-07: EXPORT prints one character's dossier, EXPORT CREW the list; in print only the dossier shows", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "DOSSIER");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await seated(baseURL!, code, "KAI", "LENA IBARRA", "scientist");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  expect(await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).toMatchObject({ ok: true });
  expect(await warden.emit("token:place", { kind: "crew", label: "OKAFOR", characterId: moth.characterId, x: 200, y: 120 })).toMatchObject({ ok: true });

  await page.goto(`/warden/room/${roomId}/crew`);
  await page.locator(".roster-item").filter({ hasText: "DESHAWN OKAFOR" }).click();
  await page.locator(".char-editor__bar").getByRole("button", { name: "EXPORT" }).click();
  await expect.poll(() => printed(page)).toBe(1);

  await page.emulateMedia({ media: "print" });
  const dossier = page.locator(".dossier");
  await expect(dossier.locator(".dossier__page")).toHaveCount(1);
  await expect(dossier.locator(".dossier__name")).toHaveText("DESHAWN OKAFOR");
  await expect(dossier).toContainText("CARGO HOLD");
  await expect(dossier.locator(".dossier__map")).toHaveCount(1);
  // The creation's rolls are in its history, from the whole log.
  expect(await dossier.locator(".dossier__history li").count()).toBeGreaterThan(2);
  await expect(page.locator("#root")).toBeHidden();
  // Issue #5: the dark ground prints only when the root asks for exact colors; on .dossier alone, a print dialog with
  // "Background graphics" off (its default) dropped it and left pale ink on white paper.
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).printColorAdjust)).toBe("exact");

  // Closing the print dialog closes the dossier.
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(dossier).toHaveCount(0);
  await page.emulateMedia({ media: "screen" });

  await page.getByRole("button", { name: "EXPORT CREW" }).click();
  await expect.poll(() => printed(page)).toBe(2);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".dossier .dossier__name")).toHaveText(["DESHAWN OKAFOR", "LENA IBARRA"]);
  warden.socket.close();
});
