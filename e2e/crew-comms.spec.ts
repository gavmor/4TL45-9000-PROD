import { expect, test } from "@playwright/test";
import { enterRoom, seated, offsiteGuard, saveSeat } from "./console.js";

// C-03-comms · COMMS (F3) against the built server (COM-01…04): the private line to the Warden alone, then a channel
// tab ahead of it, unread counts on the tabs and on F3, a message each way, a closed channel readable with no composer,
// and the counts kept across a reload.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.55.${++n}` });
  offsiteGuard(page, baseURL!);
});

type Heard = { t: string; message?: { body: string; toSeatId: string | null; channelId: string | null } };
test("C-03-comms: the private line, a channel's tab and unread counts, a message each way, closed, kept on a reload", async ({ page, context, baseURL, browser }) => {
  const { warden, code } = await enterRoom(page, context, baseURL!, "CREW COMMS");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const kai = await seated(baseURL!, code, "KAI", "VESPER-7", "android");
  const heard = { warden: [] as Heard[], kai: [] as Heard[] };
  warden.socket.on("room:event", (e: { fact: Heard }) => heard.warden.push(e.fact));
  kai.socket.on("room:event", (e: { fact: Heard }) => heard.kai.push(e.fact));

  const phone = await browser.newContext({ baseURL, locale: "en-US", viewport: { width: 390, height: 844 }, extraHTTPHeaders: { "x-forwarded-for": `10.0.55.${100 + n}` } });
  const crew = await phone.newPage();
  offsiteGuard(crew, baseURL!);
  await crew.goto("/join");
  await saveSeat(crew, { code, resumeToken: moth.seen.resumeToken, callsign: "MOTH", roomName: "CREW COMMS" });
  await crew.goto("/crew");
  await expect(crew.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  const f3 = crew.getByRole("button", { name: /F3/ });
  const program = crew.locator("#program-comms");
  const tabs = program.locator(".chan-tab");

  // No channel: only the line to the Warden. A private message while CREW is in front counts on F3, read once shown.
  expect(await warden.emit("comms:message", { toSeatId: moth.seen.seatId, body: "The sample case is warm." })).toMatchObject({ ok: true });
  await expect(f3.locator(".badge")).toHaveText("1");
  await f3.click();
  await expect(tabs).toHaveText(["PRIVATE · WARDEN", "INBOX"]);
  await expect(program.getByText("You aren't in any channel.")).toBeVisible();
  await expect(program.locator(".msg--private .msg__body")).toHaveText(["The sample case is warm."]);
  await expect(program.locator(".msg__from--warden")).toHaveText("WARDEN");
  await expect(f3.locator(".badge")).toHaveCount(0);

  // The reply reaches the Warden's seat, never another player.
  await program.getByLabel("Message").fill("Can I check it quietly?");
  await program.getByRole("button", { name: "SEND" }).click();
  await expect(program.locator(".msg__body")).toHaveText(["The sample case is warm.", "Can I check it quietly?"]);
  await expect.poll(() => heard.warden.some((f) => f.message?.body === "Can I check it quietly?" && f.message.channelId === null)).toBe(true);
  expect(heard.kai.some((f) => f.message?.body.includes("quietly"))).toBe(false);

  // A channel opens ahead of the line; VESPER-7 writes in it and its tab counts one until it is opened.
  const engineering = (await warden.emit("comms:channel-open", { name: "ENGINEERING", memberIds: [moth.seen.seatId, kai.seen.seatId] })).id!;
  await expect(tabs).toHaveText(["ENGINEERING", "PRIVATE · WARDEN", "INBOX"]);
  expect(await kai.emit("comms:message", { channelId: engineering, body: "Coolant flow is off." })).toMatchObject({ ok: true });
  await expect(tabs.first().locator(".badge")).toHaveText("1");
  await expect(f3.locator(".badge")).toHaveText("1");
  await tabs.first().click();
  await expect(tabs.first()).toHaveAttribute("aria-current", "true");
  await expect(program.locator(".msg__from")).toHaveText(["VESPER-7"]);
  await expect(tabs.first().locator(".badge")).toHaveCount(0);
  await expect(program.locator(".composer .tag")).toHaveText("ENGINEERING");
  await program.getByLabel("Message").fill("On my way.");
  await program.getByRole("button", { name: "SEND" }).click();
  await expect.poll(() => heard.kai.some((f) => f.message?.body === "On my way.")).toBe(true);

  // Closed: last, dashed, readable, with no composer.
  expect(await warden.emit("comms:channel-close", { channelId: engineering })).toMatchObject({ ok: true });
  await expect(tabs).toHaveText(["PRIVATE · WARDEN", "INBOX", "ENGINEERING"]);
  await expect(tabs.last()).toHaveClass(/chan-tab--closed/);
  await tabs.last().click();
  await expect(program.locator(".closed-note")).toContainText("nobody can post in it");
  await expect(program.getByLabel("Message")).toHaveCount(0);
  await expect(program.locator(".msg__body")).toHaveText(["Coolant flow is off.", "On my way."]);

  // What was read stays read after a reload.
  await crew.reload();
  await expect(crew.locator(".crew-id__name")).toHaveText("DESHAWN OKAFOR");
  await expect(f3).toBeVisible();
  await expect(f3.locator(".badge")).toHaveCount(0);
  await phone.close();
});
