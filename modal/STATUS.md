# Modal asset factory status (2026-12-14, end of test session)

## State
Pipeline works end to end. Tested on surveyor_hero (rigged humanoid) and chalk_boulder (rock). A FULL-MANIFEST batch
(`start --all --cap 12`, run id run_20261214_193508, 34 assets) was launched DETACHED in the cloud (pipeline_batch, 4 h timeout,
per-asset Volume commits, ledger-based cap). It keeps running without the laptop. Concept images for 15+ assets were done at the time of writing.
Procedural sky HDRs (dawn/noon/dusk/night) are done: public/assets/sky/sky_*.hdr + .png.
Texture/decal/sky-image assets (tex_*, decal_*, sky_*) are handled inside the same batch (concept + texture_post tiling).

## Commands
- Progress (free):      `.venv/bin/python modal/run.py status`            (add `--run run_20261214_193508`)
- Pull finished assets: `.venv/bin/python modal/run.py sync`              -> public/assets/<id>/ (GLB lod0-2, preview*.png, meta.json, concept.png); re-runnable; refreshes SPEND.md
- Spend:                `.venv/bin/python modal/run.py spend`
- Kill switch:          `.venv/bin/python modal/run.py stop`              (then `run.py deploy` before the next start)
- Re-run only finish (CPU, ~$0.005/asset) after changing cleanup/materials/facing:
  `.venv/bin/python modal/run.py start --ids <id,...> --stages finish --force-stage finish --cap 12 [--overrides modal/overrides.json]`
  overrides.json format: {"<id>": {"yaw_deg": 180, "up_axis": "Y", "pivot": "feet"}}
- Re-roll a concept: edit concept_prompt in assets/manifest.json, then `start --ids X --stages concept,matte --force-stage concept ...`, `fetch-concepts --ids X`, look, `pick X=k`, then mesh,finish with `--force-stage mesh --force-stage finish`.
- Full batch (already launched): `.venv/bin/python modal/run.py start --all --cap 12`
- Modal token expires ~23h after 2026-12-14 12:00 (`modal token new`). Hunyuan3D license excludes EU/UK/South Korea.

## Fixes made this session
- mesh image: builds with clang + Python 3.11 + pymeshlab 2023.12.post3 (first try). Added open3d==0.18.0 (needs plotly etc.; installed with numpy pinned 1.24.4). Added torchvision.transforms.functional_tensor shim (nt/mesh.py `_shim_tv`). import_check now returns a dict with traceback instead of raising.
- blender/gltf-transform/KTX image built first try.
- run.py: Volume dir detection (`isdir`) was broken (sync downloaded nothing); `stop` now passes -y (previously aborted silently in non-interactive shells).
- finish: facing fix is systematic: Hunyuan front lands on +Z after OBJ import, so DEFAULT_YAW_DEG=180 in nt/finish.py (override per asset with overrides.json). Roughness/metallic clamp in pack_mr (rock/landmark/bone 0.85-0.95; character/monster 0.7-0.95; metallic 0 except weapon/prop; others roughness >=0.6).
- cleanup.py: actions cleared per LOD (no more idle.001 duplicates).
- Manifest: "cyan-teal shadow tones" replaced everywhere (it produced teal skin) with "cool shadow tones only in the ambient light, natural human skin and flesh colours". surveyor_hero concept_prompt additionally has scarf/tanned skin/gloves. Backup of the original manifest: modal/_work/manifest.backup.json.

## Measured cost (estimates from billed seconds; authoritative = `modal billing report --for today`)
| asset | concept (4 variants) | matte | mesh (shape+PaintPBR) | finish | total |
|---|---|---|---|---|---|
| surveyor_hero | $0.072 (two rounds: 0.04+0.03) | $0.017 | $0.105 | $0.004 | ~$0.20 |
| chalk_boulder | $0.018 | $0.006 | $0.116 | $0.004 | ~$0.14 |
Timings (L40S): concept ~15 s/asset-variant set after ~40 s model load; Hunyuan shape ~29 s, PaintPBR ~56-71 s per asset (+model load); finish (Blender+gltf-transform+previews, 8 CPU) ~35 s.
Expect roughly $0.15-0.25 per 3D asset; full manifest estimate $5-8. Account spend at the time of writing ~ $1 of ~$22.

