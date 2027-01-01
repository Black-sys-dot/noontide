import { run } from './jesterBoss-near.mjs';
import { clipFor } from '../../monsters/jesterClips.js';
// node src/fps/enemies/jesterBoss.test.mjs   (pure logic of the jester fight, with a simulated player)
import assert from 'node:assert/strict';
import { createBossCore, JESTER_CFG, rayCapsule, assetsPresent, wrap } from './jesterBoss-core.js';
import { parseSave, writeSave, readSave } from '../save.js';

const A = JESTER_CFG.arena;
const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

/** A player who sees what a person sees: lit eyes, the mark on the ground, the chain going up. Acts `react` seconds later. */
function makeSim({ seed = 1, react = 0.3, miss = 0, accuracy = 0.7, cadence = 0.45, cfg = JESTER_CFG, god = false, dt = () => 1 / 60, shoots = true, stand = false }) {
  const rng = seeded(seed * 7919 + 13), ev = [];
  const p = { x: A.x + 27, z: A.z, yaw: 0, crouch: 0, vx: 0, vz: 0, hp: 100, tonics: 3, reloading: false };
  const s = { t: 0, p, ev, hits: {}, taken: 0, count: {}, mag: 8, reload: 0, cool: 0, noHurt: 9, todo: [], act: null, phases: 0, litAt: null, warn: [], died: false, minEyesLead: 9, maxEyesLead: 0 };
  let eyesAt = null;
  const react1 = () => (rng() < miss ? react + 0.6 : react);
  const emit = (name, a, b, c) => {
    ev.push({ t: s.t, name, a });
    if (name === 'attack') { s.count[a] = (s.count[a] || 0) + 1; s.kind = a; eyesAt = null; }
    if (name === 'eyes' && a !== 'enter') { eyesAt = s.t; const d = react1();
      if (a === 'grab' || a === 'cart') s.todo.push({ at: s.t + d, kind: 'strafe', sec: 1.4 });
      if (a === 'whip') s.todo.push({ at: s.t + d, kind: 'crouch', sec: 0.9 }); }
    if (name === 'mark') s.todo.push({ at: s.t + react1(), kind: 'flee', sec: 1.5, x: a, z: b });
    if (name === 'cue' && a === 'raise') s.todo.push({ at: s.t + react1(), kind: 'strafe', sec: 1.0, off: JESTER_CFG.whip.side });
    if (name === 'cue' && ['lunge', 'takeoff', 'lash', 'wheel'].includes(a) && eyesAt !== null) { const lead = s.t - eyesAt; if (lead >= 0) { s.minEyesLead = Math.min(s.minEyesLead, lead); s.maxEyesLead = Math.max(s.maxEyesLead, lead); } eyesAt = null; }
    if (name === 'hitPlayer') { s.hits[b] = (s.hits[b] || 0) + 1; s.taken += a; s.noHurt = 0; if (!god) { p.hp -= a; if (p.hp <= 0) s.died = true; } }
    if (name === 'phase') s.phases++;
  };
  const core = createBossCore({ cfg, rng: seeded(seed), emit });
  s.core = core;
  s.step = () => {
    const h = dt(rng); s.t += h; s.noHurt += h;
    if (s.noHurt > 5 && p.hp < 60) p.hp = Math.min(60, p.hp + 3 * h);
    if (!god && p.hp < 45 && p.tonics > 0) { p.tonics--; p.hp = Math.min(100, p.hp + 35); }
    const bx = core.out.x, bz = core.out.z, byaw = core.out.yaw;
    const dx = p.x - bx, dz = p.z - bz, d = Math.hypot(dx, dz) || 1;
    p.yaw = Math.atan2(dx, dz);      // looks at him (camera forward = -sin, -cos)
    let tx = 0, tz = 0, spd = 3.5, crouch = 0;
    const lat = dx * Math.cos(byaw) - dz * Math.sin(byaw);
    for (const q of s.todo) if (s.t >= q.at && !q.on) { q.on = true; q.until = s.t + q.sec; const off = lat - (q.off || 0); q.side = Math.abs(off) < 0.05 ? (rng() < 0.5 ? 1 : -1) : Math.sign(off); }
    s.todo = s.todo.filter((q) => !q.on || s.t < q.until);
    const q = s.todo.filter((x) => x.on).at(-1);
    if (q?.kind === 'strafe') { tx = Math.cos(byaw) * q.side; tz = -Math.sin(byaw) * q.side; }
    else if (q?.kind === 'flee') { const fx = p.x - q.x, fz = p.z - q.z, l = Math.hypot(fx, fz); if (l < 2.6) { tx = l > 0.05 ? fx / l : dx / d; tz = l > 0.05 ? fz / l : dz / d; } }
    else if (q?.kind === 'crouch') { crouch = 1; spd = 1.5; }
    else if (core.st === 'fight' && !(stand && core.act)) {
      const want = d < 4 ? 1 : d > 9 ? -1 : 0; tx = (dx / d) * want; tz = (dz / d) * want;
      if (Math.hypot(p.x - A.x, p.z - A.z) > 22) { tx = (A.x - p.x); tz = (A.z - p.z); const l = Math.hypot(tx, tz); tx /= l; tz /= l; }
    }
    p.crouch += (crouch - p.crouch) * (1 - Math.exp(-9 * h));
    const vx = tx * spd - p.vx, vz = tz * spd - p.vz, dl = Math.hypot(vx, vz), rate = tx || tz ? 13 : 17;
    if (dl > 1e-5) { const m = Math.min(1, rate * h / dl); p.vx += vx * m; p.vz += vz * m; }
    p.x += p.vx * h; p.z += p.vz * h;
    // shooting: only at lit eyes, a reaction later
    s.cool -= h; if (s.reload > 0 && (s.reload -= h) <= 0) s.mag = 8;
    p.reloading = s.reload > 0;
    if (core.vulnerable()) s.litAt ??= s.t; else s.litAt = null;
    if (shoots && s.litAt !== null && s.t - s.litAt >= react && s.cool <= 0 && s.reload <= 0) {
      s.cool = cadence; s.mag--; if (rng() < accuracy) core.damage(rng() < 0.15 ? 50 : 25, false);
      if (s.mag <= 0) s.reload = 1.65;
    }
    core.update(h, p);
  };
  s.run = (sec, until = () => false) => { const end = s.t + sec; while (s.t < end && !until()) s.step(); return s; };
  return s;
}
let n = 0; const ok = (w) => { n++; console.log('ok', w); };

