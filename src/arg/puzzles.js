/**
 * Pure puzzle logic (no DOM, no render): monolith table, cache geometry, sundial rule, Eye gate, Yellow tiers, Y1 decode.
 * Coordinates: x east, z south (north = -Z). Bearings in compass degrees (0=N, 90=E).
 */
import { shadowBearingDeg, sunElevation } from '../core/sun.js';
import { decode, decodeBits, encode } from './glyphs.js';
import { PLAY, FINAL_PHRASE, Y4_GRID } from './content.js';
import { normPhrase } from './ciphers.js';

const D2R = Math.PI / 180;
export const TOLERANCE_DEG = 4;       // shadow must point within 4 deg of the cache
export const CACHE_RADIUS = 6;        // player within 6 m of the spot
export const TRUE_NOON_WINDOW_MIN = 4; // 12:00 +/- 4 minutes of game time (= +/- 4 s real)

const WORDS = { ZERO: 0, ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5, SIX: 6, SEVEN: 7, EIGHT: 8, NINE: 9, TEN: 10, ELEVEN: 11, TWELVE: 12, THIRTEEN: 13, FOURTEEN: 14, FIFTEEN: 15, SIXTEEN: 16, SEVENTEEN: 17, EIGHTEEN: 18, NINETEEN: 19, TWENTY: 20, THIRTY: 30, FORTY: 40, FIFTY: 50, SIXTY: 60, SEVENTY: 70, EIGHTY: 80, NINETY: 90 };
export function numberFromWords(s) {
  const w = String(s).toUpperCase().replace(/[^A-Z]/g, '');
  if (w in WORDS) return WORDS[w];
  for (const t of ['TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY']) if (w.startsWith(t) && w.slice(t.length) in WORDS && WORDS[w.slice(t.length)] < 10) return WORDS[t] + WORDS[w.slice(t.length)];
  return NaN;
}

/** Inscription = glyph text 'HOUR / PACES'. */
export const MONOLITHS = {
  A: { id: 'A', name: 'First Gnomon', region: 'steppe', pos: [120, 140], inscription: ['TEN', 'SIXTY'], cache: 'f1', height: 14 },
  B: { id: 'B', name: 'Gnomon of Whispers', region: 'wood', pos: [-380, -210], inscription: ['FIFTEEN', 'EIGHTY'], cache: 'f2', height: 14 },
  C: { id: 'C', name: 'Gnomon of Noon', region: 'ridge', pos: [410, -460], inscription: ['TWELVE', 'FORTYFOUR'], cache: 'f3', height: 14, trueNoon: true },
  Y: { id: 'Y', name: 'Unlisted Gnomon', region: 'steppe', pos: [612, 345], hidden: true, inscription: null, height: 14 },
};
export const hourOf = (m) => numberFromWords(m.inscription[0]);
export const pacesOf = (m) => numberFromWords(m.inscription[1]);
/** Cache spot = monolith + PACES*(sin b, -cos b) with b = shadowBearing(hour). */
export function cacheSpot(m, hour = hourOf(m), paces = pacesOf(m)) {
  const b = shadowBearingDeg(hour) * D2R; return [m.pos[0] + paces * Math.sin(b), m.pos[1] - paces * Math.cos(b)];
}
export const bearingDeg = (from, to) => ((Math.atan2(to[0] - from[0], -(to[1] - from[1])) / D2R) + 360) % 360;
export const angDiff = (a, b) => { const d = Math.abs(((a - b) % 360 + 540) % 360 - 180); return d; };
export const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Is the monolith's real shadow (at `hour`) pointing at its cache within tolerance? Sun must be up. */
export function shadowPointsAt(m, hour, tol = TOLERANCE_DEG) {
  if (sunElevation(hour) <= 0.02) return false;
  return angDiff(shadowBearingDeg(hour), bearingDeg(m.pos, cacheSpot(m))) <= tol;
}
export function cacheRevealed(m, hour, playerXZ) { return shadowPointsAt(m, hour) && dist2(playerXZ, cacheSpot(m)) <= CACHE_RADIUS; }
export const trueNoonDelta = (hour) => Math.abs(hour - 12) * 60; // minutes
export const inTrueNoon = (hour, win = TRUE_NOON_WINDOW_MIN) => trueNoonDelta(hour) <= win;
/** Ghost shadow for the sun-compass tool: bearing, direction vector (x,z), shadow length for a gnomon of height h at `hour`. */
export function ghostShadow(m, hour) {
  const b = shadowBearingDeg(hour), el = sunElevation(hour), r = b * D2R;
  const len = el > 0.02 ? Math.min(400, m.height / Math.tan(el)) : 0;
  return { bearingDeg: b, dir: [Math.sin(r), -Math.cos(r)], length: len, tip: [m.pos[0] + len * Math.sin(r), m.pos[1] - len * Math.cos(r)], up: el > 0.02 };
}
/** Photo-plate-less sundial helper for tests/UI: the hour window (game hours) in which the cache is revealed. */
export function revealWindow(m) { const h = hourOf(m); const w = TOLERANCE_DEG / 15; return [h - w, h + w]; }

// ---- The Eye ----
export const eyePhraseOk = (text) => normPhrase(text) === FINAL_PHRASE;
/** Eye gate: right words, at true noon, with the shadow gone. */
export function checkEye({ phrase, hour, shadowGone }) {
  if (!eyePhraseOk(phrase)) return { ok: false, phraseOk: false, reason: 'phrase' };
  if (!(inTrueNoon(hour) && shadowGone)) return { ok: false, phraseOk: true, reason: 'time' };
  return { ok: true, phraseOk: true, reason: 'open' };
}

// ---- Yellow thread ----
export const TIER_PAGES = [0, 1, 3, 6];
export const tierFor = (act2Read) => (act2Read >= 6 ? 3 : act2Read >= 3 ? 2 : act2Read >= 1 ? 1 : 0);
export const MONOLITH_Y = [612, 345];
/** Y1: word-count of the stage directions on P3 -> [x east, z south]. */
export function y1Decode(doc = PLAY.p3) {
  const counts = doc.blocks.filter((b) => b.t === 'stage' && /^\[.*\]$/.test(b.x)).map((b) => b.x.slice(1, -1).trim().split(/\s+/).length);
  if (counts.length !== 6) return null;
  return { counts, x: +counts.slice(0, 3).join(''), z: +counts.slice(3).join('') };
}
export const y3Sign = ({ bits, centre, twin }) => bits === '11111' && !centre && !!twin;
/** Y4 plaque digits as glyph tokens, and the beacon coordinates they spell. */
export function y4Beacon() { const [a, b] = Y4_GRID.split('/').map((s) => s.trim()); return { x: +a, z: +b, tokens: encode(a + ' ' + b), text: Y4_GRID }; }
export { decode, decodeBits };
