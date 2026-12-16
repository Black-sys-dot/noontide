# NOONTIDE Micro v1 — Small Shootable Enemies (`src/fps/enemies`)

Procedural, non-rigged small enemies designed for the first-person micro v1 slice (`src/fps/fps.js`), scaling in population and aggression with `getSunweight()` and retreating at dusk.

## Files

| File | Purpose |
|---|---|
| `src/fps/enemies/index.js` | Coordinator (`createEnemies`), target aggregation, hit dispatch, and `?enemydbg` showcase spawn |
| `src/fps/enemies/config.js` | Centralized tuning constants (`ENEMY_CFG`) and math utilities |
| `src/fps/enemies/fx.js` | Pooled instanced dust, fluttering moth wings, straw/seed scatter, and Voronoi porcelain shatter |
| `src/fps/enemies/moths.js` | Noon Moths (`InstancedMesh` + custom translucent/veined wing shader, boids, dives) |
| `src/fps/enemies/strawlings.js` | Strawlings (procedural straw sheaf + seed eyes + hop/squash-stretch/trail ambushers) |
| `src/fps/enemies/masks.js` | Pallid Masks (optional GLB or procedural porcelain mask + Verlet yellow ribbon + shatter) |
| `src/fps/enemies/enemies.test.mjs` | Node headless verification test with mock dependencies |

---

## Interface

Exported from `src/fps/enemies/index.js`:

```js
const enemies = createEnemies({
  scene,            // THREE.Scene
  camera,           // THREE.Camera
  groundHeight,     // (x, z) => number
  getSunweight,     // () => number in [0, 1]
  getPlayer,        // () => { pos: THREE.Vector3, alive: boolean }
  damagePlayer,     // (amount, sourcePos) => void
  sfx,              // optional { play(name, pos) }
});
```

Returned API:
- `update(dt)`: Advances enemy AI, sun-based spawning/dusk retreat, animations, Verlet ribbon physics, and pooled FX. Clamps `dt` to `(0, 0.1]`.
- `targets()`: Returns `{ object: THREE.Object3D, head: boolean, enemy }[]` for raycast hitscan. Each active enemy exposes unique invisible hitbox mesh(es) so `Raycaster` results map unambiguously per instance. Pallid Masks expose both an eye-area hitbox (`head: true`) and a body hitbox (`head: false`).
- `hit(target, damage, point, dir)`: Applies damage, triggers visual/behavioral reactions (crack decal, recoil spin, brief flee, chaff puff), spawns death FX, and returns `{ killed: boolean }`.
- `reset()`: Despawns all active enemies and clears all pooled particles/shards.
- `count()`: Returns the integer count of currently active enemies across all three types.

---

## Enemy Summary & Tuning Constants (`ENEMY_CFG`)

### 1. Noon Moths (`ENEMY_CFG.moths`)
- **Visuals:** ~18 cm wingspan, fuzzy capsule body + antennae, two separate wing `InstancedMesh` pools driven by a custom `ShaderMaterial` (soft powdery chalk-white, radial grey venation, sun-backlight translucency, sky rim light, exponential fog).
- **Motion:** ~14 Hz wingbeat (`flapHz: 14`) with alternating flap-glide bursts and trailing-edge wing flex. Boids flocking above the grass (`hoverMinH: 1.0`, `hoverMaxH: 3.3`), attracted sunward.
- **Sun Scaling:** `0` below `sun.mothMinW` (`0.14`), scaling up to `20–40` at noon (`minNoonCount: 20`, `maxNoonCount: 40`).
- **Combat:** Every `3.2–5.8 s` (faster near noon), `1–3` moths telegraph (`0.45 s`) and dive at the player's face (`9.5–12.5 m/s`), dealing `5` damage on contact (`contactRadius: 0.72`) and dying. `1` hit (`hp: 20`) kills into pale dust motes and two fluttering wing pieces.

### 2. Strawlings (`ENEMY_CFG.strawlings`)
- **Visuals:** ~45 cm tall procedural bundle of 34 tapered straw strands with wheat seed heads and vertex-colored roots/tips matching the steppe, plus two dark seed eyes that appear only when awake.
- **Motion:** Dormant clumps sway gently in the wind. Within `10.5–13.5 m` (scaling with sunweight), they rattle (`twitchDur: 0.36`), pop open their seed eyes, crouch with a twitchy turn, and hop (`hopVy: 4.1`, `hopSpeedBase: 5.4` + `1.8 * W`) with squash-and-stretch, vertex-bent trailing strands, and a landing dust puff.
- **Sun Scaling:** `4–8` active (`strawMinW: 0.12`), retreating into the ground at dusk.
- **Combat:** `10` contact damage followed by a knockback hop away (`knockbackVy: 3.6`, `knockbackSpeed: 5.8`). `2` hits (`hp: 50` at 25 dmg/hit) kill into an explosion of scattered straw strands and dark seeds.

### 3. Pallid Masks (`ENEMY_CFG.masks`)
- **Visuals:** Checks `/assets/pallid_mask/pallid_mask_lod0.glb` via `HEAD` fetch at load time; if absent, uses a procedural displaced porcelain mask shell (`height: 0.45 m`) with cut-out almond eye holes, dark recessed eye liner, glazed white `MeshStandardMaterial`, and a 10-node Verlet trailing saffron-yellow ribbon.
- **Motion:** Floats at head height (`hoverHeight: 1.56 m`) with slow bobbing (`bobAmp: 0.09`, `bobFreq: 1.55`) while continuously facing the player. Drifts closer (`2.5–3.6 m/s`), pauses (`0.42–0.75 s`) with head cant telegraph, and lunges fast (`lungeSpeed: 15.5 m/s`).
- **Sun Scaling:** `2–5` present from late morning (`maskMinW: 0.32`), retreating and fading out below `maskRetreatW: 0.18`.
- **Combat:** `15` damage on lunge contact (`contactRadius: 0.95`). `3` body hits (`hp: 75`) or `1` eye-area headshot (`headDamageMul: 3`) kill. Non-lethal hits reveal hairline cracks, flash, trigger a rapid recoil spin, and make the mask flee briefly (`fleeDur: 1.35 s`). Death shatters the mask into `8–14` Voronoi-partitioned porcelain shards that tumble, bounce, and fade.

---

## Testing & Debug

- **Unit/Integration Test (Node):**
  ```bash
  node src/fps/enemies/enemies.test.mjs
  ```
  Verifies dawn/noon/dusk sunweight scaling, `targets()` shape + `head` flag + `THREE.Raycaster` intersection, hit reactions and exact kill counts (1-hit moth, 2-hit strawling, 3-body / 1-headshot mask), and `reset()`.
- **Build Check:**
  ```bash
  npm run build
  ```
- **Visual Showcase Query Param:** Append `?enemydbg` in the browser (`demo.html?enemydbg`) to spawn a showcase group (5 Noon Moths, 1 Strawling, 1 Pallid Mask) directly in front of the camera regardless of time of day.
