# NOONTIDE — Art Bible (v1)

## 1. Visual identity: "Bleached Myth"
Stylized realism, painterly, hand-painted PBR. Think a gouache landscape lit by a sun that is *too much*: sun-bleached straw golds, chalk whites, cyan-teal shadows, saffron yellow as the single saturated "wrong" colour. Everything is **a little too bright and a little too clean**; edges sharp, shadows hard and cool. Beauty first, dread second: the player should want to screenshot the noon that is trying to kill them.
Three visual laws:
1. **Scale is mythic.** Landforms are dead gods (skull, ribs, hill-figure), monoliths are impossible (14 m, engineered, sun-worship), clouds are colossal (cumulus towers 4-6 km tall, readable as faces/figures by silhouette only, never literal).
2. **Brightness is a mood.** Noon is overexposed, desaturated, shimmering; dusk/night are the *relief*: richer colour, softer contrast.
3. **Silhouette first.** Every asset reads as a flat black shape at 100 m. One unmistakable feature (Noonwife: height+sickle; Saint: halo+clasped hands; Glarekin: prism head; monolith: gnomon blade).

## 2. Palette (sRGB hex)
**Core day**
| Name | Hex | Use |
|---|---|---|
| Straw Gold | `#E3C466` | wheat, steppe light |
| Bleached Wheat | `#F0DFA0` | wheat noon highlight, ground glare |
| Chalk White | `#EEEAE0` | chalk, bones, saints (albedo max 0.88) |
| Birch Pale | `#E8E4D6` | birch bark |
| Dust Ochre | `#B88C4A` | coats, tents, soil |
| Warm Stone | `#C9BFA4` | monoliths |
| Cyan Shadow | `#2F7F8E` | shadow tint (cool, saturated) |
| Teal Deep | `#14414B` | deep shade, cave interiors |
| Noon Sky Zenith | `#2E86C1` -> bleached to `#8FC3E6` at W=1 | sky |
| Horizon Haze | `#F3EBD0` | horizon |
| Brass | `#B5893A` | gear |
| Smoked Glass | `#2B2A26` (alpha .6) | goggles |
| Rune Cyan | `#4CE0D2` | carbine runes, rune VFX |
| Silver | `#D8DDE0` | silver rounds |
**Dusk/dawn:** Rose Dawn `#F2A68E`, Peach Sun `#FFC27A`, Lilac Shade `#6A5A9A`, Dusk Violet `#2F2A5A`. **Night:** Moon Silver `#9FB4D6`, Night Teal `#0C1E2E`, Star White `#EAF2FF`.
**Accent / ARG:** **Saffron Yellow `#E8B923`** = The King in Yellow, Yellow Sign, Act II pages. This is the *only* saturated colour allowed at noon; the world's sky-yellow tints toward it with Carcosa tier. **Black Star `#05070C`** (with `#EAF2FF` ring). Glyph pigment Rust `#A8651F`. UI ink `#2B2A26` on paper `#E9E2CF`.
Rule: albedo values capped at 0.88 so noon tone-mapping never clips whites into flat paper; no pure black albedo (min 0.04).

