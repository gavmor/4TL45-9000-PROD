// The built server and its clients, for the scripts that drive it from outside: `pnpm load` and `pnpm drill`.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import path from "node:path";

// Borrow the server's own test client rather than add a dependency at the root.
const { io } = createRequire(new URL("../apps/server/package.json", import.meta.url))("socket.io-client");

export const freePort = () =>
  new Promise((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

/**
 * Boots apps/server/dist, the artifact the image ships, on `port` with `env`, once /healthz answers. `stop` kills it and
 * waits for the exit: the child holds the database open until then, and Windows refuses to delete it before.
 */
export async function boot(port, env) {
  const child = spawn(process.execPath, [path.resolve(import.meta.dirname, "../apps/server/dist/index.js")], {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", LOG_LEVEL: "warn", ...env },
    stdio: ["ignore", "ignore", "inherit"]
  });
  const exited = new Promise((r) => child.once("exit", r));
  const stop = async () => {
    child.kill();
    await exited;
  };
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 75; i += 1) {
    if (await fetch(`${url}/healthz`).then((r) => r.ok, () => false)) return { url, stop };
    await new Promise((r) => setTimeout(r, 200));
  }
  await stop();
  throw new Error("server did not come up: run `pnpm build` first");
}

/** A socket in a room: the Warden by room id (#55), a player by code; with the room as its first sync shows it. */
export async function seat(url, join, cookie) {
  const socket = io(url, { transports: ["websocket"], forceNew: true, reconnection: false, extraHeaders: cookie ? { cookie } : {} });
  const synced = new Promise((r) => socket.once("state:full-sync", (p) => r(p.state)));
  await new Promise((r) => socket.once("connect", r));
  const emit = (intent, payload) => new Promise((r) => socket.emit(intent, payload, r));
  const ack = await emit("room:join", join);
  if (!ack.ok) throw new Error(`${JSON.stringify(join)} could not join: ${ack.code}`);
  return { socket, emit, state: await synced };
}
