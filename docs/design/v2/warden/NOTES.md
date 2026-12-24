# 4TL45-9000 · Warden console · batch A · NOTES

One section per page. **States** are the values of `<html data-states>`; elements shown only in some states carry
`data-when` / `data-when-not`. **Wiring** lists the brief's names plus any I added (marked *added*). Any element that
blocks the page behind an open panel carries `data-inert-when="<states>"`, so the developer knows what to make inert.

Shared across the frame and every room page:

- Every string has `data-es`. Labels on icon-only controls use `aria-label` + `data-es-label`. Tooltips use
  `title` + `data-es-title`, and placeholders use `data-es-placeholder`.
- Live areas use `aria-live`: prompts, roll feed, safety alerts, demand answers, the wizard stage and the check-in
  tally.
- *Added* frame actions: `toggle-menu` (system bar menu), `focus-safety` (the system bar's safety indicator jumps to
  the pinned alerts), `open-dock-tab` (COMMS / LOG / NOTES tabs, `data-tab`).
- *Added* prompt fields, repeated on every room page because the dialogs sit on top of OPS: `prompts.count`,
  `prompt.kind`, `prompt.character`, `prompt.ref`, `prompt.entry`, `prompt.text`, `prompt.time`; list
  `prompt.effects`; and `dice.result` (the last Warden roll).

---

## W-frame · Frame

**Purpose:** the shell around every room page: system bar, module rail, main area and dock.

**Layout:**
- A CSS grid: system bar on top, rail on the left (176 px, or 64 px collapsed), main area, and dock on the right
  (312 px).
- The safety alerts are pinned at the top of the dock, above the COMMS / LOG / NOTES tabs. Those tabs show "not yet
  available" in batch A.
- The rail shows MAP, COMMS, EVENTS, NOTES and REPLAY disabled, with the word LATER, the hatch and their key hint.

**States:**
- `connected`
- `reconnecting`: a grey overlay over the main area only. The rail and dock stay usable, so safety can still be
  acknowledged.
- `room-lost`: a full panel with the reason and BACK TO REGISTRY.
- `safety-alert`: two signals queued (X-CARD with a note, then PAUSE). The system-bar indicator turns striped violet
  with the count.
- `menu-open`: registry, settings, sign out.
- `qr-open`: the invite QR panel.

**Wiring:**
- Fields: `room.name`, `room.code`, `room.session`, `room.clock`, `room.status`, `room.crewOnline`, `conn.quality`,
  `safety.waiting`, `conn.queued`, `conn.lastSync`, `conn.retryIn`; *added* `room.lostReason`, `room.link`, `room.qr`.
- Actions: `copy-code`, `show-qr`, `set-lang` (`data-lang`), `open-registry`, `open-settings`, `sign-out`,
  `open-module` (`data-module="ops|crew|map|comms|events|notes|replay|room"`), `toggle-rail`, `retry-now`,
  `ack-skipped`, `ack-break`, `copy-link`, `close`.
- List `safety.signals`, with fields `signal.kind`, `signal.note`, `signal.time`.

**Notes:**
- Signals never show who sent them: each carries `saf.anonymous` and "ANONYMOUS · NEVER SHOWS WHO".
- The note sits in a dashed box marked "ONLY YOU SEE THIS".
- ACK buttons are the only filled violet controls in the product.

## W-00 · Screen too small

**Purpose:** shown below 1280 px wide instead of any console page.

**Layout:** one centered panel. It has the heading, a ruler showing this window's width against 1280 px (field
`viewport.width`, *added*), one paragraph saying why, and the two actions.

**States:** `default`.

**Wiring:** `go-home`, `continue-anyway`.

**Notes:** CONTINUE ANYWAY should set a session flag and load the console as is.

## W-01 · Vessel registry · `/warden`

**Purpose:** the Warden's rooms. This is the only way into a room.

**Layout:**
- A page head with NEW ROOM (`N`), then a 3-column grid of room cards.
- Each card shows: mode tag, status, KEPT tag, name, sessions / crew / last active, the expiry line, then ENTER,
  REPLAY · LATER (disabled) and DELETE.
- Unkept one-shots show the countdown. Under 6 h the countdown turns amber.

**States:**
- `list`
- `loading`: three skeleton cards.
- `empty`: what a room is, with NEW ROOM.
- `creating`: the NEW ROOM modal.
- `confirm-delete`: names the room.
- `error`: RETRY.
- `rate-limited`: with the retry countdown, *added* field `registry.retryIn`.
- `anonymous`: the sign-in nudge banner, plus "NOT SIGNED IN · THIS BROWSER ONLY" in the bar.

**Wiring:**
- List `rooms`, with fields `room.name`, `room.mode`, `room.status`, `room.sessions`, `room.crew`, `room.lastActive`,
  `room.kept`, `room.expiresIn`.
