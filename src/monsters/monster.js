import * as THREE from 'three';
import { E } from './events.js';

/**
 * Base class for every monster. Public shape required by docs/TECH.md s5:
 *   { id, kind, pos, hp, update(dt), onHit(h), dispose() }  (+ state, yaw, rig, hitSpheres(), isHittable(), photoRevealed)
 * Subclasses override: build(), update(dt, fc), animate(dt, t, fc), onHit(h), hitSpheres(out), isHittable(fc).
 * `svc` is the service locator handed out by monsters.js: { ctx, env, models, bus, scene, rng, nextId, list, saints, spawn, despawn, sound }.
 */
export class Monster {
  constructor(svc, kind, opts = {}) {
    this.svc = svc; this.kind = kind; this.id = svc.nextId(); this.opts = opts;
    this.pos = new THREE.Vector3(); this.yaw = opts.yaw ?? 0; this.hp = this.maxHp = opts.hp ?? 100;
    this.state = 'init'; this.stateT = 0; this.rig = null; this.dist = 1e9; this.lod = 0; this.tickAcc = 0; this.tickEvery = 0;
    this.persistent = !!opts.persistent; this.dead = false; this.removing = false; this.cullDist = 900; this.photoRevealed = false;
    this.radius = 0.5; this.height = 1.8; this.userData = {};
    if (opts.pos) this.pos.copy(opts.pos.isVector3 ? opts.pos : new THREE.Vector3(opts.pos.x ?? opts.pos[0], opts.pos.y ?? opts.pos[1] ?? 0, opts.pos.z ?? opts.pos[2]));
  }
  /** Acquire a pooled rig and add it to the scene. */
  attach(rigOpts) {
    this.rig = this.svc.models.acquire(this.kind, rigOpts); this.group = this.rig.root; this.svc.scene.add(this.group); this.sync(); return this;
  }
  sync() { if (!this.group) return; this.group.position.copy(this.pos); this.group.rotation.y = this.yaw; }
  snapGround() { this.pos.y = this.svc.env.ground(this.pos.x, this.pos.z); }
  setState(next, info) {
    if (this.state === next) return; const from = this.state; this.state = next; this.stateT = 0;
    this.svc.bus.emit(E.STATE, { id: this.id, kind: this.kind, from, to: next, ...(info || {}) }); this.onState?.(next, from);
  }
  distTo(x, z) { return Math.hypot(this.pos.x - x, this.pos.z - z); }
  update(dt, fc) { this.stateT += dt; }
  animate(dt, t, fc) {}
  isHittable(fc) { return true; }
  /** Spheres for ray tests: pushes {x,y,z,r,weak?}. */
  hitSpheres(out) { out.push({ x: this.pos.x, y: this.pos.y + this.height * 0.5, z: this.pos.z, r: this.radius, weak: false }); return out; }
  /** h = {damage, weapon, point?:Vector3, silver?:bool, weak?:bool} -> {applied, noEffect, killed, weak, damage} */
  onHit(h) {
    if (this.dead) return { applied: 0, noEffect: true, killed: false };
    const w = !!h.weak; const dmg = h.damage * (w ? 2.5 : 1); this.hp -= dmg; const killed = this.hp <= 0;
    if (killed) this.kill(h); return { applied: dmg, noEffect: false, killed, weak: w, damage: dmg };
  }
  kill(h) { this.dead = true; this.svc.despawn(this, 'killed'); }
  /** Sound cue for the audio agent. */
  sound(name, gain = 1) { this.svc.sound(this, name, gain); }
  dispose() {
    if (this.rig) { this.svc.models.release(this.rig); this.rig = null; this.group = null; }
  }
}
