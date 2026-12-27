import * as THREE from 'three';
import { Monster } from './monster.js';
import { Perception, isSeenByPlayer } from './perception.js';
import { E } from './events.js';
import { pickRiddle, matchAnswer } from './riddles.js';
import { angleDiff, clamp, damp, yawFromDelta, lerp, radialTexture, D2R } from './util.js';
import { setState } from '../core/state.js';
import { SWEEP, sweepTravel, stumbleTravel } from './wifeRig.js';

/**
 * THE NOONWIFE (GDD 7.1). States:
 *   omen -> sighting -> approach -> riddle -> resolved | hunt <-> attack -> recover | standoff -> leaving
 * - Glides without walking; robe hem sways via vertex shader (onBeforeCompile), stillness when player looks at her,
 *   fast unnatural lurch when unseen; head/veil slowly tracks player.
 * - Telegraphed scythe-sweep lunge (windup -> lunge hitbox window -> recover).
 * - Cannot enter shade / lantern cone / shade bubble: circles at the edge for 20 s then leaves.
 */
export const NOONWIFE = {
  omen: [45, 60],
  sightingHold: [6, 10],
  approachSpeed: 1.1,
  // hunt speeds, m/s, wheat / bare: watched she keeps coming at her stalk, unwatched she builds up to the run
  unwatchedWheat: 4.6,
  unwatchedBare: 3.8,
  watchedWheat: 1.2,
  watchedBare: 1.0,
  gather: 2.4, // m/s^2 up to the run, and twice that and more back down when looked at
  paceSpeed: 0.85,
  strikeDist: 3.0, // she comes this close and no closer: the crescent needs the room
  knockback: 1.5, // m, in two stumbling steps, when she is shot
  stopDist: 6,
  huntWheat: 7,
  huntBare: 3,
  lungeTriggerDist: 3.8,
  windupSec: 0.55,
  lungeSec: 0.25,
  hitboxStart: 0.1, // seconds into the lunge: with a 0.8 s wind-up the blade crosses the player 0.95 s after it starts
  hitboxEnd: 0.22,
  recoverSec: 0.75,
  attackCd: 1.1,
  reach: 2.2,
  hitReach: 3.3,
  damage: 35,
  riddleSec: 20,
  standoffSec: 20,
  loseSec: 12,
  turn: 4,
  gazeCos: Math.cos(34 * D2R),
};

export class Noonwife extends Monster {
  constructor(svc, opts = {}) {
    super(svc, 'noonwife', { hp: 1e9, ...opts });
    this.radius = 0.55; this.height = 3.2; this.cullDist = 700; this.bulletsPass = true; this.alwaysTick = true;
    this.omenDur = opts.omenDur ?? (NOONWIFE.omen[0] + svc.rng() * (NOONWIFE.omen[1] - NOONWIFE.omen[0]));
    this.hold = NOONWIFE.sightingHold[0] + svc.rng() * (NOONWIFE.sightingHold[1] - NOONWIFE.sightingHold[0]);
    this.percep = new Perception({ sightRange: 70, fovDeg: 200, hearScale: 1.6, rise: 3, fall: 0.25, eyeH: 3.0 });
    this.riddle = null; this.answered = false; this.attackCd = 0; this.standoffT = 0; this.huntT = 0;
    this.headYaw = 0; this.headTilt = 0; this.dissolve = 0; this.bow = 0; this.provoked = false;
    this.leaveReason = null; this.preHuntState = null; this.firstSeen = false;
    this.lookedAt = false; this.lurching = false; this.still = false;
    this.attackPhase = null; this.attackProgress = 0; this.lungeHit = false;
    this.lungeDirX = 0; this.lungeDirZ = 1;
    this.speed = 0; this.paceDir = 1; this.paceT = 0; this.sweepT = 0; this.leaveFrom = 0;
    this._ground = (x, z) => this.svc.env.ground(x, z);

    // Pre-allocated trail ring buffer (zero per-frame allocations)
    this._trailPool = [];
    for (let i = 0; i < 14; i++) this._trailPool.push({ x: 0, z: 0, age: 0 });
    this.disturber = { id: this.id, x: this.pos.x, z: this.pos.z, radius: 1.5, dx: 0, dz: 1, strength: 0, trail: [], line: null, kind: 'noonwife' };
    this._lineObj = { x2: 0, z2: 0, progress: 0 };
    this._ctl = {
      sway: 1, headYaw: 0, headTilt: 0, glow: 1, bow: 0, dissolve: 0,
      goggles: false, sickleRaise: 0, still: false, lurch: false,
      attackPhase: null, attackProgress: 0, anim: null,
    };

    this.attach();
    this.group.visible = false;
    svc.api.wheatDisturbers.push(this.disturber);
    this.state = 'omen';
    svc.bus.emit(E.STATE, { id: this.id, kind: 'noonwife', from: 'init', to: 'omen' });
    if (opts.state && opts.state !== 'omen') this.setState(opts.state);
  }

