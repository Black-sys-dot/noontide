import * as THREE from 'three';
import { heightAt as fieldHeight } from '../world/heightfield.js';
import { sunDirection } from '../core/sun.js';
import { clamp, smoothstep, D2R } from './util.js';

/**
 * Environment adapter: every cross-module read the monsters make goes through here, with guarded fallbacks,
 * because world/player/combat/render are built concurrently. Nothing here throws if a module or method is missing.
 *
 * Soft contracts consumed (all optional):
 *   world.groundHeight(x,z) | world.heightAt(x,z)      world.exposureAt(x,z)->0..1      world.regionAt(x,z)
 *   world.inWheat(x,z)->bool|0..1 (else steppe region)  world.landmarks (Array|Map|fn) of {id,kind,pos|position}
 *   player.pos / yaw / hurt(n,src) / knockdown(sec)     player.model (Object3D)
 *   combat.lanternCone()->{pos,dir,range,halfAngle}|null   combat.registerDamageRule(fn)
 *   render.glareIntensity(pos?)->0..1   render.sunDir   state.sun / state.yellow.tier / state.player.gear
 */
export const FALLBACK_MONOLITHS = [
  { id: 'monolith_a', x: 120, z: 140 }, { id: 'monolith_b', x: -380, z: -210 }, { id: 'monolith_c', x: 410, z: -460 }, { id: 'monolith_y', x: 612, z: 345 },
  { id: 'windbreak_barrow', x: -60, z: 380 },
];

