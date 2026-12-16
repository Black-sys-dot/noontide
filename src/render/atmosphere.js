/**
 * Atmosphere / time-of-day model (pure JS, node-testable). A table-driven "precomputed" atmosphere:
 *  - ART_BIBLE s3 phase colours are stored as DISPLAY targets (sRGB hex after exposure+tonemap) and inverted ONCE
 *    at load through the exact tonemap used in post (tonemap.js) -> pre-exposure HDR values, so the finished image
 *    hits the bible's colours by construction (verified in check/atmosphere.check.mjs).
 *  - Table is keyed on sun elevation, with separate AM/PM rows near the horizon (dawn rose vs dusk peach/violet) and
 *    a Sunweight-driven ramp between 50 and 70 degrees (the bleached over-bright noon).
 *  - Carcosa (0..3) tints luminance-preservingly towards teal-yellow / saffron (ART_BIBLE s9.3).
 * Sun/moon light intensities follow ART_BIBLE s3: sun I = 0.2 + 4.5*sin(el); moon 0.25.
 */
import { displayToLinear, hexToLin, acesFit } from './tonemap.js';

export const EXPOSURE_BASE = 0.85;           // global exposure trim (before per-phase EV bias)
const TM = acesFit;
const D2R = Math.PI / 180;
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const mix3 = (a, b, t, o) => { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; return o; };
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const inv = (hex, ev) => displayToLinear(hex, ev + Math.log2(EXPOSURE_BASE), TM);

// el (deg), zen/hor/anti display targets, sun light colour (sRGB hex), fog, fogD, ev, cloud underside display target, hemi sky/ground (light colours)
const A = (el, zen, hor, anti, sun, fog, fogD, ev, cb, hs, hg) => ({ el, zen, hor, anti, sun, fog, fogD, ev, cb, hs, hg });
const NIGHT = A(-18, '#0C1E2E', '#18344F', '#112640', '#9FB4D6', '#14243A', 0.0012, -0.4, '#22364F', '#7088B8', '#0C1E2E');
const ROWS = {
  am: [NIGHT,
    A(-8, '#1D2D56', '#8E7FA8', '#2A2F5C', '#B7A4C8', '#2B3256', 0.0016, 0.5, '#5B5A86', '#8C86B8', '#2A2A4A'),
    A(-2, '#3B5F96', '#E8A494', '#7A6A9C', '#FF8A5A', '#CFA8A0', 0.0017, 0.45, '#B58C94', '#E4BCB4', '#8A6A70'),
    A(3, '#4C9ACB', '#F2A68E', '#8D86B0', '#FFB27A', '#F2C7A8', 0.0016, 0.3, '#C79A98', '#F2D2B8', '#D4B088'),
    A(10, '#4F9FD0', '#F7C9A0', '#9DA0C0', '#FFCB92', '#EFD2B0', 0.0013, 0.2, '#A9B4B4', '#F4E2C8', '#E0CFA0'),
    A(25, '#2C80CC', '#EFD9B0', '#B6C4D2', '#FFDDA6', '#ECD9B8', 0.0011, 0.1, '#8FA8B2', '#CFE8FF', '#E8D9A8'),
    A(50, '#2A7FCB', '#DDE3D6', '#9CC0DE', '#FFE5B4', '#E8E0C8', 0.0009, -0.1, '#66849A', '#CFE8FF', '#E8D9A8'),
    A(70, '#2878C8', '#E6EADC', '#A9CBE6', '#FFFDF2', '#F6F1DC', 0.0003, 0.1, '#5C7A8E', '#DCEEFF', '#EEE2B8')],
  pm: [NIGHT,
    // dusk: warm golden hour -> saffron/rose horizon under a cool teal zenith (stars only well after the sun is gone). ev raised so the
    // scene stays readable (the display targets are re-inverted per row, so sky colours do not change with ev).
    A(-13, '#123A56', '#5A5E7E', '#183A5C', '#A8B8D8', '#2E4560', 0.0015, 0.6, '#4A5A7E', '#5C8CB4', '#1E3440'),
    A(-8, '#1C4A66', '#D98068', '#2A4A70', '#E0907A', '#8A7684', 0.0018, 1.0, '#8E6A78', '#6FA6C4', '#34504E'),
    A(-2, '#2C6A88', '#F29A5A', '#4A6A90', '#FF6A3A', '#C99A86', 0.0020, 0.7, '#B8786E', '#E8B8A0', '#8A6A58'),
    A(3, '#3C7AA6', '#FFA24F', '#6A78A0', '#FF9040', '#F0B27A', 0.0019, 0.5, '#C4906E', '#F0CDA8', '#D0A874'),
    A(10, '#3F82B0', '#F6B56E', '#8E9CBC', '#FFB86C', '#EDC48F', 0.0014, 0.25, '#B49C94', '#F4E0C0', '#E0CC9C'),
    A(25, '#2C80CC', '#EFD9B0', '#B6C4D2', '#FFD698', '#ECD9B8', 0.0011, 0.1, '#8FA8B2', '#CFE8FF', '#E8D9A8'),
    A(50, '#2A7FCB', '#DDE3D6', '#9CC0DE', '#FFE0A8', '#E8E0C8', 0.0009, -0.1, '#66849A', '#CFE8FF', '#E8D9A8'),
    A(70, '#2878C8', '#E6EADC', '#A9CBE6', '#FFFDF2', '#F6F1DC', 0.0003, 0.1, '#5C7A8E', '#DCEEFF', '#EEE2B8')],
};
for (const k of ['am', 'pm']) for (const r of ROWS[k]) {
  r.zenL = inv(r.zen, r.ev); r.horL = inv(r.hor, r.ev); r.antiL = inv(r.anti, r.ev); r.fogL = inv(r.fog, r.ev); r.cbL = inv(r.cb, r.ev);
  r.sunL = hexToLin(r.sun); r.hsL = hexToLin(r.hs); r.hgL = hexToLin(r.hg);
}
const CARC_ZEN = hexToLin('#7FB7A0'), CARC_HOR = hexToLin('#E8B923'), CARC_SUN = hexToLin('#FFF3C4'), SAFFRON = hexToLin('#E8B923');

