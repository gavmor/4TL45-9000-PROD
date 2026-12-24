# 4TL45-9000 · Crew terminal · batch C · NOTES

This file has one section per page. **States** are the values of `<html data-states>`. Elements that show only in some
states carry `data-when`. What an open overlay blocks carries `data-inert-when`. Under **Wiring**, names without a mark
come from the brief; *added* marks names I introduced.

Every string has `data-es`. Icon-only controls use `aria-label` + `data-es-label`.

Live regions:
- `aria-live`: the boot log, the roll target, results, takeovers, the message lists, the LOG and the undo bar;
- `role="alert"`: errors and NO ANSWER.

**NO ANSWER:** every action error has a NO ANSWER variant (the ship didn't answer within 10 s, so the action may have
landed). It uses the exact copy from REQUEST-C §3.3 and the `.no-answer` component. It is shown on `C-03-roll`, `C-02`
(the HEALTH roll) and `C-03-recover`. Use it everywhere else an action can time out.

---

## C-01 · Access · `/join`

**Layout:** a single column, 460 px at most: the brand, a language switch, the title, then the step.

**States:**
- `booting`: the self-test prints line by line; SKIP.
- `code`: 6 cells, with the focus on the next empty one.
- `callsign`: the code as a readout, the callsign input and CONNECT.
- `connecting`: CONNECT is busy, with handshake lines.
- `granted`: ACCESS GRANTED · CLEARANCE: CREW → C-02.
- `error-no-such-vessel`: the cells turn red, with NO SUCH VESSEL and a plain line.
- `error-full`: SHIP FULL.
- `error-rate-limited`: TOO MANY TRIES, with a countdown in cells.
- `error-kicked`: ACCESS REVOKED, in grey (not a danger).
- `error-callsign`: CALLSIGN REQUIRED.
- `rejoin`: the saved seat with REJOIN, plus USE ANOTHER CODE.

**Wiring:**
- Brief names: `skip-boot`, `connect`, `rejoin`, `access.code`, `access.callsign`, `access.savedRoom`.
- *Added:* `change-code`, `continue`, `access.retryIn`.

## C-02 · Character: claim or create

**Layout:**
- A header bar (title, callsign and code) and the 9-cell step bar.
- The body scrolls, with the running sheet as a `<details>` summary.
- The footer holds BACK / NEXT (or COMMIT).

**States:**
- Before creating:
  - `choice`: the claim list (2) and CREATE.
  - `claim-empty`
- The wizard steps:
  - `step-stats`: not yet rolled.
  - `step-saves`: not rolled yet, with ROLL SAVES.
  - `step-saves-rolled` *added*: just rolled, with the dice landing.
  - `step-class`: SCIENTIST picked, +5 on INTELLECT, the pack slot for the class ability.
  - `step-health`: not rolled yet, with ROLL HEALTH.
  - `step-health-rolled` *added*: 4 + 10 = 14.
  - `step-skills`: the tree, with fixed skills locked, prerequisites as "← BIOLOGY", and the budget 4 of 5.
  - `step-kit`: nothing rolled yet, so FORGO is available.
  - `step-kit-rolled` *added*: the loadout is rolled (pack slot), and FORGO is disabled with its reason.
  - `manual-kit`: typed armor, weapons, items and trinket.
  - `step-credits`: not rolled yet, with ROLL CREDITS.
  - `step-credits-rolled` *added*: 2D10 × 10 = 120CR. There is no forgo warning.
  - `step-identity`
  - `step-review`: complete, so COMMIT is enabled.
  - `step-review-skills`: SHEET LOCK is on, the budget is off by 2 PICKS MISSING, and a gap link goes to step 5.
    COMMIT is held.
- `committed`
- **Errors:**
  - `error-not-claimable`: the claimed card greys out.
  - `error-has-character`
  - `error-roll-first`: on SAVES, with a link to step 1.
  - `error-already-rolled`: on STATS.
  - `error-loadout-decided`: on KIT.
  - `error-no-table`: on KIT, with a link to the manual kit.
  - `error-locked`: on CLASS.
  - `error-no-answer`: on HEALTH.

