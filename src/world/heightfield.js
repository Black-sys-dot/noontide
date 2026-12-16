/**
 * Deterministic terrain. SIGNATURE IS A CONTRACT (other modules import this file directly): heightAt(x,z)->metres, normalAt(x,z,out).
 * Pure (no THREE), allocation-free, node-testable.
 *
 * Layout (GDD s4): Golden Steppe = south/centre (rolling swells), Whitebirch Wood = west/north-west (hollows),
 * Chalk Giants' Ridge = north-east escarpment (eroded + terraced chalk, ~175 m crest at z<-950).
 * Authored "stamps" flatten the ground under camps, monoliths, the skull and the rib arches so landmarks sit right.
 */
import { clamp, smoothstep, vnoise, fbm, ridged, erodedFbm } from './noise.js';
import { SITES, HILLFIGURE, REAPER_PATHS } from './sites.js';

export const HEIGHT_MAX = 290; // conservative global upper bound (m) used by ray marches
export const RIDGE_H = 175;

/** Ridge uplift 0..RIDGE_H: grows northward (profile ~a^2.2) and eastward. */
export function upliftAt(x, z) {
  const a = clamp((-z - 120) / 850);
  if (a <= 0) return 0;
  const X = smoothstep(200, 520, x);
  return X <= 0 ? 0 : RIDGE_H * Math.pow(a, 2.2) * X;
}
/** 0..1 ridge/chalk presence (uplift normalised). */
export function ridgeAt(x, z) { return upliftAt(x, z) / RIDGE_H; }
/** 0..1 Whitebirch Wood mask (west/north-west, wobbly edge). */
export function woodAt(x, z) {
  const jx = x + (fbm(x / 95, z / 95, 2, 9) - 0.5) * 110, jz = z + (fbm(x / 95 + 40, z / 95, 2, 10) - 0.5) * 110;
  return smoothstep(-110, -260, jx) * (1 - smoothstep(40, 220, jz)) * (1 - smoothstep(0.02, 0.1, ridgeAt(x, z)));
}
/** 1 inside the sun-giant figure area, fades out over ~40 m (used to keep the slope clean under the hill-figure). */
export function figureMask(x, z) { return 1 - smoothstep(78, 120, Math.hypot(x - HILLFIGURE.x, z - HILLFIGURE.z)); }

function terrace(h) { const t = h / 10, f = t - Math.floor(t); return (Math.floor(t) + smoothstep(0.3, 0.7, f)) * 10; }

/** Terrain without authored stamps. */
function heightRaw(x, z) {
  let h = 17;
  h += (fbm(x / 520, z / 520, 3, 1) - 0.5) * 28;
  h += (fbm(x / 150, z / 150, 3, 2) - 0.5) * 6.4;
  h += (vnoise(x / 38, z / 38, 3) - 0.5) * 0.9;
  const wm = woodAt(x, z);
  if (wm > 0.001) {
    const r = ridged(x / 110, z / 110, 3, 4);
    h += wm * ((fbm(x / 240, z / 240, 3, 6) - 0.5) * 24 - 11 * r + 4);
  }
  const up = upliftAt(x, z);
  if (up > 0.5) {
    const um = up / RIDGE_H, fig = figureMask(x, z);
    const dm = smoothstep(0.02, 0.32, um) * (1 - 0.88 * fig);
    h += up + dm * (erodedFbm(x / 210, z / 210, 5, 5) - 0.385) * 120;
    const tm = 0.5 * dm;
    if (tm > 0.01) h += (terrace(h) - h) * tm;
    h += dm * (ridged(x / 60, z / 60, 2, 8) - 0.35) * 5; // fine chalk crenulation
  }
  return h;
}

/** Stamps: circular plateaus blended into the raw field. Plateau height sampled once from the raw field. */
const STAMPS = [];
for (const s of SITES) {
  if (!s.flat) continue;
  const sx = s.id === 'giant_skull' ? s.x : s.x, sz = s.id === 'giant_skull' ? s.z + 18 : s.z;
  STAMPS.push({ x: s.x, z: s.z, r0: s.flat[0], r1: s.flat[1], h: heightRaw(sx, sz) });
}

export function heightAt(x, z) {
  let h = heightRaw(x, z);
  for (let i = 0; i < STAMPS.length; i++) {
    const s = STAMPS[i], dx = x - s.x, dz = z - s.z, d2 = dx * dx + dz * dz;
    if (d2 >= s.r1 * s.r1) continue;
    const d = Math.sqrt(d2), t = 1 - smoothstep(s.r0, s.r1, d);
    h += (s.h - h) * t;
  }
  return h;
}
/** Plateau height of a flattened site (undefined if the site has no stamp). */
export function siteGroundY(id) { const s = SITES.find((q) => q.id === id); return s && s.flat ? heightAt(s.x, s.z) : undefined; }

export function normalAt(x, z, out = [0, 1, 0], e = 0.75) {
  const hx = heightAt(x - e, z) - heightAt(x + e, z), hz = heightAt(x, z - e) - heightAt(x, z + e), l = Math.hypot(hx, 2 * e, hz);
  out[0] = hx / l; out[1] = 2 * e / l; out[2] = hz / l; return out;
}
/** Slope 0..1: 1 - normal.y (0 flat, ~0.18 = 35 deg, 0.29 = 45 deg). */
export function slopeAt(x, z) { const e = 0.75, hx = heightAt(x - e, z) - heightAt(x + e, z), hz = heightAt(x, z - e) - heightAt(x, z + e); return 1 - 2 * e / Math.hypot(hx, 2 * e, hz); }

/* ---- reaper paths (trampled lanes) ---- */
const PATHS = REAPER_PATHS.map((pts) => {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { pts, x0: x0 - 14, x1: x1 + 14, z0: z0 - 14, z1: z1 + 14 };
});
/** 0..1: 1 on the trampled lane centre, 0 beyond ~3.2 m. Lanes meander with low-frequency noise. */
export function laneAt(x, z) {
  let best = 1e9;
  for (let k = 0; k < PATHS.length; k++) {
    const P = PATHS[k]; if (x < P.x0 || x > P.x1 || z < P.z0 || z > P.z1) continue;
    const px = x + (vnoise(x / 23, z / 23, 21) - 0.5) * 7, pz = z + (vnoise(x / 23 + 50, z / 23, 22) - 0.5) * 7;
    const pts = P.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1], vx = bx - ax, vz = bz - az;
      const t = clamp(((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz)), dx = px - (ax + vx * t), dz = pz - (az + vz * t);
      const d = dx * dx + dz * dz; if (d < best) best = d;
    }
  }
  return best > 100 ? 0 : 1 - smoothstep(1.1, 3.4, Math.sqrt(best));
}

export function regionAt(x, z) {
  if (ridgeAt(x, z) > 0.045) return 'ridge';
  return woodAt(x, z) > 0.5 ? 'wood' : 'steppe';
}
/** Biome mask bundle written into `out`: {wood, ridge, lane, steppe}. */
export function biomeAt(x, z, out = {}) {
  const wood = woodAt(x, z), ridge = clamp(ridgeAt(x, z) * 6), lane = laneAt(x, z);
  out.wood = wood; out.ridge = ridge; out.lane = lane; out.steppe = clamp(1 - wood) * clamp(1 - ridge); return out;
}
export { STAMPS };
