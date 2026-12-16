import * as THREE from 'three';

/**
 * Naive surface nets over a signed-distance function (negative inside). Returns an indexed BufferGeometry with SDF-gradient normals,
 * baked ambient occlusion in `color` (r=g=b=ao*tint when colorFn is omitted) - used by the chalk giant skull and the barrow.
 * fn(x,y,z) -> distance; min/max = world-space bounds [x,y,z]; h = voxel size (m).
 */
export function surfaceNets(fn, min, max, h, colorFn) {
  const nx = Math.ceil((max[0] - min[0]) / h), ny = Math.ceil((max[1] - min[1]) / h), nz = Math.ceil((max[2] - min[2]) / h);
  const sx = nx + 1, sy = ny + 1, sz = nz + 1, D = new Float32Array(sx * sy * sz);
  const gi = (i, j, k) => i + sx * (j + sy * k);
  for (let k = 0; k < sz; k++) for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) D[gi(i, j, k)] = fn(min[0] + i * h, min[1] + j * h, min[2] + k * h);
  const cid = new Int32Array(nx * ny * nz).fill(-1), cI = (i, j, k) => i + nx * (j + ny * k), pos = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cx = [0, 1, 0, 1, 0, 1, 0, 1], cy = [0, 0, 1, 1, 0, 0, 1, 1], cz = [0, 0, 0, 0, 1, 1, 1, 1], d8 = new Float32Array(8);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let mask = 0; for (let c = 0; c < 8; c++) { const d = D[gi(i + cx[c], j + cy[c], k + cz[c])]; d8[c] = d; if (d < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let ax = 0, ay = 0, az = 0, n = 0;
    for (const [a, b] of E) {
      if ((d8[a] < 0) === (d8[b] < 0)) continue; const t = d8[a] / (d8[a] - d8[b]);
      ax += cx[a] + (cx[b] - cx[a]) * t; ay += cy[a] + (cy[b] - cy[a]) * t; az += cz[a] + (cz[b] - cz[a]) * t; n++;
    }
    cid[cI(i, j, k)] = pos.length / 3; pos.push(min[0] + (i + ax / n) * h, min[1] + (j + ay / n) * h, min[2] + (k + az / n) * h);
  }
  const idx = [], quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 0; i < nx; i++) { const a = D[gi(i, j, k)] < 0, b = D[gi(i + 1, j, k)] < 0; if (a !== b) quad(cid[cI(i, j - 1, k - 1)], cid[cI(i, j, k - 1)], cid[cI(i, j, k)], cid[cI(i, j - 1, k)], a); }
  for (let k = 1; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) { const a = D[gi(i, j, k)] < 0, b = D[gi(i, j + 1, k)] < 0; if (a !== b) quad(cid[cI(i - 1, j, k - 1)], cid[cI(i - 1, j, k)], cid[cI(i, j, k)], cid[cI(i, j, k - 1)], a); }
  for (let k = 0; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) { const a = D[gi(i, j, k)] < 0, b = D[gi(i, j, k + 1)] < 0; if (a !== b) quad(cid[cI(i - 1, j - 1, k)], cid[cI(i, j - 1, k)], cid[cI(i, j, k)], cid[cI(i - 1, j, k)], a); }
  const nv = pos.length / 3, nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), e = h * 0.5;
  for (let v = 0; v < nv; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    let gx = fn(x + e, y, z) - fn(x - e, y, z), gy = fn(x, y + e, z) - fn(x, y - e, z), gz = fn(x, y, z + e) - fn(x, y, z - e); const l = Math.hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l;
    nor[v * 3] = gx; nor[v * 3 + 1] = gy; nor[v * 3 + 2] = gz;
    let occ = 0; for (let s = 1; s <= 4; s++) { const d = s * 0.7; occ += Math.max(0, d - fn(x + gx * d, y + gy * d, z + gz * d)) / d; } const ao = Math.max(0.12, 1 - occ / 4 * 0.9);
    if (colorFn) { const c = colorFn(x, y, z, gx, gy, gz, ao); col[v * 3] = c[0]; col[v * 3 + 1] = c[1]; col[v * 3 + 2] = c[2]; } else { col[v * 3] = col[v * 3 + 1] = col[v * 3 + 2] = ao; }
  }
  for (let t = 0; t < idx.length; t += 3) { // winding: make faces agree with the gradient
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx2 = uy * vz - uz * vy, ny2 = uz * vx - ux * vz, nz2 = ux * vy - uy * vx;
    if (nx2 * nor[a] + ny2 * nor[a + 1] + nz2 * nor[a + 2] < 0) { const q = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = q; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(nv > 65535 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : new THREE.BufferAttribute(new Uint16Array(idx), 1)); g.computeBoundingSphere(); return g;
}

/* ---- sdf helpers ---- */
export const sdEllipsoid = (x, y, z, rx, ry, rz) => { const k0 = Math.hypot(x / rx, y / ry, z / rz), k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz)); return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(rx, ry, rz); };
export const sdBox = (x, y, z, hx, hy, hz, r = 0) => { const qx = Math.abs(x) - hx + r, qy = Math.abs(y) - hy + r, qz = Math.abs(z) - hz + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r; };
export const smin = (a, b, k) => { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => -smin(-a, -b, k);
