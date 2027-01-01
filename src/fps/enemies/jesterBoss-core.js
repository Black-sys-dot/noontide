/**
 * The jester boss fight, pure logic (no three, no DOM): where he is, what he does, what he hits. Tested by jesterBoss.test.mjs.
 * The view (jesterBoss.js) reads `b.out` every frame and hands it to jesterMoves; sounds, dust, damage and the HUD hang on `emit`.
 * Angles: yaw as in three (forward = (sin yaw, cos yaw)), local +x = (cos yaw, -sin yaw). Times of attacks are CLIP seconds.
 */
import { clipFor, whipDir } from '../../monsters/jesterClips.js';

export const JESTER_CFG = {
  name: 'The Understudy',
  // where
  arena: { x: 406, z: -544, r: 30 },      // open wheat on the way from the sign stone to the ridge viewpoint
  triggerR: 28, fleeR: 60, keepR: 28.5,
  // health and his own hurt (gun: body 25, head 50)
  hp: 3000, phase2At: 0.5,
  // damage to the player (100 vigour)
  dmg: { grab: 30, leap: 25, whip: 18, cart: 24 },
  // movement
  walk: 2.2, run: 4.6, accel: 5, turn: 2.6, keep: [6, 9], minDist: 2.6,
  // never idle nearer than `near`: he hops back to `hopTo` in hopTime s. maxWait: longest stretch of the fight without an attack starting
  near: 2.6, hopTo: 3.8, hopTime: 0.45, maxWait: 3.4,
  // seconds after the last moment it can hurt at which an attack is broken off if the player is on top of him
  breakOff: { grab: 0.15, leap: 0.5, whip: 0.4, cart: 2.75 },
  // rhythm: pause between attacks, lit open time after one, chance of two in a row
  p1: { gap: [0.9, 1.7], open: [1.45, 2.0], combo: 0, weights: { grab: 1, leap: 1, whip: 1 } },
  p2: { gap: [0.25, 0.7], open: [1.2, 1.5], combo: 0.55, weights: { grab: 1, leap: 1, whip: 1, cart: 1.3 } },
  range: { grab: [4.0, 4.5], leap: [4.5, 12], whip: [0, 4.6], cart: [4.5, 9.5] },
  approachSec: 3.2,
  // per attack, clip seconds: eyes light (0.35-0.6 s before the strike moves), facing locked, when it can hurt
  grab: { eyes: 2.50, strike: 3.08, lock: 2.66, hit: [3.13, 3.5], halfW: 0.6, reach: 1.75, end: 7.0 },
  leap: { eyes: 0.62, strike: 1.18, lock: 1.02, radius: 1.9, hand: 2.0 },
  whip: { eyes: 1.55, strike: 2.1, lock: 1.6, turnFrom: 2.6, lock2: 3.25, flat: [2.08, 2.45], over: [4.03, 4.28], reach: 4.9, halfW: 0.75, side: 0.35, end: 6.0 },
  cart: { eyes: 0.38, strike: 0.95, lock: 0.72, halfW: 0.65, ahead: 1.6, behind: 1.2 },
  // staged entrance: how far he stands each time, how long he waits at most
  enter: { dist: [40, 26, 17, 9], stare: 3.8, min: 2.2, snap: 0.35, roar: 1.6 },
  tearLen: 6.5, tearAt: 2.98, leaveLen: 1.9, defeatLen: 8.0, reloadWait: 2.6,
};

const PI = Math.PI, TAU = PI * 2;
export const wrap = (a) => a - TAU * Math.floor((a + PI) / TAU);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const overlap = (a, b, w) => b >= w[0] && a <= w[1];

