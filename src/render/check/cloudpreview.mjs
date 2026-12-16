// node src/render/check/cloudpreview.mjs <out.png> [hour] [yawDeg] [pitchDeg] [godGrow]
// CPU port of clouds.glsl.js march (single sample/pixel, no temporal) + analytic sky gradient -> PNG. Calibration aid only.
import fs from 'node:fs'; import zlib from 'node:zlib';
import * as THREE from 'three';
import { genShape3D, genDetail3D, genWeather, genBlueNoise } from '../noise.js';
import { createAtmosphere } from '../atmosphere.js';
import { acesFit } from '../tonemap.js';
import { CLOUD, godMassCPU } from '../clouds.js';
import { sunDirection, sunweight } from '../../core/sun.js';
const [out = 'cloud.png', hourS = '12', yawS = '0', pitchS = '22', godS = '0'] = process.argv.slice(2);
const hour = +hourS, yaw = +yawS * Math.PI / 180, pitch = +pitchS * Math.PI / 180, godGrow = +godS;
const SH = genShape3D(64), DT = genDetail3D(32), WX = genWeather(256, 7), BN = genBlueNoise(64);
const mod = (a, n) => ((a % n) + n) % n, lerp = (a, b, t) => a + (b - a) * t, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function tri(D, S, x, y, z, o) { // x,y,z in tile units
  const fx = x * S - 0.5, fy = y * S - 0.5, fz = z * S - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz), tx = fx - x0, ty = fy - y0, tz = fz - z0; o[0] = o[1] = o[2] = o[3] = 0;
  for (let k = 0; k < 8; k++) { const dx = k & 1, dy = (k >> 1) & 1, dz = (k >> 2) & 1, w = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz), i = ((mod(z0 + dz, S) * S + mod(y0 + dy, S)) * S + mod(x0 + dx, S)) * 4; for (let c = 0; c < 4; c++) o[c] += D[i + c] * w / 255; }
}
function wx2(x, z, o) { const S = 256, fx = x * S - 0.5, fy = z * S - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0; for (let c = 0; c < 4; c++) { const g = (i, j) => WX[(mod(j, S) * S + mod(i, S)) * 4 + c] / 255; o[c] = lerp(lerp(g(x0, y0), g(x0 + 1, y0), tx), lerp(g(x0, y0 + 1), g(x0 + 1, y0 + 1), tx), ty); } }
const cover = 0.5, a = createAtmosphere(), sd = sunDirection(hour, new THREE.Vector3()), W = sunweight(hour); a.update(sd.y, hour, W, 0);
const L = [sd.x, sd.y, sd.z], godA = [0, -5200, 2200, godGrow], godB = [0.5, 1.3];
const s4 = [0, 0, 0, 0], d4 = [0, 0, 0, 0], w4 = [0, 0, 0, 0];
function density(px, py, pz, lod, hnOut) {
  const hm = py - CLOUD.base; let hn = 0, dens = 0;
  wx2((px) / CLOUD.tile, (pz) / CLOUD.tile, w4);
  const cov = clamp(w4[0] + (cover - 0.5) * 1.2, 0, 1), typ = w4[1], core = w4[2];
  const ext = lerp(900, 1900, typ) + 2500 * typ * sst(0.15, 0.75, core) * sst(0.35, 0.75, cov), hr = hm / ext;
  const q = [px * CLOUD.shapeScale, py * CLOUD.shapeScale, pz * CLOUD.shapeScale];
  if (hr > 0 && hr < 1 && cov > 0.02) {
    const grad = sst(0, 0.09, hr) * (1 - sst(0.62, 1, hr)), covH = cov * (1 - hr * (1 - core) * 0.55);
    tri(SH, 64, q[0], q[1], q[2], s4); const wf = s4[1] * 0.5 + s4[2] * 0.3 + s4[3] * 0.2, shape = clamp(s4[0] + (wf - 0.48) * 0.9, 0, 1);
    dens = clamp((shape * grad - (1 - covH)) * 3.6, 0, 1); dens = dens * dens * (3 - 2 * dens) * lerp(0.85, 1, sst(0, 0.4, hr)); hn = hr;
  }
  let gd = 0;
  if (godA[3] > 0.001) { const gm = godMassCPU(px, py, pz, godA[0], godA[1], godA[2], godA[3], godB[0], godB[1]); if (gm > 0) { tri(SH, 64, q[0] * 0.8, q[1] * 0.8, q[2] * 0.8, s4); const s5 = [0, 0, 0, 0]; tri(SH, 64, q[0] * 2.3 + 0.57 * 0, q[1] * 2.3, q[2] * 2.3, s5); const mx = (u, v) => lerp(u, v, 0.45); const sh = clamp(mx(s4[0], s5[0]) + ((mx(s4[1], s5[1]) * 0.5 + mx(s4[2], s5[2]) * 0.3 + mx(s4[3], s5[3]) * 0.2) - 0.48), 0, 1); gd = clamp((sh * (0.55 + 0.45 * gm) - (1 - gm)) / Math.max(gm, 0.05), 0, 1); hn = clamp((py - 1500) / (4300 * godA[3]), 0, 1); } }
  let d = Math.max(dens, gd);
  if (lod > 0 && d > 0) { tri(DT, 32, px * CLOUD.detailScale, py * CLOUD.detailScale, pz * CLOUD.detailScale, d4); const f = d4[0] * 0.5 + d4[1] * 0.3 + d4[2] * 0.2, er = lerp(f, 1 - f, clamp(hn * 5, 0, 1)); d = clamp((d - er * 0.5) / (1 - er * 0.5), 0, 1); }
  hnOut[0] = hn; return d;
}
const hg = (mu, g) => { const g2 = g * g; return (1 - g2) / (4 * Math.PI * Math.pow(Math.max(1 + g2 - 2 * g * mu, 1e-4), 1.5)); };
const phaseDual = (mu, c) => Math.min(4 * Math.PI * (hg(mu, -0.25 * c) * 0.70 + hg(mu, 0.80 * c) * 0.30), 14);
const Wd = +(process.env.WD || 192), Hd = Math.round(Wd * 9 / 16), img = new Uint8Array(Wd * Hd * 4), hnv = [0];
const fwd = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)]; const right = [Math.cos(yaw), 0, Math.sin(yaw)];
const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]].map((v) => -v * -1);
const ty = Math.tan(35 * Math.PI / 180), tx = ty * Wd / Hd, N = 36, LS = 4, cam = [0, 5, 0];
const sunE = a.cloudSun, ambT = a.cloudAmbTop, ambB = a.cloudAmbBot, mu0 = (r) => r[0] * L[0] + r[1] * L[1] + r[2] * L[2];
let stats = { hit: 0, sumT: 0 };
for (let j = 0; j < Hd; j++) for (let i = 0; i < Wd; i++) {
  const nx = ((i + 0.5) / Wd) * 2 - 1, ny = 1 - ((j + 0.5) / Hd) * 2;
  let rd = [0, 1, 2].map((k) => fwd[k] + nx * tx * right[k] + ny * ty * up[k]); const l = Math.hypot(...rd); rd = rd.map((v) => v / l);
  // analytic sky
  const hk = Math.exp(-Math.max(rd[1], 0) * 4), sky = [0, 1, 2].map((k) => lerp(a.zenith[k], a.horizon[k], hk));
  const mu = mu0(rd), ang = Math.acos(clamp(mu, -1, 1)); const glow = Math.exp(-ang * 8) * 0.55 + Math.exp(-ang * 2.2) * 0.1; for (let k = 0; k < 3; k++) sky[k] += a.sunLight[k] * glow * 0.8 * a.sunUp;
  let T = 1, acc = [0, 0, 0];
  if (rd[1] > 0.004) {
    const t0 = Math.max((CLOUD.base - cam[1]) / rd[1], 0); let t1 = Math.min((CLOUD.top - cam[1]) / rd[1], CLOUD.maxDist); const Ls = t1 - t0;
    if (t0 < CLOUD.maxDist && Ls > 0) {
      const s0 = Ls / (N + 0.02 * N * N); let t = t0 + s0 * (BN[(i % 64) + (j % 64) * 64] / 255), first = -1;
      for (let s = 0; s < N && t < t1 && T > 0.03; s++) {
        const stp = s0 * (1 + 0.04 * s), p = [cam[0] + rd[0] * t, cam[1] + rd[1] * t, cam[2] + rd[2] * t];
        const d = density(p[0], p[1], p[2], 1, hnv); if (d < 0.004) { t += stp * 1.5; continue; } if (first < 0) first = t;
        const sigma = d * CLOUD.ext; let od = 0, lt = 40, ls = 40; const hh = [0];
        for (let k = 0; k < LS; k++) { od += density(p[0] + L[0] * lt, p[1] + L[1] * lt, p[2] + L[2] * lt, 0, hh) * ls * CLOUD.ext; lt += ls; ls *= 2.1; }
        od += density(p[0] + L[0] * 1500, p[1] + L[1] * 1500, p[2] + L[2] * 1500, 0, hh) * 1100 * CLOUD.ext;
        let aa = 1, b = 1, c = 1, sE = 0; for (let n = 0; n < 4; n++) { sE += b * phaseDual(mu, c) * Math.exp(-od * aa); aa *= 0.5; b *= 0.5; c *= 0.5; } sE *= 0.56;
        sE *= lerp(1, 1 - Math.exp(-d * 5), 0.5 * (1 - Math.max(mu, 0)));
        const hn = hnv[0], mt = sst(0, 1, hn), amb = [0, 1, 2].map((k) => lerp(ambB[k], ambT[k], mt) * lerp(0.45, 1, T));
        const dT = Math.exp(-sigma * stp); for (let k = 0; k < 3; k++) acc[k] += T * (1 - dT) * (sunE[k] * sE + amb[k]); T *= dT; t += stp;
      }
      if (first >= 0) { const at = Math.exp(-first / CLOUD.haze); T = 1 - (1 - T) * at; acc = acc.map((v) => v * at); stats.hit++; stats.sumT += T; }
    }
  }
  const col = [0, 1, 2].map((k) => acc[k] + T * sky[k]); const ex = a.exposure, m = acesFit(col.map((v) => v * ex)); const o = (j * Wd + i) * 4;
  for (let k = 0; k < 3; k++) { const v = m[k]; img[o + k] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); } img[o + 3] = 255;
}
console.log(`hour ${hour} sunY ${sd.y.toFixed(2)} exposure ${a.exposure.toFixed(2)} cloudSun ${a.cloudSun.map((v) => v.toFixed(2))} hit ${(stats.hit / (Wd * Hd)).toFixed(2)} meanT ${(stats.sumT / Math.max(1, stats.hit)).toFixed(2)}`);
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = -1; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const raw = Buffer.alloc((Wd * 4 + 1) * Hd); for (let y = 0; y < Hd; y++) Buffer.from(img.buffer, y * Wd * 4, Wd * 4).copy(raw, y * (Wd * 4 + 1) + 1);
const ih = Buffer.alloc(13); ih.writeUInt32BE(Wd, 0); ih.writeUInt32BE(Hd, 4); ih[8] = 8; ih[9] = 6;
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
