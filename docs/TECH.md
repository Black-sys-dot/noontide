# NOONTIDE — Technical Architecture (v1)

Stack: Three.js `^0.187` (WebGL2), Vite 8, `postprocessing` (pmndrs) for the post stack. ES modules, no TypeScript (JSDoc types welcome), no physics engine in M1 (custom capsule-vs-heightfield + AABB/sphere colliders). Node 26 / npm 12.

## 1. Conventions
- **1 unit = 1 m, +Y up, north = -Z, east = +X**, right-handed (three default). Origin = world centre; M1 world x,z in [-1000,1000].
- Angles in **radians** in code; compass bearings in **degrees** only in ARG/UI helpers (`sun.js` names end in `Deg`).
- Time: `state.time.hour` float 0..24; 24 real min = 1 day. Advanced **only** in `main.js`. Real-world clock via `Date` for ARG only.
- Colour: linear workflow, `renderer.outputColorSpace = SRGBColorSpace`. All colour constants in docs are sRGB hex.
- IDs: snake_case strings (assets, monsters `kind`, clues). Entities get unique numeric `id` from `ctx.nextId()` (added by combat/monsters owner into core if needed; until then use `Math.random` free counters inside modules).
- Never `new` per frame: reuse Vector3/Quaternion scratch objects.

## 2. Folder layout
```
index.html  vite.config.js  package.json  README.md
assets/manifest.json            authoritative asset list (imported by src/assets/loader.js)
docs/ GDD.md ART_BIBLE.md TECH.md
scripts/ copy-basis.mjs validate-manifest.mjs
tools/ (pipeline: modal scripts, blender scripts, out/ ignored)
public/ assets/<id>/<id>_lod{0,1,2}.glb   basis/   audio/
src/
  main.js                 boot, ctx, main loop (only place time advances)
  modules.js              ordered list of module factories
  core/ bus.js events.js config.js state.js save.js sun.js input.js quality.js registry.js
  assets/ loader.js placeholders.js
  render/ render.js sky.js clouds.js post.js    (+ lighting, materials, shaders/*.glsl.js)
  world/ world.js heightfield.js                 (+ chunks, biomes, vegetation, landmarks, collision)
  player/ player.js                              (+ camera rig, gear)
  combat/ combat.js                              (+ weapons, projectiles, grenade, lantern)
  monsters/ monsters.js                          (+ noonwife, hollowSaint, glarekin, spawner)
  arg/ arg.js                                    (+ glyphs, sundial, journals, yellow, radio, console)
  audio/ audio.js
  ui/ ui.js                                      (+ hud, journal, map, title, subtitles)
```
## 3. Boot and module system
`main.js` creates renderer/scene/camera, `Input`, `Quality`, `AssetLoader`, then `ctx`, registers `MODULES`, `await mm.initAll()` (dependency order), then runs `renderer.setAnimationLoop`.
**ctx (the only shared object, passed to every factory):**
```
ctx = { THREE, bus, EV, state, config, input, renderer, scene, camera, quality, assets, modules }
ctx.modules.get('world')  // ModuleManager.get(name) -> module API (throws if missing)
```
**Module contract** (see `core/registry.js`): `export default function create(ctx) -> { name, deps?:[], init?(), update?(dt,t), lateUpdate?(dt,t), onQuality?(settings), dispose?() }`.
- `update` in list order, then all `lateUpdate` (camera). `render.draw(dt)` is called last by main.
- To add a module: create `src/<area>/<area>.js`, add **one line** to `src/modules.js`. Public API = properties on the returned object, documented in the file header.
- Modules talk via **bus events** (loose) or `ctx.modules.get(name)` (tight, only for listed deps). Never import another module's file directly except pure helpers (`core/*`, `world/heightfield.js`, `arg/glyphs.js`).

## 4. Event bus and game state
`bus.on(evt, fn)->unsubscribe`, `once`, `off`, `emit(evt, payload)` (sync; handler errors caught). Event names/payloads live in `core/events.js` (**add new events there only**). Payload shapes are in the comment on each constant. Key events: `state:change {path,value,prev}`, `sun:band {band,prev}`, `time:truenoon`, `player:hurt`, `combat:hit`, `monster:spawn/despawn/state`, `riddle:*`, `shade:bubble {position,radius,ttl}` (world uses it to set exposure=0), `gear:toggle`, `camera:photo`, `arg:clue/solved`, `yellow:page/sign/tier`, `ui:toast`.
**State** (`core/state.js`): plain object `state` (shape in file), mutate shared fields through `setState('a.b.c', v)` so `state:change` fires. Per-frame scalars written by owners and read by all: `state.sun.weight` (render), `state.sun.exposure` (world/player; 0..1), `state.player.pos` (player), `state.time.hour` (main). Persistent sub-trees: `time, player, inventory, arg, flags` (main save) and `yellow` (own key).
Persistence keys (localStorage): `noontide.save.v1` (main, `{v,_note,savedAt,time,player,inventory,arg,flags}`), `noontide.yellow` (survives New Game), `noontide.settings.v1`. Save every 15 s + `beforeunload` + on `SAVE`. Bump `v` and write a migrator when the schema changes.

