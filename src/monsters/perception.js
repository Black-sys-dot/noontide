import * as THREE from 'three';
import { clamp, angleDiff, yawFromDelta, D2R } from './util.js';

// Pre-allocated scratch objects so perception checks allocate zero objects per frame.
const _sphere = new THREE.Sphere();
const _rayDir = new THREE.Vector3();

/**
 * Shared perception: sight (range + cone + terrain line of sight) and hearing (player noise radius), with awareness that
 * rises when sensed and decays when lost. Cheap: LOS is cached for `losEvery` seconds; monsters tick throttled anyway.
 *   const p = new Perception({sightRange:80, fovDeg:140, hearScale:1, rise:2.5, fall:0.25});
 *   p.update(dt, selfPos, selfYaw, fc, env)  ->  p.sees p.hears p.aware(0..1) p.dist p.lastKnown(x,z) p.lostFor(s)
 */
export class Perception {
  constructor(o = {}) {
    this.sightRange = o.sightRange ?? 80; this.fovCos = Math.cos((o.fovDeg ?? 140) * 0.5 * D2R); this.hearScale = o.hearScale ?? 1;
    this.rise = o.rise ?? 2.5; this.fall = o.fall ?? 0.25; this.eyeH = o.eyeH ?? 1.7; this.losEvery = o.losEvery ?? 0.25;
    this.sees = false; this.hears = false; this.aware = 0; this.dist = 1e9; this.lastX = 0; this.lastZ = 0; this.lostFor = 99; this._losT = 0; this._los = true; this.hasTarget = false;
  }
  reset() { this.aware = 0; this.lostFor = 99; this.hasTarget = false; this.sees = this.hears = false; }
  update(dt, pos, yaw, fc, env) {
    const dx = fc.pp.x - pos.x, dz = fc.pp.z - pos.z; const d = Math.hypot(dx, dz); this.dist = d;
    const dreadMul = fc.dread >= 100 ? 1.5 : 1;
    // hearing: radius from noise (0..1.2), run ~44 m, walk ~22 m, crouch ~9 m
    const hearR = 44 * fc.noise * this.hearScale * dreadMul; this.hears = d <= hearR;
    // sight
    let sees = false;
    if (d <= this.sightRange * dreadMul) {
      const fwdDot = d > 0.01 ? (Math.sin(yaw) * dx + Math.cos(yaw) * dz) / d : 1;
      if (fwdDot >= this.fovCos || d < 6) {
        this._losT -= dt; if (this._losT <= 0) { this._losT = this.losEvery; this._los = this._losCheck(pos, fc, env, d); }
        sees = this._los;
      }
    }
    this.sees = sees;
    if (sees || this.hears) { this.aware = clamp(this.aware + this.rise * dt * (sees ? 1 : 0.6), 0, 1); this.lastX = fc.pp.x; this.lastZ = fc.pp.z; this.lostFor = 0; this.hasTarget = true; }
    else { this.aware = clamp(this.aware - this.fall * dt, 0, 1); this.lostFor += dt; }
    return this;
  }
  _losCheck(pos, fc, env, d) {
    if (d < 12) return true; const steps = Math.min(10, Math.ceil(d / 12)); const y0 = pos.y + this.eyeH, y1 = fc.pe.y;
    for (let i = 1; i < steps; i++) { const t = i / steps; const x = pos.x + (fc.pp.x - pos.x) * t, z = pos.z + (fc.pp.z - pos.z) * t; if (env.ground(x, z) + 0.15 > y0 + (y1 - y0) * t) return false; }
    return true;
  }
  /** Yaw towards last known player position. */
  yawToLast(pos) { return yawFromDelta(this.lastX - pos.x, this.lastZ - pos.z); }
}

/** Cosine of angle between camera forward and vector from camera to entity centre. Zero allocations. */
export function gazeCos(pos, heightOffset, fc) {
  const dx = pos.x - fc.camPos.x, dy = pos.y + heightOffset - fc.camPos.y, dz = pos.z - fc.camPos.z;
  const l = Math.hypot(dx, dy, dz);
  if (l < 1e-4) return 1;
  return (dx * fc.camFwd.x + dy * fc.camFwd.y + dz * fc.camFwd.z) / l;
}

/** True if a ray from camera to (pos.x, targetY, pos.z) is blocked by terrain or world colliders. Zero allocations. */
export function isPointOccluded(pos, targetY, fc, env) {
  const ox = fc.camPos.x, oy = fc.camPos.y, oz = fc.camPos.z;
  const dx = pos.x - ox, dy = targetY - oy, dz = pos.z - oz;
  const hd = Math.hypot(dx, dz);
  const len = Math.hypot(dx, dy, dz);
  if (len < 1.2) return false;
  if (hd > 4) {
    const steps = Math.min(12, Math.max(2, Math.ceil(hd / 10)));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const sx = ox + dx * t, sy = oy + dy * t, sz = oz + dz * t;
      if (env.ground(sx, sz) + 0.12 > sy) return true;
    }
  }
  const worldRay = env.world?.raycast;
  if (typeof worldRay === 'function') {
    _rayDir.set(dx / len, dy / len, dz / len);
    const hit = worldRay(fc.camPos, _rayDir, len - 0.6);
    if (hit && hit.dist < len - 0.6) return true;
  }
  return false;
}

/**
 * True if the entity is inside the player's view frustum (and optional narrow cosine cone) and NOT occluded.
 * Samples both chest and head heights so partial cover still triggers when peeking. Zero per-frame allocations.
 */
export function isSeenByPlayer(pos, height, radius, fc, env, maxRange = 140, minDot = -1) {
  const dx = pos.x - fc.camPos.x, dy = pos.y + height * 0.5 - fc.camPos.y, dz = pos.z - fc.camPos.z;
  const d = Math.hypot(dx, dy, dz);
  if (d > maxRange) return false;
  const dot = d > 1e-4 ? (dx * fc.camFwd.x + dy * fc.camFwd.y + dz * fc.camFwd.z) / d : 1;
  if (minDot > -0.99 && dot < minDot) return false;
  if (fc.hasFrustum && fc.frustum) {
    _sphere.center.set(pos.x, pos.y + height * 0.5, pos.z);
    _sphere.radius = radius;
    if (!fc.frustum.intersectsSphere(_sphere)) return false;
  } else if (dot < 0.45) {
    return false;
  }
  if (!isPointOccluded(pos, pos.y + height * 0.88, fc, env)) return true;
  if (!isPointOccluded(pos, pos.y + height * 0.48, fc, env)) return true;
  return false;
}

export { angleDiff };