// --- rays
{
  const o = { x: 0, y: 1, z: 0 }, d = { x: 0, y: 0, z: 1 };
  assert.ok(Math.abs(rayCapsule(o, d, { x: 0, y: 0, z: 5 }, { x: 0, y: 2, z: 5 }, 0.5) - 4.5) < 1e-9);
  assert.equal(rayCapsule(o, d, { x: 2, y: 0, z: 5 }, { x: 2, y: 2, z: 5 }, 0.5), Infinity);
  assert.ok(Math.abs(rayCapsule(o, d, { x: 0, y: 1, z: 5 }, { x: 0, y: 1, z: 5 }, 0.3) - 4.7) < 1e-9);
  ok('ray against capsules');
}
// --- entrance: three steps, closer each time, looked at or not; about 12 s; bullets ring
for (const looks of [true, false]) {
  const s = makeSim({ seed: 3, shoots: false }), c = s.core, p = s.p; const dists = [];
  c.update(1 / 60, p); assert.equal(c.st, 'enter'); assert.ok(Math.abs(Math.hypot(c.x - p.x, c.z - p.z) - 39) < 2.5);
  assert.equal(c.damage(25), 'ring');
  let t = 0, last = 0, look = true;
  while (c.st === 'enter' && t < 30) {
    t += 1 / 60; last += 1 / 60;
    const to = Math.atan2(p.x - c.x, p.z - c.z);
    if (looks) { if (c.step < 3 && last > 1.6) look = false; if (!look && last > 3.2) { look = true; last = 0; } if (c.step >= 3) look = true; }
    p.yaw = looks && look ? to : to + Math.PI;
    const before = c.step; c.update(1 / 60, p); if (c.step !== before) dists.push(Math.hypot(c.x - p.x, c.z - p.z));
  }
  assert.equal(c.st, 'fight'); assert.equal(dists.length, 3); assert.ok(dists[0] > dists[1] && dists[1] > dists[2], dists.join());
  assert.ok(t > 6 && t < 18, 'entrance ' + t.toFixed(1));
  ok(`entrance ${looks ? 'looking away and back' : 'never looking'}: ${t.toFixed(1)} s, ${dists.map((d) => d.toFixed(0)).join('/')} m`);
}
// --- every attack: hits one who stands, can be dodged with 300 ms reaction
for (const k of ['grab', 'leap', 'whip', 'cart']) {
  const only = { gap: [0.6, 1.2], open: [1.3, 1.8], combo: 0, weights: { [k]: 1 } };
  const cfg = { ...JESTER_CFG, p1: only, p2: only };
  let hits = 0, attacks = 0, still = 0, stillN = 0, lead = [9, 0];
  for (let seed = 1; seed <= 40; seed++) {
    const rates = seed % 4 === 0 ? (r) => 0.007 + r() * 0.03 : seed % 4 === 1 ? () => 1 / 30 : seed % 4 === 2 ? () => 1 / 144 : () => 1 / 60;
    const s = makeSim({ seed, cfg, god: true, shoots: false, dt: rates }); s.run(70);
    hits += s.hits[k] || 0; attacks += s.count[k] || 0; lead = [Math.min(lead[0], s.minEyesLead), Math.max(lead[1], s.maxEyesLead)];
    const z = makeSim({ seed, cfg, god: true, shoots: false, react: 1e9, stand: true }); z.run(70); still += z.hits[k] || 0; stillN += z.count[k] || 0;
  }
  assert.ok(attacks > 100, `${k} reached ${attacks}`);
  assert.ok(lead[0] >= 0.35 - 0.035 && lead[1] <= 0.6 + 0.035, `${k} warning ${lead.map((v) => v.toFixed(2))}`);
  assert.ok(still > stillN * 0.6, `${k} must hit one who stands: ${still}/${stillN}`);
  assert.ok(hits <= attacks * 0.01, `${k} dodged: ${hits} hits in ${attacks}`);
  ok(`${k}: ${attacks} attacks, warning ${lead[0].toFixed(2)}-${lead[1].toFixed(2)} s, hits on standing ${still}/${stillN}, on a 300 ms dodger ${hits}`);
}
// --- 200 random fights: no softlock, phase change exactly once, he stays in his field
{
  let dead = 0, won = 0, dur = [], seen = {};
  for (let seed = 1; seed <= 200; seed++) {
    const s = makeSim({ seed, react: 0.2 + (seed % 7) * 0.1, miss: (seed % 5) * 0.2, accuracy: 0.4 + (seed % 4) * 0.15, god: seed % 2 === 0, dt: (r) => (seed % 3 ? 1 / 60 : 0.007 + r() * 0.06) });
    let still = 0, prev = '';
    while (s.t < 900 && s.core.st !== 'done' && !s.died) {
      s.step();
      const c = s.core, key = c.st + ':' + c.out.mode + ':' + (c.act?.name || '');
      if (key === prev && c.st === 'fight') still += 1 / 60; else still = 0; prev = key;
      assert.ok(still < 25, `stuck in ${key} seed ${seed}`);
      assert.ok(Number.isFinite(c.x + c.z + c.yaw), 'finite'); assert.ok(Math.hypot(c.x - A.x, c.z - A.z) <= A.r + 0.6, 'inside the field, seed ' + seed);
    }
    assert.ok(s.core.st === 'done' || s.died, `no end, seed ${seed}: ${s.core.st} hp ${s.core.hp}`);
    assert.ok(s.phases <= 1 && s.core.phaseChanges <= 1);
    if (s.core.st === 'done') { assert.equal(s.core.phaseChanges, 1); won++; dur.push(s.t); } else dead++;
    for (const k in s.count) seen[k] = (seen[k] || 0) + s.count[k];
  }
  assert.deepEqual(Object.keys(seen).sort(), ['cart', 'grab', 'leap', 'whip']);
  ok(`200 random fights end (won ${won}, player died ${dead}), one phase change each, attacks ${JSON.stringify(seen)}`);
}
// --- balance: a normal player wins in 3-5 minutes and dies before that now and then
{
  const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const dur = [], stats = (miss) => { let die = 0; for (let seed = 1; seed <= 100; seed++) { const s = makeSim({ seed, miss, react: 0.35, accuracy: 0.65, cadence: 0.5 }); s.run(900, () => s.core.st === 'done' || s.died); if (s.died) die++; else dur.push(s.t); } return die; };
  const learning = stats(0.45), learnt = stats(0.15);
  console.log(`   balance: median win ${(med(dur) / 60).toFixed(1)} min; first tries (45% late) die ${learning}/100, with practice (15% late) ${learnt}/100`);
  assert.ok(med(dur) > 170 && med(dur) < 310, 'length ' + med(dur));
  assert.ok(learning > 40 && learnt < 40, `deaths ${learning} ${learnt}`);
  ok('balance');
}
// --- phase 2 arrives once, invulnerable while the horn tears
{
  const s = makeSim({ seed: 5, god: true }); s.run(900, () => s.core.st === 'tear');
  assert.equal(s.core.st, 'tear'); assert.equal(s.core.hp, JESTER_CFG.hp / 2); assert.equal(s.core.damage(999), 'ring'); assert.equal(s.core.hp, JESTER_CFG.hp / 2);
  s.run(900, () => s.core.st === 'done'); assert.equal(s.core.phaseChanges, 1); assert.ok(s.ev.filter((e) => e.name === 'torn').length === 1); ok('tear once, invulnerable');
}
// --- waits on the first reload; flees; death resets; a beaten one stays beaten
{
  const s = makeSim({ seed: 9, god: true, shoots: false }); s.run(60, () => s.core.st === 'fight' && !s.core.act);
  const c = s.core; let started = 0; s.reload = 1.65; const n0 = s.ev.filter((e) => e.name === 'attack').length; s.run(1.6); started = s.ev.filter((e) => e.name === 'attack').length - n0;
  assert.ok(s.ev.some((e) => e.name === 'waits')); assert.equal(started, 0); ok('waits through the first reload');
  s.p.x = A.x + 70; s.p.z = A.z; c.update(1 / 60, s.p); assert.equal(c.st, 'leave'); for (let i = 0; i < 150; i++) c.update(1 / 60, s.p); assert.equal(c.st, 'dormant'); assert.equal(c.out.visible, false);
  s.p.x = A.x + 26; c.update(1 / 60, s.p); assert.equal(c.st, 'enter'); ok('flee beyond 60 m: he bows and is gone, returns next time');
  c.reset(); assert.equal(c.st, 'dormant'); assert.equal(c.hp, JESTER_CFG.hp); assert.equal(c.phase, 1);
  c.setDefeated(); assert.equal(c.st, 'done'); c.update(1 / 60, s.p); assert.equal(c.st, 'done'); c.reset(); assert.equal(c.st, 'done'); c.reset(true); assert.equal(c.st, 'dormant'); ok('reset and defeated');
}
// --- save and load
{
  const mem = new Map(), st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const data = { day: 1, stage: 'ridge', hour: 14.2, at: [424, -512, 0], tonics: 3, vigour: 80, survey: [], spots: [], notes: [], stats: {}, base: {}, nwDone: false, playSec: 10 };
  writeSave({ ...data, jester: true }, st); assert.equal(readSave(st).jester, true);
  writeSave(data, st); assert.equal(!!readSave(st).jester, false); assert.equal(parseSave('{"v":1,"day":1,"stage":"ridge","jester":"yes"}').jester ?? false, false); ok('save and load');
}
// --- missing files: silently off
{
  const res = (ok_, type) => async () => ({ ok: ok_, headers: { get: () => type } });
  assert.equal(await assetsPresent(res(true, 'model/gltf-binary')), true);
  assert.equal(await assetsPresent(res(true, 'text/html')), false);
  assert.equal(await assetsPresent(res(false, '')), false);
  assert.equal(await assetsPresent(async () => { throw new Error('offline'); }), false); ok('missing asset files switch him off without errors');
}
// five kinds of trouble, at uneven frame times: never left alone for 4 s, never standing idle on top of the player
for (const kind of ['stand', 'into', 'circle', 'back']) for (const phase of [1, 2]) {
  const r = run(kind, phase, 11 + phase, 60);
  assert.ok(r.longest <= 4 && r.nearIdleMax < 0.6 && r.near > 0.6, `${kind} phase ${phase}: no attack for ${r.longest.toFixed(2)} s, idle near ${r.nearIdleMax.toFixed(2)} s, closest ${r.near.toFixed(2)} m`);
}
console.log('ok standing, walking into him, circling, backing off: at most 4 s without an attack, never idle on top of the player');
// a player who walks up to him and stays there must not freeze him
for (const phase of [1, 2]) {
  const A = JESTER_CFG.arena; let began = 0, last = 0, longest = 0;
  const core = createBossCore({ cfg: JESTER_CFG, rng: (() => { let q = 9 + phase; return () => ((q = (q * 16807) % 2147483647) / 2147483647); })(), emit: (e) => { if (e === 'attack') began++; }, clips: (k, d) => clipFor(k, d) });
  const p = { x: A.x + 27, z: A.z, yaw: 0, crouch: 0, reloading: false };
  for (let t = 0; t < 40 && core.st !== 'fight'; t += 1 / 60) core.update(1 / 60, p);
  if (phase === 2) { core.hp = JESTER_CFG.hp * 0.5; core.phase = 2; }
  let n = 0;
  for (let t = 0; t < 60; t += 1 / 60) { p.x = core.x + 1.3; p.z = core.z; p.yaw = Math.PI / 2; core.update(1 / 60, p); if (began > n) { n = began; last = t; } longest = Math.max(longest, t - last); }
  assert.ok(began >= 6 && longest < 14, `hugged in phase ${phase}: ${began} attacks, longest wait ${longest.toFixed(1)} s`);
  console.log(`ok hugging player, phase ${phase}: ${began} attacks in 60 s, longest ${longest.toFixed(1)} s between starts`);
}

console.log(`jesterBoss: ${n} checks passed`);
