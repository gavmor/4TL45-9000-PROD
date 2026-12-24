import { expect, test, type Browser } from "@playwright/test";
import { enterRoom, seated, offsiteGuard, phoneFor } from "./console.js";

// M5's exit test (PRD §12.1, COM-01…03) on real browsers against the built server: scoped delivery. A channel's
// messages reach its members only, a private line its player and the Warden only; checked on every socket frame a
// phone receives, live, through a dropped link's resync and after a reload. The environment fog test is ATM-04's
// (atmosphere-intents.test.ts, e2e/environment.spec.ts).

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.37.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

type Seated = Awaited<ReturnType<typeof seated>>;
/** A phone on COMMS for a seated player, recording every socket frame it receives; its link can be cut. */
async function commsPhone(browser: Browser, baseURL: string, code: string, p: Seated, callsign: string, ip: string) {
  const { page, wire, link: cut, close } = await phoneFor(browser, baseURL, code, p, callsign, ip, { program: /F3/, cuttable: true });
  const link = cut!;
  const program = page.locator("#program-comms");
  /** The tab's messages, once it is opened. */
  const read = async (tab: string) => {
    await program.locator(".chan-tab").filter({ hasText: new RegExp(`^${tab}`) }).click();
    return program.locator(".msg__body");
  };
  /** Nothing this phone must never hold has reached it, by any frame; what it does hold did come by one (so the record works). */
  const never = async (secrets: string[], own: string) => {
    await expect.poll(() => wire.some((f) => f.includes(own)), { message: `${callsign}'s frames hold "${own}"` }).toBe(true);
    for (const s of secrets) expect(wire.filter((f) => f.includes(s)), `${callsign} got "${s}"`).toEqual([]);
  };
  return { page, program, tabs: program.locator(".chan-tab"), read, never, link, close };
}
/** The tabs by name, whatever unread badge follows. */
const named = (...names: string[]) => names.map((x) => new RegExp(`^${x}\\d*$`));