## 5. Module APIs (owners implement; signatures are contracts)
| Module | Suggested owner | API |
|---|---|---|
| **world** | World agent | `heightAt(x,z)`, `groundNormal(x,z,out)`, `regionAt(x,z)`, `exposureAt(x,z)->0..1` (terrain/tree/monolith/cloud/bubble shade), `raycastSun(pos)->bool`, `colliders.add/query`, `addLandmark(id,pos,rot,scale)`, `chunks` streaming (see s8) |
| **render** | Sky/Art agent | `sunDir`, `sun`, `setExposure`, `draw(dt)`; files `sky.js`, `clouds.js` (`createClouds(ctx)->{update,setQuality,dispose}`), `post.js` (`createPost(ctx)->{render,setQuality,dispose}`), materials/shaders |
| **player** | Player agent | `pos`, `yaw`, `pitch`, `camMode`, `eyePos(out)`, `aimRay(out)`, `hurt(n,src)`, `model`; gear logic toggles `GEAR_TOGGLE`; dread meter; stamina |
| **combat** | Combat agent | `fire(weaponId)`, `current`, ammo via `state.inventory`; emits `WEAPON_FIRED`/`HIT`; grenade -> `SHADE_BUBBLE`; lantern cone registry `combat.lanternCone()->{pos,dir,range,halfAngle}|null`; `damage(target,n,src)`; `raycast(origin,dir,range)` |
| **monsters** | Monster agent | `spawn(kind,pos)`, `all`, `byId(id)`, `kinds` registry `registerKind(kind, {create})`; each monster implements `{id,kind,pos,hp,update(dt),onHit(h),dispose()}`; subscribe to `SUNWEIGHT_BAND` and read `state.sun.exposure`/`weight` |
| **arg** | ARG agent | `glyphs.encode/decode/render`, `sundial.ghostShadow(monolithId,hour)`, `journals.read(id)`, `yellow.readPage(id)`, `yellow.markSign(where)`, `radio.tune()`, `arg.enterPhrase(text)->bool`, dev-console banner/commands |
| **audio** | Audio agent | `play(id,{pos,loop,gain})`, `setAmbience(bandState)`, `setNoonSilence(w)`, `speak(line)`, `radio` stream; WebAudio only; honours `state.settings.volume`; synth fallbacks so no audio files are required |
| **ui** | UI agent | HUD, `toast`, journal/map/title/pause menus, subtitles, quality menu, `showRiddle(options)->Promise<answerId>` |
Cross-module facts: monsters call `world.exposureAt` for the player; combat bubbles feed it via `SHADE_BUBBLE`; `arg` listens to `HIT`, `PHOTO_TAKEN`, `TRUE_NOON`.

## 6. Asset loading contract
- Path: `public/assets/<id>/<id>_lod<N>.glb` (N = 0 best). Textures embedded as **KTX2** (BasisU), geometry **meshopt**-compressed (`gltfpack`/`gltf-transform`). Draco not used.
- Loader: `GLTFLoader` + `KTX2Loader` (transcoder copied to `public/basis/` by `postinstall`) + `MeshoptDecoder` (`src/assets/loader.js`).
- API: `await ctx.assets.load(id,{lod=0}) -> THREE.Group`. **Always resolves**: if the file is missing/invalid (Vite dev returns `index.html` for unknown paths; detected via content-type) a **colour-coded placeholder** sized from `real_world_height_m` is returned (`group.userData.placeholder=true`, `ASSET_FALLBACK` event). `group.userData.animations` = clips; `userData.def` = manifest entry.
- Origin conventions: characters/monsters/props at feet; weapons at grip; +Z is forward (glTF forward), Y up. Named nodes listed in manifest `notes` (`muzzle`, `goggles`, `gnomon`, `hand_R` ...); modules must null-check.
- Textures category and sky atlases ship as `public/assets/<id>/<id>.ktx2` (plus `<id>.png` dev copy); `assets.loadTexture(id)` to be added by the render owner (same fallback rule: flat colour).
- LODs: world owner swaps by distance with hysteresis; vegetation uses `InstancedMesh` per LOD + **impostor** beyond limit.
- Manifest validation: `npm run assets:validate`.