  onState(next) {
    if (next !== 'omen' && this.group && !this._culled) this.group.visible = true;
    if (next === 'hunt') {
      this.attackPhase = null;
      this.svc.bus.emit(E.HUNTING, { id: this.id, kind: 'noonwife', on: true });
    } else if (next === 'attack') {
      this.attackPhase = 'windup';
      this.attackProgress = 0;
      this.lungeHit = false;
      this.sweepT = 0; this.speed = 0;
      this.still = false;
      this.lurching = false;
      this.svc.bus.emit(E.ATTACK, { id: this.id, kind: 'noonwife', phase: 'windup' });
      this.sound('windup', 1.0);
    } else if (next === 'recover') {
      this.attackPhase = 'recover';
      this.attackProgress = 0;
      this.attackCd = NOONWIFE.attackCd;
      this.svc.bus.emit(E.ATTACK, { id: this.id, kind: 'noonwife', phase: 'recover' });
    } else {
      this.attackPhase = null;
      this.attackProgress = 0;
    }
  }

  endHuntEvent() { this.svc.bus.emit(E.HUNTING, { id: this.id, kind: 'noonwife', on: false }); }

  hitSpheres(out) {
    for (const y of [0.7, 1.7, 2.8]) out.push({ x: this.pos.x, y: this.pos.y + y, z: this.pos.z, r: y > 2.5 ? 0.3 : 0.55, weak: false });
    return out;
  }

  /** Bullets pass through her. */
  onHit() { return { applied: 0, noEffect: true, killed: false, passThrough: true }; }
  isHittable() { return this.group?.visible && this.state !== 'omen'; }
  wantVisible() { return this.state !== 'omen'; }

