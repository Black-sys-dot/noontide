/**
 * Deterministic formant speech synth (Klatt-lite). Pure JS, renders to Float32Array.
 * Used offline (numbers station WAV) and in-browser (riddle voice, coordinates read-out, WAV fallback).
 */
import { mulberry32, resCoef } from './dsp.js';

const V = { // vowels: [F1,F2,F3, dur ms]
  AA: [730, 1090, 2440, 130], AE: [660, 1720, 2410, 130], AH: [640, 1190, 2390, 100], AO: [570, 840, 2410, 130],
  EH: [530, 1840, 2480, 115], ER: [490, 1350, 1690, 130], IH: [390, 1990, 2550, 100], IY: [270, 2290, 3010, 130],
  UH: [440, 1020, 2240, 100], UW: [300, 870, 2240, 130],
};
const DIPH = { OW: ['AO', 'UH'], AY: ['AA', 'IH'], EY: ['EH', 'IY'], OY: ['AO', 'IH'], AW: ['AA', 'UH'] };
const SON = { // sonorants [F1,F2,F3,dur, gain]
  L: [360, 1300, 2700, 70, 0.8], R: [310, 1060, 1380, 75, 0.8], W: [290, 610, 2150, 65, 0.8], Y: [260, 2070, 3020, 60, 0.8],
  M: [250, 1200, 2200, 75, 0.5], N: [250, 1500, 2500, 70, 0.5], NG: [250, 2000, 2600, 80, 0.45],
};
const FRIC = { // [noise centre, bw, dur, gain, voiced]
  S: [5800, 2400, 105, 0.55, 0], Z: [5600, 2400, 90, 0.4, 1], SH: [3200, 1600, 105, 0.55, 0], F: [4200, 4000, 90, 0.25, 0],
  V: [4000, 4000, 75, 0.2, 1], TH: [4500, 4000, 85, 0.18, 0], DH: [4000, 4000, 55, 0.15, 1], H: [1600, 1800, 65, 0.3, 0],
};
const STOP = { // [burst centre, bw, voiced, closure ms]
  T: [4200, 2500, 0, 55], D: [3800, 2500, 1, 45], K: [2000, 1400, 0, 60], G: [1800, 1400, 1, 50], P: [900, 1200, 0, 55], B: [800, 1200, 1, 45],
};
const AFFR = { CH: ['T', 'SH'], JH: ['D', 'SH'] };

export const NATO = {
  ALFA: 'AE L F AH', ALPHA: 'AE L F AH', BRAVO: 'B R AA V OW', CHARLIE: 'CH AA R L IY', DELTA: 'D EH L T AH', ECHO: 'EH K OW',
  FOXTROT: 'F AA K S T R AA T', GOLF: 'G AA L F', HOTEL: 'H OW T EH L', INDIA: 'IH N D IY AH', JULIET: 'JH UW L IY EH T',
  KILO: 'K IY L OW', LIMA: 'L IY M AH', MIKE: 'M AY K', NOVEMBER: 'N OW V EH M B ER', OSCAR: 'AA S K ER', PAPA: 'P AA P AH',
  QUEBEC: 'K W AH B EH K', ROMEO: 'R OW M IY OW', SIERRA: 'S IY EH R AH', TANGO: 'T AE NG G OW', UNIFORM: 'Y UW N IH F AO R M',
  VICTOR: 'V IH K T ER', WHISKEY: 'W IH S K IY', XRAY: 'EH K S R EY', YANKEE: 'Y AE NG K IY', ZULU: 'Z UW L UW',
  ZERO: 'Z IY R OW', ONE: 'W AH N', TWO: 'T UW', THREE: 'T R IY', FOUR: 'F OW ER', FIVE: 'F AY V', SIX: 'S IH K S',
  SEVEN: 'S EH V AH N', EIGHT: 'EY T', NINE: 'N AY N ER',
};
export const NATO_LETTER = {}; 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach((c, i) => {
  NATO_LETTER[c] = ['ALFA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT', 'GOLF', 'HOTEL', 'INDIA', 'JULIET', 'KILO', 'LIMA', 'MIKE', 'NOVEMBER', 'OSCAR', 'PAPA', 'QUEBEC', 'ROMEO', 'SIERRA', 'TANGO', 'UNIFORM', 'VICTOR', 'WHISKEY', 'XRAY', 'YANKEE', 'ZULU'][i];
});
/** "THE SHADOWS LENGTHEN" -> NATO spelling words per word group. */
export function natoSpell(text) {
  return text.toUpperCase().split(/\s+/).filter(Boolean).map((w) => w.split('').filter((c) => NATO_LETTER[c]).map((c) => NATO_LETTER[c]));
}
const DIGITS = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE'];
export function digitWords(s) { return String(s).split('').filter((c) => /\d/.test(c)).map((c) => DIGITS[+c]); }