## 7. Input map (`core/input.js`, action-based; rebindable via `BINDINGS`)
WASD/arrows move; **Shift** run; **Ctrl/C** crouch; **Space** jump; **E** interact/pick up; **V** toggle first/third person; **LMB** fire; **RMB** aim; **R** reload; **1-4** weapons (revolver, carbine, grenade, lantern); **X** throw grenade (or select); **G** goggles; **Q** sun-compass (wheel scrubs ghost shadow); **F** field camera (LMB takes photo); **L** lantern toggle; **Tab** journal; **M** map; **Esc** pause; **`** debug (hold = fast-forward time). Pointer lock on canvas click. Modules query `input.isDown(a)`, `wasPressed(a)`, `input.mouse.{dx,dy,left,right,wheel}`. Gamepad: M2.

## 8. Rendering and world architecture
- **Chunked terrain:** 100 m chunks, grid streamed around the player. LOD rings (vertex grid per chunk): L0 64x64 within 200 m, L1 32x32 to 500 m, L2 16x16 to 1000 m, L3 8x8 to 1500 m; skirts to hide cracks; geomorph or skirt only. Heights from `heightAt` (deterministic noise + authored landmark stamps) baked into **per-chunk heightmap in a worker** (Web Worker, transferable Float32Array). Chunk meshes pooled; <= 1 chunk built per frame. Splat weights computed in the shader from slope/height/macro mask.
- **Vegetation:** `InstancedMesh` per (chunk, species, LOD); placement by seeded hash per chunk (deterministic; stored nothing). Wheat density by distance bands (section 9 budgets); beyond 80 m, terrain shader draws wheat texture. Birch: LOD0 mesh <= 60 m, LOD1 to 150 m, **impostor billboards (8-view atlas, `InstancedMesh` of quads)** to 600 m, then fog-out. Custom shader chunks (`onBeforeCompile`) for wind wave field and translucency.
- **Culling:** frustum culling per chunk bounding sphere + instanced mesh bounding boxes per chunk; distance culling by `viewDist`; manual occlusion not needed. Dynamic objects use three's frustum culling.
- **Shadows:** one directional light, **cascaded** (`QUALITY.cascades`; simple 2-3 manual cascades or CSM addon), map 1024-4096; only entities within 150 m cast; vegetation far LODs don't cast; shadow update every frame near cascade, every 4 frames far cascades; **contact shadows via SSAO**; cloud shadows are a terrain-shader multiply (weather map).
- **Exposure to sun (gameplay):** `world.exposureAt(x,z)` = `min(1, treeCanopy, bubble, monolithShadow, cloudShadow)`-style product from analytic sources (no GPU readback): canopy density map per chunk, monolith shadow = capsule projected along sun dir, bubbles from events, cloud map from `clouds`. Smoothing 0.4 s.
- **Colliders:** AABB/sphere list in spatial hash 16 m cells; heightfield for ground; capsule sweeps for player/monsters.

## 9. PERFORMANCE BUDGETS
Target: **laptop RTX 4050, 1080p, 60 fps (16.6 ms)** at High; fallback tier **integrated GPUs (Intel Iris Xe/UHD, Apple M1 base): 1080p@30-60 via Low + DRS**.
| Budget | Low (iGPU) | Medium | High (RTX 4050 target) | Ultra |
|---|---|---|---|---|
| Frame time | 16.6-33 ms | 16.6 ms | 16.6 ms | <=20 ms |
| Render scale | 0.67 | 0.85 | 1.0 | 1.0 (DPR up to 2) |
| Draw calls (main pass) | <= 250 | <= 400 | <= 700 | <= 1000 |
| Triangles on screen | <= 0.7 M | <= 1.5 M | <= 3 M | <= 5 M |
| Shadow map | 1024 x1 | 2048 x2 cascades | 2048 x3 | 4096 x4 |
| Shadow draw calls | <= 80 | <= 150 | <= 250 | <= 400 |
| Terrain view distance | 300 m (fog) | 600 m | 1000 m | 1500 m |
| Wheat/grass instances | 25% | 50% | 100% | 150% |
| Clouds | sprite layer (no raymarch) | 1/4 res, 32 steps | 1/2 res, 48 steps | 1/2 res, 64 steps |
| Post | tonemap+bloom only | + SMAA, god rays off | + SSAO, godrays, flare, shimmer | + higher samples |
| Texture memory (GPU, KTX2) | <= 350 MB | <= 600 MB | <= 1.0 GB | <= 1.6 GB |
| JS heap | < 400 MB | < 600 MB | < 800 MB | |
| Initial download | < 60 MB (progressive) | | | |
Per-frame CPU: scripts <= 4 ms (monsters <= 1, world streaming <= 1, ARG <= 0.3).
**Per-category tri budgets** (on-screen): terrain 400k, vegetation 900k (instances, LOD), monsters 60k, props 300k, landmarks 150k, character 30k.
**Dynamic resolution scaling:** `Quality.tick(ms)` EMA of frame time; `>19 ms` -> drs -0.1 (min 0.5, 1.5 s cooldown); `<14 ms` -> +0.05 (4 s cooldown). Scales renderer pixel ratio; UI/HUD stays crisp (DOM). If DRS sits at 0.5 for 10 s, drop preset one step (low floor).
**Auto preset:** `Quality.guess()` from `WEBGL_debug_renderer_info` string (Intel/Mali/Apple -> low, else high), user override in settings. A debug HUD (` key) shows frame, draws (`renderer.info`), tris, textures, geometries.
**Perf rules:** instance everything repeated; merge static props per chunk when > 50 objects with same material; share materials; no per-frame allocation; no transparent overdraw stacking beyond 2 layers (wheat uses alpha-to-coverage); particles pooled (max 2000); audio nodes pooled; dispose chunk resources on unload; compile shaders at boot behind loading screen (`renderer.compileAsync`).

## 10. Build and dev
`npm install` (postinstall copies the Basis transcoder to `public/basis`), `npm run dev` (Vite, port 5173), `npm run build` (-> `dist/`), `npm run preview`, `npm run assets:validate`. Debug handle: `window.noontide` (= ctx). Chunk-size warning raised to 1500 kB (single bundle in M1).

## 11. Testing checklist for owners
Runs with zero assets (placeholders); `npm run build` passes; no console errors; 60 fps at Medium on target; module can be disabled by removing its line in `modules.js` without breaking others (use optional `ctx.modules.byName.has('x')` checks for soft deps).

## Render module (Sky/Rendering agent) - COMPLETE, untested in a real browser
**Status:** all files in `src/render/` are wired and `npm run build` passes. GLSL is validated offline (`node src/render/check/glsl.check.mjs`: 25 shaders, GLSL ES 3.00, incl. the merged postprocessing pass shaders; the check also prints `all N shaders OK`). Not yet looked at on a GPU: expect tuning passes on colours/intensities (all knobs are constants at the top of `atmosphere.js`, `clouds.js` `CLOUD`, and the uniforms in `post.js`). CPU-side checks: `check/atmosphere.check.mjs`, `check/clouds.check.mjs` (weather mirror/shadow range/god schedule), `check/cloudpreview.mjs out.png hour yaw pitch godGrow` (CPU port of the cloud march, writes a PNG, calibration aid), `check/noise.bench.mjs`.

### Files
`render.js` (module, lights, fog, glare, API) | `atmosphere.js` (time-of-day table, pre-exposure HDR, Carcosa profile) | `sky.js` + `shaders/sky.glsl.js` (dome) | `clouds.js` + `shaders/clouds.glsl.js` (raymarch, temporal resolve, composite, sprites, shadow map, godclouds, CPU weather mirror) | `spriteatlas.js` (procedural low-tier cumulus atlas) | `post.js` + `shaders/post.glsl.js` (composer) | `noise.js`, `tonemap.js`.

### Frame flow
`render.update(dt)` (module update): Sunweight/band events, sun+moon direction, atmosphere table, lights (sun colour/intensity, moon DirectionalLight, hemisphere), `scene.fog` (colour/density from the table, same pre-exposure HDR space as the sky), sky uniforms, cloud weather/wind/godclouds. `render.draw(dt)` (main loop, also while paused): cloud shadow map (every 3rd frame) + cloud march -> temporal resolve (history ping-pong) into low-res RTs, then the composer: `RenderPass` (HalfFloat; sky dome and cloud composite are meshes in the scene drawn at the far plane) -> `LambdaPass` shaft buffer (1/4 res) -> `AtmosFx` -> `Bloom+Grade` -> `SMAA|FXAA` (sRGB encode + dither in the last pass). The scene is lit in HDR "pre-exposure" units; exposure is applied inside AtmosFx, tonemap (ACES Narkowicz default, AgX available) in Grade. This keeps atmosphere.js display targets exact (checked in `atmosphere.check.mjs`).

