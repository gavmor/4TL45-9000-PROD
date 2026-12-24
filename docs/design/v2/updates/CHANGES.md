# Corrections to delivered boards · updates/

Each file below is a **full copy** of the corrected file, at its original path inside `updates/`. Copy `updates/*` over
`docs/design/v2/`. Nothing outside these files changed. In each stylesheet, the corrections are a block marked
"CORRECTIONS · 2026-10" at the end.

## Batch A · `warden/`

**`warden/styles/components.css`**: the batch A file plus a corrections block:
- **The frame in Spanish at text size 3, 1280 wide:**
  - Rail labels get a tighter size and letter-spacing and may wrap, so TRIPULACIÓN no longer touches its key box.
  - Below 1440 px, the system bar's labels (ROOM, CODE, SESSION…) are hidden visually and kept for screen readers.
    The values shrink one step, so the bar stays on one row.
- **New classes:** `.sound-test`, `.outcome--answered`, `.answer--expired`, `.no-answer`, `.typed-skills` /
  `.typed-skill`.

**`warden/pages/W-10.html`:** a SOUND TEST row under AUDIO.
- The hint reads "Each sound at this volume. Muted, nothing plays."
- One button per sound: RELAY, TELETYPE, ALARM, KLAXON, STATIC, TRACKER, HEARTBEAT (`test-sound`, `data-sound`).
- The ambient loops ENGINE and AIR are switches (`toggle-loop`, `data-loop`).

**`warden/pages/W-03-demand.html`:** in state `answered`, the last row is an answer whose roll has left the log. It
shows no dice, only ANSWERED (`.outcome--answered`).

**`warden/pages/W-03.html`:** a new state `error-sheet-full`. The prompts panel shows "THE SHEET HOLDS 12 WEAPONS AND
60 ITEMS AT MOST · REMOVE ONE FIRST" (ES: "LA FICHA ADMITE 12 ARMAS Y 60 OBJETOS COMO MÁXIMO · QUITA UNO PRIMERO").

**`warden/pages/W-03-damage.html`:** a new state `error-no-answer` on the APPLY DAMAGE drawer, with the exact NO
ANSWER copy (REQUEST-C §3.3).

**`warden/pages/W-04-wizard.html`:**
- **Skills typed in step 5:** a new state `skills-typed` holds the typed rows (name + tier, ADD, remove) for packs
  with no skill catalog. The SKILLS block is gone from KIT · BY HAND, whose text now says skills are typed in step 5.
- **Credits:** the credits step no longer warns about giving up the loadout. It now reads "×100 if the loadout was
  forgone."
- **FORGO** follows §3.1. Its reason reads "Only while neither the loadout nor any credits are rolled."

## Batch B · `warden-b/` (the port fixes in `warden-b/SIGNOFF.md`)

All nine pages were rebuilt (`W-05`, `W-05-token`, `W-05-env`, `W-06`, `W-06-channel`, `W-06-members`, `W-07`,
`W-08`, `W-09`), along with `styles/tokens.css` and `styles/components.css`:
- **`.btn--danger`** text uses `--c-danger-ink`.
- **Map labels:** zone labels, zone states, token labels and the file readout are all 12 px at 1×. The token label
  plate grew to fit.
- **Lock badges:** a token's lock badge (and its hidden badge) sits to the right of the token, not above it. It no
  longer covers the label of the zone the token is in.
- **The broadcast composer's BODY** is 2 rows (was 3), so the whole composer, targets included, fits at 1440 × 900.
- **OVERRIDE tags** take the neutral tag style. An overridden environment row gets a neutral steel tint instead of
  amber.
- **REPLAY** steps with `←` / `→` (`aria-keyshortcuts` on STEP BACK and STEP FORWARD).
- **BROADCAST NOW** has no shortcut, which is unchanged and now confirmed. Nothing in W-07 binds a key to it.

The components file now also carries the batch A corrections block, between the batch A and batch B blocks.

## Public pages · `public/`

**`public/styles/components.css`**: the file plus a corrections block. Under 640 px, `.data-table--stack` turns each
table row into a stacked card.

**`public/pages/H-06.html`:** the posts table uses `.data-table--stack`. At 390 px the `list` state was 646 px wide
because of the table, and it now fits with no horizontal scroll. Each post's EN and ES tags stack above one another
within its card. The other H-06 states already fit at 390.

**High contrast**: I checked every public page and state (H-01 to H-08, 31 states) with `contrast=high`, using an
automated WCAG check of every text node against its real background. **All pass AA**, so no change was needed. Text on
the striped safety and offline patterns is excluded from the automated check; it was checked by eye and passes.

## App icons · `app-icons/`

The files are `favicon.svg`, `favicon-32.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-192.png`,
`icon-maskable-512.png` and `apple-touch-icon-180.png`. `app-icons/index.html` shows all of them, with the markup and
the manifest entries.

- **The mark:** the "4" that opens 4TL45, drawn on the icon library's 16 × 16 pixel grid, in paper on steel-900.
  Steel-400 "+" corner marks frame it.
- **Scaling:** only by whole numbers (2, 6, 11, 12, 16 and 32 px per cell), so it stays crisp.
- **Maskable icons:** the mark sits inside the 80 % safe zone.
- **Theme color:** `#1d2d3d`, which is `--steel-900` (the value of `--c-ground`).

The crew pages now link the favicon and use this theme color; the earlier `#1b2733` was a guess.
