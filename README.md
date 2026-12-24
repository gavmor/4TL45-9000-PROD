# 4TL45-9000

*"YOUR SHIP SYSTEMS ARE ONLINE. TRY NOT TO DIE."*

## About

> *Somewhere past the last relay beacon, a cracked screen flickers awake. Air scrubbers rattle. A cursor blinks, waiting
> for someone to ask how much oxygen is left.*

4TL45-9000 (read it "ATLAS-9000") is an unofficial ship terminal for the tabletop RPG *Mothership® 1e*. The Warden runs
the session from a full-page desktop console; up to eight players join from their phones with a six-character room
code, and each phone becomes that crew member's own battered terminal. It keeps the character sheets, rolls the dice by
the 1e rules, and runs a deckplan with fog of war, comms, ship events, countdowns, sound and safety tools, in English and
Spanish.

I made it for my own game nights. I wanted the ship to feel like a character at the table: a panic that seizes the
whole screen, a door that only opens once someone cracks its keypad, a crew member's vitals going flat while everyone
watches. So every problem got a solution from inside the fiction, and the rules do the bookkeeping, so the table can
stop counting and start sweating.

It's a personal project, shared in case it keeps your crew alive a little longer (or doesn't). I'll keep it updated as I
play. If you find a bug, a rule that misbehaves, or an idea that would make the terminal better,
[open an issue](../../issues) and let me know. Every report helps the next crew survive.

## What it does

