# 4TL45-9000 · Crew terminal and Warden console batch B · design brief

> **For Andrés:** give the design agent this file plus three folders from the repo:
> `docs/design/v2/warden/` (batch A, delivered and approved: the style to extend), `docs/design/v2/public/` (the
> public pages) and `docs/assets/icons/` (the approved icon library; `ICONS.md` lists the IDs).
> Two deliveries: **batch C, the crew terminal, first** (the server already does everything it shows, and the table
> test, Gate 2, needs it), then **batch B, the remaining Warden modules**. When one comes back, put it in
> `docs/design/v2/crew/` or `docs/design/v2/warden-b/` and tell the developer.

---

## 1 · Your task

You designed batch A of the Warden console (the frame, W-00…W-04 with the creation wizard and the OPS dialogs, and
W-10). It is approved and built. Now design what is missing:

- **Batch C · Crew terminal** (players, phone first, with a desktop dashboard): C-01 Access, C-02 Character, C-03
  Terminal with all its programs and overlays (§7).
- **Batch B · Warden console, remaining modules:** W-05 MAP, W-06 COMMS, W-07 EVENTS + AUDIO, W-08 NOTES, W-09
  REPLAY, the dock's COMMS / LOG / NOTES tabs, and the three OPS panels shown as "not yet available" in batch A (§8).

As before: deliver **static HTML + CSS**. The developer ports your CSS **unchanged** and wires the behavior,
so the **look is yours**, within the style you extend (§3), and the **content, actions and states are fixed**: every
one listed here must appear, under the exact names given.

## 2 · The product (reminder)

4TL45-9000 ("ATLAS-9000") is an unofficial companion app for the tabletop RPG *Mothership® 1e* (sci-fi horror). One
**Warden** (the game master) runs a session from a desktop. Up to **8 players** join from their phones with a
6-character room code, no account. The server rolls every die (the table sees the results), keeps the character
sheets, applies the rules (Stress, panic, damage, wounds, death) and gives the table safety tools. The Warden reveals
the map zone by zone: players only ever receive what was revealed (fog of war).
Tagline: *"YOUR SHIP SYSTEMS ARE ONLINE. TRY NOT TO DIE."*

The **crew terminal** is the player's ship terminal: you gain access to it (boot, code, callsign), then it shows your
character file, the map, comms and a log. It must be quick to read under pressure, one thumb on a phone, and it must
never make the player wait or guess.

## 3 · Decisions already made

1. **Extend batch A's style:** the same `tokens.css` and `components.css` (public base + the batch A block). **Add**
   tokens and components in a new marked block; never change or remove existing ones. Barlow + Barlow Condensed,
   square hairline frames, self-hosted fonts.
2. **Gate 1 answers that still apply:**
   - Danger red only for panic, destructive or broadcast actions, and the Warden's prompt queue. **Dying and critical
     failure use amber** (warning) with their icon and word.
   - Danger-colored **text** on dark surfaces uses `--c-danger-ink`; `--c-danger` is for fills and borders.
   - Safety is **violet with diagonal stripes** (`--c-safety`, `--pattern-safety`), never red, and looks different
     from danger.
   - Offline grey: disconnected, dead, hidden, disabled, replay, "not yet available".
   - Spanish: armor points are **PA**, damage reduction **RD**.
   - Confirming the top prompt on the console is `Shift ↵`.
   - Never print class-ability or table text from the books. Show a slot for it, fed by the content pack (see §4).
3. **The creation wizard exists for desktop (W-04-wizard).** Batch C adapts it to the phone; same steps, same rules.

## 4 · Rules for every page

- **Crew terminal sizes:** design at **390 × 844** (phone, portrait). Must work at **360 × 780**, **768 × 1024**,
  **1440 × 900** and **1920 × 1080**. At **320 px wide and text size 3, nothing clips**. From **1024 px** the terminal
  is a **dashboard** (§7.3), not a stretched phone. No device frame or bezel; full bleed, respecting safe-area insets.
- **Warden console sizes (batch B):** design at **1440 × 900**; must work at 1280 × 800, 1366 × 768 and 1920 × 1080.
- **Touch:** every target ≥ **44 × 44 px** on the crew terminal; phone body text and inputs ≥ **16 px** (no iOS zoom);
  labels ≥ 12 px. The bottom function-key bar is ≥ **56 px** including the safe-area inset.
