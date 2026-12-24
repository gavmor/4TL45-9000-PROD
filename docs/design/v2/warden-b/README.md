# 4TL45-9000 · Warden console · batch B

These are the remaining Warden modules, built as static HTML + CSS in the **Night watch** style and extending
batch A. The batch covers W-05 MAP, W-06 COMMS, W-07 EVENTS + AUDIO (with environment, soundboard and timers),
W-08 NOTES and W-09 REPLAY.

To review, open `index.html`. It shows every page and state live. You can resize all previews to 1280 × 800,
1366 × 768, 1440 × 900 or 1920 × 1080, and switch them to Spanish, text size 3 or high contrast. Open any page
directly to get the demo bar.

**Not in this batch:** W-dock (the dock's COMMS / LOG / NOTES tabs) and W-03-later (the three OPS panels). The
dock in these pages still says "not yet available".

## Files

```
index.html                   review hub
styles/tokens.css            batch A tokens.css + a "WARDEN CONSOLE · batch B additions" block at the end
styles/components.css        batch A components.css + the same marked block at the end
fonts/                       the same Barlow / Barlow Condensed woff2 files
pages/W-05.html              MAP (setup and play)
pages/W-05-token.html        MAP · place token (panel over MAP)
pages/W-05-env.html          MAP · zone environment (panel over MAP)
pages/W-06.html              COMMS
pages/W-06-channel.html      COMMS · open channel (panel)
pages/W-06-members.html      COMMS · edit members (panel)
pages/W-07.html              EVENTS + AUDIO: broadcaster, environment, soundboard, timers
pages/W-08.html              NOTES
pages/W-09.html              REPLAY + archive
demo/demo.js                 DEMO ONLY (batch A copy: keys 3–7 open W-05…W-09; 1, 2, 8 open ../../warden/pages/)
demo/capture.mjs             DEMO ONLY: regenerates the screenshots
screenshots/                 run demo/capture.mjs to fill it (34 states × 4 widths)
NOTES.md                     one section per page
```

Links to batch A pages (OPS, CREW, ROOM, registry, settings) use `../../warden/pages/…`, so the two folders
must sit side by side, as `docs/design/v2/warden/` and `docs/design/v2/warden-b/`.

Review URL params are the same as batch A: `?state=…&lang=es&fx=reduced&text=3&contrast=high`, plus `demo=0`.
The demo also understands `data-disabled-when` (W-05 disables the setup fields while geometry is locked).

## Tokens added (`tokens.css`, end of file)

Nothing above the marker changed.

- `--c-danger-ink`: danger-colored text on dark surfaces. `--c-danger` stays for fills and borders.
- `--c-private`, `--c-private-tint`: private lines. These are amber and always come with the word PRIVATE.
- `--c-token-crew` (green), `--c-token-npc` (light steel), `--c-token-monster` (orange), `--c-token-prop`
  (paper): token colors by kind. Each always comes with its icon and a label.
- Map surfaces: `--c-map-plate`, `--c-map-grid`, `--c-void` (what players see where nothing is revealed),
  `--c-zone-revealed`, `--c-zone-revealed-fill`, `--c-zone-hidden`, `--c-fog`.
- Patterns: `--pattern-fog` (hidden zones: diagonal hatch with a dashed outline) and `--pattern-replay` (the
  faint hatch behind replay).
- Geometry: `--side-w` 300, `--channels-w` 256, `--map-handle` 8, `--token` 28, `--phone-w` 390 /
  `--phone-h` 844, `--preview-scale` 0.5, `--hazard-blocks` 7, `--timeline-h` 72, `--cell-gap` 2.
- Motion: `--dur-reveal` (0 under `data-fx="reduced"` and `prefers-reduced-motion`).
- High-contrast overrides for all of the above.

## Components added (`components.css`, end of file)

- **Shared:** `.module-tabs` / `.module-tab`, `.side-block`, `.cells` (discrete progress and gauges, never a
  smooth fill), `.progress`, `.badge` (+ `--private`), `.tag--private/--later/--hidden/--revealed/--override/--global`,
  `.input-unit` (number + unit), `.seg--wrap`, `.field-grid`, `.placeholder-mark`, `.notice__action`.
- **MAP:** `.map-module`, `.map-layout`, `.map-view`, `.map-toolbar`, `.map-canvas`, `.map-stage` (zoom and
  pan as `--zoom`, `--pan-x`, `--pan-y`), `.map-svg` and its SVG parts (`.zone--revealed/--hidden/--outline/--editing/--selected/--ping`,
  `.zone-label`, `.zone-handle`, `.token--crew/--npc/--monster/--prop/--hidden/--locked`, `.ruler-*`),
  `.map-legend`, `.player-view-bar`, `.dropzone`, `.map-side`, `.zone-item`, `.reveal-toggle`, `.token-item`,
  `.env-readout`, `.zone-editor`, `.band-list`, `.kind-grid` / `.kind-option`, `.glyph-row`.
- **Environment form:** `.env-form`, `.env-row` (+ `--override`), shared by the W-05 zone panel and W-07.
- **COMMS:** `.comms-layout`, `.channel-nav`, `.channel-group`, `.channel` (+ `--private`, `--closed`),
  `.channel-empty`, `.traffic`, `.msg-list` / `.msg` (+ `--private`, `--closed`), `.composer` (+ `--private`),
  `.recipient` / `.recipient-menu`, `.member-list`.
- **EVENTS + AUDIO:** `.events-module`, `.broadcast`, `.preset-row` / `.preset`, `.event-composer`,
  `.preset-env`, `.phone-preview`, `.crew-mock` (stand-in for the batch C terminal), `.takeover`
  (+ `--danger`), `.hazard` (7 equal blocks), `.ticker` (+ `--danger`), `.env-layout`, `.sound-layout`,
  `.bed-row`, `.sting-grid` / `.sting`, `.mixer` / `.bus-row`, `.upload-row`, `.timer-layout`, `.timer`
  (+ `--low`, `--paused`), `.timer-form`.
- **NOTES:** `.notes-layout`, `.notes-editor`, `.notes-text`, `.save-status` (+ `--saved`, `--offline`,
  `--saving`), `.ref-section`.
- **REPLAY:** `.archive-layout`, `.session-table`, `.fallen`, `.replay` (switches every state color in its
  subtree to offline grey), `.replay-banner`, `.replay-grid`, `.snap-card`, `.mini-map`, `.feed-mark`,
  `.timeline` (`.tl-mark--roll/--panic/--event/--safety/--death`, `.timeline__cursor`), `.transport`.

## Colors and safety

- **Danger red** is used for three things only: BROADCAST NOW, DANGER-severity events, and CLOSE CHANNEL /
  remove / delete. Danger text on dark surfaces uses `--c-danger-ink`.
- **Private lines** are amber, with `com.private` and the word PRIVATE, in the channel list, the messages, the
  composer and the recipient menu.
- **Safety** stays violet with stripes, even in replay. Safety markers on the timeline and in the feed are
  anonymous.
- **Replay** puts the whole module in offline grey behind a constant "REPLAY · SESSION 02 · hh:mm:ss" banner.
  Outcomes keep their icons and words, so nothing depends on color.
- **Hidden zones** use the fog hatch, a dashed outline and the word HIDDEN. Revealed zones have a solid steel
  outline, a tint and the word REVEALED.

## Icons

Every icon comes from the approved library: `map.*`, `env.*`, `evt.*`, `aud.*` and `com.*`, plus `mod.*`,
`roll.*`, `vit.*` and `act.*`. This batch needed no new stand-ins. REPLAY's STEP buttons reuse the batch A
stand-ins `nav.prev` / `nav.next`.

The event preview renders at exactly 50 %, so its 32 px icons show at 16 px and stay pixel-exact.

## Open questions

1. **Monster token color:** monsters are orange (`--c-token-monster`), which is neither danger red nor
   warning amber. OK?
2. **Safety in replay:** safety markers stay violet in the grey replay. Grey them too?
3. **FORCE EDIT** (live geometry) is a primary button, not danger. Should it be danger?
4. **Event preview:** it renders at 50 % to keep icons pixel-exact. Add a 100 % pop-out?
5. **Proposed shortcuts:**
   - MAP: `V` players see, `T` place token, `M` ruler, `G` legend, `−` / `=` / `0` zoom.
   - REPLAY: `Space` play or pause, `←` / `→` step.
   - Panels: `Ctrl ↵` sends, `↵` confirms.
6. **Panels as separate pages:** place token, zone environment, open channel and edit members are separate
   files (`W-05-token`, `W-05-env`, `W-06-channel`, `W-06-members`), like the OPS dialogs in batch A. They have
   no state in the brief. Keep them as files?
