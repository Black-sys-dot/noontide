// Is every pose one a body could take? All clips at 60 fps: hip bend (-30 backward .. 125 forward), knees bending the right way, nothing under
// the floor, the weight over the feet (and hands / knees on the floor) whenever he holds still; planted cartwheel hands must not wander.
//   node --import ./tools/fool/notex.mjs tools/fool/pose.test.mjs [clip,clip]
import * as THREE from 'three';
import { loadRig } from './jload.mjs';
import { createJesterMoves } from '../../src/monsters/jesterMoves.js';
import { cartClip, IDLE_LEN } from '../../src/monsters/jesterClips.js';

const moves = createJesterMoves(await loadRig()), root = moves.root, B = moves.bones;
new THREE.Scene().add(root);
const CLIPS = { idle: [IDLE_LEN], walk: [3], run: [2.5], grab: [7], leap3: [6, 3], leap6: [6.5, 6], leap10: [6.6, 10], cart: [cartClip(7.2).len, 7.2], tear: [6.5], stagger: [0.9], whip: [6], defeat: [5.65] };
const P = (n) => root.worldToLocal(B[n].getWorldPosition(new THREE.Vector3()));
const Q = (b) => root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(b.getWorldQuaternion(new THREE.Quaternion()));
root.updateMatrixWorld(true);
const restQ = { L: Q(B.thighL).invert(), R: Q(B.thighR).invert() };
const deg = 180 / Math.PI;
/** distance from a point to the convex hull of others, all on the floor */
function outside(p, pts) {
  const cross = (o, a, b) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const s = [...pts].sort((a, b) => a.x - b.x || a.z - b.z), half = (l) => { const h = []; for (const q of l) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  const hull = [...half(s), ...half([...s].reverse())];
  if (hull.length > 2 && hull.every((a, i) => cross(a, hull[(i + 1) % hull.length], p) >= 0)) return 0;
  return Math.min(...hull.map((a, i) => { const b = hull[(i + 1) % hull.length], dx = b.x - a.x, dz = b.z - a.z, u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(a.x + dx * u - p.x, a.z + dz * u - p.z); }));
}
const only = process.argv[2]?.split(',') || Object.keys(CLIPS);
let total = 0;
for (const name of only) {
  const [len, dist] = CLIPS[name], mode = name.replace(/\d+$/, ''), cyc = mode === 'walk' ? 2.2 : mode === 'run' ? 5.5 : 0;
  moves.reset(); root.position.set(0, 0, 0);
  const look = new THREE.Vector3(), travel = (t) => (cyc ? cyc * t : moves.travelAt(mode, t, dist));
  const tick = (dt, t) => { look.set(0, 1.7, travel(len) + 7); moves.tick(dt, t, { mode, clipT: cyc ? undefined : t, look, dist }); };
  for (let i = 0; i < 90; i++) tick(1 / 60, 0);
  const bad = {}, note = (what, value, t) => { const b = (bad[what] ||= { worst: 0, n: 0, from: t, to: t }); b.n++; b.to = t; if (Math.abs(value) >= Math.abs(b.worst)) { b.worst = value; b.at = t; } };
  const hands = {}; let z = 0, prev = null, still = 0;
  const cart = mode === 'cart' ? cartClip(dist) : null;
  for (let f = 0; f <= Math.round(len * 60); f++) {
    const t = f / 60, n = travel(t); root.position.z += n - z; z = n; tick(f ? 1 / 60 : 0, t); root.updateMatrixWorld(true);
    const upright = !cart || Math.abs(Math.sin(cart.pose(t).wheel / 2)) < 0.12;
    const hips = P('hips'), U = P('spine2').sub(hips).normalize(), side = P('thighR').sub(P('thighL')).normalize(), F = side.clone().cross(U).normalize();
    for (const s of ['L', 'R']) {
      const T = P('shin' + s).sub(P('thigh' + s)).normalize(), S = P('foot' + s).sub(P('shin' + s)).normalize();
      const fwd = T.dot(F), down = -T.dot(U);
      if (Math.hypot(fwd, down) > 0.45) { const a = Math.atan2(fwd, down) * deg; if (a < -30) note('hip backward ' + s, a, t); if (a > 125) note('hip forward ' + s, a, t); }
      const X = new THREE.Vector3(1, 0, 0).applyQuaternion(Q(B['thigh' + s]).multiply(restQ[s]));
      const knee = Math.atan2(T.clone().cross(S).dot(X), T.dot(S)) * deg; if (knee < -12) note('knee wrong way ' + s, knee, t);
      for (const [b, min] of [['toe', 0.045], ['foot', 0.06], ['shin', 0.04], ['hand', 0.03]]) { const y = P(b + s).y; if (y < min) note(`under floor: ${b}${s}`, -(min - y), t); }
    }
    if (hips.y < 0.25) note('under floor: hips', -(0.25 - hips.y), t);
    // held still: is the weight over what carries it
    const keep = ['hips', 'head', 'handL', 'handR', 'footL', 'footR'].map(P);
    const speed = prev ? Math.max(...keep.map((x, i) => x.distanceTo(prev[i]) * 60)) : 9;
    prev = keep; still = speed < 0.12 ? still + 1 / 60 : 0;
    if (still > 0.2 && upright) {
      const com = new THREE.Vector3();
      for (const [n2, w] of [['hips', 0.26], ['spine2', 0.3], ['head', 0.08], ['shinL', 0.1], ['shinR', 0.1], ['thighL', 0.08], ['thighR', 0.08]]) com.addScaledVector(P(n2), w);
      const sup = ['toeL', 'toeR', 'footL', 'footR', 'handL', 'handR', 'shinL', 'shinR'].map(P).filter((p) => p.y < 0.24);
      const d = sup.length > 1 ? outside(com, sup) : 9;
      if (d > 0.1) note('weight not over the feet', d, t);
    }
    // cartwheel: a hand that carries him stays on its spot
    if (cart) for (const [s, g] of [['L', -1], ['R', 1]]) {
      const p = cart.pose(t); let d = g * 0.61 + p.wheel - Math.PI; const turn = Math.floor((g * 0.61 + p.wheel) / (2 * Math.PI)); d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) < 0.4 && p.turn > 0.999) { const h = B['hand' + s].getWorldPosition(new THREE.Vector3()), k = s + turn; hands[k] ||= { first: h, max: 0, n: 0 }; hands[k].max = Math.max(hands[k].max, h.distanceTo(hands[k].first)); hands[k].n++; }
    }
  }
  const list = Object.entries(bad);
  total += list.length;
  console.log(name.padEnd(8), list.length ? '' : 'ok', cart ? '| planted hands move at most ' + Object.entries(hands).map(([k, h]) => `${k}:${(h.max * 1000).toFixed(0)}mm/${h.n}f`).join(' ') : '');
  for (const [what, b] of list) console.log('    ', what.padEnd(26), 'worst', Math.abs(b.worst) > 3 ? b.worst.toFixed(0) + ' deg' : (b.worst * 100).toFixed(0) + ' cm', 'at', b.at.toFixed(2), `(${b.n} frames ${b.from.toFixed(2)}-${b.to.toFixed(2)})`);
}
console.log(total ? `${total} kinds of violation` : 'all clips clean');
