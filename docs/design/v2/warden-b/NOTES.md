# 4TL45-9000 · Warden console · batch B · NOTES

This file has one section per page. **States** are the values of `<html data-states>`. Elements that show only
in some states carry `data-when` / `data-when-not`. Elements an open panel blocks carry `data-inert-when`.
Under **Wiring**, names without a mark come from the brief; *added* marks names I introduced.

The frame (system bar, rail, dock) is unchanged from batch A, and so are its wiring names. Every string has
`data-es`, and icon-only controls use `aria-label` + `data-es-label`.

Live regions are on:
- `aria-live`: the message lists, upload progress, timers and the replay feed;
- `role="status"`: save status and the replay banner.

---

## W-05 · MAP · `/warden/room/:id/map`

**Purpose:** set up the deckplan, then reveal it zone by zone and move tokens during play.

**Layout:**
- Module head: SETUP | PLAY switch and PLAYERS SEE (`V`).
- Map view: toolbar, canvas and legend.
- Side column (300 px): zones, the selected zone's environment and tokens in PLAY; deckplan, zones, zone editor,
  grid scale and range bands in SETUP.

**The map:**
- One SVG at 1×. The deckplan is 600 × 480 px with 24 px cells (1 cell = 1.5 M).
- Zoom is whole steps from 1× to 4×, set by `transform: scale(var(--zoom))`. Pan uses `--pan-x` / `--pan-y`.
- Hidden zones get the fog hatch and a dashed outline. Revealed zones get a steel outline and tint.
- The selected zone has a white outline. Zones being edited have 8 px handles.
- Tokens are 28 px squares colored by kind, with an icon and a label. Hidden tokens are dashed and badged
  `map.hide`; locked tokens are badged `act.lock`. The selected token has a dotted ring.
- The ruler draws a dashed line with a "8.4 M · CLOSE" label.
- `.zone--ping` animates a newly revealed zone. It is off under REDUCE FX.

**States:**
- `play`: CARGO HOLD is selected, CARGO HOLD and MEDBAY are checked, and the ruler is on.
- `setup`: ENGINEERING is open in the zone editor (6 / 64 points, SNAP ON).
- `geometry-locked`: a notice with FORCE EDIT; the setup fields are disabled through `data-disabled-when`.
- `player-view`: only revealed zones and visible tokens, on a void; the rest reads NO DATA.
- `no-map`
- `uploading`: 4 / 6 tiles, shown in discrete cells.
- `error-upload`: wrong type (SVG).
- `error-upload-size` *added*: too big.
- `confirm-force` *added*: the FORCE EDIT confirm.

**Wiring:**
- Brief names:
  - Actions: `set-mode` (`data-mode`), `upload-map`, `toggle-snap`, `add-zone`, `save-zone`, `delete-zone`,
    `set-grid`, `set-bands`, `force-geometry`, `toggle-zone`, `reveal-selected`, `hide-selected`, `reveal-all`,
    `place-token`, `lock-token`, `lock-all-crew`, `hide-token`, `remove-token`, `edit-zone-env`,
    `toggle-player-view`.
  - Lists: `zones`, `tokens`. Field: `upload.progress`.
- *Added* actions:
  - Map tools: `zoom-in`, `zoom-out`, `recenter`, `toggle-ruler`, `toggle-legend`.
  - Selection and editing: `select-zone`, `focus-zone`, `edit-zone`, `move-point`, `select-token`.
  - Panels and upload: `open-place-token`, `cancel-upload`.
- *Added* fields:
  - Map: `map.name`, `map.mode`, `map.zoom`, `map.scale`, `map.file`, `map.size`, `map.tiles`, `map.snap`,
    `map.cellPx`, `map.cellM`, `map.bandAdjacent`, `map.bandClose`, `map.bandLong`, `map.revealedCount`,
    `map.selectedCount`.
  - Zones, tokens and tools: `zone.name`, `zone.env`, `zone.points`, `token.label`, `ruler`, `ruler.distance`,
    `upload.file`.

**Notes:** players' token drags respect `lock-token`. LOCK ALL CREW locks every crew token at once.

## W-05-token · Place token (panel over MAP)

**Layout:** a drawer with these fields:
- KIND (crew, NPC, monster, prop; it sets the color);
- ICON (8 choices) OR a 1–2 character GLYPH;
- LABEL (≤ 24);
- BELONGS TO (a character, or nobody);
- VISIBILITY (VISIBLE / HIDDEN).

