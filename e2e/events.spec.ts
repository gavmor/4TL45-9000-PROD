import { expect, test } from "@playwright/test";
import { connect, enterRoom, offsiteGuard } from "./console.js";
import { ROOMS, square, upload } from "./deck.js";

// W-07 · EVENTS against the built server: BROADCAST (ATM-01), its presets, the composer and the live preview.

let n = 0;
test.beforeEach(async ({ page, context, baseURL }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": `10.0.25.${++n}` });
  offsiteGuard(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
});

type Fired = { templateKey: string; headline: string; subline: string; mode: string; severity: string; soundId: string | null; target: unknown };
const firedOn = (socket: ReturnType<typeof connect>["socket"]) => {
  const got: Fired[] = [];
  socket.on("room:event", (e: { fact: { t: string; event?: Fired } }) => e.fact.t === "event:fired" && got.push(e.fact.event!));
  return got;
};

test("W-07: a preset fills the composer and the preview; Enter sends nothing; a ticker goes to chosen crew only", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "BROADCASTS");
  const toWarden = firedOn(warden.socket);
  const [alpha, bravo] = [connect(baseURL!), connect(baseURL!)];
  const [toAlpha, toBravo] = [firedOn(alpha.socket), firedOn(bravo.socket)];
  expect(await alpha.emit("room:join", { as: "player", code, displayName: "ALPHA" })).toEqual({ ok: true });
  expect(await bravo.emit("room:join", { as: "player", code, displayName: "BRAVO" })).toEqual({ ok: true });

  // 5 opens EVENTS from the rail; nothing to send yet.
  await page.keyboard.press("5");
  await expect(page).toHaveURL(new RegExp(`/warden/room/${roomId}/events$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/EVENTS \+ AUDIO/);
  const send = page.getByRole("button", { name: "BROADCAST NOW" });
  const note = page.locator(".event-composer__foot-note");
  const screen = page.locator(".phone-preview__screen");
  await expect(send).toBeDisabled();
  await expect(note).toHaveText("PICK A PRESET OR WRITE A HEADLINE");
  await expect(screen).toHaveText("The event appears here exactly as each phone will show it.");

  // A preset fills every field, and the preview draws the phones' own takeover.
  const hull = page.getByRole("button", { name: "HULL BREACH" });
  await hull.click();
  await expect(hull).toHaveAttribute("aria-pressed", "true");
  const headline = page.getByLabel("HEADLINE · ≤ 40");
  await expect(headline).toHaveValue("HULL BREACH");
  await expect(page.getByLabel("SUBLINE · ≤ 60")).toHaveValue("Seal the affected section");
  await expect(page.getByLabel("SOUND")).toHaveValue("klaxon");
  await expect(page.getByRole("button", { name: "DANGER" })).toHaveAttribute("aria-pressed", "true");
  await expect(screen.locator(".takeover.takeover--danger .takeover__headline")).toHaveText("HULL BREACH");
  await expect(screen.locator(".takeover__subline")).toHaveText("Seal the affected section");
  await expect(note).toHaveText("REACHES 2 CREW AT ONCE");
  await expect(send).toBeEnabled();
  await expect(send).not.toBeFocused();

  // Enter in a field never broadcasts (the one event the Warden's socket gets below is the click's).
  await headline.fill("MAIN POWER OFFLINE");
  await headline.press("Enter");
  await expect(page.getByLabel("HEADLINE · ≤ 40")).toHaveValue("MAIN POWER OFFLINE");

  // A ticker, to BRAVO alone: EVERYONE off leaves nobody chosen until a box is checked.
  await page.getByRole("button", { name: "TICKER" }).click();
  await expect(screen.locator(".ticker.ticker--danger .ticker__headline")).toHaveText("MAIN POWER OFFLINE");
  await expect(screen.locator(".takeover")).toHaveCount(0);
  await page.getByRole("switch", { name: "Everyone in play" }).click();
  await expect(send).toBeDisabled();
  await expect(note).toHaveText("CHOOSE WHO RECEIVES IT");
  await page.getByRole("checkbox", { name: "BRAVO" }).check();
  await expect(note).toHaveText("REACHES 1 CREW MEMBER");
  await send.click();
  await expect(note).toHaveText(/^BROADCAST AT \d\d:\d\d$/);

  await expect.poll(() => toBravo.length).toBe(1);
  expect(toBravo[0]).toMatchObject({ templateKey: "hull-breach", headline: "MAIN POWER OFFLINE", mode: "ticker", severity: "danger", soundId: "klaxon", target: [bravo.seen.seatId] });
  // The Warden's socket has every event in order: had Enter sent one, it would be here before the ticker.
  await expect.poll(() => toWarden.some((e) => e.mode === "ticker")).toBe(true);
  expect(toWarden).toHaveLength(1);
  expect(toAlpha).toEqual([]);

  // CLEAR empties the composer and puts EVERYONE back.
  await page.getByRole("button", { name: "CLEAR" }).click();
  await expect(headline).toHaveValue("");
  await expect(hull).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("switch", { name: "Everyone in play" })).toHaveAttribute("aria-checked", "true");
  await expect(screen).toHaveText("The event appears here exactly as each phone will show it.");
});

type Timed = { t: string; timer?: { label: string; durationMs: number; visibility: string }; state?: string; remainingMs?: number };

test("W-07 TIMERS: start, pause, shift, stop; a Warden-only countdown never reaches a player; a reload keeps the clock", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "COUNTDOWNS");
  const player = connect(baseURL!);
  const heard: Timed[] = [];
  player.socket.on("room:event", (e: { fact: Timed }) => e.fact.t.startsWith("timer:") && heard.push(e.fact));
  expect(await player.emit("room:join", { as: "player", code, displayName: "ALPHA" })).toEqual({ ok: true });

  await page.goto(`/warden/room/${roomId}/events`);
  await page.getByRole("tab", { name: "TIMERS" }).click();
  await expect(page.getByText("No countdowns running. Start one with NEW TIMER.")).toBeVisible();
  const form = page.getByRole("form", { name: "NEW TIMER" });
  const start = form.getByRole("button", { name: "START TIMER" });
  const label = form.getByLabel("LABEL · ≤ 40");
  const duration = form.getByLabel("DURATION · MM:SS");

  // MM:SS only, 00:01 to 99:59; a label is needed.
  await expect(duration).toHaveValue("05:00");
  await start.click();
  await expect(form.getByText("A COUNTDOWN NEEDS A LABEL")).toBeVisible();
  await expect(label).toBeFocused();
  await label.fill("REACTOR SCRAM");
  await duration.fill("1:75");
  await expect(form.getByText("MM:SS, from 00:01 to 99:59")).toBeVisible();
  await duration.fill("10:00");
  await start.click();
  const scram = page.locator(".timer").filter({ hasText: "REACTOR SCRAM" });
  await expect(scram).toContainText("RUNNING");
  await expect(scram).toContainText("EVERYONE SEES IT");
  await expect(scram).toContainText("OF 10:00");
  await expect(scram.getByRole("timer")).toHaveText(/^(10:00|09:5\d)$/);
  await expect(label).toHaveValue("");
  await expect.poll(() => heard.find((f) => f.t === "timer:started")?.timer).toMatchObject({ label: "REACTOR SCRAM", durationMs: 600_000, visibility: "all" });

  // Warden only: on the console, never on the player's wire nor in a newcomer's sync.
  await label.fill("O2 SCRUBBER CYCLE");
  await duration.fill("15:00");
  await form.getByRole("button", { name: "WARDEN ONLY" }).click();
  await start.click();
  await expect(page.locator(".timer").filter({ hasText: "O2 SCRUBBER CYCLE" })).toContainText("WARDEN ONLY");
  const late = connect(baseURL!);
  const sync = new Promise<{ state: { timers: { label: string }[] } }>((done) => late.socket.on("state:full-sync", done));
  expect(await late.emit("room:join", { as: "player", code, displayName: "LATE" })).toEqual({ ok: true });
  expect((await sync).state.timers.map((x) => x.label)).toEqual(["REACTOR SCRAM"]);

  // PAUSE holds the clock; −1:00 takes a minute off what is left; RESUME runs it again.
  await scram.getByRole("button", { name: "PAUSE" }).click();
  await expect(scram).toContainText("PAUSED");
  const held = (await scram.getByRole("timer").textContent())!;
  const [m, s] = held.split(":").map(Number) as [number, number];
  await scram.getByRole("button", { name: "One minute less on REACTOR SCRAM" }).click();
  await expect(scram.getByRole("timer")).toHaveText(`${String(m - 1).padStart(2, "0")}:${String(s).padStart(2, "0")}`);
  await scram.getByRole("button", { name: "RESUME" }).click();
  await expect(scram).toContainText("RUNNING");

  // Under a minute it turns amber.
  await label.fill("DOCKING WINDOW");
  await duration.fill("00:30");
  await form.getByRole("button", { name: "EVERYONE", exact: true }).click();
  await start.click();
  const dock = page.locator(".timer").filter({ hasText: "DOCKING WINDOW" });
  await expect(dock).toHaveClass(/timer--low/);
  await expect(dock).toContainText("UNDER 1:00");

  // The clock is the server's: a reload finds it still running down, not started over.
  await page.reload();
  await page.getByRole("tab", { name: "TIMERS" }).click();
  await expect(dock.getByRole("timer")).toHaveText(/^00:[0-2]\d$/);

  // STOP takes it off every screen; the player hears the whole story of the public ones only.
  await scram.getByRole("button", { name: "STOP" }).click();
  await expect(scram).toHaveCount(0);
  await expect.poll(() => heard.filter((f) => f.t === "timer:stopped").length).toBe(1);
  expect(heard.filter((f) => f.t === "timer:started").map((f) => f.timer!.label)).toEqual(["REACTOR SCRAM", "DOCKING WINDOW"]);

  // Twenty is the most a room runs.
  for (let i = 0; i < 18; i++) expect(await warden.emit("timer:start", { label: `T${i}`, durationMs: 60_000, visibility: "warden" })).toMatchObject({ ok: true });
  await label.fill("ONE MORE");
  await start.click();
  await expect(form.getByText("20 COUNTDOWNS IS THE MOST A ROOM RUNS · STOP ONE FIRST")).toBeVisible();
});

type Landed = { t: string; zoneId?: string | null; env?: Record<string, unknown> };
const landedOn = (socket: ReturnType<typeof connect>["socket"]) => {
  const got: Landed[] = [];
  socket.on("room:event", (e: { fact: Landed }) => /^(env:set|event:fired)$/.test(e.fact.t) && got.push(e.fact));
  return got;
};

test("W-07: a preset's readings go out with its broadcast, in the zone picked or the ship's; unchecked or with no zone, none do", async ({ page, context, baseURL }) => {
  const { warden, code, roomId } = await enterRoom(page, context, baseURL!, "PRESET READINGS");
  const toWarden = landedOn(warden.socket);
  const player = connect(baseURL!);
  const toPlayer = landedOn(player.socket);
  expect(await player.emit("room:join", { as: "player", code, displayName: "ALPHA" })).toEqual({ ok: true });
  await page.goto(`/warden/room/${roomId}/map`);
  await upload(page);
  const cargo = (await warden.emit("zone:save", { name: "CARGO HOLD", polygon: square(ROOMS.cargo) })).id!;
  expect(await warden.emit("zones:reveal", { zoneIds: [cargo], revealed: true })).toMatchObject({ ok: true });
  await page.goto(`/warden/room/${roomId}/events`);
  const send = page.getByRole("button", { name: "BROADCAST NOW" });
  const row = page.locator(".preset-env");
  const sent = (n: number) => expect.poll(() => toWarden.filter((f) => f.t === "event:fired").length).toBe(n);

  // A preset that sets nothing has no row.
  await page.getByRole("button", { name: "ALARM", exact: true }).click();
  await expect(page.getByLabel("HEADLINE · ≤ 40")).toHaveValue("ALARM");
  await expect(row).toHaveCount(0);

  // A zone preset: its readings in the row, applied once a zone is picked.
  await page.getByRole("button", { name: "HULL BREACH" }).click();
  await expect(row).toContainText("THIS PRESET ALSO SETS");
  await expect(row).toContainText("ATMOSPHERE VACUUM · PRESSURE 0 KPA");
  await expect(row.getByRole("checkbox", { name: "APPLY WITH THE BROADCAST" })).toBeChecked();
  await send.click();
  await sent(1);
  expect(toWarden.map((f) => f.t)).toEqual(["event:fired"]);
  await row.getByRole("combobox", { name: "Zone the preset sets" }).selectOption({ label: "CARGO HOLD" });
  await send.click();
  await sent(2);
  expect(toWarden.slice(1).map((f) => f.t)).toEqual(["env:set", "event:fired"]);
  expect(toWarden[1]).toMatchObject({ zoneId: cargo, env: { atmosphere: "vacuum", pressureKpa: 0 } });
  // The zone is revealed, so its players read it too, before the event.
  await expect.poll(() => toPlayer.map((f) => f.t)).toEqual(["event:fired", "env:set", "event:fired"]);

  // A ship-wide preset: GLOBAL; unchecked, the event goes alone.
  await page.getByRole("button", { name: "POWER LOSS" }).click();
  await expect(row).toContainText("GLOBAL · POWER RESERVE · LIGHTS EMERGENCY");
  await expect(row.getByRole("combobox")).toHaveCount(0);
  await row.getByRole("checkbox", { name: "APPLY WITH THE BROADCAST" }).uncheck();
  await send.click();
  await sent(3);
  expect(toWarden.at(-2)?.t).toBe("event:fired");
  await row.getByRole("checkbox", { name: "APPLY WITH THE BROADCAST" }).check();
  await send.click();
  await sent(4);
  expect(toWarden.slice(-2)).toMatchObject([{ t: "env:set", zoneId: null, env: { power: "reserve", lights: "emergency" } }, { t: "event:fired" }]);

  // CLEAR drops the row with the preset.
  await page.getByRole("button", { name: "CLEAR" }).click();
  await expect(row).toHaveCount(0);
  for (const x of [warden, player]) x.socket.close();
});
