import * as THREE from 'three';
import { Monster } from './monster.js';
import { isSeenByPlayer } from './perception.js';
import { E } from './events.js';
import { angleDiff, clamp, yawFromDelta, mulberry32, raySphere } from './util.js';

/**
 * HOLLOW SAINTS (GDD 7.2 + Weeping-Angel daylight rules).
 * States: dormant -> frozen | approach -> attack -> recover | shattered.
 *  - Frozen while inside the player's view frustum and not occluded ('seen'), OR when player is in shade ('shade'),
 *    saint is inside the lantern cone ('lantern') or a shade bubble ('bubble'), or sun is down ('sun').
 *  - Advance ONLY when unseen & lit, in lurches (4 m per 1.0 s, 0.6 s pause) with a stone-grind cue event ('grind')
 *    and small micro-rotations between frames.
 *  - HP 400, eye crack weak point x2.5, grab reach 1.8 m / 40 dmg + knockdown. Shattered saints drop a Halo Shard.
 */
export const SAINT = {
  hp: 400,
  lurch: 4,
  lurchSec: 1.0,
  pauseSec: 0.6,
  reach: 1.8,
  windupSec: 0.25,
  recoverSec: 1.0,
  damage: 40,
  grabCd: 2.0,
  litThreshold: 0.35,
  wakeDist: 60,
  wakeW: 0.5,
  chaseDist: 160,
  sightFreezeDist: 140,
};

export class HollowSaint extends Monster {
  constructor(svc, opts = {}) {
    super(svc, 'hollow_saint', { hp: SAINT.hp, ...opts });
    this.radius = 0.7; this.height = 2.6; this.cullDist = 650;
    this.cluster = opts.cluster || null; this.slot = opts.slot ?? 0;
    this.pose = opts.pose ?? this.slot % 3;
    this.attach({ pose: this.pose });
    this.home = this.pos.clone(); this.homeYaw = this.yaw;
    this.state = opts.state || 'dormant';
    this.frozen = true; this.frozenCause = 'sun';
    this.phase = 'lurch'; this.phaseT = 0; this.lurchLen = 0;
    this.lurchDir = new THREE.Vector3(); this.lurchFrom = new THREE.Vector3(); this.progress = 0;
    this.grabCd = 0; this.flash = 0; this.glow = 0;
    this.microT = 0; this.microYaw = 0; this.microRoll = 0; this.microPitch = 0;
    this.strikeDone = false;
    this._ctl = {
      glow: 0.1, lean: 0, pitch: 0, bob: 0, frozen: true,
      microYaw: 0, microRoll: 0, microPitch: 0, attackPhase: null,
    };
    this.snapGround(); this.sync();
  }

  hitSpheres(out) {
    const p = this.pos, c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    out.push({ x: p.x, y: p.y + 0.85, z: p.z, r: 0.72, weak: false }, { x: p.x, y: p.y + 1.7, z: p.z, r: 0.42, weak: false });
    const e = this.rig?.eyeLocal;
    const ex = e ? e.x : 0, ey = e ? e.y : 2.28, ez = e ? e.z : 0.19;
    out.push({ x: p.x + ex * c + ez * s, y: p.y + ey, z: p.z - ex * s + ez * c, r: 0.26, weak: true });
    return out;
  }

  /** Shade / lantern / bubble / night freeze reason (independent of camera gaze). */
  shadeReason(fc) {
    const env = this.svc.env;
    if (fc.pExposure <= SAINT.litThreshold || fc.pShade) return 'shade';
    if (env.inLantern(this.pos.x, this.pos.y + 1.2, this.pos.z, 0.5)) return 'lantern';
    if (env.inBubble(this.pos.x, this.pos.y + 1.2, this.pos.z, 0.5)) return 'bubble';
    if (fc.W < 0.15) return 'sun';
    return null;
  }

  /** Full freeze check: shade/lantern/bubble/sun OR inside player's view frustum and not occluded. */
  frozenReason(fc) {
    const shade = this.shadeReason(fc);
    if (shade) return shade;
    if (isSeenByPlayer(this.pos, this.height, 0.9, fc, this.svc.env, SAINT.sightFreezeDist)) return 'seen';
    return null;
  }

  setFrozen(cause) {
    const f = cause != null;
    if (f === this.frozen && cause === this.frozenCause) return;
    const changed = f !== this.frozen;
    this.frozen = f;
    this.frozenCause = cause;
    if (changed) {
      this.svc.bus.emit(E.FROZEN, { id: this.id, kind: 'hollow_saint', frozen: f, cause: cause || 'unseen' });
      if (f) this.sound('freeze', 0.6);
    }
  }