**Wiring:**
- Brief names:
  - choice: `claim-character`, `create-character`, list `claimable`;
  - navigation: `wizard-back`, `wizard-next`, field `wizard.step` (with `data-step`);
  - rolls: `roll-stats`, `roll-saves`, `roll-health`, `roll-loadout`, `roll-trinket`, `roll-patch`, `roll-credits`;
  - choices: `pick-class`, `pick-stat`, `toggle-skill`, `save-skills`, `forgo-loadout`, `commit-character`.
- *Added* actions: `wizard-goto`, `manual-kit`, `add-row`, `remove-row`, `open-terminal`, `resync`.
- *Added* fields: `wizard.rolls` (list), `wizard.skillCount`, `wizard.name`, `wizard.pronouns`, `kit.*`,
  `claimable.name`.

**Notes:**
- The class modifiers, the class ability and the loadout entries are all pack content. They appear as labelled
  values ("PACK: …") or `.pack-slot`s.
- Without a skill catalog, step 5 holds typed rows (name + tier), per the updates to W-04-wizard.

## C-03 · Terminal · `/crew`

**Layout:** see the README. The phone has the strip, the vitals, one program and the F-keys; desktop is the dashboard.

**States:**
- `active`: no timer and no unread messages.
- `creating`: the CREW program shows CHARACTER IN CREATION with CONTINUE · STEP 5 OF 9.
- `unconscious`: the status word plus a notice.
- `dying`: the NO SIGNAL takeover.
- `dead`: the grey panel with CREATE OR CLAIM.
- `sheet-locked`: padlocks on the stats, saves, skills, weapons and armor, plus the SHEET LOCK note.
- `self-damage-on`: APPLY DAMAGE TO MYSELF appears.
- `encounter`: ROUND 3 in the strip, the timer and the lock.
- `timer-running`: SCRAM 04:12.
- `unread-comms`: badge 2 on F3, 1 + 1 on the channel tabs.
- `reconnecting`: the disconnected sheet.
- `room-lost`: KICKED.
- `offline`: NO CARRIER.

**Wiring:**
- Strip: `open-safety`, `open-config`; fields `me.name`, `room.code`, `room.clock`, `conn.uplink`; list `timers`
  (`timer.label`, `timer.remaining`). *Added:* `encounter.round`, `env.*` (desktop telemetry), `env.zone`.
- Vitals: `me.health`, `me.wounds`, `me.stress`, `me.stressMin`, `me.armor`, `me.bleeding`, `me.status`.
- F-keys: `open-program` (`data-program`), `comms.unread`.
- CREW program:
  - Brief names: `open-roll` (`data-key`), `fire-weapon`, `reload-weapon`, `roll-damage` (`data-weapon`), `roll-rest`,
    `recover`, `edit-trackable`, `save-sheet`, `self-damage`, `check-vitals` (`data-character`), list `roster`.
  - *Added* actions: `continue-creation`, `new-character`.
  - *Added* fields: `me.<stat>`, `me.pronouns`, `me.class`, `me.armorName`, `me.credits`, `me.highScore`, `me.trinket`,
    `me.patch`, `me.notes`, `weapon.*`, `skill.*`, `item.*`, `condition.*`, `mate.*`.
  - *Added* lists: `weapons`, `skills`, `inventory`, `conditions`.

## C-03-nav · NAV (F2)

**Layout:**
- The toolbar: zoom −, 1×, zoom + (steps 1×–4×, pinch too), RECENTER, RULER, LEGEND.
- The map canvas, then YOUR ZONE with its readings.

**States:**
- `map`: CARGO HOLD sweeps in, using `.scan-sweep` with `--dur-reveal` (instant under REDUCE FX).
- `ruler`: VANCE → DRONE, "7.0 M · CLOSE".
- `token-locked`: a ghost at the dropped spot, the token back in place, and TOKEN LOCKED.
- `no-map`

**Wiring:**
- `move-token`, `zoom-in`, `zoom-out`, `recenter`, `toggle-ruler`, `toggle-legend`; list `zones` (`zone.name`), list
  `tokens`.
- *Added* fields: `map.zoom`, `ruler`, `ruler.distance`.

**Notes:** pan sits on `.map-stage--nav` (`--pan-x` / `--pan-y`), centred on your token on the phone.