After PLACE TOKEN, the next click on the map drops the token.

**States:** `form`.

**Wiring:**
- `place-token`, `cancel`.
- *Added:* `set-token-kind` (`data-kind`), `set-token-icon`, `set-token-visibility`; fields `token.glyph`,
  `token.character`, `token.hidden`.

## W-05-env · Zone environment (panel over MAP)

**Layout:**
- A drawer with the eight readings for CARGO HOLD.
- An overridden row shows its control, the OVERRIDE tag and a back-to-global button.
- An inherited row shows the global value, the GLOBAL tag and OVERRIDE.

**States:** `form`.

**Wiring:**
- `set-env` (`data-scope="cargo"`, `data-key`).
- *Added:* `override-env`, `reset-env`; fields `env.atmosphere`, `env.o2`, `env.pressure`, `env.temperature`,
  `env.radiation`, `env.gravity`, `env.power`, `env.lights`.

## W-06 · COMMS · `/warden/room/:id/comms`

**Layout:**
- Left (256 px): CHANNELS (ALL TRAFFIC, ENGINEERING with 2 unread, BRIDGE, and LANDING PARTY, which is closed
  and still readable) and PRIVATE LINES (one per seat; VESPER-7 has 1 unread).
- Right: the traffic panel. Its header changes with the selection, the messages scroll, and the composer sits at
  the bottom.
- A private message uses the amber tint plus a PRIVATE · NAME tag.

**States:**
- `traffic`: all traffic, a channel filter and EXPORT.
- `composing`: ENGINEERING is selected (MEMBERS, CLOSE, EXPORT), the recipient menu is open and the text is
  typed.
- `private`: the VESPER-7 private line, with an amber header and composer.
- `no-channels`: only private lines exist.
- `confirm-close` *added*: "members can still read it".

**Wiring:**
- `open-channel`, `edit-members`, `close-channel`, `set-recipient`, `send-message` (≤ 500), `export-comms`; lists
  `channels`, `messages`.
- *Added* actions: `filter-traffic` (`data-channel`), `open-channel-view`, `open-private`.
- *Added* fields: `channel.name`, `channel.members`, `channel.unread`, `message.time`, `message.from`,
  `message.channel`, `message.body`, `message.recipient`, `message.count`.
- *Added* list: `privateLines`.

**Notes:** a closed channel is disabled in the recipient menu. Players only ever receive channels they belong to.

## W-06-channel · Open channel · W-06-members · Edit members

**Layout:**
- **W-06-channel:** a drawer with NAME (≤ 40) and members taken from the seats.
- **W-06-members:** a drawer with ENGINEERING's members and a "TAKES EFFECT AT ONCE" notice.

**States:** `form`, for each.

**Wiring:** `open-channel` / `edit-members`, `cancel`; *added* `toggle-member` (`data-seat`).

## W-07 · EVENTS + AUDIO · `/warden/room/:id/events`

**Layout:** four tabs: BROADCAST · ENVIRONMENT · SOUNDBOARD · TIMERS (*added* `open-tab`, `data-tab`).

**BROADCAST:**
- The six presets, each with its `evt.*` icon at 32 px.
- The composer:
  - HEADLINE (≤ 40), SUBLINE (≤ 60), BODY (≤ 400);
  - MODE: TAKEOVER / TICKER; SEVERITY: WARNING / DANGER;
  - SOUND; TARGETS (EVERYONE IN PLAY, or chosen crew);
  - "this preset also sets" environment changes, with APPLY.
- The live phone preview: the 390 × 844 crew screen at 50 %.
- BROADCAST NOW is solid danger and is **never** focused by default; nothing in the page has `data-autofocus`.
- The takeover shows 7-block hazard stripes top and bottom, then the severity tag, headline, subline, body and
  UNDERSTOOD. The ticker shows a thin 7-block stripe, an icon, the headline, the subline and a close button.

**ENVIRONMENT:**
- A scope list: GLOBAL plus the 8 zones, each marked revealed or hidden, with its override count.
- The form for the selected scope, using the same component as W-05-env.