  beginLurch(fc, d) {
    this.phase = 'lurch';
    this.phaseT = 0;
    this.lurchFrom.copy(this.pos);
    this.progress = 0;
    this.yaw = yawFromDelta(fc.pp.x - this.pos.x, fc.pp.z - this.pos.z);
    this.lurchDir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    this.lurchLen = d < SAINT.lurch + 0.3 ? Math.max(0, d - 1.2) : SAINT.lurch;
    this.sound('grind', 1);
  }

  stepMicroRotations(dt) {
    this.microT -= dt;
    if (this.microT <= 0) {
      this.microT = 0.08 + this.svc.rng() * 0.07;
      const r1 = this.svc.rng() - 0.5;
      const r2 = this.svc.rng() - 0.5;
      const r3 = this.svc.rng() - 0.5;
      this.microYaw = r1 * 0.22;
      this.microRoll = r2 * 0.09;
      this.microPitch = r3 * 0.07;
      this.yaw += r1 * 0.08;
    }
  }

  update(dt, fc) {
    super.update(dt, fc);
    this.grabCd = Math.max(0, this.grabCd - dt);
    this.flash = Math.max(0, this.flash - dt);
    const d = this.distTo(fc.pp.x, fc.pp.z);
    const shade = this.shadeReason(fc);

    if (this.state === 'dormant') {
      if (!shade && fc.W > SAINT.wakeW && d < SAINT.wakeDist) {
        const seen = this.frozenReason(fc);
        if (seen) { this.setFrozen(seen); this.setState('frozen', { cause: seen }); }
        else { this.setFrozen(null); this.beginLurch(fc, d); this.setState('approach'); }
      } else {
        this.setFrozen(shade || 'sun');
      }
      return;
    }

    if (d > SAINT.chaseDist * 1.5) {
      this.setFrozen(shade || 'sun');
      this.setState('dormant');
      return;
    }

    const cause = this.frozenReason(fc);
    if (cause) {
      this.setFrozen(cause);
      if (this.state !== 'frozen') this.setState('frozen', { cause });
      return; // weeping-angel freeze: instantly locked mid-pose, no timers or rotations advance
    }

    // Unseen and lit!
    this.setFrozen(null);
    if (this.state === 'frozen' || this.state === 'awake') {
      this.setState('approach');
      if (this.phase !== 'lurch' || this.lurchLen <= 0) this.beginLurch(fc, d);
    }

    this.stepMicroRotations(dt);

    if (this.state === 'attack') {
      if (!this.strikeDone && this.stateT >= SAINT.windupSec) {
        this.strikeDone = true;
        if (d <= SAINT.reach + 0.6) {
          this.svc.env.hurtPlayer(SAINT.damage, 'hollow_saint', { knockdown: 1.5 });
          this.svc.bus.emit(E.ATTACK, { id: this.id, kind: 'hollow_saint', phase: 'strike', damage: SAINT.damage });
          this.sound('grab', 1);
        }
        this.grabCd = SAINT.grabCd;
        this.setState('recover');
      }
      this.sync();
      return;
    }

    if (this.state === 'recover') {
      if (this.stateT >= SAINT.recoverSec) {
        this.setState('approach');
        this.beginLurch(fc, d);
      }
      this.sync();
      return;
    }

    // 'approach' state: advance when unseen with stone-grind cue
    if (d <= SAINT.reach && this.grabCd <= 0) {
      this.strikeDone = false;
      this.yaw = yawFromDelta(fc.pp.x - this.pos.x, fc.pp.z - this.pos.z);
      this.setState('attack');
      this.svc.bus.emit(E.ATTACK, { id: this.id, kind: 'hollow_saint', phase: 'windup' });
      this.sound('grind', 0.9);
      this.sync();
      return;
    }

    this.phaseT += dt;
    if (this.phase === 'pause') {
      if (this.phaseT >= SAINT.pauseSec) this.beginLurch(fc, d);
    } else {
      const u = clamp(this.phaseT / SAINT.lurchSec, 0, 1);
      const e = u * u * (3 - 2 * u);
      const prev = this.progress;
      this.progress = e;
      const stepLen = (e - prev) * this.lurchLen;
      const nx = this.pos.x + this.lurchDir.x * stepLen;
      const nz = this.pos.z + this.lurchDir.z * stepLen;
      if (this.canStand(nx, nz)) { this.pos.x = nx; this.pos.z = nz; this.snapGround(); }
      if (u >= 1) { this.phase = 'pause'; this.phaseT = 0; }
    }
    this.separate();
    this.sync();
  }

  canStand(x, z) { return Math.abs(this.svc.env.ground(x, z) - this.pos.y) < 2.2; }

