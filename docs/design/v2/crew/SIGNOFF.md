# Crew terminal · batch C · Gate 1 review

**Delivered 2026-10-07** (C-01 access, C-02 claim or create, C-03 terminal with its four programs, CONFIG and 14
overlays: 21 files, 113 states), against `docs/design/REQUEST-C.md` and `docs/design/REMAINING-BRIEF.md` §6–7.

**Gate 1 outcome: approved with changes** (Andrés, 2026-10-08, taking the developer's recommendation). The first pass was
held (2026-10-07) for the eight fixes below; the second delivery (2026-10-08) has all of them, verified. Two
conditions come back with the designer's next pass (see "Second pass"): the crew CSS scoped to the crew pages, which
**blocks the port**, and one line of copy. Then port the CSS unchanged, as with batches A and B.

## Answers to the designer's questions (README "Open questions")

1. **Your own token:** stays nominal green with its ring and `map.token_self`. Color is never the only signal, and no
   new hue is needed.
2. **The result card under REDUCE FX:** it still closes after 6 s. REDUCE FX stills motion, not timing, and the LOG
   keeps every result.
3. **Stress feedback at 20:** fine as drawn. Rendered with effects on, the text stays fully readable.
4. **CONFIG on a phone:** it keeps replacing the program. It has too many controls for a sheet.

## What the review checked (2026-10-07)

- Every page and state rendered at 390, 360, 768, 1440 and 1920 wide, at 320 with text size 3, in Spanish at text
  size 3 (390 and 1440) and in high contrast (390 and 1440): 1 130 renders.
- Passed:
  - no page scroll sideways, no text under 12 px, phone inputs at 16 px;
  - no text under AA contrast (where the backdrop is a plain color);
  - no request outside the folder, no script error;
  - every brief wiring name present, except those in fixes 4 and 5;
  - the seven REQUEST-C §3 changes are all in.
- The CSS above the "batch C additions" marker is batch B's, byte for byte, except the declared map labels at 12 px
  (batch B port fix 3, done early).
- No text from the private pack (the pack guard, run with this folder included).

## Fixes sent back

1. **Panic entry (rules):** C-03-panic `panic` rolls 05 but prints ENTRY 07. The entry is the d20 rolled: ENTRY 05.
2. **Encounter state at 390 and 360:** ROUND 3 + the timer + SAFETY + CONFIG make the terminal 426 px wide, cutting
   off CONFIG, F4 LOG, the right stat column and BODY. The strip must wrap whenever it doesn't fit; SAFETY stays fully
   visible.
3. **C-03-no-signal `dead`:** CREATE OR CLAIM A NEW CHARACTER overflows its button at 320 with text size 3, and in
   Spanish at 390.
4. **No trackables editor:** EDIT TRACKABLES (`edit-trackable`) opens nothing; `save-sheet` is missing. Asked for:
   Health, Stress, ammo, inventory, credits, conditions and notes; SAVE; a refused edit (`LOCKED`) reverting; NO
   ANSWER.
5. **C-02:** SAVES, HEALTH and CREDITS are drawn only after their roll. Their ROLL buttons (`roll-saves`,
   `roll-health`, `roll-credits`) are missing.
6. **Touch targets under 44 px:**
   - C-01's EN/ES switch (36 × 32);
   - CONFIG's EN/ES and TEXT SIZE buttons (32–43 px wide) and VOLUME slider (24 px tall);
   - C-02's two error links;
   - C-03-recover's choices (the whole row becomes the target).
7. **C-01 `booting`:** the boot lines have no Spanish.
8. **Reconnect timing:**
   - Retries wait 1, 2, 4, 8, then 15 s (`apps/client/src/console/live.ts`). C-03-disconnected shows 6 s at attempt
     3, and AGENT-NOTES says "up to 30 s".
   - AGENT-NOTES rule 13: the Warden can CHECK VITALS too.

## Not needed

- The `screenshots/` folder: we render every state ourselves. `demo/capture.mjs` is batch A's script; it is not used.

## Second pass (2026-10-08)

Delivered with `warden-c/` and the board corrections (`updates/`): 22 files, 120 states, the new page `C-03-edit`
(EDIT TRACKABLES) among them. The base CSS is now batch B's with the corrections (`../warden-b/`), byte for byte.

**All eight fixes verified** on the renders: ENTRY 05; the encounter strip wraps at 390 and 360 with SAFETY whole; the
dead screen's button wraps; `C-03-edit` with `edit`, `saving`, `locked-revert`, `error-no-answer`; the
not-yet-rolled SAVES, HEALTH and CREDITS with their ROLL buttons; every listed target at 44 px or more; the boot lines
in Spanish; retries 1, 2, 4, 8, 15 s. The same render check as the first pass (1 200 renders) is clean: nothing cut
off or off screen, no text under 12 px, no AA failure, no request outside the folder, every brief wiring name
present. Text over the striped safety and static patterns reads well by eye.

**Conditions for the port** (sent back 2026-10-08):

1. **Scope the crew CSS.** The "batch C additions" block redefines 24 classes batch A and B already use (`.vital`,
   `.vital__label`, `.vital__value`, `.wizard` and its parts, `.die`, `.die--kept`, `.die--dropped`,
   `.dice-tray`, `.breakdown`, `.roster`, `.status-word`, `.telemetry`, `.skill-tree`, `.budget`,
   `.choice-grid`, `.lv-list`, `.no-answer`, `.btn--block`, `.btn--safety`, `.lock-mark`). One stylesheet
   serves both consoles, so this changes approved Warden screens (the OPS crew cards lose their health-cell row on
   every warden-c page; `.wizard` turns full height; `.telemetry` is hidden). Every crew rule goes under the crew
   pages (for example `html[data-surface="crew"]`) or gets its own name.
2. **C-03-edit, `locked-revert`:** under SHEET LOCK the server refuses the whole save when one field is locked
   (`LOCKED`, `packages/shared/src/character-intents.ts`), so nothing was saved. The line becomes:
   "It goes back to 2. Your other changes are still here: save again."

**Port notes (ours):** the icons embed a provenance manifest (7.7 KB of the favicon's 8.7 KB): strip it when the icons
are wired in. The pages link their favicon from `../../updates/app-icons/`.

## Last pass (2026-10-08 at Andrés' request)

Andrés asked for M1's last pass to be finished here rather than sent back. Both conditions are met. **Signed off by Andrés
on 2026-10-08: M1 complete; the port can start.**

1. **The crew CSS is scoped.** Every rule of the "batch C additions" block now reads
   `:where([data-surface="crew"]) …` (or `html:where([data-surface="crew"])[…]`), and every crew page sets
   `data-surface="crew"` on `<html>`. `:where()` adds no specificity, so the crew pages cascade exactly as drawn.
   `.recover-choice` stays global (W-03-recover shares it). Two global names the block redefined are renamed: the token
   `--die` (72 px, batch A's is 44 px) is `--crew-die`, and the keyframes `die-land` (batch A's dice animation) are
   `crew-die-land`. **Proof, pixel for pixel:** every crew page and state at 390 and 1440 renders identically before
   and after, and every batch A and B page and state at 1440 renders identically with the crew stylesheet as with its
   own: 357 of 357 renders identical in the final run (an earlier run had one render that differed between two runs of
   the same CSS too: render noise).
2. **C-03-edit, `locked-revert`:** "The Warden turned SHEET LOCK on while you were editing, so nothing was saved. It
   goes back to 2. Your other changes are still here: save again." (Spanish too); NOTES.md says the same.

**Also folded into the base CSS** (every stylesheet, `../warden/SIGNOFF.md`): batch A's port fixes, among them the
16 px body text (OQ-18), so the boards now render as the built console does. The crew render check after all of it is
clean.

**For the port:** set `data-surface="crew"` on the crew terminal's root (AGENT-NOTES §2), never on the console.

## Port decisions (C-03 CREW, roll and result, 2026-10-09)

- **ROLL DAMAGE** opens the roll panel with only its third step, [+] and [−] (REMAINING-BRIEF §7.2 asks for them; the
  board links straight to the result). Its footer shows the weapon's formula and wound type where a check shows its target.
- **↵ rolls** from the choices too (the hint on ROLL D100). CANCEL, × and CHECK THE LOG keep their own ↵; with nothing
  picked ↵ presses the focused stat; after NO ANSWER nothing rolls from the panel (the roll may have landed). The panel
  opens with the focus on the stat it was opened with (on STR when R opened it with nothing picked); NO ANSWER puts it on
  CHECK THE LOG.
- **The result card** closes on a tap anywhere, the dim scrim included, as well as on × and after 6 s.
- **CHARACTER IN CREATION** says CONTINUE CREATION: the server keeps no step number to show "STEP 5 OF 9".
- **Waiting for their overlays:** RECOVER, EDIT TRACKABLES, APPLY DAMAGE TO MYSELF and CREATE OR CLAIM show disabled, with
  a tooltip, until C-03-recover, -edit, -damage and C-02 are built.
- **Combat's short label** stays CBT (the console's), not the board's CMB.
- **The roster** lists the other seats' characters as OPS does: a crewmate who died stays, as DEAD (the board shows none),
  and a character with no player (unassigned, or waiting to be claimed) isn't crew.
- **C-02 (2026-10-09):**
  - Step 1's BACK leaves for the terminal, not the choice: the character is already in creation (it holds the seat),
    and the CREW file's CONTINUE CREATION brings it back at the first step not done.
  - The typed kit has a PATCH input under TRINKET AND PATCH (the board draws one input); COMMIT needs both.
  - The kit's pack slot also lists the trinket and patch rolled, so the player sees what landed before the review.
  - The class's stat pick offers only the stats the pack allows (the Warden's grid also shows the rest, dashed).
  - Once the skill bonus is spent, the chips that no longer fit are drawn as `skill-chip--needs` (dashed, off), with
    their reason as a tooltip, like the ones waiting for a prerequisite.
  - Without a catalog, typed skill rows take a name and a tier select (the board shows only the help line).
  - A creation roll the log no longer holds (a session started mid-creation) shows the sheet's value without its dice.
  - NO CARRIER covers C-02 as it does the terminal (the board draws none for this page).
