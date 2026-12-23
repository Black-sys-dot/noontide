/** node src/fps/reload.test.mjs — the reload timeline: continuity, rest at both ends, the cell's whereabouts, the cues. */
import assert from 'node:assert/strict';
import { VARIANTS, sample, faded, neutral, events, eventsIn, cellPath, PROTR, HOLD, FIRE_FROM } from './reload.js';

const DT = 1 / 120, rest = [0, -0.0585, 0.027], dir = [0, -0.94, 0.35], start = [-0.1, -0.4, 0.2];
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
/** per-sample limits: metres, radians, weights */
function steady(a, b, label) {
  for (const k of ['x', 'y', 'z']) assert.ok(Math.abs(a.gun[k] - b.gun[k]) < 0.03, `${label} gun.${k}`);
  for (const k of ['pitch', 'yaw', 'roll']) assert.ok(Math.abs(a.gun[k] - b.gun[k]) < 0.12, `${label} gun.${k}`);
  const turn = 2 * Math.PI, d = a.spin - b.spin; assert.ok(Math.abs(d - Math.round(d / turn) * turn) < 0.3, `${label} spin ${d}`);
  for (const k of ['spinShift', 'spinHand', 'fill']) if (k !== 'fill') assert.ok(Math.abs(a[k] - b[k]) < 0.16, `${label} ${k}`);
  for (const k of ['w', 'palm', 'u']) assert.ok(Math.abs(a.hand[k] - b.hand[k]) < 0.16, `${label} hand.${k} ${a.hand[k]} ${b.hand[k]}`);
  assert.ok(Math.abs(a.hand.twist - b.hand.twist) < 0.4, `${label} twist`);
  assert.ok(Math.abs(a.unaim - b.unaim) < 0.16, `${label} unaim`);
  assert.ok(Math.abs(a.protr - b.protr) < 0.03 || a.cell !== b.cell, `${label} protr`);
  if (a.hand.w > 0.999 && b.hand.w > 0.999) assert.ok(dist(cellPath(start, rest, dir, a.hand.u), cellPath(start, rest, dir, b.hand.u)) < 0.04, `${label} cell path`);
}

for (const [name, V] of Object.entries(VARIANTS)) {
  const N = Math.ceil(V.dur / DT), seen = [];
  let prev = sample(name, 0);
  for (let i = 1; i <= N; i++) {
    const t = Math.min(V.dur, i * DT), p = sample(name, t);
    steady(prev, p, `${name} @${t.toFixed(3)}`);
    // the cell is in the well, in the (arrived) hand or flying, in that order; never nowhere
    assert.ok(['well', 'flying', 'hand'].includes(p.cell));
    if (p.cell === 'hand') assert.ok(p.hand.w > 0.999, `${name} held cell without the hand @${t}`);
    if (p.cell !== seen.at(-1)) seen.push(p.cell);
    prev = p;
  }
  assert.deepEqual(seen, ['well', 'flying', 'hand', 'well'], name);
  // the hand-over: the hand's target is exactly where the gun's cell appears
  const h = sample(name, V.handoff);
  assert.ok(dist(cellPath(start, rest, dir, sample(name, V.handoff - 1e-6).hand.u), rest.map((v, i) => v + dir[i] * PROTR)) < 1e-4);
  assert.equal(h.protr, PROTR); assert.equal(sample(name, V.slam).protr, 0);
  // both ends are the normal hold
  for (const t of [0, V.dur]) {
    const p = sample(name, t), n = neutral();
    for (const k in n.gun) assert.ok(Math.abs(p.gun[k]) < 1e-9, `${name} gun.${k} at ${t}`);
    assert.ok(p.spin === 0 && p.spinHand === 0 && p.spinShift === 0 && p.hand.w === 0 && p.cell === 'well' && p.protr === 0 && p.power === 1 && p.flash === 0 && p.fill === 1, `${name} rest at ${t}`);
  }
  // cues: ammo leaves once and comes back once, whatever the frame length
  for (const step of [DT, 1 / 30, 0.1, V.dur + 1]) {
    const got = []; for (let t = 0; t < V.dur + step; t += step) got.push(...eventsIn(name, t, t + step));
    for (const n of ['eject', 'slam', 'power']) assert.equal(got.filter((x) => x === n).length, 1, `${name} ${n} step ${step}`);
  }
  assert.ok(V.slam < V.dur * FIRE_FROM, 'ammo is back before the trigger works again');
  assert.equal(events(name).some(([n]) => n === 'whoosh'), name === 'full');
  // interrupting at any time blends back to the hold without a jump
  for (let t = 0; t <= V.dur; t += 0.05) {
    const p = sample(name, t); let a = faded(p, 1);
    steady(p, a, `${name} fade start @${t}`);
    for (let k = 1; k >= -1e-9; k -= DT / 0.16) { const b = faded(p, Math.max(0, k)); steady(a, b, `${name} fade @${t.toFixed(2)}`); a = b; }
    const end = faded(p, 0); assert.ok(end.spin === 0 && end.hand.w === 0 && Math.abs(end.gun.roll) < 1e-12 && end.power === 1);
  }
}
assert.equal(VARIANTS.full.dur, 1.65); assert.equal(VARIANTS.short.dur, 1.2);
for (const V of Object.values(VARIANTS)) assert.ok(Math.abs(V.gun.at(-1)[0] + HOLD - V.dur) < 1e-9, 'the gun is home exactly at the end');
console.log('reload.test.mjs: all ok');