## Quality verdict
- surveyor_hero: good. Clean silhouette, readable coat/hat/satchel/scarf/goggles/theodolite+map roll, painterly texture holds up in 2048 KTX2. Hands are crude gloves; face covered (intentional). Facing verified after 180 deg yaw (view0 = front). 30k/12k/4k tris, 1.34 MB / 0.55 MB / 0.25 MB.
- chalk_boulder: acceptable as a scatter prop but the texture is patchy blue/cream (cool ambient shadows baked from the old prompt) and a bit smooth/blobby; material is matte after the clamp. Re-roll with the new prompt for a whiter chalk look if it matters. Scale OK (1.5 m).
- Not yet judged: the 30+ other assets (previews are in public/assets/<id>/preview.png after sync).

## Rigging outcome
Automatic humanoid rig works: 17-bone skeleton, Blender automatic weights succeeded on all 3 LODs (rig_unweighted ratio under threshold), exported as skinned GLB with only two procedural clips: idle and walk (12 requested in the manifest: run/crouch/jump/aim/fire/reload/hurt/death are NOT generated). Walk preview (rig_check_walk.png) is plausible but coat tails deform roughly; treat as placeholder animation; final animation should be done in-engine/Mixamo-style retarget onto this skeleton. Monsters with rig_type != humanoid are NOT rigged (make_rig returns None); they ship as static meshes.
bbox_m in meta.json is stale (pre-normalise); real height is scaled to real_world_height_m.

## Format reminder for the engine
GLB with EXT_meshopt_compression + KHR_texture_basisu (KTX2): load with MeshoptDecoder + KTX2Loader (three.js). +Y up, front faces -Z, meters, origin at feet.

## Full batch notes (run_20261214_193508)
- Order inside the batch: concept for all 3D assets -> texture/decal/sky assets finish -> matte -> mesh (chunks of 5, L40S) -> finish for ALL meshed assets at the end. So 3D GLBs only appear on the Volume after the whole mesh phase (estimate 1 to 1.5 h from 14:05 UTC start). Tiling textures (tex_*), decal and sky_* are already done and synced.
- Run the `sync` command above when `status` shows state=complete (or finish=done per asset). Look at public/assets/<id>/preview.png (view0 must be the FRONT). If any asset faces backwards, the default 180 deg yaw is wrong for it: re-run finish for that id with modal/overrides.json {"id":{"yaw_deg":0}} (CPU, ~$0.005).
- The DEFAULT_YAW_DEG=180 default was verified on surveyor_hero only via an explicit override; the default path itself is unverified on a fresh asset (one intermediate preview looked back-facing, probably a stale read; check the first synced assets).
- Procedural sky HDRs are in public/assets/sky/ (sky_dawn|noon|dusk|night .hdr/.png).
- Bounded by --cap 12 (ledger-based) and the 4 h orchestrator timeout; kill with `run.py stop`.

## 2026-12-15 pass (asset pipeline agent)
- Finish stage (normal + AO bake from Hunyuan shape.obj, 2048 UASTC heroes) re-run for all 3D ids except the 3 bad ones; all synced.
- New: nt/delight.py (albedo de-lighting, optional per-asset `overrides.json` key `delight`, see modal/overrides_surveyor.json); used for surveyor_hero. Textures only, mesh unchanged.
- New category `billboard` (steppe_wildflowers, wheat_clump): concept+matte -> `textures.card_post` -> 2x2 RGBA atlas `<id>_atlas_2048.png/_1024.png` + meta.json cells (no mesh). Old GLBs of these two are stale failures (left in place, do not use).
- `decal_*` / `sky_*` ids always take the plain (untiled) path in orchestrate regardless of category. decal_sun_giant_hillfigure: single figure, `decal_sun_giant_hillfigure.png` + `_mask.png` (mask cleaned of grass speckle locally).
- Rig-ready monsters (neutral A-pose, empty hands): noonwife_rig, hollow_saint_rig, king_in_yellow_rig; props noonwife_scythe, king_in_yellow_staff. needs_rig=false.
- Root cause of fused humans in props: style_suffix said "natural human skin and flesh colours". Re-rolled prompts without it (fallen_birch_log, shade_grenade).
- Caution: do not start mesh before the matte of the same ids is reported done (stale rgba is used otherwise).

