// PWA-01's offline shell, on the legacy build's rules (PRD §11.3 #27). The table is useless without its socket, but on
// a dead uplink the terminal still boots and says NO CARRIER, never the browser's error page.
//
// Navigations: network first, the cached shell when offline.
// Hashed assets (/assets/*): cache first, as a hashed name never changes content.
// Everything else (icons, uploads): network first, the cached copy when offline.
// Never cached: /api, /socket.io, /healthz (an old "online" would lie), partial (206) responses, and HTML answered to
// a request that was not a navigation: that is a missing file, not a page (the server 404s those).
// shortcut: one cache, so each deploy's old hashed assets stay in it; prune those the new shell no longer names if a
// phone's storage ever matters.
const CACHE = "atl45-shell-v1";
const SHELL = ["/", "/manifest.webmanifest", "/favicon.svg", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(SHELL);
      // The first visit loaded its scripts before this worker existed: fetch the shell's own script and style so the
      // very next offline boot has them.
      const html = await (await fetch("/", { cache: "no-cache" })).text();
      const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
      await cache.addAll(assets);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })()
  );
});

const cacheable = (req, res) => res.status === 200 && (req.mode === "navigate" || !(res.headers.get("content-type") ?? "").includes("text/html"));

async function networkFirst(req) {
  try {
    const res = await fetch(req);
    if (cacheable(req, res)) {
      const copy = res.clone();
      void caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  } catch {
    const hit = await caches.match(req);
    if (hit) return hit;
    // Only a page load falls back to the shell; a missing script gets a real failure.
    if (req.mode === "navigate") return (await caches.match("/")) ?? Response.error();
    return Response.error();
  }
}

async function cacheFirst(req) {
  return (await caches.match(req)) ?? networkFirst(req);
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api") || url.pathname.startsWith("/socket.io") || url.pathname === "/healthz" || url.pathname === "/source.tar.gz") return;
  if (req.headers.has("range")) return; // audio seeks: the browser streams them
  e.respondWith(url.pathname.startsWith("/assets/") ? cacheFirst(req) : networkFirst(req));
});
