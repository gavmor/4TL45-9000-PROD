# 4TL45-9000 · Warden console · design brief

> **For Andrés:** give the design agent this file, plus two folders from the repo: `docs/design/v2/public/` (the
> delivered public pages: the style to extend) and `docs/assets/icons/` (the approved icon library; `ICONS.md` lists
> the IDs). Ask for **batch A** first. When it comes back, put it in `docs/design/v2/warden/` and tell the developer.

---

## 1 · Your task

You are designing the **Warden console** of 4TL45-9000: a desktop web app a game master uses to run a tabletop horror
session in real time. Deliver **static HTML + CSS** pages that show every state listed here. A developer will
port your CSS **unchanged** and wire the behavior to an existing server, so:

- the **look is yours** (within the style you extend, §3);
- the **content, actions and states are fixed** (§6–§8): every one listed must appear, under the exact names given.

Deliver in two batches. **Batch A now:** the frame, W-00, W-01, W-02, W-03 (with its dialogs), W-04 (with the creation
wizard) and W-10. **Batch B later:** W-05 to W-09 (§9).

## 2 · The product

4TL45-9000 ("ATLAS-9000") is an unofficial companion app for the tabletop RPG *Mothership® 1e* (sci-fi horror). One
**Warden** (the game master) runs a session from a laptop or desktop. Up to **8 players** join from their phones with a
6-character room code. The app keeps the character sheets, rolls every die on the server (players and the table see the
results), applies the game's rules (Stress, panic, damage, wounds, death), and gives the table safety tools.
Tagline: *"YOUR SHIP SYSTEMS ARE ONLINE. TRY NOT TO DIE."*

The Warden console is a **dashboard for running the game live**: dense, calm, readable at a glance, fast by keyboard.
Players never see it.

## 3 · Decisions already made

1. **Extend the delivered "Night watch" style** from `docs/design/v2/public/`: same `tokens.css` and `components.css`,
   Barlow + Barlow Condensed, square hairline frames. **Add** tokens and components; never change or remove existing
   ones (the public pages are built on them). A denser console spacing scale is welcome, built from the same tokens.
2. **Batch A first** (§1).
3. **The character creation wizard is designed here, for desktop** (inside W-04). The crew batch will adapt it to phones
   later.

## 4 · Rules for every page

- **Desktop only.** Design at **1440 × 900**. Must work at **1280 × 800, 1366 × 768 and 1920 × 1080**. Below 1280 px
  wide, only W-00 shows. OPS (W-03) fits with **no page scroll** at every size; its panels scroll inside.
- **Keyboard first.** Every action reachable by keyboard; a visible focus ring; `1`–`8` switch modules; `Esc` closes the
  open panel; show shortcut hints next to their actions. Propose any further shortcuts and list them in W-10.
- **No native browser dialogs.** Every confirm, picker and form is an in-page panel or drawer. It takes focus, makes the
  page behind it inert, and returns focus when it closes.
- **Two languages.** Every UI string has its Spanish text in a `data-es` attribute, as in the public pages. Spanish runs
  about 30% longer: leave room. No text inside images.
- **Accessibility:** WCAG 2.2 AA contrast for all text; body text ≥ 14 px, labels ≥ 12 px; color never the only signal
  (pair it with an icon or a word). Live areas (prompts, roll feed, safety alerts) are marked `aria-live`.
- **Settings every page honors:** `html[data-contrast="high"]`, `html[data-fx="reduced"]` (no animation; also when the
  OS asks for reduced motion), `html[data-text="1|2|3"]` (text size; nothing clips at size 3).
- **State colors** (already in `tokens.css`): nominal `--c-nominal`, warning `--c-warning` (also private things),
  danger `--c-danger` (**only** panic, destructive or broadcast actions, and the prompt queue), offline `--c-offline`
  (disconnected, dead, hidden rolls, disabled, replay). **Safety** `--c-safety` (violet, striped) is reserved for safety
  alerts and must look different from danger.
