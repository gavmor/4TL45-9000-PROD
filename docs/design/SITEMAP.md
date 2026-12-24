# 4TL45-9000 · Site map and design brief

This brief is for the designer. It lists every page, what it contains, the states it must show, and how the pages connect. Design the look freely; the behavior is fixed. The designs come back as HTML + CSS (see [Handoff](#handoff-contract)), and the developer wires the behavior without changing the visuals.

## The product in one paragraph

4TL45-9000 ("ATLAS-9000") is an unofficial companion web app for the tabletop RPG *Mothership® 1e* (sci-fi horror). One **Warden** (the game master) runs a session from a laptop or desktop dashboard. Up to **8 players** join from their phones or laptops with a 6-character room code, no account needed. The app handles character sheets, dice and the game's rules, a map with fog of war (players only see what the Warden reveals), messages, dramatic events, timers, sound and safety tools. Tagline: *"YOUR SHIP SYSTEMS ARE ONLINE. TRY NOT TO DIE."*

## Build order

1. **Home**: public, for everyone.
2. **Warden dashboard**: a complete desktop/laptop web app. **No mobile layout.**
3. **Crew terminal**: players, phone first, with a desktop dashboard layout.

## Audiences and devices

| Surface | Who | Design at | Must also work at | Not supported |
|---|---|---|---|---|
| Home and public pages | Anyone | 1440 × 900 and 390 × 844 | 768 × 1024, 1920 × 1080 | — |
| Warden dashboard | The Warden (one per room) | **1440 × 900** | 1280 × 800, 1366 × 768 (common laptops), 1920 × 1080 | Below 1280 px wide: show the notice page W-00 only |
| Crew terminal | Players (up to 8) | **390 × 844** (phone, portrait) | 768 × 1024, 1440 × 900, 1920 × 1080 | — |

## Navigation map

```mermaid
flowchart TD
    subgraph PUBLIC["Public"]
        H01["H-01 Home<br/>news · updates · join · sign in"]
        H02["H-02 News post"]
        H03["H-03 Updates / release notes"]
        H04["H-04 Warden sign-in"]
        H05["H-05 Sign-in confirm"]
        H06["H-06 Admin: news editor"]
        H07["H-07 Privacy"]
        H08["H-08 Not found"]
    end
    subgraph WARDEN["Warden dashboard (desktop only)"]
        W00["W-00 Screen too small"]
        W01["W-01 Vessel registry<br/>(my rooms)"]
        W02["W-02 ROOM / lobby"]
        W03["W-03 OPS (live)"]
        W04["W-04 CREW"]
        W05["W-05 MAP"]
        W06["W-06 COMMS"]
        W07["W-07 EVENTS + AUDIO"]
        W08["W-08 NOTES"]
        W09["W-09 REPLAY + archive"]
        W10["W-10 Settings"]
    end
    subgraph CREW["Crew terminal (players)"]
        C01["C-01 Access: boot → code → callsign"]
        C02["C-02 Character: create or claim"]
        C03["C-03 Terminal: CREW · NAV · COMMS · LOG · CONFIG"]
    end
    H01 --> H02 & H03 & H07
    H01 -- "JOIN WITH CODE" --> C01
    H01 -- "WARDEN CONSOLE" --> W01
    H01 -- "SIGN IN" --> H04 -- "email link" --> H05 --> W01
    H01 -- "admin only" --> H06
    W01 -- "ENTER room" --> W02
    W01 -- "REPLAY" --> W09
    W02 <--> W03 <--> W04
    W03 <--> W05 & W06 & W07 & W08 & W09
    W02 -- "invite code / QR" -.-> C01
    C01 -- "ACCESS GRANTED" --> C02 --> C03
    C03 -- "LEAVE ROOM" --> H01
```

Inside the Warden room, W-02…W-09 are **modules** of one app: switching between them keeps the system bar, the module rail and the right dock in place. The Warden reaches the registry (W-01) and settings (W-10) from the system bar at any time.

## Shared rules for every page

- **Two languages:** every string exists in English and Spanish, and the language switches with no reload. Spanish runs about 30% longer, so leave room; no text inside images.
- **Accessibility:** WCAG 2.2 AA contrast for **all** text, a visible focus ring, full keyboard use on the Warden dashboard, touch targets of at least 44 px on the crew terminal, and color never the only signal (pair it with an icon or a word).
- **Settings every screen must honor:** HIGH CONTRAST, REDUCE FX (no animation; also on when the OS asks for reduced motion) and three TEXT SIZE steps (no clipping at 320 px wide on the crew terminal).
- **Meaning of state colors:** the palette is yours, but keep four distinct semantic states: **nominal** (OK), **warning** (also marks private messages), **danger** (panic, destructive or broadcast actions only), **offline** (disconnected, dead, replay, disabled). The **safety alert** needs its own look, distinct from danger.
- **Icons:** an approved 16 × 16 pixel icon library exists in `docs/assets/icons/`: 153 icons, 3 styles, 4 state colors, with IDs like `vit.stress` listed in `ICONS.md`. Use it where it fits your style; if your direction needs different icons, say so and list the IDs you'd replace.
- **No native browser dialogs.** Confirmations are in-page panels.
- **Content:** invent the sample data (ship names, characters, news). Do **not** copy rulebook text, official art or the Mothership logo. Mechanic names (Strength, Speed, Intellect, Combat; Sanity, Fear, Body; Health, Wounds, Stress; Marine, Android, Scientist, Teamster) are fine.

---

## 1 · Public pages

### H-01 Home `/`

The front door for everyone.

- **Header:** product name, language switch EN/ES, SIGN IN (or the Warden's name and SIGN OUT when signed in), WARDEN CONSOLE.
- **Join panel (main call to action):** a 6-cell ACCESS CODE input (A–Z, 0–9) → JOIN. A link `/?code=XXXXXX` arrives with the code prefilled. A bad code shows `NO SUCH VESSEL` inline.
- **Warden panel:** WARDEN CONSOLE (works without signing in: rooms belong to this browser) and SIGN IN to keep rooms across devices.
- **News feed:** the latest announcements (title, date, excerpt, READ MORE → H-02), pinned first.
- **Updates:** the latest 3 release notes (version, date, highlights, ALL UPDATES → H-03).
- **Footer:** privacy link, "Unofficial. Compatible with Mothership® RPG" disclaimer, version, the instance's telemetry status (on or off).
- **States:** first visit, returning player (a "REJOIN <room>" shortcut when a saved seat exists), signed-in Warden, no news yet, server unreachable.

### H-02 News post `/news/:slug`

Title, date, author, body (headings, lists, images, links), back to Home. **States:** normal, not found.

### H-03 Updates `/updates`

Release notes, newest first: version, date, sections (NEW · CHANGED · FIXED), paginated or grouped by version. These come from files that ship with each release. **States:** list, empty.

### H-04 Warden sign-in `/signin`

An email field → SEND LINK → "Check your inbox" state. Explains that signing in is optional and keeps rooms across devices. **States:** form, sending, sent, error (rate-limited, bad email).

### H-05 Sign-in confirm `/signin/confirm`

Opened from the email link. One button: CONFIRM SIGN-IN (a POST, so email scanners can't use the link). **States:** ready, confirming, success (→ W-01), expired or used link, "opened in a different browser" (rooms from the other browser won't be adopted; explain it).

### H-06 Admin: news editor `/admin/news`

Only for the instance owner. It lists posts (draft / published / pinned) and edits one: title and body in **EN and ES side by side** (Markdown with a preview), slug, publish date, pin, publish or unpublish, delete (in-page confirm). **States:** list, empty, editing, missing translation warning, saving, saved, error.

### H-07 Privacy `/privacy`

A plain document page stating what this instance collects (it depends on its configuration).

### H-08 Not found

For any unknown URL, with a link back to Home.

---

## 2 · Warden dashboard (desktop only)

### W-00 Screen too small

Shown below 1280 px: "WARDEN CONSOLE REQUIRES A DESK DISPLAY ≥ 1280 PX", with CONTINUE ANYWAY and BACK TO HOME.

### Persistent frame (every page inside a room)

| Region | Contents |
|---|---|
| **System bar** (top) | Product mark · room name · invite code (COPY, QR) · session number · session clock · LOBBY / LIVE · crew online n/8 · connection quality · **safety indicator** · EN/ES · menu (registry, settings, sign out) |
| **Module rail** (left, collapsible) | OPS `1` · CREW `2` · MAP `3` · COMMS `4` · EVENTS `5` · NOTES `6` · REPLAY `7` · ROOM `8` (number-key shortcuts) |
| **Main area** | The current module |
| **Dock** (right) | Pinned **safety alerts** on top, then tabs COMMS / LOG / NOTES |

**Frame states:** connected, reconnecting (a grey overlay with queued edits, last sync, retry countdown, RETRY NOW), room lost (why, back to registry).

### W-01 Vessel registry `/warden`

The Warden's rooms. List or cards: name, mode (ONE-SHOT or CAMPAIGN), session count, crew, status (LOBBY / LIVE / ENDED), expiry countdown for unkept one-shots, and ENTER, REPLAY and DELETE (in-page confirm) for each. NEW ROOM opens a panel: name and mode. A sign-in nudge appears when the Warden is anonymous. **States:** empty (first room), list, creating, deleting.

### W-02 ROOM / lobby `/warden/room/:id/room`

- **Invite:** big code, COPY LINK, QR code, REGENERATE CODE (in-page confirm: the old code dies).
- **Seats:** up to 8: callsign, character, connection, RENAME, KICK (confirm).
- **Session:** START SESSION / END SESSION. END asks which survivors gain +1 High Score. KEEP (one-shots only; exempts the room from 24 h expiry).
- **Room settings:** sheet lock, players may damage themselves, default roll visibility.
- **Lines & veils:** an editable list, with anonymous suggestions from players to accept or reject.

### W-03 OPS `/warden/room/:id/ops` (the default live view)

Everything visible at 1440 × 900 with no page scroll; panels scroll inside.

- **Crew vitals:** one card per character: Health (cells), Wounds (pips), Stress and minimum, armor (AP, or DESTROYED), bleeding, conditions, connection LED. Quick actions: DMG · +/− STRESS · DEMAND ROLL · PANIC · EDIT.
- **Prompts:** the only danger-colored panel. Queued items (panic due, trauma, stress overflow, wound effects, death save pending), each with CONFIRM / ADJUST / HOLD. They never time out.
- **Roll feed:** the last 50 rolls, filterable. Hidden rolls look "offline" (only the Warden sees them). Click one for its detail.
- **Mini-map:** a live map; click a zone to reveal it, drag tokens.
- **Timers:** countdowns (label, time, who can see them, pause, ±1:00, stop) and the encounter round (ADVANCE ROUND).
- **Quick events:** preset buttons (alarm, hull breach, decompression, power loss, distress, airlock).
- **Warden dice:** a formula input (`2d10+3`, d100…), HIDDEN / OPEN.
- **Dialogs opened from OPS:**
  - **Apply Damage:** targets, amount or formula, damage type, armor-piercing toggle, cover preset, "wound directly", and a live breakdown before CONFIRM.
  - **Demand a roll:** targets, stat or save, skill allowed, advantage [+] or disadvantage [−], label; afterwards it shows who has rolled.
  - **Call panic check:** targets and a reason.
  - **Roll detail.**

### W-04 CREW `/warden/room/:id/crew`

- **Roster:** active, claimable (pre-rolled) and archived characters: name, class, status (active / unconscious / dying / dead / retired), seat.
- **Character editor:** every field is editable by the Warden:
  - identity; stats (Strength, Speed, Intellect, Combat) and saves (Sanity, Fear, Body);
  - Health, Wounds, Stress; armor; skills; weapons (shots, magazines); inventory with icons; trinket, patch and credits;
  - conditions; High Score; notes.
- **Actions:** NEW CHARACTER (the guided creation wizard from C-02, run from the console), ASSIGN TO SEAT / UNASSIGN, MARK CLAIMABLE, SHEET LOCK.

### W-05 MAP `/warden/room/:id/map`

- **Two modes:**
  - **SETUP:** upload a deckplan (image; progress while it is sliced into tiles); zone editor (trace polygons with handles, snap to grid, name, edit and delete points); grid scale (px per cell, metres per cell); range-band thresholds.
  - **PLAY:** reveal or hide zones (single or bulk); tokens (place as crew / NPC / monster / prop with icon and label, move, lock, LOCK ALL CREW, hide, reveal, remove; a picked token but crew or NPC: its PUZZLE and ARM, issue #13); per-zone environment readings.
  - **PUZZLES** (issue #13, built without a board in MAP's look): the players' ACCESS requests (ARM, DENY), the runs in play with each try and the Warden's controls (HINT, ±0:30, PAUSE, FORCE OPEN, FORCE FAIL, CLOSE, SEND CLUE AS MAIL; CONFIRM or SKIP an outcome's Stress and damage; ALLOW or REFUSE a solver's GIVE UP), and the library (NEW, EDIT, DUPLICATE, DELETE, ARM) with its editor (KEYPAD, PASSWORD, WIRES, DIALS, the clue card, SKILLS, OUTCOMES on success and failure), EXPORT / EXPORT ALL / IMPORT as `.puzzle.json`, and EXAMPLES from the pack to ADD and ARM drawers (solver, watchers, clue holders). The rail's MAP counts waiting requests and GIVE UPs.
- **Shared tools:** zoom 1×–4× (pixel-exact), pan, ruler (metres plus range band), a token list synced with the map selection. A "players see" preview toggle shows the fogged view.
- **States:** no map yet, uploading, setup, play, geometry locked during a live session.

### W-06 COMMS `/warden/room/:id/comms`

Channels list (open or close, members), all traffic, a composer that sends to a channel or to one player's **private line** (warning-colored, marked PRIVATE), unread counts, EXPORT as text. **MAIL** (issue #12, built without a board in COMMS' look): NEW MAIL (recipients or ALL CREW, an in-fiction FROM, subject, body, up to 4 pictures or files), SENT with each recipient's READ / UNREAD and RECALL.

### W-07 EVENTS + AUDIO `/warden/room/:id/events`

- **Event broadcaster:** presets plus a custom composer:
  - text: headline (≤ 40 characters), subline (≤ 60), body (≤ 400);
  - options: TAKEOVER (full screen) or TICKER (a strip), warning or danger level, sound, targets (everyone or chosen crew).
- **Preview:** a **live preview** that renders exactly what players will see. BROADCAST NOW is never the default focus.
- **Environment:**
  - global readings, and readings per zone: atmosphere, O2 %, pressure, temperature, radiation, gravity, power, lights.
- **Audio:**
  - soundboard: a looping ambient bed plus one-shot stingers, uploads (MP3 or OGG), bus level, STOP ALL.

### W-08 NOTES `/warden/room/:id/notes`

A full-page private notes editor (autosaves, never shown to players) plus a quick reference of the game's mechanics.

### W-09 REPLAY + archive `/warden/room/:id/replay`

- **Archive:** past sessions (date, duration, events, deaths) and dead or retired characters with their High Score.
- **Replay** of an ended session: a timeline to scrub; play at 1× or 4×; step; jump to the next roll, panic or event; filters.
- **Look:** the whole screen in read-only "offline" styling, so it can't be confused with live play.

### W-10 Settings `/warden/settings`

REDUCE FX, HIGH CONTRAST, TEXT SIZE, LANGUAGE, audio volume and mute, and a **keyboard shortcut sheet**.

---

## 3 · Crew terminal (players)

### C-01 Access `/join` (`/?code=` redirects here)

- **Boot sequence:** a short self-test that prints line by line; skippable, and instant under REDUCE FX.
- **Entry:** ACCESS CODE (6 cells) → CALLSIGN → CONNECT.
- **States:** booting, code entry, bad code (`NO SUCH VESSEL`), room full, rate-limited, connecting, ACCESS GRANTED.

### C-02 Character: create or claim

- **Choice:** CLAIM a pre-rolled character, or CREATE one with the guided wizard.
- **Wizard steps:** roll stats → roll saves → class (and its modifiers) → skills → loadout, trinket and patch → credits → name and pronouns → review → COMMIT. Every roll is visible to the table.

### C-03 Terminal `/crew`

- **Phone layout:**
  - status strip on top: character, room code, session clock, connection, **SAFETY** button (always reachable);
  - vitals strip: Health cells, Wound pips, Stress (with its minimum), armor;
  - one program at a time;
  - function-key bar at the bottom: F1 CREW · F2 NAV · F3 COMMS (unread badge) · F4 LOG.
- **Desktop layout (≥ 1024 px):**
  - left: the CREW file;
  - center: the NAV map;
  - right: COMMS on top, LOG below;
  - the system bar also shows environment readings.
- **Programs:**
  - **CREW:** the character file (stats and saves each with ROLL, skills, weapons with FIRE and RELOAD, inventory, trinket, patch, credits, conditions, High Score, personal notes), plus a roster of the other crew (public info only).
  - **NAV:** the map with only revealed zones; pan, pinch zoom, recenter, ruler, the player's own token highlighted, legend; LOCKS (issue #13): a prop with a puzzle behind it, marked ACCESS on the map, and ACCESS to ask the Warden.
  - **COMMS:** channels and the private line to the Warden; **INBOX** (issue #12): the Warden's mail, newest first with unread and attachment marks, opened in place with its pictures and files; read-only.
  - **LOG:** a plain-text history of everything that happened; filters ALL / ROLLS / EVENTS / COMMS.
  - **CONFIG:** REDUCE FX, STRESS FEEDBACK, audio, language, high contrast, text size, connection readout, RESYNC, LEAVE ROOM.
- **Overlays:**
  - **Roll panel:** stat or save → skill → [+]/[−] → ROLL.
  - **Roll result:** dice, target, outcome (CRIT SUCCESS / SUCCESS / FAILURE / CRIT FAILURE), Stress change.
  - **Roll demanded** by the Warden.
  - **PANIC:** a full-screen panic check.
  - **Event takeover** (full screen) and **ticker** (strip).
  - **PUZZLE** (issue #13, built without a board in the takeovers' look; each type drawn as its device, `--dev-*` tokens): the solver's keypad, PASSWORD's words, WIRES' wires (each picked, then sent) or DIALS' sliders (each band on letting go, then TRY); ROLL FOR A HINT and ROLL INSTEAD when offered, the clock, tries left, hints and each try's result; a watcher's read-only copy; a clue holder's clue card alone; MINIMISE to the strip's PUZZLE key; GIVE UP, asked of the Warden in two taps; end screens ACCESS GRANTED, ACCESS DENIED, TIME UP, ABANDONED.
  - **VITALS: NO SIGNAL:** a grey "dead hardware" state while a death save is hidden.
  - **Disconnected.**
  - **SAFETY panel:** X-CARD "skip this content" and PAUSE "I need a break", both anonymous with a 3 s undo; check-in green / amber / red; lines & veils.
- **Stress feedback:** the screen flickers and glitches more as Stress rises, but never enough to hurt readability; none under REDUCE FX.

---

## Handoff contract

Return a folder that mirrors this layout:

```
design/
  styles/tokens.css       all colors, type, spacing, radii, shadows, z-index, motion as CSS custom properties
  styles/components.css   every component, built only from the tokens
  pages/<page-id>.html    one file per page (H-01.html, W-03.html, C-03-phone.html, ...)
  README.md               fonts used, any icon replacements, open questions
```

- **Static HTML + CSS only.** JavaScript only for demo toggles (switching states); none of it will be kept.
- **No external requests:** no CDNs or hosted fonts (name the fonts; the developer self-hosts them). No Tailwind or other CSS frameworks: plain CSS with custom properties.
- **Show every state** listed for a page, either as separate sections of the page or through `data-state="..."` variants on the root element.
- **Mark the wiring points:**
  - `data-action="start-session"` on everything clickable;
  - `data-field="crew.health"` on every dynamic value;
  - `data-list="rooms"` on repeated items.
- **Names:** component classes named by what they are (`.crew-card`, `.crew-card__vitals`, `.btn--danger`), not by how they look.
- **Themes:** `[data-contrast="high"]` and `[data-fx="reduced"]` on `<html>` switch HIGH CONTRAST and REDUCE FX; `[data-text="1|2|3"]` switches the text size.
- **Viewports:** check each page at the sizes in the audience table and include screenshots at those sizes.
- **Feedback** will be given by page ID (`W-03`), so keep the IDs in file names and page titles.
