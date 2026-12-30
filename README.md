# 4TL45-9000 (`cljn-cosmo` Desktop & CLI Edition)

*"YOUR SHIP SYSTEMS ARE ONLINE. TRY NOT TO DIE."*

An offline-first, single-binary **Mothership® 1e** ship terminal desktop application and headless CLI, reimplemented from [Gixar/4TL45-9000-PROD](https://github.com/Gixar/4TL45-9000-PROD) (`main` @ `v0.12.0` + `docs/design/v2` Night Watch tokens) on the [cljn-cosmo](https://github.com/gavmor/cljn-cosmo) v0.4.12 kit (ClojureNative / jank AOT → Cosmopolitan APE).

Runs natively on Linux, macOS, and Windows from a single portable binary with zero Docker, Node.js, or database setup — all content packs, starter deckplans, and English/Spanish translations are DEFLATE-compressed directly inside `/zip/`.

## Screenshots

All 14 screens recreated directly from the compiled `atlas-studio.com` APE binary via `kit.test-driver` (9 desktop views at **1440×900** and 5 crew phone views at **390×844**):

### For everyone: Home
![The public Home: the access code, JOIN and the Warden's entry](docs/assets/screens/home.png)

### The Warden's console (desktop, 1440×900)

**ROOM: invite the table.**
![The invite panel with the room's QR code](docs/assets/screens/room-invite.png)

**OPS: run the session.**
![OPS: crew cards, prompts, the roll feed and the dock](docs/assets/screens/ops.png)

**CREW: the character sheets.**
![CREW: the roster and a character's sheet in the editor](docs/assets/screens/crew.png)

**The skill tree (Creation Wizard, Step 5).**
![The creation wizard's skill tree: class skills picked, one skill pointed at with its lines lit](docs/assets/screens/skills.png)

**MAP: deckplans with fog of war.**
![MAP in PLAY: revealed and hidden zones, tokens and doors](docs/assets/screens/map.png)

**PUZZLES: locks the crew must open.**
![MAP's PUZZLES: a WIRES puzzle in play with its answer and controls, and the library](docs/assets/screens/puzzles.png)

**3D HOLO OPTICS (`ImPlot3D`): interactive 3D deckplan hologram, sector starmap, and reactor thermal flux.**
![MAP's 3D HOLO: live extruded 3D Karpov Mining Station hologram with crew transponders, motion tracker ring, and FoW hull](docs/assets/screens/holo-deckplan-3d.png)

![MAP's 3D HOLO: Mothership sector jump starmap with 3D gravity well, jump vector, beacons, and distress signal](docs/assets/screens/holo-starmap-3d.png)

![MAP's 3D HOLO: live Reactor Two thermal flux surface with Plasma colormap and 95 K SCRAM threshold ring](docs/assets/screens/holo-reactor-3d.png)

**COMMS: messages in the fiction.**
![COMMS: a channel with messages from the crew and the Warden](docs/assets/screens/comms.png)

**EVENTS: the ship speaks.**
![EVENTS: composing a hull breach, with the phone preview](docs/assets/screens/events.png)

### The crew's terminal (phone, 390×844)

<p>
  <img src="docs/assets/screens/phone-crew.png" width="200" alt="The crew file on a phone: vitals, stats and saves with ROLL">
  <img src="docs/assets/screens/phone-skills.png" width="200" alt="EDIT SKILLS on a phone: the same skill tree with its lines">
  <img src="docs/assets/screens/phone-nav.png" width="200" alt="NAV on a phone: the revealed part of the deckplan and the player's own token">
  <img src="docs/assets/screens/phone-event.png" width="200" alt="A ship event taking the phone's screen: HULL BREACH">
  <img src="docs/assets/screens/phone-puzzle.png" width="200" alt="A WIRES puzzle on a phone: five cables, the blue one cut, and the clock">
</p>

## Features

- **Warden Console (8 tabs)** + **Switchable Crew Terminal (Player View)** with strict fail-closed fog-of-war filtering (`atlas.core.visibility/visible-state-for`):
  1. **1 OPS** — Crew vital cards (HP, Wounds, Stress, Armor), 1-click Stat/Save/Rest/Panic rolls, Damage pipeline (DR → Cover AP → Armor AP / Anti-Armor → HP → Wound carryover → Hidden Death Save), Pending Prompts queue, Roll Feed, Encounter rounds (auto-bleeding + `death-save-in` countdowns), and Warden `/` slash command line (`/roll`, `/dmg`, `/panic`, `/demand`, `/stress`, `/reveal`, `/hide`) with live suggestions.
  2. **2 CREW** — Roster, full character sheet, 9-step Guided Creation Wizard + Quick-Roll Crew, Weapons/Ammo/Reload, Conditions, interactive **`imnodes` Skill Tree DAG** (42 Trained/Expert/Master skills with live prerequisite links), and Sheet Lock.
  3. **3 MAP** — Custom **`ImDrawList` CRT tactical deckplan canvas** with all 4 bundled starter deckplans (`Kestrel-Class Freighter`, `Karpov Mining Station`, `Derelict Corvette`, `Tethys Colony Outpost`), Fog-of-War zones, clickable Doors (opening reveals the room behind), Tokens, **Players See (FoW)** toggle, Range-Band Ruler in metres (`Adjacent` / `Close` / `Long` / `Extreme`), and Shelved Decks.
  4. **4 PUZZLES** — Hardware puzzle engine for **KEYPAD**, **PASSWORD**, **WIRES**, and **DIALS** (with COLD/WARM/HOT/SET bands), live Hints, Pause/Clock Shift, Force Open/Fail, and secret-stripping in Player View.
  5. **5 COMMS** — Scoped channels, messages, and in-fiction Ship Mail inbox.
  6. **6 EVENTS** — Ship Event presets (takeover/ticker + automatic ship/zone environment overrides), Countdown Timers, and Ship Environment telemetry (Atmosphere, O2, Pressure, Temp, Radiation, Gravity, Power, Lights).
  7. **7 NOTES & SAFETY** — Private multi-tab Warden Notes (never visible in Crew View), anonymous X-Card & Pause signals, Lines & Veils, and anonymous Green/Amber/Red Check-In.
  8. **8 REPLAY & ROOM** — Event-sourced history scrubber, Save Points (Mark / Restore), Resume From Here, Room Settings (`Sheet Lock`, `Self-Damage`, `Play The Book's Tables`), and local EDN room save/load (`room.edn`).
- **Bilingual EN / ES** toggle across UI labels and bundled `4TL45-9000 originals` content pack tables.
- **CRT Themes** — **Night Watch** (`#1d2d3d` / `#16222e` / `#94bce3` / `#eef1f4`), **Day Watch**, and **High Contrast** (all WCAG AA verified).

## Architecture (cljn-cosmo v0.4.12)

Follows the stratified patterns established by `depthcrawl-manager` and `plumbline`:

```
app.edn                         cljn-cosmo v0.4.12 manifest (atlas-cli + atlas-studio)
.ui-facade-views                Path 1 pure Hiccup + kit.ui-facade enforcement gate
resources/atlas/
  pack.edn                      4TL45-9000 originals v0.3.0 content pack (EN/ES)
  starter-maps.edn              4 starter deckplans (geometric zones, doors, props)
  i18n.edn                      EN/ES UI label dictionary
src/atlas/core/
  pack.jank                     kit.resource /zip/ EDN loader + book-tables toggle
  dice.jank                     Deterministic seed-threaded RNG (kit.rng) + NdM±K/×K
  rules.jank                    Mothership 1e checks, stress, panic, rest, damage, effects, creation, range
  puzzles.jank                  KEYPAD, PASSWORD, WIRES, DIALS state machine
  visibility.jank               Fail-closed fog-of-war projection (Warden vs Player)
  command.jank                  Warden '/' command line parser & autocomplete
  engine.jank                   Event-sourced RoomState reducer (kit.scenarios step contract)
  scenarios.jank                Single-source acceptance catalog (tests + CLI)
  theme.jank                    Pure CRT Night Watch / Day Watch / High Contrast palettes (kit.color)
  ui_surfaces.jank              Path 1 kit.ui-facade surfaces (zero C++, zero closures)
  studio_views.jank             Path 1 pure Hiccup + kit.ui-facade view trees
src/atlas/
  cli.jank                      Headless APE CLI (scenarios, validate, roll, check, panic, damage, create, demo)
  studio.jank                   Thin Sokol/ImGui/imnodes shell + Path 2 canvas handlers
test/atlas/
  core_test.jank                Unit & 58-scenario acceptance suite (18 core + 40 actual-play)
  studio_views_test.jank        Display-free kit.ui-tree catamorphism & WCAG contrast tests
  gui_acceptance_test.jank      Headless :ui/test-driver null-backend E2E GUI test
```

## Actual-Play Acceptance Suites

40 executable `ap/*` scenarios in [`src/atlas/core/scenarios.jank`](src/atlas/core/scenarios.jank) (58 total with the 18 core rules scenarios) are derived from 8 recorded Mothership® 1e actual-play podcast episodes (~14.7 hours) across 3 independent series (*Retro Role Cast — Another Bug Hunt*, *3d6 Down The Line — Gradient Descent*, and *The Weekly Scroll — Til Death Do Us Part*):

- [docs/actual-play-acceptance.md](docs/actual-play-acceptance.md) — per-episode mapping tables (timestamped moments, literal vs reconstructed dice, representable / partial / gap status)
- [docs/actual-play-gaps.md](docs/actual-play-gaps.md) — 18 code-verified gaps, coverage ceiling, and 5-counter bookkeeping scoreboard

## Build & Run

```bash
# Host ClojureNative tests
jank --module-path src:test:$KIT_DIR/src run-main atlas.core-test
jank --module-path src:test:$KIT_DIR/src run-main atlas.studio-views-test

# UI facade gate + APE build (via cljn-cosmo kit)
lein cosmo check-ui-facade
lein cosmo build .

# Run APE binaries
./target/atlas-cli.com validate
./target/atlas-cli.com scenarios
./target/atlas-cli.com check 45 --adv
./target/atlas-cli.com panic 10 --locale es
./target/atlas-studio.com
```

Environment overrides for `atlas-studio.com`: `ATLAS_VIEW` (`ops|crew|map|puzzles|comms|events|notes|replay`), `ATLAS_PERSPECTIVE` (`warden|crew`), `ATLAS_LOCALE` (`en|es`), `ATLAS_THEME` (`night|day|high-contrast`), `ATLAS_DEBUG=1`.

## Attribution & License

Unofficial. Compatible with Mothership® RPG. Mothership® is a trademark of Tuesday Knight Games; this project is not affiliated with them and ships none of their licensed text. Reimplemented from [Gixar/4TL45-9000-PROD](https://github.com/Gixar/4TL45-9000-PROD) and licensed under GNU AGPL v3.0 or later ([`LICENSE`](LICENSE)). Includes vendored [ImPlot3D](https://github.com/brenocq/implot3d) ([`vendor/implot3d/LICENSE`](vendor/implot3d/LICENSE), MIT License).
