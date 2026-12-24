# 4TL45-9000 · Page notes · Public pages

Direction: Night watch. Shared structure on every page: system line (status strip) → site header → main → footer. Shared wiring: `set-lang`, `sign-in`, `open-warden-console`, `go-home`, `open-privacy`; fields `app.version`, `instance.telemetry`. For fonts, tokens, themes and icons, see README.md.

---

## H-01 · Home · `pages/H-01.html`

**Purpose:** the front door. Joining with a code is the main action; Warden entry is secondary.

**Layout:** a centered access-code hero, then a three-column band: Transmissions (news), System updates, Warden. At ≤1100 px, news spans full width over two columns. At ≤720 px everything is one column.

**States**
- `first-visit`: empty code cells, with a blinking cursor on cell 1.
- `returning`: adds the SAVED SEAT card with REJOIN <room>.
- `signed-in`: the header shows WARDEN <name> and SIGN OUT; the Warden panel shows the email, room count and OPEN CONSOLE.
- `no-news`: an empty block replaces the news list.
- `unreachable`: an offline banner with a retry countdown and RETRY NOW; the system line shows RELAY UNREACHABLE; the code cells and JOIN are disabled; news is replaced by an offline notice. Release notes stay, since they ship with the app.
- `prefilled-code`: cells filled from `/?code=R7KQ2M`.
- `bad-code`: cells outlined in warning, with `NO SUCH VESSEL` inline (`role="alert"`, linked via `aria-describedby`).

**Wiring:** `join`, `rejoin-room`, `retry-connection`, `open-news`, `open-updates`, `sign-out`. Fields: `join.code.0`–`5`, `seat.roomName`, `seat.callsign`, `news.*`, `release.*`, `warden.name`, `warden.email`, `warden.roomCount`, `relay.retryIn`. Lists: `news`, `releases`.

**Notes:** the code is 6 single-character inputs (A–Z, 0–9, uppercase). Paste should fill all six, and Backspace should move to the previous cell. The cell size caps at 11vw, so it doesn't clip at 320 px or at text size 3.

---

## H-02 · News post · `pages/H-02.html`

**Purpose:** reading one announcement.

**Layout:** a single 760 px column: back link, meta (pinned tag, date, author), title, then prose. The prose covers h2, h3, ul, ol, a figure, blockquote, links and inline code.

**States**
- `normal`
- `not-found`: an offline status block with BACK TO HOME.

**Wiring:** fields `post.date`, `post.author`, `post.title`, `post.body` (rendered Markdown goes inside `.prose`).

**Notes:** images get the `.figure` / `.figure__media.frame` treatment. The placeholder shows the target ratio (16:9).

---

## H-03 · Updates · `pages/H-03.html`

**Purpose:** release notes, newest first.

**Layout:** a sticky version index on the left and releases on the right. Each release has sections NEW / CHANGED / FIXED, and the current release is tagged CURRENT. Pagination sits at the bottom. At ≤900 px the index becomes a row of chips above the list.

**States**
- `list`
- `empty`

**Wiring:** `page`, `page-prev`, `page-next`. Fields: `release.version`, `release.date`, `release.item`. List: `releases`.

**Notes:** a section with no items is omitted (0.9.0 has no CHANGED).

---

## H-04 · Warden sign-in · `pages/H-04.html`

**Purpose:** optional email-link sign-in, so the Warden keeps rooms across devices.

**Layout:** a centered framed panel: kicker, title, explanation, email field, SEND LINK, and a footer link to skip signing in.

**States**
- `form`
- `sending`: the input is read-only and the button shows SENDING with animated dots (`aria-busy`).
- `sent`: a CHECK YOUR INBOX block with the address, expiry and same-browser advice; USE A DIFFERENT EMAIL; RESEND IN 00:45 (disabled).
- `error-rate-limited`: a warning notice with the countdown; SEND LINK disabled.
- `error-bad-email`: the input gets `aria-invalid` and an inline error.

**Wiring:** `send-link`, `change-email`, `resend-link`. Fields: `signin.email`, `signin.retryIn`, `signin.resendIn`.

---

## H-05 · Sign-in confirm · `pages/H-05.html`

**Purpose:** confirm the email link with a POST, so email scanners can't use it.

**States**
- `ready`: one primary button, CONFIRM SIGN-IN, inside a `method="post"` form.
- `confirming`: the button is busy.
- `success`: SIGNED IN, the adopted room count, and OPEN REGISTRY (then continue to W-01 automatically).
- `expired`: LINK EXPIRED OR ALREADY USED, with REQUEST A NEW LINK (→ H-04) and BACK TO HOME.
- `other-browser`: a warning explaining that rooms from the other browser won't be adopted; CONFIRM is still available.

**Wiring:** `confirm-sign-in`, `open-registry`, `request-new-link`. Fields: `signin.email`, `signin.adoptedRooms`.

---

## H-06 · Admin: news editor · `pages/H-06.html`

**Purpose:** the instance owner writes and publishes news in EN and ES.

**Layout:** the header shows ADMIN · NEWS and the admin name. The list is a table with filter chips. The editor has a sticky bar (back, title, save status, DELETE / UNPUBLISH / SAVE), a meta row (slug, publish date, pin switch, status) and EN and ES panes side by side (one column at ≤960 px). Each pane has WRITE / PREVIEW; the sample shows EN in write mode and ES in preview mode.

**States**
- `list`: the table shows languages (ES MISSING tag), status (published / scheduled / draft), pin, dates and EDIT.
- `empty`: an empty block with NEW POST.
- `editing`
- `missing-translation`: a warning notice; the ES pane is outlined in warning with a MISSING tag and empty fields.
- `saving`: the status line and SAVE button are busy.
- `saved`: status reads SAVED 21:06, in the nominal color.
- `error`: a COULD NOT SAVE notice with RETRY; edits are kept in the tab.
- `confirm-delete`: an in-page confirm panel (danger), with CANCEL focused first and DELETE POST.

**Wiring:** `new-post`, `edit-post`, `filter-posts`, `back-to-list`, `save-post`, `retry-save`, `delete-post`, `cancel-delete`, `confirm-delete`, `unpublish-post`, `toggle-pin`, `md-write`, `md-preview`. Fields: `post.*`. List: `posts`.

**Notes:** the pin switch shows ON/OFF text next to the track, so color isn't the only signal. There are no native dialogs.

---

## H-07 · Privacy · `pages/H-07.html`

**Purpose:** what this instance collects. It depends on configuration.

**Layout:** a document column: a telemetry notice, a data table (data · what · kept for) with DEPENDS ON CONFIG tags on the configurable rows, then prose.

**Wiring:** fields `privacy.updatedAt`, `privacy.retention`, `instance.telemetry`, `instance.owner`, `instance.contact`. List: `privacy.items`.

**Notes:** the sample retention periods are placeholders. The instance owner supplies the real values.

---

## H-08 · Not found · `pages/H-08.html`

**Purpose:** any unknown URL.

**Layout:** centered: NAVIGATION FAULT kicker, a large 404, NO SUCH SECTOR, one line of explanation, and BACK TO HOME (primary).

---

## Not yet done

- The HIGH CONTRAST review, and screenshots at 768 × 1024 and 1920 × 1080.
- Next surfaces in build order: the Warden dashboard (W-00 – W-10), then the crew terminal (C-01 – C-03 with the overlays you selected).
