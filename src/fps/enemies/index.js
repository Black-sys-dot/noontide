import * as THREE from 'three';
import { createEnemyFx } from './fx.js';
import { createNoonMoths } from './moths.js';
import { createStrawlings } from './strawlings.js';
import { createPallidMasks } from './masks.js';

/**
 * Creates the micro v1 small shootable enemy system:
 *   1. Noon Moths (InstancedMesh boids swarm, 14 Hz flap-glide, sun-driven dives)
 *   2. Strawlings (dormant wheat-bundle ambushers that twitch, pop up, and hop)
 *   3. Pallid Masks (floating porcelain stalkers with Verlet yellow ribbon, lunge, flee, shatter)
 *
 * Interface:
 *   createEnemies({ scene, camera, groundHeight, getSunweight, getPlayer, damagePlayer, sfx })
 *   -> { update(dt), targets(), hit(target, damage, point, dir), reset(), count() }
 */
export function createEnemies({
  scene,
  camera,
  groundHeight,
  getSunweight,
  getPlayer,
  damagePlayer,
  sfx,
}) {
  if (!scene || !groundHeight || !getSunweight || !getPlayer) {
    throw new Error('createEnemies: missing required dependency');
  }

  const safeGround = (x, z) => {
    const y = groundHeight(x, z);
    return Number.isFinite(y) ? y : 0;
  };
  const safeSfx = sfx || { play: () => {} };
  const safeDamage = damagePlayer || (() => {});

  const fx = createEnemyFx({ scene, groundHeight: safeGround });
  const deps = {
    scene,
    camera,
    groundHeight: safeGround,
    getSunweight,
    getPlayer,
    damagePlayer: safeDamage,
    sfx: safeSfx,
    fx,
  };

  const moths = createNoonMoths(deps);
  const strawlings = createStrawlings(deps);
  const masks = createPallidMasks(deps);

  const byKind = {
    noon_moth: moths,
    strawling: strawlings,
    pallid_mask: masks,
  };

  const debugEnabled = typeof location !== 'undefined'
    && new URLSearchParams(location.search).has('enemydbg');
  let debugSpawned = false;

  const _dbgForward = new THREE.Vector3();
  const _dbgOrigin = new THREE.Vector3();
  const _targetCache = [];

  function spawnDebugShowcase() {
    debugSpawned = true;
    const player = getPlayer();
    if (camera) {
      camera.getWorldDirection(_dbgForward);
      _dbgForward.y = 0;
      if (_dbgForward.lengthSq() < 1e-4) _dbgForward.set(0, 0, -1);
      else _dbgForward.normalize();
      _dbgOrigin.copy(camera.position);
    } else {
      _dbgForward.set(0, 0, -1);
      _dbgOrigin.copy(player.pos).add(new THREE.Vector3(0, 1.55, 0));
    }
    moths.spawnDebug(_dbgOrigin, _dbgForward);
    strawlings.spawnDebug(player.pos, _dbgForward);
    masks.spawnDebug(player.pos, _dbgForward);
  }

  function update(dt) {
    const step = Math.min(Math.max(dt || 0, 0), 0.1);
    if (step <= 0) return;

    if (debugEnabled && !debugSpawned) {
      spawnDebugShowcase();
    }

    const sunOverride = debugEnabled ? 0.92 : null;
    moths.update(step, sunOverride);
    strawlings.update(step, sunOverride);
    masks.update(step, sunOverride);
    fx.update(step);
  }

  function targets() {
    _targetCache.length = 0;
    moths.appendTargets(_targetCache);
    strawlings.appendTargets(_targetCache);
    masks.appendTargets(_targetCache);
    return _targetCache;
  }

  function hit(target, damage, point, dir) {
    const enemy = target?.enemy;
    const mgr = enemy ? byKind[enemy.kind] : null;
    if (!mgr) return { killed: false };
    return mgr.hit(target, damage ?? 25, point, dir);
  }

  function reset() {
    moths.reset();
    strawlings.reset();
    masks.reset();
    fx.reset();
    debugSpawned = false;
  }

  function count() {
    return moths.aliveCount() + strawlings.aliveCount() + masks.aliveCount();
  }

  return {
    update,
    targets,
    hit,
    reset,
    count,
    ready: masks.ready,
    // Internal sub-system handles for diagnostics/testing
    _sub: { moths, strawlings, masks, fx },
  };
}