  separate() {
    for (let i = 0; i < this.svc.saints.length; i++) {
      const o = this.svc.saints[i];
      if (o === this || o.dead) continue;
      const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z;
      const dd = Math.hypot(dx, dz);
      if (dd > 0 && dd < 1.3) {
        const k = (1.3 - dd) * 0.5 / dd;
        this.pos.x += dx * k; this.pos.z += dz * k;
      }
    }
  }

  animate(dt, t) {
    if (!this.rig) return;
    const lurching = !this.frozen && this.phase === 'lurch' && (this.state === 'approach' || this.state === 'awake');
    const k = Math.floor(t * 12);
    let lean = 0, pitch = 0, bob = 0;
    if (lurching) {
      const u = clamp(this.phaseT / SAINT.lurchSec, 0, 1);
      lean = Math.sin(k * 2.1) * 0.05;
      pitch = Math.sin(u * Math.PI) * 0.12;
      bob = Math.sin(u * Math.PI) * 0.05;
    } else if (this.state === 'attack') {
      pitch = -0.15;
    }
    this.glow = this.state === 'dormant' ? 0.1 : this.frozen ? 0.25 : 1;
    if (this.flash > 0) this.glow = 1.6;

    const c = this._ctl;
    c.glow = this.glow;
    c.lean = lean;
    c.pitch = pitch;
    c.bob = bob;
    c.frozen = this.frozen;
    c.microYaw = this.microYaw;
    c.microRoll = this.microRoll;
    c.microPitch = this.microPitch;
    c.attackPhase = this.state === 'attack' ? 'windup' : null;
    this.rig.tick(dt, t, c);
    this.sync();
  }

  onHit(h) {
    if (this.dead) return { applied: 0, noEffect: true, killed: false };
    this.flash = 0.25;
    if (this.state === 'dormant') this.setState('approach');
    return super.onHit(h);
  }

  kill() {
    this.dead = true;
    this.setState('shattered');
    this.svc.shatter(this.pos, this.rig?.root);
    const inv = this.svc.ctx.state.inventory;
    inv.haloShards = (inv.haloShards | 0) + 1;
    this.svc.bus.emit(E.TOAST, { text: 'Halo Shard recovered', ms: 3000 });
    this.sound('shatter', 1.4);
    if (this.cluster) this.cluster.dead.add(this.slot);
    this.svc.despawn(this, 'shattered');
  }
}

/** Dormant clusters: statues exist only while the player is within spawnDist; destroyed slots stay destroyed. */
export const SAINT_CLUSTERS = [
  { id: 'fallen_field', x: -250, z: -400, n: 6, r: 22 }, { id: 'ridge_a', x: 365, z: -380, n: 5, r: 16 }, { id: 'ridge_b', x: 560, z: -300, n: 4, r: 14 },
  { id: 'barrow_east', x: -10, z: 330, n: 3, r: 10 }, { id: 'steppe_cairn', x: 230, z: 520, n: 4, r: 12 }, { id: 'wood_edge', x: -190, z: -150, n: 3, r: 10 },
];

export class SaintDirector {
  constructor(svc) {
    this.svc = svc;
    this.clusters = SAINT_CLUSTERS.map((c) => ({ ...c, dead: new Set(), members: [] }));
    this.spawnDist = 420; this.despawnDist = 560; this.acc = 0;
  }
  update(dt, fc) {
    this.acc += dt; if (this.acc < 0.5) return; this.acc = 0;
    for (let ci = 0; ci < this.clusters.length; ci++) {
      const c = this.clusters[ci];
      const d = Math.hypot(c.x - fc.pp.x, c.z - fc.pp.z);
      if (!c.members.length && d < this.spawnDist) this.populate(c);
      else if (c.members.length && d > this.despawnDist) {
        for (let i = 0; i < c.members.length; i++) this.svc.despawn(c.members[i], 'streamed');
        c.members.length = 0;
      } else if (c.members.length) {
        // In-place compaction (zero per-frame allocations)
        let w = 0;
        for (let i = 0; i < c.members.length; i++) {
          if (!c.members[i].removing) c.members[w++] = c.members[i];
        }
        c.members.length = w;
      }
    }
  }
  populate(c) {
    const rng = mulberry32(c.x * 73856093 ^ c.z * 19349663);
    const Vector3 = THREE.Vector3;
    for (let i = 0; i < c.n; i++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * c.r, yaw = rng() * Math.PI * 2;
      if (c.dead.has(i)) continue;
      const m = this.svc.spawn('hollow_saint', new Vector3(c.x + Math.cos(a) * r, 0, c.z + Math.sin(a) * r), { yaw, cluster: c, slot: i, persistent: true });
      c.members.push(m);
    }
  }
}

export { raySphere, angleDiff };
