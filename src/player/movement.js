import * as THREE from 'three';
import { PLAYER } from '../core/config.js';
import { CROUCH_DEPTH } from './locomotion.js';

/**
 * Kinematic capsule controller: acceleration, sprint+stamina, crouch, jump (coyote + buffer),
 * slope speed scaling, steep-slope blocking/sliding, step-up, collider push-out.
 * Pure of DOM; depends on a worldAdapter (see worldAdapter.js). Zero allocations per frame.
 */
export const MOVE = {
  radius: 0.34, height: PLAYER.height, crouchHeight: THREE.MathUtils.lerp(PLAYER.height, 1.15, CROUCH_DEPTH), stepHeight: 0.55,
  walk: PLAYER.walk, run: PLAYER.run, crouch: PLAYER.crouch, aimMul: 0.62, backMul: 0.82, strafeMul: 0.92,
  accel: 34, decel: 28, airAccel: 7, gravity: 18, jumpHeight: 1.1, coyote: 0.1, jumpBuffer: 0.12,
  maxSlopeTan: Math.tan(52 * Math.PI / 180), staminaMax: 100, runDrain: 15, staminaRegen: 14, regenDelay: 0.8, exhaustedUntil: 20,
  snapDown: 0.45,
};
const JUMP_V = Math.sqrt(2 * MOVE.gravity * MOVE.jumpHeight);

export class PlayerMotor {
  constructor(world) {
    this.world = world;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.onGround = false; this.crouchT = 0; this.stamina = MOVE.staminaMax; this.exhausted = false;
    this.sprinting = false; this.speed = 0; this.phase = 0; this.stepIdx = 0; this.groundN = new THREE.Vector3(0, 1, 0);
    this.fwdSpeed = 0; this.rightSpeed = 0; this.accelFwd = 0; this.accelRight = 0;
    this.coyote = 0; this.buffer = 0; this.regenWait = 0; this.stun = 0; this.landSpeed = 0; this.justLanded = false; this.justJumped = false;
    this.stepped = -1; // 0=L,1=R on the frame a foot lands, else -1
    this.stride = 1.5; this.airT = 0; this.slope = 0;
    this._wish = new THREE.Vector3(); this._tv = new THREE.Vector3(); this._try = new THREE.Vector3(); this._prevVel = new THREE.Vector3();
    this._initStep = false;
  }
  get height() { return THREE.MathUtils.lerp(MOVE.height, MOVE.crouchHeight, this.crouchT); }
  teleport(x, y, z) { this.pos.set(x, y, z); this.vel.set(0, 0, 0); this.onGround = false; }
  impulse(vx, vy, vz) { this.vel.x += vx; this.vel.z += vz; if (vy) { this.vel.y += vy; this.onGround = false; } }

