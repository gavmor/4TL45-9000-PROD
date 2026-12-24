import { expect, test } from "@playwright/test";
import { enterRoom, seated, offsiteGuard } from "./console.js";
import { ROOMS, square, upload } from "./deck.js";

// ROL-08 · the Warden's command line in OPS's WARDEN DICE field (PRD #67), against the built server: suggestions from
// the room, Tab to complete; /reveal, /hide, /stress and /roll run at once; /dmg, /panic and /demand open their drawer
// filled in; crew commands wait for a session; a wrong word says which.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.33.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

type Sync = { state: { zones: { name: string; revealed: boolean }[]; characters: { name: string; status: string; stress: { current: number } }[] } };

test("ROL-08: the command line completes from the room, runs rolls, reveals and Stress, and opens damage, panic and demands filled in", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "COMMAND DECK");
  await seated(baseURL!, code, "MOTH", "DESHAWN OKAFOR");
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  expect(await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).toMatchObject({ ok: true });
  expect(await warden.emit("zone:save", { name: "CORRIDOR B1", polygon: square(ROOMS.corridor) })).toMatchObject({ ok: true });
  await page.goto(`/warden/room/${roomId}/ops`);
  const sync = async () => {
    const got = new Promise<Sync>((done) => warden.socket.on("state:full-sync", done));
    warden.socket.emit("state:resync", null, () => {});
    return (await got).state;
  };

  // / focuses the field (once OPS is up: its keys listen from then); a slash lists the commands; Tab completes.
  const field = page.getByRole("combobox", { name: "Dice formula" });
  await expect(field).toBeVisible();
  await page.keyboard.press("/");
  await expect(field).toBeFocused();
  await field.fill("/");
  const list = page.getByRole("listbox", { name: "Commands" });
  await expect(list.getByRole("option")).toHaveCount(7);
  await field.fill("/d");
  await expect(list.getByRole("option")).toHaveText([/^\/dmg/, /^\/demand/]);
  await field.press("ArrowDown");
  await expect(list.getByRole("option", { name: /^\/demand/ })).toHaveAttribute("aria-selected", "true");
  await field.press("Tab");
  await expect(field).toHaveValue("/demand ");

  // Before a session: zones and dice work, crew commands wait.
  await field.fill("/reveal ca");
  await expect(list.getByRole("option")).toHaveText([/^\/reveal cargo hold/]);
  await field.press("Tab");
  await field.press("Enter");
  await expect(field).toHaveValue("");
  await expect.poll(async () => (await sync()).zones.filter((z) => z.revealed).map((z) => z.name)).toEqual(["CARGO HOLD"]);
  await field.fill("/dmg okafor 7 gunshot");
  await field.press("Enter");
  await expect(page.getByRole("alert")).toContainText("START THE SESSION FIRST");
  await field.fill("/fly home");
  await field.press("Enter");
  await expect(page.getByRole("alert")).toContainText("UNKNOWN COMMAND /FLY");
  await field.fill("/dmg zed 3");
  await field.press("Enter");
  await expect(page.getByRole("alert")).toContainText("NOBODY IN PLAY CALLED ZED");

  expect(await warden.emit("session:start")).toEqual({ ok: true });
  // /dmg opens APPLY DAMAGE with its target, amount and type set.
  await field.fill("/dmg okafor 7 gunshot");
  await field.press("Enter");
  const damage = page.getByRole("dialog", { name: "APPLY DAMAGE" });
  await expect(damage.getByRole("button", { name: /DESHAWN OKAFOR/ })).toHaveAttribute("aria-pressed", "true");
  await expect(damage.getByLabel("DAMAGE", { exact: true })).toHaveValue("7");
  await expect(damage.getByRole("radio", { name: "GUNSHOT" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(damage).toBeHidden();

  // /panic all: everyone in play; /demand all fear: the fear save, everyone.
  await field.fill("/panic all");
  await field.press("Enter");
  const panic = page.getByRole("dialog", { name: "CALL A PANIC CHECK" });
  await expect(panic.getByRole("switch", { name: "EVERYONE IN PLAY" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await field.fill("/demand all fear");
  await field.press("Enter");
  const demand = page.getByRole("dialog", { name: "DEMAND A ROLL" });
  await expect(demand.getByRole("radio", { name: /FEAR/ })).toHaveAttribute("aria-checked", "true");
  await expect(demand.getByRole("switch", { name: "EVERYONE IN PLAY" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  // /stress runs at once; /hide too; /roll rolls in the open when asked.
  await field.fill("/stress okafor +2");
  await field.press("Enter");
  await expect.poll(async () => (await sync()).characters.find((c) => c.name === "DESHAWN OKAFOR")?.stress.current).toBe(4);
  // Everyone in play, as one intent (deep review R-019).
  const before = (await sync()).characters.filter((c) => c.status === "active").map((c) => [c.name, c.stress.current + 1]);
  await field.fill("/stress all +1");
  await field.press("Enter");
  await expect.poll(async () => (await sync()).characters.filter((c) => c.status === "active").map((c) => [c.name, c.stress.current])).toEqual(before);
  await field.fill("/hide cargo");
  await field.press("Enter");
  await expect.poll(async () => (await sync()).zones.filter((z) => z.revealed)).toEqual([]);
  await field.fill("/roll 2d10 open");
  await field.press("Enter");
  await expect(page.locator(".dice-roller__result")).toContainText("2d10");
  await expect(page.locator(".dice-roller__result")).toContainText("OPEN");
  warden.socket.close();
});
