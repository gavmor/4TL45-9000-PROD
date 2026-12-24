import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { enterRoom, seated, offsiteGuard } from "./console.js";

// W-06 · COMMS against the built server (COM-01…05): channels opened, re-membered and closed from their panels, a
// private line in amber, unread counts, EXPORT; and each player hearing only their own (M5's scoped delivery, in the
// browser).

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.32.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

type Heard = { t: string; message?: { body: string }; channel?: { name: string; open: boolean } };
test("W-06: open a channel, write, read the unread, answer a private line, change members, close it, export", async ({ page, context, baseURL }) => {
  const { code, roomId } = await enterRoom(page, context, baseURL!, "CHATTER");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const kai = await seated(baseURL!, code, "KAI", "VESPER-7", "android");
  const heard = { moth: [] as Heard[], kai: [] as Heard[] };
  moth.socket.on("room:event", (e: { fact: Heard }) => heard.moth.push(e.fact));
  kai.socket.on("room:event", (e: { fact: Heard }) => heard.kai.push(e.fact));
  const sync = new Promise<{ state: { seats: { id: string; role: string }[] } }>((done) => moth.socket.on("state:full-sync", done));
  await moth.emit("state:resync");
  const wardenSeat = (await sync).state.seats.find((s) => s.role === "warden")!.id;

  // 4 opens COMMS: no channel yet, a private line per player.
  await page.goto(`/warden/room/${roomId}/ops`);
  await expect(page.locator(".sysbar__value--code")).not.toBeEmpty();
  await page.keyboard.press("4");
  await expect(page).toHaveURL(new RegExp(`/warden/room/${roomId}/comms$`));
  await expect(page.getByText("NO CHANNELS YET")).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Channels and private lines" });
  await expect(nav.locator(".channel--private .channel__name > span:first-child")).toHaveText(["DESHAWN OKAFOR", "VESPER-7"]);

  // OPEN CHANNEL: ENGINEERING with VESPER-7; it opens on its view.
  await page.getByRole("button", { name: "OPEN CHANNEL" }).click();
  const drawer = page.getByRole("dialog", { name: "OPEN CHANNEL" });
  await drawer.getByLabel("NAME").fill("ENGINEERING");
  await drawer.getByRole("checkbox", { name: /VESPER-7/ }).check();
  await page.keyboard.press("Control+Enter");
  await expect(drawer).toHaveCount(0);
  const traffic = page.getByRole("region", { name: "Traffic" });
  await expect(traffic.locator(".cpanel__title")).toHaveText("ENGINEERING");

  // Written with Ctrl ↵: VESPER-7 hears it, DESHAWN OKAFOR never.
  const text = page.getByLabel("Message");
  await text.fill("Coolant is low.");
  await text.press("Control+Enter");
  await expect(traffic.locator(".msg__body")).toHaveText(["Coolant is low."]);
  await expect.poll(() => heard.kai.some((f) => f.message?.body === "Coolant is low.")).toBe(true);

  // A reply while the Warden reads ALL TRAFFIC: ENGINEERING counts one unread until it is opened.
  await nav.getByRole("button", { name: /ALL TRAFFIC/ }).click();
  await expect.poll(() => heard.kai.some((f) => f.t === "channel:upserted")).toBe(true);
  const channelId = (heard.kai.find((f) => f.t === "channel:upserted") as unknown as { channel: { id: string } }).channel.id;
  expect(await kai.emit("comms:message", { channelId, body: "On it." })).toMatchObject({ ok: true });
  const engineering = nav.getByRole("button", { name: /ENGINEERING/ });
  await expect(engineering.locator(".badge")).toHaveText("1");
  await engineering.click();
  await expect(engineering.locator(".badge")).toHaveCount(0);

  // A private line: DESHAWN OKAFOR writes to the Warden; the console answers in amber, and only he hears it.
  expect(await moth.emit("comms:message", { toSeatId: wardenSeat, body: "Can I lie about this?" })).toMatchObject({ ok: true });
  const line = nav.getByRole("button", { name: /DESHAWN OKAFOR/ });
  await expect(line.locator(".badge--private")).toHaveText("1");
  await line.click();
  await expect(traffic).toHaveClass(/traffic--private/);
  await expect(traffic.locator(".cpanel__title")).toHaveText("PRIVATE · DESHAWN OKAFOR");
  await expect(traffic.locator(".msg--private .msg__to")).toHaveText("→ WARDEN");
  await text.fill("Yes. Roll Intellect.");
  await traffic.getByRole("button", { name: "SEND" }).click();
  await expect.poll(() => heard.moth.some((f) => f.message?.body === "Yes. Roll Intellect.")).toBe(true);
  expect(heard.kai.some((f) => f.message?.body?.includes("Roll Intellect") || f.message?.body?.includes("lie about"))).toBe(false);
  expect(heard.moth.some((f) => f.message?.body === "Coolant is low." || f.channel?.name === "ENGINEERING")).toBe(false);

  // MEMBERS: DESHAWN OKAFOR joins, and reads the channel's past.
  await engineering.click();
  await traffic.getByRole("button", { name: "MEMBERS" }).click();
  const members = page.getByRole("dialog", { name: "MEMBERS · ENGINEERING" });
  await expect(members).toContainText("TAKES EFFECT AT ONCE");
  await members.getByRole("checkbox", { name: /DESHAWN OKAFOR/ }).check();
  await members.getByRole("button", { name: "SAVE MEMBERS" }).click();
  await expect.poll(() => heard.moth.some((f) => f.channel?.name === "ENGINEERING")).toBe(true);
  await expect(traffic.locator(".channel__meta").first()).toContainText("OKAFOR");

  // CLOSE asks first; closed, it stays readable and takes no more messages.
  await traffic.getByRole("button", { name: "CLOSE", exact: true }).click();
  const confirm = page.getByRole("alertdialog", { name: "CLOSE ENGINEERING?" });
  await expect(confirm).toContainText("VESPER-7 and OKAFOR can still read it.");
  await confirm.getByRole("button", { name: "CLOSE CHANNEL" }).click();
  await expect(engineering).toContainText("CLOSED · STILL READABLE");
  await expect(traffic.getByText("This channel is closed")).toBeVisible();
  await expect(page.getByLabel("Message")).toHaveCount(0);
  expect(await kai.emit("comms:message", { channelId, body: "Hello?" })).toEqual({ ok: false, code: "CHANNEL_CLOSED" });

  // EXPORT: the view as plain text.
  const download = page.waitForEvent("download");
  await traffic.getByRole("button", { name: "EXPORT" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`comms-${code}.txt`);
  const body = readFileSync((await file.path())!, "utf8");
  expect(body).toContain("[#ENGINEERING] WARDEN: Coolant is low.");
  expect(body).toContain("[#ENGINEERING] VESPER-7: On it.");
});

test("W-dock COMMS: unread rows, the last traffic, a quick reply to whoever wrote last, a row opening W-06 there", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "DOCK CHATTER");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const kai = await seated(baseURL!, code, "KAI", "VESPER-7", "android");
  const heard: Heard[] = [];
  moth.socket.on("room:event", (e: { fact: Heard }) => heard.push(e.fact));
  const sync = new Promise<{ state: { seats: { id: string; role: string }[] } }>((done) => moth.socket.on("state:full-sync", done));
  await moth.emit("state:resync");
  const wardenSeat = (await sync).state.seats.find((s) => s.role === "warden")!.id;

  // COMMS is the dock's first tab: nothing yet, OPEN COMMS.
  await page.goto(`/warden/room/${roomId}/ops`);
  const dock = page.getByRole("complementary", { name: "Dock" });
  const tab = dock.getByRole("tab", { name: /COMMS/ });
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(dock.getByText("No messages here yet.")).toBeVisible();
  await expect(dock.getByRole("link", { name: /OPEN COMMS/ })).toHaveAttribute("href", `/warden/room/${roomId}/comms`);

  // A private line: its row and the tab count it; the quick reply answers it and only he hears.
  expect(await moth.emit("comms:message", { toSeatId: wardenSeat, body: "Can I lie about this?" })).toMatchObject({ ok: true });
  await expect(tab.locator(".badge")).toHaveText("1");
  await expect(dock.locator(".dock-channels .channel--private")).toContainText("DESHAWN OKAFOR");
  await expect(dock.locator(".dock-msgs .msg--private .tag--private")).toHaveText("PRIVATE");
  await expect(dock.locator(".dock-composer .tag")).toHaveText("PRIVATE · DESHAWN OKAFOR");
  await dock.getByLabel("Quick reply").fill("Yes. Roll Intellect.");
  await dock.getByRole("button", { name: "SEND" }).click();
  await expect.poll(() => heard.some((f) => f.message?.body === "Yes. Roll Intellect.")).toBe(true);
  await expect(dock.locator(".dock-msgs .msg__body")).toHaveText(["Can I lie about this?", "Yes. Roll Intellect."]);

  // A channel's message: the quick reply turns to it; its row opens W-06 on it, which reads it in the dock too.
  const channelId = (await warden.emit("comms:channel-open", { name: "ENGINEERING", memberIds: [kai.seen.seatId] })).id!;
  expect(await kai.emit("comms:message", { channelId, body: "Coolant is low." })).toMatchObject({ ok: true });
  await expect(tab.locator(".badge")).toHaveText("2");
  await expect(dock.locator(".dock-composer .tag")).toHaveText("ENGINEERING");
  await dock.locator(".dock-channels .channel").filter({ hasText: "ENGINEERING" }).click();
  await expect(page).toHaveURL(new RegExp(`/warden/room/${roomId}/comms\\?channel=${channelId}$`));
  await expect(page.getByRole("region", { name: "Traffic" }).locator(".cpanel__title")).toHaveText("ENGINEERING");
  await expect(tab.locator(".badge")).toHaveText("1");
  await expect(dock.locator(".dock-channels .channel")).toHaveText([/DESHAWN OKAFOR/]);
});
