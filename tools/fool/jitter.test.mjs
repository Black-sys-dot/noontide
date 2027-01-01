// Smoothness of the Fool: every clip, loop wrap and clip change at 30/45/60/75/144 fps and with uneven frames; every bone and a sample of skinned
// vertices (rendered positions, in his own space), planted-foot slide, and agreement between frame rates.
// Run from the copy root:  node tools/fool/jitter.test.mjs [scenario]
import * as THREE from 'three';
import { loadRig } from './jload.mjs';
import { skin } from './soft.mjs';
import { createJesterMoves } from '../../src/monsters/jesterMoves.js';

const moves = createJesterMoves(await loadRig()), root = moves.root, B = moves.bones;
new THREE.Scene().add(root);
const SPD = { walk: 2.2, run: 5.5 }, cyc = (m) => m in SPD;
/** a part: [mode, seconds, clip offset] - the root goes with walk speed or with the clip's own travel */
const SC = {
  idle: [['idle', 17]],
  walk: [['walk', 5]],
  turn: [['walk', 5, 0, 1.6]],
  run: [['run', 4]],
  runturn: [['run', 5, 0, 1.6]],
  grab: [['grab', 7]],
  leap3: [['leap', 6, 3]],
  leap6: [['leap', 6.5, 6]],
  leap10: [['leap', 6.6, 10]],
  cart: [['cart', 5.4, 7.2]],
  tear: [['tear', 6.5]],
  stagger: [['stagger', 1.4]],
  whip: [['whip', 6]],
  defeat: [['defeat', 8]],
  toidle: [['walk', 2.23], ['idle', 2]],
  changes: [['idle', 1.3], ['walk', 2.23], ['idle', 1.5], ['walk', 1.37], ['grab', 7], ['walk', 1.6], ['leap', 6.5, 6], ['idle', 1], ['whip', 6], ['stagger', 0.9], ['tear', 6.5], ['run', 1.9], ['cart', 5.4, 7.2], ['run', 1.3], ['idle', 1]],
  cut: [['idle', 4.75], ['walk', 1.31], ['grab', 2.0], ['walk', 1.0], ['leap', 0.9, 6], ['stagger', 0.9], ['whip', 2.1], ['stagger', 0.9], ['run', 0.77], ['stagger', 0.9], ['grab', 3.35], ['idle', 2]],   // clips broken off half way
};
const RATES = { 30: () => 1 / 30, 45: () => 1 / 45, 60: () => 1 / 60, 75: () => 1 / 75, 144: () => 1 / 144, uneven: null };
const names = Object.keys(B), chain = names.map((n) => /^(horn|chain|strip|cape|sash|trouser|sleeve)/.test(n));
const inv = new THREE.Matrix4(), v = new THREE.Vector3();
const vname = [];
const toeW = [new THREE.Vector3(), new THREE.Vector3()];

