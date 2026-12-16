import { mulberry32, hash1 } from './noise.js';
/**
 * Procedural cumulus sprite atlas for the LOW tier (no raymarch). 4x4 tiles of `T` px, RGBA8.
 * rgb = grey self-shaded luminance (lit upper-left, dark flat base), a = cloud opacity. Pure JS (node-testable).
 * Replaced by the generated `sky_cumulus_sprites` art asset when it exists (same layout).
 */
const fade = (t) => t * t * (3 - 2 * t);
function vnoise(seed, x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = fade(x - xi), yf = fade(y - yi);
  const h = (i, j) => hash1(((i * 73856093) ^ (j * 19349663) ^ (seed * 83492791)) | 0);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}
const fbm = (seed, x, y) => 0.5 * vnoise(seed, x, y) + 0.27 * vnoise(seed + 1, x * 2.1, y * 2.1) + 0.14 * vnoise(seed + 2, x * 4.3, y * 4.3) + 0.09 * vnoise(seed + 3, x * 8.7, y * 8.7);
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function makePuffs(tile) {
  const r = mulberry32(900 + tile * 31), puffs = [], n = 9 + ((r() * 6) | 0), tower = r() < 0.35;
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1), x = (r() - 0.5) * (tower ? 0.6 : 1.1) * (1.0 - 0.4 * k), top = tower ? k * 0.85 : k * 0.5;
    puffs.push({ x: 0.5 + x * 0.52, y: 0.27 + top * 0.46 * (0.45 + 0.55 * r()), r: (tower ? 0.21 : 0.235) * (1.0 - 0.4 * k) * (0.75 + 0.5 * r()) }); // kept well inside the tile (>= ~0.1 margin) so nothing is cut by the tile border
  }
  return puffs;
}
function density(puffs, seed, x, y) {
  let d = 0;
  for (const p of puffs) { const dx = (x - p.x) / p.r, dy = (y - p.y) / (p.r * 0.92), q = 1 - (dx * dx + dy * dy); if (q > 0) d += q * q * 1.3; }
  const n = fbm(seed, x * 7, y * 7);
  d = d * (0.62 + 0.75 * n) - (1 - n) * 0.12;
  return d * (0.25 + 0.75 * sstep(0.14, 0.32, y)); // soft, slightly flattened base (no hard cut)
}
export function genCumulusAtlas(T = 128) {
  const S = T * 4, out = new Uint8Array(S * S * 4);
  const L = [-0.55, 0.83]; // towards light in tile space (up-left)
  for (let tile = 0; tile < 16; tile++) {
    const puffs = makePuffs(tile), tx = (tile % 4) * T, ty = Math.floor(tile / 4) * T, seed = 40 + tile * 5;
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
      const x = (i + 0.5) / T, y = (j + 0.5) / T;
      const d = density(puffs, seed, x, y);
      const edge = sstep(0.03, 0.17, Math.min(x, 1 - x, y, 1 - y)); // alpha always reaches 0 well before the tile border (no rectangles, no bleed into neighbours)
      const a = sstep(0.08, 0.70, d) * edge;
      const dl = density(puffs, seed, x + L[0] * 0.07, y + L[1] * 0.07);
      let lum = 0.58 + (d - dl) * 2.4 + 0.28 * (y - 0.35) + 0.12 * (fbm(seed + 9, x * 14, y * 14) - 0.5);
      lum *= 0.86 + 0.14 * sstep(0.18, 0.5, y); // darker flat bottom
      lum = Math.min(1, Math.max(0.4, lum));
      const o = ((ty + j) * S + (tx + i)) * 4, v = lum * 255; // rgb is valid everywhere (no grey fringe when bilinear filtering across the alpha edge)
      out[o] = out[o + 1] = out[o + 2] = v | 0; out[o + 3] = (Math.min(1, a) * 255) | 0;
    }
  }
  return out;
}