### Public API (`ctx.modules.get('render')`)
| member | meaning |
|---|---|
| `sunDir`, `moonDir` (Vector3, read-only) | unit vectors towards sun/moon |
| `sun`, `moon`, `hemi` | lights owned by render (`ctx.sun` is also set). Sun shadow camera is +-60 m around the camera, snapped to 0.5 m |
| `atmosphere` | live table state (zenith/horizon/fog/sunLight/exposure/night/twilight/carc...) |
| `setExposure(x)` | user multiplier on the time-of-day exposure (default 1) |
| `setCarcosa(0..3, immediate?)` | Carcosa intensity, smoothed; also driven by the `yellow:tier` event and `state.yellow.tier` at init |
| `cloudShadowAt(x, z)` | **shadow opacity** 0 clear .. 1 fully shadowed at world x,z (CPU mirror of the shadow map; 0 when the sun is down). Includes godcloud shadows |
| `cloudShadow` / `cloudShadowUniforms` | cloud-shadow texture for world shaders, see below |
| `glareAt(arg)` | 0..1 sun glare. `arg`: unit direction Vector3, world position Vector3 (|v| != 1, direction is taken from the camera), NDC as Vector2/`[x,y]`/`{x,y}`, or `null` for the view centre. Includes cloud occlusion of the sun, Sunweight, view angle (full inside ~12 deg of the sun, zero beyond ~40 deg) and `player.fx.glareMul` (goggles). `glareIntensity(pos)` is an alias (monsters/env.js uses it). `render.glare` = smoothed centre value |
| `setWeather({coverage})` | override cloud coverage 0.28..0.74 (`null` = automatic: per-day seeded + slow drift + Carcosa) |
| `setTonemap('aces'\|'agx')` | |
| `draw(dt)` | main loop |

Cloud shadow map for the **world shader** (owner of terrain/vegetation shaders merges these into its uniforms):
```js
Object.assign(material.uniforms, render.cloudShadowUniforms);   // stable holder objects, available to any module from its init() (texture value is filled at render.init; null = black = no shadow before that)
// uCloudShadowMap     sampler2D  R = shadow opacity 0..1 (already multiplied by the sun-above-horizon factor), 256^2 RGBA8, linear, clamp
// uCloudShadowMatrix  mat3       (worldX, worldZ, 1) -> uv; covers x,z in [-1024, 1024]
// uCloudShadowParams  vec4       x = max darkening of DIRECT light (0.9), y = sun factor (0 at night), zw unused
// GLSL:  float cs = texture2D(uCloudShadowMap, (uCloudShadowMatrix * vec3(wp.x, wp.z, 1.0)).xy).r;  direct *= 1.0 - uCloudShadowParams.x * cs;
```
The map already accounts for the sun direction (cloud-layer parallax), the wind, the weather map and godcloud silhouettes. Also `render.sun.intensity` is dimmed globally (up to 72%) when a cloud is over the camera, smoothed.

### Sky (`sky.js`, 1 draw call, radius-1000 dome following the camera)
Table atmosphere (zenith/horizon/anti-solar from `atmosphere.js`, hits the ART_BIBLE noon colours exactly), Mie aureole, sunset haze, belt-of-Venus band, sun disc (angular radius 0.0047 * (2.2..6) rad, limb darkening, radiance ~55 x sun colour so bloom takes it), cirrus deck (noise-driven, wind drift), 22 deg halo (red inner / cyan outer, plus 46 deg ghost), parhelia at the sun's elevation +-22 deg (appear at W>0.65 with cirrus>0.25, weaker at low sun), circumzenithal arc (only for sun elevation < 32 deg, as in nature), stars (rotating about a 50 deg pole), milky-way band, full moon opposite the sun. **Carcosa:** tint of zenith/horizon/fog/sun toward `#7FB7A0 -> #E8B923` (6% at tier 1, strongly at 2-3), black stars (11 fixed discs with white rings, visible at noon, from tier ~2), twin sun 27 deg from the first (pale `#FFF3C4`, 0.7x, tier 3), grade shift (+saffron/-cyan per tier). Not done: cloud-wave sea in distant fog, alternate sky in reflections (no water yet).

### Clouds (`clouds.js`)
Slab 1500..6000 m (regular tops <= 4500 m, godclouds to ~5800 m), weather map tile 24 km (256^2, features 150 m..2.4 km, ~35% cover at neutral), 64^3 Perlin-Worley shape + 32^3 detail (generated at boot, ~300 ms, skipped on the low tier). Per pixel: blue-noise jittered start, steps growing 1.0 -> ~2.2x, early-out at T<0.03, 4 jittered light-march samples + 1 far sample, 4-octave multiple scattering (extinction x0.5, phase g x0.5, energy x0.5), dual-lobe HG silver lining, Beer-powder, aerial perspective (distant clouds dissolve into haze). Sub-pixel Halton jitter + temporal resolve (history reprojected by view direction, 3x3 variance clip, blend 0.92 dropping to 0.5 with camera rotation, reset on resize/quality change) then bilateral (transmittance-weighted) upsample in the composite pass, depth-tested at the far plane so terrain/trees occlude. **Godclouds:** 3 slots, each one event per day (seeded by `state.time.day`, start 7-17 h, 2.3-3.9 h long, longer with Carcosa tier), 5.2-8.8 km from the world centre, radius 1.5-2.2 km: a hunched colossus built from soft ellipsoids (torso, shoulders, head, one hanging and one raised arm, skirt, anvil) eroded by cauliflower noise, with a cold cyan-white internal pulse (no lightning). They also cast a ground shadow. Pareidolia only. Low tier: 46 instanced billboard sprites (procedural 4x4 atlas, laid out from the same weather map, drifting with the same wind) + the sky shader's cirrus: no raymarch, no godclouds. Weather: coverage 0.28..0.74, wind 2..11 m/s (slower near noon), direction per day.

