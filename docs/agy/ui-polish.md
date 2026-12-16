# ui-polish — Bleached Myth UI & Self-Hosted Typography

## Summary
Restyled NOONTIDE's DOM/canvas UI with a cohesive **Bleached Myth** / 1890s Meridian Survey Office field-book identity: sun-bleached chalk whites (`#F4EFE2` / `#E9E2CF`), iron-gall & India inks (`#2B2A26` / `#4A463C`), brass hairlines (`#8A7447`), rust (`#A8651F`), and saffron (`#E8B923`) as the sole saturated accent, backed by self-hosted OFL typography and pure-CSS paper/ink textures.

## Self-Hosted Fonts & Licences
Downloaded from the official `github.com/google/fonts` repository (`ofl/`):
- **Cormorant Garamond** (`public/fonts/cormorant-garamond/CormorantGaramond-Variable.ttf`, `CormorantGaramond-Italic-Variable.ttf`) — SIL Open Font License 1.1 (`public/fonts/cormorant-garamond/OFL.txt`, Copyright 2015 the Cormorant Project Authors). Used for serif display titles, literary prose, play scripts, HUD headings/clocks, and italic calligraphic field-note hand styling.
- **Courier Prime** (`public/fonts/courier-prime/CourierPrime-Regular.ttf`, `CourierPrime-Bold.ttf`, `CourierPrime-Italic.ttf`) — SIL Open Font License 1.1 (`public/fonts/courier-prime/OFL.txt`, Copyright 2015 The Courier Prime Project Authors). Used for typewriter reports, cipher blocks, telemetry readouts, wireless kilocycle/spectrum scales, compass degrees, and keycaps.

## Files Changed
- `public/fonts/cormorant-garamond/*` (new) — variable normal & italic TTFs + `OFL.txt`.
- `public/fonts/courier-prime/*` (new) — regular, bold, italic TTFs + `OFL.txt`.
- `index.html` (`<head>` only) — added font preloads, `@font-face` declarations, and updated base font families.
- `src/ui/style.js` — updated font stacks, CSS paper grain + faint laid-paper rule texture, engraved double rules (`.u-rule`), leather-bound Field Book edge (`.u-book`), corner-mounted photo plates (`.u-ph`), custom vernier range sliders, title plate framing, responsive 1080p/1440p sizing, and band-driven dial states.
- `src/ui/hud.js` — updated Sunweight dial SVG and compass ribbon canvas fonts, added tabular lining numerals on `#u-clock`, inner degree hairline and saffron zenith tick on the Sunweight dial, `dial.dataset.band` state updates on band change, and value-caching for vitals (`#u-vit`) to avoid redundant per-frame DOM writes.
- `src/ui/menus.js` — added astronomical arc/registration ticks to `titleArt()`, classification eyebrow above `NOONTIDE`, `.warn` state on the "New survey" confirmation step, and a meridian ornament in the Camp Chair pause menu.
- `src/ui/paper.js` — updated `tableSVG()` day annotation font to italic `Cormorant Garamond`.
- `src/ui/map.js` — updated map canvas fonts (`terra incognita`, compass rose, landmarks, pins, scale bar) and Other Surveyor tooltip styling to `Cormorant Garamond` / `Courier Prime`.
- `src/ui/radio.js` — updated wireless dial scale and spectrum kHz canvas labels to `Courier Prime`.

## How to Use
- No API changes: all existing element IDs, CSS classes, module exports, keyboard shortcuts (`Tab` Field Book, `M` Map, `P` Plates, `N` Wireless, `Esc` Pause), and debug flags (`?debug`, `?notitle`) remain unchanged.
- Fonts load locally from `/fonts/...` (copied to `dist/fonts/` on `npm run build`) with `font-display: swap`.

## Checks Run & What Is Untested
- **Passed:** `npm run build` (built `dist/` including `dist/fonts/`), `node src/arg/tools/arg.test.mjs`, `node src/monsters/test/monsters.test.mjs`, and a Node ES-module import check on `src/ui/style.js` and `src/ui/util.js`.
- **Untested:** Visual appearance, font rendering, CSS transitions, canvas text alignment, and 1080p/1440p layout responsiveness in a live browser (not opened per task rules).
