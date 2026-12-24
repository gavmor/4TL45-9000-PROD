# 4TL45-9000 · Warden console · batch A

Static HTML + CSS for the Warden console, extending the delivered **Night watch** public style. Covers the frame,
W-00, W-01, W-02, W-03 with its four dialogs, W-04 with the creation wizard, and W-10.

Open `index.html` to review every page and state. Its viewport switch resizes all previews to 1280 × 800,
1366 × 768, 1440 × 900 or 1920 × 1080, and it can switch every preview to Spanish or text size 3. Open any page
for the demo bar.

## Files

```
index.html                 review hub (state switcher per page, viewport, EN/ES, text size)
styles/tokens.css          public tokens.css + a "WARDEN CONSOLE · batch A additions" block at the end
styles/components.css      public components.css + the same marked block at the end
fonts/                     the public Barlow / Barlow Condensed woff2 files (no external requests)
pages/W-frame.html         the frame alone: connected, reconnecting, room-lost, safety-alert, menu-open, qr-open
pages/W-00 … W-04, W-10    one file per page
pages/W-03-damage|demand|panic|roll.html, pages/W-04-wizard.html
demo/demo.js               DEMO ONLY: states, EN/ES, REDUCE FX, HIGH CONTRAST, text size, 1–8 / Esc / [ keys
demo/capture.mjs           DEMO ONLY: regenerates every screenshot (Playwright; see the file header)
screenshots/               see "Screenshots" below
NOTES.md                   one section per page: purpose, layout, states, wiring, notes
```

Review URL params, as before: `?state=…&lang=es&fx=reduced&text=3&contrast=high`, plus `demo=0` to hide the demo bar
and `rail=collapsed`.

## Fonts

The same as the public pages: Barlow 400 / 500 / 700 for body text and Barlow Condensed 400 / 600 for headings,
self-hosted from `fonts/`. Nothing is loaded from a CDN.

## Tokens added (`tokens.css`, end of file)

Nothing above the marker changed or was removed.

- **Console density** `--cs-1 … --cs-12`: the public `--space-*` scale × 0.75.
- **Geometry** `--sysbar-h` 48 · `--rail-w` 176 / `--rail-w-collapsed` 64 · `--dock-w` 312 · `--drawer-w` 600 /
  `--drawer-w-wide` 760 · `--modal-w` 560 · `--console-control-h` 36 · `--icon-btn` 32 · `--key-btn-h` 44 ·
  `--die` 44 / `--die-lg` 64.
- **Roles** `--c-selected`, `--c-scrim`, `--c-on-safety`, `--c-safety-tint`, `--c-safety-stripe`.
- **Patterns** `--pattern-safety` (violet diagonal stripes: safety only), `--pattern-offline`,
  `--pattern-unavailable` (the hatch on "not yet available" panels).
- **Icon slots** `--px-1 … --px-4`, derived from `currentColor` so an icon takes its state color from the text
  around it.
- **Motion** `--dur-die`, `--stagger` (both 0 under `data-fx="reduced"` and `prefers-reduced-motion`).
- **Layer** `--z-menu`.
- `html[data-contrast="high"]` overrides for every new tint, scrim and hatch.

## Components added (`components.css`, end of file)

Grouped as in the file. Class names say what each thing is.

- **Frame:** `.console` (grid: system bar, rail, main, dock; `data-rail="collapsed"`), `.sysbar`, `.room-status`,
  `.conn-quality`, `.safety-indicator`, `.lang-switch`, `.menu`, `.rail`, `.dock`, `.safety-stack`, `.safety-signal`,
  `.unavailable`, `.cpanel` (console panel), `.module`, `.module-head`, `.reconnect`, `.room-lost`.
- **Controls:** `.btn--compact`, `.btn--sm`, `.btn--danger`, `.btn--danger-solid`, `.btn--safety`, `.icon-btn`,
  `.key-btn`, `.kbd`, `.kbd-hint`, `.seg`, `.switch`, `.choice` / `.choice-grid`, `.stepper`, `.check`, `.range`.
- **Readouts:** `.px-icon`, `.chip` (+ `--condition`, `--effect`), `.led`, `.status-word`, `.outcome` (one per roll
  outcome, each with its own icon), `.die` / `.dice-tray`, `.unknown-die` (hidden death save).
- **OPS:** `.ops` (layout), `.crew-card`, `.vital`, `.gauge` (Health cells), `.pips` (Wounds), `.death-save`,
  `.prompt` / `.prompt-list`, `.chip-editor`, `.pick-grid`, `.roll-feed` / `.roll-row`, `.filter-bar`, `.encounter`,
  `.dice-roller`, `.later-grid`.
- **Panels:** `.overlay` (scrim), `.drawer`, `.modal` (+ `--danger`, `--wide`), `.breakdown` (damage),
  `.answer-list` (demand), `.readout-list`, `.inline-error`, `.notice`.
