import { expect, test } from "@playwright/test";
import { enterRoom, offsiteGuard } from "./console.js";

// PRD #71's log budget, on the catalog server, whose ROOM_LOG_MB is 1 (playwright.config.ts): W-02 warns from 80%,
// live as the log grows and after a reload; full, START SESSION is refused with what to do.
test.use({ baseURL: process.env.E2E_CATALOG_URL });

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.6.${test.info().repeatEachIndex % 256}.${++n}` });
  offsiteGuard(page, baseURL!);
});

test("W-02: a room's log warns from 80% of its budget; full, no new session starts, and the Warden is told why", async ({ page, context, baseURL }) => {
  const { warden } = await enterRoom(page, context, baseURL!, "LONG HAUL");
  await expect(page).toHaveURL(/\/room$/);
  const notice = page.locator(".session-box .notice--warning");
  // Each notes save is the whole text (NOT-01): 42 of 20 000 characters pass 80% of 1 MB. A save of the same text
  // stores nothing, so each one differs.
  const save = async (i: number) => expect(await warden.emit("notes:set", { notes: String(i % 10).repeat(20_000) })).toEqual({ ok: true });
  for (let i = 0; i < 41; i++) await save(i);
  await expect(page.getByRole("button", { name: /START SESSION/ })).toBeVisible();
  await expect(notice).toHaveCount(0);
  await save(41);
  await expect(notice.locator(".notice__title")).toHaveText(/^ROOM LOG 8\d% FULL$/);
  await expect(notice).toContainText("up to 1 MB, and is never trimmed");

  for (let i = 42; i < 53; i++) await save(i);
  await page.reload();
  await expect(notice.locator(".notice__title")).toHaveText("ROOM LOG FULL");
  await page.getByRole("button", { name: /START SESSION/ }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "ROOM LOG FULL · A session already running plays to its end, but no new session, upload or import: EXPORT ROOM and carry on in a new room."
  );
  await expect(notice).toHaveCount(0);
  await expect(page.locator(".session-box .room-status")).toHaveText("LOBBY · NOT STARTED");
  warden.socket.close();
});