export function createEnv(ctx) {
  const { state, camera, bus } = ctx;
  const mod = (n) => ctx.modules?.byName?.get?.(n) || null;
  const bubbles = []; // {x,y,z,r,ttl}
  const _sun = new THREE.Vector3(), _fwd = new THREE.Vector3(), _camPos = new THREE.Vector3(), _tmp = new THREE.Vector3(), _tmp2 = new THREE.Vector3();
  const offs = [];
  offs.push(bus.on('shade:bubble', (p) => {
    if (!p) return; const pos = p.position; const x = pos?.x ?? pos?.[0] ?? 0, y = pos?.y ?? pos?.[1] ?? 0, z = pos?.z ?? pos?.[2] ?? 0;
    bubbles.push({ x, y, z, r: p.radius ?? 9, ttl: p.ttl ?? 25 });
  }));

  const env = {
    bubbles,
    get world() { return mod('world'); }, get player() { return mod('player'); }, get combat() { return mod('combat'); }, get render() { return mod('render'); },
    dispose() { offs.forEach((f) => f()); },
    tick(dt) { for (let i = bubbles.length - 1; i >= 0; i--) { bubbles[i].ttl -= dt; if (bubbles[i].ttl <= 0) bubbles.splice(i, 1); } },

    ground(x, z) {
      const w = env.world;
      try { if (w?.groundHeight) return w.groundHeight(x, z); if (w?.heightAt) return w.heightAt(x, z); } catch (e) { /* fall through */ }
      return fieldHeight(x, z);
    },
    region(x, z) { try { return env.world?.regionAt?.(x, z) || (x > 250 && z < -150 ? 'ridge' : x < -150 && z < 0 ? 'wood' : 'steppe'); } catch (e) { return 'steppe'; } },
    inBubble(x, y, z, pad = 0) { for (const b of bubbles) { const dx = x - b.x, dy = y - b.y, dz = z - b.z; if (dx * dx + dy * dy + dz * dz <= (b.r + pad) * (b.r + pad)) return true; } return false; },
    /** Sun exposure 0..1 at ground point (x,z). Includes shade bubbles even if world forgot them. */
    exposureAt(x, z) {
      const w = env.world; let e;
      try { if (w?.exposureAt) e = w.exposureAt(x, z); } catch (err) { e = undefined; }
      if (e === undefined) {
        const pp = state.player.pos; const near = (x - pp[0]) ** 2 + (z - pp[2]) ** 2 < 4;
        e = near ? state.sun.exposure : env.region(x, z) === 'wood' ? 0.25 : 1;
      }
      if (bubbles.length && env.inBubble(x, env.ground(x, z) + 1, z)) e = 0;
      return e;
    },
    inWheat(x, z) {
      const w = env.world; try { if (w?.inWheat) { const v = w.inWheat(x, z); return typeof v === 'number' ? v > 0.3 : !!v; } } catch (e) { /* */ }
      return env.region(x, z) === 'steppe';
    },
    monoliths() {
      const w = env.world; const lm = w?.landmarks; const out = [];
      try {
        const arr = typeof lm === 'function' ? lm() : lm instanceof Map ? [...lm.values()] : Array.isArray(lm) ? lm : null;
        if (arr) for (const l of arr) { const p = l.pos || l.position; if (!p || !/monolith|barrow|gnomon/i.test(String(l.id || l.kind || ''))) continue; out.push({ id: l.id, x: p.x ?? p[0], z: p.z ?? p[2] }); }
      } catch (e) { /* */ }
      return out.length ? out : FALLBACK_MONOLITHS;
    },
    distToMonolith(x, z) { let best = 1e9; for (const m of env.monoliths()) best = Math.min(best, Math.hypot(m.x - x, m.z - z)); return best; },

    sunDir() { const r = env.render; if (r?.sunDir?.isVector3 && r.sunDir.lengthSq() > 0.5) return _sun.copy(r.sunDir); return sunDirection(state.time.hour, _sun); },
    camForward() { return camera.getWorldDirection(_fwd); },
    camPos() { return camera.getWorldPosition(_camPos); },
    goggles() { return !!state.player.gear?.goggles; },
    fieldCamera() { return !!state.player.gear?.camera; },
    tier() { return state.yellow?.tier | 0; },
    dread() { return state.player.dread ?? state.dread ?? 0; },
    /** Glare 0..1 at world position (or for the view when pos omitted). Prefers render's query. */
    glareAt(pos) {
      const r = env.render;
      try { if (r?.glareIntensity) { const v = r.glareIntensity(pos); if (typeof v === 'number' && isFinite(v)) return clamp(v, 0, 1); } } catch (e) { /* */ }
      const W = state.sun.weight; if (W < 0.2) return 0;
      const sd = env.sunDir(); if (sd.y < 0.02) return 0;
      const f = env.camForward(); const view = smoothstep(Math.cos(35 * D2R), Math.cos(14 * D2R), f.dot(sd)) * smoothstep(0.2, 0.6, W);
      if (!pos || view <= 0) return view;
      const c = env.camPos(); _tmp.copy(pos).sub(c); const l = _tmp.length(); if (l < 0.1) return view; _tmp.multiplyScalar(1 / l);
      if (_tmp.dot(f) < 0.25) return 0;
      return view * smoothstep(Math.cos(45 * D2R), Math.cos(12 * D2R), _tmp.dot(sd));
    },
    lanternCone() {
      const c = env.combat; try { if (c?.lanternCone) return c.lanternCone() || null; } catch (e) { /* */ }
      if (!c && state.player.gear?.lantern) { // fallback cone from the player's facing
        const p = env.player; const yaw = p?.yaw ?? 0; const pos = state.player.pos;
        env._cone.pos.set(pos[0], pos[1] + 1.4, pos[2]); env._cone.dir.set(-Math.sin(yaw), 0, -Math.cos(yaw)); return env._cone;
      }
      return null;
    },
    _cone: { pos: new THREE.Vector3(), dir: new THREE.Vector3(), range: 30, halfAngle: 35 * D2R },
    /** True if world point is inside the lantern's shade cone (pad widens it, metres). */
    inLantern(x, y, z, pad = 0) {
      const c = env.lanternCone(); if (!c) return false;
      const p = c.pos, d = c.dir; _tmp2.set(x - p.x, y - p.y, z - p.z); const l = _tmp2.length(); if (l > (c.range || 30) + pad) return false; if (l < 1.5 + pad) return true;
      const ha = c.halfAngle > 3 ? c.halfAngle * D2R : c.halfAngle; // accept deg or rad
      return _tmp2.dot(d) / l >= Math.cos(ha + pad / Math.max(l, 1));
    },
    /** Combined "monsters treat this as shade" test for a ground position. */
    isShade(x, z, y = null, thr = 0.05) {
      const yy = y ?? env.ground(x, z) + 1; return env.exposureAt(x, z) <= thr || env.inLantern(x, yy, z) || env.inBubble(x, yy, z);
    },
    hurtPlayer(n, src, opts) {
      const p = env.player; if (p?.hurt) p.hurt(n, src); else { state.player.hp = Math.max(0, state.player.hp - n); bus.emit('player:hurt', { amount: n, source: src, hp: state.player.hp }); }
      if (opts?.knockdown) try { p?.knockdown?.(opts.knockdown); } catch (e) { /* */ }
    },
  };
  return env;
}