/** Carcosa intensity 0..3 -> effect amounts. Tier1 = +6% yellow shift (GDD 9.4); tier2 strong tint; tier3 black stars + twin suns. */
export function carcosaProfile(t, out = {}) {
  t = Math.min(3, Math.max(0, t));
  out.tint = t < 1 ? 0.06 * t : t < 2 ? 0.06 + 0.29 * (t - 1) : 0.35 + 0.45 * (t - 2);
  out.blackStars = sstep(1.7, 2.7, t); out.twin = sstep(2.4, 3.0, t); out.saffron = t / 3; out.t = t;
  return out;
}

const tmp = [0, 0, 0], tmp2 = [0, 0, 0];
function pickKey(sunY, W) { // scalar "phase" s (deg-like) used to index the table
  const el = Math.asin(Math.min(1, Math.max(-1, sunY))) / D2R;
  if (el <= 50) return el;
  return 50 + 20 * sstep(0.81, 1.0, W);
}
function sample(rows, s, f, out) { // blend rows around s; f(row)->array. Returns out
  let i = 0; while (i < rows.length - 2 && s > rows[i + 1].el) i++;
  const a = rows[i], b = rows[i + 1], t = Math.min(1, Math.max(0, (s - a.el) / (b.el - a.el)));
  const sm = t * t * (3 - 2 * t); // smooth, but keep it linear-ish around the middle
  return mix3(f(a), f(b), sm * 0.7 + t * 0.3, out);
}
function sampleN(rows, s, key) { let i = 0; while (i < rows.length - 2 && s > rows[i + 1].el) i++; const a = rows[i], b = rows[i + 1], t = Math.min(1, Math.max(0, (s - a.el) / (b.el - a.el))); const sm = t * t * (3 - 2 * t); return a[key] + (b[key] - a[key]) * (sm * 0.7 + t * 0.3); }

