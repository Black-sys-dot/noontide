# player2 — First-person viewmodel, crouch eye height, texture swap check

## Changes
- **Removed FP arms/hand mesh & FP left-arm IK**:
  - `src/player/surveyorRig.js`: Removed `buildArms()` (`fp_arms` SkinnedMesh) and `armsMesh`. Updated `setVisibility('shadow')` so all character/socket meshes set `colorWrite = false` and `depthWrite = false` in first person (matching `src/player/surveyor.js`). Passed `fp: curVis === 'shadow'` into `loco.update`.
  - `src/player/locomotion.js`: Gated `supportIK(dt, a)` behind `!a.fp` so left-arm IK never runs in first person.
- **Weapon-only FPS viewmodel (`src/demo/demo.js`, player/camera section)**:
  - Added a camera-synced `viewmodel` group (`vm` / `vmHolder`) and loaded separate cloned-material (`inPlace: false`) instances (`vmWeapons`) for `brass_revolver` and `rune_carbine` so `sv.setVisibility('shadow')` does not share materials or turn off `colorWrite` on the viewmodel.
  - Configured classic lower-right angled hipfire poses (`VM_POSE.revolver` and `VM_POSE.carbine`), idle breathing sway, mouse look-lag spring sway, `P.phase` walk bob, LMB recoil kick, and ADS centering (`C.aimT`) when RMB is held.
  - Lowered `camera.near` to `0.05` to avoid near-plane clipping on the viewmodel, removed the legacy FP camera offset hack (`-0.1 - 0.06 * aimT`, `-0.2` back), and fixed the `frame()` FOV override so it only applies when `C.free` is active (allowing ADS FOV zoom).
  - Updated `POSE` capture handling so `P.crouch`, `P.phase`, and `aiming` reflect `POSE` query parameters, and synced TP/FP weapon visibility via `syncWeapons()` / `setFirstPerson()`.
- **Moderate crouch eye height (`CROUCH_DEPTH = 0.5`)**:
  - `src/player/cameraRig.js`: Set `CAM.crouchEye = THREE.MathUtils.lerp(1.62, 1.05, CROUCH_DEPTH)` (`1.335` m instead of `1.05` m).
  - `src/player/player.js`: Updated `eyePos()` to interpolate between `CAM.eye` and `CAM.crouchEye`.
  - `src/player/movement.js`: Updated `MOVE.crouchHeight` to `THREE.MathUtils.lerp(PLAYER.height, 1.15, CROUCH_DEPTH)` (`1.45` m) so the physics capsule stays above `CAM.crouchEye`.
  - `src/demo/demo.js`: Updated `stepCamera()` eye height to `THREE.MathUtils.lerp(CAM.eye, CAM.crouchEye, P.crouch)` for both third-person and first-person cameras.
- **Texture verification script (`tools/rig/swap_textures.mjs`)**:
  - Note: `@gltf-transform/core` and `@gltf-transform/extensions` are not present in `node_modules` (only `three`, `postprocessing`, and `vite` are installed). Implemented `tools/rig/swap_textures.mjs` using Node `fs`/`crypto` and `three/examples/jsm/libs/meshopt_decoder.module.js` to decode `EXT_meshopt_compression` `TEXCOORD_0` attributes and compare vertex counts, UV samples, and image hashes between `public/assets/surveyor_hero/surveyor_hero_lod0.glb` and `public/assets/surveyor_hero/surveyor_rigged.glb`.
  - Because vertex counts (`26224` vs `26368`) and indexed UV samples diverge after index 10, the script leaves `public/assets/surveyor_hero/surveyor_rigged.glb` untouched and prints the comparison report.

## Captures (`scripts/shot.mjs`, `--q high --t 10.5`)
- `fpRev`: `/tmp/claude-1003/s/444627632785/scratchpad/player2/fpRev_free_t10.5.png`
- `fpCarb`: `/tmp/claude-1003/s/444627632785/scratchpad/player2/fpCarb_free_t10.5.png`
- `fpAds` (revolver): `/tmp/claude-1003/s/444627632785/scratchpad/player2/fpAds_free_t10.5.png`
- `fpAdsCarb` (carbine): `/tmp/claude-1003/s/444627632785/scratchpad/player2/fpAdsCarb_free_t10.5.png`
- `crouch_tp`: `/tmp/claude-1003/s/444627632785/scratchpad/player2/crouch_tp_free_t10.5.png`
- `crouch_fp`: `/tmp/claude-1003/s/444627632785/scratchpad/player2/crouch_fp_free_t10.5.png`
- `idle_front`: `/tmp/claude-1003/s/444627632785/scratchpad/player2/idle_front_free_t10.5.png`
- `strafeR`: `/tmp/claude-1003/s/444627632785/scratchpad/player2/strafeR_free_t10.5.png`

## Verdict per item
1. **First-person weapon-only viewmodel — PASS**: `fp_arms` mesh and FP `supportIK` are removed. Both revolver (`fpRev`) and carbine (`fpCarb`) render cleanly in the lower-right FPS position with no missing hands, blobby gloves, or ribbon artefacts; ADS (`fpAds`, `fpAdsCarb`) centers cleanly with FOV zoom. Idle sway, look lag, and walk bob are wired by code inspection (`stepCamera`, `vmS`); animated motion over time is not shown in single-frame captures.
2. **Moderate crouch eye height — PASS**: Both `CameraRig` / `player.js` and `demo.js` now drop eye height from `1.62` m to `1.335` m (`CROUCH_DEPTH = 0.5`), verified visually in `crouch_tp` (camera aligned with the crouched shoulder) and `crouch_fp` (moderate downward camera shift relative to `fpRev` against the skull cairn and ridge monolith).
3. **Surveyor texture swap — NO SWAP (verification gate triggered)**: `surveyor_hero_lod0.glb` has `26,224` vertices while `surveyor_rigged.glb` has `26,368` vertices (+144 vertices split during Blender glTF export), so vertex counts and indexed UV samples do not match; per the safety rule, `surveyor_rigged.glb` was left untouched and the mismatch is reported by `tools/rig/swap_textures.mjs`. Note: `surveyor_rigged.glb` already contains `albedo_delit`, `bake_normal`, and `orm` (with `orm` identical by SHA-256 `fcdd0c23cefdafcc`, `bake_normal` differing by 9 bytes, and `albedo_delit` differing by 6,793 bytes from `lod0`), and all `40,000 / 40,000` triangle UV triplets match when compared as a sorted multiset. Also note `@gltf-transform/core` is not installed in `node_modules`.
4. **Strafe coat flare — SKIPPED**: As visible in `strafeR`, a mild coat flare remains on the trailing hem during lateral strafe. Skipped weight edits and re-exporting because `tools/rig/assemble.mjs` requires `@gltf-transform/*` and `meshoptimizer` (not installed in `node_modules`) and `ual.glb` / `surv_geo.glb` source inputs are not present in the workspace.

## Build & checks
- `npm run build`: PASS
- `node tools/rig/swap_textures.mjs`: ran and reported vertex/UV mismatch with no GLB modification.