### Post (`post.js`, pmndrs `EffectComposer`, HalfFloat, depth texture)
`AtmosFx` (HDR in): heat shimmer (amp = W^2 * 0.003 uv, only on terrain 12..420 m, goggles/glareMul reduce), chromatic aberration (0.0004 + 0.0006 W^2 + dread term), dread breathing blur (dread > 0.6), god rays (1/4-res shaft buffer: open-sky visibility towards the sun from scene depth x cloud transmittance, 24 samples, 40 on ultra, IGN jitter), veiling glare, lens flare (6 hex ghosts + ring + 6-point star, occlusion-tested against depth and cloud transmittance at the sun; only when looking within ~30 deg of the sun; goggles -70%; "lite" 2-ghost version on low), exposure, highlight energy clamp at 24 (protects bloom). `Bloom` (mip chain, threshold 0.9 on exposed HDR, intensity 0.4 -> 1.15 with W). `Grade`: tonemap, noon desaturation 1 -> 0.55 (goggles pull back to 0.8) + contrast lift, dawn/dusk warm-highlight/lilac-shadow split, night cool tint + lifted blacks, Carcosa saffron/cyan per tier, dark-brown goggle rim 12%, dread white-out vignette (breathing) from dread 55 to 100, grain only at dusk/night. SMAA (medium+, HIGH on ultra) or FXAA (low). Reads `state.player.dread` (0..100), `player.fx.goggles/glareMul`. The HUD module draws its own goggle/white/hurt CSS overlays; render does not read `fx.hurt`/`fx.dreadWhite` to avoid doubling (hurt uniform exists, fed 0).
Quality tiers (core/config QUALITY + preset name): low = sprites, no shaft/shimmer, lite flare, 5-level bloom, FXAA; medium = quarter-res 32-step march (3 light steps), godcloud slots 2, SMAA; high = half-res 48 steps, 3 godclouds, god rays; ultra = 64 steps, 40 shaft samples, SMAA high. `config.js` `post:false` on low is intentionally ignored (the tonemap/exposure pass is mandatory because the scene is HDR). All cloud/shaft/bloom buffers follow the renderer drawing-buffer size, so core DRS (`quality.drs`) scales them too; RTs are reallocated only when the size changes (DRS steps are >= 1.5 s apart).

### Per-tier GPU budget (reasoned, not measured; 1080p, RTX 4050 laptop; iGPU ~5-8x slower)
| | low (0.67 scale, 1286x724) | medium (0.85, 1632x918) | high (1.0, 1920x1080) | ultra |
|---|---|---|---|---|
| cloud buffer | sprites, <0.1 ms | 408x230, 32 steps, 3 light: ~0.25 ms | 960x540, 48 steps, 4 light: ~1.0 ms (budget 1.6) | 64 steps: ~1.4 ms |
| resolve + composite + shadow map | 0.03 | 0.15 | 0.25 | 0.25 |
| sky dome | 0.08 (LOW: 3 noise taps) | 0.15 | 0.2 | 0.2 |
| AtmosFx (+ shaft 1/4 res) | 0.1 | 0.3 | 0.4 + 0.1 | 0.4 + 0.15 |
| bloom + grade | 0.3 | 0.5 | 0.65 | 0.65 |
| AA | FXAA 0.15 | SMAA 0.45 | SMAA 0.5 | SMAA high 0.7 |
| **sky + post total** | **~0.7 ms** | **~1.8 ms** | **~3.2 ms** | **~3.9 ms** |
Reasoning: march cost ~ pixels x (steps x 1-2 fetches while empty, ~14 fetches per in-cloud step: weather+shape+detail+4x(weather+shape)+far); ~35% of sky pixels hit cloud and exit early at T<0.03. Memory: noise 1.7 MB, cloud RTs 3 x (960x540x8 B) = 12 MB, composer 2 x 16.6 MB + depth, bloom ~20 MB.

### Shared-file edits made by this module
None in `src/core`, `src/main.js`, `src/modules.js`. (`render` sets `ctx.sun` at init; `scene.fog` is replaced by `FogExp2` driven per frame, `renderer.autoClear` is switched off by the composer.) Note `main.js` still sets `renderer.toneMapping = ACES`; harmless (scene renders to a render target, final pass is a ShaderMaterial with toneMapped false).

### Known gaps / unverified
Everything GPU-side is unverified visually: shader numerics (cloud brightness/contrast, halo/dog intensities, flare size, shimmer strength), temporal ghosting on fast turns, depth-texture sampling in the shaft pass, `needsDepthBlit` ordering with `LambdaPass`, driver behaviour for `sampler3D` fetches in non-uniform flow (mipmaps are off everywhere to avoid derivative problems). Field-camera photos (`gear.js` renders the scene to its own RT) bypass the composer, so photos are unexposed/untonemapped HDR (needs a tonemap blit or routing through `render`). SSAO skipped (no normal pre-pass). Sun shadow rig is still the fixed +-60 m camera-centred box. Wheat/vegetation wind, Carcosa cloud-wave sea and water-reflection alt-sky are not implemented.

### Render tuning pass 2 (playtest fixes) - before -> after
All sky/cloud/post changes are in `src/render/` only. Unverified in a real browser: values were checked with `check/atmosphere.check.mjs`, `check/cloudpreview.mjs` (CPU port of the cloud march) and the node GLSL compile check.

