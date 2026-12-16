import * as THREE from 'three';
import { CROUCH_DEPTH } from './locomotion.js';

/**
 * First/third person camera rig. Third person = collision-aware over-shoulder boom with shoulder swap and aim zoom.
 * First person = head bob, landing dip, strafe roll. V toggles through a smooth blend (default 0.35 s).
 * Smoothing philosophy: orientation is NEVER smoothed (zero input lag); only boom length release, shoulder side,
 * aim zoom and vertical step noise are damped (frame-rate independent).
 * Allocation-free per frame.
 */
const damp = (cur, target, k, dt) => cur + (target - cur) * (1 - Math.exp(-k * dt));
const smooth01 = (x) => x * x * (3 - 2 * x);
export const CAM = { dist: 3.2, offRight: 0.45, offUp: 0.25, aimDist: 1.7, aimRight: 0.62, blendTime: 0.35, eye: 1.62, crouchEye: THREE.MathUtils.lerp(1.62, 1.05, CROUCH_DEPTH) };

export class CameraRig {
  constructor(camera, world) {
    this.camera = camera; this.world = world;
    camera.rotation.order = 'YXZ';
    this.mode = 'third'; this.blend = 1; // 1 = third person
    this.side = 1; this.sideS = 1; this.aimT = 0; this.boom = CAM.dist; this.smY = null;
    this.bobAmp = 0; this.landDip = 0; this.landVel = 0; this.trauma = 0; this.roll = 0; this.fov = 70; this.fovT = 70;
    this.kickP = 0; this.kickY = 0; // recoil offsets (rad), decay to zero
    this.position = new THREE.Vector3(); this.head = new THREE.Vector3(); this.pivot = new THREE.Vector3();
    this.aimOrigin = new THREE.Vector3(); this.aimDir = new THREE.Vector3(0, 0, -1); this.fwd = new THREE.Vector3(0, 0, -1);
    this.camDist = 3.2;
    this._r = new THREE.Vector3(); this._f = new THREE.Vector3(); this._tp = new THREE.Vector3(); this._fp = new THREE.Vector3(); this._a = new THREE.Vector3(); this._d = new THREE.Vector3();
    this._t = 0; this.outPitch = 0; this.outYaw = 0;
  }
  setMode(m) { this.mode = m; }
  toggleSide() { this.side = -this.side; }
  addTrauma(a) { this.trauma = Math.min(1, this.trauma + a); }
  kick(p, y) { this.kickP += p; this.kickY += y; }
  landed(speed) { this.landVel -= Math.min(6, speed) * 0.55; this.addTrauma(Math.min(0.3, speed * 0.02)); }
  snap() { this.smY = null; this.boom = CAM.dist; this.blend = this.mode === 'third' ? 1 : 0; }

