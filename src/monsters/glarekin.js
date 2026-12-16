import * as THREE from 'three';
import { Monster } from './monster.js';
import { E } from './events.js';
import { clamp, damp, yawFromDelta, smoothstep, TAU } from './util.js';
import { Perception } from './perception.js';

/**
 * GLAREKIN (GDD 7.3). Fast glare-dwelling pack hunters (3 per pack), active W>=0.35, dissolve at W<0.3.
 * States: idle -> stalk -> approach -> attack (windup -> pounce) -> recover -> stalk | flee_shade | dissolve.
 *  - Visible only where glare is high (env.glareAt >= 0.35), through goggles, for 2 s after a carbine rune flash, or in photos.
 *  - Skittering crawl with jitter, pulsing spiked corona, telegraphed pounce attack, fears shade/lantern.
 */
export const GLAREKIN = {
  hp: 30,
  speed: 9,
  leap: 6,
  bite: 15,
  biteCd: 1.1,
  windupSec: 0.25,
  pounceSec: 0.38,
  hitboxStart: 0.14,
  recoverSec: 0.65,
  fleeSec: 2.2,
  activeW: 0.35,
  dissolveW: 0.3,
  visThreshold: 0.35,
};

export class Glarekin extends Monster {
  constructor(svc, opts = {}) {
    super(svc, 'glarekin', { hp: GLAREKIN.hp, ...opts });
    this.radius = 0.55; this.height = 1.1; this.cullDist = 260;
    this.pack = opts.pack || null; this.slot = opts.slot ?? 0;
    this.seed = opts.seed ?? svc.rng() * TAU;
    this.attach();
    this.state = 'stalk';
    this.vis = 0; this.visTarget = 0;
    this.angle = opts.angle ?? svc.rng() * TAU;
    this.orbitR = 14 + svc.rng() * 6;
    this.biteCd = 0; this.pounceHit = false;
    this.leapFrom = new THREE.Vector3(); this.leapTo = new THREE.Vector3();
    this.percep = new Perception({ sightRange: 100, fovDeg: 360, hearScale: 1.2, rise: 3, fall: 0.15, eyeH: 0.8 });
    this.dissolveT = -1; this.dissolveReason = null; this.fade = 1;
    this.run = 0; this.jitter = 0.35; this.coronaPulse = 1; this.spotted = false;
    this.attackPhase = null; this.skitterSoundT = 0;
    this._ctl = {
      vis: 0, goggle: 0, fade: 1, run: 0, pulse: 1, jitter: 0.35,
      attackPhase: null, attackProgress: 0, anim: null,
    };
    this.snapGround(); this.sync();
  }

  hitSpheres(out) { out.push({ x: this.pos.x, y: this.pos.y + 0.5, z: this.pos.z, r: 0.5, weak: false }); return out; }
  isHittable() { return !this.dead && this.vis > 0.5 && this.dissolveT < 0; }

  dissolve(reason) {
    if (this.dissolveT < 0) {
      this.dissolveT = 0;
      this.dissolveReason = reason;
      this.setState('dissolve', { reason });
    }
  }

  onState(next) {
    if (next === 'attack') {
      this.attackPhase = 'windup';
      this.pounceHit = false;
      this.svc.bus.emit(E.ATTACK, { id: this.id, kind: 'glarekin', phase: 'windup' });
      this.sound('leap', 0.8);
    } else if (next === 'recover') {
      this.attackPhase = null;
      this.svc.bus.emit(E.ATTACK, { id: this.id, kind: 'glarekin', phase: 'recover' });
    } else {
      this.attackPhase = null;
    }
  }

  rush() {
    if (this.state === 'stalk' || this.state === 'idle') this.setState('approach');
  }