- Actions: `enter-room`, `replay-room` (disabled), `delete-room`, `confirm-delete-room`, `cancel`, `new-room`,
  `create-room`, `sign-in`, `retry`.
- *Added:* `set-room-mode` (`data-mode`) and fields `newRoom.name`, `newRoom.mode`, `warden.name`.

**Notes:**
- The name field counts characters (1–60) and CREATE ROOM is the form's submit.
- DELETE is the danger outline; the confirm uses a solid danger button, with CANCEL focused first.

## W-02 · ROOM / lobby · `/warden/room/:id/room`

**Purpose:** set the table up and manage it between scenes.

**Layout:** two columns, a wide one on the left and a narrow one on the right.
- Row 1: invite (6 framed code cells, COPY LINK `L`, QR `Q`, REGENERATE CODE) | session (number, status, START /
  END, KEEP).
- Row 2: seats (8 rows) | room settings.
- Row 3: lines & veils | suggestions and CHECK-IN.

**States:**
- `lobby`, `live` (SHEET LOCK on), `ended` (START SESSION 03).
- `no-players`: all 8 seats open, with guidance.
- `seat-offline`: DRAYMAN highlighted, with when he was last seen.
- `confirm-regenerate`, `confirm-kick` (the three consequences as a list).
- `end-session`: one tick per seated character showing High Score n → n+1, plus KEEP ROOM.
- `checkin-open`: the tally bar and the four counts.
- `rename-seat`: inline; shows the "WARDEN" error.
- The four inline errors as states: `error-session-running`, `error-no-session`, `error-keep-campaign`,
  `error-room-full`.

**Wiring:**
- Fields: `room.code`, `room.session`, `room.status`, `room.clock`, `room.expiresIn`, `room.kept`, `room.crewOnline`,
  `checkin.green`, `checkin.amber`, `checkin.red`.
- List `seats`, with fields `seat.name`, `seat.character`, `seat.connected`.
- Lists `safety.lines`, `safety.veils`, `safety.suggestions`.
- Actions: `copy-link`, `show-qr`, `regenerate-code`, `rename-seat`, `kick-seat`, `start-session`, `end-session`,
  `confirm-end-session`, `toggle-keep`, `toggle-sheet-lock`, `toggle-self-damage`, `set-roll-visibility`
  (`data-visibility="open|warden"`), `add-line`, `add-veil`, `remove-entry`, `save-lists`, `accept-suggestion`,
  `dismiss-suggestion`, `open-checkin`, `close-checkin`.
- *Added actions:* `confirm-regenerate`, `confirm-kick`, `toggle-high-score`.
- *Added fields:* `seat.lastSeen`, `room.sheetLock`, `room.selfDamage`, `room.rollVisibility`, `safety.newLine`,
  `safety.newVeil`, `suggestion.kind`, `suggestion.text`.
- *Added list:* `endSession.characters`.

**Notes:**
- Players see the lines & veils lists, never the check-in tally (both are stated on screen).
- Lines & veils counters show n / 30, with an 80-character limit per entry.
- KEEP is only offered for one-shots; on a campaign, the toggle shows `error-keep-campaign`.

## W-03 · OPS · `/warden/room/:id/ops`

**Purpose:** everything the Warden needs during play, on one screen. It never scrolls the page; panels scroll
inside.

**Layout:**
- Left column: the crew grid (2 × 2 cards at 1440), then a tools row: ENCOUNTER, WARDEN DICE, and a one-line strip
  for the batch-B panels (mini-map, timers, quick events · NOT YET AVAILABLE).
- Right column: PROMPTS on top (the only danger panel; count in the header; "NEVER TIME OUT"), then ROLL FEED with
  filters.
- Checked at 1280 × 800, 1366 × 768, 1440 × 900 and 1920 × 1080.

**Crew card:**
- Class icon, name, LED, class · seat, status word.
- Health as cells, Wounds as pips, Stress with MIN and a −/+ stepper, armor (AP or DESTROYED), bleeding per round,
  condition chips.
- Quick-action keys: DMG `D` · DEMAND `R` · PANIC `P` · RECOVER `V` · EDIT `E`.
- Pending death save: a "?" die and CHECK VITALS `C`, never a number.

**States:**
- `live`, `lobby` (cards shown, live actions disabled), `encounter` (ROUND n, ADVANCE ROUND, END ENCOUNTER),
  `prompts-waiting`, `prompts-empty`.
- `death-save-pending`, `character-dying`, `character-dead` (the card goes offline-grey with its skull).
- `reconnecting`: the overlay over the main area.
- *Added:*
  - `prompt-adjust`: the effect-chip editor open on a prompt.
  - `error-pick-score`: stress overflow with nothing picked.
  - `error-conditions-full`
  - `dice-error`: an invalid formula.

