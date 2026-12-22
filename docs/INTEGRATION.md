# NOONTIDE integration log (issue -> fix -> file)

## Contracts decided
- **Cloud shadow**: render's real contract wins. `render.cloudShadowUniforms {uCloudShadowMap, uCloudShadowMatrix (mat3 (x,z,1)->uv), uCloudShadowParams}`; map R = shadow OPACITY (0 clear, 1 shadowed); `cloudShadowAt(x,z)` = opacity. World mirrors those uniforms each frame into its shader uniforms and uses `1 - params.x * R` as sun transmission. The old `render.cloudShadow = {texture, origin, size}` contract in world is removed (render.cloudShadow is a different object: {texture, matrix, uniforms}).
- **Sun shadows**: only world's cascaded rig. `render.sun.castShadow = false`. Fog: single system (scene.fog FogExp2 from render; world shaders patch `fog_fragment` to add aerial glow using that same fog uniform).
- **Events**: constants in `core/events.js` only. Added `WEAPON_CHARGE` ('combat:charge'). Audio's `player:step` -> `EV.PLAYER_FOOTSTEP`, `combat:reload` -> `EV.WEAPON_RELOAD`, `combat:charge` -> `EV.WEAPON_CHARGE`. Removed duplicate `PLAYER_FOOTSTEP` key.

## Fixes
| # | Issue | Fix | Files |
|---|---|---|---|
| 1 | world.updateCloudShadow crashed every frame (`render.cloudShadow` truthy but no `origin`) | world copies `render.cloudShadowUniforms` into its own uniforms; shader samples render map (opacity) | world/world.js, world/shaderlib.js |
| 2a | audio never heard footsteps/reload/charge | audio names use core EV constants; surface names mapped (wheat->grass, leaf->leaves, dust->grass); reload phase 'round' treated as insert, 'cancel' ignored; combat now emits `combat:charge` | audio/names.js, audio/sfx.js, core/events.js, combat/combat.js |
| 2b | echo stag read `p.position/p.running` but player emits `pos/run` | read both | monsters/echoStag.js |
| 2c | time:truenoon | only arg emits it (and only if nobody did that day): single emitter, audio tolls once | (verified) |
| 2d | riddle double path | single path: monsters emit `riddle:start` with `respond`; ui answers via `respond`; `riddle:choose` remains an optional external path (nobody else emits) | (verified) |
| 3 | main.js ignored ctx.timeScale; audio frozen while paused | clock uses `ctx.timeScale`; audio.update runs while paused | main.js |
| 4 | photos bypassed tonemap | gear renders HalfFloat RT then `render.tonemapForCapture` (falls back to old gamma) | player/gear.js |
| 5 | worldAdapter guessed colliders | verified: `colliders.query` returns AABB `{min:{x,y,z},max:{x,y,z},noRay}`; adapter now uses exact `world.raycast` for rays and `world.resolveCapsule` (returns shared `{y,pushed}`, previously `.y` only so `pushed` was lost); `world.chunks` = terrain tiles, not used by anyone | player/worldAdapter.js, world/world.js |
| 6 | double sun shadow system | render sun.castShadow=false, shadow camera config removed | render/render.js |
| 7 | `GL_INVALID_OPERATION: Mismatch between texture format and sampler type` spam (thousands/frame) | world shadow rig depth textures for unused cascades/night were never allocated; now every depth RT is allocated+cleared in setQuality | world/shadows.js |
| 8 | combat crashed every shot: `target.hitSpheres is not iterable` (monsters expose `hitSpheres(out)` method with world-space spheres; combat expected an offset array) | damage.intersectTarget supports the method form, skips unhittable monsters (`isHittable()`), weak spheres -> part 'weak' | combat/damage.js |
| 9 | riddle UI opened twice (noonwife emitted `riddle:start` AND called `ui.showRiddle` directly) | removed the direct call; single path = `riddle:start` payload.`respond` | monsters/noonwife.js |