- **Keyboard:** the Warden console is fully keyboard-operable (focus ring, `1`–`8`, `Esc`, shortcut hints). The crew
  desktop: `F1`–`F4` focus the panels, `R` opens the roll panel; **SAFETY has no single-key shortcut** (no accidents).
- **No native browser dialogs.** Every confirm, picker and form is an in-page panel, sheet or drawer. It takes focus,
  makes the page behind it inert, and returns focus when it closes.
- **Two languages:** every string has its Spanish in `data-es` (labels on icon-only controls: `aria-label` +
  `data-es-label`). Spanish runs about 30% longer.
- **Accessibility:** WCAG 2.2 AA for all text in the default theme; color never the only signal (an icon or a word
  too; private comms are prefixed PRIVATE). `aria-live` on rolls, events, panics, demands, comms arrivals and the LOG.
- **Settings every page honors:** `html[data-contrast="high"]`, `html[data-fx="reduced"]` (no animation, also when the
  OS asks for reduced motion), `html[data-text="1|2|3"]`. The crew terminal adds `html[data-stress="0…20"]` for the
  stress feedback (§7.5).
- **Icons:** the approved 16 × 16 library, `data-icon="<id>"`, whole-pixel sizes (16, 32). The library already has what
  these pages need: `map.*` (deck, fog, grid, hide, range, recenter, reveal, ruler, zone, zoom_in, zoom_out, token_crew,
  token_npc, token_monster, token_prop, token_self), `env.*` (atmosphere, gravity, lights, power, pressure, radiation,
  temperature, toxic, vacuum), `evt.*` (airlock, alarm, broadcast, countdown, decompression, distress, hull_breach,
  power_loss, round, takeover, ticker), `aud.*` (bed, mute, stinger, stop_all, volume), `com.*` (channel, message,
  private, unread, uplink, latency, led, disconnected, crew_online), `saf.*`, `vit.*`, `roll.*`, `item.*`, `mod.nav`,
  `mod.log`, `mod.config`, `sys.*`. A missing one: draw a 16 × 16 stand-in in the same style and list it in README.
