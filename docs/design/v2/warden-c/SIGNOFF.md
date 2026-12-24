# Warden console · last pieces (warden-c) · Gate 1 review

**Delivered 2026-10-08** (W-dock, W-03-later, W-03-recover: 3 pages, 9 states), against
`docs/design/REQUEST-C.md` §4 and `docs/design/REMAINING-BRIEF.md` §8. Its CSS is the crew terminal's (`../crew/`)
plus a "WARDEN CONSOLE · batch C additions (warden-c)" block.

**Gate 1 outcome: approved** (Andrés, 2026-10-08), after the fixes below, done in the boards ("Fixes done"). It was
held the same day, taking the developer's recommendation, until they were in. W-03-recover is
right as drawn. NO ANSWER on the Warden side landed in batch A's `W-03-damage` (state `error-no-answer`).

## What the review checked (2026-10-08)

- Every page and state at 1280 × 800, 1366 × 768, 1440 × 900 and 1920 × 1080, in Spanish at text size 3 (1280 and
  1440) and in high contrast (1440), together with the corrected batch A and B pages.
- The CSS above the warden-c block is the crew file, byte for byte.
- The two contrast failures the check found ("NEVER TIME OUT" on the red PROMPTS header at 1.81:1, the prompt kinds in
  `--c-danger` at 4.34:1) are batch A's, already fixed in the built console (`packages/crt-theme/src/components.css`,
  batch A port fixes) but never folded into the boards.

## Fixes sent back (2026-10-08)

1. **Crew CSS collisions** (crew SIGNOFF, condition 1): on every warden-c page the OPS crew cards lose their
   health-cell row because the crew block redefines `.vital`. Fixed with the crew scoping.
2. **W-dock scrolls the page:** COMMS at 1280 × 800 and 1366 × 768 (the page is 890 px tall), and every tab in Spanish
   at text size 3 (1280 and 1440). The console never scrolls; the dock's content scrolls inside it.
3. **W-03-later, missing from the brief:** STOP (`stop-timer`) and −1:00 (`extend-timer`, `data-by="-60"`) beside
   +1:00, START TIMER opening a small form (`start-timer`), and dragging tokens on the mini-map (`move-token`).
4. **W-03-later squeezes OPS:** at 1280 × 800 the crew cards lose their quick actions and the prompt shows no CONFIRM,
   and fix 1 brings back the taller approved cards. The row becomes collapsible: a toggle in its header; collapsed,
   it is batch A's one-line bar; remembered per browser. Both states checked at 1280 × 800 and 1440 × 900.
5. **W-dock:** one hidden roll in the LOG (grey, HIDDEN: the Warden's LOG is unfiltered); the NOTES save status is
   `notes.status`, as on W-08.
6. **Every Warden board:** roll targets print "≤ 45" in the OPS roll feed and the demand answers (W-03, W-03-demand,
   W-03-damage and the warden-c copies); they read "< 45".
7. **Batch A's port fixes** (`../warden/SIGNOFF.md`) folded into the boards, as batch B's were, the two contrast fixes
   above among them.

## Fixes done in the boards (2026-10-08 at Andrés' request)

Andrés asked for M1's last pass to be finished here rather than sent back. All seven fixes are in these boards; Gate 1
waits for his sign-off.

1. **Crew CSS collisions:** fixed by scoping the crew block (`../crew/SIGNOFF.md`, "Last pass"). The OPS crew cards on
   these pages have their approved health-cell rows again.
2. **The dock no longer sizes the console** (`.dock { contain: size; }`, as `.console__main` already was). The same
   bug made batch A's W-frame scroll with a safety alert in Spanish at text size 3, so the rule went into batch A's
   corrections block, in every stylesheet. Every W-dock state measures exactly the window at 1280 × 800, 1366 × 768
   and in Spanish at text size 3.
3. **W-03-later's timers** have −1:00 and STOP (W-07's buttons) beside PAUSE and +1:00, and NEW TIMER at the end of the
   list opens W-07's new-timer form above the row (state `timer-form`). The mini-map's tokens drag (`move-token`).
4. **W-03-later collapses:** a chevron button in QUICK EVENTS' head (`toggle-later`) folds the row into a bar in batch
   A's place: MINI-MAP with the revealed count, TIMERS with the next timer, QUICK EVENTS, SHOW (state
   `later-collapsed`; remembered per browser). At 1280 × 800 the bar takes two lines, as batch A's did, and the crew
   cards keep their quick actions.
5. **W-dock:** a hidden roll in the LOG (21:11, grey, HIDDEN); the NOTES save status is `notes.status`.
6. **Roll targets** read "< n" on every Warden board (the OPS roll feed, the demand answers); field limits keep "≤".
7. **Batch A's port fixes folded** into every stylesheet (`../warden/SIGNOFF.md`): NEVER TIME OUT and the prompt kinds
   now pass AA on the boards too.

**Known, not changed** (batch A's boards as approved): at text size 3 in Spanish, 1280 wide, long
crew names break inside the word on the OPS cards; the `Ctrl ↵` hint on a primary button reads 4.25:1; W-09's
snapshot cards cut a long name by 2 px. The final render check (every page and state, 1280–1920, Spanish at text
size 3, high contrast) finds nothing else: no page scrolls, no AA failure, no request outside the folders.
