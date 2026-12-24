# 4TL45-9000 · Crew terminal · batch C

This is the player's phone terminal, built as static HTML + CSS in the **Night watch** style. It extends batch A and batch B.
It covers:
- C-01 Access;
- C-02 Claim or create (the phone creation wizard);
- C-03 Terminal, with its four programs, CONFIG and every overlay.

To review, open `index.html`. It shows every page and state live (22 files, 120 states). You can resize all previews (320 /
360 / 390 / 768 / 1440 / 1920), set STRESS to 0 / 4 / 12 / 20, and switch them to Spanish, text size 3, high contrast or
reduced FX. Open any page directly to get the demo bar, `F1`–`F4` and `R`.

## Files

```
index.html                 review hub
styles/tokens.css          warden-b tokens (A + B) + a "CREW TERMINAL · batch C additions" block at the end
styles/components.css      warden-b components (A + B, with the updates/ corrections) + the same marked block
fonts/                     the same Barlow / Barlow Condensed woff2 files
pages/C-01.html            access: boot, code, callsign, connect, errors, rejoin
pages/C-02.html            claim or create: choice, claim list, the 9 wizard steps, manual kit, review, errors
pages/C-03.html            terminal, CREW program in front; every C-03 state
pages/C-03-nav.html        NAV program            pages/C-03-comms.html   COMMS program
pages/C-03-log.html        LOG program            pages/C-03-config.html  CONFIG + LEAVE ROOM confirm
pages/C-03-<overlay>.html  roll · result · demand · panic · wound · event · no-signal · disconnected · room-lost ·
                           safety · audio-chip · offline · recover · edit · damage
demo/demo.js               DEMO ONLY (the batch B demo + programs, F1–F4, R, ?program=, ?stress=, STRESS FEEDBACK)
demo/capture.mjs           DEMO ONLY: regenerates the screenshots
NOTES.md                   one section per page: layout, states, wiring
AGENT-NOTES.md             for the implementing agent
```

Review URL params are the same as before, `?state=…&lang=es&fx=reduced&text=3&contrast=high&demo=0`, plus:
- `&stress=0…20` and `&feedback=off`;
- `&program=crew|nav|comms|log|config`.

## Layout

- **Phone, 390 × 844 (the design size; works at 360 and at 320 with text size 3):** the status strip, the vitals
  strip, one program and the function-key bar (56 px plus the safe area). At text size 2 or 3, and under 360 px, the
  status strip puts the name on its own row so nothing clips.
- **768–1023:** two panels. On the left is the program (CREW, NAV or CONFIG); on the right, COMMS sits above LOG. The
  F-key bar stays.
