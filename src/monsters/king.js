import * as THREE from 'three';
import { Monster } from './monster.js';
import { E } from './events.js';
import { clamp, smoothstep, yawFromDelta, angleDiff, D2R, TAU } from './util.js';

/**
 * KING IN YELLOW apparition (GDD 9.4, ART_BIBLE 9.1).
 * Never a fight: unhittable, deals no damage.
 * States: 'glimpse' | 'unseen' | 'stage' -> 'vanishing'.
 *  - Rarely moves; appears at distance on ridges / edges of vision and vanishes when approached (< 22 m) or stared at directly.
 *  - Tattered robe sway via onBeforeCompile cloth shader.
 *  - Proximity (< 95 m) raises dread and distorts audio via events ONLY (monster:dread, audio:distort).
 */
export const KING = {
  holdByTier: [0.12, 0.12, 0.4, 0.9],
  quotaByTier: [0, 1, 2, 4],
  life: 36,
  fadeIn: 0.8,
  fadeOut: 0.25,
  gazeDeg: 15,
  spotDeg: 58,
  approachVanishDist: 22,
  auraRange: 95,
  dreadRate: 8,
};

export class KingInYellow extends Monster {
  constructor(svc, opts = {}) {
    super(svc, 'king_in_yellow', { hp: 1, ...opts });
    this.radius = 0.8; this.height = 4; this.cullDist = 450; this.alwaysTick = true;
    this.mode = opts.mode || 'glimpse';
    this.attach();
    this.state = this.mode;
    this.fade = 0; this.gazeT = 0;
    this.ttl = opts.ttl ?? (this.mode === 'unseen' ? 28 : KING.life);
    this.vanishing = false; this.vanishT = 0; this.vanishReason = null;
    this.spotted = false; this.sway = 1; this.headYaw = 0;
    this.applauded = false;
    this.auraActive = false; this.auraEmitT = 0;
    this.rareMoveT = 12 + svc.rng() * 8;
    this._ctl = { sway: 1, headYaw: 0, glare: 0, anim: null };
    this._dreadEv = { id: this.id, kind: 'king_in_yellow', distance: 0, intensity: 0, delta: 0 };
    this._distortEv = { id: this.id, kind: 'king_in_yellow', distance: 0, intensity: 0, active: false };
    this.snapGround(); this.sync();
    this.group.visible = this.mode !== 'unseen';
  }

  isHittable() { return false; }
  wantVisible() { return this.mode !== 'unseen' || this.photoRevealed; }
  hitSpheres(out) { return out; }
  onHit() { return { applied: 0, noEffect: true, killed: false, passThrough: true }; }

  /** Angle (rad) between the camera's forward and the direction to the figure's chest. */
  gazeAngle(fc) {
    const t = this.svc.tmpV.set(this.pos.x - fc.camPos.x, this.pos.y + 2.4 - fc.camPos.y, this.pos.z - fc.camPos.z);
    const l = t.length() || 1;
    return Math.acos(clamp(t.dot(fc.camFwd) / l, -1, 1));
  }

  vanish(reason) {
    if (this.vanishing) return;
    this.vanishing = true;
    this.vanishReason = reason;
    this.vanishT = 0;
    this.clearAura(this.dist);
    this.setState('vanishing', { reason });
  }

  clearAura(d = 999) {
    if (!this.auraActive) return;
    this.auraActive = false;
    this._distortEv.distance = d;
    this._distortEv.intensity = 0;
    this._distortEv.active = false;
    this.svc.bus.emit(E.AUDIO_DISTORT, this._distortEv);
  }