## C-03-comms · COMMS (F3)

**Layout:** channel tabs, then messages, then the composer (≤ 500).

**States:**
- `channel`: ENGINEERING.
- `private`: the Warden line, amber, with PRIVATE on the tab, each message and the composer.
- `closed`: LANDING PARTY, readable, with no composer.
- `no-channels`: only the private line.

**Wiring:**
- `send-message`; lists `channels`, `messages` (`message.from`, `message.time`, `message.body`).
- *Added:* `open-channel-view` (`data-channel`), `channel.unread`.

## C-03-log · LOG (F4)

**Layout:** filters ALL · ROLLS · EVENTS · COMMS, then the list, newest first. Each row has a time, an icon and text.
Safety rows are violet and never name anyone.

**States:** `all`, `rolls`, `events`, `comms`.

**Wiring:** `filter-log`; list `log` (`log.time`, `log.text`). *Added:* `log.filter`.

## C-03-config · CONFIG

**Layout:**
- Switches: REDUCE FX, STRESS FEEDBACK, MUTE. Then VOLUME, LANGUAGE, HIGH CONTRAST and TEXT SIZE.
- CONNECTION: uplink, latency and queued edits, with RESYNC.
- LEAVE ROOM.

**States:**
- `config`
- `leave`: the confirm says the seat is given up and the character returns to the roster. STAY has the focus.

**Wiring:**
- `toggle-fx`, `toggle-stress-feedback`, `toggle-mute`, `set-volume`, `set-lang`, `toggle-contrast`, `set-text`,
  `resync`, `leave-room`; fields `conn.latency`, `conn.queued`.
- *Added* fields: `config.*`.

## Overlays

**C-03-roll** (`R`, or ROLL on a stat)
- **Layout:**
  1. What you roll (the 7 stats and saves).
  2. One skill, or NO SKILL.
  3. [+] and [−].
  The target (`< 52`, with its working) sits pinned above ROLL D100.
- **States:**
  - `pick`
  - `skill`: CHEMISTRY, `< 62`.
  - `adv`
  - `cancelled`: both pressed, "they cancel".
  - `rolling`
  - `error-no-answer`: CHECK THE LOG.
- **Wiring:** `pick-skill`, `toggle-adv`, `toggle-dis`, `roll-check`, `cancel`; field `roll.target`.

**C-03-result** (the sheet dims behind; closes after 6 s or on tap)
- **States:**
  - `success`, `crit-success`
  - `failure`: +1 STRESS.
  - `crit-failure`: PANIC CHECK PENDING, in amber.
  - `adv`: 78 dropped, 23 kept.
  - `stress-max`: no Stress line.
  - `damage-adv`: both rolls, one kept.
  - `rest`: −4 STRESS, with the rule spelled out.
- **Wiring:** `dismiss`; fields `roll.dice`, `roll.kept`, `roll.outcome`, `roll.stress`. *Added:* `roll.panic`.

**C-03-demand** (a full-screen takeover with thin hazard stripes; it survives a reload)
- **States:** `demand`, `skill`.
- **Wiring:** `answer-demand`, `pick-skill`; fields `demand.label`, `demand.what`.

**C-03-panic** (red: danger is reserved for panic)
- **States:**
  - `rolling`
  - `held`: 14 > STRESS 7.
  - `panic`: 05 → ENTRY 05 (the entry is the d20 rolled), with a pack slot.

**C-03-wound**
- **States:** `wound` (GUNSHOT · D10 · 4, with a pack slot), `bleeding` (adds BLEEDING 1 A ROUND to the vitals).

**C-03-event**
- **States:** `takeover-warning`, `takeover-danger`, `queued` ("1 MORE EVENT WAITING"), `ticker`, `ticker-safety`
  (CONTENT SKIPPED, violet).
- **Wiring:** `dismiss-event`; fields `event.headline`, `event.subline`, `event.body`.
- **Notes:**
  - Takeovers use the batch B `.takeover` at crew sizes, with 7-block hazard stripes top and bottom.
  - Tickers sit under the status strip and never block a takeover.

