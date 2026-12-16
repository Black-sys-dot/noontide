/** Adaptive bed: sparse harmonium/strings drone. Mode follows Sunweight + dread: night Lydian (gentle), day Dorian, dread Phrygian, zenith + tritone clash. */
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const MODES = { // semitone offsets from root A (110 Hz) for 4 voices
  night: [0, 7, 14, 19],   // A E B' E'  (open, Lydian-ish with F# colour added)
  lydian: [0, 7, 11, 18],
  dorian: [0, 7, 10, 17],
  phrygian: [0, 7, 13, 15],  // Bb, C
  zenith: [0, 6, 13, 18],    // tritone + minor ninth
};
export function createMusic(E) {
  const { ac, buses } = E, out = buses.music.in, root = 110;
  const master = ac.createGain(); master.gain.value = 0; master.connect(out);
  const rev = ac.createDelay(1); rev.delayTime.value = 0.37; const fb = ac.createGain(); fb.gain.value = 0.5; const rlp = ac.createBiquadFilter(); rlp.type = 'lowpass'; rlp.frequency.value = 1800;
  master.connect(rev); rev.connect(rlp); rlp.connect(fb); fb.connect(rev); rlp.connect(out);
  const voices = [0, 1, 2, 3].map((i) => {
    const g = ac.createGain(); g.gain.value = 0.0; const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.7; lp.connect(g); g.connect(master);
    const o = [0, 1, 2].map((k) => { const x = ac.createOscillator(); x.type = k === 2 ? 'triangle' : 'sawtooth'; x.detune.value = [-7, 6, 0][k]; const og = ac.createGain(); og.gain.value = k === 2 ? 0.5 : 0.22; x.connect(og); og.connect(lp); x.start(); return x; });
    const vib = ac.createOscillator(); vib.frequency.value = 4.5 + i * 0.4; const vg = ac.createGain(); vg.gain.value = 5; vib.connect(vg); o.forEach((x) => vg.connect(x.detune)); vib.start();
    return { g, lp, o };
  });
  const tremo = ac.createOscillator(); tremo.frequency.value = 6.5; const tg = ac.createGain(); tg.gain.value = 0; tremo.connect(tg); tg.connect(master.gain); tremo.start();
  let mode = 'night', nextChange = 0, breath = 0, stingerBusy = 0;
  function setMode(m, glide = 4) { mode = m; const arr = MODES[m], t = ac.currentTime; voices.forEach((v, i) => { const f = root * Math.pow(2, arr[i] / 12) * (i === 0 ? 0.5 : 1); v.o.forEach((x) => x.frequency.setTargetAtTime(f, t, glide / 3)); }); }
  setMode('night', 0.1);
  function update(c) {
    const { W, dread, tier, dt, time } = c, t = ac.currentTime;
    const night = c.hour < 5.5 || c.hour > 19.5 ? 1 : 0, want = W > 0.9 ? 'zenith' : (W > 0.6 || dread > 60) ? 'phrygian' : W > 0.25 ? 'dorian' : (night ? 'lydian' : 'night');
    nextChange -= dt; if (want !== mode && nextChange <= 0) { setMode(want, want === 'zenith' ? 8 : 5); nextChange = 20; }
    breath = 0.5 + 0.5 * Math.sin(time * 0.045) * Math.sin(time * 0.031 + 1); // slow swells => long gaps of near-silence
    const calmLvl = 1 - ss(0.6, 0.95, W), lvl = (0.02 + 0.07 * breath * calmLvl + 0.05 * ss(0.4, 1, dread / 100) + (W > 0.9 ? 0.025 : 0)) * (stingerBusy > 0 ? 0.7 : 1);
    master.gain.setTargetAtTime(lvl, t, 3); tg.gain.setTargetAtTime(0.015 * ss(0.3, 1, dread / 100), t, 2);
    voices.forEach((v, i) => { v.g.gain.setTargetAtTime(i === 3 && night ? 0.9 : [1, 0.8, 0.55, 0.35][i] * (W > 0.9 && i === 2 ? 1.4 : 1), t, 3); v.lp.frequency.setTargetAtTime(500 + 900 * (1 - W) + 700 * breath + (tier ? 150 * tier : 0), t, 3); });
    if (tier >= 1) voices[3].o.forEach((x) => x.detune.setTargetAtTime(-35 * tier, t, 5));
  }
  function stinger(kind = 'clue') {
    const t0 = ac.currentTime, g = ac.createGain(); g.connect(out); g.gain.value = 0.5; stingerBusy++; setTimeout(() => stingerBusy--, 2500);
    const sets = { clue: [440, 659.3, 880], solve: [440, 554.4, 659.3, 880, 1318.5], page: [392, 466.2, 622.3], photo: [880, 1174.7], sign: [233, 349, 311, 466] };
    const notes = sets[kind] || sets.clue, bad = kind === 'sign' || kind === 'page';
    notes.forEach((f, i) => { const t = t0 + i * (kind === 'solve' ? 0.11 : 0.16), o = ac.createOscillator(); o.type = bad ? 'sawtooth' : 'sine'; o.frequency.value = f; const o2 = ac.createOscillator(); o2.type = 'triangle'; o2.frequency.value = f * 2.003;
      const eg = ac.createGain(); eg.gain.setValueAtTime(0, t); eg.gain.linearRampToValueAtTime(bad ? 0.1 : 0.2, t + 0.01); eg.gain.exponentialRampToValueAtTime(0.0001, t + (bad ? 2.2 : 1.8)); const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = bad ? 1300 : 3500; o.connect(eg); o2.connect(eg); eg.connect(lp); lp.connect(g); o.start(t); o2.start(t); o.stop(t + 2.3); o2.stop(t + 2.3); });
    setTimeout(() => g.disconnect(), 3500);
  }
  return { update, stinger, get mode() { return mode; } };
}