  update(dt, fc) {
    super.update(dt, fc);
    const env = this.svc.env;
    this.biteCd = Math.max(0, this.biteCd - dt);
    this.skitterSoundT = Math.max(0, this.skitterSoundT - dt);

    // Visibility: glare at position, goggles, rune flash, photo
    const g = env.glareAt(this.svc.tmpV2.set(this.pos.x, this.pos.y + 0.6, this.pos.z));
    const goggles = fc.goggles ? 1 : 0;
    this.visTarget = Math.max(g >= GLAREKIN.visThreshold ? g : g * 0.6, goggles, fc.runeFlash > 0 ? 1 : 0, this.photoRevealed ? 1 : 0);

    if (this.dissolveT >= 0) {
      this.dissolveT += dt;
      this.fade = 1 - clamp(this.dissolveT / 1.2, 0, 1);
      if (this.fade <= 0) this.svc.despawn(this, this.dissolveReason || 'dissolve');
      this.sync();
      return;
    }
    if (fc.W < GLAREKIN.dissolveW) { this.dissolve('dawn'); return; }

    const d = this.distTo(fc.pp.x, fc.pp.z);
    this.percep.update(dt, this.pos, this.yaw, fc, env);
    if (!this.spotted && d < 70 && (fc.pLit || this.percep.aware > 0.5)) {
      this.spotted = true;
      this.svc.bus.emit(E.SPOTTED, { id: this.id, kind: 'glarekin', distance: d });
      this.svc.bus.emit(E.HUNTING, { id: this.id, kind: 'glarekin', on: true });
    }

    // Lantern repels into flee_shade state
    if (env.inLantern(this.pos.x, this.pos.y + 0.6, this.pos.z, 4) && this.state !== 'flee_shade') {
      this.setState('flee_shade');
    }

    const exposed = fc.pExposure > 0.3 && !fc.pShade;

    switch (this.state) {
      case 'flee_shade': {
        this.jitter = 1.0;
        this.flee(dt, fc);
        if (this.stateT >= GLAREKIN.fleeSec && !env.inLantern(this.pos.x, this.pos.y + 0.6, this.pos.z, 4)) {
          this.setState('stalk');
        }
        break;
      }
      case 'attack': {
        this.updateAttack(dt, fc, d);
        break;
      }
      case 'recover': {
        this.jitter = 0.6;
        this.moveAway(dt, fc, 0.75);
        if (this.stateT >= GLAREKIN.recoverSec) this.setState('stalk');
        break;
      }
      case 'approach': {
        this.jitter = 0.95;
        this.updateApproach(dt, fc, d);
        break;
      }
      case 'idle': {
        this.jitter = 0.2;
        if (exposed) this.setState('stalk');
        break;
      }
      case 'stalk':
      default: {
        this.jitter = exposed ? 0.5 : 0.25;
        const wantR = exposed ? this.orbitR : 28;
        this.angle += (GLAREKIN.speed * 0.7 / Math.max(wantR, 6)) * dt * (this.slot % 2 ? 1 : -1);
        const jitR = Math.sin(fc.t * 11 + this.seed) * 1.4;
        const tx = fc.pp.x + Math.cos(this.angle) * (wantR + jitR);
        const tz = fc.pp.z + Math.sin(this.angle) * (wantR + jitR);
        this.moveTo(tx, tz, GLAREKIN.speed * (d > wantR + 6 ? 1 : 0.72), dt);
        if (!exposed && d > 26 && this.stateT > 6) this.setState('idle');
        break;
      }
    }
    this.sync();
  }

  moveTo(tx, tz, speed, dt) {
    const dx = tx - this.pos.x, dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return true;
    const s = Math.min(d, speed * dt);
    const env = this.svc.env;
    // Subtle lateral skitter weave
    const ux = dx / d, uz = dz / d;
    const jit = Math.sin(this.stateT * 19 + this.seed) * 0.22 * this.jitter;
    const wx = ux - uz * jit, wz = uz + ux * jit;
    const wl = Math.hypot(wx, wz) || 1;
    const nx = this.pos.x + (wx / wl) * s, nz = this.pos.z + (wz / wl) * s;
    if (env.isShade(nx, nz, env.ground(nx, nz) + 0.6)) {
      this.angle += 0.35;
      return false;
    }
    this.pos.x = nx; this.pos.z = nz; this.snapGround();
    this.yaw = yawFromDelta(dx, dz);
    this.run = 1;
    if (this.skitterSoundT <= 0 && speed >= GLAREKIN.speed * 0.65) {
      this.skitterSoundT = 0.7 + this.svc.rng() * 0.6;
      this.sound('skitter', 0.4);
    }
    return true;
  }

  moveAway(dt, fc, k = 1) {
    const dx = this.pos.x - fc.pp.x, dz = this.pos.z - fc.pp.z;
    const d = Math.hypot(dx, dz) || 1;
    this.moveTo(this.pos.x + dx / d * 10, this.pos.z + dz / d * 10, GLAREKIN.speed * k, dt);
  }