  /** Move towards (tx,tz); returns false if shade-blocked. */
  step(tx, tz, speed, dt) {
    const dx = tx - this.pos.x, dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-3) return true;
    return this.stepDir(dx / d, dz / d, Math.min(d, speed * dt));
  }

  stepDir(ux, uz, dist) {
    const nx = this.pos.x + ux * dist, nz = this.pos.z + uz * dist;
    const env = this.svc.env;
    const destShade = env.isShade(nx, nz, env.ground(nx, nz) + 1.5);
    const curShade = env.isShade(this.pos.x, this.pos.z, this.pos.y + 1.5);
    if (destShade && !curShade) return false;
    this.pos.x = nx; this.pos.z = nz; this.snapGround();
    return true;
  }

  face(tx, tz, dt, rate = NOONWIFE.turn) {
    const want = yawFromDelta(tx - this.pos.x, tz - this.pos.z);
    this.yaw += clamp(angleDiff(this.yaw, want), -rate * dt, rate * dt);
  }

  startHunt(reason, fc) {
    if (this.state === 'hunt' || this.state === 'attack' || this.state === 'recover') return;
    this.provoked = false; this.preHuntState = this.state; this.huntT = 0;
    this.percep.aware = 1; this.percep.lastX = fc.pp.x; this.percep.lastZ = fc.pp.z;
    this.percep.lostFor = 0; this.percep.hasTarget = true;
    this.yaw = yawFromDelta(fc.pp.x - this.pos.x, fc.pp.z - this.pos.z);
    const d = this.distTo(fc.pp.x, fc.pp.z);
    if (d > 4) {
      const k = Math.min(1.6, d - 3) / d;
      this.pos.x += (fc.pp.x - this.pos.x) * k;
      this.pos.z += (fc.pp.z - this.pos.z) * k;
      this.snapGround();
    }
    this.huntReason = reason;
    this.speed = NOONWIFE.watchedWheat;
    this.setState('hunt', { reason });
    this.sound('sickle', 1);
  }

  leave(reason) {
    if (this.state === 'leaving' || this.state === 'resolved') return;
    this.leaveReason = reason;
    this.leaveFrom = this.state === 'resolved' ? this.stateT : 0;
    if (this.state === 'hunt' || this.state === 'attack' || this.state === 'recover' || this.state === 'standoff') this.endHuntEvent();
    this.setState('leaving', { reason });
  }

  /** Player-side API. Returns true if the answer was accepted. */
  answer(input) {
    if (this.state !== 'riddle' || !this.riddle || this.answered) return false;
    const id = matchAnswer(this.riddle, input);
    if (id == null) return false;
    this.answered = true;
    const correct = id === this.riddle.correct;
    const r = this.riddle;
    const solved = this.svc.ctx.state.flags.noonwifeSolved | 0;
    const first = correct && solved === 0;
    this.svc.ctx.timeScale = 1;
    this.svc.bus.emit(E.RIDDLE_ANSWER, {
      id: this.id, riddleId: r.riddleId, answerId: id, correct, firstCorrect: first,
      entry: first ? 'She is not a monster. She is a toll.' : undefined,
    });
    this.svc.bus.emit(E.RIDDLE_END, { id: this.id, riddleId: r.riddleId, result: correct ? 'correct' : 'wrong' });
    this.svc.ctx.state.flags.noonwifeLastAnswer = id;
    if (correct) {
      setState('flags.noonwifeSolved', solved + 1);
      this.setState('resolved');
      this.svc.api.noonwifeTruce();
    } else {
      this.startHunt('wrong', this.svc.api.fc);
    }
    return true;
  }

  update(dt, fc) {
    super.update(dt, fc);
    const env = this.svc.env;
    const px = fc.pp.x, pz = fc.pp.z;
    const d = this.distTo(px, pz);
    this.attackCd = Math.max(0, this.attackCd - dt);
    this.lookedAt = this.state !== 'omen' && isSeenByPlayer(this.pos, this.height, this.radius + 0.35, fc, env, 120, NOONWIFE.gazeCos);

    const staggered = this.fpsStagger > 0; // set by the shooting layer: she reels, she does not come on
    if (staggered) { this.speed = 0; this.stumble(dt, fc); }
    this.lastStagger = staggered ? this.fpsStagger : 0;
    switch (this.state) {
      case 'omen': {
        if (this.stateT >= this.omenDur) {
          this.placeForSighting(fc);
          this.setState('sighting');
          this.svc.bus.emit(E.SPOTTED, { id: this.id, kind: 'noonwife', distance: this.distTo(px, pz) });
        }
        break;
      }
      case 'sighting': {
        this.still = true;
        this.yaw = yawFromDelta(px - this.pos.x, pz - this.pos.z);
        if (this.stateT >= this.hold) this.setState('approach');
        break;
      }
      case 'approach': {
        this.still = false;
        if (this.checkProvoked(fc, d)) { this.startHunt(this.provoked ? 'provoked' : 'fled', fc); break; }
        if (d <= NOONWIFE.stopDist + 0.05) { this.beginRiddle(fc); break; }
        if (fc.pShade && d < 30) { this.standoff(dt, 'approach'); this.face(px, pz, dt); break; }
        const ok = staggered || this.step(px, pz, NOONWIFE.approachSpeed, dt);
        this.face(px, pz, dt, 2);
        if (!ok) this.standoff(dt, 'approach'); else this.standoffT = 0;
        if (fc.W < 0.7) this.leave('sun');
        break;
      }
      case 'riddle': {
        this.still = true;
        this.yaw = yawFromDelta(px - this.pos.x, pz - this.pos.z);
        if (d > 11 || (fc.pspeed > 5.2 && d > 8)) { this.fail('fled', fc); break; }
        if (this.stateT >= NOONWIFE.riddleSec) this.fail('timeout', fc);
        break;
      }
      case 'resolved': {
        this.still = false;
        this.bow = clamp(this.stateT / 1.2, 0, 1);
        this.dissolve = clamp((this.stateT - 1.6) / 2.4, 0, 1);
        if (!this.offered && this.stateT > 1.6) { this.offered = true; this.offering(); }
        if (this.stateT > 4.2) this.svc.despawn(this, 'answered');
        break;
      }
      case 'hunt': this.updateHunt(dt, fc, d); break;
      case 'attack': this.updateAttack(dt, fc, d); break;
      case 'recover': this.updateRecover(dt, fc); break;
      case 'standoff': {
        this.still = false;
        this.standoffT += dt;
        if (env.isShade(this.pos.x, this.pos.z, this.pos.y + 1.5)) {
          const ax = this.pos.x - px, az = this.pos.z - pz, al = Math.hypot(ax, az) || 1;
          this.pos.x += ax / al * 3 * dt; this.pos.z += az / al * 3 * dt; this.snapGround();
          this.face(px, pz, dt, 3);
        } else if (!staggered) this.pace(dt, fc, d);
        if (!fc.pShade && !env.isShade(px, pz)) { this.setState('hunt'); this.huntT = 0; break; }
        if (this.standoffT >= NOONWIFE.standoffSec) { this.endHuntEvent(); this.leave('shade'); }
        break;
      }
      case 'leaving': {
        this.still = false; this.speed = 0;
        this.dissolve = clamp(this.stateT / 2.5, 0, 1);
        if (this.dissolve >= 1) this.svc.despawn(this, this.leaveReason || 'timeout');
        break;
      }
    }
    if (this.state === 'omen' && fc.W < 0.6) this.svc.despawn(this, 'sun');
    this.updateDisturber(dt, fc);
    this.sync();
  }

  standoff(dt, from) {
    this.standoffT += dt; this.holdFrom = from;
    if (this.standoffT >= NOONWIFE.standoffSec) this.leave('shade');
  }

  checkProvoked(fc, d) {
    if (d >= 20) return false;
    if (fc.pspeed > 4.6) return true;
    if (!this.svc.env.inWheat(fc.pp.x, fc.pp.z)) return true;
    if (this.provoked) return true;
    if (fc.aiming) {
      const to = this.svc.tmpV.set(this.pos.x - fc.camPos.x, this.pos.y + 1.6 - fc.camPos.y, this.pos.z - fc.camPos.z).normalize();
      if (to.dot(fc.camFwd) > Math.cos(10 * D2R)) return true;
    }
    return false;
  }

  beginRiddle(fc) {
    const ctx = this.svc.ctx;
    const last = ctx.state.flags.noonwifeLastRiddle;
    const r = pickRiddle(last, this.svc.rng);
    this.riddle = r; this.answered = false;
    setState('flags.noonwifeLastRiddle', r.riddleId);
    this.setState('riddle');
    this.yaw = yawFromDelta(fc.pp.x - this.pos.x, fc.pp.z - this.pos.z);
    ctx.timeScale = 0.25;
    const respond = (a) => this.svc.api.answerRiddle(a);
    this.svc.bus.emit(E.RIDDLE_START, {
      id: this.id, riddleId: r.riddleId, text: r.text,
      options: r.options.map((o) => ({ ...o })), timeScale: 0.25, timeoutSec: NOONWIFE.riddleSec, respond,
    });
  }

  fail(result, fc) {
    if (this.answered) return;
    this.answered = true; this.svc.ctx.timeScale = 1;
    this.svc.bus.emit(E.RIDDLE_END, { id: this.id, riddleId: this.riddle?.riddleId, result });
    this.startHunt(result, fc);
  }

  offering() {
    const n = 6; const inv = this.svc.ctx.state.inventory;
    setState('inventory.silver', (inv.silver | 0) + n);
    this.svc.bus.emit(E.OFFERING, { id: this.id, kind: 'noonwife', item: 'silver', amount: n, position: this.pos.clone(), autoGranted: true });
    this.svc.bus.emit(E.TOAST, { text: 'She leaves an offering: silver rounds x' + n, ms: 4000 });
  }

  updateHunt(dt, fc, d) {
    const env = this.svc.env;
    this.huntT += dt;
    this.percep.update(dt, this.pos, this.yaw, fc, env);
    if (fc.W < 0.7) { this.leave('sun'); return; }
    if (this.percep.lostFor > NOONWIFE.loseSec) { this.leave('lost'); return; }
    if (fc.pShade) { this.endHuntEvent(); this.standoffT = 0; this.setState('standoff'); return; }

    if (this.fpsStagger > 0) return;

    // Close range triggers telegraphed scythe-sweep lunge even if watched
    if (d <= NOONWIFE.lungeTriggerDist && this.attackCd <= 0) {
      this.setState('attack');
      return;
    }

    // She never stops: watched she stalks, unseen she gathers speed
    this.still = false;
    if (this.lookedAt) this.lurching = false;
    else if (!this.lurching) {
      this.lurching = true;
      this.sound('lurch', 0.9);
    }

    const tx = this.percep.aware > 0.15 ? fc.pp.x : this.percep.lastX;
    const tz = this.percep.aware > 0.15 ? fc.pp.z : this.percep.lastZ;
    const inW = env.inWheat(this.pos.x, this.pos.z);
    const want = this.lookedAt ? (inW ? NOONWIFE.watchedWheat : NOONWIFE.watchedBare) : (inW ? NOONWIFE.unwatchedWheat : NOONWIFE.unwatchedBare);
    this.speed += clamp(want - this.speed, -NOONWIFE.gather * 2.5 * dt, NOONWIFE.gather * dt);
    this.face(tx, tz, dt, NOONWIFE.turn);
    const gap = Math.hypot(tx - this.pos.x, tz - this.pos.z) - NOONWIFE.strikeDist;
    if (gap > 0.01) {
      const ok = this.step(tx, tz, Math.min(this.speed, gap / Math.max(dt, 1e-4)), dt);
      if (!ok) { this.endHuntEvent(); this.standoffT = 0; this.setState('standoff'); }
    } else this.speed = 0;
  }

  /** shot: two steps backwards, 0.75 m each (the rig plants the feet to the same times: STUMBLE in wifeRig.js) */
  stumble(dt, fc) {
    if (this.state === 'leaving' || this.state === 'resolved') return;
    if (this.fpsStagger > (this.lastStagger || 0) + 0.05) { // a fresh hit
      const x = this.pos.x - fc.pp.x, z = this.pos.z - fc.pp.z, l = Math.hypot(x, z) || 1;
      this.backX = x / l; this.backZ = z / l; this.knockT = 0; this.knockS = 0;
    }
    this.knockT += dt;
    const s = stumbleTravel(this.knockT) * NOONWIFE.knockback;
    if (s > this.knockS) this.stepDir(this.backX, this.backZ, s - this.knockS);
    this.knockS = s;
  }

  /** along the edge of the shade, sideways to the player, turning back where she cannot go on */
  pace(dt, fc, d) {
    const to = yawFromDelta(fc.pp.x - this.pos.x, fc.pp.z - this.pos.z);
    this.paceT += dt;
    // 1.45 rad off the line to the player: square to him, drifting a little in or out to keep about 9 m
    const want = to + this.paceDir * clamp(1.57 - (d - 9) * 0.08, 1.1, 2.1);
    this.yaw += clamp(angleDiff(this.yaw, want), -2.2 * dt, 2.2 * dt);
    if (Math.abs(angleDiff(this.yaw, want)) > 0.7) return; // still turning: she steps round first
    const step = NOONWIFE.paceSpeed * dt;
    const clear = this.stepDir(Math.sin(this.yaw), Math.cos(this.yaw), step);
    if (!clear || this.paceT > 7) { this.paceDir = -this.paceDir; this.paceT = 0; }
  }

  updateAttack(dt, fc, d) {
    const env = this.svc.env;
    const wind = NOONWIFE.windupSec;
    const lungeDur = NOONWIFE.lungeSec;
    if (this.stateT < wind) {
      this.attackPhase = 'windup';
      this.attackProgress = clamp(this.stateT / wind, 0, 1);
      this.face(fc.pp.x, fc.pp.z, dt, 8);
      const dx = fc.pp.x - this.pos.x, dz = fc.pp.z - this.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      this.lungeDirX = dx / len; this.lungeDirZ = dz / len;
      this.sweepT = this.attackProgress * SWEEP.windup;
      return;
    }
    const lt = this.stateT - wind;
    if (lt < lungeDur) {
      if (this.attackPhase !== 'lunge') {
        this.attackPhase = 'lunge';
        this.svc.bus.emit(E.ATTACK, { id: this.id, kind: 'noonwife', phase: 'lunge' });
        this.sound('sickle', 1.2);
      }
      this.attackProgress = clamp(lt / lungeDur, 0, 1);
      if (!this.sweepStep(SWEEP.windup + this.attackProgress * SWEEP.lunge, d)) return;
      // Hitbox timing window during mid-lunge
      if (!this.lungeHit && lt >= NOONWIFE.hitboxStart && lt <= NOONWIFE.hitboxEnd) {
        const curD = this.distTo(fc.pp.x, fc.pp.z);
        if (curD <= NOONWIFE.hitReach && !fc.pShade) {
          this.lungeHit = true;
          env.hurtPlayer(NOONWIFE.damage, 'noonwife', {});
          this.svc.bus.emit(E.ATTACK, { id: this.id, kind: 'noonwife', phase: 'strike', damage: NOONWIFE.damage });
        }
      }
      return;
    }
    this.setState('recover');
  }

  /** travel with the sweep clip up to time T; false if the shade stopped her */
  sweepStep(T, d) {
    const move = sweepTravel(T) - sweepTravel(this.sweepT);
    this.sweepT = T;
    const room = Math.min(move, d - NOONWIFE.strikeDist);
    if (room > 0 && !this.stepDir(this.lungeDirX, this.lungeDirZ, room)) {
      this.endHuntEvent(); this.standoffT = 0; this.setState('standoff'); return false;
    }
    return true;
  }

  updateRecover(dt, fc) {
    this.attackPhase = 'recover';
    this.attackProgress = clamp(this.stateT / NOONWIFE.recoverSec, 0, 1);
    if (!(this.fpsStagger > 0) && this.sweepT >= SWEEP.windup && !this.sweepStep(SWEEP.windup + SWEEP.lunge + this.attackProgress * SWEEP.recover, this.distTo(fc.pp.x, fc.pp.z))) return;
    this.face(fc.pp.x, fc.pp.z, dt, 2);
    if (fc.pShade) { this.endHuntEvent(); this.standoffT = 0; this.setState('standoff'); return; }
    if (this.stateT >= NOONWIFE.recoverSec) {
      if (fc.W < 0.7) this.leave('sun');
      else this.setState('hunt');
    }
  }

  placeForSighting(fc) {
    const p = this.svc.api.pickWheatSpot(fc, 90, 120, true);
    if (p) { this.pos.x = p.x; this.pos.z = p.z; }
    this.snapGround();
    this.yaw = yawFromDelta(fc.pp.x - this.pos.x, fc.pp.z - this.pos.z);
    this.sync();
  }

  updateDisturber(dt, fc) {
    const dd = this.disturber;
    const moving = this.state === 'approach' || (this.state === 'hunt' && !this.still) || this.state === 'attack';
    dd.x = this.pos.x; dd.z = this.pos.z;
    dd.dx = Math.sin(this.yaw); dd.dz = Math.cos(this.yaw);
    dd.strength = this.state === 'omen' ? 0.35 : this.state === 'leaving' || this.state === 'resolved' ? Math.max(0, 1 - this.dissolve) : moving ? 1 : 0.6;
    dd.radius = this.state === 'hunt' || this.state === 'attack' ? 2.2 : 1.5;
    if (this.state === 'omen') {
      this._lineObj.x2 = fc.pp.x; this._lineObj.z2 = fc.pp.z;
      this._lineObj.progress = clamp(this.stateT / this.omenDur, 0, 1);
      dd.line = this._lineObj;
    } else {
      dd.line = null;
    }
    const tr = dd.trail;
    if (moving || this.state === 'sighting') {
      const last = tr.length ? tr[tr.length - 1] : null;
      if (!last || Math.hypot(last.x - dd.x, last.z - dd.z) > 1.2) {
        let slot;
        if (tr.length < this._trailPool.length) slot = this._trailPool[tr.length];
        else { slot = tr.shift(); }
        slot.x = dd.x; slot.z = dd.z; slot.age = 0;
        tr.push(slot);
      }
    }
    for (let i = 0; i < tr.length; i++) tr[i].age += dt;
    while (tr.length && tr[0].age > 8) tr.shift();
  }

  animate(dt, t, fc) {
    if (!this.rig) return;
    // Head/veil slowly tracks the player (even while body stands unnaturally still)
    const dx = fc.pp.x - this.pos.x, dz = fc.pp.z - this.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const targetHeadYaw = clamp(angleDiff(this.yaw, yawFromDelta(dx, dz)), -1.15, 1.15);
    const targetHeadTilt = clamp(Math.atan2(fc.pe.y - (this.pos.y + 2.9), dist), -0.35, 0.35);
    this.headYaw = damp(this.headYaw, targetHeadYaw, 2.0, dt);
    this.headTilt = damp(this.headTilt, targetHeadTilt, 2.0, dt);

    const sway = this.still || this.state === 'sighting' ? 0
      : this.state === 'riddle' ? 0.08
      : this.state === 'attack' ? 1.6
      : this.lurching ? 1.9
      : 1.0;

    const c = this._ctl;
    c.sway = sway;
    c.headYaw = this.headYaw;
    c.headTilt = this.headTilt;
    c.glow = this.state === 'hunt' || this.state === 'attack' ? 1.3 : 1;
    c.bow = this.bow;
    c.dissolve = this.dissolve;
    c.goggles = fc.goggles;
    c.sickleRaise = this.attackPhase === 'windup' ? this.attackProgress : 0;
    c.still = this.still;
    c.lurch = this.lurching;
    c.attackPhase = this.attackPhase;
    c.attackProgress = this.attackProgress;
    // the rigged model (wifeRig.js): which clip, where in it, and the ground for her feet
    c.ground = this._ground;
    this.disturber.fade = 1 - clamp((c.dissolve || 0) * 1.6, 0, 1);
    if (this.fpsStagger > 0 && this.state !== 'leaving' && this.state !== 'resolved') { c.mode = 'stagger'; c.clipT = 0.3 + (this.knockT || 0); }
    else if (this.state === 'attack' || (this.state === 'recover' && this.sweepT > 0)) {
      c.mode = 'sweep';
      c.clipT = SWEEP.pre + (this.state === 'attack' ? this.sweepT : SWEEP.windup + SWEEP.lunge + this.attackProgress * SWEEP.recover);
    } else if (this.state === 'resolved') { c.mode = 'bow'; c.clipT = this.stateT; }
    else if (this.state === 'leaving') { c.mode = 'bow'; c.clipT = 0.8 + this.stateT; }
    else { c.mode = this.state === 'standoff' ? 'pace' : 'loco'; c.clipT = 0; }
    c.anim = this.state === 'attack' ? /attack|lunge|run/i : this.lurching ? /run|hunt/i : this.state === 'approach' ? /glide|walk/i : /idle/i;

    this.rig.tick(dt, t, c);
  }

  dispose() {
    const a = this.svc.api.wheatDisturbers;
    const i = a.indexOf(this.disturber);
    if (i >= 0) a.splice(i, 1);
    if (this.state === 'riddle' && !this.answered) {
      this.svc.ctx.timeScale = 1;
      this.svc.bus.emit(E.RIDDLE_END, { id: this.id, riddleId: this.riddle?.riddleId, result: 'timeout' });
    }
    if (this.state === 'hunt' || this.state === 'attack' || this.state === 'recover' || this.state === 'standoff') this.endHuntEvent();
    super.dispose();
  }
}

