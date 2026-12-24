# Warden console · batch A · Gate 1 sign-off and port notes

**Signed off 2026-10-03 by Andrés** (Gate 1, Warden batch A), with the answers below. the developer's review of the delivery
found the port fixes listed after them; port the CSS unchanged except where a fix here says otherwise.

## Answers to the designer's questions (README "Open questions")

1. **APPLY DAMAGE quick action:** neutral on the crew cards. Danger stays for the lethal CONFIRM in the drawer.
2. **Dying and crit failure:** amber, with their icon and word (not the library's red).
3. **Check-in RED count:** stays danger red, with the word.
4. **KEEP ROOM in the end-session panel:** ticked by default for one-shots with two or more sessions.
5. **Shortcuts:** the PROPOSED ones are accepted, except that confirming the top prompt is `Shift ↵`, not `↵` (too easy
   to hit by accident).
6. **Named error states** (`error-room-full`, …): kept.

Also accepted: OPS crew cards scroll inside their panel (2 visible at 1280 × 800, 4 at 1440 × 900).

**Icons:** `nav.prev`, `nav.next` and `nav.collapse`, drawn by the designer in the PHOSPHOR style, are approved
(`docs/assets/APPROVALS.md`, ICONS-02). Add them to the library when the frame is ported.

## What the review checked (2026-10-03)

- All 184 wiring names in the brief are present (plus 29 added actions, listed in NOTES.md).
- No external requests. No page scroll on OPS and no horizontal scroll anywhere, at 1280, 1366, 1440 and 1920 wide,
  with the delivered CSS and with the repo's base.
- No visible text under 12 px; every control has an accessible name; live regions on prompts, the roll feed, safety
  alerts and demand answers; reduced motion is covered by the base's global rule.

## Port fixes

Applied with the theme port (2026-10-03, `packages/crt-theme/src/`, each marked `port fix (SIGNOFF.md #n)`): #1–#4. The
three icons are in the library. The rest apply as each page is ported.

1. **CSS base.** The delivery extended the original public CSS. Keep the repo's (`packages/crt-theme/src/`: `--fs-md`
   16 px from OQ-18 and the pixel `.icon` rule) and append only the two marked blocks. The layout still fits.
2. **Crew card labels.** `.vital__label` truncates: STRESS shows as "ST…" at 1280 in every language, and BLEEDING /
   ROUND and ARMADURA clip at text size 3. Let the Stress steppers wrap under the value instead (layout only, no new
   values).
3. **Contrast: prompts header.** "NEVER TIME OUT" on the danger header is a light label color (1.81:1; 2.66:1 in high
   contrast). It takes `--c-on-state`, like the header title (5.28:1).
4. **Contrast: danger text on dark surfaces.** The prompt kind labels (PANIC DUE, WOUND, TRAUMA, …) and the lethal
   rows of the damage breakdown use `--c-danger` as text: 4.34:1, under AA's 4.5:1. **Approved by Andrés 2026-10-03:** a text-only
   token `--c-danger-ink: oklch(0.75 0.16 25)` (4.76:1) for danger-colored text on dark surfaces; `--c-danger` stays
   for fills and borders.
5. **Spanish.** About ten UI labels have no `data-es` (GUNSHOT, GORE, DEATH SAVE, X-CARD, PAUSE, STR / SPD / INT / CBT /
   SAN / FEAR / BODY, CR, Remove, OPS): write them in the locale files. Names, codes and sample notes need none.
6. **Ids.** The mockups repeat whole blocks per state, so ids repeat (`prompts-h`, the editor fields). Components
   render once and generate their ids.
7. **Wizard skills step.** The sample gives a Scientist the Marine bonus. Wire it per class: Marine and Android, 1 expert
   **or** 2 trained; Teamster, 1 trained **and** 1 expert; Scientist, 1 master with an expert and a trained
   prerequisite, then 1 trained. The skill names and the tree come from the pack catalog (the sample's MECHANICS and
   FIELD KIT are invented).
8. **Demo files** (`demo/`, `index.html`, `screenshots/`) are not ported.

## Port decisions after Gate 1 (Andrés, 2026-10-04)

Every batch A page is built and approved: W-00, W-01 (2026-10-03), W-02, W-03, W-04 and W-10 (2026-10-04). Decided on
the way, where the port departs from a board:

- **W-10 shortcut sheet:** no BRIEF/PROPOSED tags. They were review notes; all the keys were accepted (answer 5).
- **W-10 REDUCE FX:** locked on when the system asks for reduced motion. The ported theme stills everything in that case
  anyway, so the switch shows ON and can't be changed; the board's hint says why.
- **Spanish armor points:** "PA" everywhere, OPS and CREW, though W-04's board says "AP". DR is "RD" (W-04).
- **W-04 skills without a catalog:** typed in step 5, not in KIT · BY HAND; the typed kit holds one weapon and items by
  name, the editor the rest. The class cards carry no class-ability text (book wording), only the stat choice.
- **W-10 SOUND TEST:** a row under AUDIO, not on the board (asked for 2026-10-04): a button per sting and the two ambient
  loops as a toggle, at the chosen volume, so every procedural sound can be heard before its feature lands.
- **W-04 unsaved edits:** kept per character while CREW is open; leaving the module drops them (no confirm).

## Corrections folded into the boards (2026-10-08)

The designer's corrections (`../updates/CHANGES.md`) are merged into these files: the frame in Spanish at text size 3
(1280 wide), W-10's SOUND TEST row, W-03-demand's answer whose roll left the log, W-03's `error-sheet-full`, W-03-damage's
`error-no-answer`, and W-04-wizard's typed skills and credits step. Port fixes #1–#4 are on the boards too (2026-10-08, by the developer
at Andrés' request), in every stylesheet that carries batch A's CSS (`warden-b/`, `crew/`, `warden-c/`), each marked
`port fix (warden/SIGNOFF.md #n)`: the pixel `.icon` rule and the 16 px body text (#1), the crew cards' labels (#2),
NEVER TIME OUT (#3) and danger text in `--c-danger-ink` (#4, with batch B's value, decision A). The corrections block
also gained `.dock { contain: size; }` (the dock never sizes the console; a safety alert in Spanish at text size 3
scrolled the page), and roll targets read "< n". Above the corrections block, the boards now match
`packages/crt-theme/src/` except `--c-danger-ink`, which the theme takes when batch B is ported; the block's rules
(`.dock`'s containment among them) go into the theme with the pages that use them.