**C-03-no-signal**
- **States:**
  - `dying`: dead hardware, the death save hidden.
  - `checked`: OKAFOR checked, d10 6, with a pack slot.
  - `dead`: CREATE OR CLAIM A NEW CHARACTER.

**C-03-disconnected**
- **States:** `reconnecting` (2 queued, last sync, IN 4 S · ATTEMPT 3, backoff cells), `retrying`. Retries wait 1, 2, 4,
  8, then 15 s.
- **Wiring:** `retry-now`; fields `conn.queued`, `conn.lastSync`, `conn.retryIn`.

**C-03-room-lost** (final; never retried)
- **States:** `kicked`, `deleted`, `left`, `replaced`, each with a plain line and BACK TO HOME.
- **Wiring:** *added* `go-home`.

**C-03-safety** (violet and striped; never red)
- **States:**
  - `panel`
  - `sending`: the 3 s undo, 2 S left.
  - `sent`
  - `checkin`
  - `checkin-answered`
  - `suggest`
  - `suggest-full` *added*: QUEUE FULL, try again later.
  - `signal-full` *added*: the signals are disabled, with "tell the Warden directly".
- **Wiring:** `send-xcard`, `send-pause`, `undo-signal`, `answer-checkin` (`data-level`), `suggest-line`; lists
  `safety.lines`, `safety.veils`.
- *Added:* `open-suggest`, `set-suggest-kind`, `safety.note`, `safety.suggestion`, `safety.undo`.
- **Notes:**
  - SAFETY has no single-key shortcut.
  - The check-in levels differ by pattern as well as colour: solid, hatched, outline.

**C-03-audio-chip**
- **States:** `chip`.
- **Wiring:** `enable-audio`.

**C-03-offline** (the installed app with no connection)
- **States:** `no-carrier`, `retrying`.
- **Wiring:** `retry-now`.

**C-03-recover**
- **Layout:** RESTORE HEALTH (stepper + TO FULL), REMOVE A WOUND, STOP THE BLEEDING (disabled: not bleeding).
  Disabled choices say why. CONFIRM writes a LOG line.
- **States:** `open`, `confirming`, `error`, `error-no-answer`.
- **Wiring:**
  - `recover`.
  - *Added:* `pick-recover` (`data-choice`), `set-recover-amount` (`data-step`), `confirm-recover`, `recover.amount`.

**C-03-edit** (EDIT TRACKABLES, from the CREW program)
- **Layout:**
  - VITALS: Health (stepper, max locked), Stress, and the Stress minimum (locked).
  - AMMO: shots and spare magazines.
  - INVENTORY: quantity steppers, remove, and ADD.
  - CREDITS, CONDITIONS (remove, ADD) and PERSONAL NOTES.
  - SAVE.
- **States:**
  - `edit`: Health changed to 9.
  - `saving`
  - `locked-revert`: the Stress minimum shows 1 struck through → 2, with LOCKED and its reason. The server refuses the whole save, so nothing was saved; the other edits stay in the editor, to save again.
  - `error-no-answer`: with CHECK THE SHEET.
- **Wiring:** `edit-trackable` (`data-key`, `data-step`), `save-sheet`, `resync`.

**C-03-damage** (shown only when the Warden allows it)
- **Layout:** amount or formula, the type (blunt, bleeding, gunshot, fire, gore), ROLL AND PREVIEW, then the same
  step-by-step breakdown as the Warden's drawer, then CONFIRM.
- **States:** `form`, `breakdown`.
- **Wiring:**
  - `self-damage`.
  - *Added:* `set-damage-type`, `preview-damage`, `confirm-damage`, `damage.amount`, `damage.type`, `damage.breakdown`.

## Stress feedback (§7.5)

`html[data-stress]` drives `--stress`:
- 0 up to stress 4, then even steps to 1 at stress 20.
- `.terminal::after` draws scanlines at `--stress × 0.55` opacity, and `.terminal::before` draws a slow passing tear.
- The vitals and the main area flicker very slightly (a dip of at most 12 % opacity).
- The vitals readouts and the program titles get a small colour split.
- It is all off under REDUCE FX, STRESS FEEDBACK OFF and `prefers-reduced-motion`.

The hub's STRESS buttons show it at 0, 4, 12 and 20.
