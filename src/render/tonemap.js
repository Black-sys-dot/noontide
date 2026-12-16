/**
 * JS ports of the tone-mapping + sRGB maths used by the post stack (post.glsl.js must match). Used to (a) invert
 * "display targets" from ART_BIBLE into pre-exposure HDR values and (b) unit-check the palette in node.
 */
const M_S2R = [[0.6274, 0.3293, 0.0433], [0.0691, 0.9195, 0.0113], [0.0164, 0.0880, 0.8956]]; // linear sRGB -> rec2020 (rows)
const M_R2S = [[1.6605, -0.5876, -0.0728], [-0.1246, 1.1329, -0.0083], [-0.0182, -0.1006, 1.1187]];
const INSET = [[0.856627153315983, 0.0951212405381588, 0.0482516061458583], [0.137318972929847, 0.761241990602591, 0.101439036467562], [0.11189821299995, 0.0767994186031903, 0.811302368396859]];
const OUTSET = [[1.1271005818144368, -0.11060664309660323, -0.016493938717834573], [-0.1413297634984383, 1.157823702216272, -0.016493938717834257], [-0.14132976349843826, -0.11060664309660294, 1.2519364065950405]];
const mul = (m, v) => [m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2], m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2], m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]];
const MIN_EV = -12.47393, MAX_EV = 4.026069;
const contrast = (x) => { const x2 = x * x, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232; };
export function agx(c) {
  let v = mul(INSET, mul(M_S2R, c)).map((x) => Math.max(x, 1e-10));
  v = v.map((x) => Math.min(1, Math.max(0, (Math.log2(x) - MIN_EV) / (MAX_EV - MIN_EV)))).map(contrast);
  v = mul(OUTSET, v).map((x) => Math.pow(Math.max(0, x), 2.2));
  return mul(M_R2S, v).map((x) => Math.min(1, Math.max(0, x)));
}
export function acesFit(c) { // Narkowicz fit, matches the GLSL 'aces' branch
  return c.map((x) => Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14))));
}
export const srgbToLin = (x) => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
export const linToSrgb = (x) => (x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
export function hexToLin(hex) { const n = parseInt(hex.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => srgbToLin(x / 255)); }
export function linToHex(c) { return '#' + c.map((x) => Math.round(Math.min(1, Math.max(0, linToSrgb(x))) * 255).toString(16).padStart(2, '0')).join('').toUpperCase(); }
/**
 * Pre-exposure linear colour whose DISPLAYED colour (after exposure 2^ev, tonemap, sRGB) is `hex`.
 * Iterative per-channel correction; saturated/over-range targets converge as close as the curve allows.
 */
export function displayToLinear(hex, ev = 0, tm = agx) {
  const target = hexToLin(hex), k = Math.pow(2, ev); let x = target.map((t) => Math.max(t, 1e-4) / k);
  for (let i = 0; i < 60; i++) {
    const o = tm(x.map((v) => v * k));
    x = x.map((v, c) => Math.max(1e-5, v * Math.pow(Math.max(target[c], 1e-4) / Math.max(o[c], 1e-4), 0.7)));
  }
  return x;
}
export function display(c, ev = 0, tm = agx) { const k = Math.pow(2, ev); return linToHex(tm(c.map((v) => v * k))); }