  /**
   * p: { pos, yaw, pitch, crouchT, speed, phase, grounded, lateral(right-speed), aim(0/1), sprint, fovBase, adsFovMul,
   *      dread(0..1), time, moveN }
   */
  update(dt, p) {
    this._t += dt;
    const cam = this.camera, pos = p.pos, W = this.world;
    // blend toward mode
    const bt = this.mode === 'third' ? 1 : 0;
    this.blend += Math.sign(bt - this.blend) * Math.min(Math.abs(bt - this.blend), dt / CAM.blendTime);
    const b = smooth01(this.blend);
    this.aimT = damp(this.aimT, p.aim ? 1 : 0, 12, dt);
    this.sideS = damp(this.sideS, this.side, 9, dt);
    // vertical smoothing against step noise (airborne follows tightly)
    if (this.smY === null) this.smY = pos.y;
    this.smY = damp(this.smY, pos.y, p.grounded ? 16 : 40, dt);
    // recoil + trauma decay
    const kd = Math.exp(-9 * dt); this.kickP *= kd; this.kickY *= kd;
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    // landing dip spring
    this.landVel += (-this.landDip * 140 - this.landVel * 14) * dt; this.landDip += this.landVel * dt;

    // dread sway (aim direction INCLUDES this, to punish maxed dread)
    const dr = p.dread, t = this._t;
    const dreadYaw = dr > 0.66 ? Math.sin(t * 1.7) * 0.012 * (dr - 0.66) * 6 : 0, dreadPitch = dr > 0.66 ? Math.sin(t * 2.3 + 1) * 0.009 * (dr - 0.66) * 6 : 0;
    const viewYaw = p.yaw + this.kickY + dreadYaw, viewPitch = THREE.MathUtils.clamp(p.pitch + this.kickP + dreadPitch, -1.5, 1.5);

    // basis vectors from view angles
    const cyw = Math.cos(viewYaw), syw = Math.sin(viewYaw), cp = Math.cos(viewPitch), sp = Math.sin(viewPitch);
    const f = this._f.set(-syw * cp, sp, -cyw * cp), r = this._r.set(cyw, 0, -syw);
    this.fwd.copy(f);

    const eyeH = THREE.MathUtils.lerp(CAM.eye, CAM.crouchEye, p.crouchT);
    const head = this.head.set(pos.x, this.smY + eyeH, pos.z);

    // ---- first-person pose
    const fp = this._fp.copy(head);
    const moveAmp = Math.min(1, p.speed / 6) * (p.grounded ? 1 : 0);
    this.bobAmp = damp(this.bobAmp, moveAmp * (p.sprint ? 1.35 : 1) * (1 - 0.4 * p.crouchT), 8, dt);
    const ph = p.phase, bobV = Math.cos(2 * ph) * 0.03 * this.bobAmp, bobH = Math.sin(ph) * 0.022 * this.bobAmp;
    const breathe = Math.sin(t * 1.3) * 0.0035 * (1 - this.bobAmp);
    fp.x += r.x * bobH; fp.z += r.z * bobH; fp.y += bobV + breathe + this.landDip;
    fp.addScaledVector(f, 0.09); fp.y += 0.0; // sit slightly in front of the neck pivot

    // ---- third-person pose
    const a = this.aimT, side = this.sideS;
    const ox = THREE.MathUtils.lerp(CAM.offRight, CAM.aimRight, a) * side, oy = THREE.MathUtils.lerp(CAM.offUp, 0.18, a);
    const wantDist = THREE.MathUtils.lerp(CAM.dist, CAM.aimDist, a) * (1 - 0.18 * p.crouchT);
    const pv = this.pivot.set(head.x, head.y + oy + this.landDip * 0.5, head.z);
    // shoulder anchor (clipped against walls), then boom back along view dir
    const anc = this._a.set(pv.x + r.x * ox, pv.y, pv.z + r.z * ox);
    const dl = this._d.copy(anc).sub(pv); let ol = dl.length();
    if (ol > 1e-4) { dl.multiplyScalar(1 / ol); const free = this._free(pv, dl, ol + 0.25) - 0.25; if (free < ol) { ol = Math.max(0, free); anc.copy(pv).addScaledVector(dl, ol); } }
    const back = this._d.copy(f).negate();
    const freeBack = this._free(anc, back, wantDist + 0.3) - 0.3;
    const target = Math.max(0.25, Math.min(wantDist, freeBack));
    this.boom = target < this.boom ? damp(this.boom, target, 38, dt) : damp(this.boom, target, 5, dt);
    if (this.boom > target) this.boom = Math.max(target, this.boom - 0.0); // never beyond free length
    this.boom = Math.min(this.boom, Math.max(0.25, freeBack));
    const tp = this._tp.copy(anc).addScaledVector(back, this.boom);
    const gH = W.heightAt(tp.x, tp.z) + 0.3; if (tp.y < gH) tp.y = gH;
    this.camDist = this.boom;

    // ---- blend poses
    this.position.lerpVectors(fp, tp, b);

    // roll: strafe lean + trauma shake
    const tr2 = this.trauma * this.trauma;
    const rollT = THREE.MathUtils.clamp(-p.lateral * 0.0035, -0.03, 0.03) * (1 - b * 0.6) + Math.sin(t * 31) * 0.02 * tr2 * (1 + dr);
    this.roll = damp(this.roll, rollT, 12, dt);
    const sx = (Math.sin(t * 47.3) + Math.sin(t * 29.1 + 2)) * 0.5 * tr2 * 0.03, sy = (Math.sin(t * 41.7 + 1) + Math.sin(t * 23.9)) * 0.5 * tr2 * 0.03;
    this.position.x += r.x * sx; this.position.z += r.z * sx; this.position.y += sy;

    // ---- aim ray (excludes shake/bob; includes recoil + dread sway)
    this.aimDir.copy(f);
    this.aimOrigin.copy(this.position);
    // third person: start the ray at the camera plane through the head so we never hit things behind the player
    const along = Math.max(0, (head.x - this.position.x) * f.x + (head.y - this.position.y) * f.y + (head.z - this.position.z) * f.z);
    this.aimOrigin.addScaledVector(f, along * b);

    // ---- apply to camera
    cam.position.copy(this.position);
    this.outPitch = viewPitch + sy * 0.4; this.outYaw = viewYaw - sx * 0.6;
    cam.rotation.set(this.outPitch, this.outYaw, this.roll);
    // FOV
    const sprintFov = p.sprint ? 4 : 0, dreadFov = dr > 0.66 ? Math.sin(t * 2.1) * 1.2 * (dr - 0.66) * 3 : 0;
    this.fovT = (p.fovBase + sprintFov) * THREE.MathUtils.lerp(1, p.adsFovMul, a) + dreadFov;
    this.fov = damp(this.fov, this.fovT, p.aim ? 14 : 8, dt);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    return this;
  }

  /** Distance along dir from origin before geometry (terrain/colliders) is hit, capped at maxLen. */
  _free(o, d, maxLen) {
    const W = this.world; let best = maxLen;
    const t = W.rayTerrain(o.x, o.y - 0.0, o.z, d.x, d.y, d.z, maxLen); if (t >= 0 && t < best) best = t;
    const c = W.rayColliders(o.x, o.y, o.z, d.x, d.y, d.z, maxLen); if (c >= 0 && c < best) best = c;
    return best;
  }
}
