/**
 * Pure-JS procedural noise used by the sky/cloud system (no three.js dependency, runs in node for tests).
 * All generators are deterministic and TILEABLE so textures wrap seamlessly.
 *
 *  genShape3D(size)   -> Uint8Array RGBA  R = Perlin-Worley, G/B/A = inverted Worley at 3 frequencies (cloud shape)
 *  genDetail3D(size)  -> Uint8Array RGBA  RGB = inverted Worley at 3 higher frequencies (edge erosion), A = perlin
 *  genWeather(size)   -> Uint8Array RGBA  R coverage, G cloud type (flat..towering), B tower-core mask, A fine variation
 *  genNoise2D(size)   -> Uint8Array RGBA  4 independent tileable fbm channels (cirrus, halo breakup, etc)
 *  genBlueNoise(size) -> Uint8Array R     void-and-cluster blue noise (tileable)
 *  sampleWeather(w,size,u,v) bilinear CPU lookup (u,v in tile units, wrapped) -> [r,g,b,a] 0..1 (written to out)
 */
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash1(n) { // cheap integer hash -> [0,1)
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d); n = Math.imul(n ^ (n >>> 15), 0x846ca68b); return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
const mod = (a, n) => ((a % n) + n) % n;
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// ---- 3D periodic gradient (perlin) noise ---------------------------------------------------------------
function makeGrad3(seed, period) {
  const r = mulberry32(seed), n = period * period * period, g = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let x, y, z, l; do { x = r() * 2 - 1; y = r() * 2 - 1; z = r() * 2 - 1; l = x * x + y * y + z * z; } while (l > 1 || l < 1e-4);
    l = Math.sqrt(l); g[i * 3] = x / l; g[i * 3 + 1] = y / l; g[i * 3 + 2] = z / l;
  }
  return g;
}
/** perlin value in [0,1] at lattice-space point (x,y,z) with periodic lattice `p` */
function perlin3(g, p, x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = fade(xf), v = fade(yf), w = fade(zf); let acc = [0, 0];
  const dot = (ix, iy, iz, dx, dy, dz) => { const k = ((mod(iz, p) * p + mod(iy, p)) * p + mod(ix, p)) * 3; return g[k] * dx + g[k + 1] * dy + g[k + 2] * dz; };
  const x00 = lerp(dot(xi, yi, zi, xf, yf, zf), dot(xi + 1, yi, zi, xf - 1, yf, zf), u);
  const x10 = lerp(dot(xi, yi + 1, zi, xf, yf - 1, zf), dot(xi + 1, yi + 1, zi, xf - 1, yf - 1, zf), u);
  const x01 = lerp(dot(xi, yi, zi + 1, xf, yf, zf - 1), dot(xi + 1, yi, zi + 1, xf - 1, yf, zf - 1), u);
  const x11 = lerp(dot(xi, yi + 1, zi + 1, xf, yf - 1, zf - 1), dot(xi + 1, yi + 1, zi + 1, xf - 1, yf - 1, zf - 1), u);
  void acc; return clamp01(0.5 + 0.9 * lerp(lerp(x00, x10, v), lerp(x01, x11, v), w));
}
/** Worley feature-point table for `f` cells per tile (periodic). Returns Float32Array(f^3*3) of in-cell jitter. */
function makeWorleyPts(seed, f) { const r = mulberry32(seed), a = new Float32Array(f * f * f * 3); for (let i = 0; i < a.length; i++) a[i] = r(); return a; }
/** inverted Worley (1 = at a feature point). x,y,z in [0,1) tile coords */
function worley3(pts, f, x, y, z) {
  const px = x * f, py = y * f, pz = z * f, cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz); let best = 1e9;
  for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const nx = cx + i, ny = cy + j, nz = cz + k, idx = ((mod(nz, f) * f + mod(ny, f)) * f + mod(nx, f)) * 3;
    const dx = nx + pts[idx] - px, dy = ny + pts[idx + 1] - py, dz = nz + pts[idx + 2] - pz, d = dx * dx + dy * dy + dz * dz; if (d < best) best = d;
  }
  return clamp01(1 - Math.sqrt(best) * 1.0); // distance to nearest point is <~1 -> blobs
}