## 2026-12-15 MODULAR SURVEYOR rebuild (surveyor rebuild agent) - running log
- Plan: body `surveyor_hero_rig` (coat only, wide A-pose, no hat/goggles/satchel/tube) + rigid props `surveyor_hat`, `surveyor_satchel`, `surveyor_map_tube` (manifest entries added; backup modal/_work/manifest.backup4.json). Local Blender rig -> tools/rig/out/, final public/assets/surveyor_hero/surveyor_rigged.glb. Budget $2.50 total on top of ledger $3.02 (cap 5.4).
- run_20261215_103746: first (obsolete prompt, with hat/bag) concept only, ignore.
- Next run: concept+matte forced for all 4 ids (detached). Then: `run.py status`, `fetch-concepts --ids ...`, look, `pick id=k`, then `start --ids ... --stages mesh,finish --force-stage mesh --force-stage finish --overrides modal/overrides_surveyor.json` (add delight entries for new ids), then `run.py sync --ids ...`.

## 2026-12-15 SURVEYOR RIG agent (modular rig) - running log
- Installed devDeps @gltf-transform/{core,extensions,functions} + meshoptimizer. Background poller writes status to /tmp/claude-1003/s/444627632785/scratchpad/rig2/status.txt (run_20261215_185541).
- Plan: tools/rig/rig_body.py (Blender ARMATURE_AUTO + coat chains) -> tools/rig/out/body_raw.glb -> assemble.mjs -> public/assets/surveyor_hero/surveyor_rigged.glb (old backed up as surveyor_rigged.old.glb). Runtime: src/player/springBones.js + prop attach in surveyorRig.js.
- Next command: `.venv/bin/python modal/run.py status --run run_20261215_185541`, then `run.py sync --ids surveyor_hero_rig,surveyor_hat,surveyor_satchel,surveyor_map_tube`.
- 2026-12-15 19:05: modal run complete ($0.255), synced 4 assets. Next: rig_body.py
- 19:30 rig_body.py + prep_geo + assemble produce surveyor_rigged.glb (6 coat chains), springBones.js + props in surveyorRig.js working; capture matrix via rig2/mk.py + scripts/shot.mjs --batch. Next: review captures in rig2/r*/, tune.
- 20:10 rig tuned (stub shin-only, edge-smoothed chain weights; small orange trouser-rim shard remains on kicked-back leg in run/crouch side views). Final captures -> rig2/final, sheets sheet_*.png
- 20:30 DONE: final captures /tmp/claude-1003/s/444627632785/scratchpad/rig2/final + sheet_1..3.png. Known: orange trouser-rim shard on kicked-back leg (run/crouch side), shoulder balloon from rear in aim-strafe, reload frame not distinct. Rebuild: node tools/rig/prep_geo.mjs <lod0> tools/rig/out/body_geo.glb; blender -b -P tools/rig/rig_body.py -- tools/rig/out/ual.glb tools/rig/out/body_geo.glb tools/rig/out/body_raw.glb; node tools/rig/assemble.mjs tools/rig/out/body_raw.glb public/assets/surveyor_hero_rig/surveyor_hero_rig_lod0.glb public/assets/surveyor_hero/surveyor_rigged.glb
- 2026-12-15 SURVEYOR RIG3 (fix pass): backups in tools/rig/out/backup_rig3/ (rig_body.py, body_raw.glb, surveyor_rigged.rig2.glb, springBones.js, surveyorRig.js). (1) Shard: cause = coat-hem verts (z~0.35) carrying shin weights + trouser-stub shells carrying chain/thigh weights. rig_body.py now: floor shells (z<0.06, top<0.45) forced to own-side shin/foot/toe; leg weights stripped from free-coat verts below z 0.6 (ramp to 0.75) and redistributed to the coat chains; stray thigh weights above z 1.0 -> spine_002; small lower-body shells (<1.0 m, <0.3 m tall) get shell-mean weights; `STRETCH=1` env prints a numpy kicked-leg stretched-edge report. (2) springBones defaults: stiffness 34, damping 14, maxAng 0.52 (30 deg), lateral 0.5 (virtual-velocity scale); debug URL flags nocol / nospring. (3) Coat blotches were the baked AO (ORM red), not the albedo: surveyorRig.js patchBody() drops aoMapIntensity to 0.12 and adds a mip-based low-frequency luminance compression on the coat (skin-weight mask, wraps patchStandard's onBeforeCompile via accessors). (4) Gloves: shader recolour to worn dark-brown leather by hand-bone weight mask; hand bones not scaled. Rebuild: STRETCH=1 blender -b -P tools/rig/rig_body.py -- ...; assemble.mjs as above. Captures: scratchpad/rig3/final + sheet_1..3.png.
