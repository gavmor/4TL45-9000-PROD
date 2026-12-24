# Handoff notes · Warden console · batch A

**For Andrés.** Put the contents of this folder in `docs/design/v2/warden/` and tell the developer.

## Start here

1. Open `index.html` in a browser. It previews every page and state, with switches for viewport (1280, 1366, 1440,
   1920), EN/ES and text size.
2. Open any page in `pages/` to get the demo bar: states, EN/ES, REDUCE FX, HIGH CONTRAST, text size. The keys work
   there too: `1`–`8` switch modules, `Esc` closes the open panel, `[` collapses the rail.
3. Read `README.md` (fonts, new tokens and components, icons, open questions), then `NOTES.md` (one section per
   page: purpose, layout, states, wiring).

## What is in the folder

- `styles/tokens.css` and `styles/components.css`: the public files with one marked block appended to each.
  Nothing above the marker changed. Port these unchanged.
- `pages/`: W-frame, W-00, W-01, W-02, W-03, W-03-damage, W-03-demand, W-03-panic, W-03-roll, W-04, W-04-wizard and
  W-10. Together they cover 80 states.
- `fonts/`: self-hosted Barlow and Barlow Condensed. The pages make no external requests.
- `demo/demo.js` and `demo/capture.mjs`: **demo only, not kept.** They switch states, and generate screenshots.

## Before shipping

- **Screenshots aren't included yet.** Run `node demo/capture.mjs` from this folder; it fills `screenshots/` with
  320 PNGs (80 states × 4 widths). The one-time Playwright install is in the script header.
- **Icons:** every icon comes from the approved PHOSPHOR set, inlined as `data-icon="<id>"`. Three are stand-ins
  for gaps in the library: `nav.prev`, `nav.next` and `nav.collapse`. Add them to the library, then replace the
  inline paths.
- **Wiring:** every action, field and list name from the brief is present. Names I added are marked *added* in
  NOTES.md.

## Decisions to confirm

The full list is at the end of README.md. In short:

1. The APPLY DAMAGE quick action is red on every crew card (the library default). Keep it, or make it neutral?
2. Dying and crit failure are amber (with their icon and word), not the library's red.
3. The RED count in the check-in tally uses the danger color.
4. Should KEEP ROOM in the end-session panel be ticked by default for one-shots with more than one session?
5. The keyboard shortcuts marked PROPOSED in W-10.
6. The named error states I added (for example `error-room-full`): keep them, or fold them into their parent states?

## Batch B

W-05 to W-09 (MAP, COMMS, EVENTS + AUDIO, NOTES, REPLAY) are shown as "not yet available" in the rail, the dock
and the OPS tools row. The frame already has slots for them.
