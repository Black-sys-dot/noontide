import * as THREE from 'three';
import { Monster } from './monster.js';
import { E } from './events.js';
import { yawFromDelta, clamp } from './util.js';
import { setState } from '../core/state.js';

/**
 * YOUR OWN SHADOW.
 *  1) True-noon hook (ShadowHook): while |hour-12| <= 4 game minutes, state.flags.shadowLost=true, event shadow:lost {lost}, and the
 *     Surveyor model stops casting a shadow (player.model.castShadow=false) so the hook works even if render ignores the flag.
 *  2) Finale entity (YourShadow): unlit cut-out of the Surveyor standing ~40 m away, BACK TURNED, never moves, never turns, never casts a shadow.
 *     Trigger: bus 'finale:shadow' {position?:[x,y,z], distance?:40} or monsters.spawn('your_shadow', pos). Persisted via flags.yourShadowAt.
 *     Emits 'shadow:approached' {id, distance} once when the player walks within 6 m (M3 mirror-flats sequence hook).
 */
export const NOON_WINDOW_H = 4 / 60; // +/- 4 game minutes

export class YourShadow extends Monster {
  constructor(svc, opts = {}) {
    super(svc, 'your_shadow', { hp: 1, persistent: true, ...opts }); this.radius = 0.4; this.height = 1.75; this.cullDist = 800; this.attach(); this.state = 'standing'; this.approached = false;
    this.snapGround(); this.sync(); this.fade = 0; this.rig.setFade(0);
    if (opts.faceAwayFrom) this.yaw = yawFromDelta(this.pos.x - opts.faceAwayFrom.x, this.pos.z - opts.faceAwayFrom.z); // +Z points away from the player
    this.sync();
  }
  isHittable() { return false; }
  hitSpheres(out) { return out; }
  onHit() { return { applied: 0, noEffect: true, killed: false, passThrough: true }; }
  update(dt, fc) {
    super.update(dt, fc); this.fade = clamp(this.fade + dt / 3, 0, 1);
    const d = this.distTo(fc.pp.x, fc.pp.z);
    if (!this.approached && d < 6) { this.approached = true; this.svc.bus.emit(E.SHADOW_APPROACH, { id: this.id, distance: d }); }
  }
  animate(dt, t) { this.rig?.setFade(this.fade); }
}

export class ShadowHook {
  constructor(svc) { this.svc = svc; this.lost = false; this.saved = new Map(); this.applied = false; }
  update(dt, fc) {
    const lost = Math.abs(fc.hour - 12) <= NOON_WINDOW_H; const flags = this.svc.ctx.state.flags;
    if (lost !== this.lost) { this.lost = lost; setState('flags.shadowLost', lost); this.svc.bus.emit(E.SHADOW_LOST, { lost }); }
    const model = this.svc.env.player?.model; if (!model) return;
    if (lost && !this.applied) { this.applied = true; this.saved.clear(); model.traverse((o) => { if (o.isMesh) { this.saved.set(o, o.castShadow); o.castShadow = false; } }); }
    else if (!lost && this.applied) { this.applied = false; for (const [o, v] of this.saved) o.castShadow = v; this.saved.clear(); }
    else if (lost) model.traverse((o) => { if (o.isMesh && o.castShadow && !this.saved.has(o)) { this.saved.set(o, true); o.castShadow = false; } }); // late-added meshes
  }
  dispose() { for (const [o, v] of this.saved) o.castShadow = v; this.saved.clear(); }
}