- **C-03-demand (2026-10-09):**
  - The takeover's title takes the focus, not ROLL: a key meant for the page behind (Enter in the notes) must not
    answer it. Escape doesn't dismiss it.
  - Several demands wait their turn, the oldest first; an unconscious character's waits until they come round (the
    CREW file says rolls wait).
  - With no label from the Warden, the title is what to roll ("SPEED", "FEAR SAVE"). A demand that grants or imposes
    [+]/[−] says so ("[+] GRANTED", "[−] IMPOSED"); one with no skill says "No skill for this one."; a Rest Save shows
    its target against the worst save.
  - After NO ANSWER, ROLL stays: the server takes one answer per seat (ALREADY_ROLLED), so a second tap can't roll twice.
  - **CSS correction (review):** an alarm screen's body that doesn't fit starts at the top and scrolls (`safe center`);
    centred, a 40-character question with eight skills lost ROLL DEMANDED and its first line out of reach at 375×667.
    Nothing moves where it fits. Fixed in `styles/components.css`, then copied to the theme.
- **C-03-panic (2026-10-09):**
  - It opens on the outcome: the server rolls at the Warden's CONFIRM, before the takeover can show (§5.7), so the
    board's `rolling` state never comes; the die's landing stands in for it.
  - Only a panic that lands while the terminal is open takes the screen; one not yet dismissed is gone after a reload
    (the roll stays in the LOG).
  - With [+] or [−] the dropped die sits beside the kept one and the line ends in [+] or [−], as on the result card.
  - A pack with no panic table says the Warden reads the entry ("ENTRY 05" and that line in the slot).
  - The title takes the focus, as on a demand; Escape dismisses it, as UNDERSTOOD does. The focus announces it (the
    dialog's name and its verdict) instead of the board's `aria-live`, which doesn't speak what a region opens with.
- **CSS correction:** the action grid's buttons wrap their label (REST SAVE in Spanish ran into RECOVER at 320 px with
  text size 3, on the board too), under 360 px the ↵ hint on ROLL D100 is hidden (it was cut off), and the ammo row
  wraps whole, its readout ("2 / 3") never breaking; fixed in `styles/components.css`, then copied to the theme.
