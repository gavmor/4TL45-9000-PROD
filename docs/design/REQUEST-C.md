# 4TL45-9000 · Design request · batch C and everything still missing

> **For Andrés:** give the design agent this file, `REMAINING-BRIEF.md`, and four folders: `docs/design/v2/warden-b/`
> (the latest CSS: batch A + batch B), `docs/design/v2/warden/` (batch A, including W-04-wizard), `docs/design/v2/public/`
> and `docs/assets/icons/`. Put what comes back in `docs/design/v2/crew/`, `docs/design/v2/warden-c/` and
> `docs/design/v2/updates/`, then tell the developer.

---

## 1 · Your task

Batches A and B of the Warden console are approved and being built. Deliver the rest, in this order:

| # | Delivery | Folder | Spec |
|---|---|---|---|
| 1 | **Batch C · crew terminal:** C-01 Access, C-02 Character, C-03 Terminal with every program and overlay. **First:** the table test waits on it | `crew/` | `REMAINING-BRIEF.md` §6 and §7, changed by §3 below |
| 2 | **Warden, last pieces:** W-dock, W-03-later, and W-03-recover (new) | `warden-c/` | `REMAINING-BRIEF.md` §8, and §4 below |
| 3 | **Corrections** to delivered boards, and the **app icons** | `updates/` | §5 and §6 below |

Everything else in `REMAINING-BRIEF.md` still holds: the rules for every page (§4), the handoff format (§5), the
checklist before handing back (§9).

## 2 · Style base (changed since the brief)

- Extend **batch B's** `warden-b/styles/tokens.css` and `components.css` (they hold batch A's blocks plus batch B's).
  Add a new block marked "batch C additions". Change nothing above it, except the corrections in §5.
- Batch B's Gate 1 answers now apply too: monster tokens are orange (`--c-token-monster`), always with icon and label;
  OVERRIDE tags are neutral steel, not amber; `--c-danger-ink` is batch B's value.
- **Crew NAV uses W-05's map language:** the same zones, token kinds and colors. Zone and token labels are at least
  **12 px at 1× zoom**, and a token's lock badge never covers its zone's label.
- **The event takeover and ticker** (C-03-event) are the real versions of the stand-in in W-07's preview ("CREW
  TERMINAL · BATCH C"). Keep the same fields: headline, subline, body, severity, 7-block hazard stripes.

## 3 · Batch C: changes to `REMAINING-BRIEF.md` §7

Decided after the brief was written. Each one changes a page or adds a state.

1. **C-02, step 6 KIT:** FORGO THE LOADOUT is available only while **neither the loadout nor any credits** have been
   rolled. Once either is rolled, show it disabled with a one-line reason. The ×10 credits roll may come before or
   after the loadout; do **not** warn that rolling credits gives up the loadout (it no longer does).
2. **C-02, step 9 REVIEW:** while SHEET LOCK is on (a session is running), COMMIT also needs the skills to match the
   class's package exactly. Add state `step-review-skills`: COMMIT held, a line saying how many picks are missing (or
   how many too many), linking to step 5.
3. **NO ANSWER, on every action error.** When the ship doesn't answer within 10 s, the action may still have landed, so
   it is never shown as a refusal. Use this exact copy:
   - EN: **NO ANSWER** · "The ship didn't answer, and it may have gone through. Check before you try again."
   - ES: **SIN RESPUESTA** · "La nave no respondió y puede que haya llegado. Compruébalo antes de volver a intentarlo."

   Show it as state `error-no-answer` on C-03-roll, and on C-02 at one roll step. Note in NOTES.md that every action
   error has this variant.
4. **SAFETY panel, refusals:**
   - **SUGGEST:** suggestions wait in a queue the Warden clears. When 50 are already waiting, a new one is refused.
     Add state `suggest-full`: the queue is full, try again later.
   - **X-CARD / PAUSE:** when 50 signals are already waiting, a new one is refused. Add state `signal-full`, with a
     plain line telling the player to tell the Warden directly.
5. **C-03-result, Stress change:** show only the Stress the roll actually changed. At Stress 20 a failure changes
   nothing, so no "+1 STRESS" appears (the excess becomes a prompt for the Warden). `roll.stress` may be empty.