- **Icons:** the approved 16 × 16 library, inlined with `data-icon="<id>"` (IDs in `ICONS.md`, for example
  `vit.stress`, `roll.panic`, `roll.success`, `com.disconnected`, `act.delete`, `act.lock`, `act.add`, `sys.clock`,
  `sys.warden`, `mod.replay`). Whole-pixel sizes only (16, 32). If an icon is missing, use a glyph or a word and list the
  gap in your README.
- **Content:** invent the sample data (ship names, callsigns, characters). Never copy text from the Mothership books,
  official art or the logo. Mechanic names are fine: Strength, Speed, Intellect, Combat; Sanity, Fear, Body; Health,
  Wounds, Stress; Marine, Android, Scientist, Teamster; panic, armor, cover.

## 5 · Handoff format (exactly as for the public pages)

```
warden/
  index.html               review hub: every page and state at 1440 × 900, with a state switcher
  styles/tokens.css        the public file, extended
  styles/components.css    the public file, extended
  pages/W-frame.html       the frame alone (if clearer than inside each page)
  pages/W-00.html … W-04.html, W-10.html
  pages/W-03-damage.html   one file per dialog: W-03-damage, W-03-demand, W-03-panic, W-03-roll
  pages/W-04-wizard.html   the creation wizard
  demo/demo.js             DEMO ONLY: state / language / FX / text-size switcher (not kept)
  screenshots/<page>-<state>-<width>.png   at 1280, 1366, 1440 and 1920 wide
  README.md                fonts, new tokens and components, icons used and gaps, open questions
  NOTES.md                 one section per page: purpose, layout, states, wiring, notes (as in the public NOTES.md)
```

- **Static HTML + CSS.** JavaScript only in `demo/` for switching states. No external requests (no CDNs, no hosted
  fonts), no CSS frameworks: plain CSS with custom properties.
- **States:** list a page's states on `<html data-states="a b c">`, the current one in `data-state`. Elements shown only
  in some states carry `data-when="a b"` (or `data-when-not`). Review URL params as before:
  `?state=…&lang=es&fx=reduced&text=3`.
- **Wiring marks:** `data-action="…"` on everything clickable, `data-field="…"` on every dynamic value, `data-list="…"`
  on repeated items. **Use the names given in §6–§8.** If you need more, add them in the same style and list them in
  NOTES.md.
- **Classes** name what a thing is (`.crew-card`, `.prompt`, `.btn--danger`), not how it looks.
- **Feedback** will be given by page ID (`W-03`), so keep the IDs in file names and titles.

## 6 · The frame (every page inside a room)

| Region | Contents | Wiring |
|---|---|---|
| **System bar** (top) | product mark · room name · invite code with COPY and QR · session number · session clock · status LOBBY / LIVE / ENDED · crew online n/8 · connection quality · **safety indicator** (count waiting) · EN/ES · menu (registry, settings, sign out) | fields `room.name`, `room.code`, `room.session`, `room.clock`, `room.status`, `room.crewOnline`, `conn.quality`, `safety.waiting`; actions `copy-code`, `show-qr`, `set-lang`, `open-registry`, `open-settings`, `sign-out` |
| **Module rail** (left, collapsible) | OPS `1` · CREW `2` · MAP `3` · COMMS `4` · EVENTS `5` · NOTES `6` · REPLAY `7` · ROOM `8`. Batch-B modules (MAP, COMMS, EVENTS, NOTES, REPLAY) show as **not yet available** (disabled, with a word) | action `open-module` with `data-module="ops"` etc.; `toggle-rail` |
| **Main area** | the current module | — |
| **Dock** (right) | pinned **safety alerts** on top, then tabs COMMS / LOG / NOTES (batch B content: show as not yet available) | list `safety.signals` |

**Safety alerts** (the most important element of the frame): a player pressed **X-CARD** ("skip this content") or
**PAUSE** ("I need a break"). Anonymous: never show who. It may carry a note (≤ 140 characters) only the Warden sees.
It stays pinned until the Warden acknowledges it with **SKIPPED** (X-card) or **BREAK** (pause); several can queue.
Fields `signal.kind`, `signal.note`, `signal.time`; actions `ack-skipped`, `ack-break`.

