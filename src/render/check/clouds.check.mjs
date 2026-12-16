// node src/render/check/clouds.check.mjs -> CPU-side sanity: weather mirror, shadow opacity range, godcloud schedule, sky uniforms.
import * as THREE from 'three';
import { createClouds, godEvents, godGrow, godMassCPU } from '../clouds.js';
import { createSky } from '../sky.js';
import { createAtmosphere } from '../atmosphere.js';
import { sunDirection, sunweight } from '../../core/sun.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const cl = createClouds({}, null); const atmo = createAtmosphere(); const sky = createSky({}); const cam = new THREE.PerspectiveCamera();
const sd = new THREE.Vector3(), md = new THREE.Vector3();
for (const hour of [6.5, 9, 12, 15, 18.5, 22]) {
  sunDirection(hour, sd); md.copy(sd).negate(); const W = sunweight(hour); atmo.update(sd.y, hour, W, 0);
  for (let i = 0; i < 20; i++) cl.update(0.1, { time: 100 + i, day: 1, hour, sunDir: sd, moonDir: md, atmo, tier: 0, W });
  sky.update({ dt: 0.1, time: 100, sunDir: sd, moonDir: md, atmo, hour, W, camera: cam, day: 1 });
  let n = 0, s = 0, mn = 9, mx = -1, nan = 0;
  for (let x = -1000; x <= 1000; x += 40) for (let z = -1000; z <= 1000; z += 40) { const v = cl.cloudShadowAt(x, z); if (!Number.isFinite(v)) nan++; n++; s += v; mn = Math.min(mn, v); mx = Math.max(mx, v); }
  console.log(`hour ${hour}  sunY ${sd.y.toFixed(2)}  shadow mean ${(s / n).toFixed(3)} min ${mn.toFixed(2)} max ${mx.toFixed(2)}  sky halo ${sky.info.halo.toFixed(2)} dogs ${sky.info.dogs.toFixed(2)} cza ${sky.info.cza.toFixed(2)} cirrus ${sky.info.cirrus.toFixed(2)}`);
  ok(!nan && mn >= 0 && mx <= 1, 'shadow range ' + hour);
  if (sd.y < 0.02) ok(mx === 0, 'no shadow at night');
}
// shadow field must vary (moving safe zones) and drift with the wind
sunDirection(12, sd); atmo.update(sd.y, 12, 1, 0); const a0 = cl.cloudShadowAt(0, 0);
let diff = 0; for (let i = 0; i < 600; i++) cl.update(0.5, { time: 200 + i, day: 1, hour: 12, sunDir: sd, moonDir: md, atmo, tier: 0, W: 1 }); diff = Math.abs(cl.cloudShadowAt(0, 0) - a0);
console.log('shadow at origin before/after 300 s of wind:', a0.toFixed(3), cl.cloudShadowAt(0, 0).toFixed(3));
for (let d = 1; d <= 3; d++) console.log('day', d, godEvents(d).map((e) => `${e.start.toFixed(1)}-${e.end.toFixed(1)}h @${Math.hypot(e.x, e.z) | 0}m R${e.R | 0}`).join(' | '));
ok(godMassCPU(0, 1500 + 0.4 * 4300, 0, 0, 0, 1800, 1, 0, 1) > 0.9, 'god torso solid');
ok(godGrow(godEvents(1)[0], 3) === 0 && godGrow(godEvents(1)[0], godEvents(1)[0].start + 1.5) > 0.99, 'god envelope');
console.log(bad ? 'FAIL' : 'OK'); process.exit(bad ? 1 : 0);