**1. Noon whiteout.** Cause: noon EV +1.2 (exposure 1.95) on top of sun 4.4 + hemi 1.0, and bloom threshold 0.9 on exposed HDR made every lit surface bloom.
- Noon row (70 deg): EV 1.2 -> 0.45 (exposure 1.95 -> 1.15); sun intensity x(1 - 0.25*smoothstep(.7,1,W)) (4.4 -> ~3.3); hemisphere -0.2*smoothstep(.7,1,W) (1.0 -> 0.8); noon fog density 0.0004 -> 0.0003 (FogExp2 is quadratic: ~2% at 500 m, it was never the main culprit); 50 deg row cloud undersides darker/cooler (`#8FB6BF` -> `#7C9AA8`, noon `#7690A0`). Sky/fog display targets are unchanged (they are re-inverted per row, so the sky stays pale and hot).
- Grade: noon saturation floor 0.55 -> 0.65 (midtones keep 65%); contrast lift unchanged.
- Bloom: `luminanceThreshold` 0.9 -> 1.1, smoothing 0.35 -> 0.4 (sun disc, flare and glare still bloom; sunlit ground no longer does).
- Veiling glare: now a tight core + skirt around the sun (`exp(-2.4d)*0.30` -> `exp(-3.2d)*0.30 + exp(-9d)*0.9`) and strength x `view` (squared) x1.6, so haze/glare concentrate toward the sun direction rather than uniformly.
- Model estimate (check script, ground albedo ~[.5,.45,.3]): noon lit ground ~#D9D5BC / shade ~#474B3E (was ~#F0EEE1 lit); shade stays clearly readable.
**2. Dusk.** At 18:39 the sun is at -6.8 deg (sun.js: sunset 18:00), which previously fell in the "night" branch (night = smoothstep(.02,-.14,sunY) = 0.95: stars, moon light direction for clouds, grain, no fill).
- `night` is now smoothstep(-0.12,-0.32,sunY) (-> 0 at 18:39, 1 by ~19:40). New `atmosphere.stars` = smoothstep(-0.20,-0.38,sunY) drives the star field (sky shader reads it from `uCza.y`): stars appear ~19:10 and are full by ~20:20. `moonI` = 0.25*smoothstep(-0.05,-0.30,sunY). `sunsetAmt` window widened to smoothstep(-0.24,-0.03,sunY). Cloud lighting stays on the sun until ~-14 deg (`cloudLit` smoothstep(-0.24,0.015)).
- PM table (display targets): new -13 deg row; -8 deg zenith `#1E2352` -> `#1C4A66` teal, horizon `#7A5A8E` (purple) -> `#D98068` rose; -2 deg zenith `#34457F` -> `#2C6A88`, horizon `#E48D84` -> `#F29A5A` saffron-rose; 3 deg horizon `#FF9A6A` -> `#FFA24F`; 10 deg `#F7BE90` -> `#F6B56E`. EV at -8/-2/3 deg: 0.1/0.2/0.1 -> 1.0/0.7/0.5 (AM rows -8/-2: 0.5/0.45).
- Fill: `hemiI` += 0.8*smoothstep(-0.30,-0.06,sunY)*smoothstep(0.30,0.04,sunY) (+0.25*night); hemisphere colours at dusk are teal-blue (`#6FA6C4` sky / `#34504E` ground at -8). Model ground at 18:39: ~#080707 -> ~#1F3936 (deep teal, readable); hemiI 0.30 -> 0.83.
- Grade: twilight shadow tint now teal-blue (0.88,1.0,1.08). Grain is multiplicative, +-1.2% max (was additive +-1-1.5% in display-linear, which is huge on dark pixels), amplitude 0.012*(1-smoothstep(0,.5,W)).
**3. Clouds** (high/medium march; all mirrors updated: march shader, shadow shader, `clouds.js` CPU shadow mirror, `check/cloudpreview.mjs`).
- Extinction 0.0035 -> 0.0075; shape scale 1/8500 -> 1/12500 (bigger lumps); detail scale 1/620 -> 1/780, erosion 0.32 -> 0.5; haze distance 26 km -> 34 km.
- Thickness mix(650,1300,typ)+1700*... -> mix(900,1900,typ)+2500*typ*core*cov (max ~4.4 km, tops <= 5.9 km); height gradient smoothstep(0,.14)*(1-smoothstep(.55,1)) -> smoothstep(0,.09)*(1-smoothstep(.62,1)).
- Coverage remap: `(shape*grad-(1-cov))/max(cov,.05)` -> `smoothstep((shape*grad-(1-cov))*3.6)` (sharp edge band).
- Weather map: coverage lattice 10 cells x5 octaves -> 6 cells x4 octaves (cells ~2.4 km -> ~4 km), core 14 -> 8; overall coverage unchanged (~50% > 0.5).
- Lighting: dual HG (-0.22,+0.62 @ 0.38) -> (-0.25,+0.80 @ 0.30), clamp 14, energy 0.62 -> 0.56; light march start/growth 28/1.9 -> 40/2.1 and far sample 1100 m x700 -> 1500 m x1100; `cloudSun` x1.6, ambient top x0.5 (0.5-0.7 of the old 1.0-1.5), noon undersides darker grey-blue.
- Temporal resolve: history blend 0.92 -> 0.88 (moving 0.50 -> 0.48), variance clip 1.4 -> 1.2 sigma (less smear).
- Cost: step counts, light-march steps and resolution are unchanged; higher extinction exits rays earlier, so it should not be slower (not profiled on GPU).
**4. Low-tier sprites.** Atlas: puffs kept inside the tile (>= ~0.1 margin), alpha multiplied by an edge window, softer alpha ramp `smoothstep(.08,.70,d)` (was .18-.55), soft base (was a hard `y` cut), rgb valid under transparent texels (no grey fringe), softer shading range; atlas 512 -> 768 px (tile 192, ~0.3 s node, boot-time). Shader: UVs inset 3% per tile (no neighbour bleed), additional quad-border fade.
**5. Photo capture.** `render.tonemapForCapture(srcRT, dstRT?, {exposure?, srgb?})` (for `src/player`): render the photo camera into a HDR `WebGLRenderTarget` (`HalfFloatType`, linear, `renderer.outputColorSpace` irrelevant because the sky/world materials output linear HDR; do NOT render straight to the canvas), then call it. It applies the current frame exposure (incl. goggles), the same tonemap (ACES/AgX, follows `setTonemap`) and core grade (noon bleach, twilight/night tints, Carcosa tint) as the main view, and returns an RGBA8 target holding sRGB-encoded pixels (pass `srgb:false` for display-linear). With no `dstRT` a cached target sized like `srcRT` is returned and is overwritten by the next call; read it with `renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf)` or draw `rt.texture` to a 2D canvas via a plain textured quad / `readPixels` copy. Not applied: bloom, glare, flare, god-rays, grain, dread/goggle overlays. Note: the cloud layer is drawn from the main camera's cloud buffer, so clouds in a photo from a different camera direction are only approximate.