- **Content:** invent the sample data. Never copy text from the Mothership books, official art or the logo. Mechanic
  names are fine (Strength, Speed, Intellect, Combat; Sanity, Fear, Body; Health, Wounds, Stress; Marine, Android,
  Scientist, Teamster; panic, armor, cover). Where a pack supplies words (a panic entry's title and text, a wound's
  description, a class's ability), show a **slot** with obviously invented placeholder text ("ENTRY 07 · TITLE FROM
  THE PACK").
- **Diegetic copy:** UPPERCASE for chrome, labels and readouts; sentence case for help text. Diegetic codes
  (`NO SUCH VESSEL`, `NO CARRIER`) always paired with a plain-language line.
- **Numbers:** units always shown (M, CR, %, KPA, °C, G). Credits the Mothership way (`2.5KCR`). Gauges in discrete
  cells, never a smooth fill; Wounds as pips. A check succeeds **strictly under** its target: write targets as
  **`< 45`**, never `≤ 45`.

## 5 · Handoff format

Exactly as batch A:

```
crew/                         (batch C)            warden-b/                     (batch B)
  index.html                  review hub              index.html
  styles/tokens.css           batch A + a new block   styles/tokens.css
  styles/components.css       batch A + a new block   styles/components.css
  fonts/                      the same woff2 files    fonts/
  pages/C-01.html …           one file per page       pages/W-05.html … W-09.html
  pages/C-03-<overlay>.html   one file per overlay    pages/W-dock.html, W-03-later.html
  demo/demo.js                DEMO ONLY               demo/demo.js
  screenshots/<page>-<state>-<width>.png             screenshots/…
  README.md · NOTES.md                                README.md · NOTES.md
```

- Static HTML + CSS; JavaScript only in `demo/`. No external requests, no CSS frameworks.
- **States:** `<html data-states="a b c">`, the current one in `data-state`; elements shown only in some states carry
  `data-when="a b"` (or `data-when-not`). Review URL params: `?state=…&lang=es&fx=reduced&text=3&contrast=high`, plus
  `&stress=12` on crew pages.
- **Wiring marks:** `data-action` on everything clickable, `data-field` on every dynamic value, `data-list` on repeated
  items, `data-inert-when` on what an open panel blocks. **Use the names given here**; any you add, list in NOTES.md.
- Classes name what a thing is (`.crew-file`, `.fkey-bar`, `.takeover`), not how it looks.
- Crew screenshots at **390, 768, 1440 and 1920** wide (and 320 for the text-size-3 check); batch B at 1280, 1366,
  1440 and 1920.
- Feedback comes by page ID (`C-03`, `W-05`): keep the IDs in file names and titles.

---

## 6 · Shared crew concepts

**Character** (the player's own, full): name (≤ 40), pronouns (≤ 20), class, status (creating · active · unconscious ·
dying · dead · retired), stats Strength / Speed / Intellect / Combat and saves Sanity / Fear / Body (0–150), Health
current/max (cells), Wounds current/max (pips, max ≤ 10), Stress current and minimum (0–20), armor (name, PA, RD,
DESTROYED), bleeding per round, skills (name, tier trained +10 / expert +15 / master +20), weapons (name, damage
formula, wound type, anti-armor, shots / magazine, spare magazines, range adjacent / close / long / extreme, notes;
melee weapons have no magazine), inventory (name, quantity, notes, icon), trinket, patch, credits, conditions (name,
notes, source), High Score, personal notes (≤ 4000).

**Another player's character** (the roster view): only name, pronouns, class, status, Health, Wounds, Stress, armor,
bleeding, conditions, High Score, seat. Never their notes, skills, weapons, inventory or credits.

**SHEET LOCK** (the Warden's switch, on from START SESSION): while on, a player can still change their **trackables**
(Health, Stress, ammo, inventory, credits, conditions, notes) but not the **core fields** (stats, saves, class,
max values; skills, weapons and armor once the character is committed). Show locked fields with a padlock
(`act.lock`). A refused edit (`LOCKED`) visibly reverts.

**Rolls:** the server rolls. A check or save is a d100 (00–99) that succeeds strictly **under** the target (stat or
save + one skill's bonus). 90–99 always fails; doubles are critical; 00 always a critical success, 99 a critical
failure. [+] rolls twice and keeps the better result, [−] the worse; [+] and [−] together cancel. Any failure adds 1
Stress; a critical failure also makes a panic check due (the Warden decides when). Outcomes: CRIT SUCCESS · SUCCESS ·
FAILURE · CRIT FAILURE, each with its icon.

---

## 7 · Batch C · Crew terminal

### C-01 · Access · `/join` (`/?code=XXXXXX` lands here with the code filled)

**Purpose:** gain access to a ship's systems. Never a modal; under 3 seconds on a phone.

- **Boot sequence:** a short self-test that prints line by line (≈ 60–90 ms a line), skippable by tap or key, instant
  under REDUCE FX. Ends on the access form. Action `skip-boot`.
- **ACCESS CODE:** 6 cells, A–Z 0–9, upper-cased as typed, paste fills all six (field `access.code`).
- **CALLSIGN:** ≤ 40 characters (field `access.callsign`). "WARDEN" is reserved (it becomes CREW).
- **CONNECT** (`connect`) → **ACCESS GRANTED · CLEARANCE: CREW** → C-02, or straight to C-03 when the seat already has a
  character.
- **REJOIN:** a saved seat in this browser rejoins without code or callsign (action `rejoin`, field `access.savedRoom`).
  An invite link to a *different* room wins over the saved seat.

**States:** `booting` · `code` · `callsign` · `connecting` · `granted` · `error-no-such-vessel` (bad or old code, inline
`NO SUCH VESSEL`) · `error-full` (8 crew aboard) · `error-rate-limited` (too many failed codes: wait a minute) ·
`error-kicked` (this address was removed from this room: back in an hour) · `error-callsign` (callsign required) ·
`rejoin`.

### C-02 · Character: claim or create

**Purpose:** get a character into the seat. Shown after access when the seat has no living character, and again when
the player's character dies or retires.

- **Choice:** CLAIM a pre-rolled character (list `claimable`: name, class, Health, Stress, armor; action
  `claim-character`) or CREATE one (`create-character`). Empty claim list: say the Warden has none ready.
- **Creation wizard (phone):** the same nine steps as W-04-wizard, one per screen, the running sheet as a collapsible
  summary. Every die is rolled by the server **in the open** (the whole table sees each roll); show the dice landing.
  Field `wizard.step`; actions `wizard-back`, `wizard-next`:
  1. STATS: ROLL (`roll-stats`): 4 × 2d10+25.
  2. SAVES: ROLL (`roll-saves`): 3 × 2d10+10.
  3. CLASS: Marine · Android · Scientist · Teamster with their modifiers (from the pack); the Android picks one stat for
     −10, the Scientist one stat for +5 (`pick-class`, `pick-stat`).
  4. HEALTH: ROLL (`roll-health`): 1d10+10.
  5. SKILLS: the skill tree (trained → expert → master, lines showing prerequisites; a higher skill needs one of its
     prerequisites); the class's fixed skills pre-filled; its bonus choice offered (`toggle-skill`, `save-skills`).
     Without a catalog (the generic pack): typed rows, name + tier.
  6. KIT: LOADOUT (`roll-loadout`: d10 on the class's table; armor, weapons with ammo and items land on the sheet),
     TRINKET (`roll-trinket`, d100), PATCH (`roll-patch`, d100). Or FORGO THE LOADOUT for ×100 credits
     (`forgo-loadout`, only before the loadout is rolled). Without tables: typed by hand.
  7. CREDITS: ROLL (`roll-credits`): 2d10×10, or ×100 if the loadout was forgone.
  8. IDENTITY: name, pronouns.
  9. REVIEW → COMMIT (`commit-character`), held while a step is missing, each gap a link back to its step.

**States:** `choice` · `claim-empty` · one per wizard step (`step-stats` … `step-review`) · `manual-kit` · `committed`
(→ C-03). **Errors:** that character was just claimed by someone else (`NOT_CLAIMABLE`) · you already have a character
· roll the earlier step first · already rolled · the loadout was already decided · this content pack has no table ·
locked by SHEET LOCK.

### C-03 · Terminal · `/crew`

#### 7.1 Phone layout (390 × 844)

| Region | Contents | Wiring |
|---|---|---|
| **Status strip** (top) | character name or callsign · room code · session clock · uplink LED · visible timers (label + countdown) · **SAFETY** control (always reachable, violet) · CONFIG | fields `me.name`, `room.code`, `room.clock`, `conn.uplink`; list `timers` (`timer.label`, `timer.remaining`); actions `open-safety`, `open-config` |
| **Vitals strip** | Health cells `me.health` · Wound pips `me.wounds` · Stress with its minimum `me.stress` / `me.stressMin` · armor PA or DESTROYED `me.armor` · bleeding, if any `me.bleeding` · status word when not active `me.status` | — |
| **Program viewport** | one program at a time: CREW, NAV, COMMS, LOG (and CONFIG from the status strip) | — |
| **Function-key bar** (bottom, ≥ 56 px incl. safe area) | F1 CREW · F2 NAV · F3 COMMS (unread badge) · F4 LOG | action `open-program` with `data-program="crew|nav|comms|log"`; field `comms.unread` |

#### 7.2 Programs

- **CREW (F1)** · the character file and the roster.
  - Identity, vitals as above, stats and saves **each with ROLL** (`open-roll` with `data-key`), skills with their
    bonus, weapons (damage, shots / magazine, spare magazines; **FIRE** `fire-weapon`, disabled at 0; **RELOAD**
    `reload-weapon`, needs a spare magazine; melee weapons show **USE**; **ROLL DAMAGE** `roll-damage`, with [+]/[−]),
    inventory with item icons, trinket, patch, credits, conditions (chips), High Score, personal notes.
  - **REST SAVE** (`roll-rest`): against the worst save; a success lowers Stress by the ones digit (never below the
    minimum), a failure adds 1. The player's own Rest Save rolls straight (no [+]/[−]).
  - **Recover** (`recover`: restore Health, remove a Wound, stop the bleeding) and **edit trackables** (Health, Stress,
    ammo, inventory, credits, conditions, notes; `edit-trackable`, `save-sheet`). Locked core fields show the padlock.
  - **APPLY DAMAGE to myself** (`self-damage`), only when the Warden allows it: amount or formula, damage type (blunt,
    bleeding, gunshot, fire, gore), and the same step-by-step breakdown as the Warden's drawer before CONFIRM.
  - **Roster** (list `roster`): the other crew, public info only; a dying crewmate shows **CHECK VITALS**
    (`check-vitals`), which reveals their hidden death save to the table.
- **NAV (F2)** · the map, only what the Warden revealed.
  - Revealed zones (name, and their environment readings), visible tokens by kind (crew, NPC, monster, prop: color +
    icon + label), the player's **own token highlighted**; drag your own token when it isn't locked (`move-token`).
  - Pan by drag; zoom with buttons **and pinch**, integer steps 1×–4×, pixel-exact (`zoom-in`, `zoom-out`);
    RECENTER (`recenter`); a tap-drag **RULER** that shows metres and the range band (Adjacent < 1 m · Close ≤ 10 m ·
    Long ≤ 100 m · Extreme beyond) (`toggle-ruler`); a LEGEND (`toggle-legend`).
  - A newly revealed zone animates in (a scanline sweep and a ping; instant under REDUCE FX).
  - **States:** `no-map` (no deckplan yet) · `map` · `ruler` · `token-locked` (a move that reverts).
- **COMMS (F3)**
  - The player's channels (list `channels`: name, unread count; a closed channel stays readable, no composer) and the
    **private line to the Warden** (amber, marked PRIVATE). Messages (list `messages`: from, time, body); composer
    ≤ 500 characters (`send-message`). Players never see channels they aren't in.
  - **States:** `no-channels` (only the private line) · `channel` · `private` · `closed`.
- **LOG (F4)** · a plain-text history of everything that happened to the table, newest first: rolls, panics, events,
  reveals, comms arrivals, timers, Stress changes, damage and wounds, demands, joins and drops (with names), safety
  acknowledgements. Filters ALL · ROLLS · EVENTS · COMMS (`filter-log`). List `log` (`log.time`, `log.text`). It mirrors
  every on-screen notification, for screen readers.
- **CONFIG** (from the status strip): REDUCE FX (`toggle-fx`), STRESS FEEDBACK (`toggle-stress-feedback`), AUDIO mute
  and volume (`toggle-mute`, `set-volume`), LANGUAGE EN/ES (`set-lang`), HIGH CONTRAST (`toggle-contrast`), TEXT SIZE
  1/2/3 (`set-text`), a CONNECTION readout (uplink, latency, queued edits: `conn.latency`, `conn.queued`), RESYNC
  (`resync`), LEAVE ROOM (`leave-room` → an in-page confirm: the seat is given up, the character returns to the
  roster).

#### 7.3 Desktop layout (≥ 1024 px)

| Region | Contents |
|---|---|
| System bar | the phone's status strip, plus the environment telemetry (O2 %, pressure kPa, temperature °C, radiation, gravity g, power, lights: the global readings and the player's own zone) |
| Left column (≈ 420 px) | the CREW file |
| Centre (fluid) | NAV |
| Right column (≈ 380 px) | COMMS on top, LOG below |

`F1`–`F4` focus the panels; `R` opens the roll panel. Show 768 × 1024 as two panels (the program + LOG/COMMS).

#### 7.4 Overlays (one file each: `C-03-<name>.html`)

- **roll** · **Roll panel** (`R`, or ROLL on a stat or save): stat or save → optionally **one** of the character's
  skills → [+] / [−] toggles (they cancel) → the **target shown before rolling** (`roll.target`, written `< 45`) →
  ROLL (`roll-check`). Actions `pick-skill`, `toggle-adv`, `toggle-dis`, `cancel`.
- **result** · **Roll result:** the sheet dims but stays visible; the dice (both with [+]/[−], the kept one
  highlighted), the target, the outcome, the Stress change ("+1 STRESS", "−3 STRESS", or none: fields `roll.dice`,
  `roll.kept`, `roll.outcome`, `roll.stress`), and, on a critical failure, "PANIC CHECK PENDING". Dismisses after 6 s
  or on tap (`dismiss`). The same roll reads the same here, in the Warden's feed and in the LOG.
- **demand** · **Roll demanded** by the Warden: a takeover with the label, what to roll, whether a skill is allowed,
  [+]/[−] if granted, and one big ROLL (`answer-demand`; `pick-skill` when allowed). It survives a reload until
  answered. Fields `demand.label`, `demand.what`.
- **panic** · **PANIC:** full screen when the Warden confirms this character's panic check: the d20 against current
  Stress ("> STRESS 6" holds), HELD or PANIC, and on a panic the table entry's number with a pack slot for its title
  and text. Everyone else gets a LOG line, not the takeover.
- **wound** · a wound lands: the damage type, the d10 entry and a pack slot for its description; the vitals update.
- **event** · **Event takeover** (full screen) and **ticker** (a strip): headline (≤ 40), subline (≤ 60), body (≤ 400),
  severity warning or danger, hazard stripes made of **7 equal blocks** (never a gradient). Takeovers queue one at a
  time; tickers never block them; both dismissible (`dismiss-event`) and mirrored in the LOG.
- **no-signal** · **VITALS: NO SIGNAL:** the dying player's terminal goes to grey "dead hardware" while the death save is
  hidden; once someone CHECKS VITALS, the d10 result shows. Dead: the file goes grey with a way to C-02 (CREATE OR CLAIM
  A NEW CHARACTER).
- **disconnected** · grey overlay: queued edits, last sync, retry countdown with backoff, RETRY NOW (`retry-now`).
  Fields `conn.queued`, `conn.lastSync`, `conn.retryIn`.
- **room-lost** · final, never retried: KICKED (the Warden removed you), ROOM DELETED, LEFT (you left from another tab),
  REPLACED (you opened this seat on a fifth device or tab), each with its plain-language line and BACK TO HOME.
- **safety** · **SAFETY panel** (violet, striped; never red):
  - **X-CARD** "skip this content" and **PAUSE** "I need a break" (`send-xcard`, `send-pause`), each with an optional
    note (≤ 140, only the Warden reads it) and a **3-second UNDO** before it is sent (`undo-signal`). Anonymous: say
    so ("THE WARDEN NEVER SEES WHO"). States `sending` (the undo countdown) and `sent`.
  - **CHECK-IN** when the Warden opens one: GREEN / AMBER / RED (`answer-checkin` with `data-level`), once; then
    "ANSWERED". Players never see the tally.
  - **LINES & VEILS:** read the room's lists (lists `safety.lines`, `safety.veils`); SUGGEST one, anonymously
    (kind line or veil, ≤ 80 characters; `suggest-line`).
  - The table's acknowledgement shows as a ticker: "CONTENT SKIPPED", "TAKING A BREAK".
- **audio-chip** · "AUDIO · TAP TO ENABLE" (`enable-audio`), until the first tap unlocks sound.
- **offline** · the installed app opened with no connection: **NO CARRIER**, with RETRY.

#### 7.5 Stress feedback

As Stress rises the screen flickers and glitches more, never enough to hurt reading, and not at all under REDUCE FX or
STRESS FEEDBACK OFF. Drive it from `html[data-stress]` (0–20): nothing up to 4, growing to its maximum at 20. Show
it at 4, 12 and 20 in the review hub.

#### 7.6 C-03 states

`active` · `creating` (a character still in creation: the wizard) · `unconscious` · `dying` (NO SIGNAL) · `dead` ·
`sheet-locked` · `self-damage-on` · `encounter` (ROUND n in the status strip) · `timer-running` ·
`unread-comms` · `reconnecting` · `room-lost` · `offline`.

#### 7.7 Batch C sample data

Room "DEAD MAN'S SWITCH", code R7KQ2M, session 2, LIVE. You are **ORLA VANCE** (callsign WREN), Scientist, Health
11/14, Wounds 1/2, Stress 7 (minimum 2), armor 3 PA, a "Shaken" condition, two weapons (one melee), a stun baton, a
flare gun 2/3 with 1 spare magazine, 1.2KCR. Crew: a Marine at full Health, an Android bleeding 2, a Teamster dying.
One channel ENGINEERING plus the private line, two unread. A timer "REACTOR SCRAM 04:12" visible to all. Invent the
rest.

---

## 8 · Batch B · Warden console, remaining modules

Everything in batch A's frame stays (system bar, module rail, dock, keys `1`–`8`). These modules replace the "not yet
available" placeholders.

### W-05 · MAP · `/warden/room/:id/map`

- **SETUP mode** (`set-mode` `data-mode="setup|play"`):
  - **Upload a deckplan** (`upload-map`): PNG, JPEG, WebP or GIF, ≤ 8 MB, ≤ 8192 px a side (SVG refused). The browser
    slices it into 256 px tiles: show a progress bar (field `upload.progress`). Errors: wrong type · too big.
  - **Zone editor:** trace a polygon (3–64 points) with 8 px handles, snap to grid by default (`toggle-snap`), name
    (≤ 40), edit points, delete (`add-zone`, `save-zone`, `delete-zone`). List `zones`.
  - **Grid scale:** px per cell, metres per cell (`set-grid`); **range bands:** Adjacent, Close, Long thresholds in
    metres (`set-bands`).
  - While a session is live, geometry is **locked** (a notice; FORCE EDIT `force-geometry` with a confirm).
- **PLAY mode:**
  - **Reveal / hide** a zone in one click (`toggle-zone`), or many at once (`reveal-selected`, `hide-selected`,
    `reveal-all`). Revealed and hidden zones must read differently at a glance (fog `map.fog`).
  - **Tokens** (list `tokens`): place (`place-token`: kind crew / NPC / monster / prop, icon or glyph, label ≤ 24, the
    character it belongs to, hidden or visible), move by drag, lock (`lock-token`) and **LOCK ALL CREW**
    (`lock-all-crew`), hide / reveal (`hide-token`), remove (`remove-token`). Kind drives color. One selection shared
    by the map and the token list.
  - **Environment per zone** (`edit-zone-env`): the readings listed under W-07 · Environment.
- **Shared tools:** zoom 1×–4× pixel-exact, pan, RULER (metres + range band), the token list in sync with the map,
  and **PLAYERS SEE** (`toggle-player-view`): the fogged view exactly as the crew gets it.
- **States:** `no-map` · `uploading` · `setup` · `play` · `geometry-locked` · `player-view` · `error-upload`.

### W-06 · COMMS · `/warden/room/:id/comms`

- **Channels** (list `channels`: name ≤ 40, members, open or closed, unread): open one (`open-channel`: name, members
  from the seats), edit members (`edit-members`; takes effect at once), close (`close-channel`; members can still read
  it).
- **All traffic** (list `messages`: channel or PRIVATE, from, time, body), filterable by channel.
- **Composer:** to a channel or to one player's **private line** (amber, PRIVATE) (`set-recipient`, `send-message`,
  ≤ 500).
- **EXPORT** the log as plain text (`export-comms`).
- **States:** `no-channels` · `traffic` · `private` · `composing`.

### W-07 · EVENTS + AUDIO · `/warden/room/:id/events`

1. **Event broadcaster:**
   - Presets (list `presets`): ALARM, HULL BREACH, DECOMPRESSION, POWER LOSS, DISTRESS, AIRLOCK, each with its `evt.*`
     icon (`pick-preset`). A preset fills the composer; a preset may also set environment readings.
   - Composer: headline (≤ 40), subline (≤ 60), body (≤ 400), TAKEOVER or TICKER, WARNING or DANGER, a sound, targets
     (everyone or chosen crew) (`set-mode`, `set-severity`, `pick-sound`, `pick-targets`).
   - A **live preview** that renders exactly what the targeted players will see, at phone size (the batch C takeover
     and ticker). **BROADCAST NOW** (`broadcast-event`, danger) is **never the default focus**.
2. **Environment:** global readings and, per zone, overrides (`set-env` with `data-scope="global|<zone>"`):
   atmosphere (breathable · thin · toxic · corrosive · vacuum), O2 % (0–100), pressure kPa, temperature °C, radiation
   (0–10), gravity g, power (main · reserve · off), lights (on · emergency · off). Players see the global readings and
   those of revealed zones.
3. **Soundboard:** a looping **bed** (one at a time: `play-bed`, `stop-bed`) and one-shot **stingers** (`play-sting`),
   the procedural set (relay click, teletype tick, two-tone alarm, klaxon, static burst, motion-tracker ping, heartbeat;
   beds: engine hum, air handler) plus uploads (MP3 or OGG, ≤ 8 MB: `upload-sound`), a bus level (`set-level`) and
   **STOP ALL** (`stop-all`). The Warden's playback reaches every player; each player's own volume and mute always win.
4. **Timers:** label (≤ 40), duration, who sees it (Warden only · everyone), START (`start-timer`), PAUSE / RESUME
   (`pause-timer`), ±1:00 (`extend-timer`), STOP (`stop-timer`). List `timers` (`timer.label`, `timer.remaining`,
   `timer.visibility`, `timer.state`).

**States:** `compose` · `preview-takeover` · `preview-ticker` · `env` · `soundboard` · `uploading` · `timers`.

### W-08 · NOTES · `/warden/room/:id/notes`

- A full-page private editor (≤ 20 000 characters; field `notes.text`), autosaved: a status SAVING · SAVED hh:mm ·
  OFFLINE, QUEUED (`notes.status`). Never shown to players; kept across sessions.
- **Quick reference:** the game's mechanics in our own words (checks, Stress, panic, damage and wounds, death save,
  encounter rounds), in collapsible sections (`toggle-section`). Use invented placeholder wording; the real text is
  written later.
- **States:** `editing` · `saving` · `saved` · `offline`.

### W-dock · the dock's tabs (one file, `W-dock.html`)

Batch A showed them as "not yet available". Design them in the 312 px dock, under the pinned safety alerts:

- **COMMS:** the latest traffic (compact) and a one-line composer with its recipient; unread badge on the tab.
- **LOG:** the Warden's LOG: the table's history unfiltered by visibility (hidden rolls in grey with HIDDEN), newest
  first, filters ALL · ROLLS · EVENTS · COMMS. List `log`.
- **NOTES:** the same notes as W-08, compact, with its save status.

### W-03-later · the three OPS panels (one file, `W-03-later.html`)

Batch A showed these as "not yet available" in OPS. Fill them in **without changing the approved OPS layout**, which
must still fit 1280 × 800 with no page scroll:

- **Mini-map:** the live map; click a zone to reveal or hide it; drag tokens. Opens W-05 (`open-map`).
- **Timers:** the running timers with pause, ±1:00, stop; START TIMER opens a small form.
- **Quick events:** the six presets as buttons; each opens the broadcaster pre-filled (never broadcasts on one click).

### W-09 · REPLAY + archive · `/warden/room/:id/replay` (also from the registry's REPLAY)

- **Archive:** past sessions (list `sessions`: number, date, length, event count, deaths; `open-session`) and the fallen
  (list `fallen`: dead or retired characters with class and High Score).
- **Replay** of an ended session: a timeline of events to scrub (`scrub`), PLAY / PAUSE at 1× or 4× (`play`,
  `set-speed`), STEP back / forward (`step`), JUMP to the next roll, panic or event (`jump` with `data-to`), filters.
  The room shown at the cursor (crew vitals, map, rolls) is read-only. Safety signals appear only as anonymous markers.
- The whole screen in the **offline, read-only style**, so it can never be mistaken for live play; a constant "REPLAY ·
  SESSION n · hh:mm" label.
- Show RESUME FROM HERE and EXPORT TRANSCRIPT as "later" (disabled, with the word).
- **States:** `archive` · `archive-empty` · `replay` · `playing` · `paused`.

### Batch B sample data

The batch A room "DEAD MAN'S SWITCH". A deckplan "MV KESTREL · DECK B" with eight zones (two revealed), five tokens
(three crew, one NPC, one hidden monster). Channels ENGINEERING and BRIDGE. A timer "REACTOR SCRAM" visible to all. Two
past sessions, one death. Invent the rest.

---

## 9 · Before you hand it back

- [ ] `tokens.css` and `components.css` extend batch A's files in a new marked block; nothing existing changed.
- [ ] Every page, overlay and state in §7 (batch C) or §8 (batch B) exists under the exact names given.
- [ ] Every clickable element has its `data-action`, every dynamic value its `data-field`, every repeated item its
      `data-list`; additions listed in NOTES.md.
- [ ] Every string has `data-es`; nothing clips in Spanish, at text size 3, or (crew) at 320 px wide.
- [ ] Crew: touch targets ≥ 44 px, phone text and inputs ≥ 16 px, SAFETY reachable from every screen, the F-key bar
      clear of the safe area.
- [ ] Danger only where §3 allows it; safety unmistakably violet; offline grey for replay, dead and disconnected;
      color never alone; targets written `< n`.
- [ ] REDUCE FX stills everything (boot, reveals, stress feedback); HIGH CONTRAST covered.
- [ ] Screenshots at the sizes in §5; an `index.html` review hub; README.md and NOTES.md.
- [ ] No rulebook text, no external requests, no frameworks.
