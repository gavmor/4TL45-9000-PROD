# AGENT-NOTES · Warden console batch B · for the implementer

Read this first. Then read `NOTES.md` (one section per page) and `README.md` (the files, the tokens and the
components). When they disagree, the order of authority is:
1. `REMAINING-BRIEF.md`
2. `NOTES.md`
3. the HTML.

## 1. What this is

These are static HTML/CSS reference screens for the Warden console modules:
- W-05 MAP, plus its panels W-05-token and W-05-env;
- W-06 COMMS, plus its panels W-06-channel and W-06-members;
- W-07 EVENTS + AUDIO;
- W-08 NOTES;
- W-09 REPLAY.

They are a **visual and structural spec**, not production code. Rebuild them in the app's own component system,
and keep the class names, tokens, wiring names and copy.

Place this folder next to batch A: `docs/design/v2/warden/` and `docs/design/v2/warden-b/`. Links to OPS, CREW,
ROOM, the registry and settings use `../../warden/pages/…`.

## 2. How to read a page

- `<html data-states="a b c">` lists every state the page has; `data-state` is the one showing. Open
  `pages/W-05.html?state=setup` to see a state.
- `data-when="a b"` means the element shows only in those states, and `data-when-not` hides it in them. **These
  are demo duplicates.** In the app, render each element once from real state; don't ship hidden copies.
- `data-inert-when` marks what becomes inert while a panel or confirm is open. `data-disabled-when` marks fields
  that are disabled in a state (for example, MAP setup while geometry is locked).
- Panel pages (`W-05-token`, `W-05-env`, `W-06-channel`, `W-06-members`) show a drawer over the module. Build
  them as drawers on the module route, not as separate routes, unless the router needs deep links.

## 3. The wiring contract (keep these names)

| Attribute | Meaning |
| --- | --- |
| `data-action="verb-noun"` | A user command. The extra `data-*` on the same element are its arguments (`data-zone`, `data-token`, `data-scope`, `data-key`, `data-seat`, `data-by`, `data-speed`, `data-dir`, `data-to`, `data-mode`, `data-tab`) |
| `data-field="ns.name"` | A bound value. Several elements with the same field mean one value shown in several places |
| `data-list="name"` | A repeated collection. The element carrying it is the container, and its children are the items |
| `data-autofocus` | Focus this when the panel or confirm opens |
| `data-esc="state"` / `data-esc-href` | What Esc does (close the panel, or go back) |
| `aria-keyshortcuts`, `title="… (K)"` | The proposed shortcuts (README, open question 5) |

`NOTES.md` lists every name per page. Names marked *added* are mine, not the brief's. Rename them if the store
already has an equivalent, and update `NOTES.md` when you do.

## 4. Demo-only: do not ship

- `demo/demo.js`, `demo/capture.mjs` and `index.html` (the review hub).
- Every `data-demo-goto` attribute.
- The `?state=`, `?lang=`, `?text=`, `?contrast=`, `?fx=` and `?demo=` URL params.
- `.crew-mock` inside the W-07 phone preview. It stands in for the batch C crew terminal; render the real crew
  takeover and ticker components there.
- The sample data (MV KESTREL, the crew, messages, timers, sessions).

## 5. Copy and language

- English is in the text. Spanish is in `data-es`, and its counterparts `data-es-label` (`aria-label`),
  `data-es-title` and `data-es-placeholder`. Move both into the i18n catalog, and keep the wording verbatim.
- Every string comes in both languages. Layouts are tested in Spanish, which runs longer, and at text size 3.
- Uppercase comes from CSS, so put sentence case in the catalog where the source is mixed case.

## 6. Icons

- Icons are inline `<svg class="px-icon" data-icon="map.reveal">` drawn on a 16 × 16 pixel grid. Their colors
  come from `--px-1…4`.
- Replace each one with the app's icon component by its `data-icon` id. The ids match `ICONS.md`.
- Scale only by whole integers (16 / 32 / 48), and keep `shape-rendering: crispEdges`.
- The W-07 phone preview renders at exactly 50 %, so its 32 px icons show at 16 px. Keep the scale at 0.5 or
  1.0, never a fraction in between.
- `nav.prev` and `nav.next` (REPLAY STEP) are batch A stand-ins, not library icons.

## 7. CSS

- `styles/tokens.css` and `styles/components.css` are batch A's files plus a marked "batch B additions" block at
  the end. Port the tokens as they are.