/** Noonwife spawn director: 60% per noon (100% on the first noon of a new save), max one per day-noon, 1 h truce after a correct answer. */
export class NoonwifeDirector {
  constructor(svc) { this.svc = svc; this.noonDay = -1; this.rolled = -1; this.wants = false; }
  update(dt, fc) {
    const svc = this.svc; const flags = svc.ctx.state.flags;
    if (fc.W < 0.85) { this.wants = false; return; }
    if (this.rolled !== fc.dayIndex) {
      this.rolled = fc.dayIndex; const first = !flags.noonwifeSeen;
      this.wants = first || svc.rng() < 0.6;
    }
    if (!this.wants || this.noonDay === fc.dayIndex) return;
    if (svc.list.some((m) => m.kind === 'noonwife')) return;
    if (fc.totalHours < (flags.noonwifeTruce ?? -1)) return;
    const pp = fc.pp; const env = svc.env;
    if (fc.S < 0.7 || env.region(pp.x, pp.z) !== 'steppe' || !env.inWheat(pp.x, pp.z) || env.distToMonolith(pp.x, pp.z) < 80 || fc.pShade) return;
    this.spawn(fc);
  }
  spawn(fc, opts = {}) {
    const svc = this.svc; const p = svc.api.pickWheatSpot(fc, 90, 120, true) || { x: fc.pp.x + 100, z: fc.pp.z };
    const m = svc.spawn('noonwife', new THREE.Vector3(p.x, 0, p.z), opts);
    this.noonDay = fc.dayIndex;
    if (!svc.ctx.state.flags.noonwifeSeen) setState('flags.noonwifeSeen', true);
    return m;
  }
}

