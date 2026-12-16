/** Offline builders for the ARG audio files (also used as an in-browser fallback if the WAVs are missing). */
import { mulberry32, peakNormalize, lowpass, highpass } from './dsp.js';
import { renderWords, natoSpell } from './formant.js';
import { renderSignImage, imageToAudio } from './sign.js';

export const STATION_SR = 32000;
export const PHRASE = 'THE SHADOWS LENGTHEN';

/** Large church bell, inharmonic partials. Returns Float32Array. maxHz caps partials (keep spectrogram band clean). */
export function renderBell({ sr = 32000, f0 = 130.8, dur = 6, seed = 5, maxHz = 6500, dark = 0 } = {}) {
  const rnd = mulberry32(seed), n = Math.floor(sr * dur), out = new Float32Array(n);
  const P = [[0.5, 1, 1], [1, 0.9, 0.85], [1.183, 0.7, 0.6], [1.506, 0.5, 0.5], [2, 0.8, 0.45], [2.514, 0.35, 0.35], [2.662, 0.3, 0.3], [3.011, 0.25, 0.25], [4.166, 0.2, 0.2], [5.433, 0.12, 0.15]];
  for (const [r, a, dk] of P) {
    const f = f0 * r; if (f > maxHz) continue;
    const t60 = dur * 0.9 * dk * (1 - dark * 0.3), tau = t60 / 6.9;
    for (const det of [0, 0.7]) {
      const ph = rnd() * 6.28, ff = f + det * (0.4 + r * 0.2), w = 2 * Math.PI * ff / sr, aa = a * (det ? 0.5 : 1);
      for (let i = 0; i < n; i++) out[i] += aa * Math.exp(-i / sr / tau) * Math.sin(w * i + ph);
    }
  }
  const nl = Math.floor(sr * 0.02); // strike click
  for (let i = 0; i < nl; i++) out[i] += (rnd() * 2 - 1) * 0.6 * Math.exp(-i / nl * 5);
  if (dark) lowpass(out, sr, 1800 - dark * 900);
  return peakNormalize(out, 0.85);
}

function addAt(dst, src, at, gain = 1) { for (let i = 0; i < src.length && at + i < dst.length; i++) dst[at + i] += src[i] * gain; }
function tone(sr, f, dur, a = 0.5) { const n = Math.floor(sr * dur), o = new Float32Array(n); for (let i = 0; i < n; i++) { const e = Math.min(1, i / 200, (n - i) / 200); o[i] = Math.sin(2 * Math.PI * f * i / sr) * a * e; } return o; }
function pluck(sr, f, dur) { const n = Math.floor(sr * dur), o = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / sr, e = Math.exp(-t * 6) * Math.min(1, i / 60); o[i] = (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * f * 3.01 * t) * Math.exp(-t * 10)) * e * 0.5; } return o; }

/** Spoken NATO reading of PHRASE: per word-group words, 0.45 s between letters implicit, 0.9 s between groups. */
function readingNato(sr, seed) {
  const groups = natoSpell(PHRASE), parts = [], gap = Math.floor(sr * 0.95);
  let len = 0;
  for (const g of groups) {
    const x = renderWords(g, { sr, pitch: 205, rate: 0.82, seed, monotone: 0.75, breath: 0.07 });
    highpass(x, sr, 260); lowpass(x, sr, 3600);
    parts.push(x); len += x.length + gap;
  }
  const out = new Float32Array(len); let p = 0; for (const x of parts) { addAt(out, x, p, 1); p += x.length + gap; }
  return peakNormalize(out, 0.7);
}

/** numbers_noon.wav: jingle, NATO reading, 3 pips, THE SIGN (3-14 kHz spectrogram image), second reading, outro. */
export function buildNumbersStation(sr = STATION_SR) {
  const rnd = mulberry32(1900), cols = 400, rows = 352;
  const reading = readingNato(sr, 11), secs = (s) => Math.floor(s * sr);
  const jingle = []; // descending music-box figure (original), 3 notes x 2
  const notes = [659.3, 587.3, 523.3, 392, 440, 349.2];
  const jlen = secs(0.45 * notes.length + 1.2);
  const tJ = new Float32Array(jlen); notes.forEach((f, i) => addAt(tJ, pluck(sr, f, 1.2), secs(i * 0.45), 0.8));
  void jingle;
  const signHop = 256, signDur = (cols * signHop + 1024) / sr;
  const total = secs(1.0) + jlen + secs(0.8) + reading.length + secs(1.0) + secs(0.9) + secs(signDur) + secs(1.0) + reading.length + secs(1.5);
  const out = new Float32Array(total); let p = 0;
  const marks = {};
  // carrier bed: faint filtered noise across whole file
  for (let i = 0; i < total; i++) out[i] = (rnd() * 2 - 1) * 0.012;
  highpass(out, sr, 120);
  p += secs(1.0); addAt(out, tJ, p, 0.7); marks.jingle = [p / sr, (p + jlen) / sr]; p += jlen + secs(0.8);
  addAt(out, reading, p, 0.9); marks.reading1 = [p / sr, (p + reading.length) / sr]; p += reading.length + secs(1.0);
  for (let i = 0; i < 3; i++) addAt(out, tone(sr, 1000, 0.12, 0.45), p + secs(i * 0.3), 1); p += secs(0.9);
  const img = renderSignImage(cols, rows);
  const sig = imageToAudio(img, cols, rows, { sr, N: 1024, hop: signHop, k0: 96, amp: 0.75, seed: 31 });
  addAt(out, sig, p, 1); marks.sign = [p / sr, (p + sig.length) / sr]; p += secs(signDur) + secs(1.0);
  addAt(out, reading, p, 0.9); marks.reading2 = [p / sr, (p + reading.length) / sr];
  peakNormalize(out, 0.92);
  return { samples: out, sr, meta: { sr, phrase: PHRASE, N: 1024, hop: signHop, cols, rows, k0: 96, bandHz: [96 * sr / 1024, (96 + rows) * sr / 1024], marks, duration: total / sr } };
}

/** bells_noon.wav: 12 tolls, a 13th (detuned, darker) and the Sign at 8-12 kHz in the tail. */
export function buildBellsFile(sr = STATION_SR) {
  const cols = 170, rows = 128, hop = 256, k0 = 256; // 8.0 kHz .. 12.0 kHz at sr=32000,N=1024
  const bell = renderBell({ sr, f0: 130.8, dur: 4.2, maxHz: 6500 }), bell13 = renderBell({ sr, f0: 130.8 * 0.944, dur: 5.5, maxHz: 6500, dark: 0.5, seed: 13 });
  const gap = Math.floor(sr * 2.4), sigLen = cols * hop + 1024;
  const total = gap * 13 + Math.floor(sr * 5.5) + Math.floor(sr * 0.5) + sigLen + sr;
  const out = new Float32Array(total); let p = 0;
  for (let i = 0; i < 12; i++) { addAt(out, bell, p, 0.9); p += gap; }
  addAt(out, bell13, p, 0.9); const tail = p + Math.floor(sr * 5.2);
  const sig = imageToAudio(renderSignImage(cols, rows), cols, rows, { sr, N: 1024, hop, k0, amp: 0.5, seed: 77 });
  addAt(out, sig, tail, 1);
  peakNormalize(out, 0.92);
  return { samples: out, sr, meta: { sr, N: 1024, hop, cols, rows, k0, bandHz: [k0 * sr / 1024, (k0 + rows) * sr / 1024], sign: [tail / sr, (tail + sigLen) / sr], tolls: 13, duration: total / sr } };
}
