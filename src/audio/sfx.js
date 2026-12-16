/** Procedural SFX: footsteps, weapons (+ridge echoes), bells, heartbeat, monster cues, King in Yellow presence, riddle voice. */
import { renderBell } from './station.js';
import { renderSpeech } from './formant.js';
import { mulberry32 } from './dsp.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const RIDDLES = {
  shadow: 'I walk before you at dawn, and behind you at dusk. At noon I hide beneath your feet. What am I?',
  sun: 'I rise without wings, and set without sleep. I make the hour, but never keep it.',
  wheat: 'Cut me and I do not bleed. Bind me and I stand. I bow to the wind, and to you at the harvest.',
  clock: 'I have a face and two hands, and nobody to hold. I tell the Lady when to come.',
  noon: 'I am the lightest hour of the day, and the heaviest to bear. What am I?',
};
const toXYZ = (p) => (p ? { x: p.x ?? p[0], y: p.y ?? p[1] ?? 0, z: p.z ?? p[2] } : null);

export function createSfx(E, hooks) {
  const { ac, buses } = E, sfx = buses.sfx.in, rnd = mulberry32(99), R = Math.random, B = {};
  const mkB = (dur, fn) => E.buffer(dur, (d, sr) => fn(d, sr, rnd));
  const env = (t, a, d) => Math.min(1, t / a) * Math.exp(-t / d);
  // ---- buffers
  const step = { grass: [], chalk: [], leaves: [] };
  for (let v = 0; v < 4; v++) {
    step.grass.push(mkB(0.3, (d, sr) => { let y = 0, z = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, w = rnd() * 2 - 1; y += 0.12 * (w - y); z += 0.5 * (w - z); d[i] = (y * 1.4 * env(t, 0.012, 0.07) + (w - z) * 0.35 * env(Math.max(0, t - 0.04), 0.03, 0.09)) * 0.9; } }));
    step.chalk.push(mkB(0.26, (d, sr) => { let hp = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, w = rnd() * 2 - 1, g = rnd() < 0.08 ? w : w * 0.15; hp += 0.5 * (g - hp); d[i] = (g - hp) * env(t, 0.004, 0.06) * 1.1; } }));
    step.leaves.push(mkB(0.4, (d, sr) => { for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = (rnd() < 0.05 * Math.exp(-t * 7) ? (rnd() * 2 - 1) * 1.3 : (rnd() * 2 - 1) * 0.06) * env(t, 0.003, 0.16); } let y = 0; for (let i = 0; i < d.length; i++) { y += 0.6 * (d[i] - y); d[i] = y; } }));
  }
  B.revolver = mkB(1.1, (d, sr) => { let y = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, w = rnd() * 2 - 1; y += 0.55 * (w - y); d[i] = (w * 0.7 * Math.exp(-t / 0.012) + y * 0.8 * Math.exp(-t / 0.05) + Math.sin(2 * Math.PI * (60 + 140 * Math.exp(-t / 0.03)) * t) * 0.9 * Math.exp(-t / 0.08) + y * 0.18 * Math.exp(-t / 0.35)) * 0.8; } });
  B.carbine = mkB(1.4, (d, sr) => { let y = 0, y2 = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, w = rnd() * 2 - 1; y += 0.3 * (w - y); y2 += 0.08 * (w - y2); d[i] = (w * 0.5 * Math.exp(-t / 0.01) + y * 0.8 * Math.exp(-t / 0.07) + y2 * 0.7 * Math.exp(-t / 0.4) + Math.sin(2 * Math.PI * (42 + 110 * Math.exp(-t / 0.04)) * t) * Math.exp(-t / 0.15)) * 0.8; } });
  const click = (f, dec, ring) => mkB(0.25, (d, sr) => { for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = ((rnd() * 2 - 1) * Math.exp(-t / 0.002) + Math.sin(2 * Math.PI * f * t) * ring * Math.exp(-t / dec) + Math.sin(2 * Math.PI * f * 2.76 * t) * ring * 0.5 * Math.exp(-t / dec * 0.6)) * 0.6; } });
  B.click = click(3100, 0.012, 0.6); B.clack = click(1300, 0.03, 0.8); B.latch = click(700, 0.05, 0.7);
  B.swish = mkB(0.45, (d, sr) => { let y = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, u = t / 0.45, a = 0.05 + 0.5 * Math.sin(Math.PI * u) ** 2; y += a * ((rnd() * 2 - 1) - y); d[i] = y * Math.sin(Math.PI * u) ** 1.5 * 1.6; } });
  B.thud = mkB(0.4, (d, sr) => { let y = 0; for (let i = 0; i < d.length; i++) { const t = i / sr; y += 0.2 * ((rnd() * 2 - 1) - y); d[i] = (Math.sin(2 * Math.PI * (70 - 30 * t) * t) * 0.9 + y * 0.5) * Math.exp(-t / 0.09); } });
  B.ting = mkB(1.2, (d, sr) => { for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = (Math.sin(2 * Math.PI * 3150 * t) + 0.6 * Math.sin(2 * Math.PI * 5230 * t) + 0.4 * Math.sin(2 * Math.PI * 7810 * t)) * 0.3 * Math.exp(-t / 0.18); } });
  B.heart = mkB(0.6, (d, sr) => { const th = (t, t0, a) => { const x = t - t0; return x < 0 ? 0 : Math.sin(2 * Math.PI * (52 - 12 * x) * x) * Math.exp(-x / 0.045) * a; }; for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = th(t, 0, 1) + th(t, 0.22, 0.65); } });
  const bellR = (o) => { const x = renderBell({ sr: ac.sampleRate, ...o }); return E.buffer(o.dur, (d) => d.set(x.subarray(0, d.length))); };
  let bellBuf = null, bell13 = null; // lazily rendered (CPU)
  B.grind = mkB(2, (d, sr) => { let y = 0, z = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, imp = rnd() < 0.002 ? (rnd() * 2 - 1) * 3 : 0, w = rnd() * 2 - 1; y += 0.04 * (w * (0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 9)) - y); z += 0.3 * (imp - z); d[i] = y * 3 + z; } const f = 800; for (let i = 0; i < f; i++) { const u = i / f; d[i] = d[i] * u + d[d.length - f + i] * (1 - u); } });

  // ---- helpers
  function playAt(buf, pos, o = {}) {
    const p = toXYZ(pos); if (!p) return E.shot(buf, o.bus ? buses[o.bus].in : sfx, o);
    const sp = E.spatial(p, o.bus || 'sfx', o.prio ?? 1); if (!sp) return null;
    return E.shot(buf, sp.input, { ...o, onend: sp.release });
  }
  function osc(type, f0, f1, dur, gain, dest, when = 0, q = 0) {
    const t = ac.currentTime + when, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + Math.min(0.05, dur * 0.2)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05); o.onended = () => g.disconnect(); return g;
  }
  // ---- footsteps
  const SURF = { wheat: 'grass', leaf: 'leaves', dust: 'grass' }; // player:footstep surface names -> sample sets
  let lastStep = -1, stepSeen = false;
  function footstep(e = {}) {
    stepSeen = true; const surf = SURF[e.surface] || e.surface || hooks.surface(); const set = step[surf] || step.grass; const b = set[(R() * set.length) | 0];
    const run = e.run ? 1 : 0, crouch = e.crouch ? 1 : 0;
    E.shot(b, sfx, { gain: (0.5 + 0.35 * run - 0.25 * crouch) * (0.85 + R() * 0.3), rate: 0.9 + R() * 0.2 + run * 0.05, maxVoices: 12 });
    // Whitebirch Wood: footsteps echo yours a beat late
    if (hooks.region() === 'wood') E.shot(b, sfx, { gain: 0.12, rate: 0.85, when: 0.33 + R() * 0.05, lp: 1800, maxVoices: 12 });
  }
  // ---- weapons + chalk ridge echoes
  function ridgeEcho(buf, gain, rate) {
    const p = hooks.playerPos(); if (!p) return; const r = hooks.region();
    // Chalk Giants' Ridge: x>250, z<-150. Distance to the nearest ridge face.
    const dx = Math.max(0, 250 - p.x), dz = Math.max(0, p.z + 150), d = Math.hypot(dx, dz);
    if (r === 'wood') { E.shot(buf, sfx, { gain: gain * 0.25, rate: rate * 0.97, when: 0.12, lp: 2200, maxVoices: 20 }); return; }
    if (d > 1100) return; const delay = clamp(2 * d / 343, 0.2, 3.2);
    E.shot(buf, sfx, { gain: gain * 0.5 / (1 + d / 250), rate: rate * 0.96, when: delay, lp: clamp(5000 - d * 3.5, 900, 5000), maxVoices: 20 });
    E.shot(buf, sfx, { gain: gain * 0.2 / (1 + d / 250), rate: rate * 0.92, when: delay * 1.9 + 0.2, lp: 900, maxVoices: 20 });
  }
  function fired(e = {}) {
    const w = (e.weapon || e.id || 'revolver').toString();
    if (/grenade|lantern/.test(w)) return;
    const car = /carbine|rune|lever/.test(w), b = car ? B.carbine : B.revolver, rate = 0.95 + R() * 0.1, g = car ? 0.95 : 0.8;
    E.shot(b, sfx, { gain: e.charged ? g * 1.2 : g, rate: e.charged ? rate * 0.8 : rate, maxVoices: 10 }); ridgeEcho(b, g, rate);
    if (e.charged) { osc('sine', 2400, 5200, 0.5, 0.1, sfx); osc('triangle', 900, 3600, 0.35, 0.07, sfx); }
    if (car) { E.shot(B.clack, sfx, { gain: 0.45, when: 0.38, rate: 0.9 }); E.shot(B.click, sfx, { gain: 0.4, when: 0.5, rate: 0.85 }); }
    E.duck('ambience', 0.6, 0.02, 0.15, 1.2);
  }
  let charge = null;
  function setCharge(on, level = 0) {
    if (on && !charge) {
      const t = ac.currentTime, g = ac.createGain(); g.gain.value = 0; g.connect(sfx);
      const oo = [1, 1.5, 2.01, 3.02].map((m, i) => { const o = ac.createOscillator(); o.type = i % 2 ? 'triangle' : 'sine'; o.frequency.value = 400 * m; const og = ac.createGain(); og.gain.value = 0.16 / (1 + i * 0.5); o.connect(og); og.connect(g); o.start(t); return o; });
      const tr = ac.createOscillator(); tr.frequency.value = 9; const tg = ac.createGain(); tg.gain.value = 0.05; tr.connect(tg); tg.connect(g.gain); tr.start(t);
      charge = { g, oo, tr, tg };
    }
    if (charge) {
      const t = ac.currentTime;
      if (on) { charge.g.gain.setTargetAtTime(0.1 + 0.2 * level, t, 0.05); charge.oo.forEach((o, i) => o.frequency.setTargetAtTime((400 + 2000 * level) * [1, 1.5, 2.01, 3.02][i], t, 0.05)); charge.tr.frequency.setTargetAtTime(9 + 20 * level, t, 0.1); }
      else { const c = charge; charge = null; c.g.gain.setTargetAtTime(0, t, 0.04); setTimeout(() => { c.oo.forEach((o) => o.stop()); c.tr.stop(); c.g.disconnect(); }, 400); }
    }
  }
  function reload(e = {}) {
    const ph = e.phase || 'start', w = (e.weapon || '').toString(); if (ph === 'cancel') return;
    if (/carbine/.test(w)) { E.shot(B.clack, sfx, { gain: 0.5, rate: 0.9 }); E.shot(B.click, sfx, { gain: 0.35, when: 0.12, rate: 1.1 }); return; }
    if (ph === 'start') { E.shot(B.latch, sfx, { gain: 0.5 }); E.shot(B.clack, sfx, { gain: 0.3, when: 0.35, rate: 1.2 }); }
    else if (ph === 'insert' || ph === 'round') { for (let i = 0; i < 3; i++) E.shot(B.click, sfx, { gain: 0.35, when: i * 0.12, rate: 0.9 + R() * 0.2 }); }
    else E.shot(B.latch, sfx, { gain: 0.55, rate: 1.1 });
  }
  // ---- bells
  let tolling = null;
  function bellStrike(kind = 'noon', n = 1, of = 12) {
    if (!bellBuf) { bellBuf = bellR({ dur: 5, f0: 130.8, maxHz: 6500 }); }
    const wrong = n > 12;
    if (wrong && !bell13) bell13 = bellR({ dur: 6, f0: 130.8 * 0.944, maxHz: 5000, dark: 0.6, seed: 13 });
    const b = wrong ? bell13 : bellBuf, far = kind === 'chapel';
    E.shot(b, sfx, { gain: wrong ? 0.9 : 0.75, lp: far ? 1100 : 5200, maxVoices: 6 });
    E.duck('ambience', 0.4, 0.05, 1.2, 2.5); E.duck('music', 0.5, 0.05, 1.2, 3);
    hooks.emit('audio:bell', { n, of, kind });
    if (wrong) hooks.king(1.0);
  }
  function toll(kind = 'noon', count = 12, wrong13 = false) {
    if (tolling) clearTimeout(tolling.h); let n = 0; const total = count + (wrong13 ? 1 : 0); tolling = { h: 0 };
    const next = () => { n++; bellStrike(kind, n, total); if (n < total) tolling.h = setTimeout(next, n === 12 ? 4200 : 3000); else tolling = null; };
    next();
  }
  // ---- heartbeat
  let hbNext = 0;
  function heartbeat(dread, dt, now) {
    const lvl = clamp((dread - 30) / 70); if (lvl <= 0.01) return;
    if (now < hbNext) return; const bpm = 58 + 75 * lvl; hbNext = now + 60 / bpm;
    E.shot(B.heart, sfx, { gain: 0.2 + 0.6 * lvl, lp: 500 + 400 * lvl, maxVoices: 8 });
  }
  // ---- monsters: per-instance voices
  const mon = new Map(); // id -> {kind, node refs, last pos}
  function ensureMon(m) {
    let s = mon.get(m.id); if (s) return s;
    s = { kind: m.kind, last: null, v: null, speed: 0, wasMoving: false, t: 0 }; mon.set(m.id, s); return s;
  }
  function makeLoop(kind) {
    const sp = E.spatial({ x: 0, y: 0, z: 0 }, 'sfx', kind === 'noonwife' ? 3 : 2); if (!sp) return null;
    const g = ac.createGain(); g.gain.value = 0; g.connect(sp.input); const nodes = [];
    if (kind === 'hollow_saint' || kind === 'hollowsaint' || /saint/.test(kind)) {
      const s = ac.createBufferSource(); s.buffer = B.grind; s.loop = true; s.playbackRate.value = 0.7 + R() * 0.5; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700; s.connect(f); f.connect(g); s.start(0, R()); nodes.push(s);
    } else if (/glare/.test(kind)) {
      for (const [fr, q] of [[2310, 0], [3470, 0], [5190, 0], [6430, 0]]) { void q; const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = fr * (0.97 + R() * 0.06); const og = ac.createGain(); og.gain.value = 0.07; const tr = ac.createOscillator(); tr.frequency.value = 6 + R() * 9; const tg = ac.createGain(); tg.gain.value = 0.06; tr.connect(tg); tg.connect(og.gain); o.connect(og); og.connect(g); o.start(); tr.start(); nodes.push(o, tr); }
    }
    return { sp, g, nodes, set: (p) => sp.set(p) };
  }
  function freeLoop(v) { if (!v) return; const t = ac.currentTime; v.g.gain.setTargetAtTime(0, t, 0.05); setTimeout(() => { v.nodes.forEach((n) => { try { n.stop(); } catch {} }); try { v.g.disconnect(); } catch {} v.sp.release(); }, 300); }
  // whisper (noonwife)
  let whisper = null;
  function whisperStart() {
    if (whisper) return; const sp = E.spatial({ x: 0, y: 1.5, z: 0 }, 'voice', 3); if (!sp) return;
    const g = ac.createGain(); g.gain.value = 0; g.connect(sp.input);
    const n = ac.createBufferSource(); n.buffer = E.noise('white'); n.loop = true; n.start(0, R() * 3);
    const f1 = ac.createBiquadFilter(), f2 = ac.createBiquadFilter(); f1.type = f2.type = 'bandpass'; f1.Q.value = 6; f2.Q.value = 8; f1.frequency.value = 700; f2.frequency.value = 1900;
    const am = ac.createGain(); am.gain.value = 0.5; const l = ac.createOscillator(); l.frequency.value = 3.7; const lg = ac.createGain(); lg.gain.value = 0.5; l.connect(lg); lg.connect(am.gain); l.start();
    const sw = ac.createOscillator(); sw.frequency.value = 0.4; const sg = ac.createGain(); sg.gain.value = 300; sw.connect(sg); sg.connect(f1.frequency); sg.connect(f2.frequency); sw.start();
    n.connect(f1); n.connect(f2); f1.connect(am); f2.connect(am); am.connect(g); whisper = { sp, g, n, l, sw }; 
  }
  function whisperStop() { if (!whisper) return; const w = whisper; whisper = null; w.g.gain.setTargetAtTime(0, ac.currentTime, 0.4); setTimeout(() => { try { w.n.stop(); w.l.stop(); w.sw.stop(); w.g.disconnect(); } catch {} w.sp.release(); }, 2000); }
  function swish(pos) { playAt(B.swish, pos, { gain: 0.9, rate: 0.9 + R() * 0.3, prio: 3 }); }
  // ---- King in Yellow
  const king = { sub: null, lvl: 0, target: 0, murmur: null, nextRev: 20 };
  function kingInit() {
    const g = ac.createGain(); g.gain.value = 0; g.connect(sfx); const o = ac.createOscillator(); o.frequency.value = 31; const o2 = ac.createOscillator(); o2.frequency.value = 31.4; o.connect(g); o2.connect(g); o.start(); o2.start(); king.sub = g;
    const m = ac.createGain(); m.gain.value = 0; m.connect(buses.ambience.in); const n = ac.createBufferSource(); n.buffer = E.noise('pink'); n.loop = true; n.start(0, 1);
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 600; f.Q.value = 1.2; const f2 = ac.createBiquadFilter(); f2.type = 'peaking'; f2.frequency.value = 1500; f2.gain.value = 6;
    const l = ac.createOscillator(); l.frequency.value = 0.7; const lg = ac.createGain(); lg.gain.value = 350; l.connect(lg); lg.connect(f.frequency); l.start();
    const am = ac.createGain(); am.gain.value = 0.6; const l2 = ac.createOscillator(); l2.frequency.value = 4.1; const l2g = ac.createGain(); l2g.gain.value = 0.4; l2.connect(l2g); l2g.connect(am.gain); l2.start();
    n.connect(f); f.connect(f2); f2.connect(am); am.connect(m); king.murmur = m;
  }
  function reversedChord() {
    const t = ac.currentTime, g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.exponentialRampToValueAtTime(0.14, t + 3.2); g.gain.setValueAtTime(0, t + 3.25); g.connect(sfx);
    const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.setValueAtTime(300, t); fl.frequency.exponentialRampToValueAtTime(4000, t + 3.2); fl.connect(g);
    [110, 130.8, 164.8, 185 * 1.003, 246.9].forEach((f) => { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f * (1 + (R() - 0.5) * 0.006); o.connect(fl); o.start(t); o.stop(t + 3.3); });
    setTimeout(() => g.disconnect(), 3600);
  }
  function applause(durS = 5, gain = 0.1) {
    const t = ac.currentTime, g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.5); g.gain.setValueAtTime(gain, t + durS - 1.5); g.gain.linearRampToValueAtTime(0, t + durS);
    const sp = E.spatial({ x: E.listenerPos.x, y: E.listenerPos.y, z: E.listenerPos.z - 40 }, 'ambience', 2); if (!sp) return; g.connect(sp.input);
    const n = ac.createBufferSource(); n.buffer = B.grind; n.loop = true; n.playbackRate.value = 6; const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1500; const am = ac.createGain(); am.gain.value = 0.4;
    const l = ac.createOscillator(); l.type = 'square'; l.frequency.value = 11; const lg = ac.createGain(); lg.gain.value = 0.3; l.connect(lg); lg.connect(am.gain);
    n.connect(hp); hp.connect(am); am.connect(g); n.start(t, R()); l.start(t); n.stop(t + durS + 0.1); l.stop(t + durS + 0.1); n.onended = () => { sp.release(); g.disconnect(); };
  }
  function updateKing(dt, tier, extra) {
    const tgt = Math.max(extra, tier >= 1 ? 0.06 * tier : 0); king.lvl += (tgt - king.lvl) * Math.min(1, dt * 0.5);
    if (!king.sub) return; const t = ac.currentTime;
    king.sub.gain.setTargetAtTime(0.18 * king.lvl, t, 0.5);
    king.murmur.gain.setTargetAtTime(tier >= 2 || extra > 0.4 ? 0.05 * (0.4 + king.lvl * 2) : 0, t, 1.5);
    king.nextRev -= dt; if (tier >= 1 && hooks.W() > 0.85 && king.nextRev <= 0) { reversedChord(); king.nextRev = 70 + R() * 80; }
  }
  // ---- generic hits & misc
  function hit(e = {}) { const p = e.point; playAt(e.noEffect ? B.ting : B.thud, p, { gain: 0.5, rate: 0.9 + R() * 0.3, prio: 2 }); }
  function hurt(e = {}) { E.shot(B.thud, sfx, { gain: 0.9, rate: 0.7 }); if ((e.amount || 0) >= 25) { osc('sine', 7800, 7600, 2.5, 0.03, sfx); E.duck('ambience', 0.3, 0.02, 1.5, 2); } }
  function gear(e = {}) { const g = e.gear; if (g === 'lantern') { E.shot(B.latch, sfx, { gain: 0.5, rate: e.on ? 1 : 0.8 }); } else if (g === 'goggles') { E.shot(B.click, sfx, { gain: 0.4, rate: 0.6 }); E.ambFilter.frequency.setTargetAtTime(e.on ? 5500 : 20000, ac.currentTime, 0.1); } else if (g === 'camera') E.shot(B.clack, sfx, { gain: 0.4, rate: 1.3 }); else E.shot(B.click, sfx, { gain: 0.3 }); }
  function photo() { E.shot(B.clack, sfx, { gain: 0.6, rate: 1.1 }); E.shot(B.click, sfx, { gain: 0.5, when: 0.09, rate: 0.7 }); }
  function bubble(e = {}) { osc('sine', 180, 45, 1.2, 0.35, sfx); const p = e.position; playAt(B.swish, p, { gain: 0.5, rate: 0.35, prio: 2 }); }
  // ---- speech
  const speechCache = new Map(); let speaking = null;
  function riddleText(e) { if (e.text || e.line) return e.text || e.line; const id = String(e.riddleId ?? e.id ?? '').toLowerCase(); for (const k of Object.keys(RIDDLES)) if (id.includes(k)) return RIDDLES[k]; const n = parseInt(id.replace(/\D/g, ''), 10); return RIDDLES[Object.keys(RIDDLES)[(n - 1) | 0]] || RIDDLES.shadow; }
  function speak(line, { kind = 'noonwife', pos } = {}) {
    if (!line) return Promise.resolve(); const key = kind + '|' + line;
    let buf = speechCache.get(key);
    if (!buf) {
      const sr = 22050, x = renderSpeech(line, { sr, pitch: kind === 'king' ? 90 : 128, rate: 0.78, seed: 3, monotone: 0.55, breath: 0.25, whisper: kind === 'king' ? 0.2 : 0.55, formantShift: kind === 'king' ? 0.8 : 1.08 });
      let mx = 0; for (let i = 0; i < x.length; i++) mx = Math.max(mx, Math.abs(x[i])); const g = 0.9 / (mx || 1);
      buf = E.buffer(x.length / sr, (d) => { for (let i = 0; i < d.length; i++) d[i] = x[i] * g; }, sr); speechCache.set(key, buf); if (speechCache.size > 12) speechCache.delete(speechCache.keys().next().value);
    }
    if (speaking) { try { speaking.stop(); } catch {} }
    // processing chain: bandpass + slap delay + doubled octave-down shadow voice
    const bus = buses.voice.in, dry = ac.createGain(), wet = ac.createDelay(1), fb = ac.createGain(), lp = ac.createBiquadFilter();
    wet.delayTime.value = 0.13; fb.gain.value = 0.45; lp.type = 'lowpass'; lp.frequency.value = 2400; wet.connect(lp); lp.connect(fb); fb.connect(wet);
    let sink = bus, sp = null; if (pos) { sp = E.spatial(pos, 'voice', 4); if (sp) sink = sp.input; }
    dry.connect(sink); lp.connect(sink); const src = E.shot(buf, dry, { gain: 1.0, maxVoices: 40 }); if (!src) return Promise.resolve();
    const ws = ac.createGain(); ws.gain.value = 0.35; dry.connect(wet); const low = E.shot(buf, ws, { gain: 1, rate: 0.62, maxVoices: 40 }); if (low) ws.connect(sink);
    speaking = src; E.duck('music', 0.25, 0.2, buf.duration, 2); E.duck('ambience', 0.5, 0.2, buf.duration, 2);
    return new Promise((res) => { src.addEventListener('ended', () => { setTimeout(() => { try { dry.disconnect(); wet.disconnect(); ws.disconnect(); lp.disconnect(); fb.disconnect(); } catch {} sp?.release(); }, 1200); hooks.emit('audio:speakdone', { line }); res(); }); });
  }

  // ---- per-frame monster pass
  function updateMonsters(dt, list, now, playerPos) {
    const seen = new Set(); let nearWhisper = 0, kingNear = 0; const near = [];
    for (const m of list) {
      const p = toXYZ(m.pos || m.position || m.group?.position); if (!p || m.id == null) continue;
      const d = playerPos ? Math.hypot(p.x - playerPos.x, p.z - playerPos.z) : 99; if (d > 90) continue; near.push([d, m, p]);
    }
    near.sort((a, b) => a[0] - b[0]);
    const caps = { saint: 3, glare: 3 }; const used = { saint: 0, glare: 0 };
    for (const [d, m, p] of near) {
      const k = String(m.kind || ''); seen.add(m.id); const s = ensureMon(m);
      const sp = s.last ? Math.hypot(p.x - s.last.x, p.z - s.last.z) / Math.max(dt, 1e-3) : 0; s.speed += (sp - s.speed) * Math.min(1, dt * 20); s.last = p;
      if (/saint/.test(k)) {
        if (used.saint >= caps.saint) continue; used.saint++;
        if (!s.v) s.v = makeLoop('hollow_saint'); if (!s.v) continue;
        const frozen = /fro|stone|dormant|idle/.test(String(m.state || '')) || sp < 0.15; // instant stop when frozen
        const gain = frozen ? 0 : 0.9 / (1 + d / 12); s.v.set(p);
        s.v.g.gain.setTargetAtTime(gain, ac.currentTime, frozen ? 0.006 : 0.04);
        if (frozen && s.wasMoving) E.shot(B.thud, sfx, { gain: 0.15, rate: 1.6, when: 0.01, maxVoices: 12 }); s.wasMoving = !frozen;
      } else if (/glare/.test(k)) {
        if (used.glare >= caps.glare) continue; used.glare++; if (!s.v) s.v = makeLoop('glarekin'); if (!s.v) continue;
        s.v.set(p); s.v.g.gain.setTargetAtTime((0.12 + 0.2 * clamp(s.speed / 9)) / (1 + d / 18), ac.currentTime, 0.1);
        if (s.speed > 6 && now - (s.t || 0) > 0.5) { s.t = now; playAt(B.ting, p, { gain: 0.3, rate: 0.8 + R() * 0.8, prio: 2 }); }
      } else if (/noonwife|wife/.test(k)) {
        nearWhisper = Math.max(nearWhisper, 1 / (1 + d / 25)); if (whisper) whisper.sp.set({ x: p.x, y: p.y + 1.6, z: p.z });
        if (/hunt|attack|chase/.test(String(m.state || '')) && d < 14 && now - (s.t || 0) > 0.7) { s.t = now; swish(p); }
      } else if (/king|yellow/.test(k)) kingNear = Math.max(kingNear, 1 / (1 + d / 40));
    }
    if (nearWhisper > 0) { whisperStart(); whisper?.g.gain.setTargetAtTime(0.35 * nearWhisper + 0.05, ac.currentTime, 0.5); } else whisperStop();
    for (const [id, s] of mon) if (!seen.has(id)) { freeLoop(s.v); mon.delete(id); }
    return kingNear;
  }
  function onMonsterGone(id) { const s = mon.get(id); if (s) { freeLoop(s.v); mon.delete(id); } }
  kingInit();
  return { footstep, fired, setCharge, reload, toll, bellStrike, heartbeat, updateMonsters, onMonsterGone, updateKing, applause, reversedChord, hit, hurt, gear, photo, bubble, speak, riddleText, swish, buffers: B, stepSeen: () => stepSeen, playAt };
}