/** Crude letter-to-sound for arbitrary words (riddles etc). Not accurate, intentionally uncanny. */
export function g2p(word) {
  const w = word.toUpperCase().replace(/[^A-Z]/g, ''); if (!w) return [];
  if (NATO[w]) return NATO[w].split(' ');
  const out = []; const isV = (c) => 'AEIOUY'.includes(c);
  for (let i = 0; i < w.length; i++) {
    const c = w[i], n = w[i + 1] || '', p = w[i - 1] || '', two = c + n;
    if (two === 'SH') { out.push('SH'); i++; continue; } if (two === 'CH') { out.push('CH'); i++; continue; }
    if (two === 'TH') { out.push('TH'); i++; continue; } if (two === 'PH') { out.push('F'); i++; continue; }
    if (two === 'NG') { out.push('NG'); i++; continue; } if (two === 'CK') { out.push('K'); i++; continue; }
    if (two === 'WH') { out.push('W'); i++; continue; } if (two === 'KN') { out.push('N'); i++; continue; }
    if (two === 'EE' || two === 'EA') { out.push('IY'); i++; continue; } if (two === 'OO') { out.push('UW'); i++; continue; }
    if (two === 'OU' || two === 'OW') { out.push('AW'); i++; continue; } if (two === 'AI' || two === 'AY') { out.push('EY'); i++; continue; }
    if (two === 'OI' || two === 'OY') { out.push('OY'); i++; continue; } if (two === 'IE') { out.push('AY'); i++; continue; }
    if (c === 'E' && i === w.length - 1 && w.length > 2) continue; // silent e
    switch (c) {
      case 'A': out.push(n && !isV(n) && w[i + 2] === 'E' ? 'EY' : 'AE'); break;
      case 'E': out.push('EH'); break; case 'I': out.push(w[i + 2] === 'E' && !isV(n) ? 'AY' : 'IH'); break;
      case 'O': out.push(w[i + 2] === 'E' && !isV(n) ? 'OW' : 'AA'); break; case 'U': out.push('AH'); break;
      case 'Y': out.push(isV(p) || i > 0 ? (i === w.length - 1 ? 'IY' : 'IH') : 'Y'); break;
      case 'C': out.push('EIY'.includes(n) && n ? 'S' : 'K'); break; case 'G': out.push('G'); break;
      case 'J': out.push('JH'); break; case 'Q': out.push('K'); break; case 'X': out.push('K', 'S'); break;
      default: if ('BDFHKLMNPRSTVWZ'.includes(c)) out.push(c);
    }
  }
  return out;
}

/** Build a flat phoneme list from text: words are space separated, ',' '.' make pauses. Returns tokens incl. '_' (short pause), '__' (long). */
export function textToPhonemes(text) {
  const out = [];
  for (const raw of text.split(/(\s+|[,.;:!?\/]+)/)) {
    if (!raw) continue; if (/^\s+$/.test(raw)) { out.push('|'); continue; }
    if (/^[,;:]+$/.test(raw)) { out.push('_'); continue; } if (/^[.!?\/]+$/.test(raw)) { out.push('__'); continue; }
    out.push(...g2p(raw)); out.push('|');
  }
  return out;
}
const tokensOfWords = (words) => { const o = []; for (const w of words) { o.push(...NATO[w].split(' '), '|'); } return o; };