  /** cmd: {mx (right +), mz (forward +), run, crouch, jump(pressed), jumpHeld, aim, frozen} */
  update(dt, cmd, yaw) {
    const W = this.world, pos = this.pos, vel = this.vel, wish = this._wish;
    this.justLanded = false; this.justJumped = false; this.stepped = -1;
    this._prevVel.copy(vel);
    if (this.stun > 0) { this.stun -= dt; }
    const frozen = cmd.frozen || this.stun > 0;
    const mx = frozen ? 0 : cmd.mx, mz = frozen ? 0 : cmd.mz;

    // --- crouch (stand-up needs no headroom check in M1)
    const wantCrouch = !frozen && cmd.crouch;
    this.crouchT += (Math.min(1, Math.max(0, (wantCrouch ? 1 : 0) - this.crouchT)) * Math.min(1, dt * 10));
    if (Math.abs(this.crouchT - (wantCrouch ? 1 : 0)) < 0.01) this.crouchT = wantCrouch ? 1 : 0;

    // --- wish direction (yaw 0 faces -Z)
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    wish.set(-sy * mz + cy * mx, 0, -cy * mz - sy * mx);
    let wl = wish.length(); if (wl > 1) { wish.multiplyScalar(1 / wl); wl = 1; }
    const moving = wl > 0.05;

    // --- stamina / sprint
    const wantRun = !frozen && cmd.run && moving && mz > 0.2 && this.crouchT < 0.3 && !cmd.aim && !this.exhausted && this.stamina > 0;
    this.sprinting = wantRun && this.onGround;
    if (this.sprinting) { this.stamina = Math.max(0, this.stamina - MOVE.runDrain * dt); this.regenWait = MOVE.regenDelay; if (this.stamina <= 0) this.exhausted = true; }
    else if (this.regenWait > 0) this.regenWait -= dt;
    else this.stamina = Math.min(MOVE.staminaMax, this.stamina + MOVE.staminaRegen * dt * (moving ? 0.7 : 1.2));
    if (this.exhausted && this.stamina >= MOVE.exhaustedUntil) this.exhausted = false;

    // --- target speed
    let spd = THREE.MathUtils.lerp(MOVE.walk, MOVE.crouch, this.crouchT);
    if (this.sprinting || (wantRun && !this.onGround)) spd = MOVE.run;
    if (cmd.aim) spd *= MOVE.aimMul;
    if (moving) { // backwards/strafe penalties
      const back = Math.max(0, -mz), side = Math.abs(mx);
      spd *= 1 - back * (1 - MOVE.backMul) - (mz <= 0.3 ? side * (1 - MOVE.strafeMul) : 0);
    }

    // --- slope
    const n = this.groundN;
    if (this.onGround) W.normal(pos.x, pos.z, n); else n.set(0, 1, 0);
    const ny = Math.max(0.2, n.y), slopeTan = Math.sqrt(Math.max(0, 1 - ny * ny)) / ny; this.slope = slopeTan;
    let dhx = n.x, dhz = n.z; const dl = Math.hypot(dhx, dhz) || 1; dhx /= dl; dhz /= dl; // downhill (horizontal)
    let steep = false;
    if (this.onGround && slopeTan > 0.02 && moving) {
      const up = -(wish.x * dhx + wish.z * dhz); // >0 walking uphill
      if (up > 0) spd *= 1 - Math.min(0.5, up * slopeTan * 0.55); else spd *= 1 + Math.min(0.12, -up * slopeTan * 0.12);
    }
    if (this.onGround && slopeTan > MOVE.maxSlopeTan) {
      steep = true; const up = -(wish.x * dhx + wish.z * dhz); if (up > 0) { wish.x += dhx * up; wish.z += dhz * up; }
    }

    // --- horizontal velocity toward target
    const tv = this._tv.set(wish.x * spd, 0, wish.z * spd);
    const dx = tv.x - vel.x, dz = tv.z - vel.z, dlen = Math.hypot(dx, dz);
    if (dlen > 1e-5) {
      const a = this.onGround ? (moving && tv.lengthSq() > vel.x * vel.x + vel.z * vel.z ? MOVE.accel : MOVE.decel) : MOVE.airAccel * (moving ? 1 : 0.15);
      const m = Math.min(1, (a * dt) / dlen); vel.x += dx * m; vel.z += dz * m;
    }
    if (steep) { const s = Math.min(9, slopeTan * 4.5) * dt * 3; vel.x += dhx * s; vel.z += dhz * s; }

    // --- jump
    this.coyote = this.onGround ? MOVE.coyote : this.coyote - dt;
    this.buffer = !frozen && cmd.jump ? MOVE.jumpBuffer : this.buffer - dt;
    if (this.buffer > 0 && this.coyote > 0 && !steep) {
      vel.y = JUMP_V; this.onGround = false; this.coyote = 0; this.buffer = 0; this.justJumped = true; this.crouchT = Math.max(0, this.crouchT - 0.5);
      this.stamina = Math.max(0, this.stamina - 6);
    }

    // --- horizontal move with terrain slope blocking
    const ox = pos.x, oz = pos.z, oy = pos.y;
    let mvx = vel.x * dt, mvz = vel.z * dt;
    if (mvx !== 0 || mvz !== 0) {
      if (!this._allowed(pos.x + mvx, pos.z + mvz, mvx, mvz)) {
        if (this._allowed(pos.x + mvx, pos.z, mvx, 0)) { mvz = 0; vel.z *= 0.2; }
        else if (this._allowed(pos.x, pos.z + mvz, 0, mvz)) { mvx = 0; vel.x *= 0.2; }
        else { mvx = 0; mvz = 0; vel.x *= 0.2; vel.z *= 0.2; }
      }
      pos.x += mvx; pos.z += mvz;
    }
    const sup = W.resolve(pos, MOVE.radius, this.height, MOVE.stepHeight);
    if (sup.pushed) { // remove velocity into the obstacle (approximate by actual displacement)
      const rx = pos.x - (ox + mvx), rz = pos.z - (oz + mvz), rl = Math.hypot(rx, rz);
      if (rl > 1e-4) { const nx = rx / rl, nz = rz / rl, vn = vel.x * nx + vel.z * nz; if (vn < 0) { vel.x -= nx * vn; vel.z -= nz * vn; } }
    }

    // --- vertical
    let gy = W.heightAt(pos.x, pos.z); if (sup.y > gy) gy = sup.y;
    if (this.onGround) {
      if (vel.y > 0) { this.onGround = false; }
      else if (pos.y - gy <= MOVE.snapDown) { pos.y = gy; vel.y = 0; }
      else this.onGround = false;
    }
    if (!this.onGround) {
      vel.y -= MOVE.gravity * dt; pos.y += vel.y * dt;
      if (pos.y <= gy && vel.y <= 0) {
        this.landSpeed = -vel.y; this.justLanded = this.landSpeed > 1.5; pos.y = gy; vel.y = 0; this.onGround = true;
      }
    }
    this.airT += ((this.onGround ? 0 : 1) - this.airT) * Math.min(1, dt * 12);

    // --- derived
    const hs = Math.hypot(vel.x, vel.z); this.speed = hs;
    // body-relative speeds
    this.fwdSpeed = -sy * vel.x - cy * vel.z; this.rightSpeed = cy * vel.x - sy * vel.z;
    const ax = (vel.x - this._prevVel.x) / Math.max(dt, 1e-4), az = (vel.z - this._prevVel.z) / Math.max(dt, 1e-4);
    this.accelFwd = -sy * ax - cy * az; this.accelRight = cy * ax - sy * az;

    // stride phase (foot strikes at phase = PI/2 + k*PI)
    if (this.onGround && hs > 0.15) {
      const t = Math.min(1, hs / MOVE.run);
      this.stride = THREE.MathUtils.lerp(1.45, 2.7, t) * THREE.MathUtils.lerp(1, 0.72, this.crouchT);
      const dist = Math.hypot(pos.x - ox, pos.z - oz);
      this.phase += (dist / this.stride) * Math.PI * 2;
    }
    const idx = Math.floor((this.phase - Math.PI / 2) / Math.PI);
    if (!this._initStep) { this.stepIdx = idx; this._initStep = true; }
    if (idx !== this.stepIdx) { if (this.onGround && idx > this.stepIdx) this.stepped = ((idx % 2) + 2) % 2; this.stepIdx = idx; }
    return this;
  }

  /** Terrain steepness gate for a horizontal move. */
  _allowed(nx, nz, mvx, mvz) {
    const dist = Math.hypot(mvx, mvz); if (dist < 1e-6) return true;
    const pos = this.pos, gy = this.world.heightAt(nx, nz), rise = gy - pos.y;
    if (this.onGround) { if (rise > 0.1 && rise / dist > MOVE.maxSlopeTan * 1.05 && rise > 0.03) return false; }
    else if (rise > 0.45) return false;
    // probe leading edge
    const k = MOVE.radius / dist, px = nx + mvx * k, pz = nz + mvz * k; const rise2 = this.world.heightAt(px, pz) - pos.y;
    if (this.onGround) return !(rise2 > MOVE.stepHeight + 0.6 * dist && rise2 > 0.7);
    return rise2 <= 0.7;
  }
}
