# 4TL45-9000 · Design handoff · Public pages (H-01 – H-08)

Direction: **Night watch**. The deep steel step of the Industry system as ground, paper type reversed, Barlow Condensed headings over Barlow, square hairline frames with registration crosses.

## Contents

```
design/
  index.html              review hub: every page at 1440 × 900 and 390 × 844, state switcher
  styles/tokens.css       colors, type, spacing, shape, elevation, z-index, motion
  styles/components.css   every component, built only from tokens
  styles/review-fonts.css REVIEW ONLY (Google Fonts). Delete when fonts are self-hosted
  pages/H-01.html … H-08.html
  demo/demo.js            DEMO ONLY: state / language / FX / text-size switcher. Not kept
```

## Fonts

- **Barlow** 400, 500, 700 (body)
- **Barlow Condensed** 400, 600 (headings, buttons, numerals)

Both are SIL OFL. `tokens.css` declares `@font-face` with `local()` first, then `../fonts/*.woff2`. Put the files in `design/fonts/` using the names in `tokens.css`, then remove every `review-fonts.css` link.

## States

Each page lists its states on `<html data-states="…">`; the current one is `data-state`. Elements that belong to certain states carry `data-when="state-a state-b"` (shown only then) or `data-when-not="…"` (hidden then). In production, drive the same attributes or replace them with your own rendering.

- **H-01:** first-visit · returning · signed-in · no-news · unreachable · prefilled-code · bad-code
- **H-02:** normal · not-found
- **H-03:** list · empty
- **H-04:** form · sending · sent · error-rate-limited · error-bad-email
- **H-05:** ready · confirming · success · expired · other-browser
- **H-06:** list · empty · editing · missing-translation · saving · saved · error · confirm-delete
- **H-07, H-08:** single state

URL params for review: `?state=bad-code&lang=es&fx=reduced&text=3&demo=0`.

## Wiring points

- `data-action="…"` on everything clickable (`join`, `rejoin-room`, `send-link`, `confirm-sign-in`, `save-post`, …)
- `data-field="…"` on dynamic values (`join.code.0`–`5`, `seat.roomName`, `news.title`, `release.version`, `instance.telemetry`, …)
- `data-list="…"` on repeated items (`news`, `releases`, `posts`, `privacy.items`)
- `data-demo-goto` / `data-demo-then`: demo-only click-through, remove

## Themes and settings

- `html[data-text="1|2|3"]` scales every font token (1 · 1.15 · 1.3). The access-code cells cap at `11vw`, so they don't clip at 320 px.
- `html[data-fx="reduced"]` and `prefers-reduced-motion` switch off all animation (caret blink, relay pulse, busy dots, entrance).
- `html[data-contrast="high"]` has tokens in place (black ground, white ink and lines) but hasn't been reviewed yet.

## Language

Every UI string has its Spanish text in `data-es`; the demo swaps `textContent`. News bodies, release notes and privacy table rows are sample content in English only; in production they come from the CMS and release files in both languages.

## State colors

- nominal `--c-nominal` (green), warning `--c-warning` (amber, also for private lines), danger `--c-danger` (red, only for destructive actions on these pages), offline `--c-offline` (grey, with a diagonal hatch on banners)
- safety `--c-safety` (violet, striped) is defined for the Warden and crew surfaces
- Each state always comes with an icon or a word.

## Icons

The pages use the approved 16 × 16 library (`docs/assets/icons/`, PHOSPHOR set), inlined with `data-icon="<id>"`. `.icon` sets `--px-3: currentColor`, so an icon takes its state's text color. It stays at whole-pixel sizes (16 px, 32 px in status blocks). Decided by Andrés on 2026-09-27; the delivered Lucide icons were mapped as follows:

| Lucide | Approved ID |
|---|---|
| triangle-alert | `roll.panic` |
| check | `roll.success` |
| wifi-off | `com.disconnected` |
| mail | `com.message` |
| trash-2 | `act.delete` |
| lock | `act.lock` |
| plus | `act.add` |
| clock | `sys.clock` |
| monitor | `sys.warden` |
| refresh-cw | `mod.replay` |
| arrow-left, arrow-right | no match: glyphs `◂` `▸` (`.icon--glyph`), as the system line already uses |
| pin | no match: dropped; the tag keeps the word PINNED |

Library gaps to fill if wanted: a back/forward arrow and a pin.

## Open questions

1. Spanish for "Warden": the pages keep **WARDEN** (e.g. "CONSOLA DEL WARDEN"). Confirm or supply the preferred term.
2. H-01 server unreachable: the release notes stay visible because they ship with the app; only news is hidden. Correct?
3. H-06 publish rules: can a post be published with ES missing (the current design allows it with a warning)?
4. Screenshots at 768 × 1024 and 1920 × 1080 are still to be captured. `index.html` shows 1440 and 390 live.