- **1024 and up: the dashboard.**
  - The system bar is the status strip plus the environment telemetry (global readings and your zone's).
  - Left column, 420 px: vitals and the CREW file. Centre: NAV. Right column, 380 px: COMMS above LOG.
  - CONFIG opens as a right-hand panel. `F1`–`F4` focus the panels, and the F-key bar is hidden.
  - From 1600 px the columns grow to 460 / 420.
- Overlays are bottom sheets on the phone and centred panels from 768 px. Takeovers (demand, panic, wound, event,
  no-signal, room-lost, offline) are full screen at every size.
- There is no device frame. Safe-area insets come from `env(safe-area-inset-*)`.

## Tokens added (`tokens.css`, end of file)

- **Crew type:** `--crew-fs-label` 12, `--crew-fs-small` 14, `--crew-fs-body` 16, `--crew-fs-lead` 18,
  `--crew-fs-title` 22, `--crew-fs-readout` 28, `--crew-fs-big` 40, `--crew-fs-hero` 56. All of them follow
  `--text-scale`. Body text and inputs never go under 16 px, and labels never under 12 px.
- **Geometry:** `--crew-target` 44, `--strip-h` 48, `--fkey-h` 56, `--crew-pad` 16, `--crew-col-left` 420,
  `--crew-col-right` 380, `--crew-die` 72, `--pip` 14, and `--safe-*` from `env()`.
- **Timing:** `--boot-line` 75 ms, `--undo-window` 3 s, `--result-dismiss` 6 s.
- **Roles:** `--c-self` (your own token: nominal green, always with `map.token_self`), `--c-panic` (danger),
  `--c-dead-hardware`, `--c-static`.
- **Patterns:** `--pattern-scan` (stress scanlines) and `--pattern-static` (no-signal).
- **`--stress`:** 0 up to `data-stress="4"`, then rising in even steps to 1 at 20. It is forced to 0 under
  `data-fx="reduced"`, `data-stress-feedback="off"` and `prefers-reduced-motion`.

## Components added (`components.css`, end of file)

Every rule in this block is scoped to the crew pages: `:where([data-surface="crew"])`, set on each page's `<html>`
(2026-10-08, Gate 1). `:where()` adds no specificity, so the crew pages cascade as drawn, and the block can share one
stylesheet with the Warden console without touching it: 24 of its classes (`.vital`, `.wizard`, `.die`…) already
exist there. `.recover-choice` stays global; W-03-recover shares it. The token `--die` and the keyframes `die-land`
are `--crew-die` and `crew-die-land` here, for the same reason.

- **Shared:** `.label`, `.help`, `.readout`, `.btn--block`, `.btn--big`, `.btn--safety`, `.no-answer`,
  `.wound-pips`, `.lock-mark`, `.cells--health`, `.cells--stress`.
- **C-01:** `.access`, `.boot`, `.code-cells` / `.code-cell`, `.access-form`, `.granted`, `.diegetic-error`
  (+ `--offline`), `.saved-seat`.
- **C-02:**
  - `.wizard` (`__head`, `__step`, `__body`, `__foot`), `.step-cells`, `.step-title`, `.running-sheet`, `.sheet-stat`;
  - dice: `.dice-tray`, `.die` (+ `--sm`, `--kept`, `--dropped`, `--landing`), `.dice-lines` / `.dice-line`;
  - choices and slots: `.choice-grid` / `.choice-card`, `.pack-slot`;
  - skills: `.skill-tree`, `.skill-tier`, `.skill-chip` (+ `--fixed`, `--needs`), `.budget` (+ `--off`);
  - typed and review rows: `.typed-rows` / `.typed-row`, `.gap-list`, `.forgo`;
  - claiming: `.claim-list` / `.claim-card` (+ `--taken`).
- **Terminal:**
  - frame: `.terminal`, `.status-strip`, `.uplink`, `.strip-timer`, `.strip-round`, `.strip-safety`, `.telemetry`,
    `.vitals` / `.vital`, `.status-word`, `.program` (+ `--crew`, `--nav`, `--comms`, `--log`, `--config`),
    `.fkey-bar` / `.fkey`;
  - CREW: `.crew-id`, `.crew-section`, `.stat-grid` / `.stat-tile`, `.skill-tag`, `.weapon`, `.ammo`, `.item-row`,
    `.kv`, `.cond-chip`, `.action-grid`, `.locked-note`, `.roster` / `.mate` (+ `--dying`);
  - NAV: `.nav-view`, `.token--self`, `.nav-zone-env`, `.revert-toast`, `.scan-sweep`;
  - COMMS, LOG and CONFIG: `.chan-tabs` / `.chan-tab` (+ `--private`, `--closed`), `.closed-note`, `.log-line`,
    `.config-list`.
- **Overlays:**
  - containers: `.layer` (+ `--dim`, `--full`), `.sheet` (+ `--wide`), `.safety-sheet`;
  - roll and result: `.target-readout`, `.adv-toggle`, `.result` (+ `--success`, `--crit-success`, `--failure`,
    `--crit-failure`), `.dmg-roll` (+ `--kept`);
  - takeovers: `.alarm-screen` (+ `--danger`, `--grey`), `.verdict`, `.demand-what`, `.ticker-slot`, `.ticker--safety`,
    `.dead-hardware`, `.retry-cells`;
  - safety: `.signal-btn`, `.undo-bar`, `.checkin-btn`, `.lv-list`;
  - the rest: `.audio-chip`, `.breakdown`, `.recover-choice`.
- **Reused as they are:** the batch B map SVG (zones, tokens, ruler), `.takeover`, `.ticker`, `.hazard` (7 blocks),
  `.msg`, `.composer`, `.cells`, `.seg--wrap`, `.notice`, `.inline-error`, `.switch` and `.stepper`.

## The seven changes from REQUEST-C §3

1. **FORGO** works only while neither the loadout nor any credits are rolled. `C-02 step-kit-rolled` shows it
   disabled with its reason. The credits step carries no forgo warning.
2. **Skills under SHEET LOCK:** `C-02 step-review-skills` holds COMMIT, says "2 PICKS MISSING" and links to step 5.
3. **NO ANSWER** uses the exact EN and ES copy, as `C-03-roll error-no-answer`, `C-02 error-no-answer` (on the HEALTH
   roll) and `C-03-recover error-no-answer`. It is never styled as a refusal: it uses a dashed amber frame and the
   latency icon. The component is `.no-answer`.
4. **Queues full:** `C-03-safety suggest-full` and `signal-full`. The second tells the player to tell the Warden
   directly.
5. **Stress on the result** shows only what changed. `C-03-result stress-max` has no Stress line, and `roll.stress` is
   empty.
6. **Damage with [+]/[−]:** `C-03-result damage-adv` shows ROLL A and ROLL B, each with its dice and total, and ROLL B
   is marked KEPT.
7. **RECOVER on the crew side:** `C-03-recover`, with the same three choices as W-03-recover. A disabled choice says
   why.

## Map (NAV)

NAV uses W-05's map language:
- the same zones, token kinds and colours, and the monster token is orange;
- every token has an icon and a label;
- your own token has a green ring and `map.token_self`.

Zone and token labels are 12 px at 1×. A locked token's badge sits to the right of the token, clear of the zone label
(BRANDT in AIRLOCK B). Only revealed zones are drawn; everything else is void with NO DATA.

## Icons

Every icon comes from the approved library. No new stand-ins were needed. The BACK / NEXT arrows reuse batch A's
`nav.prev` / `nav.next` stand-ins.

## Decided at review

1. Your own token stays green, with the ring and `map.token_self`.
2. The result card closes after 6 s under REDUCE FX too: REDUCE FX stills motion, not timing, and the LOG keeps the
   result.
3. Stress feedback at 20 stays as it is.
4. On a phone, CONFIG keeps replacing the program.

## Changes since the first delivery

- **C-03-panic:** the panic entry is the d20 rolled, so a 05 reads ENTRY 05.
- **The status strip** wraps to a second row whenever it doesn't fit, at any text size. SAFETY never shrinks.
- **Long button labels** such as CREATE OR CLAIM A NEW CHARACTER wrap instead of overflowing.
- **New page `C-03-edit`** (EDIT TRACKABLES): Health, Stress, ammo, inventory, credits, conditions and notes. States:
  `edit`, `saving`, `locked-revert`, `error-no-answer`.
- **C-02:** SAVES, HEALTH and CREDITS each have a not-yet-rolled state with a ROLL button (`step-saves`,
  `step-health`, `step-credits`). The rolled versions are `step-saves-rolled`, `step-health-rolled` and
  `step-credits-rolled`.
- **Touch targets** are at least 44 px for the language buttons, the TEXT SIZE buttons, the VOLUME slider, steppers
  and error links. Each RECOVER choice is one tap target of at least 56 px.
- **C-01:** the boot lines are in Spanish too.
- **Reconnect:** retries wait 1, 2, 4, 8, then 15 s, so attempt 3 waits 4 s.

## Checks before handoff

- **Background check of the first delivery** (`index.html`, every page and state): it came back clean, with no
  issues reported.
- **Review fixes (items 1–8):** checked by hand at 390 × 844, including the `encounter` strip in Spanish. These were not
  sent back through the background check.
- **Not checked:** I didn't run a separate automated pass at 320 px with text size 3 after the fixes. Please confirm
  it in your own render of every state.
