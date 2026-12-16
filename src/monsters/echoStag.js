import * as THREE from 'three';
import { Monster } from './monster.js';
import { E } from './events.js';
import { yawFromDelta, clamp, D2R } from './util.js';

/**
 * ECHO STAG (M2 STUB, behind feature flag monsters.features.echoStag / ?echoStag in the URL / state.flags.echoStag).
 * Wood only. Mimics the player's footsteps a beat late; only visible in photos. Harmless: if you stop and the echo does not, it is near.
 * Emits monster:echo {id, position, delay} for audio. Footsteps come from bus 'player:footstep' or a distance-based fallback (1.5 m stride).
 */
export class EchoStag extends Monster {
  constructor(svc, opts = {}) {
    super(svc, 'echo_stag', { hp: 1, ...opts }); this.radius = 0.6; this.height = 2.9; this.cullDist = 200; this.attach(); this.state = 'shadowing'; this.queue = []; this.stride = 0; this.lastP = new THREE.Vector3(); this.haveLast = false; this.tail = 0; this.group.visible = false; this.snapGround(); this.sync();
    this.off = svc.bus.on(E.FOOTSTEP, (p) => { this.sawEvent = true; this.step(p?.pos ?? p?.position, p?.run ?? p?.running); });
  }
  isHittable() { return false; }
  wantVisible() { return this.photoRevealed; }
  hitSpheres(out) { return out; }
  onHit() { return { applied: 0, noEffect: true, killed: false, passThrough: true }; }
  step(position, running) { this.queue.push({ at: this.stateT + (running ? 0.7 : 1.0), pos: this.pos.clone() }); this.tail = 3; }
  update(dt, fc) {
    super.update(dt, fc);
    if (!this.sawEvent) { // fallback stride detection
      if (this.haveLast) { this.stride += Math.hypot(fc.pp.x - this.lastP.x, fc.pp.z - this.lastP.z); if (this.stride > (fc.pspeed > 4.5 ? 2.2 : 1.5)) { this.stride = 0; this.step(fc.pp, fc.pspeed > 4.5); } } this.lastP.copy(fc.pp); this.haveLast = true;
    }
    // keep ~25-35 m away in the trees, drifting parallel to the player
    const d = this.distTo(fc.pp.x, fc.pp.z); const want = 28; if (Math.abs(d - want) > 8) { const k = (d - want) * dt * 0.8 / Math.max(d, 1); this.pos.x += (fc.pp.x - this.pos.x) * k; this.pos.z += (fc.pp.z - this.pos.z) * k; this.snapGround(); }
    this.yaw = yawFromDelta(fc.pp.x - this.pos.x, fc.pp.z - this.pos.z);
    while (this.queue.length && this.queue[0].at <= this.stateT) { const s = this.queue.shift(); const pos = this.pos.clone(); this.svc.bus.emit(E.ECHO, { id: this.id, position: pos, delay: 1.0 }); this.sound('step', 0.7); }
    if (!this.queue.length && this.tail > 0) { this.tail -= dt; if (this.tail > 0 && Math.floor(this.stateT * 1.4) !== this._lt) { this._lt = Math.floor(this.stateT * 1.4); this.svc.bus.emit(E.ECHO, { id: this.id, position: this.pos.clone(), delay: 0 }); } } // keeps stepping after you stop
    if (fc.region !== 'wood') this.svc.despawn(this, 'region');
    this.sync();
  }
  animate(dt, t) { this.group.visible = this.photoRevealed; }
  dispose() { this.off?.(); super.dispose(); }
}
export class StagDirector {
  constructor(svc) { this.svc = svc; this.cool = 20; }
  update(dt, fc) {
    if (!this.svc.api.features.echoStag) return; this.cool -= dt; if (this.cool > 0) return; if (this.svc.list.some((m) => m.kind === 'echo_stag')) return;
    if (fc.region !== 'wood') return; this.cool = 30; const a = this.svc.rng() * Math.PI * 2; const p = new THREE.Vector3(fc.pp.x + Math.cos(a) * 30, 0, fc.pp.z + Math.sin(a) * 30); this.svc.spawn('echo_stag', p, {});
  }
}