  emitProximityAura(dt, d) {
    if (this.mode === 'unseen' && !this.photoRevealed) return;
    if (d <= KING.auraRange && this.fade > 0.05) {
      const intensity = smoothstep(KING.auraRange, KING.approachVanishDist, d) * this.fade;
      this.auraActive = true;
      this.auraEmitT -= dt;
      if (this.auraEmitT <= 0) {
        const span = 0.25;
        this.auraEmitT = span;
        this._dreadEv.distance = d;
        this._dreadEv.intensity = intensity;
        this._dreadEv.delta = intensity * KING.dreadRate * span;
        this.svc.bus.emit(E.DREAD, this._dreadEv);

        this._distortEv.distance = d;
        this._distortEv.intensity = intensity;
        this._distortEv.active = true;
        this.svc.bus.emit(E.AUDIO_DISTORT, this._distortEv);
      }
    } else if (this.auraActive) {
      this.clearAura(d);
    }
  }

  update(dt, fc) {
    super.update(dt, fc);
    this.ttl -= dt;
    const d = this.distTo(fc.pp.x, fc.pp.z);
    const ang = this.gazeAngle(fc);
    this.angle = ang;
    const tier = fc.tier;

    if (this.vanishing) {
      this.vanishT += dt;
      this.fade = clamp(1 - this.vanishT / KING.fadeOut, 0, 1);
      if (this.fade <= 0) this.svc.despawn(this, this.vanishReason || 'vanish');
      return;
    }

    this.fade = clamp(this.fade + dt / KING.fadeIn, 0, 1);
    this.emitProximityAura(dt, d);

    if (this.mode === 'glimpse') {
      if (!this.spotted && ang < KING.spotDeg * D2R && d < 160) {
        this.spotted = true;
        this.svc.bus.emit(E.SPOTTED, { id: this.id, kind: 'king_in_yellow', distance: d });
        this.sound('cloth', 0.6);
      }
      // Vanishes when approached
      if (d <= KING.approachVanishDist) {
        this.vanish('approached');
        return;
      }
      // Or when looked at directly for tier hold duration
      if (ang < KING.gazeDeg * D2R) {
        this.gazeT += dt;
        if (this.gazeT >= KING.holdByTier[clamp(tier, 0, 3)]) {
          this.vanish('gaze');
          return;
        }
      } else {
        this.gazeT = Math.max(0, this.gazeT - dt * 2);
      }
      // Rarely moves: only snaps facing or takes a tiny shift when completely unseen
      if (ang > 60 * D2R) {
        const want = yawFromDelta(fc.pp.x - this.pos.x, fc.pp.z - this.pos.z);
        if (Math.abs(angleDiff(this.yaw, want)) > 0.4) this.yaw = want;
        this.rareMoveT -= dt;
        if (this.rareMoveT <= 0) {
          this.rareMoveT = 12 + this.svc.rng() * 8;
          const stepA = this.svc.rng() * TAU;
          this.pos.x += Math.cos(stepA) * 0.6;
          this.pos.z += Math.sin(stepA) * 0.6;
          this.snapGround();
        }
      }
      if (fc.W < 0.6 || this.ttl <= 0) this.vanish('timeout');
    } else if (this.mode === 'unseen') {
      if (this.ttl <= 0 || (!fc.fieldCamera && this.stateT > 8) || fc.W < 0.6) this.vanish('timeout');
      this.yaw = yawFromDelta(fc.pp.x - this.pos.x, fc.pp.z - this.pos.z);
    } else {
      // stage
      this.yaw = yawFromDelta(fc.pp.x - this.pos.x, fc.pp.z - this.pos.z);
      if (!this.applauded) { this.applauded = true; this.sound('applause', 1); }
      if (this.ttl <= 0) this.vanish('timeout');
    }
    this.sync();
  }

  animate(dt, t, fc) {
    if (!this.rig) return;
    const shown = this.mode === 'unseen' ? (this.photoRevealed ? 1 : 0) : 1;
    this.group.visible = shown > 0 || this.mode !== 'unseen';
    if (this.mode === 'unseen') this.group.visible = this.photoRevealed;
    this.rig.setFade(this.fade);
    const sway = this.stateT % 9 < 0.6 ? 0.1 : 1.0;
    const c = this._ctl;
    c.sway = sway;
    c.headYaw = this.mode === 'stage' ? Math.sin(t * 0.3) * 0.15 : 0;
    c.glare = fc.glare;
    c.anim = /idle/i;
    this.rig.tick(dt, t, c);
  }