/** Nearest hit of a ray (o, unit d) on a capsule a-b of radius r, or Infinity. Plain numbers, no garbage. */
export function rayCapsule(o, d, a, b, r) {
  const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z, ox = o.x - a.x, oy = o.y - a.y, oz = o.z - a.z;
  const bb = bx * bx + by * by + bz * bz, bd = bx * d.x + by * d.y + bz * d.z, bo = bx * ox + by * oy + bz * oz, od = ox * d.x + oy * d.y + oz * d.z, oo = ox * ox + oy * oy + oz * oz;
  let best = Infinity;
  const A = bb - bd * bd, B = bb * od - bo * bd, C = bb * oo - bo * bo - r * r * bb, h = B * B - A * C;
  if (A > 1e-9 && h >= 0) { const t = (-B - Math.sqrt(h)) / A, y = bo + t * bd; if (t > 0 && y > 0 && y < bb) best = t; }
  for (let i = 0; i < 2; i++) {       // the two round ends
    const px = i ? ox - bx : ox, py = i ? oy - by : oy, pz = i ? oz - bz : oz;
    const k = px * d.x + py * d.y + pz * d.z, c = px * px + py * py + pz * pz - r * r, q = k * k - c;
    if (q >= 0) { const t = -k - Math.sqrt(q); if (t > 0 && t < best) best = t; }
  }
  return best;
}

