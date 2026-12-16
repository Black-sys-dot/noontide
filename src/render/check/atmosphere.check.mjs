// node src/render/check/atmosphere.check.mjs  -> prints displayed sky/cloud/ground colours per phase vs ART_BIBLE targets.
import { createAtmosphere, EXPOSURE_BASE, carcosaProfile } from '../atmosphere.js';
import { sunDirection, sunweight, sunElevation } from '../../core/sun.js';
import { display, acesFit, hexToLin } from '../tonemap.js';
const a = createAtmosphere(); const k = (c) => c.map((x) => x);
const rows = [[6, 'Dawn  06:00', '#F2A68E horizon'], [9, 'Morn  09:00', 'zen #4A93C9 hor #E8E0C8'], [12, 'NOON  12:00', 'zen #8FC3E6 hor #F3EBD0'], [15, 'Aft   15:00', 'zen #4A93C9'], [18, 'Dusk  18:00', 'peach->violet'], [18.65, 'Dusk 18:39', 'golden->saffron/rose, teal zenith, no stars'], [19.5, 'Dusk 19:30', 'deep teal, stars fading in'], [21, 'Night 21:00', 'zen #0C1E2E'], [8, '08:00 start', ''], [11, '11:00', '']];
let bad = 0;
for (const [h, label, note] of rows) {
  const y = sunDirection(h).y, W = sunweight(h); a.update(y, h, W, 0);
  const ev = a.ev + Math.log2(EXPOSURE_BASE), shown = (c) => display(c, ev, acesFit);
  const groundLit = [0.5, 0.45, 0.3].map((alb, i) => alb * (a.sunI * a.sunLight[i] * Math.max(0.0, y) / Math.PI + a.hemiI * a.hemiSky[i] / Math.PI * 0.6));
  const shadeL = [0.5, 0.45, 0.3].map((alb, i) => alb * a.hemiI * a.hemiSky[i] / Math.PI * 0.6);
  console.log(label.padEnd(12), 'el', (sunElevation(h) * 57.3).toFixed(1).padStart(6), 'W', W.toFixed(2), 'EV', a.ev.toFixed(2), '| zen', shown(a.zenith), 'hor', shown(a.horizon), 'anti', shown(a.anti), 'fog', shown(a.fogColor), 'cloudBot', shown(a.cloudAmbBot), 'cloudTop', shown(a.cloudSun.map((s, i) => s * 1.9 + a.cloudAmbTop[i])), 'ground', shown(groundLit), 'shade', shown(shadeL), 'stars', a.stars.toFixed(2), 'night', a.night.toFixed(2), '| sunI', a.sunI.toFixed(2), 'moonI', a.moonI.toFixed(2), 'hemiI', a.hemiI.toFixed(2), '  // ' + note);
}
// exact-target assertions at the key phases
const T = [[12, 'zenith', '#8FC3E6'], [12, 'horizon', '#F3EBD0'], [12, 'fogColor', '#F6F1DC'], [6.0, 'horizon', '#F2A68E']];
function dist(h1, h2) { const p = [0, 0, 0], q = [0, 0, 0]; for (let i = 0; i < 3; i++) { p[i] = parseInt(h1.slice(1 + 2 * i, 3 + 2 * i), 16); q[i] = parseInt(h2.slice(1 + 2 * i, 3 + 2 * i), 16); } return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }
for (const [h, key, hex] of T) { const y = sunDirection(h).y; a.update(y, h, sunweight(h), 0); const got = display(a[key], a.ev + Math.log2(EXPOSURE_BASE), acesFit); const d = dist(got, hex); console.log(`target ${h}h ${key} ${hex} got ${got} dist ${d.toFixed(1)}`); if (d > 40) { bad++; } }
// continuity: no NaN, smooth across the day
let prev = null, maxJump = 0; for (let h = 0; h < 24; h += 0.01) { a.update(sunDirection(h).y, h, sunweight(h), 0); const v = [...a.zenith, ...a.horizon, a.exposure, a.sunI, a.moonI, a.hemiI]; if (v.some((x) => !Number.isFinite(x))) { console.log('NaN at', h); bad++; } if (prev) for (let i = 0; i < v.length; i++) { const j = Math.abs(v[i] - prev[i]) / (Math.abs(prev[i]) + 0.05); if (j > maxJump) maxJump = j; } prev = v; }
console.log('max relative step per 0.01h (36s of game time ~0.6s real):', maxJump.toFixed(3));
const c3 = carcosaProfile(3); console.log('carcosa t=3', JSON.stringify(c3));
console.log(bad ? 'FAIL' : 'OK'); process.exit(bad ? 1 : 0);
