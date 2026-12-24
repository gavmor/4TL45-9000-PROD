import { createRequire } from "node:module";
import { join } from "node:path";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

// The console specs' table: the Warden in the browser, the crew and a second Warden socket on plain socket.io-clients
// (the server's test dependency; Playwright runs specs as CommonJS, so __dirname is there).
export type Ack = { ok: boolean; code?: string; id?: string };
type Socket = { on(name: string, fn: (e: never) => void): void; emit(name: string, payload: unknown, ack: (a: Ack) => void): void; close(): void };
const { io } = createRequire(join(__dirname, "../apps/server/package.json"))("socket.io-client") as { io: (url: string, opts: object) => Socket };

/** A crew seat saved in this browser, as the join page leaves it (`crew/seat.ts`). */
export const saveSeat = (page: Page, s: { code: string; resumeToken: string | null; callsign: string; roomName?: string }) =>
  page.evaluate((seat) => localStorage.setItem("atl45.seat", JSON.stringify(seat)), { roomName: "", name: "", lastSeen: Date.now(), ...s });

/** No request leaves the instance (NFR-06): one to another origin fails the test. Data and blob URLs are the page's own. */
export function offsiteGuard(page: Page, baseURL: string) {
  const home = new URL(baseURL).origin;
  page.on("request", (req) => {
    if (!/^(data|blob):/.test(req.url()) && new URL(req.url()).origin !== home) throw new Error(`offsite request: ${req.url()}`);
  });
}

/** A sheet change the table heard. */
export interface Patched { characterId: string; patch: Record<string, unknown> }
/** A logged roll, as far as the tests read it. */
export interface Roll { id: string; dice: number[]; kept: number | null; target: number | null; total: number; outcome: string | null; stress?: number | null }

export function connect(baseURL: string, cookie?: string) {
  const socket = io(baseURL, { transports: ["websocket"], forceNew: true, ...(cookie ? { extraHeaders: { cookie } } : {}) });
  const seen = { characters: [] as string[], demands: [] as string[], locked: false, resumeToken: null as string | null, seatId: null as string | null, seats: [] as { id: string; displayName: string }[], left: false, rolls: [] as Roll[], patched: [] as Patched[] };
  // A player's seat token: what a crew browser stores to come back to the same seat.
  socket.on("room:joined", (j: { seatId: string; resumeToken: string | null }) => Object.assign(seen, { seatId: j.seatId, resumeToken: j.resumeToken }));
  // Told it is out of the room (kicked, left from another tab, replaced): the server closes it next.
  socket.on("room:kicked", (k: { reason: string }) => (seen.left = k.reason === "LEFT"));
  socket.on("state:full-sync", (sync: { state: { room: { settings: { sheetLock: boolean } } } }) => (seen.locked = sync.state.room.settings.sheetLock));
  socket.on("room:event", (e: { fact: { t: string; character?: { id: string }; demand?: { id: string }; seat?: { id: string; displayName: string }; roll?: Roll } & Partial<Patched> }) => {
    if (e.fact.t === "roll:logged" && e.fact.roll) seen.rolls.push(e.fact.roll);
    if (e.fact.t === "character:patched" && e.fact.characterId && e.fact.patch) seen.patched.push({ characterId: e.fact.characterId, patch: e.fact.patch });
    if (e.fact.t === "seat:joined" && e.fact.seat) seen.seats.push(e.fact.seat);
    if ((e.fact.t === "character:set" || e.fact.t === "character:created") && e.fact.character && !seen.characters.includes(e.fact.character.id)) seen.characters.push(e.fact.character.id);
    if (e.fact.t === "demand:issued" && e.fact.demand) seen.demands.push(e.fact.demand.id);
  });
  const emit = (name: string, payload?: unknown) => new Promise<Ack>((done) => socket.emit(name, payload ?? null, done));
  return { socket, emit, seen };
}

/**
 * Holds the console's outgoing `intent` on the wire until released: the page's socket runs through Playwright's
 * WebSocket route (register it before the page opens the room). For races: a double submit, edits made while a save
 * is on its way, another client acting first. Call `ready()` before acting: Socket.IO starts on HTTP polling and
 * upgrades after, and an intent sent before the upgrade goes past the route (it bit CI, where the upgrade is slower).
 */