export function genShape3D(S = 64) {
  const out = new Uint8Array(S * S * S * 4), g4 = makeGrad3(11, 4), g8 = makeGrad3(12, 8), g16 = makeGrad3(13, 16);
  const w4 = makeWorleyPts(21, 4), w8 = makeWorleyPts(22, 8), w16 = makeWorleyPts(23, 16);
  let o = 0;
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S, w = z / S;
    const p = 0.55 * perlin3(g4, 4, u * 4, v * 4, w * 4) + 0.30 * perlin3(g8, 8, u * 8, v * 8, w * 8) + 0.15 * perlin3(g16, 16, u * 16, v * 16, w * 16);
    const a = worley3(w4, 4, u, v, w), b = worley3(w8, 8, u, v, w), c = worley3(w16, 16, u, v, w);
    const pw = p * 0.75 + a * 0.55 - 0.25; // Perlin-Worley blend: billows where worley blobs coincide with perlin highs (mean ~0.4)
    out[o++] = (clamp01(pw) * 255) | 0; out[o++] = (b * 255) | 0; out[o++] = (c * 255) | 0; out[o++] = (clamp01(a) * 255) | 0;
  }
  return out;
}
export function genDetail3D(S = 32) {
  const out = new Uint8Array(S * S * S * 4), a = makeWorleyPts(31, 3), b = makeWorleyPts(32, 6), c = makeWorleyPts(33, 12), g = makeGrad3(34, 6);
  let o = 0;
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S, w = z / S;
    out[o++] = (worley3(a, 3, u, v, w) * 255) | 0; out[o++] = (worley3(b, 6, u, v, w) * 255) | 0; out[o++] = (worley3(c, 12, u, v, w) * 255) | 0;
    out[o++] = (perlin3(g, 6, u * 6, v * 6, w * 6) * 255) | 0;
  }
  return out;
}

