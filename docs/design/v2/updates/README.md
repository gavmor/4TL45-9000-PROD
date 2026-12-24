# updates/

The designer's corrections to delivered boards (2026-10-08, from `docs/design/REQUEST-C.md` §5–6). `CHANGES.md`
lists every change, page by page.

**Merged 2026-10-08** (Andrés, taking the developer's recommendation):
- **`warden/` and `warden-b/`:** the corrected files were copied over the originals, unchanged. Each diff matched
  CHANGES.md: only the listed rules and states changed.
- **`public/`:** only the H-06 stacking was ported, by hand: the class `data-table--stack` on the posts table and the
  "CORRECTIONS · 2026-10" block in `public/styles/components.css`. The designer's copies were built on the original
  public files, so taking them whole would have undone the 16 px body text (OQ-18) and the icon-library mapping (#54).
  Every H-06 state fits at 390.
- **`app-icons/`:** accepted and kept here; the crew pages link their favicon from this folder.