export async function holdOutgoing(page: Page, intent: string) {
  const held: (() => void)[] = [];
  let holding = true;
  let answered = 0;
  // The page's live connection, and whether it has upgraded; a page load closes it and opens the next.
  let current: { upgraded: boolean } | null = null;
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    const server = ws.connectToServer();
    const conn = { upgraded: false };
    current = conn;
    const ids = new Set<string>();
    ws.onMessage((m) => {
      // Engine.IO's upgrade packet: from here on every intent travels on this WebSocket.
      if (m === "5") conn.upgraded = true;
      // A Socket.IO event: 42, its ack id, then ["name", payload].
      const id = typeof m === "string" ? new RegExp(`^42(\\d+)\\["${intent}"`).exec(m)?.[1] : undefined;
      if (id === undefined) return server.send(m);
      ids.add(id);
      if (holding) held.push(() => server.send(m));
      else server.send(m);
    });
    // Handling the close ourselves stops Playwright forwarding it, so forward it too.
    ws.onClose((code, reason) => {
      if (current === conn) current = null;
      server.close({ code, reason });
    });
    server.onMessage((m) => {
      // Its answer: 43 and the same id.
      if (typeof m === "string" && ids.has(/^43(\d+)\[/.exec(m)?.[1] ?? "")) answered += 1;
      ws.send(m);
    });
  });
  return {
    /** Waits until the page's socket runs on the WebSocket, where its intents can be held. */
    ready: () => expect.poll(() => current?.upgraded ?? false, { message: "the console's socket upgraded to WebSocket" }).toBe(true),
    /** Sent and held so far. */
    count: () => held.length,
    /** Answers the page has been handed. */
    answered: () => answered,
    release: () => {
      holding = false;
      for (const send of held.splice(0)) send();
    },
    /** Lets the oldest held intent go; the rest stay held, and new ones are held too. */
    releaseOne: () => held.shift()?.()
  };
}

/**
 * Every Socket.IO payload a page receives, into `wire`. Each connection starts on HTTP long-polling and upgrades a
 * moment later, so a join's sync can land on either: WebSocket frames alone missed a rejoin's sync on a slow CI
 * runner (m5-exit, 2026-10-22), and would have missed a leak there too. A body is read after its response event, so
 * a check that it arrived polls.
 */
export function recordWire(page: Page, wire: string[]) {
  page.on("websocket", (ws) => ws.on("framereceived", (f) => wire.push(String(f.payload))));
  page.on("response", (res) => {
    if (res.url().includes("/socket.io/") && res.request().method() === "GET") res.text().then((t) => wire.push(t), () => {});
  });
}

/**
 * The page's live connection, run through Playwright's routes so a test can cut it and keep it cut (NO CARRIER).
 * Register it before the page opens a room. `ready()` waits for the socket of the page on screen to upgrade to its
 * WebSocket: one flag for every page once stayed set by the console a test opened first, so the test cut a socket
 * already gone while the crew page's own, still polling, noticed only at its next poll (CI flakes, 2026-10-10/11).
 */
export async function cuttableLink(page: Page) {
  let cut = false;
  let current: { upgraded: boolean; close: () => void } | null = null;
  await page.route(/\/socket\.io\//, (route) => (cut ? route.abort() : route.continue()));
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    if (cut) return ws.close();
    const server = ws.connectToServer();
    const conn = { upgraded: false, close: () => (ws.close(), server.close()) };
    current = conn;
    ws.onMessage((m) => {
      if (m === "5") conn.upgraded = true;
      server.send(m);
    });
    // Handling the close ourselves stops Playwright forwarding it, so forward it too.
    ws.onClose((code, reason) => {
      if (current === conn) current = null;
      server.close({ code, reason });
    });
    server.onMessage((m) => ws.send(m));
  });
  return {
    ready: () => expect.poll(() => current?.upgraded ?? false, { message: "the page's socket upgraded to WebSocket" }).toBe(true),
    /** Cuts the link and keeps it cut: every redial fails until `restore()`. */
    cut: () => {
      cut = true;
      current?.close();
    },
    restore: () => {
      cut = false;
    }
  };
}

