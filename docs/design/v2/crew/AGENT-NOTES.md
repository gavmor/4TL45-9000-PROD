# AGENT-NOTES · Crew terminal (batch C) · for the implementer

Read this first, then `NOTES.md` (one section per page) and `README.md` (layout, tokens, components). When they
disagree, the order of authority is:
1. `REQUEST-C.md` §3
2. `REMAINING-BRIEF.md` §6–7
3. `NOTES.md`
4. the HTML

## 1. What this is

These are static reference screens for the player's terminal: C-01 access, C-02 claim/create, and C-03 terminal (with
its programs and 15 overlays). They are a **visual and structural spec**. Rebuild them in the app's own components,
and keep the class names, tokens, wiring names and copy.

Place this folder next to the others: `docs/design/v2/crew/` beside `warden/` and `warden-b/`. ROOM LOST's BACK TO HOME
points to `../../public/pages/H-01.html`.

## 2. How to read a page

- `<html data-states>` lists the states, and `data-state` is the one showing. Use `?state=` to switch.
- `data-when` / `data-inert-when` are **demo duplicates**. Render each element once, from real state.
- `.terminal[data-program]` decides which program shows on the phone. `?program=` sets it in the demo; in the app it
  is router or UI state.
- The overlay files (`C-03-<name>.html`) draw the terminal behind, made inert, with the overlay on top. Build overlays
  as layers over `/crew`, not as routes.
- `html[data-stress]` holds the character's current Stress (0–20). Set it on every Stress change; the CSS does the rest.
- `html[data-surface="crew"]` turns the crew styles on. Set it on the crew terminal's root, and never on the Warden
  console: the crew block is scoped to it, because the two share one stylesheet.

## 3. Wiring contract

It is the same contract as batch B:
- `data-action` is a command, and its `data-*` siblings are its arguments.
- `data-field` is a bound value, and `data-list` marks a repeated collection.
- `data-autofocus` marks the first focus; `data-esc` / `data-esc-href` say what Esc does.
- `aria-keyshortcuts` is on the F-keys.

The names marked *added* in `NOTES.md` are mine. Rename them if the store already has an equivalent.

## 4. Demo only: do not ship

- `demo/`, `index.html` and every `data-demo-goto`.
- The URL params `?state`, `?program`, `?stress`, `?feedback`, `?lang`, `?text`, `?contrast`, `?fx` and `?demo`.
- The sample data (ORLA VANCE, R7KQ2M, the roster, the messages, the LOG).
- Every `.pack-slot` text. Those are placeholders the content pack replaces; never put book text there.

## 5. Rules that must survive implementation

1. **The server rolls.** The client never computes a die.
   - A check succeeds strictly **under** the target, so write targets as `< 52`, never `≤`.
   - 90–99 always fail. Doubles are criticals: 00 is a critical success and 99 a critical failure.
   - [+] and [−] cancel each other.
2. **Show only the Stress that changed.** Leave `roll.stress` empty when nothing changed (Stress at 20). The excess
   goes to the Warden as a prompt.
3. **Damage with [+]/[−]** shows both rolls, each with its dice and total, and marks the kept one. The Warden's feed
   does the same.
4. **NO ANSWER (no reply within 10 s)** is never shown as a refusal. Use the exact copy, offer a way to check (the LOG
   or a resync), and don't auto-retry a roll.
5. **FORGO** works only while neither the loadout nor any credits are rolled. Disable it with a one-line reason.
   Rolling credits never gives up the loadout.
6. **COMMIT under SHEET LOCK** needs the skills to match the class package exactly. Say how many picks are missing or
   extra, and link to step 5 (`SKILL_BUDGET`).
7. **SHEET LOCK:**
   - Trackables stay editable: Health, Stress, ammo, inventory, credits, conditions and notes.
   - Core fields show `act.lock`.
   - A refused edit (`LOCKED`) visibly reverts. NAV's `token-locked` shows the pattern.
8. **Roster privacy:** other crew show only name, pronouns, class, status, Health, Wounds, Stress, armor, bleeding,
   conditions, High Score and seat. Filter on the server.
9. **NAV shows only revealed zones and visible tokens** (the server filters). Labels are at least 12 px at 1×, and a
   lock badge never covers a zone label.
10. **Safety:**
    - It is violet and striped, never red. It has no single-key shortcut.
    - It is anonymous everywhere, including the LOG and the tickers.
    - X-CARD and PAUSE get a 3 s UNDO before they are sent.
    - The queues hold 50 at most, and a refusal says what to do instead (`QUEUE_FULL`).
    - A check-in is answered once, and the player never sees the tally.
11. **Takeovers queue one at a time, and tickers never block them.** Both are mirrored in the LOG.
12. **Demand** survives a reload until it is answered.
13. **Death save:** it is rolled hidden. It is revealed by CHECK VITALS, from any crewmate or the Warden, and then to
    the whole table.
14. **The result card** closes after 6 s or on a tap. The same roll reads identically on the card, in the Warden's feed
    and in the LOG.
15. **Disconnected:**
    - Edits queue locally.
    - Retries wait 1, 2, 4, 8, then 15 s, and RETRY NOW resets the wait.
    - ROOM LOST never retries.
16. **Sizes and access:**
    - Targets are at least 44 px. Body text and inputs are at least 16 px; labels at least 12 px.
    - The F-key bar is at least 56 px, plus the safe area.
    - Nothing clips at 320 px with text size 3.
    - Every page meets WCAG 2.2 AA, in high contrast too.
    - REDUCE FX and `prefers-reduced-motion` stop all animation: boot, dice landing, scan sweep, stress.
17. **No native dialogs.** Panels take the focus, make the page behind them inert, and give the focus back when they
    close.

## 6. Suggested build order

1. **The terminal frame:** strip, vitals, programs and F-keys across the three breakpoints, plus `data-stress`.
2. **The CREW program,** then the roll panel and result. Wire them to the server roll.
3. **C-01, then C-02,** reusing W-04-wizard's step logic.
4. **COMMS and LOG,** then NAV (reuse W-05's renderer in its player mode).
5. **The overlays:** demand, panic, wound and event; then safety; then no-signal, disconnected, room-lost and offline;
   then recover and self-damage; finally the audio chip.

## 7. Acceptance check for each page

- Every state matches at 390 × 844, 360 × 780, 768 × 1024, 1440 × 900 and 1920 × 1080. At 320 px with text size 3,
  nothing clips.
- The Spanish text doesn't clip. High contrast, REDUCE FX and STRESS FEEDBACK OFF are all correct.
- Every name in `NOTES.md` is wired.
- Tests cover rules 1–6, 8–10 and 13.