6. **ROLL DAMAGE with [+]/[−]:** the result shows both rolls, each with its dice and total, and marks the one kept, as
   the Warden's roll feed does.
7. **RECOVER on the crew side** (`recover`): the same three choices as W-03-recover (§4).

## 4 · Warden, last pieces → `warden-c/`

- **W-dock** (`pages/W-dock.html`): as `REMAINING-BRIEF.md` §8.
- **W-03-later** (`pages/W-03-later.html`): as `REMAINING-BRIEF.md` §8. The approved OPS layout must still fit
  1280 × 800 with no page scroll.
- **W-03-recover** (`pages/W-03-recover.html`, new). No board shows RECOVER yet. Opened by the crew card's quick action
  (`recover`) or `V`. A small in-page panel for the selected character:
  - **HEALTH:** restore by an amount (a stepper) or TO FULL. Disabled when Health is full.
  - **REMOVE A WOUND:** disabled at 0 Wounds.
  - **STOP THE BLEEDING:** disabled when not bleeding.
  - Each disabled choice says why. CONFIRM applies one choice and writes a LOG line; `Esc` closes.
  - States: `open` · `confirming` · `error` · `error-no-answer`.
- **NO ANSWER** on the Warden side: show the §3.3 variant once, on the APPLY DAMAGE drawer, as state
  `error-no-answer`.

## 5 · Corrections to delivered boards → `updates/`

Return each corrected file as a full copy at its original path inside `updates/` (for example
`updates/warden/pages/W-10.html`, `updates/public/pages/H-06.html`, `updates/warden-b/styles/components.css`).
List every change, page by page, in `updates/CHANGES.md`. These states already exist in the built app; the boards
must show them so they stay the source of truth.

**Batch A (`warden/`):**
- **W-10:** a SOUND TEST row under AUDIO, with the hint "Each sound at this volume. Muted, nothing plays." It has one
  button per sound (RELAY, TELETYPE, ALARM, KLAXON, STATIC, TRACKER, HEARTBEAT) and the ambient loops ENGINE and AIR
  as toggles.
- **W-03-demand:** an answered row whose roll has left the log: no dice, just the word ANSWERED.
- **W-03 prompts:** the error "THE SHEET HOLDS 12 WEAPONS AND 60 ITEMS AT MOST · REMOVE ONE FIRST".
- **W-04-wizard:**
  - Without a skill catalog, skills are typed in step 5, not in KIT · BY HAND.
  - The credits step loses its warning about giving up the loadout.
  - FORGO follows §3.1.
- **The frame, in Spanish at text size 3, 1280 wide:** the rail's TRIPULACIÓN touches its key box, and the system bar
  wraps to two rows. Fix both.

**Batch B (`warden-b/`), the port fixes in `warden-b/SIGNOFF.md`:**
- `.btn--danger` text uses `--c-danger-ink`.
- Map labels at least 12 px at 1×.
- A zone's label is kept clear of the lock badges of the tokens inside it.
- The broadcast composer's BODY is shorter: the whole composer, targets included, fits at 1440 × 900.
- OVERRIDE tags take the neutral tag style.
- REPLAY steps with `←` / `→`.
- BROADCAST NOW has no shortcut.

**Public pages (`public/`):**
- **H-06** renders 633 px wide at 390 px. Make it fit 390 with no horizontal scroll (stack EN above ES).
- **HIGH CONTRAST** was never reviewed on the public pages. Check every page and state, and fix what fails AA.

## 6 · App icons → `updates/app-icons/`

There is no favicon or app icon yet, and no graphic mark: the header only sets "4TL45-9000" as text. Design a
compact mark from that wordmark, in the Night watch style and readable at 16 px, then deliver:
- `favicon.svg` and `favicon-32.png`
- `icon-192.png` and `icon-512.png`
- `icon-maskable-192.png` and `icon-maskable-512.png` (the mark inside the maskable safe zone)
- `apple-touch-icon-180.png`
- the theme color, as an existing token's value

Show them all on one review page.

## 7 · Not in this request

- Starter deckplans (an asset request once the map's zone format exists).
- Recorded audio presets.