export function createBossCore({ cfg = JESTER_CFG, rng = Math.random, emit = () => {}, clips = clipFor } = {}) {
  const A = cfg.arena, E = cfg.enter;
  const out = { x: A.x, z: A.z, yaw: 0, mode: 'idle', clipT: undefined, dist: undefined, eyes: false, visible: false, lookAhead: false, teleport: 0 };
  const b = {
    cfg, out, st: 'dormant', t: 0, x: A.x, z: A.z, yaw: 0, hp: cfg.hp, phase: 1, phaseChanges: 0, act: null, gap: 0, want: null, wantT: 0, speed: 0,
    step: 0, seen: 0, pending: false, dying: false, reloadsSeen: 0, hold: 0, side: 1, last: [], defeated: false,
  };
  const rnd = (r) => r[0] + rng() * (r[1] - r[0]);
  const fx = () => Math.sin(b.yaw), fz = () => Math.cos(b.yaw);
  const inside = (x, z, r = A.r) => Math.hypot(x - A.x, z - A.z) <= r;
  const set = (st) => { b.st = st; b.t = 0; b.hop = null; b.litLeft = 0; b.wait = 0; };
  const P2 = () => (b.phase === 2 ? cfg.p2 : cfg.p1);

  /** The encounter as at the start (player died, fled, or a new game). A beaten boss stays beaten unless `alive`. */
  b.reset = (alive = false) => {
    if (alive) b.defeated = false;
    Object.assign(b, { hp: cfg.hp, phase: 1, phaseChanges: 0, act: null, gap: 0, want: null, speed: 0, step: 0, seen: 0, pending: false, dying: false, reloadsSeen: 0, hold: 0, last: [], wasReloading: false });
    set(b.defeated ? 'done' : 'dormant');
    Object.assign(out, { mode: 'idle', clipT: undefined, dist: undefined, eyes: false, visible: false, lookAhead: false });
    out.teleport++;
    emit('reset');
  };
  b.setDefeated = () => { b.defeated = true; b.reset(); };
  b.engaged = () => b.st === 'enter' || b.st === 'fight' || b.st === 'tear';
  b.vulnerable = () => b.st === 'fight' && out.eyes && !b.pending && !b.dying;

  /** a bullet that struck him. 'ring' = bounces off, 'hit' = hurts */
  b.damage = (amount, head = false) => {
    if (!b.engaged() && b.st !== 'leave' && b.st !== 'defeat') return 'none';
    if (!b.vulnerable()) { emit('ring', head); return 'ring'; }
    b.hp = Math.max(0, b.hp - amount);
    if (b.phase === 1 && b.hp <= cfg.hp * cfg.phase2At) { b.hp = cfg.hp * cfg.phase2At; b.pending = true; emit('phase'); }
    else if (b.hp <= 0) { b.dying = true; out.eyes = false; }      // he falls as soon as he is on his feet again
    else emit('hurt', head);
    return 'hit';
  };

  function teleport(px, pz, d, dirx, dirz) {
    const l = Math.hypot(dirx, dirz) || 1;
    let x = px + (dirx / l) * d, z = pz + (dirz / l) * d;
    const r = Math.hypot(x - A.x, z - A.z); if (r > cfg.keepR) { x = A.x + ((x - A.x) * cfg.keepR) / r; z = A.z + ((z - A.z) * cfg.keepR) / r; }
    b.x = x; b.z = z; out.teleport++;
  }
  const lookAngle = (p) => Math.abs(wrap(Math.atan2(b.x - p.x, b.z - p.z) - Math.atan2(-Math.sin(p.yaw), -Math.cos(p.yaw))));
  const toPlayer = (p) => Math.atan2(p.x - b.x, p.z - b.z);
  const turnTo = (yaw, rate, dt) => { const d = wrap(yaw - b.yaw); b.yaw = wrap(b.yaw + clamp(d, -rate * dt, rate * dt)); return Math.abs(d); };

  // ------------------------------------------------------------ entrance
  function enter(p, dt) {
    out.mode = 'idle'; out.clipT = undefined;
    const ang = lookAngle(p), far = Math.hypot(b.x - p.x, b.z - p.z);
    if (b.step < 3) {
      if (ang < 0.55) b.seen += dt;
      const away = b.seen > 0.25 && ang > 1.05 && b.t > E.min, forced = b.t > E.stare || (b.step > 0 && far < cfg.near + 1);
      if (away || forced) {
        b.step++; b.seen = 0; b.t = 0;
        teleport(p.x, p.z, E.dist[b.step], b.x - p.x, b.z - p.z);
        b.yaw = toPlayer(p); out.lookAhead = false;
        emit('relocate', b.step, forced ? 1 : 0, far);
      }
      return;
    }
    if (b.hold === 0) {                   // the last place: wait to be looked at
      if (ang < 0.6 || b.t > 2 || far < cfg.near + 1) { b.hold = b.t || 1e-3; emit('headsnap'); }
      return;
    }
    turnTo(toPlayer(p), 1.2, dt);
    const s = b.t - b.hold;
    if (!out.eyes && s >= E.snap) { out.eyes = true; emit('eyes', 'enter'); }
    if (s >= E.snap + E.roar) { set('fight'); b.gap = 0.5; out.eyes = false; b.hold = 0; emit('start'); }
  }

  // ------------------------------------------------------------ choosing and walking
  function pick(d) {
    const w = P2().weights; let sum = 0; const list = [];
    for (const k in w) {
      if (Object.keys(w).length > 1 && b.last[0] === k && b.last[1] === k) continue;
      let v = w[k]; if (b.last[0] === k) v *= 0.35;
      if (d >= cfg.range[k][0] && d <= cfg.range[k][1]) v *= 1.8;
      list.push([k, v]); sum += v;
    }
    let r = rng() * sum; for (const [k, v] of list) if ((r -= v) <= 0) return k;
    return list[list.length - 1][0];
  }
  /** can this attack start from here without leaving the arena? */
  function fits(k, p, d) {
    const r = cfg.range[k]; if (d < r[0] || d > r[1]) return false;
    const yaw = toPlayer(p), dx = Math.sin(yaw), dz = Math.cos(yaw);
    const travel = k === 'grab' ? 2.6 : k === 'cart' ? 7.2 : k === 'leap' ? clamp(d - cfg.leap.hand, 3, 10) : 0;
    return !travel || inside(b.x + dx * travel, b.z + dz * travel, A.r - 0.3);
  }
  function start(k) {
    const a = { name: k, t: 0, prev: 0, travel: 0, dist: k === 'leap' ? 6 : k === 'cart' ? 7.2 : undefined, clip: null, lit: false, hit: 0, open: rnd(P2().open), cue: 0, combo: !b.act?.combo && rng() < P2().combo };
    a.clip = clips(k, a.dist);
    a.openEnd = lastHit(a) + a.open;
    a.len = a.clip.len;
    b.act = a; b.want = null; b.hop = null; b.litLeft = 0; b.wait = 0; b.speed = 0; b.last = [k, b.last[0]];
    out.mode = k; out.clipT = 0; out.dist = a.dist; out.eyes = false;
    emit('attack', k);
  }
  const lastHit = (a) => (a.name === 'grab' ? cfg.grab.hit[1] : a.name === 'whip' ? cfg.whip.over[1] : a.name === 'leap' ? a.clip.hit : a.clip.window[1]);

  /** a quick spring away from a player who is on top of him: the direction that ends inside the field and farthest off */
  const dist = (p) => Math.hypot(p.x - b.x, p.z - b.z);
  function startHop(p) {
    const away = Math.atan2(b.x - p.x, b.z - p.z), want = Math.max(1.2, cfg.hopTo - dist(p));
    let best = null, score = -1;
    for (const turn of [0, 0.7, -0.7, 1.4, -1.4, 2.2, -2.2]) {
      let len = want + Math.abs(turn) * 0.6, x = b.x + Math.sin(away + turn) * len, z = b.z + Math.cos(away + turn) * len;
      if (!inside(x, z, cfg.keepR)) continue;
      const v = Math.hypot(p.x - x, p.z - z) - Math.abs(turn) * 0.25;
      if (v > score) { score = v; best = { t: 0, x0: b.x, z0: b.z, x, z }; }
    }
    if (!best) best = { t: 0, x0: b.x, z0: b.z, x: A.x, z: A.z };
    b.hop = best; b.speed = 0; b.want = null; b.gap = Math.min(b.gap, 0.25);
    emit('cue', 'hop');
  }
  function hopStep(p, dt) {
    const h = b.hop; h.t = Math.min(cfg.hopTime, h.t + dt);
    const u = h.t / cfg.hopTime, e = u * u * (3 - 2 * u);
    b.x = h.x0 + (h.x - h.x0) * e; b.z = h.z0 + (h.z - h.z0) * e;
    turnTo(toPlayer(p), cfg.turn * 1.5, dt);
    out.mode = 'hop'; out.clipT = h.t;
    if (u >= 1) b.hop = null;
  }

  function move(p, dt) {
    const d = Math.hypot(p.x - b.x, p.z - b.z), aim = toPlayer(p), run = b.phase === 2;
    let heading = aim, goal = 0;
    b.gap -= dt;
    if (p.reloading && !b.wasReloading && b.reloadsSeen++ === 0) { b.hold = cfg.reloadWait; emit('waits'); }
    b.wasReloading = !!p.reloading;
    if (b.hold > 0) { b.hold = p.reloading ? b.hold - dt : 0; b.gap = Math.max(b.gap, 0.3); }
    // too long without an attack: one starts now, turning as it winds up
    if (b.wait >= cfg.maxWait) { start(fits('leap', p, d) && P2().weights.leap ? 'leap' : 'whip'); return; }
    if (d < cfg.near) { startHop(p); hopStep(p, dt); return; }
    if (b.gap <= 0 && !b.want && b.litLeft <= 0) { b.want = pick(d); b.wantT = 0; }
    if (b.want) {
      b.wantT += dt;
      if (d < 2.5 && b.want !== 'whip') b.want = 'whip';      // at arm's length only the chain has room: no standing and waiting
      if (fits(b.want, p, d)) {
        if (turnTo(aim, cfg.turn * 1.3, dt) < 0.12 && b.speed < 0.05) return start(b.want);
        goal = 0;
      } else if (b.wantT > cfg.approachSec) {
        const other = ['leap', 'grab', 'whip', 'cart'].find((k) => P2().weights[k] && fits(k, p, d));
        if (other) b.want = other; b.wantT = 0;
        if (!other) goal = run ? cfg.run : cfg.walk;
      } else {
        const r = cfg.range[b.want];
        goal = run ? cfg.run : cfg.walk;
        if (d < r[0]) heading = aim + PI - b.side * 0.9;            // too close: draws off to the side
        else if (d <= r[1]) heading = Math.atan2(A.x - b.x, A.z - b.z);  // (in range, but the strike would leave the field: towards its middle)
      }
    } else {
      const [lo, hi] = cfg.keep;
      if (d > hi) { heading = aim; goal = run ? cfg.run : cfg.walk; }
      else if (d < lo) { heading = aim + b.side * 2.1; goal = run ? cfg.run * 0.8 : cfg.walk * 0.85; }
      else { heading = aim + b.side * 1.45; goal = run ? cfg.run * 0.85 : cfg.walk * 0.7; }
      if (rng() < dt * 0.12) b.side = -b.side;
    }
    // stays in his field, and does not walk into the player
    const rx = b.x - A.x, rz = b.z - A.z, rr = Math.hypot(rx, rz);
    if (rr > cfg.keepR - 2 && Math.sin(heading) * rx + Math.cos(heading) * rz > 0) {
      const k = clamp((rr - (cfg.keepR - 2)) / 2, 0, 1), home = Math.atan2(-rx, -rz);
      heading += wrap(home - heading) * k;
      if (k >= 1) b.side = -b.side;
    }
    if (d < cfg.minDist && Math.cos(heading - aim) > 0.3) goal = 0;
    let err = 0;
    if (goal > 0) err = turnTo(heading, cfg.turn * (run ? 1.5 : 1), dt); else turnTo(aim, cfg.turn, dt);
    goal *= clamp(1.4 - err / 1.4, 0, 1);
    const v0 = b.speed; b.speed += clamp(goal - b.speed, -cfg.accel * 1.6 * dt, cfg.accel * dt);
    let s = (v0 + b.speed) * 0.5 * dt;
    let nx = b.x + fx() * s, nz = b.z + fz() * s;
    if (!inside(nx, nz, A.r - 0.2)) { nx = b.x; nz = b.z; b.speed = 0; }
    b.x = nx; b.z = nz;
    out.mode = b.speed > 0.12 ? (run ? 'run' : 'walk') : 'idle'; out.clipT = undefined;
  }

  // ------------------------------------------------------------ attacks
  /** the player in his space: z ahead, x to his +x */
  const rel = { x: 0, z: 0, d: 0 };
  function relative(p) {
    const dx = p.x - b.x, dz = p.z - b.z, s = fx(), c = fz();
    rel.z = dx * s + dz * c; rel.x = dx * c - dz * s; rel.d = Math.hypot(dx, dz);
    return rel;
  }
  function hurt(a, bit, k) {
    if (a.hit & bit) return;
    a.hit |= bit; emit('hitPlayer', cfg.dmg[k], k, 0);
  }
  function attack(p, dt) {
    const a = b.act, k = a.name, C = cfg[k];
    a.prev = a.t; a.t = Math.min(a.len, a.t + dt);
    const t0 = a.prev, t = a.t, aim = toPlayer(p);
    const lockAt = C.lock;
    if (t < lockAt) turnTo(aim, cfg.turn * 1.2, dt);
    else if (k === 'whip' && t > C.turnFrom && t < C.lock2) turnTo(aim, 2.2, dt);
    // the marked spot of the leap is fixed once
    if (k === 'leap' && t0 < lockAt && t >= lockAt) {
      const d = Math.hypot(p.x - b.x, p.z - b.z);
      let D = Math.round(clamp(d - C.hand, 3, 10) * 4) / 4;
      while (D > 3 && !inside(b.x + fx() * D, b.z + fz() * D, A.r - 0.3)) D -= 0.25;
      a.dist = D; out.dist = D; a.clip = clips('leap', D); a.len = a.clip.len; a.openEnd = a.clip.hit + a.open;
      emit('mark', b.x + fx() * (D + C.hand), b.z + fz() * (D + C.hand), a.clip.land - t);
    }
    // travel along the locked facing
    const tr = a.clip.travel ? a.clip.travel(t) : 0;
    if (tr !== a.travel) { const s = tr - a.travel; a.travel = tr; b.x += fx() * s; b.z += fz() * s; }
    // eyes
    if (!a.lit && t >= C.eyes && !b.pending) { a.lit = true; emit('eyes', k, wrap(Math.atan2(b.x - p.x, b.z - p.z) - Math.atan2(-Math.sin(p.yaw), -Math.cos(p.yaw)))); }
    out.eyes = a.lit && t < a.openEnd && !b.pending && !b.dying;
    out.clipT = t; out.mode = k;
    // sounds and dust on the clip's own moments
    const at = (x) => t0 < x && t >= x;
    if (k === 'grab') { if (at(C.strike)) emit('cue', 'lunge'); if (at(3.38)) emit('cue', 'snap'); if (at(0.7)) emit('cue', 'cloth'); }
    else if (k === 'leap') { if (at(C.strike)) emit('cue', 'takeoff'); if (at(a.clip.land)) emit('cue', 'slam', b.x + fx() * C.hand, b.z + fz() * C.hand); }
    else if (k === 'whip') { if (at(0.45)) emit('cue', 'draw'); if (at(1.2)) emit('cue', 'circle'); if (at(C.strike)) emit('cue', 'lash'); if (at(C.lock2)) emit('cue', 'raise'); if (at(3.9)) emit('cue', 'lash'); if (at(4.1)) emit('cue', 'crack', b.x + fx() * 3.6, b.z + fz() * 3.6); }
    else if (k === 'cart') { if (at(C.strike)) emit('cue', 'wheel'); if (at(1.7)) emit('cue', 'wheel'); if (at(a.clip.window[1])) emit('cue', 'stop'); }
    // what it hits
    const r = relative(p);
    if (k === 'grab') { if (overlap(t0, t, C.hit) && r.z > 0.3 && r.z < C.reach + 0.25 && Math.abs(r.x) < C.halfW) hurt(a, 1, k); }
    else if (k === 'leap') {
      const L = a.clip.land;
      if (overlap(t0, t, [L, L + 0.1]) && Math.hypot(p.x - (b.x + fx() * C.hand), p.z - (b.z + fz() * C.hand)) < C.radius) hurt(a, 1, k);
    } else if (k === 'whip') {
      if (overlap(t0, t, C.flat) && r.d < C.reach && !(p.crouch > 0.5)) {
        // the chain sweeps from his +x round to the other side: it strikes when it crosses the player's bearing
        const th = Math.atan2(r.x, r.z), az0 = wrap(whipDir(Math.max(t0, C.flat[0]) - 0.08).az), az1 = wrap(whipDir(Math.min(t, C.flat[1]) - 0.08).az);
        if (th > -2.2 && th < 2 && az0 >= th - 0.12 && az1 <= th + 0.12) hurt(a, 1, k);
      }
      if (overlap(t0, t, C.over) && r.z > 0.4 && r.z < C.reach && Math.abs(r.x - C.side) < C.halfW) hurt(a, 2, k);
    } else if (k === 'cart') {
      if (overlap(t0, t, [a.clip.window[0] + 0.1, a.clip.window[1]]) && Math.abs(r.x) < C.halfW && r.z > -C.behind && r.z < C.ahead) hurt(a, 1, k);
    }
    // the end: broken off if the player is on him (what is left of the lit time goes with him), two in a row, else the clip plays out
    const d = r.d;
    const onHim = d < cfg.near || (k === 'grab' && (a.hit & 1 || d < 3.4));      // (a grab that reached him takes its hand back at once)
    if (!b.pending && onHim && t >= lastHit(a) + cfg.breakOff[k]) { b.act = null; b.litLeft = Math.max(0, a.openEnd - t); b.gap = rnd(P2().gap); startHop(p); out.mode = 'hop'; out.clipT = 0; return; }
    if (a.combo && t >= a.openEnd + 0.12 && !b.pending) {
      const next = Object.keys(P2().weights).filter((n) => n !== k && fits(n, p, d) && Math.abs(wrap(aim - b.yaw)) < 2.6);
      if (next.length) { const n = next[Math.floor(rng() * next.length)]; emit('combo', n); start(n); b.act.combo = false; return; }
      a.combo = false;
    }
    if (t >= a.len) { b.act = null; b.gap = rnd(P2().gap); b.speed = 0; out.mode = 'idle'; out.clipT = undefined; out.eyes = false; }
  }

  /** the horn may be torn once nothing carries him through the air any more */
  function canTear() {
    const a = b.act; if (!a) return !b.hop;
    if (a.name === 'grab') return a.t < 3.0 || a.t > 3.55;
    if (a.name === 'leap') return a.t < 1.05 || a.t > a.clip.hit + 0.5;
    if (a.name === 'cart') return a.t < 0.6 || a.t > a.len - 0.15;      // (upside down until the run-out has stood him up)
    return true;
  }

  /** player: {x, z, yaw (camera yaw: forward = -sin, -cos), crouch 0..1, reloading} */
  b.update = (dt, p) => {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1); b.t += dt;
    const home = Math.hypot(p.x - A.x, p.z - A.z);
    if (b.st === 'done') return;
    if (b.st === 'dormant') {
      if (home < cfg.triggerR) {
        set('enter'); b.step = 0; b.seen = 0; b.hold = 0; b.hp = cfg.hp;
        teleport(p.x, p.z, E.dist[0], A.x - p.x, A.z - p.z);
        b.yaw = wrap(toPlayer(p) + PI); out.visible = true; out.lookAhead = true; out.eyes = false; out.mode = 'idle'; out.clipT = undefined;
        emit('trigger');
      }
    } else if (b.st === 'defeat') {
      out.mode = 'defeat'; out.clipT = b.t; out.eyes = false;
      if (b.t < 3) turnTo(toPlayer(p), 1.6, dt);      // the last bow is to the player
      let len = cfg.defeatLen; const c = clips('defeat'); if (c) len = c.len;
      const was = b.t - dt;
      for (const [at, what] of [[3.6, 'bow'], [5.7, 'empty'], [6.2, 'burst'], [6.32, 'impact'], [6.6, 'headfall']]) if (was < at && b.t >= at) emit('cue', what);
      if (b.t >= len) { set('done'); b.defeated = true; emit('mask', b.x, b.z); }
    } else if (b.st === 'leave') {
      out.mode = 'leave'; out.clipT = b.t; out.eyes = false;
      if (b.t >= cfg.leaveLen) { emit('gone', b.x, b.z); b.reset(); }
    } else if (home > cfg.fleeR) {
      b.act = null; b.speed = 0; set('leave'); out.eyes = false; out.lookAhead = false; emit('leave');
    } else if (b.st === 'enter') enter(p, dt);
    else if (b.st === 'tear') {
      out.mode = 'tear'; out.clipT = Math.min(b.t, cfg.tearLen); out.eyes = b.t > 5.4;
      if (b.t - dt < cfg.tearAt && b.t >= cfg.tearAt) emit('torn');
      if (b.t >= cfg.tearLen) { set('fight'); b.gap = 0.8; out.eyes = false; out.mode = 'idle'; out.clipT = undefined; emit('phase2'); }
    } else {
      if (b.dying && canTear()) { b.dying = false; b.act = null; b.speed = 0; out.eyes = false; set('defeat'); out.mode = 'defeat'; out.clipT = 0; emit('defeat'); }
      else if (b.pending && canTear()) { b.pending = false; b.act = null; b.speed = 0; b.phase = 2; b.phaseChanges++; b.want = null; b.hold = 0; set('tear'); out.mode = 'tear'; out.clipT = 0; out.eyes = false; emit('tear'); }
      else if (b.act) attack(p, dt);
      else {
        b.wait += dt; out.eyes = b.litLeft > 0; b.litLeft = Math.max(0, b.litLeft - dt);
        if (b.hop) hopStep(p, dt); else move(p, dt);
      }
    }
    out.x = b.x; out.z = b.z; out.yaw = b.yaw;
  };
  return b;
}

export const ASSETS = ['head.json', 'head.glb', 'body.glb', 'front.png'];
/** Are his files here? (They are not in the public repository; a dev server answers a missing file with a web page.) Never throws. */
export async function assetsPresent(fetchFn, base = '/assets/fool/') {
  try {
    const all = await Promise.all(ASSETS.map((n) => fetchFn(base + n, { method: 'HEAD' })));
    return all.every((r) => r?.ok && !/text\/html/i.test(r.headers?.get('content-type') || ''));
  } catch (e) { return false; }
}