**Frame states:** `connected` · `reconnecting` (a grey overlay over the main area: queued edits, last sync time, retry
countdown, RETRY NOW; fields `conn.queued`, `conn.lastSync`, `conn.retryIn`; action `retry-now`) · `room-lost` (the
room was deleted elsewhere or the session expired: say why, BACK TO REGISTRY) · `safety-alert` (one or more waiting).

## 7 · Batch A pages

### W-00 · Screen too small

"WARDEN CONSOLE REQUIRES A DESK DISPLAY ≥ 1280 PX", CONTINUE ANYWAY, BACK TO HOME. Actions `continue-anyway`,
`go-home`. Single state.

### W-01 · Vessel registry · `/warden`

**Purpose:** the Warden's rooms. It's the only way a Warden enters a room (never with the code).

- **Each room** (list `rooms`): name `room.name` · mode ONE-SHOT or CAMPAIGN `room.mode` · status LOBBY / LIVE / ENDED
  `room.status` · sessions played `room.sessions` · crew n/8 `room.crew` · last activity `room.lastActive` · KEPT badge
  `room.kept` · for unkept one-shots, an **expiry countdown** (24 h after the last activity) `room.expiresIn`.
  Actions `enter-room`, `replay-room` (disabled in batch A, "coming later"), `delete-room` → confirm panel naming the
  room → `confirm-delete-room` / `cancel`.
- **NEW ROOM** (`new-room`): a panel with name (1–60 characters) and mode; `create-room`, `cancel`.
- **Sign-in nudge:** when the Warden has no email, a banner: these rooms live in this browser only; SIGN IN keeps them
  across devices (`sign-in`).