/**
 * Render phoneme tokens to Float32Array.
 * opts: sr, pitch (Hz), rate (1=normal), seed, breath (0..1 aspiration), whisper (0..1 replaces voicing with noise),
 *       monotone (0..1), formantShift (ratio), jitter
 */
export function renderPhonemes(tokens, opts = {}) {
  const sr = opts.sr || 32000, rate = opts.rate || 1, f0base = opts.pitch || 200, breath = opts.breath ?? 0.04;
  const whisper = opts.whisper || 0, fs = opts.formantShift || 1, mono = opts.monotone ?? 0.5, jit = opts.jitter ?? 0.01;
  const rnd = mulberry32(opts.seed || 7);
  // 1) timeline of segments
  const segs = []; // {dur(s), F:[f1,f2,f3], F2:[...]|null, av, an, nf, nbw, burst}
  const ms = (x) => x / 1000 / rate;
  let wordIdx = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '|') { segs.push({ d: ms(45), av: 0, an: 0, F: null, accent: 0 }); wordIdx++; continue; }
    if (t === '_') { segs.push({ d: ms(160), av: 0, an: 0, F: null }); continue; }
    if (t === '__') { segs.push({ d: ms(380), av: 0, an: 0, F: null }); continue; }
    if (V[t]) { const v = V[t]; segs.push({ d: ms(v[3]), F: v.slice(0, 3), av: 1, an: 0, vow: 1 }); continue; }
    if (DIPH[t]) { const [a, b] = DIPH[t]; segs.push({ d: ms(175), F: V[a].slice(0, 3), F2: V[b].slice(0, 3), av: 1, an: 0, vow: 1 }); continue; }
    if (SON[t]) { const s = SON[t]; segs.push({ d: ms(s[3]), F: s.slice(0, 3), av: s[4], an: 0 }); continue; }
    if (FRIC[t]) { const f = FRIC[t]; segs.push({ d: ms(f[2]), F: null, av: f[4] ? 0.45 : 0, an: f[3], nf: f[0], nbw: f[1], hold: 1 }); continue; }
    if (STOP[t]) {
      const s = STOP[t]; segs.push({ d: ms(s[3]), F: null, av: s[2] ? 0.25 : 0, an: 0, hold: 1 });
      segs.push({ d: ms(22), F: null, av: s[2] ? 0.3 : 0, an: 0.7, nf: s[0], nbw: s[1], hold: 1 }); continue;
    }
  }
  // 2) render per-sample with smoothed parameters
  let total = 0; for (const s of segs) total += s.d; total += 0.1;
  const n = Math.ceil(total * sr), out = new Float32Array(n);
  const ctrl = { f1: 500, f2: 1500, f3: 2500, av: 0, an: 0, nf: 3000, nbw: 2000 };
  const sm = (x, tgt, a) => x + (tgt - x) * a; // smoothing
  const aF = 1 - Math.exp(-1 / (sr * 0.018)), aA = 1 - Math.exp(-1 / (sr * 0.006));
  let phase = 0, i0 = 0, f0 = f0base;
  let y1 = [0, 0, 0, 0, 0], y2 = [0, 0, 0, 0, 0], ny1 = 0, ny2 = 0, nq1 = 0, nq2 = 0;
  let prevG = 0, nz = 0;
  const total_s = total; let tpos = 0;
  for (const s of segs) {
    const len = Math.max(1, Math.round(s.d * sr));
    for (let k = 0; k < len; k++, i0++) {
      if (i0 >= n) break;
      const u = k / len, tt = (tpos + k / sr);
      let F = s.F; if (F && s.F2) { F = [F[0] + (s.F2[0] - F[0]) * u, F[1] + (s.F2[1] - F[1]) * u, F[2] + (s.F2[2] - F[2]) * u]; }
      if (F) { ctrl.f1 = sm(ctrl.f1, F[0] * fs, aF); ctrl.f2 = sm(ctrl.f2, F[1] * fs, aF); ctrl.f3 = sm(ctrl.f3, F[2] * fs, aF); }
      else if (!s.hold) { /* silence: relax formants toward neutral */ ctrl.f1 = sm(ctrl.f1, 500 * fs, aF * 0.3); ctrl.f2 = sm(ctrl.f2, 1500 * fs, aF * 0.3); }
      // fricatives/stops keep previous formants for voicing (coarticulation)
      const env = s.vow ? Math.min(1, u * 8, (1 - u) * 6 + 0.35) : 1;
      ctrl.av = sm(ctrl.av, s.av * (s.vow ? 0.6 + 0.4 * env : 1), aA);
      ctrl.an = sm(ctrl.an, s.an, aA * 1.5);
      if (s.nf) { ctrl.nf = sm(ctrl.nf, s.nf, aF * 3); ctrl.nbw = sm(ctrl.nbw, s.nbw, aF * 3); }
      // pitch: declination over utterance + word accent + jitter
      const decl = 1 - 0.12 * (tt / total_s) * (1 - mono);
      const accent = 1 + (1 - mono) * 0.06 * Math.sin(tt * 5.5);
      f0 = f0base * decl * accent * (1 + (rnd() - 0.5) * jit);
      phase += f0 / sr; if (phase >= 1) phase -= 1;
      // glottal pulse (Rosenberg-ish), differentiated
      const Tp = 0.5, Tn = 0.2; let g = 0;
      if (phase < Tp) g = 0.5 * (1 - Math.cos(Math.PI * phase / Tp)); else if (phase < Tp + Tn) g = Math.cos(Math.PI * 0.5 * (phase - Tp) / Tn);
      const dg = (g - prevG) * 14; prevG = g;
      nz = rnd() * 2 - 1;
      const voiced = dg * ctrl.av * (1 - whisper) + nz * 0.5 * (breath + whisper * 0.9) * (ctrl.av > 0.05 ? ctrl.av : 0);
      // cascade formants F1..F3 + fixed F4/F5
      let x = voiced; const fr = [ctrl.f1, ctrl.f2, ctrl.f3, 3500 * fs, 4500 * fs], bw = [70 + ctrl.f1 * 0.04, 90 + ctrl.f2 * 0.03, 130, 250, 350];
      for (let j = 0; j < 5; j++) {
        const c = resCoef(sr, Math.min(fr[j], sr * 0.45), bw[j]);
        const y = c.a * x + c.b * y1[j] + c.c * y2[j]; y2[j] = y1[j]; y1[j] = y; x = y;
      }
      // noise path
      let nout = 0;
      if (ctrl.an > 0.002) {
        const c = resCoef(sr, Math.min(ctrl.nf, sr * 0.45), ctrl.nbw);
        const y = c.a * nz + c.b * nq1 + c.c * nq2; nq2 = nq1; nq1 = y; nout = y * ctrl.an * 1.6;
      } else { nq1 *= 0.9; nq2 *= 0.9; }
      out[i0] += x * 0.02 + nout * 0.5;
    }
    tpos += s.d;
  }
  return out;
}
function expandAffr(tokens) {
  const o = []; for (const t of tokens) { if (AFFR[t]) o.push(...AFFR[t]); else o.push(t); } return o;
}
export function renderSpeech(text, opts = {}) { return renderPhonemes(expandAffr(textToPhonemes(text)), opts); }
export function renderWords(words, opts = {}) { return renderPhonemes(expandAffr(tokensOfWords(words)), opts); }