  flee(dt, fc) {
    const c = this.svc.env.lanternCone();
    if (c) {
      const dx = this.pos.x - c.pos.x, dz = this.pos.z - c.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      this.moveTo(this.pos.x + dx / d * 8, this.pos.z + dz / d * 8, GLAREKIN.speed, dt);
    } else {
      this.moveAway(dt, fc, 1);
    }
  }

  updateApproach(dt, fc, d) {
    if (fc.pShade || fc.pExposure < 0.2) { this.setState('stalk'); return; }
    const ok = this.moveTo(fc.pp.x, fc.pp.z, GLAREKIN.speed, dt);
    if (!ok && this.stateT > 1.2) { this.setState('flee_shade'); return; }
    if (d <= GLAREKIN.leap && this.biteCd <= 0) {
      this.leapFrom.copy(this.pos);
      this.leapTo.set(fc.pp.x, fc.pp.y, fc.pp.z);
      this.yaw = yawFromDelta(fc.pp.x - this.pos.x, fc.pp.z - this.pos.z);
      this.setState('attack');
      return;
    }
    if (this.stateT > 8) this.setState('stalk');
  }

  updateAttack(dt, fc, d) {
    const wind = GLAREKIN.windupSec;
    const pounceDur = GLAREKIN.pounceSec;
    if (this.stateT < wind) {
      this.attackPhase = 'windup';
      this.jitter = 1.1;
      this.yaw = yawFromDelta(fc.pp.x - this.pos.x, fc.pp.z - this.pos.z);
      this.leapTo.set(fc.pp.x, fc.pp.y, fc.pp.z);
      return;
    }
    const pt = this.stateT - wind;
    if (pt < pounceDur) {
      if (this.attackPhase !== 'pounce') {
        this.attackPhase = 'pounce';
        this.svc.bus.emit(E.ATTACK, { id: this.id, kind: 'glarekin', phase: 'pounce' });
      }
      this.jitter = 0.2;
      const u = clamp(pt / pounceDur, 0, 1);
      this.pos.lerpVectors(this.leapFrom, this.leapTo, u);
      this.pos.y += Math.sin(u * Math.PI) * 1.35;
      if (!this.pounceHit && pt >= GLAREKIN.hitboxStart) {
        const curD = this.distTo(fc.pp.x, fc.pp.z);
        if (curD < 2.2 && !fc.pShade) {
          this.pounceHit = true;
          this.svc.env.hurtPlayer(GLAREKIN.bite, 'glarekin', {});
          this.svc.bus.emit(E.ATTACK, { id: this.id, kind: 'glarekin', phase: 'strike', damage: GLAREKIN.bite });
          this.sound('bite', 1);
        }
      }
      return;
    }
    this.biteCd = GLAREKIN.biteCd + 1.5;
    this.snapGround();
    this.setState('recover');
  }

  animate(dt, t, fc) {
    if (!this.rig) return;
    this.vis = damp(this.vis, this.visTarget, this.visTarget > this.vis ? 14 : 5, dt);
    this.run = damp(this.run, 0, 6, dt);

    // Corona pulse: eerie solar heartbeat, flares sharply during pounce windup
    const basePulse = 0.72 + 0.32 * Math.sin(t * 7.5 + this.seed) + 0.14 * Math.sin(t * 19 + this.seed * 2);
    this.coronaPulse = this.state === 'attack' ? 1.9 : this.state === 'approach' ? basePulse * 1.3 : basePulse;

    const c = this._ctl;
    c.vis = this.vis;
    c.goggle = fc.goggles ? 1 : 0;
    c.fade = this.fade;
    c.run = this.run;
    c.pulse = this.coronaPulse;
    c.jitter = this.jitter;
    c.attackPhase = this.attackPhase;
    c.attackProgress = this.attackPhase === 'windup'
      ? clamp(this.stateT / GLAREKIN.windupSec, 0, 1)
      : this.attackPhase === 'pounce'
        ? clamp((this.stateT - GLAREKIN.windupSec) / GLAREKIN.pounceSec, 0, 1)
        : 0;
    c.anim = this.attackPhase === 'pounce' ? /leap|bite/i : this.state === 'stalk' ? /stalk|walk|idle/i : /sprint|run/i;
    this.rig.tick(dt, t, c);
  }