- **C-03-wound (2026-10-09):**
  - Each wound the server rolls for this character takes the screen, the oldest first (a hit that carries over makes
    several); like a panic, only the ones that land while the terminal is open, and Escape dismisses as UNDERSTOOD does.
  - The line under the title is the vitals as they are now ("WOUNDS 2 / 2 · HEALTH 14 / 14"), not the board's "HEALTH HIT
    0 · … · HEALTH RESET TO 14": the player's state doesn't say how the wound came (Health past 0, or wounds directly),
    and Health after a carry-over isn't the maximum.
  - BLEEDING n A ROUND shows whenever the character is bleeding; a wound's own bleeding arrives later, with its effects.
  - Spanish names the damage type as the console does (DISPARO, not the board's BALA).
  - A pack with no wound table says the Warden reads the entry, as on a panic.
- **C-03-no-signal (2026-10-09):**
  - A state, not an event: it shows while the character is dying or dead, through a reload, and Escape doesn't close
    it. It waits for any wound or panic takeover still to read (the last wound's d10 comes first, then NO SIGNAL).
  - The line over the d10 says VITALS CHECKED, not "OKAFOR CHECKED YOUR VITALS": the player's state doesn't say who
    checked (the brief asks only that the d10 shows), and naming them would take a contract change.
  - The dead state reuses the CREW file's words: "The file stays in the archive…", with no pronoun (the board says
    "Her file"), and Spanish MUERTO as the console says it.
  - READ THE LOG shows disabled, with a tooltip, until the LOG (C-03-log) is built.
  - A pack with no death table says the Warden reads the result, as on a panic or a wound. The Warden's outcome lifts
    the screen when it leaves the character alive.
- **C-03-safety (2026-10-09):**
  - SAFETY on the strip opens it; its title takes the focus. Closing the panel while a signal counts down sends it:
    only UNDO takes it back.
  - The note hides while a CHECK-IN waits for an answer and while the suggestion form is open (the board hides it in
    every CHECK-IN state; once answered it comes back, since the Warden may leave a CHECK-IN open a long time).
  - The CHECK-IN is answered once: the page remembers it, and after a reload the server's ALREADY_ANSWERED reads as
    answered. A refused signal or suggestion says why: the board's words for a full queue, "TOO MANY AT ONCE" for the
    three-a-minute limit, the shared NO ANSWER line otherwise; a full signal queue disables both buttons.
  - Empty lists say "None yet."; after a suggestion, SUGGESTED says only the Warden sees it; SUGGEST waits for text.
  - The Warden's answer to any signal (SAF-02) is the board's safety ticker under the strip (C-03-event `ticker-safety`),
    CONTENT SKIPPED or TAKING A BREAK, on every terminal, until dismissed; like the takeovers, only those that land
    while the terminal is open.
  - **Reachable from every crew screen (SAF-01; Andrés, 2026-10-09):** the boards cover the strip's SAFETY with the
    full-screen takeovers and leave it off C-02. SAFETY is also at the foot of every takeover (DEMAND, PANIC, WOUND,
    NO SIGNAL) and in C-02's header, and opens the same panel over it; closing it gives the focus back there. On NO
    SIGNAL it sits below the dead hardware, whose grayscale would take its violet.
  - **The CHECK-IN cue (Andrés, 2026-10-09):** while a CHECK-IN waits for this terminal's answer, every SAFETY button
    reads CHECK-IN with a pulsing dot (`.status-dot--pulse`, already in the theme); the answer is kept for the tab
    (sessionStorage), so a reload doesn't bring the cue back.
- **C-03-recover (2026-10-09):**
  - RECOVER on the CREW file opens it for the player's own character while it lives; the first choice there is
    something to do for is picked, Health starting at what brings it to full (TO FULL pressed whenever the amount
    reaches full; the board leaves it unpressed at 3 of 3).
  - Each choice with nothing to do says why, the board's way for all three: "Health 14 / 14: nothing to restore.",
    "No wounds, so there's nothing to remove.", "Not bleeding…".
  - CONFIRM closes it once the server answers (the server writes the LOG line). The board's LOCKED error has no rule
    behind it (the server never locks recovery), so it isn't ported; any refusal reads as on the roll panel, NO
    ANSWER with its block.
- **C-03-edit (2026-10-09):**
  - EDIT TRACKABLES on the CREW file opens it while the character lives. SAVE sends only what changed since it
    opened, in one `character:update`, and is off while nothing has; ammo is merged into the weapons as they are now.
  - The Stress minimum is a stepper while SHEET LOCK is off, the padlock readout while it is on (as drawn); Health's
    maximum is never edited here ("/ 14", "· MAX LOCKED" under the lock). Stress can't go under the minimum.
  - LOCKED (the lock came on while editing): the minimum goes back with the board's revert row and words; the other
    edits stay, to SAVE again. NO ANSWER: the board's block, and CHECK THE SHEET resyncs and reloads the editor from
    the sheet as the server has it.
  - Credits is a number input (1200), not the board's "1.2KCR", so the value is never ambiguous; the CREW file still
    shows it as 1.2KCR. A condition's ADD opens its name field (the column is too narrow for a field beside a button);
    ADD or Enter adds it. ADD for an item waits for a name.
  - Weapons that count no shots (melee) have no ammo rows. The `vit.stress_min` icon is wired into the client.
- **C-03-damage (2026-10-10):**
  - APPLY DAMAGE TO MYSELF shows on the CREW file only while the room allows it (`selfDamage`); turned off while open,
    it closes. A plain number previews at once. A formula's ROLL AND PREVIEW asks the server to roll it
    (`roll:damage`, a public LOG line); the field then holds, so CONFIRM applies exactly that total (`damage:apply`
    with the amount). No dice are rolled in the browser.
  - The breakdown is the rules engine's, step by step, from the Warden's drawer (W-03): the board's example ("ARMOR · 3
    PA · HOLDS, NOT DESTROYED −3") contradicts the engine, where armor stops a hit under its AP whole and is destroyed
    by one at or over it. After a roll, the roll's row stands for the damage line.
  - The type starts at BLUNT; anything that isn't a number or dice says what it takes. A refusal because the
    Warden turned it off says so; NO ANSWER disables CONFIRM (the hit may have landed).
- **C-03-log (2026-10-10):**
  - The LOG renders from the room's event log as this seat may see it: the server's sync tail (LOG_TAIL, 200), then
    each event as it arrives (the client keeps 300), keyed by `seq`, newest first; a reload shows the same lines.
  - Lines now: rolls (with the outcome, the total against its target or the dice, and the Stress they changed),
    demands, hits, recoveries, status and Stress changes, revealed death saves, joins, drops and leaves, sessions,
    encounters and rounds, and the Warden's answers to safety signals and an open CHECK-IN (violet, no names). Comms,
    ship events, timers, map reveals and audio get their lines with their modules (M4–M5); COMMS says "Nothing here
    yet." Names are the character's (the callsign while the seat has none), not the board's surnames.
  - For it, a player's socket now also gets a character's new status and Stress as they change (both public on every
    roster card, CRW-05), besides the projection; a payload test proves nothing else of the patch goes along.
  - Creation is rolled in the open, so each character's creation rolls are LOG lines too. Their keys are now words in
    both languages (SPEED, MAX HEALTH, CREDITS…), in the Warden's roll feed as well.
  - READ THE LOG on NO SIGNAL opens the LOG over it. The Warden's dock LOG (LOG-02) waits for its design (W-dock).