## 3. Lighting and exposure targets
Renderer: linear workflow, **ACES filmic tone-mapping** (custom curve in post), sRGB output, physical sun intensity scaled (not lux): sun `DirectionalLight` I = `0.2 + 4.5*sin(el)`.
| Time | Sun el | Sun colour | Sky | Shadow tint | Exposure (EV bias) | Fog (density / colour) | Mood |
|---|---|---|---|---|---|---|---|
| Dawn 06:00 | 0-8 | `#FFB27A` | rose-peach horizon, cyan zenith | lilac `#6A5A9A` | +0.3 | 0.0016 / `#F2C7A8` | tense, long shadows |
| Morning 09:00 | 50 | `#FFE5B4` | blue `#4A93C9`, haze | cyan `#2F7F8E` | 0.0 | 0.0009 / `#E8E0C8` | golden, good light for puzzles |
| **NOON 12:00** | 70 | `#FFFDF2` | `#8FC3E6` bleached, *white* disc halo | cyan-teal hard, short | **+1.2 (overexposed), auto-exposure disabled** | 0.0004 / `#F6F1DC` | glare, shimmer, desaturation 45%, birds silent |
| Afternoon 15:00 | 50 | `#FFE0A8` | as 09:00 | cyan | 0.0 | 0.0009 | |
| Dusk 18:00 | 0-6 | `#FF8A5A` | peach to violet | lilac | +0.1 | 0.0020 / `#F0B896` | **relief**: colours bloom back |
| Night | <0 | moon `#9FB4D6` I=0.25 | `#0C1E2E` with star field | blue-black | -0.4 | 0.0012 / `#14243A` | calm, safe, stars (ARG skies) |
Ambient: hemisphere sky `#CFE8FF` / ground `#E8D9A8` (day), strength 0.15+0.9*sunY. Shadows: **hard, cool, slightly lifted** (never pure black; ambient fill min 0.12). Contact shadows (SSAO/ HBAO-lite) medium+ only.
Noon grading (W>0.6): saturation lerp 1 -> 0.55; contrast lift; highlight bloom up; vignette off (it is bright everywhere); film grain 0. Goggles ON: exposure x0.55, saturation back to 0.8, dark-brown rim vignette 12%.