## 12. ARG/UI layer status (arg + ui agent)
**Done:** `src/arg/` glyphs (Sunscript + original Yellow Sign geometry), ciphers, content (all in-world text, 12 play pages), puzzles (pure; verified by `node src/arg/tools/arg.test.mjs`), sundial caches/tablets/ghost line, journals + Rules board (photo-only rule 10), Yellow thread state/tiers/Sign sightings/stone/Y4 performance, Other Surveyor camps/hat/edited chunks/map data, Eye gate (minimal), radio bridge (transcript log, Y2), meta (console, save `_note`, tab title, noon bell), stego plate `public/arg/plate_0001.png` (generator `src/arg/tools/make_arg_assets.mjs`). Shared edits: `core/events.js` (additive events), `main.js` (`ctx.paused` skips world update, still calls ui.update(0)).
**UI layer now built, see the UI status section below (original TODO text kept for reference):** the whole `src/ui/` layer (still the stub: no HUD sun-arc/compass ribbon/ammo/prompt, journal/album/map/riddle/settings/title/pause screens, paper renderer `ui/paper.js`, `ui.openDoc/openPhrase/showRiddle`, which arg calls with guards; without them arg falls back to toasts and the Eye/stone cannot take input). Eye chamber geometry + Last Survey Table UI block, riddle-answer logging (`state.arg.riddles`), console-escalation polish, title-screen visit variants (data via `arg.titleInfo()`), numbers-station spectrum tool (use `audio.getAnalyser()`).

## 12. World status (World agent) - visuals COMPLETE, never run in a real browser
**Files (src/world):** simulation: `noise heightfield sites placement colliders world`. Visual: `terrain.js` (quadtree 3072 m root / 48 m leaves, 32x32 quads + skirt, vertex geomorph, worker-baked via `jobs.js`+`worldWorker.js`+`terrainData.js`, procedural steppe/wood/turf/chalk splat, triplanar chalk, wheat-sea far field, SDF sun-giant hill-figure at (640,-720), optional KTX2 tex_* via `uTexMix`), `vegetation.js` (instanced wheat/grass/flowers per 48 m cell, birch LOD0/LOD1/impostors with baked eye knots, rocks/slabs/logs, wind + bow field), `landmarks.js` (+`sdfmesh.js` surface nets: skull w/ enterable left eye, barrow; monoliths A/B/C/Y + fallen, ribs, sign stone, tents, cairns, scarecrows, silo, camp props; GLB override via `ctx.assets.load(id)`, procedural fallback; colliders via `addLandmark`), `shadows.js` (own cascaded rig, depth-only nested render from `rig.hook`, texel-snapped, PCF), `shaderlib.js` (all MeshStandardMaterial patches via onBeforeCompile; shared uniforms `U`), `geom.js`.
**API additions:** `world.visual {terrain,vegetation,landmarks,shadows,jobs,uniforms}`, `world.stats()`, `world.setEyeTracking(0..1)`, `world.setVisualDebug(name,bool)`, `addLandmark(id,pos,rot,scale,{colliders,object})`. Foreign shadow casters: any Mesh with `castShadow=true` is picked up (two nearest cascades).
**Uniform contract (shaderlib `U`):** uTime, uSunDirW, uSunCol, uFogGlow, uWind(xy dir,z str,w wave time), uBow/uBowDir[16], uLine/uLineP[2] (from `monsters.wheatDisturbers`), uVeg, uSM0..3/uSMat/uSInfo/uSplit, uCloudTex/uCloudRect, uHeightTex/uHRect, uCave. Cloud shadow (INTEGRATED contract): world mirrors `render.cloudShadowUniforms` {uCloudShadowMap, uCloudShadowMatrix, uCloudShadowParams} each frame into its own uniforms (U.uCloudShadow*); map R = shadow OPACITY, sun transmission = `1 - params.x * R`; world CPU `exposure()` uses `render.cloudShadowAt` (opacity). The old `uCloudTex/uCloudRect/render.cloudShadow{origin,size}` path is gone. Sun shadows: ONLY world's cascades (`render.sun.castShadow=false`). `world.resolveCapsule(pos,r,h,step)` returns the shared `{y, pushed}`; `world.chunks` = terrain tiles map. See docs/INTEGRATION.md.
**Quality tiers:** shadows low 1x1024/170 m, medium 2x2048/260 m, high 3x2048/360 m, ultra 4x4096/560 m; heightfield shadow march steps 0/10/16/20; ground-cover spacing scaled by `1/sqrt(grass)`.
**Measured (node, un-culled all-around counts; frustum culling removes roughly 60-70%):** terrain tiles 91/117/129/130 (low..ultra), 0.21/0.27/0.30/0.30 M tris; wheat field instanced tris 84k/211k/534k/1.1M; woods trees+impostors ~0.17-0.2 M; rocks 0.01-0.3 M. Estimated visible draw calls high ~150-250, triangles ~1.0-1.6 M (under the 300 / 2.5 M targets; ultra wheat is the worst case). Tile bake ~10 ms, veg cell ~13 ms (workers). Landmarks ~56k tris total (skull 28k, barrow 11k).
**Validation:** `node src/world/check/glsl.check.mjs` runs glslangValidator over every world material and shadow shader (all pass); `node src/world/check/smoke.mjs` builds terrain/veg/landmarks without GL.
**Unverified:** nothing rendered in a browser (visual look, true fps, shadow bias, geomorph popping); GLB swap paths; wheat bow-field look; cloud-shadow adapter against the real render module.