export function createAtmosphere() {
  const o = {
    zenith: [0, 0, 0], horizon: [0, 0, 0], anti: [0, 0, 0], fogColor: [0, 0, 0], fogDensity: 0.0006, ev: 0, exposure: 1,
    sunLight: [1, 1, 1], sunI: 0, moonI: 0, hemiSky: [1, 1, 1], hemiGround: [1, 1, 1], hemiI: 0.5,
    cloudSun: [1, 1, 1], cloudAmbTop: [1, 1, 1], cloudAmbBot: [0.3, 0.4, 0.4], discRad: [1, 1, 1], moonRad: [0, 0, 0],
    sunsetAmt: 0, night: 0, stars: 0, twilight: 0, sunUp: 1, sinEl: 1, W: 0, carc: carcosaProfile(0),
  };
  /** @param sunY sin(elevation); hour 0..24; W sunweight 0..1; carcosa 0..3 */
  o.update = function (sunY, hour, W, carcosa) {
    const rows = hour < 12 ? ROWS.am : ROWS.pm, s = pickKey(sunY, W), c = carcosaProfile(carcosa, o.carc);
    sample(rows, s, (r) => r.zenL, o.zenith); sample(rows, s, (r) => r.horL, o.horizon); sample(rows, s, (r) => r.antiL, o.anti);
    sample(rows, s, (r) => r.fogL, o.fogColor); sample(rows, s, (r) => r.sunL, o.sunLight);
    sample(rows, s, (r) => r.hsL, o.hemiSky); sample(rows, s, (r) => r.hgL, o.hemiGround); sample(rows, s, (r) => r.cbL, o.cloudAmbBot);
    o.fogDensity = sampleN(rows, s, 'fogD'); o.ev = sampleN(rows, s, 'ev');
    o.sinEl = sunY; o.W = W; o.sunUp = sstep(-0.04, 0.03, sunY);
    o.night = sstep(-0.12, -0.32, sunY); o.stars = sstep(-0.20, -0.38, sunY); o.twilight = sstep(-0.25, -0.02, sunY) * sstep(0.30, 0.04, sunY);
    o.sunsetAmt = sstep(0.42, 0.02, sunY) * sstep(-0.24, -0.03, sunY) + 0.15 * sstep(0.6, 0.2, sunY);
    // Carcosa tint (luminance-preserving)
    if (c.tint > 0) {
      for (const [arr, tgt] of [[o.zenith, CARC_ZEN], [o.horizon, CARC_HOR], [o.anti, CARC_ZEN], [o.fogColor, CARC_HOR]]) {
        const L = lum(arr), Lt = Math.max(1e-4, lum(tgt)), k = L / Lt; mix3(arr, [tgt[0] * k, tgt[1] * k, tgt[2] * k], c.tint, arr);
      }
      mix3(o.sunLight, CARC_SUN, c.tint * 0.6, o.sunLight);
      mix3(o.cloudAmbBot, [SAFFRON[0] * 0.25, SAFFRON[1] * 0.25, SAFFRON[2] * 0.25], c.tint * 0.25, o.cloudAmbBot);
    }
    o.exposure = EXPOSURE_BASE * Math.pow(2, o.ev);
    // lights (ART_BIBLE s3: sun I = 0.2 + 4.5*sin(el); moon 0.25). Fade through zero at the horizon so the sun->moon switch is invisible.
    const sy = Math.max(0, sunY);
    // noon is bleached but playable: sun trimmed 25% and hemisphere ~0.2 at W=1 (lit ground ~0.8 display, shade ~0.4 -> shade stays readable)
    const nz = sstep(0.7, 1.0, W);
    o.sunI = ((0.2 + 4.5 * sy) * (1 - 0.25 * nz) + 1.6 * sstep(0.3, 0.0, sy)) * sstep(-0.01, 0.05, sunY);   // golden-hour key boost: low sun stays a real light
    o.moonI = 0.25 * sstep(-0.05, -0.30, sunY);
    // twilight fill: teal-blue sky light keeps silhouettes + terrain readable while the sun is at/below the horizon
    o.hemiI = 0.15 + 0.9 * sy - 0.2 * nz + 0.25 * o.night + 1.1 * sstep(-0.30, -0.06, sunY) * sstep(0.30, 0.04, sunY);
    // clouds stay sunlit until ~ -7 degrees (high altitude), reddening as the sun sinks; low sun is extra dramatic
    const cloudLit = sstep(-0.24, 0.015, sunY), boost = 1 + 3.2 * sstep(0.28, 0.0, sunY), red = sstep(0.12, -0.12, sunY);
    const base = ((0.56 + 0.55 * sstep(0.35, 0.0, sunY)) * (0.2 + 4.5 * Math.max(0.02, sunY)) / Math.PI) * boost * cloudLit * 1.6;   // x1.6: bright sunlit tops (key light >> sky ambient)
    mix3(o.sunLight, [1.0, 0.42, 0.22], red * 0.75, tmp);
    o.cloudSun[0] = tmp[0] * base; o.cloudSun[1] = tmp[1] * base; o.cloudSun[2] = tmp[2] * base;
    const moonK = o.night * 0.09; // moonlit clouds
    o.cloudSun[0] += 0.62 * moonK; o.cloudSun[1] += 0.71 * moonK; o.cloudSun[2] += 0.84 * moonK;
    mix3(o.zenith, [1, 1, 1], 0.35, tmp2); const l = lum(o.zenith);
    const ak = 0.5 + 0.2 * sstep(0.0, 0.6, sunY); o.cloudAmbTop[0] = tmp2[0] * ak + 0.0 * l; o.cloudAmbTop[1] = tmp2[1] * ak; o.cloudAmbTop[2] = tmp2[2] * ak;
    // sun disc / moon radiance (pre-exposure). > 20 (bloom friendly), exaggerated at noon via size in the sky shader.
    const dK = 55 * o.sunUp * sstep(-0.05, 0.02, sunY); o.discRad[0] = o.sunLight[0] * dK; o.discRad[1] = o.sunLight[1] * dK; o.discRad[2] = o.sunLight[2] * dK;
    o.moonRad[0] = 0.62 * 2.2; o.moonRad[1] = 0.71 * 2.2; o.moonRad[2] = 0.84 * 2.2;
    return o;
  };
  return o;
}
export { ROWS as ATMO_ROWS };
