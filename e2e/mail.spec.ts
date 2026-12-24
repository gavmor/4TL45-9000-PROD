import { expect, test } from "@playwright/test";
import { enterRoom, offsiteGuard, phoneFor, seated } from "./console.js";
import { png } from "./deck.js";

// Issue #12 (COM-06…08) against the built server: the Warden's NEW MAIL on W-06 with a picture and a text file, the
// crew's INBOX under COMMS (F3) with its unread count, READ on the Warden's SENT, nothing of it on a crewmate's wire
// (WebSocket and long-polling), still there after a reload, and RECALL.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.58.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

const KEYCARD = png(64, 40, (x) => (x < 32 ? [200, 40, 40] : [20, 20, 20]));
const SECRET = ["SPECIAL ORDER 937", "Crew expendable.", "orders.txt", "keycard"];

test("mail: NEW MAIL with files to one character; their INBOX, READ on SENT, nothing for a crewmate; RECALL", async ({ page, context, baseURL, browser }) => {
  const { code, roomId } = await enterRoom(page, context, baseURL!, "MAIL ROOM");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const kai = await seated(baseURL!, code, "KAI", "VESPER-7", "android");
  const okafor = await phoneFor(browser, baseURL!, code, moth, "MOTH", `10.0.58.${100 + n}`, { program: /F3/ });
  const vesper = await phoneFor(browser, baseURL!, code, kai, "KAI", `10.0.58.${150 + n}`, { program: /F3/ });
  const f3 = okafor.page.getByRole("button", { name: /F3/ });

  // NEW MAIL: one recipient, a sender in the fiction, a picture and a text file.
  await page.goto(`/warden/room/${roomId}/comms`);
  await page.getByRole("button", { name: "NEW MAIL" }).click();
  const drawer = page.getByRole("dialog", { name: "NEW MAIL" });
  await drawer.getByRole("checkbox", { name: /DESHAWN OKAFOR/ }).check();
  await drawer.getByLabel("FROM").fill("WEYLAND-YUTANI");
  await drawer.getByLabel("SUBJECT").fill(SECRET[0]!);
  await drawer.getByLabel("MESSAGE").fill(SECRET[1]!);
  await drawer.locator("input[type=file]").setInputFiles([
    { name: "keycard.jpg", mimeType: "image/png", buffer: KEYCARD },
    { name: "orders.txt", mimeType: "text/plain", buffer: Buffer.from("Bring back the organism.\n") }
  ]);
  await drawer.getByLabel("What keycard.jpg shows, for screen readers").fill("A red keycard");
  await drawer.getByRole("button", { name: /SEND MAIL/ }).click();
  await expect(drawer).toHaveCount(0);
  const sent = page.locator(".traffic .msg");
  await expect(sent).toHaveCount(1);
  await expect(sent.locator(".tag")).toHaveText(["DESHAWN OKAFOR · UNREAD"]);

  // The recipient: F3 counts it, INBOX lists it unread with its files, opening it shows all and reads it.
  await expect(f3.locator(".badge")).toHaveText("1");
  const program = okafor.page.locator("#program-comms");
  await program.getByRole("button", { name: /INBOX/ }).click();
  const row = program.locator(".mail-row");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("WEYLAND-YUTANI");
  await expect(row).toContainText("NEW");
  await expect(row).toContainText("ATTACHED · 2");
  await row.click();
  await expect(program.getByRole("heading", { name: SECRET[0] })).toBeFocused();
  await expect(program.locator(".msg__body")).toHaveText(SECRET[1]!);
  await expect(program.getByRole("img", { name: "A red keycard" })).toBeVisible();
  const file = program.getByRole("link", { name: /orders\.txt/ });
  await expect(file).toHaveAttribute("download", "orders.txt");
  const served = await okafor.page.request.get((await file.getAttribute("href"))!);
  expect(served.headers()["content-disposition"]).toBe("attachment");
  expect(await served.text()).toBe("Bring back the organism.\n");
  await expect(f3.locator(".badge")).toHaveCount(0);
  await expect(sent.locator(".tag")).toHaveText(["DESHAWN OKAFOR · READ"]);

  // A crewmate: no trace of it, on any transport.
  await expect(vesper.page.locator("#program-comms").getByRole("button", { name: /INBOX/ })).toBeVisible();
  await vesper.page.locator("#program-comms").getByRole("button", { name: /INBOX/ }).click();
  await expect(vesper.page.getByText("No mail yet.")).toBeVisible();
  for (const s of SECRET) expect(vesper.wire.join("\n")).not.toContain(s);
  expect(vesper.wire.join("\n")).not.toContain(`/uploads/${roomId}/`);

  // Kept across a reload; RECALL takes it from the inbox.
  await okafor.page.reload();
  await okafor.page.getByRole("button", { name: /F3/ }).click();
  await program.getByRole("button", { name: /INBOX/ }).click();
  await expect(program.locator(".mail-row")).toHaveCount(1);
  await page.getByRole("button", { name: "RECALL" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "RECALL" }).click();
  await expect(sent).toHaveCount(0);
  await expect(program.getByText("No mail yet.")).toBeVisible();
  for (const x of [okafor, vesper]) await x.close();
  for (const x of [moth, kai]) x.socket.close();
});

test("mail: ALL CREW reaches every seated character; a file of the wrong type is refused before it is sent", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "ALL HANDS");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const kai = await seated(baseURL!, code, "KAI", "VESPER-7", "android");
  const heard = [0, 0];
  [moth, kai].forEach((p, i) => p.socket.on("room:event", (e: { fact: { t: string } }) => e.fact.t === "mail:sent" && (heard[i]! += 1)));
  await page.goto(`/warden/room/${roomId}/comms`);
  await page.getByRole("button", { name: "NEW MAIL" }).click();
  const drawer = page.getByRole("dialog", { name: "NEW MAIL" });
  await drawer.locator("input[type=file]").setInputFiles({ name: "virus.exe", mimeType: "application/x-msdownload", buffer: Buffer.from("MZ") });
  await expect(drawer.getByRole("alert")).toHaveText("A mail carries pictures, PDF or plain text only.");
  await drawer.getByRole("checkbox", { name: /ALL CREW/ }).check();
  await drawer.getByLabel("SUBJECT").fill("ALL HANDS TO THE BRIDGE");
  await drawer.getByRole("button", { name: /SEND MAIL/ }).click();
  await expect(page.locator(".traffic .msg .tag")).toHaveText(["DESHAWN OKAFOR · UNREAD", "VESPER-7 · UNREAD"]);
  await expect.poll(() => [...heard]).toEqual([1, 1]);
  for (const x of [warden, moth, kai]) x.socket.close();
});