## 12. Status: player + combat (Player/Combat agent)
**Done (builds, UNTESTED in browser):** src/player/{player,movement,cameraRig,surveyor,gear,gearHud,dread,worldAdapter}.js; src/combat/{combat,damage,effects,models,lantern,grenade}.js + weapons.json.
- Player: capsule motor (accel, sprint/stamina, crouch, jump, slopes, step-up, collider push-out), 1st/3rd cams (V blend, collision boom, shoulder swap T, ADS zoom, head bob), procedural Surveyor placeholder + mixer path for GLB clips, footstep events, dread meter + bleach-out, goggles/compass(wheel scrub, 3/day)/field camera (album in state.arg.photos, PHOTO_RENDER begin/end hook).
- Combat: revolver + carbine (charge/rune chain), recoil/spread/ADS/reload, tracers/decals/particles, damage-rule hook (target.damageRule, combat.registerDamageRule, built-ins for noonwife/second_sun/hollow_saint/glarekin), shade grenades + bubbles, lantern cone, FP viewmodel.
- Shared edits: core/events.js (new events), core/input.js (shoulder T, ammoType B, holster H), core/state.js (player.yaw/pitch/dread/stamina/shoulder).
**Assumptions:** world.colliders.query(sphere) returns AABB {min,max}/sphere/capsule shapes; optional world.resolveCapsule; exposureAt may be absent (falls back to 1).
**TODO:** browser playtest (nothing visually verified); node unit tests for dread/damage/motor; GLB socket alignment; first-person viewmodel tuning; lantern in TP hand pose; weapon-in-hand TP recoil; photo capture lacks clouds/post; UI should disable player.hud (hud.enabled=false) if it draws its own.

## 12. Status: UI layer (UI agent)
**Done (builds; DOM/CSS only, NOT browser-tested):** `src/ui/` = `ui.js` (module, focus stack, pause), `style.js` (all CSS, palette = paper/ink/brass/rust, saffron the only saturated accent, font stacks only, nothing bundled), `hud.js`, `paper.js` (doc reader + phrase/glyph dialog), `book.js` (Field Book), `album.js`, `radio.js`, `map.js`, `riddle.js`, `menus.js` (title, pause, settings), `util.js`.
- **API** (`ctx.modules.get('ui')`): `openDoc(doc,{next,gate})`, `openPhrase({mode:'eye'|'sign',title,hint,onSubmit(tokOrTokens,text)->{ok,msg}})`, `showRiddle({id,riddleId,text,options,timeoutSec})->Promise<answerId>` (also reacts to `riddle:start` payloads and calls `respond`; only one UI is shown), `toast`, `subtitle`, `open/close/closeAll/isOpen(id)`, `openBook(tab)`, `openMap()`, `start()`. Screen ids: title pause settings book map doc phrase riddle.
- **Pause/focus:** any screen sets `player.frozen`, releases pointer lock, and (except riddle and the Wireless tab) sets `ctx.paused`. Closing the last screen re-requests pointer lock (a click on the canvas also works). While a screen is open, keydown is captured at window level and stopped from reaching `core/input.js`; overlay mouse events are stopped at `#u-screens`. Browser-consumed Esc while locked -> `pointerlockchange` opens Pause.
- **Keys:** Tab Field Book (Papers/Plates/Wireless tabs + Map tab), M map, P plates, N wireless, Esc pause / close top screen (riddle ignores Esc; digits 1-3 pick an option), E / Enter closes a document, Space = next paper. Phrase dialog: type A-Z + Space, Backspace, Enter; or click the glyph keyboard. Stone dialog: click rays/dots/centre, toggle "Second ring", Enter.
- **HUD:** sun-arc dial (clock, day, weight gauge with band ticks, saffron sun on the arc), compass ribbon (heading; with the sun-compass up it adds sun azimuth, the true shadow bearing, the scrub ghost bearing), weapon plate (mag pips, reserve, carbine charge, reload bar, grenades/plates), subtle hp/stamina/dread hairlines (only shown when not full), crosshair (spread from `combat.crosshair`, tightens + saffron dot in ADS, hit marker, charge ring), interaction prompt (`arg.interaction.current`), toasts (`ui:toast`), subtitles (`ui:subtitle`). `?debug` in the URL adds a one-line fps/quality readout. `player.hud.enabled` is left true (it also owns goggle/bleach/hurt/flash overlays); only `#nt-compass` is hidden by CSS.
- **Map:** cached base canvas (wash + hachures from `world.heightAt` when present, wobbly ink coast, hatch fog) from `arg.map` grid; landmarks, own pins (left-click to place with optional label, right-click/shift-click to remove, via `arg.pins`), Other Surveyor markers drawn cold and too clean (`arg.map.notYours()`), saffron player wedge, wheel zoom, drag pan. `map.onOpen()` count produces the "marker you did not place" toast.
- **Settings** write `state.settings.{quality,fov,sens,invertY,volume,sfxVolume,musicVolume,ambienceVolume,voiceVolume}` via `setState` and emit `settings:change`; audio reads these keys already. Riddle results are appended to `state.arg.riddles.log` on `riddle:end`.
- **Wireless:** needs `state.flags.radio`; tune with dial drag / arrows / wheel (`arg.radio.tune` + `audio.radio.tune`), live spectrum + scrolling spectrogram (time x, pitch y, up to 12 kHz) from `audio.getAnalyser()`; the world runs while this tab is open (audio's update drives the radio) but the player is frozen.
- **Known limits / TODO:** no bundled fonts (CSS stacks: Iowan/Palatino/Georgia, Segoe Script/Bradley Hand/cursive); not visually tested; gamepad none; album shows revealed ids via a small name table; New Survey blocks the main save from being rewritten on unload by patching `Storage.setItem` then reloads.