**States:** `loading` · `empty` (first room: explain what a room is) · `list` · `creating` · `confirm-delete` ·
`error` (couldn't load; `retry`) · `rate-limited` (too many new rooms: try again later) · `anonymous` (with the nudge).

### W-02 · ROOM / lobby · `/warden/room/:id/room`

**Purpose:** set the table up and manage it between scenes.

- **Invite:** the big 6-character code `room.code`, COPY LINK (`copy-link`), QR (`show-qr`), REGENERATE CODE
  (`regenerate-code` → confirm: the old code stops working).
- **Seats** (list `seats`, up to 8): callsign `seat.name`, character `seat.character` (or "no character yet"), online /
  offline `seat.connected`. RENAME (`rename-seat`; never "WARDEN"), KICK (`kick-seat` → confirm: the seat leaves, its
  character returns to the roster, that address can't rejoin this room for 1 h).
- **Session:** START SESSION (`start-session`; turns SHEET LOCK on) / END SESSION (`end-session` → panel: every seated
  character still in play is ticked to gain +1 High Score, the Warden can untick; for one-shots a KEEP ROOM option;
  `confirm-end-session`).
- **KEEP** toggle (`toggle-keep`, one-shots only): exempts the room from expiry.
- **Room settings:** SHEET LOCK (`toggle-sheet-lock`), PLAYERS MAY DAMAGE THEMSELVES (`toggle-self-damage`), DEFAULT
  ROLL VISIBILITY open / Warden-only (`set-roll-visibility`).
- **Safety tools:**
  - **Lines & veils:** two editable lists (lines: never in the game; veils: off screen), up to 30 each, 80 characters
    per entry. Lists `safety.lines`, `safety.veils`; actions `add-line`, `add-veil`, `remove-entry`, `save-lists`.
  - **Suggestions** from players, anonymous (list `safety.suggestions`: kind line or veil, text): `accept-suggestion`
    (adds it to its list) or `dismiss-suggestion`.
  - **CHECK-IN:** `open-checkin` starts one; the tally green / amber / red fills as answers arrive (fields
    `checkin.green`, `checkin.amber`, `checkin.red`); `close-checkin`. Players only see that a check-in is open, never
    the tally.

**States:** `lobby` · `live` · `ended` · `no-players` · `seat-offline` · `confirm-regenerate` · `confirm-kick` ·
`end-session` · `checkin-open`. **Errors** (inline): a session is already running · no session is running · KEEP is
for one-shots only · the room is full (8).

### W-03 · OPS · `/warden/room/:id/ops` (the default live view)

**Purpose:** everything the Warden needs during play, on one screen.

- **Crew vitals** (list `crew`, one card per character in play):
  name `crew.name`, class `crew.class`, Health current/max as cells `crew.health`, Wounds as pips `crew.wounds`, Stress
  and its minimum `crew.stress` / `crew.stressMin` (0–20), armor AP or DESTROYED `crew.armor`, bleeding per round
  `crew.bleeding`, conditions as chips (list `crew.conditions`), status active · unconscious · dying · dead · retired
  `crew.status`, connection LED `crew.connected`, and **DEATH SAVE PENDING** `crew.deathSave`: a hidden die, shown as
  an unknown, never a number, with CHECK VITALS (`check-vitals`).
  Quick actions per card: `open-damage`, `stress-up`, `stress-down`, `open-demand`, `open-panic`, `recover`,
  `edit-character`.
- **Prompts** (list `prompts`; the only danger-colored panel; they never time out; a count in the header). Each prompt
  names its character and kind, and has CONFIRM (`confirm-prompt`), ADJUST (`adjust-prompt`) and HOLD (`hold-prompt`:
  drops it, nothing is rolled). Kinds:
  - **Panic due** (after a critical failure, or one the Warden called): CONFIRM rolls the panic check in the open.
  - **Panic result:** the table entry number, its title and text, and its **effects as chips**.
  - **Wound:** damage type and entry, the injury, its effects as chips.
  - **Death save revealed:** the d10 result and its outcome, effects as chips.
  - **Trauma:** a class reaction (for example, a Marine's panic makes the crew close to them roll Fear).
  - **Stress overflow** (Stress past 20): pick which stat or save loses the excess (`pick-score`).
  - **Effect chips** (ADJUST edits them: change an amount, remove a chip, add one): Stress ±N or ±dice, Minimum Stress
    ±N, Max Wounds ±N, Max Health ±N, a stat or save ±N, bleeding +N, a condition (name and notes), [+]/[−] on some
    rolls for a while, a death save (now, or in 1d10 rounds), a status (unconscious, dying, dead, retired), a note.
  - **Errors:** pick a stat or save first · the sheet holds 20 conditions at most (remove one first).
- **Roll feed** (list `rolls`, the last 50, newest first): who `roll.actor`, what `roll.label`, dice `roll.dice`, kept
  die, target `roll.target`, outcome CRIT SUCCESS / SUCCESS / FAILURE / CRIT FAILURE `roll.outcome`, Stress change, a
  table reference when a table was read `roll.table`. **Hidden** Warden rolls look offline and say HIDDEN. Filters
  (`filter-rolls`): ALL · CHECKS · SAVES · PANIC · DAMAGE · CREATION · WARDEN. Click a roll for its detail
  (`open-roll`).
- **Encounter:** START ENCOUNTER (`start-encounter`) → ROUND n (`encounter.round`) → ADVANCE ROUND (`advance-round`:
  every bleeding character takes their bleeding as damage) → END ENCOUNTER (`end-encounter`).
- **Warden dice:** a formula field `dice.formula` (`2d10+3`, `d100`, `1d5x10`; up to 10 dice of 2–100 sides), HIDDEN /
  OPEN toggle (`set-dice-visibility`), ROLL (`roll-dice`). Invalid formula: inline error.
- **Batch-B panels, designed but shown "not yet available":** mini-map, timers, quick events.

**States:** `lobby` (no session yet: the cards show, live actions disabled) · `live` · `encounter` · `prompts-waiting` ·
`prompts-empty` · `death-save-pending` · `character-dying` · `character-dead` · `reconnecting`.

#### W-03 dialogs (one file each)

- **W-03-damage · Apply damage:** targets (one or more crew; list `targets`), amount **or** a formula (one roll for every
  target, in the open), damage type blunt · bleeding · gunshot · fire · gore, ANTI-ARMOR, cover (none, or a preset with
  its AP and DR), mode: normal or WOUND DIRECTLY (skips armor and Health). A **live breakdown** before CONFIRM, per
  target: Damage Reduction → cover → armor (each stops damage below its AP, unless anti-armor) → Health →
  wounds (each wound rolls on its table; damage carries over) → a hidden death save at max Wounds. Actions
  `confirm-damage`, `cancel`. States `form`, `formula`, `breakdown`, `stopped-by-armor`, `lethal`.
- **W-03-demand · Demand a roll:** targets (chosen crew or everyone in play), what: a stat, a save, or a rest save; skill
  allowed or not; [+] / [−]; a label. After sending, the same panel lists who has rolled and their outcomes (list
  `demand.answers`). Actions `send-demand`, `cancel`. States `form`, `waiting`, `answered`. Errors: nobody is in play ·
  50 demands are already pending.
- **W-03-panic · Call a panic check:** targets (or everyone) and a reason. Actions `call-panic`, `cancel`.
- **W-03-roll · Roll detail:** each die, the kept one, target, skill, advantage, outcome, Stress change, and the table
  entry it read. Action `close`.

### W-04 · CREW · `/warden/room/:id/crew`

- **Roster** (list `roster`): name, class, status creating · active · unconscious · dying · dead · retired, seat or
  UNASSIGNED, CLAIMABLE badge. Filters (`filter-roster`): IN PLAY · ROSTER · ARCHIVED (dead or retired).
- **Character editor** (the Warden can edit anything, any time; `save-character`): name (≤ 40), pronouns (≤ 20),
  class; stats Strength, Speed, Intellect, Combat and saves Sanity, Fear, Body (0–150); Health and Wounds
  (current/max); Stress and its minimum; armor (name, AP, DR, DESTROYED); **skills** (name, tier trained / expert /
  master); **weapons** (name, damage formula, wound type, anti-armor, shots / magazine capacity, spare magazines, range
  adjacent / close / long / extreme, notes); **inventory** (name, quantity, notes, icon); trinket; patch; credits;
  **conditions** (name, notes, where it came from); High Score; notes. Errors: a current value above its max · a skill
  not in the catalog, or at the wrong tier · a skill missing its prerequisite.
- **Actions:** NEW CHARACTER (`new-character` → the wizard), ASSIGN TO SEAT / UNASSIGN (`assign-seat`; error: that seat
  already has a live character), MARK CLAIMABLE (`toggle-claimable`), SET STATUS dead / retired and back
  (`set-status`, with a confirm).

**States:** `empty` · `list` · `editing` · `saving` · `locked` (SHEET LOCK on: which fields are locked for players).

#### W-04-wizard · Character creation (desktop)

The Warden runs it for a seat or as a pre-rolled crew member. **Every die is rolled by the server, in the open, one step
at a time;** show the dice landing on each step, and the running sheet on the side. Steps (`wizard.step`):

1. **STATS:** ROLL (`roll-stats`): 4 × 2d10+25.
2. **SAVES:** ROLL (`roll-saves`): 3 × 2d10+10.
3. **CLASS:** pick Marine · Android · Scientist · Teamster, showing each one's modifiers; the Android picks one stat for
   −10, the Scientist one stat for +5 (`pick-class`).
4. **HEALTH:** ROLL (`roll-health`): 1d10+10.
5. **SKILLS:** a picker over the **skill tree**, three columns trained → expert → master, with lines showing which
   skills lead to which; taking an expert or master skill needs one of its prerequisites. The class's fixed skills are
   pre-filled; its bonus choice is offered (for example "1 expert or 2 trained"). (`toggle-skill`, `save-skills`.)
6. **KIT:** LOADOUT (`roll-loadout`: d10 on the class's table; the kit lands as armor, weapons with ammo, and items),
   TRINKET (`roll-trinket`, d100), PATCH (`roll-patch`, d100).
7. **CREDITS:** ROLL (`roll-credits`): 2d10×10, or ×100 if the loadout is forgone (`forgo-loadout`; only before the
   loadout is rolled).
8. **IDENTITY:** name, pronouns.
9. **REVIEW → COMMIT** (`commit-character`).

States: one per step, plus `manual-kit` (a content pack without tables: skills, loadout, trinket and patch are typed by
hand) and `committed`. Errors: roll the earlier step first · already rolled · that pick isn't offered · something is
missing before COMMIT · the loadout was already decided (by a ×100 credits roll) · this content pack has no table.

### W-10 · Settings · `/warden/settings`

REDUCE FX (`toggle-fx`), HIGH CONTRAST (`toggle-contrast`), TEXT SIZE 1 / 2 / 3 (`set-text`), LANGUAGE (`set-lang`),
audio volume and mute (`set-volume`, `toggle-mute`), and the **keyboard shortcut sheet**. Single state.

## 8 · Sample data to use

A one-shot room "DEAD MAN'S SWITCH" (code R7KQ2M, session 2, LIVE, 4 of 8 online) and a campaign "THE LONG DARK" (LOBBY,
kept). Crew: a Marine at full Health with Stress 6; an Android with 1 Wound, bleeding 2 and a condition; a Scientist
**dying with a death save pending**; a Teamster offline. Prompts waiting: a panic result and a wound. One X-CARD alert
waiting with a short note. Invent the rest.

## 9 · Batch B (later; same rules, separate delivery)

- **W-05 MAP:** SETUP (deckplan image upload with progress; zone polygons with handles, snap to grid, names; grid scale
  in px and metres per cell; range bands) and PLAY (reveal or hide zones, one or many; tokens crew / NPC / monster /
  prop with icon and label, move, lock, LOCK ALL CREW, hide, remove; per-zone environment readings). Shared: zoom 1×–4×
  pixel-exact, pan, ruler (metres and range band), token list synced with the map, a "players see" preview. States: no
  map, uploading, setup, play, geometry locked while live.
- **W-06 COMMS:** channels (open, close, members), all traffic, a composer to a channel or a player's **private line**
  (warning-colored, PRIVATE), unread counts, EXPORT.
- **W-07 EVENTS + AUDIO:** event presets and a composer (headline ≤ 40, subline ≤ 60, body ≤ 400; TAKEOVER or TICKER;
  warning or danger; sound; targets), a live preview of what players will see (BROADCAST NOW never has default focus);
  environment readings, global and per zone (atmosphere, O2 %, pressure, temperature, radiation, gravity, power,
  lights); a soundboard (ambient loop, one-shot stingers, uploads, level, STOP ALL); timers (label, time, who sees it,
  pause, ±1:00, stop).
- **W-08 NOTES:** private notes (autosave, never shown to players) and a quick reference of the mechanics.
- **W-09 REPLAY + archive:** past sessions (date, length, events, deaths) and fallen characters with their High Score;
  a timeline to scrub, 1× / 4×, step, jump to the next roll, panic or event, filters; the whole screen read-only in the
  offline style.

## 10 · Before you hand it back

- [ ] `tokens.css` and `components.css` extend the public files; nothing existing changed or removed.
- [ ] Every page and dialog in §1 exists, with every state in §6–§7 under the exact names given.
- [ ] Every clickable element has its `data-action`, every dynamic value its `data-field`, every repeated item its
      `data-list`, with the names from this brief.
- [ ] Every string has `data-es`; nothing clips in Spanish or at text size 3.
- [ ] Keyboard: focus ring everywhere, `1`–`8`, `Esc`, shortcut hints; panels trap and return focus.
- [ ] Danger only where §4 allows it; safety alerts unmistakably different; color never alone.
- [ ] OPS fits 1280 × 800 with no page scroll.
- [ ] Screenshots at 1280, 1366, 1440 and 1920 wide; `index.html` review hub; README.md and NOTES.md.
- [ ] No rulebook text, no external requests, no frameworks.
