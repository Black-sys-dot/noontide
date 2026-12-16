/** The ARG radio: tuning static, numbers station (pre-generated WAV with the Yellow Sign in its spectrogram; synth fallback), coordinates read-out. */
import { buildNumbersStation } from './station.js';
import { renderWords, digitWords } from './formant.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export function createRadio(E, hooks) {
  const { ac, buses } = E;
  const out = ac.createGain(); out.gain.value = 0; out.connect(buses.voice.in);
  const analyser = ac.createAnalyser(); analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.6; out.connect(analyser);
  const staticG = ac.createGain(); staticG.gain.value = 0; staticG.connect(out);
  const sBP = ac.createBiquadFilter(); sBP.type = 'bandpass'; sBP.frequency.value = 2600; sBP.Q.value = 0.35; sBP.connect(staticG); E.loopNoise('white', sBP);
  const crackG = ac.createGain(); crackG.gain.value = 0; crackG.connect(out); const cHP = ac.createBiquadFilter(); cHP.type = 'highpass'; cHP.frequency.value = 4500; cHP.connect(crackG);
  const cAM = ac.createGain(); cAM.gain.value = 0; cAM.connect(cHP); E.loopNoise('white', cAM);
  const whistle = ac.createOscillator(); whistle.type = 'sine'; whistle.frequency.value = 800; const whG = ac.createGain(); whG.gain.value = 0; whistle.connect(whG); whG.connect(out); whistle.start();
  const stationG = ac.createGain(); stationG.gain.value = 0; stationG.connect(out);
  const st = { on: false, freq: 0.3, station: 0.62, active: null, src: null, buf: null, startedAt: 0, loading: null, lastAutoDay: -1, lastAutoMin: -1, meta: null };
  let crackT = 0;

  async function loadStation() {
    if (st.buf) return st.buf; if (st.loading) return st.loading;
    st.loading = (async () => {
      try {
        const base = (import.meta.env && import.meta.env.BASE_URL) || '/';
        const r = await fetch(base + 'audio/numbers_noon.wav'); const ct = r.headers.get('content-type') || '';
        if (!r.ok || /html/.test(ct)) throw new Error('missing');
        st.buf = await ac.decodeAudioData(await r.arrayBuffer());
        try { st.meta = (await (await fetch(base + 'audio/manifest.json')).json()).numbers_noon; } catch {}
      } catch {
        const b = buildNumbersStation(); st.meta = b.meta; st.buf = ac.createBuffer(1, b.samples.length, b.sr); st.buf.copyToChannel(b.samples, 0);
      }
      return st.buf;
    })();
    return st.loading;
  }
  async function startBroadcast(id = 'numbers_noon') {
    if (st.active) return; st.active = id; const buf = await loadStation(); if (st.active !== id) return;
    const s = ac.createBufferSource(); s.buffer = buf; s.connect(stationG); st.src = s; st.startedAt = ac.currentTime; s.start();
    s.onended = () => { st.src = null; st.active = null; hooks.emit('radio:broadcast', { id, on: false, from: 'audio' }); if (hooks.m1Complete()) setTimeout(coords, 2500); };
    hooks.emit('radio:broadcast', { id, on: true, from: 'audio' });
  }
  function stopBroadcast() { if (st.src) { try { st.src.stop(); } catch {} } st.src = null; st.active = null; }
  /** Numbers read-out of the Mirror Flats beacon: 2417 / 1092 (GDD Y4). */
  function coords(digits = '2417 1092') {
    const sr = 22050; const parts = String(digits).split(/\s+/).map((g) => renderWords(digitWords(g), { sr, pitch: 205, rate: 0.7, seed: 21, monotone: 0.8, breath: 0.07 }));
    const gap = Math.floor(sr * 1.1), len = parts.reduce((a, p) => a + p.length + gap, 0), b = ac.createBuffer(1, len, sr), d = b.getChannelData(0); let o = 0;
    let mx = 0; for (const p of parts) for (let i = 0; i < p.length; i++) mx = Math.max(mx, Math.abs(p[i]));
    for (const p of parts) { for (let i = 0; i < p.length; i++) d[o + i] = p[i] / (mx || 1) * 0.8; o += p.length + gap; }
    const s = ac.createBufferSource(); s.buffer = b; const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 0.5; s.connect(bp); bp.connect(stationG); s.start();
    return b.duration;
  }
  function power(on) {
    st.on = !!on; const t = ac.currentTime;
    if (st.on) { E.shot(hooks.buf('click'), buses.sfx.in, { gain: 0.5, rate: 0.7 }); out.gain.setTargetAtTime(1, t, 0.05); E.duck('ambience', 0.5, 0.1, 99, 1); } else { out.gain.setTargetAtTime(0, t, 0.05); E.duck('ambience', 1, 0.2, 0, 0.5); }
  }
  function tune(f) { st.freq = clamp(f); }
  let acc = 0;
  function update(dt, c) {
    // auto-schedule: in-game true noon with Yellow tier>=1, or real local noon +/-1 min
    const now = new Date(), realMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
    if (!st.active) {
      if (c.tier >= 1 && Math.abs(c.hour - 12) < 0.02 && st.lastAutoDay !== c.day) { st.lastAutoDay = c.day; startBroadcast(); }
      else if (Math.abs(realMin - 720) <= 1 && st.lastAutoMin !== now.getDate()) { st.lastAutoMin = now.getDate(); startBroadcast(); }
    }
    acc += dt; if (acc < 0.05) return; acc = 0; const t = ac.currentTime;
    if (!st.on) { staticG.gain.setTargetAtTime(0, t, 0.05); whG.gain.setTargetAtTime(0, t, 0.05); stationG.gain.setTargetAtTime(0, t, 0.05); cAM.gain.setTargetAtTime(0, t, 0.05); return; }
    const d = Math.abs(st.freq - st.station), lock = st.active ? clamp(1 - d / 0.035) : 0, near = clamp(1 - d / 0.15);
    stationG.gain.setTargetAtTime(lock * lock * 1.0, t, 0.08);
    staticG.gain.setTargetAtTime((0.55 - 0.45 * lock) * (st.active ? 1 : 0.8) + 0.03, t, 0.08);
    sBP.frequency.setTargetAtTime(1800 + st.freq * 3000, t, 0.05);
    whG.gain.setTargetAtTime(near * (1 - lock) * 0.05 * (st.active ? 1 : 0.4), t, 0.05); whistle.frequency.setTargetAtTime(200 + d * 12000, t, 0.03);
    crackT -= 0.05; if (crackT <= 0) { cAM.gain.cancelScheduledValues(t); cAM.gain.setValueAtTime(0.6, t); cAM.gain.exponentialRampToValueAtTime(0.001, t + 0.03 + Math.random() * 0.04); crackG.gain.value = 0.3 * (1 - lock); crackT = 0.15 + Math.random() * 0.9; }
  }
  return { power, tune, startBroadcast, stopBroadcast, coords, update, analyser, loadStation, get on() { return st.on; }, get freq() { return st.freq; }, get stationFreq() { return st.station; }, get broadcasting() { return st.active; }, playhead: () => (st.src ? ac.currentTime - st.startedAt : -1), get meta() { return st.meta; } };
}