// ---- 2D periodic value noise ----------------------------------------------------------------------------
function lattice2(seed, p) { const r = mulberry32(seed), a = new Float32Array(p * p); for (let i = 0; i < a.length; i++) a[i] = r(); return a; }
function vnoise2(l, p, x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = fade(x - xi), yf = fade(y - yi);
  const f = (i, j) => l[mod(j, p) * p + mod(i, p)];
  return lerp(lerp(f(xi, yi), f(xi + 1, yi), xf), lerp(f(xi, yi + 1), f(xi + 1, yi + 1), xf), yf);
}
/** periodic fbm in [0,1]; `base` cells per tile, doubling per octave */
function fbm2(lats, base, oct, u, v, gain = 0.5) {
  let amp = 1, sum = 0, norm = 0, f = base;
  for (let i = 0; i < oct; i++) { sum += amp * vnoise2(lats[i], f, u * f, v * f); norm += amp; amp *= gain; f *= 2; }
  return sum / norm;
}
export function genWeather(S = 256, seed = 7) {
  const out = new Uint8Array(S * S * 4);
  const covL = [0, 1, 2, 3].map((i) => lattice2(seed * 100 + i, 6 * 2 ** i));   // fewer, bigger cells (~4 km vs ~2.4 km)
  const typL = [0, 1, 2].map((i) => lattice2(seed * 200 + i, 4 * 2 ** i));
  const coreL = [0, 1, 2, 3].map((i) => lattice2(seed * 300 + i, 8 * 2 ** i));
  const fineL = [0, 1, 2].map((i) => lattice2(seed * 400 + i, 32 * 2 ** i));
  let o = 0;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const f = fbm2(covL, 6, 4, u, v), c = clamp01((f - 0.30) / 0.44);              // coverage: ~35% of the map is cloud at neutral setting
    const t = clamp01(0.15 + 1.35 * fbm2(typL, 4, 3, u, v) * (0.55 + 0.6 * c) - 0.15);  // type: bigger/denser areas grow towers
    const core = fbm2(coreL, 8, 4, u, v), fine = fbm2(fineL, 32, 3, u, v);
    out[o++] = (c * 255) | 0; out[o++] = (clamp01(t) * 255) | 0; out[o++] = (clamp01((core - 0.3) / 0.45) * 255) | 0; out[o++] = (fine * 255) | 0;
  }
  return out;
}
/** CPU bilinear lookup of a weather/noise RGBA8 map; u,v are in TILE units (1 = one full tile), wraps. out: array(4) 0..1 */
export function sampleWeather(w, S, u, v, out) {
  const fx = (u - Math.floor(u)) * S - 0.5, fy = (v - Math.floor(v)) * S - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
  const xa = mod(x0, S), xb = mod(x0 + 1, S), ya = mod(y0, S), yb = mod(y0 + 1, S);
  const ia = (ya * S + xa) * 4, ib = (ya * S + xb) * 4, ic = (yb * S + xa) * 4, id = (yb * S + xb) * 4;
  for (let k = 0; k < 4; k++) out[k] = lerp(lerp(w[ia + k], w[ib + k], tx), lerp(w[ic + k], w[id + k], tx), ty) / 255;
  return out;
}
export function genNoise2D(S = 256, seed = 3) {
  const out = new Uint8Array(S * S * 4), chans = [];
  for (let c = 0; c < 4; c++) chans.push([0, 1, 2, 3, 4].map((i) => lattice2(seed * 1000 + c * 10 + i, (4 + c * 2) * 2 ** i)));
  let o = 0;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    for (let c = 0; c < 4; c++) out[o++] = (clamp01(fbm2(chans[c], 4 + c * 2, 5, u, v, 0.55)) * 255) | 0;
  }
  return out;
}
/** Void-and-cluster style blue noise (Ulichney), periodic, S x S, ranks scaled to 0..255. */
export function genBlueNoise(S = 64, seed = 5) {
  const N = S * S, r = mulberry32(seed), sigma = 1.9, rad = Math.ceil(sigma * 3.2);
  const kern = []; for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) kern.push([dx, dy, Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma))]);
  const energy = new Float32Array(N), bits = new Uint8Array(N);
  const splat = (i, s) => { const x = i % S, y = (i / S) | 0; for (const [dx, dy, w] of kern) energy[mod(y + dy, S) * S + mod(x + dx, S)] += s * w; };
  const extreme = (wantOne, wantMax) => { let bi = -1, bv = wantMax ? -1e9 : 1e9; for (let i = 0; i < N; i++) { if ((bits[i] === 1) !== wantOne) continue; const e = energy[i]; if (wantMax ? e > bv : e < bv) { bv = e; bi = i; } } return bi; };
  const initial = Math.max(2, Math.floor(N * 0.1)); for (let k = 0; k < initial; k++) { let i; do { i = (r() * N) | 0; } while (bits[i]); bits[i] = 1; splat(i, 1); }
  for (let guard = 0; guard < N; guard++) { const c = extreme(true, true); bits[c] = 0; splat(c, -1); const v = extreme(false, false); if (v === c) { bits[c] = 1; splat(c, 1); break; } bits[v] = 1; splat(v, 1); }
  const rank = new Float32Array(N), bits0 = bits.slice(), e0 = energy.slice();
  let ones = initial; // phase 1: remove tightest clusters, ranking downwards
  for (let n = ones - 1; n >= 0; n--) { const c = extreme(true, true); rank[c] = n; bits[c] = 0; splat(c, -1); }
  bits.set(bits0); energy.set(e0);
  for (let n = ones; n < N; n++) { const v = extreme(false, false); rank[v] = n; bits[v] = 1; splat(v, 1); } // phase 2+3: fill largest voids
  const out = new Uint8Array(N); for (let i = 0; i < N; i++) out[i] = Math.min(255, Math.floor((rank[i] / N) * 256)); return out;
}
