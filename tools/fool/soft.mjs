// Small CPU renderer for judging motion (no GPU, no browser): the drawn palette and painted data textures of the toon shader, depth edges as ink,
// a floor grid fixed in the world. Not the game's look, but the same shapes, silhouettes and timing.
import zlib from 'node:zlib';
import * as THREE from 'three';
import { images } from './jload.mjs';

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const PAL = Object.fromEntries(Object.entries({ // deep, mid, light, lit (as foolToon.js)
  mask: ['#22242f', '#50566a', '#8b90a0', '#cdd0d8'], horn: ['#262a39', '#535a6e', '#8c92a4', '#cbced7'], cowl: ['#210d14', '#43202a', '#6a2e37', '#8c3e47'],
  teeth: ['#1c1a1a', '#43423d', '#66635a', '#8b887a'], tan: ['#33332f', '#6c6a5e', '#a5a596', '#d9dbcd'], dark: ['#07070b', '#07070b', '#0a0a10', '#0a0a10'],
  rim: ['#2d3142', '#62687c', '#a2a7b6', '#dcdee4'], melt: ['#343a4e', '#73798f', '#acb1c0', '#d0d3dc'], chain: ['#1a1c27', '#464c5d', '#848a9b', '#c6c9d3'],
  core: ['#171a26', '#424858', '#59647c', '#59647c'], red: ['#1d0d15', '#3d1b26', '#602a35', '#8a4149'], corset: ['#0b0c12', '#1c202c', '#343a4c', '#767f95'],
  silver: ['#2a2f3d', '#4c5468', '#747d92', '#a9b1c2'], ruffin: ['#10121c', '#1c1f2c', '#2a2e3e', '#3a3f52'], capred: ['#1f0f17', '#3a1b23', '#66313a', '#90505a'],
  sash: ['#1f171a', '#382a2a', '#56423f', '#7a605a'], skin: ['#242836', '#4a5165', '#7f8596', '#bbc0cc'], ruff: ['#222635', '#3f455a', '#5f657a', '#8b91a5'],
  shoe: ['#2a2826', '#66615c', '#99938a', '#cdc4b2'],
}).map(([k, v]) => [k, v.map(hex)]));