function points(verts) {
  inv.copy(root.matrixWorld).invert();
  const out = names.map((n) => B[n].getWorldPosition(new THREE.Vector3()).applyMatrix4(inv));
  if (verts) for (const it of skin(root, true)) for (let i = 0; i < it.n; i += 37) (vname[out.length - names.length] = `${it.o.name}#${i}`), out.push(new THREE.Vector3(it.P[i * 3], it.P[i * 3 + 1], it.P[i * 3 + 2]).applyMatrix4(inv));
  return out;
}
function run(sc, rate, verts, keep) {
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const dtf = RATES[rate] || (() => 0.007 + 0.028 * rnd());
  moves.reset(); root.position.set(0, 0, 0); root.rotation.set(0, 0, 0);
  const look = new THREE.Vector3(1.5, 1.7, 12);
  for (let i = 0; i < 90; i++) moves.tick(1 / 60, 0, { mode: SC[sc][0][0], clipT: cyc(SC[sc][0][0]) ? undefined : 0, look, dist: SC[sc][0][2] });
  const o = { body: [0], cloth: [0], vert: [0], zig: 0, zigWhere: {}, slide: 0, slideAt: '', frames: [], whip: [0], near: 9 };
  let wp = null, wv = null;
  let T = 0, prev = null, vel = null, turned = [], planted = [null, null], part = 0;
  for (const [mode, dur, dist, spin = 0] of SC[sc]) {
    let t = 0, trav = 0;
    const travel = (x) => (cyc(mode) ? SPD[mode] * x : moves.travelAt(mode, x, dist));
    while (t < dur - 1e-6) {
      const dt = Math.min(dtf(), dur - t); t += dt; T += dt;
      const move = travel(t) - trav; trav += move;
      root.rotation.y += spin * (t > 1 && t < 3 ? dt : 0);
      root.position.x += Math.sin(root.rotation.y) * move; root.position.z += Math.cos(root.rotation.y) * move;
      look.set(root.position.x + 1.5, 1.7, root.position.z + 8);
      moves.tick(dt, T, { mode, clipT: cyc(mode) ? undefined : t, look, dist });
      if (keep) o.frames.push([T, ['head', 'handL', 'handR', 'footL', 'footR', 'hips'].map((n) => B[n].getWorldPosition(new THREE.Vector3()))]);
      // planted feet: the ball of the foot must not move over the ground while it is down
      ['toeL', 'toeR'].forEach((n, i) => {
        B[n].getWorldPosition(toeW[i]);
        if (toeW[i].y < 0.0915 && !spin && mode !== 'cart' && !(mode === 'defeat' && t > 5.65)) { planted[i] ||= toeW[i].clone(); const d = Math.hypot(toeW[i].x - planted[i].x, toeW[i].z - planted[i].z); if (d > o.slide) { o.slide = d; o.slideAt = `${n} ${mode} ${t.toFixed(2)} (part ${part}, after ${SC[sc][part - 1]?.[0]})`; } }
        else planted[i] = null;
      });
      const p = points(verts);
      // the long chain: its joints, only while it is out
      if (moves.whip.group.visible) {
        if (mode === 'whip' && ((t > 2.05 && t < 2.5) || (t > 3.9 && t < 4.3))) for (const x of moves.whip.points.slice(4)) { const l = root.worldToLocal(x.clone()); if (l.y < 3.2) o.near = Math.min(o.near, Math.hypot(l.x, l.z)); }
        const w = [5, 14, 23, 32].map((i) => root.worldToLocal(moves.whip.points[i].clone()));
        const nv = wp && w.map((x, i) => x.clone().sub(wp[i]).divideScalar(dt * 60));
        if (nv && wv && dt > 0.004) nv.forEach((x, i) => { const j = x.distanceTo(wv[i]) / Math.max(1, dt * 60); if (j > o.whip[0]) o.whip = [j, `chain ${t.toFixed(2)}`]; });
        wp = w; wv = nv;
      } else wp = wv = null;
      if (prev && dt > 0.004) {                            // (a sliver of a frame at a clip's end says nothing)
        const nv = p.map((x, i) => x.clone().sub(prev[i]).divideScalar(dt * 60));
        if (vel) for (let i = 0; i < p.length; i++) {
          const j = nv[i].distanceTo(vel[i]) / Math.max(1, dt * 60), k = i >= names.length ? 'vert' : chain[i] ? 'cloth' : 'body';
          if (j > o[k][0]) o[k] = [j, `${names[i] || 'vertex'} ${mode} ${t.toFixed(2)}`];
          const back = nv[i].dot(vel[i]) < 0 && nv[i].length() * dt * 60 > 0.003 && vel[i].length() * dt * 60 > 0.003;
          if (back && turned[i]) { o.zig++; const w = `${names[i] || vname[i - names.length]} ${mode} ${t.toFixed(1)}`; o.zigWhere[w] = (o.zigWhere[w] || 0) + 1; }
          turned[i] = back;
        }
        vel = nv;
      } else if (prev) { vel = null; }
      prev = p;
    }
    part++;
  }
  o.seconds = T;
  return o;
}
/** biggest difference between the same moment at another frame rate and at 144 fps */
function agree(a, b) {
  let max = 0, at = '';
  for (const [t, pts] of a.frames) {
    let i = 1; while (i < b.frames.length - 1 && b.frames[i][0] < t) i++;
    const [t0, p0] = b.frames[i - 1], [t1, p1] = b.frames[i], k = Math.min(1, Math.max(0, (t - t0) / (t1 - t0 || 1)));
    pts.forEach((p, j) => { const d = v.lerpVectors(p0[j], p1[j], k).distanceTo(p); if (d > max) { max = d; at = `${['head', 'handL', 'handR', 'footL', 'footR', 'hips'][j]} t=${t.toFixed(2)}`; } });
  }
  return [max, at];
}
const mm = (x) => String(Math.round(x * 1000)).padStart(5);
console.log('jerk = change of velocity between two frames, mm per 1/60 s per 1/60 s (body bones / hanging bones / skinned vertices); zig = there-and-back-and-there');
console.log('scenario fps     body cloth vert   zig/s  slide mm   worst body | worst cloth');
const only = process.argv[2];
for (const sc of only ? only.split(',') : Object.keys(SC)) {
  const ref = run(sc, 144, false, true);
  for (const rate of Object.keys(RATES)) {
    const o = run(sc, rate, rate === '60' || rate === 'uneven', true);
    console.log(sc.padEnd(8), rate.padEnd(6), mm(o.body[0]), mm(o.cloth[0]), o.vert[0] ? mm(o.vert[0]) : '    -', (o.zig / o.seconds).toFixed(1).padStart(6), mm(o.slide).padStart(7),
      '  ', o.body[1], '|', o.cloth[1], o.near < 9 ? `| chain nearest his middle ${mm(o.near).trim()}mm` : '', o.whip[0] ? `| chain ${mm(o.whip[0]).trim()} ${o.whip[1]}` : '', rate === '144' ? '' : `| vs144 ${mm(agree(o, ref)[0]).trim()}mm ${agree(o, ref)[1]}`, o.slide > 0.02 ? 'SLIDE ' + o.slideAt : '');
    if (process.env.ZIG) console.log(Object.entries(o.zigWhere).sort((a, b) => b[1] - a[1]).slice(0, 6), o.vert[1]);
  }
}
