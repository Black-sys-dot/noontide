/** node src/fps/reload.test.mjs — the reload timeline: speed limits, rest at both ends, release / catch, the cell's hand-overs, the cues. */
import assert from 'node:assert/strict';
import { VARIANTS, POSE_KEYS, sample, faded, neutral, events, eventsIn, cellAt, pullAt, PROTR, HOLD, FIRE_FROM, FADE, paceAt, realTime as RT } from './reload.js';

const DT = 1 / 240, TURN = 2 * Math.PI, WELL = { full: [0.183, -0.103, -0.612], short: [0.085, -0.15, -0.62] }, dir = [-0.45, -0.88, 0.13]; // the well at the slam, as the game has it
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const wrap = (d) => d - Math.round(d / TURN) * TURN;
const isTurn = (k) => k === 'flip' || k === 'twist';
/** fastest the picture may move: m/s and rad/s */
const LIMIT = { x: 3, y: 3, z: 2, pitch: 22, yaw: 17, roll: 19, flip: 34, twist: 24 };

/** no channel moves further between two samples than its speed allows (scale: the fade is allowed to be quicker) */
function steady(a, b, label, scale = 1) {
  for (const who of ['gun', 'right']) for (const k of POSE_KEYS) {
    const d = isTurn(k) ? wrap(b[who][k] - a[who][k]) : b[who][k] - a[who][k];
    assert.ok(Math.abs(d) <= LIMIT[k] * DT * scale, `${label} ${who}.${k} ${(d / DT).toFixed(1)}/s`);
  }
  assert.ok(Math.abs(wrap(b.spin - a.spin)) <= 40 * DT * scale, `${label} spin`);
  for (const k of ['open', 'spinShift', 'spinHand', 'unaim']) assert.ok(Math.abs(b[k] - a[k]) <= 30 * DT * scale, `${label} ${k}`);
  assert.ok(Math.abs(b.hand.w - a.hand.w) <= 14 * DT * scale, `${label} hand.w`);
  assert.ok(Math.abs(b.hand.palm - a.hand.palm) <= 20 * DT * scale, `${label} hand.palm`);
  for (let i = 0; i < 6; i++) assert.ok(Math.abs(b.left[i] - a.left[i]) <= (i < 3 ? 3 : 17) * DT * scale, `${label} left[${i}]`);
}
/** where the free cell is at t: in the hand before the toss, on its own after it */
const cellPos = (name, t) => (t < VARIANTS[name].toss ? sample(name, t).left.slice(0, 3) : cellAt(name, t, WELL[name], dir).slice());
const same = (a, b, tolP, tolR, label) => {
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < tolP, `${label} position`);
  for (const k of ['pitch', 'yaw', 'roll', 'flip', 'twist']) assert.ok(Math.abs(wrap(a[k] - b[k])) < tolR, `${label} ${k}`);
};