- Class names follow BEM: `.block__element--modifier`.
- No inline styles remain except CSS custom properties for live values:
  - `--zoom`, `--pan-x`, `--pan-y` (map);
  - `--at`, `--lane` (timeline);
  - `--n` (cells);
  - `--v` (range fill);
  - `--w` (mock lines).
- Progress and gauges are always discrete `.cells`, never a smooth bar.
- Every module root is `height: 100%`, with its own scrolling regions inside. The page itself never scrolls at
  1280 × 800 and above.

## 8. Rules that must survive implementation

1. **Hidden zones never reach a player's client.** That covers their geometry, name, tokens and environment.
   Filter on the server, not in CSS. "PLAYERS SEE" (`toggle-player-view`) must render from the same filtered
   payload the phones get.
2. **Hidden tokens** are left out of the player payload. **Locked tokens** reject drags from players.
3. **Geometry is locked while a session is live.** FORCE EDIT needs the confirm. A redrawn zone keeps its reveal
   state and its tokens.
4. **BROADCAST NOW is never focused by default.** Enter must not fire it; it needs an explicit click or
   activation.
5. **Private lines** are amber, with the `com.private` icon and the word PRIVATE, in all four places: the channel
   list, the message, the composer and the recipient menu. Color is never the only signal.
6. **Closed channels** stay readable to their members. Nobody can post in them, and they are disabled in the
   recipient menu.
7. **Channel membership** takes effect as soon as you save. A removed member stops receiving it.
8. **Safety signals are anonymous everywhere**, including the replay timeline and feed. Never attach a seat or a
   name.
9. **Replay is read-only.** Nothing in `.replay` writes to the room. RESUME FROM HERE and EXPORT TRANSCRIPT stay
   disabled with "· LATER".
10. **Notes are Warden-only and never sent to players.** Autosave is debounced. Offline edits queue locally and
    flush when the link returns, and the status shows all four states.
11. **Player audio settings win.** Each player's own volume and mute override the mixer.
12. **Upload limits**, checked before upload:
    - MAP: PNG / JPEG / WebP / GIF, ≤ 8 MB, ≤ 8192 px a side, SVG refused. The browser slices the image into
      256 px tiles.
    - Sounds: MP3 / OGG, ≤ 8 MB.
13. **Character limits:**
    - message 500;
    - event headline 40, subline 60, body 400;
    - timer label 40;
    - zone name 40, token label 24, glyph 2;
    - channel name 40;
    - notes 20 000;
    - zone points 3–64.
14. **Accessibility:**
    - Keep the existing `aria-live` / `role="status"` regions (message lists, upload progress, timers, replay
      feed, save status, replay banner).
    - The timeline track is a `role="slider"` with `aria-valuetext` as hh:mm:ss.
    - Switches use `role="switch"` and `aria-checked`. Toggles use `aria-pressed`.
    - Under `data-fx="reduced"` / `prefers-reduced-motion`, there's no zone ping and no blink.
    - Every page must work in high contrast (`data-contrast="high"`).

## 9. Suggested build order

1. **Shared parts:** `.cells`, `.badge`, `.seg--wrap`, `.input-unit`, `.env-form`, `.module-tabs`.
2. **W-08 NOTES:** the simplest page; it proves autosave and offline.
3. **W-06 COMMS:** channels, private lines, the recipient menu and the members drawer.
4. **W-07 EVENTS + AUDIO:** the broadcaster with the live preview, then environment (shares `.env-form`), the
   soundboard and timers.
5. **W-05 MAP:** the SVG renderer, zoom and pan, zones, tokens, the ruler, player view, setup and the zone editor.
6. **W-09 REPLAY:** the archive, then the replay model (snapshot at the cursor, timeline, transport).

## 10. Acceptance check for each page

- Every state in `data-states` matches its HTML at 1280 × 800, 1366 × 768, 1440 × 900 and 1920 × 1080.
- The Spanish text and text size 3 don't clip, overlap or scroll the page.
- High contrast and REDUCE FX are correct.
- Every `data-action`, `data-field` and `data-list` in `NOTES.md` exists and is wired.
- The rules in section 8 are covered by tests: player payload filtering, safety anonymity, replay read-only, and
  BROADCAST NOW not firing on Enter.

## 11. Still open (README, end)

1. Should the monster token color be orange?
2. Should safety markers stay violet in the grey replay?
3. Should FORCE EDIT be a danger button?
4. Should the event preview get a 100 % pop-out?
5. Are the proposed shortcuts OK?
6. Should the four panels stay as separate pages?

Not in this batch: W-dock (COMMS / LOG / NOTES tabs) and W-03-later. The dock still reads "not yet available".