/** A finished character with no seat, made by the Warden (a pre-rolled crew member). */
export async function preRolled(warden: ReturnType<typeof connect>, name: string) {
  const made = await warden.emit("character:create", { name, seatId: null });
  expect(made).toEqual({ ok: true, id: expect.any(String) });
  const characterId = made.id!;
  for (const step of ["stats", "saves"]) await warden.emit("character:creation-roll", { characterId, step });
  expect(await warden.emit("character:creation-class", { characterId, classId: "teamster", picks: [] })).toEqual({ ok: true });
  await warden.emit("character:creation-roll", { characterId, step: "health" });
  expect(await warden.emit("character:commit", { characterId })).toEqual({ ok: true });
  return characterId;
}

/** The skill package per class on a pack that names no skill: its open slots plus one bonus option. */
const PACKAGES: Record<string, string[]> = {
  marine: ["trained", "trained", "expert"],
  android: ["trained", "trained", "trained", "expert"],
  scientist: ["master", "expert", "trained", "trained"],
  teamster: ["trained", "trained", "trained", "expert"]
};

/** A player seated with a committed character (a Marine unless said): the book's order, every roll the server's. */
export async function seated(baseURL: string, code: string, seat: string, name: string, classId = "marine") {
  const p = connect(baseURL);
  expect(await p.emit("room:join", { as: "player", code, displayName: seat })).toEqual({ ok: true });
  await p.emit("character:create", { name });
  await expect.poll(() => p.seen.characters.length).toBeGreaterThan(0);
  const characterId = p.seen.characters[0]!;
  for (const step of ["stats", "saves"]) await p.emit("character:creation-roll", { characterId, step });
  for (const picks of [[], ["intellect"], ["strength"]]) if ((await p.emit("character:creation-class", { characterId, classId, picks })).ok) break;
  await p.emit("character:creation-roll", { characterId, step: "health" });
  // A session running: the class's whole package, typed, so the sheet has skills to roll with.
  const skills = (PACKAGES[classId] ?? []).map((tier, i) => ({ id: `k${i}`, name: `Skill ${i + 1}`, tier, packRef: null }));
  if (p.seen.locked) expect(await p.emit("character:update", { characterId, patch: { skills } })).toEqual({ ok: true });
  expect(await p.emit("character:commit", { characterId })).toEqual({ ok: true });
  return { ...p, characterId };
}

/** A new room from the registry, entered in the browser, and a Warden socket on it (the browser's cookie). */
export async function enterRoom(page: Page, context: BrowserContext, baseURL: string, name: string) {
  await page.goto("/warden");
  await page.locator(".page-head").getByRole("button", { name: /NEW ROOM/ }).click();
  await page.keyboard.type(name);
  await page.getByRole("button", { name: /CREATE ROOM/ }).click();
  await page.locator(".room-card").filter({ hasText: name }).getByRole("link", { name: "ENTER" }).click();
  await expect(page.locator(".sysbar__value--code")).not.toBeEmpty();
  const code = (await page.locator(".sysbar__value--code").textContent())!;
  const roomId = new URL(page.url()).pathname.split("/")[3]!;
  const cookie = (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  const warden = connect(baseURL, cookie);
  expect(await warden.emit("room:join", { as: "warden", roomId })).toEqual({ ok: true });
  return { warden, code, roomId };
}

/**
 * A phone on the crew terminal for a seated player, on `program`, recording every socket frame it receives (and every
 * request, with `requests`); with `cuttable`, its link can be cut.
 */
export async function phoneFor(browser: Browser, baseURL: string, code: string, p: Awaited<ReturnType<typeof seated>>, callsign: string, ip: string, opts: { program: RegExp; requests?: boolean; cuttable?: boolean }) {
  const ctx = await browser.newContext({ baseURL, locale: "en-US", viewport: { width: 390, height: 844 }, extraHTTPHeaders: { "x-forwarded-for": ip } });
  const page = await ctx.newPage();
  offsiteGuard(page, baseURL);
  const wire: string[] = [];
  if (opts.requests) page.on("request", (req) => wire.push(req.url()));
  recordWire(page, wire);
  const link = opts.cuttable ? await cuttableLink(page) : null;
  await page.goto("/join");
  await saveSeat(page, { code, resumeToken: p.seen.resumeToken, callsign });
  await page.goto("/crew");
  await page.getByRole("button", { name: opts.program }).click();
  return { page, wire, link, close: () => ctx.close() };
}
