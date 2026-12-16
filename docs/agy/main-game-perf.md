# Main Game Performance (`main-game-perf`)

## Files Changed
- `src/render/render.js`:
  - Converted `init()` to `async init()` (awaited by `ModuleManager.initAll()`).
  - Added `warmUp()` after init/first `update(0, 0)`: runs `renderer.compileAsync(scene, camera)` (and `world.visual.shadows.scene` if present), then executes one hidden offscreen warm render (`api.draw(0)`) with `post.composer.autoRenderToScreen = false` and pass `renderToScreen = false` (temporarily aiming a scratch sun vector into the camera view when sun is up so god-ray/flare shaders compile too) before restoring state and re-priming `api.update(0)`.
- `src/world/terrain.js`:
  - Fixed distance culling in `_walk` (`bd > this.viewDist` instead of `bd - size * 0.7 > this.viewDist`, which previously extended chunks up to ~500 m past `viewDist`).
  - Added quadtree split/merge LOD hysteresis (`KS_SPLIT = 1.04`, `KS_MERGE = 1.24`, tracked in `splitNodes`, with `morphEnd` matched to `KS_MERGE`) to prevent LOD boundary popping.
  - Added per-frame camera frustum culling (`_frustum` / `_cullVisible`) with `+6 m` bounding-sphere padding so behind-camera and off-screen tiles are skipped before Three.js projection while staying cached.
- `src/world/vegetation.js`:
  - Added Band-2 ground-cover batching (`groundBatches`, 2x2 macro-cells = `96 m`) to merge far `48 m` wheat/grass/flower cells into single instanced draw calls.
  - Added LOD hysteresis on ground-cover bands (`20/26 m` and `64/74 m`), outer `vegR` cell drop (`+12 m`), and birch tree LOD0/LOD1 partitioning (`sc.lodMask`).
  - Increased tree sub-cell size `TCELL` from `64` to `96` (`R = 175`, drop `215`) and gave `sTree` shadow proxies a static `InstancedBufferGeometry` over `sc.full` so LOD1 (`m1`) skips `< 51..55 m` trees already covered by LOD0 (`m0`) without losing near-tree shadows.
  - Added frustum + distance culling (`_cullVisible`) across ground cells, ground batches, static cells (`treeR` for impostors, `rockR` for rocks/slabs/logs), and tree sub-cells.
  - Tagged shadow proxy casters with cascade/distance caps so far chunks are skipped from far cascades (`sTree`: `shadowMaxCascade = 1, shadowMaxDist = 160`; `sRock`: `shadowMaxCascade = 1, shadowMaxDist = 145`; `sSlab`: `shadowMaxCascade = 2, shadowMaxDist = 280`).
- `src/world/shadows.js`:
  - Tightened cascade splits (`_split` weight `0.25` linear / `0.75` log, `near = max(0.4, camera.near)`), fitted each cascade's minimum bounding sphere along the view ray (`dOpt`), and tightened per-cascade `ZEXT_TABLE` (`[90, 115, 140, 140]`).
  - Added per-cascade caster culling in `ShadowRig.render`: skips `shadowMaxCascade`, `shadowMaxDist`, and light-space orthographic XY bounds (`|dx| <= R + rad`, `|dy| <= R + rad`).
  - Updated cascade update throttling (`every: [1, 3, 6, 10]` for low/medium/high, `[1, 2, 5, 8]` for ultra), staggered initial cascade phases so C1 and C2 never collide on the same frame, and forced immediate updates on large frustum jumps (`> 0.25 * R`).
  - Replaced per-frame `Vector3`/`Matrix4`/`Quaternion` allocations in `ShadowRig.render` with reusable scratch objects.

## How to Use
All optimizations are automatic in the main game (`index.html`) and scale with `ctx.quality` presets (`low`, `medium`, `high`, `ultra`).
- Append `?debug` to the URL to view live `renderer.info` draw calls, triangle counts, frame time, and CPU split via `ctx.perf` and the HUD overlay.

## Measured Before / After (Node, High Tier, `viewDist = 1000`, `1920x1080` `fov = 70`)
| Spot | Terrain Tiles (Before -> Active / Drawn) | Terrain Tris (Before -> Drawn) | Veg Draws (Before -> After) | Veg Tris (Before -> After) | Veg Shadow Draws / Tris (Before -> After) |
|---|---|---|---|---|---|
| `camp` | 134 -> 106 / 42 | 309,808 -> 97,104 | 88 -> 28 | 539,336 -> 237,348 | 34 / 27,720 -> 4 / 2,340 |
| `wood` | 120 -> 106 / 44 | 277,440 -> 101,728 | 156 -> 55 | 543,057 -> 297,069 | 63 / 143,495 -> 28 / 152,025 (C0: 16 / 91,465; C1: 26 / 136,895; C2: 0 / 0) |
| `wheat` | 129 -> 107 / 42 | 298,248 -> 97,104 | 98 -> 34 | 605,334 -> 370,236 | 34 / 49,500 -> 4 / 2,880 |
| `ridge` | 122 -> 112 / 46 | 282,064 -> 106,352 | 100 -> 36 | 428,500 -> 237,558 | 43 / 305,368 -> 9 / 54,076 |

Cascade 0 split/radius in `high` tightened from `44.0 m` (`R ~ 67 m`) to `33.0 m` (`R = 47 m`); Cascade 2 receives `0` vegetation/boulder detail draws (`1–2` cascade passes/frame instead of up to `3` on C1+C2 collision frames).

## Validation & What Is Untested
- **Passed:**
  - `node src/world/check/glsl.check.mjs` (all world + shadow shaders validated)
  - `node src/render/check/glsl.check.mjs` (all 27 render shaders OK)
  - `npm run build` (built cleanly in 243 ms)
- **Blocked / Pre-existing error outside task scope:**
  - `node src/world/check/smoke.mjs` passed all 4 terrain prime checks (`camp`, `wood`, `ridge`, `skull`), then exited on a pre-existing `ReferenceError: n is not defined` in `src/world/landmarks.js:209` (line 208 has `// real stone_cairn_marker GLB let yy = y - 0.1; const n = ...`). `src/world/landmarks.js` was not edited per task file restrictions.
- **Untested (no browser/GPU run per task rules):**
  - Real WebGL2 execution of `renderer.compileAsync`, hidden warm render, visual shadow cascade transitions/hysteresis, and actual 60 fps frame-time verification on RTX 4050 Mobile at 1080p high tier.
