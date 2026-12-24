# Warden console · batch B · Gate 1 sign-off and port notes

**Signed off 2026-10-06 by Andrés** (Gate 1, Warden batch B: W-05 MAP with its token and zone-environment panels,
W-06 COMMS with its channel and members panels, W-07 EVENTS + AUDIO, W-08 NOTES, W-09 REPLAY), taking the developer's
recommended answers below. Port the CSS unchanged except where a fix here says otherwise. Batch A's sign-off
(`../warden/SIGNOFF.md`) still applies.

**Still to come from the designer** (asked for in `docs/design/REMAINING-BRIEF.md`, not in this delivery): W-dock (the
dock's COMMS / LOG / NOTES tabs) and W-03-later (OPS's mini-map, timers and quick events panels). Until then the dock
and those panels keep reading "not yet available".

## Answers to the designer's questions (README "Open questions")

1. **Monster token color:** orange (`--c-token-monster`) is approved, a new hue that stays apart from danger red and
   warning amber, always with its icon and label.
2. **Safety in replay:** safety markers stay violet and striped in the grey replay, so safety is never mistaken for
   anything else. They stay anonymous.
3. **FORCE EDIT:** a primary button with its confirm, not danger: editing a live map's geometry destroys nothing (a
   redrawn zone keeps its reveal state and tokens).
4. **A 100 % pop-out of the event preview:** not needed. The 50 % preview is pixel-exact.
5. **Shortcuts:** accepted (MAP `V`, `T`, `M`, `G`, `−` / `=` / `0`; REPLAY `Space`; `Ctrl ↵` sends from a panel),
   with two changes:
   - REPLAY steps with `←` / `→`, not `,` / `.`: `,` opens settings everywhere in the console (W-10).
   - BROADCAST NOW has **no** keyboard shortcut. Enter in a field never submits a drawer (batch A's rule).
6. **The four panels as separate files:** kept as files for review; built as drawers on their module's route.

## Decisions from the review (Andrés, 2026-10-06)

- **A. `--c-danger-ink`:** batch B's value is adopted for the whole console, replacing batch A's (approved
  2026-10-03): `oklch(0.80 0.12 25)`, and `#ffa498` in high contrast. On tinted panels batch A's value reached only
  3.96:1; this one reaches 4.84:1 (6.15:1 in high contrast).
- **B. Mixer:** two bus levels, BEDS and STINGERS (the brief asked for one). The room's audio state gains a stinger
  level beside the bed's; each player's own volume and mute still win.
- **C. OVERRIDE tags** (a zone reading that departs from the global one): neutral steel, not amber. Amber stays for
  warnings and private lines.

## What the review checked (2026-10-06)

- All 92 wiring names and states the brief asks for are present, plus the designer's additions (listed in NOTES.md).
- 306 renders (every page and state at 1280, 1366, 1440 and 1920 in English and in Spanish at text size 3, and in high
  contrast at 1440): no page scroll, no horizontal scroll, no request outside the folder, every control named.
- Every UI string has its Spanish; only names, typed messages, file names and the phone stand-in have none, rightly.
- The CSS above the "batch B additions" marker is batch A's, byte for byte.
- No text from the private pack (the pack guard's check, run over the folder).

## Port fixes

1. **CSS base.** As in batch A: keep the repo's `packages/crt-theme/src/` and append only the "batch B additions"
   blocks, with the fixes below.
2. **Danger text.** `--c-danger-ink` takes the value in decision A, and `.btn--danger` (the outline danger buttons:
   DELETE, CLOSE) colors its text with it; `--c-danger` stays for its border and fills. DELETE in the zone editor read
   3.61:1.
3. **Map labels.** Zone and token labels render at 10–11 px at 1× zoom. Make them at least 12 px at 1×.
4. **Map collisions.** A token's lock badge covers its zone's REVEALED label (AIRLOCK B and BRANDT). Keep a zone's
   label clear of the tokens inside it.
5. **Broadcast composer.** The BODY field is tall enough to push SOUND and TARGETS below the fold at 1280 × 800.
   Shorten it so the whole composer, targets included, shows without scrolling at 1440 × 900 and with the least
   scrolling at 1280 × 800.
6. **OVERRIDE tags** take the neutral tag style (decision C).
7. **Shortcuts:** REPLAY steps with `←` / `→`; BROADCAST NOW has none (answer 5).
8. **Demo files** (`demo/`, `index.html`, `screenshots/`, every `data-demo-goto`, the `.crew-mock` stand-in) are not
   ported. The W-07 preview renders the crew terminal's real takeover and ticker once batch C exists.

## Server work these pages need

Only the notes are built server side (`notes:set`). MAP, COMMS, EVENTS, timers, environment, audio uploads and REPLAY
are M4–M6 work: each page lands with its backend, its fog-of-war payload tests, and its diagram update.

## Port fixes folded into the boards (2026-10-08)

Fixes 2–7 above are now on the boards (`../updates/CHANGES.md`), merged unchanged; the CSS also carries batch A's
corrections block.
