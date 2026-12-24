# Design backlog: what we still need from the designer

The running list for the next design request. When one goes out, copy the items it covers into a brief (as
`REMAINING-BRIEF.md` did) and strike them here when they come back signed off. Started 2026-10-06.

**2026-10-07:** everything still owed, except the starter deckplans and the recorded audio, went out in `REQUEST-C.md`.
**2026-10-08:** it came back (`v2/crew/`, `v2/warden-c/`, `v2/updates/`) and was reviewed; what is left is below.

## 1 · Signed off at Gate 1 (Andrés, 2026-10-08): M1 complete

Andrés asked for M1's last pass to be finished in the boards instead of sent back; the developer did it on 2026-10-08. Nothing
is owed by the designer for M1.

| Item | Done | Where |
|---|---|---|
| **Batch C · crew terminal** | Both conditions met: the crew CSS scoped to the crew pages (pixel-for-pixel proof), C-03-edit's `locked-revert` line | `v2/crew/SIGNOFF.md`, "Last pass" |
| **W-dock, W-03-later** | All fixes: the dock never scrolls the page, the timers' missing controls and new-timer form, token dragging, the collapsible row, the LOG's hidden roll | `v2/warden-c/SIGNOFF.md`, "Fixes done" |
| **Warden boards** | Roll targets as "< n"; batch A's port fixes folded into every stylesheet | `v2/warden/SIGNOFF.md` |

## 2 · Not asked for yet

- **Starter deckplans** (MAP-09, Gate 4): 4–6 original deckplans (freighter, station, derelict, colony…) with their
  zones pre-traced. An asset request, not a page; it waits for the map's zone format (M4).
- **Recorded audio presets** (AUD-04, P2, Gate 4): later.

## 3 · Done (2026-10-08)

- The app icons (PWA-01, `v2/updates/app-icons/`); RECOVER on both sides (W-03-recover, C-03-recover).
- Folded into the boards: W-10's SOUND TEST, W-03-demand's answer without its roll, W-03's sheet-full error,
  W-04-wizard's typed skills in step 5, the review decisions' states (queue full, NO ANSWER, the skill budget, FORGO
  and the credits step), the frame in Spanish at text size 3, and batch B's port fixes.
- Public pages: H-06 stacks at 390 (ported by hand, `v2/updates/README.md`); high contrast checked on all 31 states.
  One port note for us: H-06's delete confirmation sets danger text in `--c-danger` (4.34:1); the built page should
  use `--c-danger-ink`.

## 4 · Port notes (ours, not the designer's)

- The crew terminal's root sets `data-surface="crew"` (crew AGENT-NOTES §2).
- `packages/crt-theme` takes batch B's `--c-danger-ink` when batch B is ported, and `.dock { contain: size; }` with
  the dock tabs (it also stops a long safety alert scrolling the page in Spanish at text size 3).