  onHit(h) {
    if (!this.isHittable()) return { applied: 0, noEffect: true, killed: false, passThrough: true };
    const dmg = h.damage;
    this.hp -= dmg;
    const killed = this.hp <= 0;
    if (killed) {
      this.dead = true;
      this.sound('shriek', 1);
      this.dissolve('killed');
    }
    return { applied: dmg, noEffect: false, killed, damage: dmg };
  }

  dispose() {
    if (!this.dead && this.spotted) this.svc.bus.emit(E.HUNTING, { id: this.id, kind: 'glarekin', on: false });
    super.dispose();
  }
}

const _rushCandidates = [];

/** Pack director: one pack (3) at a time (two on the ridge); one member pounces at a time, 3 to 6 s apart. Zero per-frame allocations. */
export class GlarekinDirector {
  constructor(svc) { this.svc = svc; this.packs = []; this.cool = 20; this.nextRush = 6; }
  update(dt, fc) {
    const svc = this.svc;
    this.cool -= dt;

    // In-place compaction of packs and members (zero per-frame allocations)
    let pw = 0;
    for (let i = 0; i < this.packs.length; i++) {
      const p = this.packs[i];
      let mw = 0;
      for (let j = 0; j < p.members.length; j++) {
        const m = p.members[j];
        if (!m.removing && !m.dead) p.members[mw++] = m;
      }
      p.members.length = mw;
      if (mw > 0) this.packs[pw++] = p;
    }
    this.packs.length = pw;

    const region = svc.env.region(fc.pp.x, fc.pp.z);
    const maxPacks = region === 'ridge' ? 2 : 1;
    if (fc.W >= GLAREKIN.activeW + 0.02 && fc.pLit && this.packs.length < maxPacks && this.cool <= 0) {
      const rate = (region === 'ridge' ? 1 / 30 : region === 'wood' ? 1 / 240 : 1 / 80) * smoothstep(0.35, 0.8, fc.W);
      if (svc.rng() < rate * dt * 4) this.spawnPack(fc);
    }

    for (let i = 0; i < this.packs.length; i++) {
      const p = this.packs[i];
      let busy = false;
      let allFar = true;
      _rushCandidates.length = 0;

      for (let j = 0; j < p.members.length; j++) {
        const m = p.members[j];
        if (m.state === 'stalk' && fc.W < GLAREKIN.dissolveW) m.dissolve('dawn');
        if (m.state === 'approach' || m.state === 'attack') busy = true;
        if (m.state === 'stalk' && m.dist < 45) _rushCandidates.push(m);
        if (m.dist <= 170) allFar = false;
      }

      p.rushT = (p.rushT ?? svc.rng() * 4 + 4) - dt;
      if (p.rushT <= 0 && !busy && fc.pLit) {
        if (_rushCandidates.length) {
          const m = _rushCandidates[Math.floor(svc.rng() * _rushCandidates.length)];
          p.attacker = m;
          m.rush();
        }
        p.rushT = 3 + svc.rng() * 3;
      }
      if (allFar) {
        for (let j = 0; j < p.members.length; j++) svc.despawn(p.members[j], 'streamed');
      }
    }
  }

  spawnPack(fc, opts = {}) {
    const svc = this.svc;
    this.cool = 50 + svc.rng() * 40;
    const sd = svc.env.sunDir();
    const toSun = Math.atan2(sd.z, sd.x);
    const base = opts.angle ?? (svc.rng() < 0.45 ? toSun + (svc.rng() - 0.5) * 0.9 : svc.rng() * TAU);
    const dist = opts.dist ?? 45 + svc.rng() * 25;
    const pack = { members: [], attacker: null, rushT: undefined };
    this.packs.push(pack);
    for (let i = 0; i < (opts.count ?? 3); i++) {
      const a = base + (i - 1) * 0.35;
      const x = fc.pp.x + Math.cos(a) * dist, z = fc.pp.z + Math.sin(a) * dist;
      const m = svc.spawn('glarekin', new THREE.Vector3(x, 0, z), { pack, slot: i, angle: a });
      pack.members.push(m);
    }
    return pack;
  }
}
