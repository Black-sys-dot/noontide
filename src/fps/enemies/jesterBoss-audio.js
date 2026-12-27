/** The jester's sounds, synthesised like the rest of the game's (src/fps/sound.js): chain, cloth, porcelain, wheat, laugh, slam, horn.
 *  Everything runs into a soft limiter whose curve cannot pass 0.68 (-3.3 dBFS), so nothing clips however many sounds meet.
 *  `offline`: render into that context instead of the speakers; at(t) places the next cue. */
export const PEAK = 0.68;

export function createJesterAudio({ mute = false, offline = null, volume = () => 0.8 } = {}) {
  let ac = null, input = null, master = null, nb = null, shift = 0;
  const ensure = () => {
    if (mute) return null;
    if (!ac) {
      try { ac = offline || new (globalThis.AudioContext || globalThis.webkitAudioContext)(); } catch (e) { return null; }
      const curve = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = (i / 512 - 1) * 2; curve[i] = PEAK * Math.tanh(x / PEAK); }
      input = ac.createGain(); input.gain.value = 0.5;                  // the shaper takes -1..1; the curve covers -2..2
      const sh = ac.createWaveShaper(); sh.curve = curve; master = ac.createGain();
      input.connect(sh); sh.connect(master); master.connect(ac.destination);
      nb = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = nb.getChannelData(0); let s = 1; for (let i = 0; i < d.length; i++) d[i] = ((s = (s * 16807) % 2147483647) / 1073741823) - 1;
    }
    if (!offline) { if (ac.state === 'suspended') ac.resume().catch(() => {}); master.gain.value = Math.min(1, volume()); }
    return ac;
  };
  /** one voice at a place: returns the node to play into (loudness, side and dullness from where it is) */
  function place(dist, pan, len) {
    const g = ac.createGain(), f = ac.createBiquadFilter(), p = ac.createStereoPanner();
    g.gain.value = 1 / (1 + Math.max(0, dist - 3) / 11); f.type = 'lowpass'; f.frequency.value = 16000 / (1 + Math.max(0, dist - 5) / 9); p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
    g.connect(f); f.connect(p); p.connect(input);
    if (!offline) setTimeout(() => p.disconnect(), (len + 0.3) * 1000);
    return g;
  }
  const noise = (dest, t, dur, f0, f1, g, type = 'bandpass', q = 1, rise = 0.003) => {
    const s = ac.createBufferSource(); s.buffer = nb; s.loop = true; const f = ac.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const n = ac.createGain(); n.gain.setValueAtTime(0.0008, t); n.gain.exponentialRampToValueAtTime(g, t + rise); n.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f); f.connect(n); n.connect(dest); s.start(t, (t * 7.31) % 1.7); s.stop(t + dur + 0.02);
  };
  const tone = (dest, t, dur, f0, f1, g, type = 'sine', rise = 0.003) => {
    const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const n = ac.createGain(); n.gain.setValueAtTime(0.0008, t); n.gain.exponentialRampToValueAtTime(g, t + rise); n.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(n); n.connect(dest); o.start(t); o.stop(t + dur + 0.02);
  };
  const hash = (i) => { const v = Math.sin(i * 91.7 + 3.1) * 4375.85; return v - Math.floor(v); };
  /** iron links knocking: many small inharmonic clinks */
  const links = (d, t, dur, count, g) => { for (let i = 0; i < count; i++) { const at = t + dur * (i / count) + hash(i) * 0.035, f = 1900 + 2600 * hash(i + 7); tone(d, at, 0.05 + 0.05 * hash(i + 3), f, f * 0.985, g * (0.5 + hash(i + 5)), 'triangle', 0.001); tone(d, at, 0.04, f * 1.47, f * 1.45, g * 0.45, 'sine', 0.001); noise(d, at, 0.012, f * 2, f, g * 0.8, 'highpass', 0.7, 0.001); } };
  const CUES = {
    rattle: [2.2, (d, t) => { links(d, t, 1.5, 22, 0.14); links(d, t + 1.6, 0.4, 5, 0.07); }],
    chain: [0.7, (d, t) => links(d, t, 0.4, 9, 0.17)],
    lash: [0.6, (d, t) => { noise(d, t, 0.34, 500, 3400, 0.5, 'bandpass', 1.6, 0.2); links(d, t + 0.1, 0.3, 8, 0.15); }],
    crack: [0.9, (d, t) => { noise(d, t, 0.06, 7000, 1800, 0.9, 'highpass', 0.7, 0.001); noise(d, t, 0.4, 1400, 200, 0.45, 'lowpass', 0.7); links(d, t + 0.02, 0.3, 10, 0.16); tone(d, t, 0.25, 130, 46, 0.5); }],
    cloth: [0.6, (d, t) => { noise(d, t, 0.45, 900, 320, 0.4, 'bandpass', 0.8, 0.12); noise(d, t + 0.1, 0.3, 2600, 900, 0.14, 'bandpass', 1.2, 0.08); }],
    whoosh: [0.6, (d, t) => { noise(d, t, 0.22, 260, 1600, 0.6, 'bandpass', 1.7, 0.16); noise(d, t + 0.18, 0.3, 1600, 300, 0.45, 'bandpass', 1.7, 0.03); }],
    snap: [0.5, (d, t) => { noise(d, t, 0.05, 3000, 900, 0.8, 'bandpass', 0.9, 0.001); tone(d, t, 0.1, 210, 80, 0.55, 'triangle'); noise(d, t + 0.01, 0.2, 800, 250, 0.3, 'lowpass', 0.7); }],
    step: [0.25, (d, t) => { noise(d, t, 0.16, 3800, 1700, 0.2, 'bandpass', 0.9, 0.03); noise(d, t + 0.035, 0.1, 6500, 3500, 0.09, 'highpass', 0.7, 0.01); tone(d, t, 0.08, 95, 55, 0.22); }],
    ring: [1.0, (d, t) => { for (const [f, g, l] of [[1870, 0.3, 0.55], [2760, 0.16, 0.4], [4130, 0.08, 0.25], [1878, 0.14, 0.7]]) tone(d, t, l, f, f * 0.997, g, 'sine', 0.001); noise(d, t, 0.02, 8000, 5000, 0.35, 'highpass', 0.7, 0.001); }],
    hurt: [0.5, (d, t) => { noise(d, t, 0.09, 4200, 1300, 0.55, 'bandpass', 1.4, 0.001); tone(d, t, 0.12, 1320, 990, 0.2, 'triangle', 0.001); tone(d, t, 0.14, 180, 70, 0.3); }],
    // breathy laugh, cut off in the middle of a breath
    laugh: [0.9, (d, t) => { const cut = ac.createGain(); cut.gain.setValueAtTime(1, t); cut.gain.setValueAtTime(1, t + 0.5); cut.gain.linearRampToValueAtTime(0, t + 0.507); cut.connect(d); for (let i = 0; i < 5; i++) { const at = t + i * 0.118 - i * i * 0.004, f = 330 + 26 * i; noise(cut, at, 0.1, 1500 + 90 * i, 1100, 0.55, 'bandpass', 3.5, 0.025); noise(cut, at, 0.09, 2900, 2400, 0.22, 'bandpass', 5, 0.02); tone(cut, at, 0.085, f * 1.18, f * 0.86, 0.09, 'sawtooth', 0.02); } }],
    slam: [1.6, (d, t) => { tone(d, t, 0.6, 105, 27, 1.1); tone(d, t, 0.2, 230, 55, 0.45, 'triangle'); noise(d, t, 0.18, 3600, 500, 0.7, 'bandpass', 0.8, 0.002); noise(d, t + 0.02, 1.1, 900, 90, 0.5, 'lowpass', 0.7, 0.02); noise(d, t + 0.08, 0.8, 5200, 2100, 0.14, 'highpass', 0.7, 0.1); }],
    // the horn: cloth ripping, a crack of porcelain, straw pouring out
    tear: [2.6, (d, t) => { for (let i = 0; i < 16; i++) noise(d, t + i * 0.022 + hash(i) * 0.012, 0.03, 900 + 210 * i, 700 + 140 * i, 0.28 + 0.02 * i, 'bandpass', 2.2, 0.001); noise(d, t + 0.38, 0.07, 6000, 1500, 1.0, 'highpass', 0.7, 0.001); tone(d, t + 0.38, 0.5, 1560, 1490, 0.22, 'triangle', 0.001); tone(d, t + 0.38, 0.45, 150, 40, 0.8); noise(d, t + 0.45, 1.6, 4200, 1800, 0.24, 'bandpass', 0.8, 0.15); }],
    creak: [1.2, (d, t) => { for (let i = 0; i < 24; i++) noise(d, t + i * 0.038, 0.02, 500 + 26 * i, 450 + 20 * i, 0.22, 'bandpass', 9, 0.001); }],
    drop: [0.5, (d, t) => { tone(d, t, 0.16, 120, 55, 0.4); noise(d, t, 0.25, 2400, 700, 0.25, 'bandpass', 0.9, 0.01); }],
  };
  return {
    at(t) { shift = t; },
    names: Object.keys(CUES),
    /** dist in metres, pan -1 left .. 1 right */
    play(name, dist = 3, pan = 0, gain = 1) {
      const c = CUES[name]; if (!c || !ensure()) return;
      const g = place(dist, pan, c[0]); g.gain.value *= gain; c[1](g, ac.currentTime + shift + 0.005);
    },
    seconds: (name) => CUES[name]?.[0] ?? 0,
    unlock: ensure,
  };
}
