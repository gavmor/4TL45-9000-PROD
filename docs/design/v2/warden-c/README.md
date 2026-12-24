# 4TL45-9000 · Warden console · last pieces (warden-c)

These are the last Warden boards from REQUEST-C §4, in the **Night watch** style. The batch has 3 pages and 9 states.
Open `index.html` to review them; the hub has the same viewport, language, text and contrast buttons as batch B.

```
index.html                 review hub
styles/tokens.css          = crew/styles/tokens.css (A + B + C blocks)
styles/components.css      = crew/styles/components.css + a "WARDEN CONSOLE · batch C additions (warden-c)" block at the end
fonts/  demo/demo.js       the same fonts; DEMO ONLY (keys 1–8 open batch A and B pages)
pages/W-dock.html          the dock's COMMS / LOG / NOTES tabs · states comms, log, notes, notes-offline
pages/W-03-later.html      OPS with MINI-MAP, TIMERS, QUICK EVENTS filled in · state live
pages/W-03-recover.html    RECOVER panel over OPS · states open, confirming, error, error-no-answer
```

Folders must sit side by side: `warden/`, `warden-b/`, `warden-c/`, `crew/`. Links go to `../../warden/pages/` and
`../../warden-b/pages/`. The rail on these pages links modules 3–7 to batch B and has no "LATER" labels.

## W-dock

The dock is 312 px wide, under the pinned safety alerts.

- **COMMS:** channels with unread badges (ENGINEERING 2, private VESPER-7 1). Below that sit the last messages
  (private lines in amber with PRIVATE), then a quick-reply composer (≤ 500) and OPEN COMMS (`4`). The tab carries
  the total unread.
- **LOG:** filters ALL · ROLLS · EVENTS · COMMS, then a newest-first list. Safety lines are violet and anonymous. It is
  unfiltered by visibility: a hidden roll reads grey with HIDDEN (`.feed-mark--hidden`).
- **NOTES:** the same text as W-08, compact. It shows its save status (SAVED hh:mm, or OFFLINE, QUEUED), a count and
  FULL PAGE (`6`).

**Wiring:**
- Brief names: `open-dock-tab` (`data-tab`), `send-message`, `filter-log`, `open-channel-view`, `open-private`,
  `notes.text`, `comms.unread`; lists `channels`, `messages`, `log`.
- *Added:* `open-module` on the links, `notes.count`, `notes.status` (as on W-08), `log.time`, `log.text`.

**The dock never sizes the console** (`.dock { contain: size; }`): its tabs scroll inside it, so the page never
scrolls, at 1280 × 800, 1366 × 768 and in Spanish at text size 3.

## W-03-later

The three panels batch A left "not yet available" are filled in. **The approved OPS layout is unchanged**:
- The panels sit in the same `.later-grid` row, held at a fixed 168 px.
- Each panel scrolls inside.
- At 1280 × 800 and 1440 × 900 the page doesn't scroll. The crew cards and the roll feed keep their own scroll.
- **HIDE**, a chevron button in QUICK EVENTS' head (`toggle-later`, `aria-expanded`), folds the row into a bar in
  batch A's place (two lines at 1280, as batch A's was) that gives OPS its room back: MINI-MAP with the revealed count, TIMERS with the next timer and
  its time left, QUICK EVENTS, and SHOW. The choice is remembered per browser. State `later-collapsed`.

- **MINI-MAP:** the revealed zones and visible tokens, with MAP (`3`). A click on a zone reveals it (`toggle-zone`,
  as in W-05); a token drags to a new spot (`move-token`).
- **TIMERS:** each timer shows its label, the time left, cells, PAUSE/RESUME, −1:00, +1:00 and STOP (W-07's buttons).
  Under 1:00 it turns amber; paused, it turns grey. ALL (`5`) opens W-07 TIMERS. **NEW TIMER**, at the end of the list, opens W-07's
  new-timer form (label, duration, who sees it, START) as a small panel above the row; `Esc` or CANCEL closes it. State
  `timer-form`.
- **QUICK EVENTS:** the six presets. Each opens the W-07 broadcaster pre-filled, and **never broadcasts on one click**.

**Wiring:**
- `pause-timer`, `extend-timer` (`data-by`: 60 or −60), `stop-timer`, `start-timer`, `set-timer-visibility`,
  `move-token`, `toggle-zone`, `pick-preset` (`data-preset`), `open-module`, `open-tab`; lists `timers`, `presets`.
- Fields `timer.label`, `timer.remaining`, `timer.duration`, `timer.visibility`.
- *Added:* `open-timer-form`, `toggle-later`.

## W-03-recover (new)

RECOVER is opened by the crew card's quick action (`recover`) or `V`. It is a drawer for the selected character
(here DR. LENA IBARRA: Health 0 / 12, Wounds 2 / 2, not bleeding).

- **The choices:** HEALTH (a stepper or TO FULL), REMOVE A WOUND, and STOP THE BLEEDING. A choice is disabled with its
  reason: Health full, 0 Wounds, or not bleeding.
- Each whole choice row is one tap target.
- CONFIRM applies one choice, and the footer shows the LOG line it will write. `Esc` closes.

**States:**
- `open`: REMOVE A WOUND is picked.
- `confirming`
- `error`: COULDN'T APPLY, with its reason.
- `error-no-answer`: the exact NO ANSWER copy.

**Wiring:**
- `recover`, `cancel`.
- *Added:* `pick-recover` (`data-choice`), `set-recover-amount` (`data-step`), `confirm-recover`, `recover.amount`.

It shares `.recover-choice` with the crew side (C-03-recover), so both offer the same three choices.

## NO ANSWER on the Warden side

It is on the APPLY DAMAGE drawer, as state `error-no-answer`. That is a change to a batch A file, so it ships in
`updates/warden/pages/W-03-damage.html`.

## Checks before handoff

- **Checked by hand:** W-03-later at 1280 × 800 and 1440 × 900 (no page scroll), and W-dock at 1440 × 900 in its
  `comms` and `notes` states.
- **Not checked:** this folder never went through the background check. W-03-recover, and W-dock in `log` and
  `notes-offline`, were not viewed. Please confirm them in your own render.