**Prompt kinds shown:** panic due, panic result, wound, death save revealed, trauma, stress overflow (with the
stat/save picker).

**Wiring:**
- List `crew`, with fields `crew.name`, `crew.class`, `crew.health`, `crew.wounds`, `crew.stress`, `crew.stressMin`,
  `crew.armor`, `crew.bleeding`, `crew.status`, `crew.connected`, `crew.deathSave`, and list `crew.conditions`.
- List `prompts`; list `rolls`, with fields `roll.actor`, `roll.label`, `roll.dice`, `roll.target`, `roll.outcome`,
  `roll.table`; fields `encounter.round`, `dice.formula`.
- Actions: `open-damage`, `stress-up`, `stress-down`, `open-demand`, `open-panic`, `recover`, `edit-character`,
  `check-vitals`, `confirm-prompt`, `adjust-prompt`, `hold-prompt`, `pick-score`, `filter-rolls` (`data-filter`),
  `open-roll`, `start-encounter`, `advance-round`, `end-encounter`, `set-dice-visibility`, `roll-dice`.
- *Added for ADJUST:* `effect-up`, `effect-down`, `remove-effect`, `add-effect`, `cancel-adjust`, with fields
  `effect.kind`, `effect.amount`, `effect.condition`.

**Notes:** hidden Warden rolls in the feed are offline-grey with `roll.hidden` and the word HIDDEN.

## W-03-damage · Apply damage

**Purpose:** apply damage to one or more crew, showing exactly what will happen before CONFIRM.

**Layout:** a wide drawer (760 px) over OPS.
- Targets.
- AMOUNT | FORMULA segmented control, then the input.
- Damage type (5 choices).
- Cover preset (shows AP · DR), MODE (NORMAL / WOUND DIRECTLY), ANTI-ARMOR.
- BREAKDOWN.
- In the footer: "THE TABLE SEES THE RESULT", CANCEL, CONFIRM.

**Breakdown:** one block per target, steps in order: Damage Reduction → cover → armor → Health → each wound → death
save. Each step shows its value and a one-line reason, and a result line closes the block.

**States:**
- `form`: empty; CONFIRM disabled.
- `formula`: 2d10, with the possible range per target.
- `breakdown`: two targets, armor destroyed and a wound roll.
- `stopped-by-armor`: 5 < AP 7.
- `lethal`: max wounds and a hidden death save; CONFIRM becomes solid danger, labelled CONFIRM · LETHAL.

**Wiring:**
- List `targets`, with actions `toggle-target` (*added*, `data-crew`), `confirm-damage`, `cancel`.
- *Added actions:* `set-damage-input`, `set-damage-type`, `set-damage-mode`, `toggle-anti-armor`.
- *Added fields:* `damage.amount`, `damage.formula`, `damage.cover`, `damage.antiArmor`.
- *Added list:* `damage.breakdown`.

## W-03-demand · Demand a roll

**Purpose:** ask chosen crew, or everyone in play, for a roll, and watch the answers arrive.

**Layout:**
- A drawer: targets with an EVERYONE IN PLAY switch, what to roll (4 stats, 3 saves, rest save), SKILL ALLOWED,
  [+] / [−], and a label that players see.
- After sending, the same drawer shows the progress bar and one row per target.

**States:**
- `form`
- `waiting`: 1 / 3; an offline player shows "OFFLINE · ROLLS WHEN BACK".
- `answered`
- `error-nobody`, `error-limit`

**Wiring:**
- Actions: `send-demand`, `cancel`; list `demand.answers`.
- *Added actions:* `toggle-everyone`, `toggle-target`, `set-demand-what`, `toggle-demand-skill`,
  `set-demand-advantage`.
- *Added fields:* `demand.label`, `demand.progress`, `demand.skillAllowed`.

## W-03-panic · Call a panic check

**Purpose:** call a panic check on chosen crew or everyone, for a reason.

**Layout:** a drawer with one line on how it works (d20 against Stress, results land in PROMPTS), targets with
EVERYONE, and a reason players see. CALL PANIC is solid danger and shows the target count.

**States:** `form`.

**Wiring:** `call-panic`, `cancel`; *added* `toggle-everyone`, `toggle-target`, field `panic.reason`.

## W-03-roll · Roll detail

**Purpose:** everything about one roll from the feed.

**Layout:** a drawer.
- Large dice: the dropped die is struck, the kept die is framed.
- A readout list: actor, roll, target, skill, advantage, outcome, Stress, time.
- The table entry it read, with its effect chips.
- "OPEN ROLL · THE TABLE SAW IT" in the footer.

**States:** `detail`.