Screenshots from the app itself, on the content pack it ships with (numbers and skill names, none of the book's wording). They are taken
by `pnpm shots:readme`, so they follow the code.

### For everyone: Home

The public page. A player types the room's six-character code to join; a Warden signs in or opens the console with no
account at all. English and Spanish throughout.

![The public Home: the access code, JOIN and the Warden's entry](docs/assets/screens/home.png)

### The Warden's console (desktop)

**ROOM: invite the table.** The room's code, a QR and a link. On a home network they carry the PC's address
(LOCAL NETWORK), so phones on the same Wi-Fi can join. Room settings, safety lists, save points and EXPORT ROOM live here too.

![The invite panel with the room's QR code](docs/assets/screens/room-invite.png)

**OPS: run the session.** Every character at a glance (Health, Wounds, Stress, armor), with apply damage, demand a
roll and call a panic check one key away. Panic, wounds and death saves wait in PROMPTS for the Warden's word. The roll
feed shows every die the server threw; the Warden's own dice can stay hidden. Encounter rounds, timers, quick events
and a mini-map sit below, and messages stay in the dock on the right.

![OPS: crew cards, prompts, the roll feed and the dock](docs/assets/screens/ops.png)

**CREW: the character sheets.** A roster of everyone in play, pre-rolled or archived, and a full editor for each
sheet. A guided nine-step wizard creates a character, on the console or on the player's phone. SHEET LOCK decides what
players may change once the session starts.

![CREW: the roster and a character's sheet in the editor](docs/assets/screens/crew.png)

**The skill tree.** Step 5 of the wizard, with nothing to set up: every skill by tier, the class's own marked CLASS and
already in. The bonus is picked by the book: a skill that isn't open yet says why, and pointing at it (a tap, on a
phone) lights the lines to the skills that lead to it. More than the book gives is the Warden's to add, on the sheet.

![The creation wizard's skill tree: class skills picked, one skill pointed at with its lines lit](docs/assets/screens/skills.png)

**MAP: deckplans with fog of war.** Upload your module's deckplan or start from a bundled one, trace its zones, then
reveal them as the crew moves. Tokens for crew, NPCs, monsters and objects; doors that open onto the room behind;
a ruler in metres and range bands. PLAYERS SEE shows exactly what the phones receive: a hidden zone or token never
leaves the server. Several decks per room, and maps can be exported, one or all, to hand to another Warden.

![MAP in PLAY: revealed and hidden zones, tokens and doors](docs/assets/screens/map.png)

**PUZZLES: locks the crew must open.** A library of KEYPAD, PASSWORD, WIRES and DIALS puzzles, each behind a door,
a locker or a console on the map. A player asks for ACCESS; the Warden ARMs it for one solver, with others watching,
and follows every try live, with the answer in view and HINT, more or less time, PAUSE, FORCE OPEN or FAIL at hand.
The answer never reaches a phone: the server judges each try. A clue card can go to another crew member, skills can
help (a bonus, ROLL FOR A HINT, ROLL INSTEAD), and the end can fire an event, deal Stress or damage, open a door or
reveal a room. A solver may ask to GIVE UP, and the Warden allows it or not. Puzzles export to a file for another
Warden, and the pack ships examples of each type to ADD.

![MAP's PUZZLES: a WIRES puzzle in play with its answer and controls, and the library](docs/assets/screens/puzzles.png)

**COMMS: messages in the fiction.** Channels the Warden opens for part of the crew, a private line to each player,
and unread counts on every screen.

![COMMS: a channel with messages from the crew and the Warden](docs/assets/screens/comms.png)

**EVENTS: the ship speaks.** Send an alarm to every phone, or to one player, as a full-screen takeover or a ticker,
with a live preview of what the crew will see. Countdown timers, the ship's and each zone's environment (air, power,
lights) and a soundboard of beds and stingers are the other tabs.

![EVENTS: composing a hull breach, with the phone preview](docs/assets/screens/events.png)

Also on the console: **NOTES** (the Warden's own, in tabs, never sent to a player), **REPLAY** (step through any ended
session and resume from a moment), and safety tools (anonymous X-card and pause, check-ins, lines and veils).

### The crew's terminal (phones)

Each player's phone is their ship terminal: their character with tap-to-roll stats and saves, the map as their
character knows it, comms and the log. What the Warden sends takes the screen.

<p>
  <img src="docs/assets/screens/phone-crew.png" width="200" alt="The crew file on a phone: vitals, stats and saves with ROLL">
  <img src="docs/assets/screens/phone-skills.png" width="200" alt="EDIT SKILLS on a phone: the same skill tree with its lines, scrolled sideways">
  <img src="docs/assets/screens/phone-nav.png" width="200" alt="NAV on a phone: the revealed part of the deckplan and the player's own token">
  <img src="docs/assets/screens/phone-event.png" width="200" alt="A ship event taking the phone's screen: HULL BREACH">
  <img src="docs/assets/screens/phone-puzzle.png" width="200" alt="A WIRES puzzle on a phone: five cables, the blue one cut, and the clock">
</p>

- **CREW** (first): vitals always on top, stats and saves that roll on the server with one tap, rest saves, and a
  request for a panic check. Trackables (Health, Stress, ammo, inventory) stay editable under SHEET LOCK.
- **Skills** (second): the same skill tree as on the console, lines and all (it scrolls sideways), from EDIT SKILLS on the player's own sheet while
  SHEET LOCK is off. Creating a character on the phone uses it too.
- **NAV** (third): only the revealed zones, the player's own token to move, a ruler. The rest of the deck is not on
  the phone at all.
- **Takeovers** (fourth): a ship event, a demanded roll, a panic or a wound fills the screen until it is read. SAFETY
  is always within reach.
- **Puzzles** (fifth): each drawn as its device (a keypad, a terminal's word dump, cables, rotary dials) and solved
  on the phone; the clock, tries left, hints and GIVE UP. A watcher sees it with no keys.

---

## State of the project

Version **0.12.0** (2026-12-24): the terminal's own panic, wound and death tables, PLAY THE BOOK'S TABLES for those who own the book, and a step-by-step guide to running it, in English and Spanish. Before it, **0.11.1** (2026-12-24): a security policy (`SECURITY.md`); and **0.11.0** (2026-12-24): fixes from an external audit and a review of the code, map imports that land whole or not at all, and a faster load. Before it, **0.10.0** (2026-11-22): the testing phase's first release, everything tried at Andrés' table since **0.9.0** (2026-10-23, **v1**, Gate 5): puzzles, mail, crew sight, the skill tree on every screen, maps to share, the image as a first-class way in. Every milestone is complete.

**v1 complete** (2026-10-23): every milestone of the PRD's plan (§12.1) is done and its gate approved. How it was weighted:

| Milestone | Weight | Done | Why |
|---|---|---|---|
| M0 Groundwork | 5% | 5% | Complete |
| M1 Designs (Gate 1) | 10% | 10% | Complete (Gate 1 approved 2026-10-08): public pages, the Warden console, the crew terminal and the app icons |
| M2 Realtime backbone | 15% | 15% | Complete: server, live connection, the Warden's in-room frame, and the crew side (access, the terminal's frame, CONFIG); a dropped player comes back with the same state |
| M3 Crew, rules and safety (Gate 2) | 25% | 25% | Server side, the private pack, the Warden's OPS and CREW, the audio bus with its sounds, the notes' server side, the crew's CREW program with its rolls, C-02 (claim or create on the phone), the DEMAND, PANIC and WOUND takeovers, NO SIGNAL, SAFETY, RECOVER, EDIT TRACKABLES, self-damage and the LOG done; the Warden's NOTES page and the dock's LOG and NOTES built; the exit tests pass on two screens. **Complete** (Gate 2 approved 2026-10-10; the table test on real devices follows, its findings come back as fixes: the first, the Warden overrides, is built) |
| M4 Map, fog, events, timers (Gate 3) | 15% | 15% | Complete (Gate 3 approved 2026-10-17, ahead of Playtest Zero): the map with fog of war (W-05 MAP, the phones' NAV, OPS's mini-map), ship events, countdowns and their LOG lines; released as 0.5.0 |
| M5 Comms, audio, environment | 10% | 10% | **Complete** (2026-10-17 → 2026-10-21; no gate): comms (W-06, the phones' COMMS, the dock's), the environment (W-07, W-05-env, the phones' telemetry, power-loss and lights-off modes), the room's audio (SOUNDBOARD, uploads, played on the phones), PAN-07, NET-04, several notes, haptics, the LOG's comms and audio lines; the exit test passes (scoped delivery on real phones) |
| M6 Campaign, replay, assets (Gate 4) | 10% | 10% | **Complete** (Gate 4 approved 2026-10-22): issue #2's save points, room file and crew dossier (0.6.1); the replay and the campaign archive, RESUME FROM HERE, the text exports and the starter deckplans (0.7.0); the curated sprite batch (SPRITES-01), ROL-08's command line, CRW-09/10 and MAP-10's decks (0.8.0); AUD-04 to the backlog. Built; 🛑 Gate 4 next |
| M7 Hardening and release (Gate 5) | 10% | 10% | **Complete** (Gate 5 approved 2026-10-23), released as 0.9.0: the cleanup pass, the pack's names in Spanish, PWA-01 and PWA-02 (Android), the NFR-05 security suite, the storage limits and DELETE ACCOUNT, OPS-01…03, `pnpm load`, the self-hosting kit and the restore drill, the licence review signed; the hosted instance waits for testing |

### More

A map of the web as built (site map, request flows, API and data), kept true to the code: [`docs/web-flow.drawio`](docs/web-flow.drawio); open it in draw.io or at app.diagrams.net. What changed in each version: [`CHANGELOG.md`](CHANGELOG.md). The requirements: [`docs/PRD.md`](docs/PRD.md).

## Run it

You need **one computer** for the Warden (Windows, macOS or Linux). The players need nothing but their phones' web
browser, on the **same Wi-Fi** as that computer: no app to install, no account. Two ways to run it; pick the first if
you're not sure.

**En español:** la misma guía, paso a paso, en [`docs/GUIA-RAPIDA.md`](docs/GUIA-RAPIDA.md).

### Option 1: with Docker (the easiest)

Docker runs the terminal as a ready-made package: nothing to build, and updating is one command.

1. **Install Docker.** On Windows or macOS, install [Docker Desktop](https://www.docker.com/products/docker-desktop/)
   and open it; wait until it says *Engine running*. (On Windows it may ask to install WSL 2 and restart: say yes.)
   On Linux, install [Docker Engine](https://docs.docker.com/engine/install/) with its Compose plugin.
2. **Make a folder** for the terminal, for example `4tl45` in your Documents, and save these files into it. Use your
   browser's *Save link as…* and keep each name exactly as it is (watch for a `.txt` added at the end):
   - [`docker-compose.release.yml`](https://raw.githubusercontent.com/Gixar/4TL45-9000-PROD/main/docker-compose.release.yml), the recipe;
   - [`up.ps1`](https://raw.githubusercontent.com/Gixar/4TL45-9000-PROD/main/scripts/up.ps1) on Windows, or
     [`up.sh`](https://raw.githubusercontent.com/Gixar/4TL45-9000-PROD/main/scripts/up.sh) on macOS or Linux: a
     starter that puts your computer's network address in the invite's QR code, so phones can scan it.
3. **Open a terminal in that folder.** On Windows, open the folder in File Explorer, click the address bar, type
   `powershell` and press Enter. On macOS, right-click the folder in Finder and choose *New Terminal at Folder* (or
   open Terminal and type `cd ` followed by the folder dragged onto the window).
4. **Start it.** The first time it downloads the terminal, which takes a minute or two:
   ```bash
   powershell -ExecutionPolicy Bypass -File up.ps1 -f docker-compose.release.yml     # Windows
   sh up.sh -f docker-compose.release.yml                                            # macOS, Linux
   ```
   It answers *Phones join at http://192.168.1.20:8080* (your own address). It keeps running after you close the
   terminal, and comes back by itself when Docker Desktop starts; if your computer's address has changed since (a new
   Wi-Fi, a restart of the router), run this step again. On Linux, if Docker refuses for lack of permission, put
   `sudo` before the `sh` command.
5. **Open the console** at [http://localhost:8080](http://localhost:8080) on that computer and click **WARDEN CONSOLE**.
   No account is needed: your rooms are kept in this browser (signing in keeps them across devices; see below).
   Make a **NEW ROOM** and **ENTER** it.
6. **Invite the crew.** **INVITE** (or the Q key) shows the room's QR code and its six-character code. Players scan
   the QR, or open the address the starter printed and type the code.

**If a phone can't open it:** check that it's on the same Wi-Fi (not a guest network), and let the terminal through the
computer's firewall: when Windows asks whether *Docker Desktop Backend* may use private networks, click **Allow**.

**Every day use**, from a terminal in the same folder:

| To | Run |
|---|---|
| Stop it (your rooms stay) | `docker compose -f docker-compose.release.yml down` |
| Start it again | step 4 again (it reads your computer's current address each time) |
| Update to the latest version | `docker compose -f docker-compose.release.yml pull`, then step 4 |
| See the server's messages | `docker compose -f docker-compose.release.yml logs terminal` |
| Remove it **and every room** | `docker compose -f docker-compose.release.yml down -v` |

Docker Desktop's *Containers* page has start and stop buttons for it too. Without the starter,
`docker compose -f docker-compose.release.yml up -d` works the same, but the QR code then carries your computer's name
instead of its address, which some phones can't open.

### Option 2: without Docker (Node.js)

The terminal is built from its source on your computer. A few more steps, but no Docker, and the invite's QR code
knows your address by itself.

1. **Install [Node.js](https://nodejs.org/) version 24 or newer** (the *LTS* installer). In a terminal,
   `node --version` should print `v24` or higher.
2. **Install pnpm**, the tool that fetches the terminal's parts: `npm install -g pnpm` (on macOS or Linux, if it
   says *permission denied*, `sudo npm install -g pnpm`).
3. **Get the code:** on this repository's page, click the green **Code** button → **Download ZIP**, and unzip it
   anywhere (or `git clone` it).
4. **Open a terminal in the unzipped folder** (the one holding `package.json`), as in Option 1's step 3.
5. **Build it, then start it.** The first two take a few minutes, once:
   ```bash
   pnpm install
   pnpm build
   pnpm start          # http://localhost:8080
   ```
6. **Open the console and invite the crew** as in Option 1's steps 5 and 6. If the firewall asks about *Node.js*, allow
   it on private networks.

It runs while that terminal window stays open: **Ctrl+C** stops it, and `pnpm start` starts it again (no need to
build again). Your rooms live in the `data` folder inside it. To update, get the new code, copy your old `data` folder
into it, and run the three commands again.

### Signing in (optional)

Without an account, rooms live in one browser. To keep them across devices, sign in from the home page with your email:
the server sends a one-time link. A terminal on your own computer has no email service, so it writes that link to its
messages instead: Docker's `logs terminal` command above, or the window running `pnpm start`. Open the link in the same
browser. To send real emails, and for everything else a public instance needs (HTTPS, backups, a domain), see
[`docs/SELF-HOSTING.md`](docs/SELF-HOSTING.md).

### For developers

```bash
pnpm install
pnpm dev            # the client on http://localhost:5173, proxying /api to the server on :8080
docker compose up -d                       # the image built from this checkout (Litestream and restore in docker-compose.yml)
```

### Configuration

Everything is optional for a local run. The full list is in PRD Appendix B.

| Variable | What it does |
|---|---|
| `PORT`, `HOST` | Listen address (`8080`, `0.0.0.0`) |
| `DATABASE_PATH` | The SQLite file (`data/4tl45.db`) |
| `UPLOAD_DIR` | Deckplan tiles, one folder per room (`data/uploads`) |
| `SESSION_SECRET` | Signs Warden cookies. Unset: the server makes one on its first boot and keeps it beside the database |
| `PUBLIC_BASE_URL` | The address used in emailed links; `https` makes cookies Secure |
| `RESEND_API_KEY`, `MAGIC_LINK_FROM` | Email delivery for sign-in links |
| `ADMIN_EMAIL` | The Warden who may write news at `/admin/news` |
| `TRUST_PROXY` | Proxy hops to trust for client addresses (1 behind a tunnel) |
| `ROOM_LOG_MB` | A room's log budget, 100 by default: past it no new session starts (PRD #71) |
| `POSTHOG_KEY`, `POSTHOG_HOST` | Anonymous usage counts, sent by the server only (OPS-02). Unset: off |
| `SENTRY_DSN` | Error reports, the browsers' crashes included, sent by the server only (OPS-02). Unset: off |
| `INSTANCE_OWNER`, `INSTANCE_CONTACT` | Shown on `/privacy` |

### Checks

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm i18n:check && pnpm pack:guard && pnpm flow:check
PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec playwright install chromium   # once: Chromium inside node_modules
pnpm e2e                                                           # against the built app
node scripts/shots.mjs                                             # screenshots of the design boards
node scripts/flow-render.mjs                                       # renders docs/web-flow.drawio to PNGs
```

CI runs all of them, plus a smoke test of the Docker image.

## Layout

| Path | What |
|---|---|
| `apps/client` | React 19 + Vite: every page |
| `apps/server` | Fastify 5 + SQLite (`node:sqlite`): the API, auth, and the built client |
| `packages/shared` | Contracts: entities, facts, reducer, fog-of-war filters, release-note parser |
| `packages/crt-theme` | The design's `tokens.css` and `components.css`, ported unchanged, and the Barlow fonts |
| `content-packs/generic` | Rules content with numbers only (licensed text lives in the git-ignored `private/`) |
| `content/updates` | In-app release notes, one EN and one ES file per version |
| `e2e` | Playwright tests and their seed |
| `docs` | The PRD, the web diagram (`web-flow.drawio`), the design boards and the icon library |

---

Unofficial. Compatible with Mothership® RPG. Mothership® is a trademark of Tuesday Knight Games; this project is not affiliated with them and ships none of their content. The code is licensed under the GNU AGPL, version 3 or later ([`LICENSE`](LICENSE)): whoever runs an instance for others must offer them its source. Fonts: Barlow, SIL Open Font License (`packages/crt-theme/fonts/OFL.txt`).
