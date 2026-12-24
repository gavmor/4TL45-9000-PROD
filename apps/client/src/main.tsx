import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@4tl45/crt-theme/tokens.css";
import "@4tl45/crt-theme/components.css";
import { AdminNews } from "./pages/admin-news.js";
import { Home } from "./pages/home.js";
import { NewsPost } from "./pages/news.js";
import { NotFound } from "./pages/not-found.js";
import { Privacy } from "./pages/privacy.js";
import { ConfirmSignIn, SignIn } from "./pages/signin.js";
import { Updates } from "./pages/updates.js";
import { DeskGate } from "./console/console.js";
import { RoomConsole, type ModuleId } from "./console/frame.js";
import { Registry } from "./console/registry.js";
import { CrewModule } from "./console/crew.js";
import { MapModule } from "./console/map.js";
import { EventsModule } from "./console/events.js";
import { CommsModule } from "./console/comms.js";
import { NotesModule } from "./console/notes.js";
import { OpsModule } from "./console/ops.js";
import { RoomModule } from "./console/room.js";
import { ReplayModule } from "./console/replay.js";
import { SettingsPage } from "./console/settings.js";
import { CrashScreen, relayCrash } from "./crash.js";
import { CrewAccess } from "./crew/access.js";
import { CrewCharacter } from "./crew/character.js";
import { CrewTerminal } from "./crew/terminal.js";
import { t, useLocale } from "./i18n.js";
// Display preferences (REDUCE FX, contrast, text size) reach <html> before the first paint, on every page.
import "./settings.js";
import { useSession } from "./session.js";
import { Shell, useRelay } from "./shell.js";

// Pages are plain links with full loads: no client router until a surface needs one.
function App() {
  // Pages read t() as they render: subscribing here re-renders all of them on a language switch, not just the shell.
  useLocale();
  const path = location.pathname.replace(/\/+$/, "") || "/";
  // The crew terminal has its own chrome too (C-01 access, C-02 its character, C-03 the terminal), full-bleed on a phone.
  if (path === "/join") return <CrewAccess />;
  if (path === "/crew") return <CrewTerminal />;
  if (path === "/crew/character") return <CrewCharacter />;
  const warden = consolePage(path);
  // The Warden console has its own chrome (W-00…W-10), never the public shell.
  return warden ? <DeskGate>{warden}</DeskGate> : <PublicApp path={path} />;
}

function consolePage(path: string) {
  if (path === "/warden") return <Registry />;
  if (path === "/warden/settings") return <SettingsPage />;
  const room = /^\/warden\/room\/([^/]+)\/(ops|crew|map|comms|events|notes|replay|room)$/.exec(path);
  if (room) {
    const module = room[2] as ModuleId;
    return (
      <RoomConsole roomId={room[1]!} module={module} title={t(`frame.module.${module}`)}>
        {module === "room" ? <RoomModule /> : module === "ops" ? <OpsModule /> : module === "crew" ? <CrewModule /> : module === "notes" ? <NotesModule /> : module === "map" ? <MapModule /> : module === "events" ? <EventsModule /> : module === "comms" ? <CommsModule /> : <ReplayModule />}
      </RoomConsole>
    );
  }
  return null;
}

function PublicApp({ path }: { path: string }) {
  const relay = useRelay();
  const session = useSession(relay.epoch);
  const slug = /^\/news\/([^/]+)$/.exec(path)?.[1];

  const page =
    path === "/" ? <Home relay={relay} session={session} />
    // Safe to decode: the server rejects a malformed %-sequence with a 400 before serving the page.
    : slug ? <NewsPost slug={decodeURIComponent(slug)} relay={relay} />
    : path === "/updates" ? <Updates />
    : path === "/privacy" ? <Privacy relay={relay} />
    : path === "/signin" ? <SignIn />
    : path === "/signin/confirm" ? <ConfirmSignIn />
    : path === "/admin/news" ? <AdminNews session={session} />
    : <NotFound />;

  return (
    <Shell relay={relay} session={session} banner={path === "/"} admin={path === "/admin/news"}>
      {page}
    </Shell>
  );
}

// The crew terminal's styles are scoped to its pages (PRD #52, crew/SIGNOFF.md): marked before the first paint.
if (["/join", "/crew", "/crew/character"].includes(location.pathname.replace(/\/+$/, ""))) {
  document.documentElement.dataset.surface = "crew";
  document.body.classList.add("crew-body");
}

// PWA-01: the offline shell (public/sw.js), from a built server only: the dev server's modules never go through it.
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => undefined));
}

// OPS-02: what no boundary catches (an event handler, a promise nobody awaited) is relayed too.
window.addEventListener("error", (e) => relayCrash(e.error ?? e.message));
window.addEventListener("unhandledrejection", (e) => relayCrash(e.reason));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CrashScreen>
      <App />
    </CrashScreen>
  </StrictMode>
);