**SOUNDBOARD:**
- BEDS: one at a time; ENGINE HUM is playing.
- STINGERS: seven procedural plus one upload.
- UPLOAD SOUND.
- The mixer: a BEDS and a STINGERS bus level, a note that each player's own volume and mute win, and STOP ALL.

**TIMERS:**
- Three timers: running, running under 1:00 (amber), and paused. Each has PAUSE/RESUME, −1:00, +1:00 and STOP.
- A NEW TIMER form: label, MM:SS, who sees it, START.

**States:** `compose`, `preview-takeover`, `preview-ticker`, `env`, `soundboard`, `uploading`, `timers`.

**Wiring:**
- Actions: `pick-preset`, `set-mode`, `set-severity`, `pick-sound`, `pick-targets` (`data-target`),
  `broadcast-event`, `set-env` (`data-scope`), `play-bed`, `stop-bed`, `play-sting`, `upload-sound`, `set-level`
  (`data-bus`), `stop-all`, `start-timer`, `pause-timer`, `extend-timer` (`data-by="±60"`), `stop-timer`.
- Lists: `presets`, `timers`. Fields: `timer.label`, `timer.remaining`, `timer.visibility`, `timer.state`.
- *Added* actions: `clear-event`, `toggle-preset-env`, `pick-env-scope`, `set-timer-visibility`.
- *Added* fields: `event.headline`, `event.subline`, `event.body`, `event.mode`, `event.severity`, `event.sound`,
  `event.everyone`, `event.env`, `audio.beds`, `audio.stings`, `timer.duration`, `upload.file`.
- *Added* lists: `beds`, `stings`.

**Notes:** the preview's crew screen is a labelled stand-in ("CREW TERMINAL · BATCH C"). Batch C defines the
real one.

## W-08 · NOTES · `/warden/room/:id/notes`

**Layout:**
- The editor fills the page: a "WARDEN ONLY" header, the save status, a textarea (≤ 20 000) and a character
  count.
- A 320 px QUICK REFERENCE column sits on the right, with six collapsible sections (`toggle-section`,
  `aria-expanded`). Its wording is a placeholder, marked as such.

**States:**
- `editing`: AUTOSAVES AS YOU TYPE.
- `saving`: SAVING…, with a blinking icon (still under REDUCE FX).
- `saved`: SAVED 21:18.
- `offline`: OFFLINE, QUEUED, plus a notice.

**Wiring:** `notes.text`, `notes.status`, `toggle-section`; *added* `notes.count`.

## W-09 · REPLAY + archive · `/warden/room/:id/replay`

**Layout:**
- **Archive:**
  - The PAST SESSIONS table: 02 and 01, with date, length, events, deaths and OPEN.
  - THE FALLEN: DR. LENA IBARRA (dead, session 02) and MARCO SILVA (retired, session 01), each with High Score.
- **Replay:** the whole module is grey (`.replay`).
  - A constant banner: "REPLAY · SESSION 02 · hh:mm:ss", plus its state.
  - RESUME FROM HERE · LATER and EXPORT TRANSCRIPT · LATER, both disabled.
  - The room at the cursor: four crew snapshots, the mini-map and the events at the cursor.
  - A four-lane timeline (rolls, panic, events, safety, plus the death marker) with a cursor.
  - Transport: STEP, PLAY/PAUSE, 1× / 4×, the time, JUMP TO NEXT ROLL / PANIC / EVENT, and SHOW filters.

**States:**
- `archive`
- `archive-empty`: links to ROOM.
- `replay`: 01:52:10.
- `playing`: 01:58:42 at 4×.
- `paused`

**Wiring:**
- Actions: `open-session`, `scrub` (the track is a `role="slider"`), `play`, `set-speed` (`data-speed`), `step`
  (`data-dir`), `jump` (`data-to="roll|panic|event"`); lists `sessions`, `fallen`.
- *Added* actions: `close-replay`, `filter-timeline`, `resume-from-here`, `export-transcript` (both disabled).
- *Added* fields: `session.number`, `session.date`, `session.length`, `session.events`, `session.deaths`,
  `fallen.name`, `fallen.highScore`, `replay.cursor`, `replay.speed`, and the snapshot's `crew.*`.
- *Added* lists: `crew`, `replay.events`.

**Notes:** safety signals appear only as anonymous striped markers, and in the feed as "SAFETY SIGNAL ·
ANONYMOUS". The registry's REPLAY button (W-01) should open this page's archive.