test("M5 exit (COM-01/02): a channel reaches its members only, a private line its player and the Warden only: live, after a dropped link and a reload", async ({ page, context, baseURL, browser }) => {
  test.setTimeout(90_000);
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "SCOPED WIRE");
  const moth = await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  const kai = await seated(baseURL!, code, "KAI", "LENA IBARRA");
  const dray = await seated(baseURL!, code, "DRAY", "TOMÁS BRANDT", "teamster");
  const engineering = (await warden.emit("comms:channel-open", { name: "ENGINEERING", memberIds: [moth.seen.seatId, kai.seen.seatId] })).id!;
  const medical = (await warden.emit("comms:channel-open", { name: "MEDICAL", memberIds: [kai.seen.seatId, dray.seen.seatId] })).id!;
  const mothPhone = await commsPhone(browser, baseURL!, code, moth, "MOTH", "10.0.37.201");
  const kaiPhone = await commsPhone(browser, baseURL!, code, kai, "KAI", "10.0.37.202");
  const say = async (who: typeof warden, payload: object) => expect(await who.emit("comms:message", payload)).toMatchObject({ ok: true });

  // Live: one message each way. The Warden writes in ENGINEERING and to two players; DRAY writes in MEDICAL and to the Warden.
  await say(warden, { channelId: engineering, body: "ENG-ALL-1" });
  await say(dray, { channelId: medical, body: "MEDBAY-ONLY-7" });
  await say(warden, { toSeatId: moth.seen.seatId, body: "MOTH-PRIVATE-2" });
  await say(warden, { toSeatId: kai.seen.seatId, body: "KAI-PRIVATE-5" });
  await say(dray, { toSeatId: "warden", body: "DRAY-PRIVATE-3" });
  // Each phone first shows what is its own; then nothing else has reached it.
  await expect(mothPhone.tabs).toHaveText(named("ENGINEERING", "PRIVATE · WARDEN", "INBOX"));
  await expect(await mothPhone.read("ENGINEERING")).toHaveText(["ENG-ALL-1"]);
  await expect(await mothPhone.read("PRIVATE")).toHaveText(["MOTH-PRIVATE-2"]);
  await expect(kaiPhone.tabs).toHaveText(named("ENGINEERING", "MEDICAL", "PRIVATE · WARDEN", "INBOX"));
  await expect(await kaiPhone.read("MEDICAL")).toHaveText(["MEDBAY-ONLY-7"]);
  await expect(await kaiPhone.read("PRIVATE")).toHaveText(["KAI-PRIVATE-5"]);
  await mothPhone.never(["MEDICAL", "MEDBAY-ONLY-7", "KAI-PRIVATE-5", "DRAY-PRIVATE-3"], "MOTH-PRIVATE-2");
  await kaiPhone.never(["MOTH-PRIVATE-2", "DRAY-PRIVATE-3"], "MEDBAY-ONLY-7");

  // The Warden's COMMS has all of it.
  await page.goto(`/warden/room/${roomId}/comms`);
  const traffic = page.getByRole("region", { name: "Traffic" });
  for (const [tab, body] of [["MEDICAL", "MEDBAY-ONLY-7"], ["TOMÁS BRANDT", "DRAY-PRIVATE-3"], ["DESHAWN OKAFOR", "MOTH-PRIVATE-2"]] as const) {
    await page.locator(".channel").filter({ hasText: tab }).first().click();
    await expect(traffic.locator(".msg__body")).toContainText([body]);
  }

  // MOTH's link drops; the table talks meanwhile; the rejoin's sync brings MOTH's own and nothing else.
  await mothPhone.link.ready();
  mothPhone.link.cut();
  await expect(mothPhone.page.getByRole("alertdialog", { name: "NO CARRIER" })).toBeVisible();
  await say(warden, { channelId: engineering, body: "ENG-DROP-4" });
  await say(dray, { channelId: medical, body: "MEDBAY-DROP-8" });
  await say(warden, { toSeatId: kai.seen.seatId, body: "KAI-DROP-9" });
  await say(warden, { toSeatId: moth.seen.seatId, body: "MOTH-DROP-6" });
  mothPhone.link.restore();
  await expect(mothPhone.page.getByRole("alertdialog", { name: "NO CARRIER" })).toBeHidden({ timeout: 20_000 });
  await expect(await mothPhone.read("ENGINEERING")).toHaveText(["ENG-ALL-1", "ENG-DROP-4"]);
  await expect(await mothPhone.read("PRIVATE")).toHaveText(["MOTH-PRIVATE-2", "MOTH-DROP-6"]);
  await expect(await kaiPhone.read("PRIVATE")).toHaveText(["KAI-PRIVATE-5", "KAI-DROP-9"]);
  await mothPhone.never(["MEDICAL", "MEDBAY-ONLY-7", "MEDBAY-DROP-8", "KAI-PRIVATE-5", "KAI-DROP-9", "DRAY-PRIVATE-3"], "MOTH-DROP-6");

  // A reload: a full sync, the same.
  await mothPhone.page.reload();
  await mothPhone.page.getByRole("button", { name: /F3/ }).click();
  await expect(mothPhone.tabs).toHaveText(named("ENGINEERING", "PRIVATE · WARDEN", "INBOX"));
  await expect(await mothPhone.read("ENGINEERING")).toHaveText(["ENG-ALL-1", "ENG-DROP-4"]);
  await mothPhone.never(["MEDICAL", "MEDBAY-ONLY-7", "MEDBAY-DROP-8", "KAI-PRIVATE-5", "KAI-DROP-9", "DRAY-PRIVATE-3"], "ENG-DROP-4");
  await kaiPhone.never(["MOTH-PRIVATE-2", "MOTH-DROP-6", "DRAY-PRIVATE-3"], "KAI-DROP-9");

  for (const x of [warden, moth, kai, dray]) x.socket.close();
  await mothPhone.close();
  await kaiPhone.close();
});
