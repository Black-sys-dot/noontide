// Smoothness of the Noonwife's motion: every clip and state change at 30/60/90/144 fps and with uneven frames; every bone
// (body and cloth, rendered positions, in her own space). Reports jerks and back-and-forth buzzing.
// Run: node src/monsters/test/wifejitter.test.mjs      (WIFE_DIR=<another monsters folder> to compare)
import * as THREE from 'three';
import { loadWife } from './wifeglb.mjs';

const dir = process.env.WIFE_DIR ? 'file://' + process.env.WIFE_DIR : new URL('..', import.meta.url).href;
const { createWifeRig, sweepTravel, SWEEP } = await import(dir.replace(/\/?$/, '/') + 'wifeRig.js');
const rig = createWifeRig(await loadWife());
const scene = new THREE.Scene(); scene.add(rig.root);
const flat = () => 0, smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const cloth = (n) => /^(skirt|veil|shawl|ribbon)\d/.test(n);

/** name -> (t) => ({ ctl, speed (m/s along her facing), turn (rad/s), jump (extra metres this frame, along facing) }) */
const SC = {
  walk: [4, () => ({ speed: 1.2, ctl: { mode: 'loco' } })],
  turn: [4, (t) => ({ speed: 1.2, turn: t > 1 && t < 3 ? 1.6 : 0, ctl: { mode: 'loco' } })],
  hunt: [4, () => ({ speed: 4.6, ctl: { mode: 'loco' } })],
  transition: [5, (t) => ({ speed: 1.2 + 3.4 * smooth((t - 1) / 1.4) - 3.4 * smooth((t - 3.6) / 0.6), ctl: { mode: 'loco' } })],
  sweep: [3.6, (t) => (t < 0.8 ? { speed: 1.2, ctl: { mode: 'loco' } } : { speed: 0, at: sweepTravel(t - 0.8), ctl: { mode: 'sweep', clipT: SWEEP.pre + t - 0.8 } })],
  stagger: [3.8, (t) => (t < 0.8 || t > 3 ? { speed: 1.2, ctl: { mode: 'loco' } } : { speed: 0, at: -0.75 * smooth((t - 0.84) / 0.38) - 0.75 * smooth((t - 1.26) / 0.38), ctl: { mode: 'stagger', clipT: 0.3 + t - 0.8 } })],
  standoff: [6, (t) => (t < 1 ? { speed: 1.2, ctl: { mode: 'loco' } } : { speed: 0.85, turn: t > 3.5 && t < 4.6 ? 2.2 : 0, ctl: { mode: 'pace' } })],
  bow: [4.5, (t) => (t < 0.8 ? { speed: 1.2, ctl: { mode: 'loco' } } : { speed: 0, ctl: { mode: 'bow', clipT: t - 0.8 } })],
};
const RATES = { 30: () => 1 / 30, 60: () => 1 / 60, 90: () => 1 / 90, 144: () => 1 / 144, uneven: null };

const names = rig.bones.map((b) => b.name);
const tips = rig.bones.map((b) => (b.children.some((c) => c.isBone) ? null : new THREE.Vector3(0, cloth(b.name) ? 0.35 : 0, 0)));
const v = new THREE.Vector3(), inv = new THREE.Matrix4();
function run(sc, rate) {
  const [dur, f] = SC[sc];
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const dtf = RATES[rate] || (() => 0.008 + 0.025 * rnd());
  rig.reset(); rig.root.position.set(0, 0, 0); rig.root.rotation.y = 0;
  let t = 0, at = 0, px = [], vel = [];
  const turned = [];
  const out = { jerk: 0, jerkCloth: 0, rev: 0, revCloth: 0, buzz: 0, buzzCloth: 0 };
  for (let warm = 0; warm < 60; warm++) { rig.root.position.z += f(0).speed / 60; rig.tick(1 / 60, 0, { ground: flat, ...f(0).ctl }); }
  while (t < dur) {
    const dt = dtf(); t += dt;
    const s = f(t), move = s.speed * dt + (s.at !== undefined ? s.at - at : 0);
    at = s.at ?? 0;
    rig.root.rotation.y += (s.turn || 0) * dt;
    rig.root.position.x += Math.sin(rig.root.rotation.y) * move; rig.root.position.z += Math.cos(rig.root.rotation.y) * move;
    rig.tick(dt, t, { ground: flat, headYaw: 0.3, ...s.ctl });
    scene.updateMatrixWorld(true); inv.copy(rig.root.matrixWorld).invert();
    for (let i = 0; i < rig.bones.length; i++) {
      v.copy(tips[i] || v.set(0, 0, 0)).applyMatrix4(rig.bones[i].matrixWorld).applyMatrix4(inv);
      if (px[i]) {
        const nv = v.clone().sub(px[i]).divideScalar(dt * 60); // metres per 1/60 s
        if (vel[i]) {
          const jerk = nv.distanceTo(vel[i]) / Math.max(1, dt * 60); // change of that per 1/60 s
          const c = cloth(names[i]);
          if (c) out.jerkCloth = Math.max(out.jerkCloth, jerk); else out.jerk = Math.max(out.jerk, jerk);
          const back = nv.dot(vel[i]) < 0 && nv.length() * dt * 60 > 0.002 && vel[i].length() * dt * 60 > 0.002;
          if (back) { if (c) out.revCloth++; else out.rev++; }
          if (back && turned[i]) { if (c) out.buzzCloth++; else out.buzz++; } // there and back and there again: jitter
          turned[i] = back;
        }
        vel[i] = nv;
      }
      (px[i] ||= new THREE.Vector3()).copy(v);
    }
  }
  return out;
}

// limits: peak change of velocity (mm per 1/60 s, per 1/60 s) for the calm moves; zig-zags per second for all
const LIMIT = { jerkCloth: 110, jerk: 105, buzzCloth: 3, buzz: 2 };
let fails = 0;
console.log('scenario     fps      jerk mm cloth/body   reversals cloth/body   zig-zags cloth/body');
for (const sc of Object.keys(SC)) for (const rate of Object.keys(RATES)) {
  const o = run(sc, rate), per = 1 / SC[sc][0];
  const n = (x, w) => String(Math.round(x)).padStart(w);
  console.log(sc.padEnd(12), rate.padEnd(7), n(o.jerkCloth * 1000, 8), n(o.jerk * 1000, 5), n(o.revCloth, 14), n(o.rev, 5), n(o.buzzCloth, 14), n(o.buzz, 5));
  const bad = [];
  if (sc !== 'sweep' && sc !== 'stagger') { // those two are violent on purpose: only their buzzing is limited
    if (o.jerkCloth * 1000 > LIMIT.jerkCloth) bad.push('cloth jerk'); if (o.jerk * 1000 > LIMIT.jerk) bad.push('body jerk');
  }
  // a shot is a jolt: the whole of her turns round in one frame, at the hit and again as she catches herself
  const jolt = sc === 'stagger' ? 5 : 1;
  if (o.buzzCloth * per > LIMIT.buzzCloth * jolt) bad.push('cloth zig-zag'); if (o.buzz * per > LIMIT.buzz * jolt) bad.push('body zig-zag');
  if (bad.length) { fails++; console.log('FAIL', sc, rate, bad.join(', ')); }
}
console.log(fails ? `${fails} FAILED` : 'all smooth'); process.exit(fails ? 1 : 0);