for (const [name, V] of Object.entries(VARIANTS)) {
  const N = Math.ceil(V.dur / DT), seen = [];
  let prev = sample(name, 0), prevCell = null;
  for (let i = 1; i <= N; i++) {
    const t = Math.min(V.dur, i * DT), p = sample(name, t);
    steady(prev, p, `${name} @${t.toFixed(3)}`);
    assert.ok(['well', 'flying', 'hand', 'air'].includes(p.cell));
    if (p.cell === 'hand') assert.ok(p.hand.w > 0.999, `${name} held cell without the hand @${t}`);
    if (p.cell !== seen.at(-1)) seen.push(p.cell);
    if (p.cell === 'hand' || p.cell === 'air') { const c = cellPos(name, t); if (prevCell) assert.ok(dist(c, prevCell) < 3 * DT, `${name} cell speed @${t.toFixed(3)}`); prevCell = c; }
    // held, the gun IS the hand's pose (so the fingers stay on it); in flight nothing else may touch it
    const T = V.throw;
    if (!T || t <= T.release || t >= T.catch) same(p.gun, p.right, 1e-9, 1e-9, `${name} held @${t.toFixed(3)}`);
    prev = p;
  }
  assert.deepEqual(seen, ['well', 'flying', 'hand', 'air', 'well'], name);

  if (V.throw) {
    const T = V.throw;
    let apart = 0; for (let t = T.release; t < T.catch; t += DT) { const p = sample(name, t); apart = Math.max(apart, dist([p.gun.x, p.gun.y, p.gun.z], [p.right.x, p.right.y, p.right.z])); }
    assert.ok(apart > 0.15, 'the gun really leaves the hand');
    for (const [label, at] of [['release', T.release], ['catch', T.catch]]) {
      // hand and grip within 5 mm and 5 degrees around the moment, and moving alike
      for (const t of [at - DT / 4, at, at + DT / 4]) { const p = sample(name, t); same(p.gun, p.right, 0.005, 5 * Math.PI / 180, `${name} ${label}`); }
      const h = 1e-5, a = sample(name, at - h), b = sample(name, at), c = sample(name, at + h);
      for (const who of ['gun', 'right']) for (const k of POSE_KEYS) {
        const before = wrap(b[who][k] - a[who][k]) / h, after = wrap(c[who][k] - b[who][k]) / h;
        assert.ok(Math.abs(before - after) < (k.length > 1 ? 0.6 : 0.08), `${name} ${label} ${who}.${k} velocity ${before.toFixed(2)} -> ${after.toFixed(2)}`);
      }
    }
    assert.ok(Math.abs(wrap(sample(name, T.catch - 1e-7).gun.flip)) < 1e-4, 'whole turns at the catch');
  }

  // the cell changes owner without a jump: hand to air (1 mm, 2 degrees), air to well
  const e = 1e-6, a = sample(name, V.toss - e), b = sample(name, V.toss + e);
  assert.equal(a.cell, 'hand'); assert.equal(b.cell, 'air');
  assert.ok(dist(cellPos(name, V.toss - e), cellPos(name, V.toss + e)) < 0.001, 'toss position');
  for (let i = 3; i < 6; i++) assert.ok(Math.abs(a.left[i] - b.left[i]) < 0.03, 'toss: wrist rotation');
  assert.ok(Math.abs(wrap(b.coin)) < 0.03 && b.settle === 0 && b.pull === 0, 'toss: the air cell starts with the hand rotation');
  const z = sample(name, V.slam - e);
  assert.ok(dist(cellPos(name, V.slam - e), WELL[name]) < 0.001, 'into the well: position');
  assert.ok(Math.abs(wrap(z.coin)) < 0.03 && z.settle === 1 && z.pull > 0.999 && z.protr < 1e-4, 'into the well: rotation');
  assert.equal(sample(name, V.slam).cell, 'well'); assert.equal(sample(name, V.slam).protr, 0);
  assert.ok(pullAt(name, V.pull) === 0 && pullAt(name, V.slam) === 1 && PROTR < 0.05);

  // both ends are the normal hold, exactly
  for (const t of [0, V.dur]) {
    const p = sample(name, t), n = neutral();
    for (const who of ['gun', 'right']) for (const k of POSE_KEYS) assert.ok(Math.abs(p[who][k] - n[who][k]) < 1e-12, `${name} ${who}.${k} at ${t}`);
    assert.ok(p.spin === 0 && p.spinHand === 0 && p.spinShift === 0 && p.open === 0 && p.hand.w === 0 && p.cell === 'well' && p.protr === 0 && p.power === 1 && p.flash === 0 && p.fill === 1, `${name} rest at ${t}`);
  }
  // cues: ammo leaves once and comes back once, whatever the frame length
  for (const step of [DT, 1 / 30, 0.1, V.dur + 1]) {
    const got = []; for (let t = 0; t < V.dur + step; t += step) got.push(...eventsIn(name, t, t + step));
    for (const n of ['eject', 'slam', 'power']) assert.equal(got.filter((x) => x === n).length, 1, `${name} ${n} step ${step}`);
  }
  assert.ok(V.slam < V.dur * FIRE_FROM, 'ammo is back before the trigger works again');
  assert.equal(events(name).some(([n]) => n === 'whoosh'), name === 'full');

  // interrupting at any time (also mid-air) blends back to the hold without a jump, within 0.2 s
  assert.ok(FADE <= 0.2);
  for (let t = 0; t <= V.dur; t += 0.01) {
    const p = sample(name, t); let q = faded(p, 1);
    for (const who of ['gun', 'right']) for (const k of POSE_KEYS) assert.ok(Math.abs(isTurn(k) ? wrap(q[who][k] - p[who][k]) : q[who][k] - p[who][k]) < 1e-9, `fade starts where it was ${who}.${k}`);
    for (let i = 1; i <= 24; i++) {
      const u = i / 24, b2 = faded(p, 1 - u * u * (3 - 2 * u));
      for (const who of ['gun', 'right']) for (const k of POSE_KEYS) { const d = isTurn(k) ? wrap(b2[who][k] - q[who][k]) : b2[who][k] - q[who][k]; assert.ok(Math.abs(d) < (isTurn(k) || k.length > 1 ? 0.35 : 0.05), `${name} fade @${t.toFixed(2)} ${who}.${k} ${d}`); }
      q = b2;
    }
    const end = faded(p, 0); assert.ok(end.spin === 0 && end.open === 0 && end.hand.w === 0 && end.power === 1);
    for (const who of ['gun', 'right']) for (const k of POSE_KEYS) assert.ok(Math.abs(end[who][k]) < 1e-12);
  }
  // a frozen moment can be sampled into a reused object and gives the same answer
  const reuse = neutral(); sample(name, 0.7, reuse); sample(name, 0.3, reuse); assert.deepEqual(reuse, sample(name, 0.3));
}
for (const [name, lo, hi] of [['full', 2.75, 3.1], ['short', 1.4, 1.65]]) { // the played length, and the same length when stepped at 60 and 30 frames a second
  const D = VARIANTS[name].dur, T = RT(name, D); assert.ok(T > lo && T < hi, `${name} plays ${T.toFixed(2)} s`);
  for (const fps of [60, 30]) { let t = 0, n = 0; while (t < D) { t += paceAt(name, t) / fps; n++; } assert.ok(Math.abs(n / fps - T) < 0.06, `${name} at ${fps} fps: ${(n / fps).toFixed(2)} s`); }
  let last = -1; for (let t = 0; t <= D; t += 0.01) { const r = RT(name, t); assert.ok(r > last); last = r; }
  console.log(`${name}: ${T.toFixed(2)} s played, slam at ${RT(name, VARIANTS[name].slam).toFixed(2)}, trigger from ${RT(name, D * FIRE_FROM).toFixed(2)}`);
}
assert.equal(VARIANTS.full.dur, 2.2); assert.equal(VARIANTS.short.dur, 1.2);
for (const V of Object.values(VARIANTS)) assert.ok(Math.abs(V.hand.at(-1)[0] + HOLD - V.dur) < 1e-9, 'the hand is home exactly at the end');
console.log('reload.test.mjs: all ok');
