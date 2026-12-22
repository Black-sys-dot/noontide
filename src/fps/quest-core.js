/** Pure quest logic (no DOM, no three scene): stage machine, stage clock, cache position, cipher ring. Tested by quest.test.mjs. */
import { sunDirection } from '../core/sun.js';
import { CHAPTERS, WINDOW, PACE, val } from './chapters.js';

export const STAGES = Object.keys(CHAPTERS);
/** The only legal transition out of `stage` is its own event; anything else leaves the stage unchanged. */
export function nextStage(stage, event) { const c = CHAPTERS[stage]; return c && c.on === event && c.next ? c.next : stage; }

export { WINDOW, PACE };
export const inWindow = (h) => h >= WINDOW[0] && h <= WINDOW[1];
/** Clock per stage: it creeps toward `cap` and waits there, so no stage can be missed. rate = game hours per real second. */
export const CLOCK = Object.fromEntries(Object.values(CHAPTERS).map((c) => [c.id, { cap: c.clock.cap, rate: (h) => val(c.clock.rate, h) }]));
export function advanceHour(stage, hour, dt) { const c = CLOCK[stage]; return hour >= c.cap ? hour : Math.min(c.cap, hour + c.rate(hour) * dt); }

/** Horizontal unit vector of the shadow cast at `hour` (x east, z south), from the game's own sun. */
export function shadowDir(hour) { const s = sunDirection(hour), l = Math.hypot(s.x, s.z) || 1; return { x: -s.x / l, z: -s.z / l }; }
/** The cache: `paces` along the Gnomon's shadow at `hour`. If something stands there, slide along the same line (direction is the clue). */
export function cachePosition(mono, hour = 10, paces = 60, blocked = () => false) {
  const d = shadowDir(hour);
  for (const off of [0, 3, -3, 6, -6, 9, -9]) { const r = paces * PACE + off, x = mono.x + d.x * r, z = mono.z + d.z * r; if (!blocked(x, z)) return { x, z, dist: r }; }
  return { x: mono.x + d.x * paces * PACE, z: mono.z + d.z * paces * PACE, dist: paces * PACE };
}

export const CIPHER_SHIFT = 3;
export function caesar(text, shift) { return text.replace(/[A-Z]/g, (c) => String.fromCharCode((c.charCodeAt(0) - 65 - shift + 52) % 26 + 65)); }
export const ringSolved = (shift) => ((shift % 26) + 26) % 26 === CIPHER_SHIFT;

/** Best standing spot among shaded, unblocked grid points around `c`: the one with most shaded neighbours, then nearest. */
export function pickShadeSpot(c, shaded, blocked, radius = 24, step = 1) {
  const cells = new Map(), key = (i, j) => i + ',' + j, n = Math.round(radius / step);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { const x = c.x + i * step, z = c.z + j * step; if (Math.hypot(i, j) <= n && !blocked(x, z) && shaded(x, z)) cells.set(key(i, j), { i, j, x, z }); }
  let best = null, bs = -1e9;
  for (const q of cells.values()) { let k = 0; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (cells.has(key(q.i + a, q.j + b))) k++; const s = k - Math.hypot(q.x - c.x, q.z - c.z) * 0.15; if (s > bs) { bs = s; best = { x: q.x, z: q.z, score: k }; } }
  return best ? { ...best, cells: cells.size } : null;
}
