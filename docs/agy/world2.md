# NOONTIDE Showcase `world2` Pass

## Files Edited
- [ground.js](file:///home/black/Projects/ARG%20Game/src/demo/ground.js)
- [grass.js](file:///home/black/Projects/ARG%20Game/src/demo/grass.js)
- [dressing.js](file:///home/black/Projects/ARG%20Game/src/demo/dressing.js)
- [lighting.js](file:///home/black/Projects/ARG%20Game/src/demo/lighting.js)

## Summary of Changes

### 1. Smooth Hills & De-terraced Heightfield (`src/demo/ground.js`)
- Built `buildSmoothDelta()` baking a `768x768` (`1.50 m/texel` over `x: [140, 1292]`, `z: [-1320, -168]`) `RGBA16F` height-and-gradient correction texture (`uDelta`, `uDeltaRect`).
- Removed `terrace(h)` contour quantization, replaced sharp `ridged(x/60)` creases with gentle rolling `fbm(x/110)`, omitted the unused `giant_skull`/`ribcage_arches` plateaus while preserving the `monolith_c` plateau, and applied two 5-tap separable blur passes before subtracting `baseHeight`.
- Stored exact normal-corrected slope deltas `(ny * (dsx - dbx), ny * (dsz - dbz))` in `uDelta.gb` so `groundGrad(p)` cancels the terraced vertex normal from `terrainData.js` without residual shading steps or texel finite-difference ripples.
- Updated CPU `G.height`, `G.slopeAt`, and `bake()` to evaluate `G.baseSmooth` consistently with the GPU.
- Removed the high-frequency `48`-cycle octave from `uMicro` (now `[[6, 0.072], [12, 0.036], [24, 0.015]]` in `HalfFloatType`) and widened `uMicroCfg` fade to `(410, -520, 190, 310)`.

### 2. Fair-Weather Cumulus & Wispy Cirrus (`src/demo/lighting.js`)
- Added `tuneDemoSky(ctx)` invoked from `applyCascades` (and hooked into `R.update` once via `_demoCloudTuned`) to override showcase sky/cloud parameters without touching `src/render/*`.
- Tuned volumetric cloud uniforms for high, flat-bottomed fair-weather cumulus (`uCloud0`: `base=2500`, `topMax=3800`, `ext=0.0044`; `uCloud1`: `tile=16000`, `shapeScale=1/4800`, `detailScale=1/280`), zeroed demo godclouds (`uGodA[i].w = 0`), lifted `uAmbBot` toward `uAmbTop` (`0.38`) for airy undersides, softened `uShape` contrast in place so detail erosion carves wispy edges, and replaced `uWeather` with a scattered fair-weather cumulus `256x256` map.
- Hid `cloud-sprites` if present (low-tier sprite clouds) so no blobby sprite puffs appear.
- Boosted `sky-dome` cirrus coverage (`uP1.x >= 0.64`) and stretched `uNoise` contrast so wispy high-altitude cirrus streaks read cleanly across the sky.

### 3. Composition — View 4 & View 5 (`src/demo/dressing.js`)
- **View 4 (Fallen Colossus)**: Repositioned `SKULL` to `(443, -632)` (`h=13.5`, `sink=5.8`, `pitch=-0.14`, `roll=0.16`) facing down-valley, and moved `RIBS` to `(467, -644)` (`h=15.5`, `sink=8.2`) and `RIBS2` to `(487, -655)` (`h=11`, `sink=7.2`) with a gentle slope sculpt (`h=-0.6`) and boulders (`bo2..bo5`), so the ribcage trails diagonally behind the half-buried skull along the slope rather than sitting on its crown.
- **View 5 (King in Yellow)**: Moved `KING` to `(394, -590)` (`47.4 m` WNW of the View 5 camera `(441, -596)` along the `t=17.5` sun azimuth), sculpted a north–south ridge crest peak under him (`h=4.8` flanked by shoulders), and framed him with `stone_cairn_marker`, a low broken `sundial_monolith_fallen`, and fractured `chalk_boulder`s.
- **Camp & Monolith**: Left layouts intact while adding tight trunk `ao` discs on `birch0..6` and `seat0`/`seat1`.

### 4. Landmark Exclusion & Grounding (`src/demo/ground.js`, `src/demo/grass.js`, `src/demo/dressing.js`)
- Increased `OBJ_MAX` from `24` to `48` in `ground.js` so all 33+ landmark discs fit without truncation.
- Added exact per-instance `uObj` exclusion in `grass.js` (`PLACE`) at world coordinate `gP` (eliminating 1 m field-grid blur leakage into cairns, boulders, tent, skull, and ribs) and increased pebble/stone embed (`gSink = 0.26 * gSz`).
- Adjusted `rubbleR` across landmarks so footprint discs match actual mesh radii, started `makeRubble` rings outside `d.r` (`1.02 * d.r+`), and grounded rubble stones using `ground.groundMin(x, z, s * 0.45) + s * 0.04`.

## Captures
Directory: `/tmp/claude-1003/s/444627632785/scratchpad/world2/`
- Before: `before_view{1..5}_t{10.5,17.5}.png`, `before_g{1,2}_free_t10.5.png`
- After: `after_view{1..5}_t{10.5,17.5}.png`, `after_g{1,2}_free_t10.5.png` (captured with `node scripts/shot.mjs` on NVIDIA RTX; views 1–5 captured with `--extra calm` so live monster AI in `creatures.js`/`king.js` does not despawn the King during the 40-frame gaze in View 5)

## Honest Verdict
1. **Terraced hills**: **Pass.** Hard horizontal contour bands and normal-shading steps on the north slope and background ridges (Views 1–4) are eliminated; hillsides read as smooth rolling terrain.
2. **Clouds & sky**: **Pass.** Giant blobby top-left/horizon puffs are gone; sky now reads as soft scattered fair-weather cumulus plus wispy high-altitude cirrus at both `t=10.5` and `t=17.5`, with `cloud-sprites` disabled.
3. **Composition (Views 4 & 5, Camp/Monolith preserved)**: **Pass (with a note on live AI mode).** View 4 now reads clearly as a half-buried giant skull with its ribcage trailing diagonally behind along the ground and boulders/rubble around them. View 5 frames the King larger on a rocky crest with a cairn and broken stones, backlit by the setting sun at `t=17.5`. *Note:* Without `?calm`, the live `KingInYellow` AI (`src/monsters/king.js`) intentionally vanishes when stared at directly (`gazeDeg=15`, `hold=0.12s`) or when `sunweight < 0.6` (`t=17.5`), which removes him from View 5 after a fraction of a second unless `?calm` is passed for static showcase shots.
4. **Exclusion & grounding**: **Pass.** Grass, pebbles, and rubble no longer spawn inside cairns, boulders, tent, monolith, skull, or ribs; skull jaw, rib tips, boulders, and ground-cover pebbles sit cleanly in the terrain without floating.
5. **Build**: `npm run build` passes cleanly (`dist/demo.html`, `dist/index.html`).