## Play-test results (Vite, Intel iGPU pane, 0 console errors/warnings after fixes)
walk, sprint (stamina drains), jump, V toggle, revolver + carbine fire/reload/charge hook, shade grenade, lantern, field camera photo (stored via tonemapForCapture), Tab Field Book, M map (both pause the world, close cleanly), Noonwife riddle (UI shown once, wrong/right answers, timeScale 0.25 -> 1, clock slowed), Hollow Saints freeze in a shade bubble, times 8 / 12 / 18.5, Carcosa tiers 1-3 (render reacts). Pink/purple blob: not reproduced in third- or first-person at any time of day (likely the pre-fix error state); nothing stuck to the camera.
Note: gameplay input in combat requires `input.locked` (pointer lock); in the pane it was forced with `noontide.input.locked=true`.

## Still open / not verified
- `arg.debug.sign()` x4 did not raise `state.yellow.tier` (tier rules live in arg/yellow.js; used `yellow:tier` event to drive visuals instead).
- Audio is only verified by wiring (no user gesture in the pane, WebAudio stays suspended).
- fps on the pane is very noisy (pane throttles): clean first run low ~31 fps, high ~15 fps (frame-time EMA at high ~120 ms = ~8 fps once playing). Later runs 2-6 fps with no leak (geometries 221, textures 50): pane throttling. Intel iGPU, not representative.

## GLB integration pass (surveyor, swap helper, godclouds)
- `scripts/glb-check.mjs <glb>`: surveyor_hero_lod0 uses EXT_meshopt_compression, KHR_mesh_quantization, KHR_texture_basisu (all required); 17 joints, clips `idle`,`walk`. `src/assets/loader.js` already supports all three (GLTFLoader + MeshoptDecoder + KTX2Loader, transcoder `basis/`); verified in browser: real GLB loads, clips mixed, no console errors.
- `src/player/surveyor.js`: GLB now wrapped in `surveyor_fit` (yaw PI because GLB faces -Z, scale to manifest real_world_height_m, feet at y=0). Existing mixer idle/walk blend, walk timeScale by speed, lean/bob, shadow-only body in first person and placeholder fallback were already in place.
- `src/assets/swap.js` `swapIn(ctx,id,{height,lodDist,rotY,centre})`: generic GLB swap returning THREE.LOD fitted to height (null if no GLB). NOT yet wired in; monsters (`monsters/models.js` wrapReal), landmarks (`_glb/_fit`), weapons (`combat/models.js`) and chalk_boulder instancing (`vegetation.useGLB`) already have their own GLB paths. Use swapIn for new props.
- Godclouds (`render/clouds.js` godEvents + `clouds.glsl.js` godMass): ~40% of slots spawn, distance 7.8-11 km, R 1.1-1.6 km, glow 1.5x, softer mass (x1.1 vs x1.6). 10:00 sky verified light, no black blob.
- TODO: visually verify third-person Surveyor facing/scale (screenshot stayed first-person; camMode toggle via rig did not switch in my test), and wire swapIn for new unrigged monsters.