/** Pooled "wheat bows around her" decals: flattened straw discs under her and along her trail. Zero per-frame allocations. */
export class WheatTrail {
  constructor(scene) {
    this.group = new THREE.Group(); this.group.name = 'noonwife_wheat'; scene.add(this.group);
    // the dark where her hem meets the ground (the wheat shader bends the stalks; nothing is painted over it)
    this.tex = radialTexture(64, [38, 26, 10], 1.15);
    this.mat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, opacity: 0.0, fog: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.pool = [];
    this.geo = new THREE.CircleGeometry(1, 24); this.geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 2; i++) {
      const m = new THREE.Mesh(this.geo, this.mat.clone());
      m.visible = false; m.renderOrder = 2; this.group.add(m); this.pool.push(m);
    }
    this.up = new THREE.Vector3(0, 1, 0); this.n = new THREE.Vector3();
  }
  update(disturbers, env) {
    let k = 0;
    for (let i = 0; i < disturbers.length && k < this.pool.length; i++) {
      const d = disturbers[i];
      if (d.strength <= 0.01) continue;
      const m = this.pool[k++], x = d.x, z = d.z;
      m.visible = true;
      this.n.set(env.ground(x - 0.4, z) - env.ground(x + 0.4, z), 0.8, env.ground(x, z - 0.4) - env.ground(x, z + 0.4)).normalize();
      m.quaternion.setFromUnitVectors(this.up, this.n);
      m.position.set(x, env.ground(x, z) + 0.04, z);
      m.scale.setScalar(1.0);
      m.material.opacity = 0.62 * Math.min(1, d.strength) * (d.fade ?? 1);
    }
    for (; k < this.pool.length; k++) this.pool[k].visible = false;
  }
  dispose() {
    this.group.removeFromParent(); this.geo.dispose(); this.tex.dispose();
    this.pool.forEach((m) => m.material.dispose()); this.mat.dispose();
  }
}
export { lerp };
