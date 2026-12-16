/**
 * Pure deterministic noise helpers (no THREE, node-testable). All functions are allocation-free:
 * derivative noise returns through the module scratch `nd` ({v, dx, dz}); read it immediately.
 */
export function hash2(ix, iz, seed = 0) {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** Mulberry32 PRNG: seeded sequence generator. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }

/** Value noise in [0,1], quintic interpolation. */
export function vnoise(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Value noise with analytic derivative. Result in nd = {v:[0,1], dx, dz}. */
export const nd = { v: 0, dx: 0, dz: 0 };
export function vnoiseD(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const du = 30 * fx * fx * (fx - 1) * (fx - 1), dv = 30 * fz * fz * (fz - 1) * (fz - 1);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  const k0 = a, k1 = b - a, k2 = c - a, k4 = a - b - c + d;
  nd.v = k0 + k1 * u + k2 * v + k4 * u * v;
  nd.dx = (k1 + k4 * v) * du;
  nd.dz = (k2 + k4 * u) * dv;
  return nd.v;
}
/** Fractal Brownian motion, [0,1]-ish (normalised by amplitude sum). Octaves are rotated to hide the lattice. */
export function fbm(x, z, oct = 4, seed = 0, lac = 2.03, gain = 0.5) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x, z, seed + i * 31);
    n += a; a *= gain;
    const t = x * 0.8 - z * 0.6; z = (x * 0.6 + z * 0.8) * lac + 17.3; x = t * lac + 9.1;
  }
  return s / n;
}
/**
 * "Eroded" fbm (IQ-style): each octave's amplitude is damped by the accumulated gradient, producing smooth
 * ridges and dendritic gullies instead of isotropic bumps. Returns ~[0,1].
 */
export function erodedFbm(x, z, oct = 5, seed = 0) {
  let s = 0, a = 0.5, n = 0, dx = 0, dz = 0;
  for (let i = 0; i < oct; i++) {
    vnoiseD(x, z, seed + i * 17);
    dx += nd.dx; dz += nd.dz;
    s += a * nd.v / (1 + 0.9 * (dx * dx + dz * dz));
    n += a; a *= 0.5;
    const nx = (x * 0.8 - z * 0.6) * 2.07 + 11.3, nz = (x * 0.6 + z * 0.8) * 2.07 + 4.7; x = nx; z = nz;
  }
  return s / n;
}
/** Ridged noise in [0,1] (1 at crests). */
export function ridged(x, z, oct = 3, seed = 0) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) {
    const v = 1 - Math.abs(vnoise(x, z, seed + i * 13) * 2 - 1); s += a * v * v; n += a; a *= 0.5;
    const nx = (x * 0.8 - z * 0.6) * 2.1 + 5.7, nz = (x * 0.6 + z * 0.8) * 2.1 + 3.1; x = nx; z = nz;
  }
  return s / n;
}