**Wiring:** `close`; *added* fields `roll.kept`, `roll.skill`, `roll.advantage`, `roll.stress`, `roll.time`.

## W-04 · CREW · `/warden/room/:id/crew`

**Purpose:** the roster and a full character editor.

**Layout:**
- Roster column (300 px): NEW CHARACTER `N`, filters IN PLAY / ROSTER / ARCHIVED, then items showing name, status,
  class, seat or UNASSIGNED, and CLAIMABLE.
- Editor: a bar with name, meta, save status, UNASSIGN, CLAIMABLE, a status select and SAVE `Ctrl S`.
- Editor sections: identity · stats & saves · vitals · armor · skills · weapons (full width) · inventory · trinket /
  patch / credits · conditions (n / 20) · notes.

**States:**
- `list`: no selection.
- `empty`
- `editing`
- `saving`: the button and status show progress, then return to `editing`.
- `locked`: SHEET LOCK notice; padlocks on each field locked for players.
- *Added:*
  - `error-validation`: shows the four save errors (a current value above its max, a skill not in the catalog, a
    skill at the wrong tier, a missing prerequisite).
  - `assign-seat`: the seat picker, with the "seat already has a live character" error.
  - `confirm-status`: mark dead.

**Wiring:**
- List `roster`; actions `filter-roster`, `new-character`, `save-character`, `assign-seat`, `toggle-claimable`,
  `set-status` (`data-status`).
- *Added actions:* `select-character`, `pick-seat`, `add-skill`, `add-weapon`, `add-item`, `add-condition`,
  `remove-row`, `pick-item-icon`.
- *Added fields:* `char.*` (one per sheet field, named after the sheet), `skill.name`, `skill.tier`, `weapon.*`,
  `item.*`, `condition.*`.
- *Added lists:* `char.skills`, `char.weapons`, `char.inventory`, `char.conditions`.

**Notes:** the Warden can always edit everything. The padlock only says what the player can't change while SHEET
LOCK is on.

## W-04-wizard · Character creation (desktop)

**Purpose:** create a character one step at a time, every die rolled by the server in the open.

**Layout:**
- A full-height sheet over CREW: header ("FOR SEAT MOTH · PACK CORE"), then a 9-step rail (done ✓ / current /
  blocked ⚠).
- Below the rail: the stage on the left and the running sheet on the right.
- Footer: "ROLLED BY THE SERVER, IN THE OPEN", BACK `←`, the step's ROLL `Space`, NEXT `→`.
- Dice land one after another (`--stagger`) and the total appears last. With FX reduced they appear at once.

**Steps:** each value of `wizard.step` is a state of the same name.
- `stats`, `saves`, `health`, `credits`: dice per line.
- `class`: four framed options with their modifiers; the Scientist's +5 picker is shown (the Android's −10 works the
  same way).
- `skills`: a three-column tree, trained → expert → master, with lines from each skill to what it unlocks. Class
  skills are locked in; unavailable nodes say why; the bonus budget is shown on top.
- `kit`: loadout, trinket and patch cards. FORGO LOADOUT is shown disabled once the loadout is rolled.
- `identity`
- `review`
- `manual-kit`: a content pack without tables, so everything is typed.
- `committed`
- Errors: `error-order`, `error-rolled`, `error-pick`, `error-missing` (each missing item links to its step),
  `error-loadout-decided`, `error-no-table`.

**Wiring:**
- Field `wizard.step`.
- Actions: `roll-stats`, `roll-saves`, `pick-class`, `roll-health`, `toggle-skill`, `save-skills`, `roll-loadout`,
  `roll-trinket`, `roll-patch`, `roll-credits`, `forgo-loadout`, `commit-character`.
- *Added actions:* `wizard-back`, `wizard-next`, `manual-kit`.
- *Added lists:* `wizard.rolls`, `wizard.skills`.

**Notes:** the crew batch will adapt the same steps to phones. The stage and sheet already stack if the sheet column
is removed.

## W-10 · Settings · `/warden/settings`

**Purpose:** this browser's settings, plus the keyboard shortcut sheet.

**Layout:** two columns.
- Left: DISPLAY (REDUCE FX, HIGH CONTRAST, TEXT SIZE 1 / 2 / 3, and a small live preview), LANGUAGE, and AUDIO
  (volume and MUTE).
- Right: the shortcut sheet in five groups. Each row is marked BRIEF or PROPOSED.

**States:** `default`.

**Wiring:** `toggle-fx`, `toggle-contrast`, `set-text` (`data-text`), `set-lang`, `set-volume`, `toggle-mute`;
*added* fields `settings.fx`, `settings.contrast`, `settings.text`, `settings.lang`, `settings.volume`,
`settings.mute`.

**Notes:** `?` opens this sheet from anywhere (proposed). Mute is per browser and never broadcast.
