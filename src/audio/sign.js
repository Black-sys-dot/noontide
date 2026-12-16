/**
 * The Yellow Sign as a spectrogram image (GDD 9.4): two overlapping rings (twin suns), the left ring carrying all five
 * outward Sunscript rays (code 31 = 11111, slot angles -90+72*i deg, i=0 at top, clockwise) plus the sixth ray pointing inward from slot 0.
 * Image-to-audio by inverse FFT with coherent bin phases (clean horizontal lines, no smearing).
 */
import { fft, hann, mulberry32 } from './dsp.js';

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay, wx = px - ax, wy = py - ay;
  const t = Math.min(1, Math.max(0, (wx * vx + wy * vy) / (vx * vx + vy * vy)));
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}
/** Returns Uint8Array(cols*rows), row 0 = TOP (highest frequency). */
export function renderSignImage(cols = 400, rows = 352) {
  const R = rows * 0.28, cy = rows / 2, th = Math.max(2.2, rows * 0.016);
  const leftExt = 1.6 * R, totalW = leftExt + R * 2; // from leftmost ray to right edge of right ring
  const cxL = (cols - totalW) / 2 + leftExt, cxR = cxL + R * 1.0;
  const rays = [];
  for (let i = 0; i < 5; i++) {
    const a = (72 * i) * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a);
    rays.push([cxL + dx * R * 1.0, cy + dy * R * 1.0, cxL + dx * R * 1.6, cy + dy * R * 1.6]);
  }
  rays.push([cxL, cy - R * 1.0, cxL, cy - R * 0.42]); // the sixth ray: inward from slot 0
  const img = new Uint8Array(cols * rows);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    let d = Math.min(Math.abs(Math.hypot(x - cxL, y - cy) - R), Math.abs(Math.hypot(x - cxR, y - cy) - R));
    for (const r of rays) d = Math.min(d, segDist(x, y, r[0], r[1], r[2], r[3]));
    img[y * cols + x] = Math.round(255 * (1 - sstep(th * 0.6, th * 1.1, d)));
  }
  return img;
}
/**
 * Add image to audio. Each image row = one FFT bin starting at bin k0; each column = one hop.
 * sr: sample rate, N: FFT size, hop: hop size. Returns Float32Array of cols*hop+N samples (peak ~ amp).
 */
export function imageToAudio(img, cols, rows, { sr = 32000, N = 1024, hop = 256, k0 = 96, amp = 0.8, seed = 31, floor = 0.012 } = {}) {
  const rnd = mulberry32(seed), win = hann(N), n = cols * hop + N, out = new Float32Array(n);
  const re = new Float32Array(N), im = new Float32Array(N), ph = new Float32Array(rows);
  for (let r = 0; r < rows; r++) ph[r] = rnd() * 2 * Math.PI;
  for (let m = 0; m < cols; m++) {
    re.fill(0); im.fill(0);
    for (let r = 0; r < rows; r++) {
      const k = k0 + (rows - 1 - r); if (k >= N / 2) continue;
      const v = Math.pow(img[r * cols + m] / 255, 1.2);
      const mag = floor * (0.5 + rnd()) + v * 1.0;
      const pp = ph[r] + 2 * Math.PI * k * hop * m / N;
      re[k] = mag * Math.cos(pp); im[k] = mag * Math.sin(pp);
      re[N - k] = re[k]; im[N - k] = -im[k];
    }
    fft(re, im, true);
    const o = m * hop; for (let i = 0; i < N; i++) out[o + i] += re[i] * win[i];
  }
  let mx = 0; for (let i = 0; i < n; i++) mx = Math.max(mx, Math.abs(out[i]));
  const g = amp / (mx || 1); for (let i = 0; i < n; i++) out[i] *= g;
  return out;
}