- **Registry:** `.room-grid`, `.room-card`, `.expiry`, `.skeleton`, `.banner--nudge`.
- **ROOM:** `.room-layout`, `.invite-code`, `.session-box`, `.seat-list` / `.seat-row`, `.toggle-row`,
  `.lv-columns` (lines & veils), `.suggestion`, `.tally` (check-in).
- **CREW:** `.crew-layout`, `.roster` / `.roster-item`, `.char-editor`, `.editor-section`, `.num-grid` /
  `.num-field`, `.editor-table`, `.lock-mark`.
- **Wizard:** `.wizard`, `.wizard-steps` / `.wizard-step`, `.roll-lines` / `.roll-line`, `.class-option`,
  `.skill-tree` / `.skill-node` / `.skill-links`, `.kit-card`, `.sheet-block` (running sheet).
- **Other:** `.settings`, `.shortcut-table`, `.desk-gate` (W-00).

## State colors and safety

- **Danger (red)** appears only on panic, destructive or broadcast actions and on the prompt queue: the prompts panel,
  panic-due prompts, DELETE / KICK / REGENERATE confirms, CALL PANIC, a lethal CONFIRM DAMAGE, and the APPLY DAMAGE
  quick action (`act.damage` is red by default in the library).
- **Dying and crit failure use warning (amber), not danger.** Both icons are red by default in `ICONS.md`. The brief
  keeps danger for actions and the queue, so here they get amber plus their icon and word.
- **Safety** is violet with diagonal stripes, a filled SKIPPED / BREAK button, the lifebuoy icon and the words X-CARD
  or PAUSE. It never uses red. The system-bar indicator uses the same stripes.
- **Offline** (grey) is used for disconnected seats, dead characters, hidden Warden rolls ("HIDDEN" + `roll.hidden`),
  disabled actions and every "not yet available" panel.
- Color is never the only signal: every state color comes with an icon and a word.

## Icons

All icons come from the approved **A · PHOSPHOR** set (`uploads/phosphor/*.svg`), inlined as
`<svg class="px-icon" data-icon="<id>">`. Each one keeps the original 16 × 16 pixel grid. Runs of pixels are
merged into one path per color slot; the pixels themselves are unchanged. They render at 16 px, or 32 px for
`.px-icon--32` (whole-pixel sizes only), with `shape-rendering: crispEdges`. Every icon in the set uses only
`--px-3`, which follows `currentColor`.

**Used:** about 110 of the 153 IDs. Every `mod.*`, `sys.*`, `vit.*`, `roll.*`, `stat.*`, `save.*`, `cls.*`, `saf.*`
and `com.*` ID is used, plus most `act.*` IDs and the `item.*` IDs in the kit and inventory.

**Gaps.** These have no icon in the library, so I drew 16 × 16 pixel stand-ins in the same style. Please add them to
the set:

- `nav.prev` and `nav.next`: single chevrons for BACK / NEXT in the wizard and BACK TO HOME.
- `nav.collapse`: a double chevron for COLLAPSE on the module rail.

Wound pips use the text glyphs ◇ / ◆, not an icon.

## Screenshots

`demo/capture.mjs` renders every state of every page at 1280, 1366, 1440 and 1920 wide (80 states × 4 widths =
320 PNGs), all saved as `screenshots/<page>-<state>-<width>.png`. I couldn't produce full-resolution captures here,
so run the script once (two commands, in its header) to fill the folder. `index.html` shows the same states live
at every viewport.

## Keyboard

- `1`–`8` open a module, `Esc` closes the open panel, and `[` collapses the rail.
- Panels take focus on open (`data-autofocus`), make the page behind them inert (`data-inert-when`), keep focus
  inside, and return focus when they close.
- The full shortcut sheet is in W-10. Shortcuts marked PROPOSED are my additions; please confirm them.

## Open questions

1. **Damage APPLY icon:** `act.damage` is red in the library, which makes the DMG quick action on every crew card
   red. That is allowed (it's destructive) but busy. Keep it, or make it neutral until the drawer's lethal CONFIRM?
2. **Dying / crit failure:** OK to show them in amber instead of the library's red (see above)?
3. **Check-in RED count:** it uses `--c-danger` because it is literally "red". It is a tally, not an action. Use
   something else?
4. **KEEP after END SESSION:** the end-session panel offers KEEP ROOM for one-shots. Should it be ticked by default
   when the room has more than one session?
5. **Proposed shortcuts** (W-10): `J/K` select a crew card; `D`, `R`, `P`, `−/=`, `V`, `E`, `C` act on it; `↵ / A / H`
   act on the top prompt; `Shift A` acknowledges the top safety alert; `N` encounter or new; `/` Warden dice;
   `Ctrl ↵` confirms a panel; `Ctrl S` saves a character; `Space` rolls a wizard step.
6. **Error states added:** where the brief lists errors, I added named states for them (for example
   `error-pick-score`, `error-room-full`, `error-missing`) so each can be reviewed. Keep the names, or fold them into
   the parent states?