## Visual tuning pass (Bleached Myth)
- `?mute` URL flag (audio.js): master gain 0, `ac.suspend()` at init, `unlock()` never resumes, master bus volume writes ignored. Always load the game with `?mute`.
- Washed-out 10:00/noon: cirrus + halo + dogs were scaled by `luma(zenith+horizon)` (raw horizon radiance >1 pre-exposure) which bleached the whole dome; now bounded `skyL`. Noon/morning sky rows saturated (#2878C8 / #2A7FCB), noon EV 0.45 -> 0.1, noon saturation grade 0.65 -> 0.9, cirrus cover lower, horizon gradient tighter (`exp(-up*6)`), cloud undersides darker teal-grey. Files: render/atmosphere.js, render/sky.js, render/shaders/sky.glsl.js, post.glsl.js.
- Dusk/dawn: hemisphere light was blue so ground went teal-grey; now warm peach/rose, plus a golden-hour key-light boost and stronger twilight fill (atmosphere.js). Note: `state.player.dread` at 100 (debug/title) adds blur + white vignette; zero it when judging looks.
- Terrain (world/terrain.js): loads tex_steppe_ground / tex_chalk / tex_forest_floor `_albedo_1024` + `_normal_1024` PNGs (the old loader looked for `<id>/<id>.png` and loaded nothing). Stochastic triangle-grid tiling for soil+floor, two-scale detail, triplanar chalk with slope reveal, soil/chalk normal maps. Hill-figure decal kept procedural (the supplied PNG is a tiled pattern, not a decal).
- Godcloud: verified absent at 6, 8, 12, 15, 18.5, 21.
- Not done: wheat_clump / birch_tree_eyed GLBs absent; vegetation.js unchanged. Wheat still sparkles in the far field (specular/alpha noise).

## ARG playthrough + perf pass
Played via debug API on a private no-HMR vite (port 5190, `?mute&notitle&debug`). Pass: caches A/B/C (C needs true noon, prompt says so), inscriptions, F1-F3 docs, Y1 (within 30 m of Y with P3), Y3 stone sign UI (wrong = "only stone", right = solved), Y4 performance, Act II seal gate -> tiers 1/2/3, Eye phrase `SHADOW STANDS ALONE` (accepted at true noon), Field Book (Tab), plates (P), wireless (N), `node src/arg/tools/arg.test.mjs`.
| # | Issue | Fix | Files |
|---|---|---|---|
| 1 | `arg.map` was captured as null before surveyor.init -> map screen had no fog/landmarks/markers | getter | arg/arg.js |
| 2 | Y4 performance needed tier>=2 but tier 2 needs P9, which is the Y4 reward (deadlock) | gate = stone + P7,P8 read (act2Read>=2) | arg/yellow.js |
| 3 | Wax cylinder doc said "play from the Journal" but had no button | "Play the cylinder" button | ui/paper.js |
| 4 | Wireless did not pause monsters (book `pause` false for radio tab) | book always pauses; ui.update advances the clock + arg.radio while the wireless is open (audio.update already runs paused) so a noon broadcast can still start | ui/book.js, ui/ui.js |
| 5 | `debug.sign()` never raised the tier (by design the tier follows Act II pages) | debug.sign() also reads the next Act II page; added `debug.tier(n)` | arg/arg.js |
| 6 | DRS could never step up on a vsynced display (needed ema<14 ms), hidden-tab gaps/shader compiles polluted the EMA, no preset fallback | clamp ms, skip first 90 frames, step up near vsync with 20 s per-level failure memory, drop a preset after sustained floor (auto only); guess(): NVIDIA/RTX/Radeon RX/Arc/Apple M -> high, Intel/UHD/Iris -> low, unknown -> medium | core/quality.js |
| 7 | HUD wrote ~680 DOM mutations/s (sun transform, crosshair x6, ribbon redraw every frame) | value-cached writes, ribbon redraws only on heading/marker change. ui.update 0.52 -> 0.05 ms | ui/hud.js |
| 8 | `?debug` overlay | now shows fps, EMA, update/draw CPU ms, calls, tris, geos/tex/programs, GPU (renderer.info.autoReset off in debug only; `ctx.perf`); main.js caches module refs | main.js, ui/hud.js, ui/style.js |
Perf (Intel iGPU pane, low tier, 1080p-ish pane; relative only): 309 calls / 1.16M tris / 16 render passes per frame before DRS recovery; after 211 calls / 641k tris at drs 1.0, JS update 0.85 ms + draw CPU 4.3 ms; heap +0.35 MB/s (minor GC), no leak. Recommended (files not owned): see final report (compileAsync warm-up, core/input.js pointer-lock catch, player overlay style writes, monsters spawn spike 9 ms).

## Asset integration pass 2 (surveyor facing, skinned clones, monsters/weapons)
- **ROOT CAUSE of the "tiny / invisible / blue" Surveyor**: `AssetLoader.load` used `Object3D.clone(true)`, which for SkinnedMesh shares the template's `skeleton.bones` (not the cloned bones). The mixer animated the clone while the GPU skinned with the un-parented template bones at the origin -> the mesh drew collapsed. Fix: `src/assets/loader.js` now clones with `SkeletonUtils.clone`. (The "flat blue silhouette" the lead saw on :5191 was my own debug MeshBasicMaterial clone, removed.)
- **Facing verified in third person**: finished GLB front is **-Z** (face points at the camera when unrotated), the rig frame is +Z forward and `player.js` rotates by bodyYaw+PI, so `surveyor_fit` keeps yaw PI. Walk W: back to camera, walk D: faces +X. Same convention for all finished GLBs (view0 = front): wrap with rotY = PI (monsters/models.js `FACE_YAW`).
- Surveyor sockets: bones are `handR/handL` (the old `hand_R` lookup failed and weapons floated at a fixed offset). Sockets are now children of the hand bones, re-aligned each frame to the body frame; `poseArms()` swings the upper arm toward the aim line when armed/aiming/camera (clips only have idle+walk).
- monsters/models.js `wrapReal`: fits to manifest height (bbox), faces +Z, LODs wrapped, unrigged GLBs get `animateStatic` (proc.js) procedural motion (hover/sway/lean for noonwife, tremble for saint, twitch for glarekin, drift for king).
- Manifest: chalk_boulder prompt rewritten (angular fractured outcrop, no faces); decal_sun_giant_hillfigure rewritten (ONE figure) and modal now treats `decal` as an untiled plain image + `_mask.png` (needs `run.py deploy` after the main batch).
- Dev tip: another agent's HMR reloads the shared pane; use an own vite with `server.watch: null` (restart it after editing, otherwise transforms are stale).
- **Batch run_20261214_232053 result** ($1.59): 23/26 GLBs finished and synced. `noonwife`, `hollow_saint`, `king_in_yellow` meshed but their finish step crashed (auto-rig on a tall/draped silhouette, TypeError NoneType). Manifest now sets needs_rig=false for them; they need `run.py start --ids noonwife,hollow_saint,king_in_yellow --stages finish --force-stage finish` (CPU, ~$0.03) which the auto-mode classifier denied for this agent. chalk_boulder (old prompt: face-like dots) and decal_sun_giant_hillfigure re-rolls are also pending (prompts fixed; modal needs `run.py deploy` for the untiled decal path).
- Weapons (combat/models.js): GLBs are lengthwise along X and height-normalised (carbine would be 5 m long); `fitWeapon` re-fits by length (revolver 0.30, carbine 1.0), detects the barrel end by the thinner cross-section and rotates it to +Z, origin near the grip. Lantern / grenade GLBs are used through `procLantern()/procGrenade()` once preloaded. Landmarks: GLBs get +PI yaw (front -Z), tents and cairns are real GLB instances.

## Headless RTX capture: `scripts/shot.mjs` (permanent project tool)
`node scripts/shot.mjs --views 1,2,3 --t 10.5 --out <dir> [--q high] [--extra "cam=g1&debug"] [--name tag] [--timeout 240]` (`--t 10.5,17.5` shoots every view at every hour; `--views none` = default start pose, no `?view`; `--extra` is appended to the URL, e.g. `cam=g1`).
- Starts vite on a free port (`--bypass-lock`, own wrapper config in a temp dir, HMR watch off), then per shot runs `prime-run firefox --headless --new-instance --profile <temp profile: webgl.force-enabled, webgl.disabled=false, layers.acceleration.force-enabled> --window-size=1920,1080 --screenshot <png> demo.html?mute&shot&q=..&t=..&view=..`; kills vite + firefox at the end. NVIDIA RTX via prime-run only: never use the Claude browser pane (Intel iGPU must stay idle).
- Why it needs help from the page: headless Firefox `--screenshot` does NOT composite WebGL canvases (blank page) and fires at `load`. In `?shot` mode demo.html adds an `<img src=/__shot_hold>` (a pending request that holds `load`; endpoint is served by the wrapper config only); demo.js, after the scene is built + ~40 warm frames, copies the finished frame (`canvas.toDataURL`) into a full-screen `<img>`, then GETs `/__shot_ready?fps=..` which releases `load`. The page's fps EMA is printed by shot.mjs as `[page] fps=..` (headless, vsync-less estimate; ~ one shot = 5 s).
- Hold times: never rely on a fixed sleep; if the scene takes longer to build the hold simply waits (200 s cap).

## Movement & animation pass (UAL rig)
- Anims: Quaternius Universal Animation Library Standard (CC0, OpenGameArt upload), see public/assets/anims/CREDITS.md. Free pack has no strafe/back/turn clips -> procedural (pelvis yaw + counter-rotating spine, reversed walk, walk cycle driven by turn rate).
- Rig: `tools/rig/rig_surveyor.py` (local Blender 5.3, no Modal) re-skins the Surveyor mesh onto the UAL skeleton (capsule-distance weights, arm weights only near arm capsules, 3D blur, A->T pose deform), `tools/rig/assemble.mjs` re-attaches the KTX2 material + meshopt -> `public/assets/surveyor_hero/surveyor_rigged.glb` (faces +Z, 1.8 m). The old grey strip is gone.
- Code: `src/player/locomotion.js` (layered mixer: shared-phase locomotion, jump states, aim-offset upper body, fire/reload one-shots, foot-ground offset), `src/player/surveyorRig.js` (loader, grip socket derived from the aim pose, FP keeps the weapon drawn); `surveyor.js` prefers the rigged GLB and falls back to the legacy rig. player.js passes `groundAt`, fires/reloads on combat events.
- Demo: accelerated movement, jump, crouch, sprint, aim-strafe, turn in place; spring-arm camera with terrain collision, aim shoulder/zoom/FOV, Q swaps shoulder, R reload, LMB fire. Capture options: `?cyaw&cpitch&cdist&byaw&fp=1&wpn=0|1|2&aimcam=1&pose=speed:..,fwd:..,right:..,aim:1,armed:1,crouch:..,pitch:..,air:1,ph:..,fire:1,reload:1&clip=<UAL clip>&ct=0..1`.

### Showcase world look (src/demo)
- `ground.js` (micro-relief, sculpts, paths, contact discs, 160 m toroidal field texture), `grass.js` (instanced grass/pebbles/stones/twigs, tier-scaled), `dressing.js` (layout), `lighting.js` (4 cascades, depth SSAO on high/ultra, asset fill/rim).
- URL: `?cam=g1|g2|g3` ground cameras, `?probe` field/placement logging, `?noao` disables SSAO, `?debug` shows cover counts.

## FPS micro v1 (src/fps)
- Files: `config.js` (single entry `active` + per-weapon profile: GLB path, node map, ammo kind), `fps.js` (fire, hitscan, reload, day loop, director, capture), `fx.js` (flash, bolts, sparks, scorch, chips, puffs, Saint shatter), `hud.js` (field-book HUD + play/pause/dead/end overlays), `sound.js` (WebAudio, honours `?mute`). demo.js hooks: `initFps` after creatures, `fps.update(dt)` after `applyShake`, fire/reload keys, `window.__fpsPaused` zeroes dt, `?tp` keeps third person, `?nogame` disables. creatures.js got a `gameMode` switch (no hp refill, no auto spawns).
- Weapon: Arcflare Pistol (energy cell, 8 pips, reload 1.8 s) is loaded from `public/assets/weapons/arcflare_fp.glb` (+ optional `.json` node map) when it exists; otherwise the brass revolver is the fallback (cylinder/hammer/trigger/loading_gate nodes if present, else whole-gun motion). Nodes animated if present: trigger, muzzle_core, charm (pendulum), cell, emissive_strips.
- Shooting: hitscan vs monster hit spheres (head = eye sphere, x2), ground march; Saint: 4 body pts / 2 head hits shatter (Voronoi-partitioned shell chunks, tumble, settle, shrink); Noonwife: stagger/repel 2 s, never dies, touch 60; Saint grab 40. Optional enemies (`src/fps/enemies`) are picked up via import.meta.glob.
- Loop: 480 s dawn 05:00 -> dusk 19:30, saints ramp with sunweight (spawned behind the player), Noonwife window 11.4-12.9, King spawns at 18.6, end card at dusk, hp regen in shade, Retry reloads.
- Capture: `node scripts/shot.mjs --views none --t 11.6 --extra "fpscap=hip|ads|flash|reload|chip|shat1|shat2|nw|hurt|end|dead[&energytest]"` (simulated at fixed steps then frozen). `energytest` forces the energy profile on the revolver mesh.
- Rough: Saint chunks are triangle-partitioned (not cut), open shells with a grey back-face; viewmodel shares the world camera FOV (no separate 55 deg pass); props do not block bullets; arcflare node names/pose unverified until the GLB exists; audio unheard (synth only); no real playthrough with pointer lock was tested.

## FPS polish (agy)
- `src/fps/config.js`: kept `active: 'arcflare'`; tuned `whitePanel.tint` to `[0.74, 0.71, 0.70]`, `arcflare.pose.hipRot` to `[-0.04, 0.08, -0.03]`, `kickP` to `-0.06`, and documented tunable camera-space `offset` / `adsOffset`.
- `src/fps/fps.js`: awaited both `enReady`, `arcReady`, and `EN.ready` before `capture0` so `?fpsdbg`/`?fpscap` captures never race GLB loads; applied `offset`/`adsOffset` in camera space; fixed upward recoil pitch (`-S.kickP * 0.9`) and reload lift (`0.15`); added non-emissive solid light-grey material tint fallback alongside `arcflare_body`; expanded `charm` pendulum acceleration to include player strafe, mouse-look angular acceleration, and fire kick impulse; removed per-frame allocations in `muzzleWorld`/`hitscan`; wired `EN` sound effects and `reset()`; scaled hurt vignette strength by damage; added `?fpsdbg=<state>` (`hip`, `ads`, `reload`, `flash`, `hurt`, `endcard`, `saintshatter`, `maskshatter`).
- `src/fps/fx.js`: fixed additive `fm`/`fcore` muzzle-flash blending in the HDR viewmodel render target (`CustomBlending` with zero alpha write) to avoid sky darkening; removed unused `ringTex` and per-frame matrix/quaternion/vector allocations in `update`/`bolt`/`scorch`; added position-keyed watertight rock jitter to `chunkGeo`, set `shatter` to 14–20 closed convex stone chunks sized from statue bounds, and changed sink + opacity fade to start after `4.0 s`.
- `src/fps/hud.js`: set `#fpsEnd` dusk overlay background to `rgba(10,8,6,0.72)` with centered field-book card, `Dusk` title, lines, `Play again` button, and `format('truetype')` on `public/fonts` `@font-face` rules.
- `src/demo/demo.js`: wired `?fpsdbg=<state>` alongside `?fpscap` to trigger `fps.capture(...)` and freeze the scene into the requested verification state.
- `src/fps/enemies/masks.js`: switched eye-void discs and backface shells to unlit pitch-black `MeshBasicMaterial` (`0x020202`), tightened eye-void disc sizing/placement behind the eye band, shared `eyeDiscGeo`, exposed `ready` promise, moved `crackMesh` to `visualRoot`, aligned `eyeHitbox` Z with GLB bounds, and wired GLB opacity/hit-flash support.
- `src/fps/enemies/index.js`: exposed `ready: masks.ready` on the `createEnemies` API.
- `src/fps/enemies/moths.js`: reused `_flock` array in `pickDivers` and removed duplicate per-moth `groundHeight` query in `update`.
- Debug URL param: `?fpsdbg=<state>` (states: `hip`, `ads`, `reload`, `flash`, `hurt`, `endcard`, `saintshatter`, `maskshatter`) auto-starts, simulates the target state at fixed steps, and freezes the scene for screenshot verification.

## FPS pose (agy)
- `src/fps/config.js`: tuned `whitePanel.tint` to `[0.86, 0.83, 0.81]`, `arcflare.cellTravel` to `0.045`, `pose.hip` to `[0.275, -0.270, -0.74]`, `pose.hipRot` to `[-0.065, 0.35, -0.11]` (~17% screen width, left cat emblem and slide top clear, muzzle aimed toward crosshair, grip extending to the bottom-right edge, charm hanging visible), and `pose.ads` to `[0.0, -0.128, -0.62]` (lower and further away, front/rear sight tops aligned with screen centre).
- `src/fps/fps.js`: fixed viewmodel `DirectionalLight` targets (`vmSun.target`, `vmMoon.target`, `vmKey.target`, `vmFill.target`, `vmRim.target` added to `vmScene` and positioned at `camera.position`) and added a camera-space upper-left-front key (`vmKey`), warm fill (`vmFill`), and cool rim (`vmRim`) for soft bevel shading; updated Arcflare reload pose to tilt ~25° muzzle up and inward inside the lower-right quadrant with a dip pulse and cloned `N.cell` materials so the spent cell drops a short distance out of the grip and fades out before the fresh cell slides in; verified with `shot.mjs` (`hip`, `ads`, `reload`, `flash`, `hip_dusk`) and `npm run build`.

## FPS reload fix (agy)
- Root cause: in `reload` (`~2.98 s` elapsed), a Noon Moth finished its dive at `contactRadius` (`0.72 m`), dealing contact damage (`#fpsDir` red wedge) and calling `killMoth(m, m.vel.normalize())`, which launched two 4-vertex flat pale-yellow `wingGeo` quads (`src/fps/enemies/fx.js`) directly toward the camera lens (`~0.15-0.25 m` away, filling the upper-left quadrant).
- Fix: replaced the 4-vertex `wingGeo` quad in `src/fps/enemies/fx.js` with a multi-segment scalloped wing silhouette and added `awayFromCamera` outward/downward shard scatter; updated `src/fps/enemies/moths.js` contact kill to scatter away from `pPos`; gated `playerProxy.alive` and `damagePlayer` in `src/fps/fps.js` via `S.capEnemies` so non-enemy `capture0` states (`hip`, `ads`, `flash`, `reload`, etc.) are not dive-bombed while keeping background enemies visible.
- Verified: `shot.mjs` `fps5` (`reload`, `hip`, `flash` at `--t 12`) shows a clean `reload_free_t12.png` (cell drop/fade, dimmed strips, smoke preserved) with `hip` and `flash` unchanged, and `npm run build` succeeds.

## FPS refine (agy)
- `src/fps/hud.js`: added `#fpsVital` bottom-left flex layout pairing `#fpsHp` with a 56 px circular `#fpsTonic` medallion (inline SVG amber glass vial, `Q` key hint, clockwise `conic-gradient` cooldown sweep + Courier countdown, dimmed cooling state, steady golden ready glow, muted full-vigour state, and golden ring pulse on ready); added `heal()` golden edge vignette (`#fpsHealVig`), 26 rising golden motes (`#fpsMotes`), and golden bar highlight; added smooth exponential HP lerp (`dispHp`) and `<30%` lub-dub heartbeat pulse on `#fpsHp` + faint pulsing edge darkening (`#fpsLowVig`); replaced `#fpsDot` with `#fpsCross` (dot + thin ring with fire bloom `fire()`, hidden in ADS, keeping `#fpsHit`); added noon-brightening inline SVG sun glyph and Noonwife-active pulse to `#fpsSun`.
- `src/fps/fps.js`: removed tonic cooldown/heal toasts (keeping `'Vigour already full'`), wired `hud.heal()`, `snd.tonic()`, `hud.fire()`, `hud.setTonic()`, and Noonwife active flag into `hud.setSun()`; removed `hud.toast('Shattered', 1.4)` on Saint shatter while keeping dust/chunks; added subtle viewmodel idle breathing, speed/sprint-synced bob, and grounded landing dip (`landY`/`landV`) on top of `vmHolder` without modifying `config.js` pose numbers; added `?fpsdbg=tonic` and `?fpsdbg=lowhp` capture states and made `saintshatter` reliably reach `shatterPoints`.
- `src/fps/sound.js`: added soft WebAudio `tonic()` chime respecting `?mute`.
- Verified: 3 rounds of `shot.mjs` (`hip`, `tonic`, `lowhp`, `flash`, `saintshatter`, `hurt` at `--t 12`), `npm run build`, and `node src/fps/enemies/enemies.test.mjs`.

## FPS quest v2 (src/fps/quest*.js, cover.js)

Stages: journal -> gnomon -> cache -> cipher -> noon -> sign -> ridge -> dusk -> end. E interacts; A/D turn the cipher ring. Death returns to the last checkpoint; no page reload. After `end` come night, free days and summaries (see the base-game section).

- `quest-core.js` pure logic (stage machine, per-stage clock, cache from the real sun shadow, cipher, shade spot). `quest.js` director. `quest-ui.js` HUD and pages. `quest-audio.js` wiring to src/audio. `cover.js` per-prop BVH: blocks shots, decides shade. `quest-sim.js` scripted playthrough and captures.
- Quest is off in `?shot/view/cam/bx/fpscap/fpsdbg` URLs. The cheat keys (digits, F, T, H, brackets) need `?dev`; `?debug` is only the fps read-out.
- The quest overrides monster tuning at runtime (NOONWIFE, SAINT, KING holdByTier) and patches `env.exposureAt` so quest shade protects the player.
- URL: `?testtonic` unlimited tonic; `?fpsdbg=questrun&part=1|2|3` (walkthrough, noon to end card, death/checkpoint/new game; parts 4-6 below); `?fpsdbg=q_boot|q_journal|q_read|q_gnomon|q_stone|q_cache|q_cairn|q_cipher|q_cipher_solved|q_noon_dread|q_noon_hunt|q_noon_shade|q_skull|q_sign|q_saint|q_ridge|q_dusk|q_end|q_dead`.
- Tests: `node src/fps/quest.test.mjs`.
- Also: `?fpsdbg=q_straw|q_cover` (enemy distances and readability; shots stopped by a tree and the monolith), `?perf` (frame-time and CPU phases, see the header of `src/fps/perf.js`), `?vmfull` (old full-screen gun pass, for pixel comparison).
- `initFps` accepts optional `occluders: [{x, z, y, r, h, kind:'tree'|'rock', crownR?, crownY?}]` (y = base, crownY = crown centre, both world space): cylinders stop shots and shade, crowns only shade.

## FPS base game: title, saves, days, survey (src/fps)
- `chapters.js` is the list of stages and days (hour, clock, Saint count, small-enemy sun, goal line, the event that moves on). Adding a chapter: add an entry to `STORY` (order is the story order) or `LATER` (needs `next`), and emit its `on` event from `quest.js`. `dayRules(day)` holds the capped per-day scaling.
- `quest.js` runs the chapters; `quest-core.js` stays pure. `survey.js`: 8 landmarks (hold E), 10 hidden caches with the Rules of the Light, rewards at 25/50/75/100%.
- `save.js`: versioned `localStorage` (`noontide.fps.save`, `noontide.fps.settings`); anything unreadable counts as no save. Capture and perf runs do not save.
- `title.js`: title screen and the settings form shared with pause.
- Hollow Saints now follow GDD 7.2: they move while the player is lit and freeze in shade (`src/monsters/hollowSaint.js`).
- Verification: `node src/fps/quest.test.mjs`; `?fpsdbg=questrun&part=1..6` (`&mortal` adds a simple fighting bot that can die); `?fpsdbg=q_title|q_settings|q_book|q_night|q_sleep|q_day2|q_survey|q_spot|q_rule|q_summary|q_pause|q_scorch`.

