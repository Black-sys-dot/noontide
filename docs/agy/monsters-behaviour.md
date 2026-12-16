# monsters-behaviour

Daylight-dread monster state machines, procedural motion, and vertex-shader deformation supporting both current static single-mesh GLBs (`noonwife`, `hollow_saint`, `king_in_yellow`, `glarekin`) and future rigged/animated GLBs via optional skeleton/`AnimationMixer` hooks, with zero per-frame allocations.

## Files changed
- `src/core/events.js` (append-only): added `MONSTER_ATTACK`, `MONSTER_DREAD`, `AUDIO_DISTORT`.
- `src/monsters/events.js`: mirrored `ATTACK`, `DREAD`, `AUDIO_DISTORT`.
- `src/monsters/perception.js`: added zero-allocation `gazeCos`, `isPointOccluded`, and `isSeenByPlayer` (view frustum + terrain heightfield / optional `world.raycast` occlusion check).
- `src/monsters/shaders.js`: updated `patchCloth` (`onBeforeCompile`) to normalize vertex height by local GLB bounds (`uYMin`, `uYSpan`, `uInvScale`), added tattered cloth flutter (`uTatter`) and height-weighted upper-head/veil tracking (`uHeadYaw`, `uHeadTilt`, `uFaceSign`) for static single-mesh GLBs; added `uPulse` and `uJitter` to `makeGlarekinShell`.
- `src/monsters/proc.js`: updated `buildNoonwife`, `buildSaint`, `buildGlarekin`, `buildKing`, and `animateStatic` for glide-without-walking, watched stillness vs. lunge, micro-rotations, skitter jitter, and corona pulse with zero per-frame allocations.
- `src/monsters/models.js`: updated `wrapReal` to apply `patchCloth` to real static `noonwife` and `king_in_yellow` GLB materials, attach an additive corona shell + dark core + sprite overlay when static `glarekin` GLBs lack `shell`/`core` sub-meshes, and expose optional `hasSkeleton`, `mixer`, `actions`, and `play()` hooks.
- `src/monsters/noonwife.js`: added watched stillness (`still`) vs. unseen fast lurch (`lurching`, `'lurch'` sound cue) during `hunt`, smooth head/veil tracking (`headYaw`/`headTilt`), telegraphed scythe-sweep lunge state machine (`attack` windup/lunge hitbox window -> `recover`), and pooled `wheatDisturbers` trail slots.
- `src/monsters/hollowSaint.js`: implemented weeping-angel freeze (`frozenReason`: `'seen'` inside camera frustum & unoccluded, plus `'shade'`, `'lantern'`, `'bubble'`, `'sun'`), unseen advance with `'grind'` cue and quantized micro-rotations, and windup/strike/recover grab `attack` state.
- `src/monsters/king.js`: added `ridgePos` distant ridge spawning, vanish-on-approach (`< 22 m`, `reason: 'approached'`), rare unseen shifts, and proximity `MONSTER_DREAD` / `AUDIO_DISTORT` events (`< 95 m`, cleared on vanish/dispose).
- `src/monsters/glarekin.js`: refactored state machine (`idle`, `stalk`, `approach`, `attack` windup/pounce, `recover`, `flee_shade`, `dissolve`), skitter weave/jitter, corona pulse flare, and in-place director compaction.
- `src/monsters/monsters.js`: updates `fc.frustum` once per frame in `buildFc()` and reuses `_raySpheres` in `raycast()`.
- `src/monsters/test/monsters.test.mjs`: unit tests for all state machines, frozen-when-seen & occlusion logic, attack windup/hitbox/recovery timing, proximity dread/distortion events, and static/rigged GLB hooks.
- `src/monsters/test/glsl.check.mjs`: offline GLSL validation for `patchCloth` and `makeGlarekinShell` via `/usr/bin/glslangValidator`.

## How to use
- Module API (`ctx.modules.get('monsters')`) is unchanged (`spawn`, `despawn`, `all`, `byId`, `raycast`, `applyHit`, `damageRule`, `photoQuery`, `photoReveal`, `answerRiddle`, `wheatDisturbers`, `debug`).
- Listen on `bus` for new cues:
  - `EV.MONSTER_ATTACK` (`{ id, kind, phase: 'windup'|'lunge'|'pounce'|'strike'|'recover', damage? }`)
  - `EV.MONSTER_DREAD` (`{ id, kind, distance, intensity, delta }`)
  - `EV.AUDIO_DISTORT` (`{ id, kind, distance, intensity, active }`)
- Run unit tests and shader checks:
  - `node src/monsters/test/monsters.test.mjs`
  - `node src/monsters/test/glsl.check.mjs`
  - `npm run build`

## What is untested
- Live browser rendering / WebGL2 visual inspection of the real KTX2/meshopt static GLBs (`noonwife_lod*.glb`, `hollow_saint_lod*.glb`, `king_in_yellow_lod*.glb`, `glarekin_lod*.glb`) with `onBeforeCompile` cloth/head shaders and glare shell overlays.
- End-to-end integration against live `player`, `world`, `render`, and `audio` modules in a running browser session (no browser or dev server was started).
- Real rigged monster GLBs with authored skeletal `AnimationClip`s (tested only with a minimal mock `SkinnedMesh` + `AnimationClip` in Node).
