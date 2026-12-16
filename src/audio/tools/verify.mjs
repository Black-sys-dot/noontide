// node src/audio/tools/verify.mjs <outDir>  -> reads the generated WAVs, runs an STFT, writes PNGs and reports image correlation.
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { fft, hann } from '../dsp.js';
import { renderSignImage } from '../sign.js';
const root = join(dirname(fileURLToPath(import.meta.url)), '../../../public/audio'), outDir = process.argv[2] || '.';
function readWav(f) { const b = readFileSync(f), sr = b.readUInt32LE(24), n = (b.length - 44) / 2, x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = b.readInt16LE(44 + i * 2) / 32768; return { x, sr }; }
function crc32(buf) { let c, crc = ~0; for (let i = 0; i < buf.length; i++) { c = (crc ^ buf[i]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function png(w, h, rgb, file) {
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
function stft(x, N, hop, t0, t1) { // returns {cols, mags[col][bin]}
  const win = hann(N), s0 = Math.floor(t0), s1 = Math.floor(t1), cols = []; const re = new Float32Array(N), im = new Float32Array(N);
  for (let s = s0; s + N < s1; s += hop) { for (let i = 0; i < N; i++) { re[i] = x[s + i] * win[i]; im[i] = 0; } fft(re, im); const m = new Float32Array(N / 2); for (let k = 0; k < N / 2; k++) m[k] = Math.hypot(re[k], im[k]); cols.push(m); }
  return cols;
}
function colour(v) { v = Math.max(0, Math.min(1, v)); return [Math.round(255 * Math.min(1, v * 2.2)), Math.round(255 * Math.max(0, Math.min(1, (v - 0.3) * 1.8))), Math.round(255 * (0.25 + 0.4 * Math.sin(v * 3.1)) * (1 - v * 0.6))]; }
function render(cols, k0, k1, file, scale = 1) {
  const w = cols.length, h = k1 - k0; let mx = 0; const lg = cols.map((c) => c.map((v) => Math.log10(1e-3 + v)));
  let lo = 1e9, hi = -1e9; for (const c of lg) for (let k = k0; k < k1; k++) { lo = Math.min(lo, c[k]); hi = Math.max(hi, c[k]); } void mx;
  const rgb = Buffer.alloc(w * h * 3);
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) { const v = (lg[x][k1 - 1 - y] - lo) / (hi - lo); const [r, g, b] = colour(Math.pow(v, 2.2)); const o = (y * w + x) * 3; rgb[o] = r; rgb[o + 1] = g; rgb[o + 2] = b; }
  png(w, h, rgb, file);
}
function corr(a, b) { let ma = 0, mb = 0; for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; } ma /= a.length; mb /= b.length; let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < a.length; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; } return sab / Math.sqrt(saa * sbb); }
const man = JSON.parse(readFileSync(join(root, 'manifest.json')));
for (const [name, key] of [['numbers_noon', 'numbers_noon'], ['bells_noon', 'bells_noon']]) {
  const { x, sr } = readWav(join(root, name + '.wav')), m = man[key], N = m.N, hop = m.hop;
  const seg = key === 'numbers_noon' ? m.marks.sign : m.sign;
  const cols = stft(x, N, hop, seg[0] * sr, seg[1] * sr);
  // compare to source image: rows -> bins
  const img = renderSignImage(m.cols, m.rows); const a = [], b = [];
  const nc = Math.min(m.cols, cols.length - 3);
  for (let c = 0; c < nc; c++) for (let r = 0; r < m.rows; r++) { a.push(Math.log10(1e-3 + cols[c + 1][m.k0 + (m.rows - 1 - r)])); b.push(img[r * m.cols + c] / 255); }
  console.log(name, 'sign segment', seg.map((v) => v.toFixed(2)), 'band', m.bandHz.map((v) => v | 0), 'Hz; correlation(log-STFT vs source image) =', corr(a, b).toFixed(3));
  render(cols, m.k0, m.k0 + m.rows, join(outDir, name + '_sign.png'));
  // whole-file overview 0-16k
  const all = stft(x, 1024, 512, 0, x.length); render(all, 0, 512, join(outDir, name + '_full.png'));
}