  dispose() {
    this.clearAura(this.dist);
    super.dispose();
  }
}

/** King director: tier>=1, true-noon band (W>=0.85). Prefers elevated ridge positions at distance. */
export class KingDirector {
  constructor(svc) { this.svc = svc; this.day = -1; this.count = 0; this.cool = 6; this.phantomCool = 10; }
  update(dt, fc) {
    const svc = this.svc;
    if (fc.dayIndex !== this.day) { this.day = fc.dayIndex; this.count = 0; }
    this.cool -= dt; this.phantomCool -= dt;
    const tier = fc.tier;
    if (tier < 1 || fc.W < 0.85) return;
    let active = false;
    for (let i = 0; i < svc.list.length; i++) {
      const m = svc.list[i];
      if (m.kind === 'king_in_yellow' && !m.removing && m.mode !== 'stage') { active = true; break; }
    }
    if (active) return;
    if (this.count < KING.quotaByTier[clamp(tier, 0, 3)] && this.cool <= 0 && svc.rng() < dt * 0.06) {
      this.glimpse(fc, true);
      return;
    }
    if (fc.fieldCamera && this.phantomCool <= 0 && svc.rng() < dt * 0.12) this.phantom(fc);
  }

  /** Position at edge of vision: 38-52 deg off view axis, 35-80 m away. */
  edgePos(fc, minD = 35, maxD = 80, minOff = 38, maxOff = 52) {
    const svc = this.svc; const fwdYaw = Math.atan2(fc.camFwd.x, fc.camFwd.z);
    const side = svc.rng() < 0.5 ? -1 : 1;
    const a = fwdYaw + side * (minOff + svc.rng() * (maxOff - minOff)) * D2R;
    const d = minD + svc.rng() * (maxD - minD);
    return new THREE.Vector3(fc.pp.x + Math.sin(a) * d, 0, fc.pp.z + Math.cos(a) * d);
  }

  /** Prefer elevated distant ridge crests (65..135 m away) when spawning naturally. */
  ridgePos(fc) {
    const svc = this.svc; const env = svc.env;
    const fwdYaw = Math.atan2(fc.camFwd.x, fc.camFwd.z);
    let bestX = fc.pp.x + 70, bestZ = fc.pp.z, bestScore = -1e9;
    for (let i = 0; i < 10; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const a = fwdYaw + side * (32 + svc.rng() * 35) * D2R;
      const d = 65 + svc.rng() * 70;
      const x = fc.pp.x + Math.sin(a) * d, z = fc.pp.z + Math.cos(a) * d;
      const h = env.ground(x, z);
      const ridgeBonus = env.region(x, z) === 'ridge' ? 12 : 0;
      const score = h + ridgeBonus;
      if (score > bestScore) { bestScore = score; bestX = x; bestZ = z; }
    }
    return new THREE.Vector3(bestX, 0, bestZ);
  }

  glimpse(fc, preferRidge = false) {
    this.count++;
    this.cool = 25 + this.svc.rng() * 20;
    const pos = preferRidge ? this.ridgePos(fc) : this.edgePos(fc);
    return this.svc.spawn('king_in_yellow', pos, { mode: 'glimpse' });
  }
  phantom(fc) {
    this.phantomCool = 40 + this.svc.rng() * 30;
    return this.svc.spawn('king_in_yellow', this.edgePos(fc, 28, 55, 0, 14), { mode: 'unseen' });
  }
  stage(position, ttl = 30) {
    return this.svc.spawn('king_in_yellow', new THREE.Vector3(position.x ?? position[0], 0, position.z ?? position[2]), { mode: 'stage', ttl });
  }
}

export { TAU };