function collect(root) {
  const list = [];
  root.traverse((o) => {
    if (!o.isMesh || /_ink$/.test(o.name) || o.name === 'halo') return;
    const kind = (o.material.name || '').replace('fool-', ''); if (!PAL[kind]) return;
    list.push({ o, kind, map: images[kind], n: o.geometry.attributes.position.count });
  });
  return list;
}
const cache = new WeakMap();
/** skins every visible mesh: world positions and normals */
export function skin(root, all = false) {
  let c = cache.get(root); if (!c) cache.set(root, (c = collect(root)));
  root.updateMatrixWorld(true);
  const m = new THREE.Matrix4(), tmp = new Float32Array(16 * 256);
  return c.filter((it) => { if (all) return true; for (let p = it.o; p; p = p.parent) if (!p.visible) return false; return true; }).map((it) => {
    const { o, n } = it, g = o.geometry, P = g.attributes.position, N = g.attributes.normal;
    it.P ||= new Float32Array(n * 3); it.N ||= new Float32Array(n * 3);
    let pal = null;
    if (o.isSkinnedMesh) {
      o.skeleton.update(); pal = tmp;
      for (let b = 0; b < o.skeleton.bones.length; b++) m.fromArray(o.skeleton.boneMatrices, b * 16).multiply(o.bindMatrix).premultiply(o.bindMatrixInverse).premultiply(o.matrixWorld).toArray(tmp, b * 16);
    } else o.matrixWorld.toArray(tmp, 0);
    const J = g.attributes.skinIndex, W = g.attributes.skinWeight, e = new Float64Array(12);
    for (let i = 0; i < n; i++) {
      let a = tmp;
      if (pal) {
        e.fill(0);
        for (let k = 0; k < 4; k++) { const w = W.getComponent(i, k); if (!w) continue; const j = J.getComponent(i, k) * 16; for (let c2 = 0; c2 < 4; c2++) for (let r = 0; r < 3; r++) e[c2 * 3 + r] += tmp[j + c2 * 4 + r] * w; }
      } else for (let c2 = 0; c2 < 4; c2++) for (let r = 0; r < 3; r++) e[c2 * 3 + r] = a[c2 * 4 + r];
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i);
      for (let r = 0; r < 3; r++) { it.P[i * 3 + r] = e[r] * x + e[3 + r] * y + e[6 + r] * z + e[9 + r]; it.N[i * 3 + r] = e[r] * nx + e[3 + r] * ny + e[6 + r] * nz; }
    }
    return it;
  });
}
/** draws one view into an RGB buffer. view: {yaw (deg, 0 = front, 90 = his right side seen), x,y,w,h, target:[x,y,z], height (metres shown)} */
export function draw(img, W, H, meshes, view) {
  const { x: vx = 0, y: vy = 0, w = W, h = H, yaw = 0, target = [0, 1.6, 0], height = 3.7, pitch = 4 } = view;
  const cy = Math.cos(yaw * Math.PI / 180), sy = Math.sin(yaw * Math.PI / 180), cp = Math.cos(pitch * Math.PI / 180), sp = Math.sin(pitch * Math.PI / 180);
  const R = [cy, 0, -sy], U = [-sy * sp, cp, -cy * sp], F = [sy * cp, sp, cy * cp];     // right, up, towards the camera
  const dist = 14, foc = (h / height) * dist;
  const zbuf = new Float32Array(w * h), id = new Uint8Array(w * h);
  // floor grid, fixed in the world
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const a = (px + 0.5 - w / 2) / foc, b = (h / 2 - py - 0.5) / foc;
    const d = [a * R[0] + b * U[0] - F[0], a * R[1] + b * U[1] - F[1], a * R[2] + b * U[2] - F[2]];
    const o = [target[0] + F[0] * dist, target[1] + F[1] * dist, target[2] + F[2] * dist];
    let col = [22, 23, 34];
    if (d[1] < -1e-5) {
      const t = -o[1] / d[1], gx = o[0] + d[0] * t, gz = o[2] + d[2] * t;
      if (Math.hypot(gx - target[0], gz - target[2]) < 7) {
        const lx = Math.abs(gx * 2 - Math.round(gx * 2)) / 2, lz = Math.abs(gz * 2 - Math.round(gz * 2)) / 2;
        col = lx < 0.012 || lz < 0.012 ? [92, 86, 66] : [52, 49, 42];
      }
    }
    const q = ((vy + py) * W + vx + px) * 3; img[q] = col[0]; img[q + 1] = col[1]; img[q + 2] = col[2];
  }
  const L = [-0.45, 0.62, 0.64], Lw = [L[0] * cy + L[2] * sy, L[1], -L[0] * sy + L[2] * cy];
  let mi = 0;
  for (const it of meshes) {
    mi++;
    const { P, N, n, kind, map } = it, g = it.o.geometry, idx = g.index, uv = g.attributes.uv, pal = PAL[kind];
    it.S ||= new Float32Array(n * 4);
    const S = it.S;
    for (let i = 0; i < n; i++) {
      const x = P[i * 3] - target[0], y = P[i * 3 + 1] - target[1], z = P[i * 3 + 2] - target[2];
      const depth = dist - (x * F[0] + y * F[1] + z * F[2]), k = foc / depth;
      S[i * 4] = w / 2 + (x * R[0] + y * R[1] + z * R[2]) * k; S[i * 4 + 1] = h / 2 - (x * U[0] + y * U[1] + z * U[2]) * k; S[i * 4 + 2] = 1 / depth;
      const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1;
      S[i * 4 + 3] = (N[i * 3] * Lw[0] + N[i * 3 + 1] * Lw[1] + N[i * 3 + 2] * Lw[2]) / l;
    }
    const cnt = idx ? idx.count : n;
    for (let t = 0; t < cnt; t += 3) {
      const a = idx ? idx.getX(t) : t, b = idx ? idx.getX(t + 1) : t + 1, c = idx ? idx.getX(t + 2) : t + 2;
      const ax = S[a * 4], ay = S[a * 4 + 1], bx = S[b * 4], by = S[b * 4 + 1], cx = S[c * 4], cyy = S[c * 4 + 1];
      const area = (bx - ax) * (cyy - ay) - (by - ay) * (cx - ax); if (!area) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
      const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cyy) - 0.5)), y1 = Math.min(h - 1, Math.floor(Math.max(ay, by, cyy) - 0.5));
      const back = area > 0;
      for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
        const fx = px + 0.5, fy = py + 0.5;
        const u = ((bx - fx) * (cyy - fy) - (by - fy) * (cx - fx)) / area, v = ((cx - fx) * (ay - fy) - (cyy - fy) * (ax - fx)) / area, s = 1 - u - v;
        if (u < -1e-4 || v < -1e-4 || s < -1e-4) continue;
        const iz = u * S[a * 4 + 2] + v * S[b * 4 + 2] + s * S[c * 4 + 2], p = py * w + px; if (iz <= zbuf[p]) continue;
        zbuf[p] = iz; id[p] = mi;
        let ndl = (u * S[a * 4 + 3] + v * S[b * 4 + 3] + s * S[c * 4 + 3]) * (back ? -1 : 1), lv, ink = 0, mul = 1;
        if (map && uv) {
          const tu = u * uv.getX(a) + v * uv.getX(b) + s * uv.getX(c), tv = u * uv.getY(a) + v * uv.getY(b) + s * uv.getY(c);
          const q = (Math.min(map.h - 1, Math.max(0, (tv * map.h) | 0)) * map.w + Math.min(map.w - 1, Math.max(0, (tu * map.w) | 0))) * map.ch;
          ink = map.data[q] < 133 ? 1 : 0; lv = (map.data[q + 1] / 255) * 3;
          if (kind === 'red' || kind === 'capred' || kind === 'sash' || kind === 'cowl') { if (ndl < -0.23) lv -= 0.75; mul = 0.45 + 1.1 * map.data[q + 2] / 255; }
          else { if (ndl < -0.18) lv -= 1; if (kind === 'horn' && ndl < 0.38) lv -= 1; else if (kind !== 'mask' && ndl < 0.07) lv -= 0.55; }
          if (kind === 'mask') ndl = Math.max(ndl, 0.2);
        } else lv = 0.9 + (ndl > 0 ? 1.05 : 0) + (ndl > 0.63 ? 0.9 : 0);
        const col = pal[Math.max(0, Math.min(3, Math.round(lv)))];
        const k = (0.86 + 0.22 * ndl) * mul, q = ((vy + py) * W + vx + px) * 3;
        if (ink || (back && kind !== 'tan')) { img[q] = 12; img[q + 1] = 13; img[q + 2] = 21; }
        else { img[q] = col[0] * k; img[q + 1] = col[1] * k; img[q + 2] = col[2] * k; }
      }
    }
  }
  // ink along silhouettes and depth steps
  for (let py = 1; py < h - 1; py++) for (let px = 1; px < w - 1; px++) {
    const p = py * w + px; if (!id[p]) continue;
    for (const o of [1, -1, w, -w]) {
      const q = p + o;
      if (!id[q] || 1 / zbuf[q] - 1 / zbuf[p] > 0.06) { const k = ((vy + py) * W + vx + px) * 3; img[k] = 10; img[k + 1] = 11; img[k + 2] = 19; break; }
    }
  }
}
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function chunk(type, data) {
  const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4); data.copy(b, 8);
  let c = -1; for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  b.writeInt32BE(c ^ -1, 8 + data.length); return b;
}
export function writePng(img, w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) Buffer.from(img.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
const FONT = { 0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111', 9: '111101111001111', '.': '000000000000010', s: '000011010001110', ' ': '000000000000000' };
export function label(img, W, x, y, text) {
  [...String(text)].forEach((ch, i) => { const g = FONT[ch]; if (!g) return; for (let k = 0; k < 15; k++) if (g[k] === '1') for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) { const q = ((y + ((k / 3) | 0) * 3 + a) * W + x + i * 12 + (k % 3) * 3 + b) * 3; img[q] = img[q + 1] = 230; img[q + 2] = 150; } });
}