## 4. Shape language
- **Sun/Order = circles, rays, concentric rings, tall tapering verticals** (monoliths, gnomons, glyph rings, saints' halos).
- **Dread = elongation, verticality, stillness**: Noonwife 3.2 m (head too small), Saints with over-long fingers, King 4 m. Nothing in the noon world is low and scuttling except Glarekin (a light event).
- **Land = giants' anatomy**: ribs as arches (20 m), skull as hill, eye as door. Rounded, rhythmic repeating forms.
- **Man-made = brass and canvas**: small, precise, readable, rounded Victorian forms, cylindrical details, rivets.
- Ratio: 70% big calm shapes, 25% medium rhythm, 5% fine detail. Avoid noisy clutter; the player reads the world from far.
- Never random greebles; every carved pattern derives from the Sunscript ring (section 9.2).

## 5. Materials / PBR rules
glTF metallic-roughness. Albedo 0.04-0.88 sRGB-linear; normals tangent-space; ORM packed (R=AO, G=roughness, B=metalness). Hand-painted bias: baked soft AO in albedo (low contrast), crisp edge-wear in normal.
| Material | Roughness | Metalness | Notes |
|---|---|---|---|
| Chalk / limestone | 0.82-0.95 | 0 | dry, matte, flint bands 0.55 |
| Birch bark | 0.7-0.85 | 0 | peeling layers, paper sheen 0.55 on strips |
| Wheat / grass | 0.6-0.8 | 0 | translucency (wrap lighting) 0.35, alpha-tested |
| Canvas / cloth | 0.85-0.95 | 0 | |
| Leather | 0.45-0.65 | 0 | |
| Brass | 0.28-0.45 | 1.0 | tarnish to 0.6 in recesses |
| Steel (blued) | 0.3-0.4 | 1.0 | |
| Walnut | 0.5-0.6 | 0 | |
| Glass, smoked | 0.05 | 0 | transmission off; fake via alpha .6 |
| Bone | 0.7-0.8 | 0 | |
| Rune glow | emissive `#4CE0D2` intensity 0..3 | | bloom threshold 0.9 |
| Porcelain (Mask) | 0.18-0.28 | 0 | slight translucency |
**Texture budgets:** hero 2048 (4096 only Surveyor face/hands if needed), props 1024, fillers 512; KTX2 UASTC (albedo/normal), ETC1S (ORM). All ground textures are 4 m tiles with **macro-variation** overlay (low-frequency noise) to hide tiling. Triplanar for rocks/cliffs.
**Terrain splat:** 4 layers (steppe soil, chalk, birch floor, dust), height-blend using macro mask; slope-based chalk reveal on slopes > 35 deg.

## 6. Sky and clouds (the owner's priority)
Goal: towering sculpted cumulus that feel alive/godlike; halos, sun-dogs, crepuscular rays; **cheap**.
### 6.1 Layers (draw order)
1. **Sky dome shader (`render/sky.js`)**: analytic atmosphere (Preetham-like or cheap Hosek-Wilkie fit) with tweakable turbidity; **sun disc** (angular radius 0.27 deg x6 exaggerated for noon glare), **bloom-friendly values > 20**; at noon desaturate toward white; **Carcosa tint** lerps zenith toward `#E8B923`-tinged teal by tier.
2. **Star field + moon** (night): cubemap 2k, twinkle noise; **black stars** (tier 3): 11 dark discs with white ring added at fixed directions, fade in with Second Sun.
3. **Cirrus / ice-crystal layer (9-11 km)**: single planar pass on sky dome, `sky_cirrus_atlas` alpha-keyed, scrolls slowly; hosts the **22-degree halo**, **sun-dogs (parhelia)** at 22 deg +/- horizontally from sun, **circumzenithal arc**; drawn as analytic rings in the sky shader gated by `cirrusCoverage` (halo intensity up at noon, always visible from W>0.5 as "the eye in the sky"; sun-dogs appear when W>0.7 and cirrus>0.3). Halo ring colour: inner red-orange to outer cyan, alpha 0.25.
4. **Volumetric cumulus (`render/clouds.js`)**: raymarched slab between altitude 1500 m and 4500 m (towers up to 6000 m anvil in 2-3 "godcloud" cells per day), around camera in a 12 km radius shell.
5. **God rays**: screen-space radial blur from sun (post), plus volumetric shafts from cloud holes (cheap: reuse cloud transmittance toward the sun, sample 8 steps).
### 6.2 Raymarch design (cheap)
- Render clouds in a **separate half-res (high) / quarter-res (medium, low) render target** (`QUALITY.cloudRes` 0.5 / 0.25), RGBA16F: rgb = in-scattered light, a = transmittance.
- Density: 3D noise (tileable 128^3 Perlin-Worley shape texture, 32^3 detail texture, generated once at boot in a compute-like fullscreen pass to a 2D-atlas since WebGL2 lacks 3D RT writes easily: use `Data3DTexture` generated on CPU in a worker at boot, ~50 ms) + 2D weather map (coverage, type, godcloud mask, wind scroll). Shape: `d = remap(shape*heightGradient(type), 1-coverage, 1) - detail*erode`.
- **Steps:** primary 24 (low) / 32 / 48 / 64 (ultra) with **step size growing 1.0->2.5x** with distance; early-out when transmittance < 0.03. **Light march: 4 steps** toward sun (cone-jittered) + 1 far-sample; use **Beer-powder** `exp(-d*s) * (1-exp(-2*d*s))` and dual-lobe Henyey-Greenstein (g=0.6, -0.2) for silver linings; ambient from sky gradient. **Multiple-scattering fudge:** 4 octaves, each attenuating extinction x0.5, phase g x0.5, contribution x0.5.
- **Temporal reprojection:** 4x4 Bayer (16 frames) or interleaved-gradient jitter ray start per frame; blend with previous frame (history reprojected via camera motion + cloud wind offset), blend factor 0.9; **disocclusion rejection** via neighbourhood clamp (min/max of 3x3) to avoid ghost. Then **bilateral upsample** to full-res against scene depth (only to occlude behind terrain), with a **cloud-over-mountains depth** of 1 (clouds are always behind geometry).
- **Fallback tiers:** Ultra/High = above. Medium = quarter res, 32 steps, no detail octave erosion beyond 1, no temporal on low motion? (keep temporal). Low = **precomputed impostor**: cloud billboards from `sky_cumulus_sprites` atlas on a cylinder (40 sprites, 2 drawcalls) + cirrus layer, no raymarch. "Integrated GPU" auto-selects Low.
- Cloud shadows: sample the **weather map** (coverage*type) at ground (x,z) minus sun projection to produce `cloudShadow` mask in terrain/vegetation shaders and in **Exposure** computation (state.sun.exposure): coverage > 0.8 gives shade; thin cloud 0.35. Gameplay-relevant: moving cloud shadow = moving safe zones. Cheap: map lookup on CPU in `world.exposureAt(x,z)`.
- Time of day: the dome colour + cloud ambient LUT 64x1 per hour; cloud undersides teal-grey `#8FB6BF` at noon, rose at dawn/dusk.
- **Godcloud events:** weather-map cell with towering anvil & internal flicker (cyan-white lightning-free glow). Visible from Ridge as a titanic figure silhouette. Never literal face; pareidolia only.
- Budget (RTX 4050 @1080p): clouds <= 1.6 ms high, <= 0.8 ms medium; sky+halo < 0.2 ms.
### 6.3 Sun glare / lens
Sun-disc bloom with 6-point diffraction star (very subtle), veiling glare (large low-intensity radial haze) scaling with W and camera angle to sun; **lens flare ghosts** (hexagonal, cyan-yellow) only when looking within 25 deg of the sun: this flare is the **Glarekin reveal volume**. Goggles reduce flare 70%. Quality low: simple additive sprite flare.

## 7. Vegetation look
- **Wheat:** 1.3 m tall, **instanced clumps** (variant atlas), vertex-shader wind with a **wave field** (large moving swell, direction + speed from the weather map, amplitude down at noon dead-calm). Colour gradient base `#7C7A3A` to head `#F0DFA0`; backlit translucency strong (the wheat glows against the sun). Density budget: 40-60 clumps/m2 within 25 m (cards), 8/m2 to 80 m, then **terrain-shader grass/wheat texture** beyond. **Noonwife path:** wheat bowing is a shader vector field (a spline texture), not per-instance logic.
- **Birches:** 12 m, white bark, sparse yellow-green leaf cards (alpha-to-coverage), **black eye knots (on 30% of trunks, 1-4 each)** whose direction is baked to look at the player's expected path; at LOD2+ billboard **impostor** (8 views x 2 rows atlas) beyond 150 m. Eyes never move (the game never lets you catch it); Tier>=1 eyes subtly track the camera in shader (vertex-color gated, 2 deg).
- **Wildflowers/litter:** tiny instanced clusters; chalk flint bits.
- **Wind:** global `uWind` (vec2 dir, speed) uniform; noon speed -> 0; shimmer scales with W.
- **Ground:** macro variation, no flat colour; tiny dust particles in sun shafts.

## 8. Post-process stack (pmndrs/postprocessing, in order)
1. Scene color (HDR RGBA16F) + depth, **normals** optional (medium+ for SSAO).
2. **Cloud composite** (upsampled).
3. **SSAO** (HBAO-lite, half res, high+).
4. **Volumetric god rays** (radial blur from sun, 24-48 samples at 1/4 res), fade when sun off-screen.
5. **Bloom** (mip-chain, threshold 0.9; intensity 0.6 -> 1.4 with W).
6. **Lens flare** + veiling glare (custom effect, gated by sun angle).
7. **Heat shimmer**: screen-space distortion (animated noise normal, amplitude ~W^2*0.003 UV, only on terrain depth range 20-200 m); goggles reduce.
8. **Tone-mapping** (ACES filmic w/ custom shoulder), **exposure** (manual curve by W; no auto-exposure) + **colour grade LUT** (per time-of-day 3D LUT 32^3, blended).
9. **Bleach/desaturation** (W-driven), tier tint (saffron lift in highlights), chromatic aberration (0.0006 at zenith, glare-edge), **SMAA** (medium+; low uses FXAA or none with DRS).
10. **Dread overlay:** vignette white-out and breathing blur at Dread>60; film grain off.
Sorted by cost: disable 7,6,4,3 on Low; keep bloom+tonemap+grade.

## 9. The Yellow Thread look
### 9.1 The King in Yellow
Not gore, not a monster: a **theatrical apparition** 4 m tall, silhouetted like a ruined banner on a pole. Vast **tattered saffron robes** (`#E8B923` with desaturated fade `#C9A63A`, ragged hem fringes 30-60 cm long that flutter without wind), a **Pallid Mask** (porcelain `#EEEAE0`, blank, two thin eye-slits, no mouth detail), a hooded crown of thin gold wire thorns, long gloved hands. Always backlit/under glare, **seen only at the edge of vision or as a performer on a stage**; the mask must be readable at 60 m as a pale oval. Idle sound: cloth, distant applause. Camera tell: lens flare forms a second small sun near it.
### 9.2 The Yellow Sign (original design, exact geometry)
Derived entirely from Sunscript so it is original: unit ring radius R=1.
1. **Ring L**: circle centre (0,0) radius 1.0, stroke 0.08.
2. **Ring R** (second sun): circle centre (0.45,0) radius 1.0, same stroke (so the two overlap in a lens shape).
3. **Five outward rays** on Ring L, at slot angles `-90 + 72*i` deg (i=0..4, clockwise from top), each a line from r=1.0 to r=1.6 (as code 11111).
4. **One inward ray** from slot 0 (top) pointing to the ring centre, length 0.5 ("the sixth ray").
5. Colour **Saffron `#E8B923`**; on stone: carved 3 cm deep, filled with faded pigment; on screen: a **flat yellow mark with a thin dark outline**, never glowing.
Do not add tentacles, triskelions or any shape from existing modern designs; if a review shows resemblance, redesign by changing ring offset or ray count (keep the Sunscript derivation).
### 9.3 Carcosa layer
Zenith turns teal-yellow (`#7FB7A0` -> `#E8B923` at the horizon), **twin suns** (second disc at 27 deg from the first, pale `#FFF3C4`, 0.7x size), **black stars** with ring halos, cloud-wave sea in distant fog, water reflections replaced by a different sky (a render-to-texture alt sky). Colour grade shifts +4 saffron/-4 cyan per tier.

## 10. Per-asset concept notes (full prompts in `assets/manifest.json`)
- **Surveyor:** ochre long coat, wide hat, round smoked goggles pushed up, brass theodolite upright on back, satchel of maps. Silhouette: *hat + vertical brass tube*. Palette: Dust Ochre, Brass, dark leather.
- **Noonwife:** 3.2 m, white layered dress, veil, huge sickle; silhouette *very tall thin column + crescent blade*; warm veil glow; hem dissolving.
- **Hollow Saint:** chalk-stone robed statue, broken halo ring, warm glow in cracks; frozen poses; silhouette *praying bell shape*.
- **Glarekin:** low prism-headed creature of light/glass, flare corona; additive shell + dark core.
- **King in Yellow:** section 9.1.
- **Brass Revolver / Rune Carbine:** brass and walnut; carbine with cyan runes; silhouettes long-barrel / lever.
- **Sundial Monolith:** 14 m tapering obelisk with bronze gnomon blade, glyph rings; the game's logo shape. **Yellow Sign Stone:** waist-high slab with the Sign. **Fallen monolith:** broken ruin trio.
- **Chalk Giant Skull / Ribcage:** 30 m skull in hillside with enterable eye cave; 20 m rib arches.
- **Pallid Mask / Play Script Book:** collectibles, saffron touches.
- **Props:** tent, tripod theodolite, field camera, cairn.
- **Vegetation/rock:** wheat clump, eyed birch, log, wildflowers, chalk slab/boulder.
- **Textures/sky:** steppe soil, chalk, birch bark, forest floor, carved glyph stone, hill-figure decal, cirrus atlas, cumulus sprites.

## 11. Pipeline style rules
Every concept prompt = `[single object, full body, 3/4 view, neutral flat light-grey bg, even soft lighting, no shadows, clean silhouette]` + description + **style suffix** (in manifest `meta.style_suffix`). Cleanup in Blender: remove baked light (de-light albedo), retopo to `tri_budget`, UV, bake normal/AO, cap albedo 0.88, set origin at feet (or grip for weapons), glTF export + meshopt + KTX2.
Reject criteria: noisy silhouette, baked shadows, over-saturated colours, text/glyph garbage on textures (ARG glyphs are overlaid at runtime, never trust generated lettering).
