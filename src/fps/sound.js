/** WebAudio synthesis for the FPS layer (respects ?mute). */
export function createSound(mute) {
  let ac = null, master = null, vol = 0.8, nb = null;
  const ensure = () => {
    if (mute) return null;
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; }
      master = ac.createGain(); master.gain.value = vol; master.connect(ac.destination);
      nb = ac.createBuffer(1, ac.sampleRate * 1.5, ac.sampleRate); const d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return ac;
  };
  const noise = (t0, dur, f0, f1, g, type = 'lowpass', q = 0.7, dest) => {
    const s = ac.createBufferSource(); s.buffer = nb; s.loop = true; const f = ac.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
    const gn = ac.createGain(); gn.gain.setValueAtTime(g, t0); gn.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    s.connect(f); f.connect(gn); gn.connect(dest || master); s.start(t0, Math.random()); s.stop(t0 + dur + 0.05);
  };
  const tone = (t0, dur, f0, f1, g, type = 'sine') => {
    const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const gn = ac.createGain(); gn.gain.setValueAtTime(g, t0); gn.gain.exponentialRampToValueAtTime(0.0008, t0 + dur); o.connect(gn); gn.connect(master); o.start(t0); o.stop(t0 + dur + 0.05);
  };
  const tick = (t0, f = 2600, g = 0.35) => { noise(t0, 0.025, f, f * 0.5, g, 'bandpass', 4); tone(t0, 0.02, f * 0.7, f * 0.4, g * 0.3, 'square'); };
  const api = {
    unlock: ensure, setVolume(v) { vol = v; if (master) master.gain.value = v; }, get volume() { return vol; },
    zap() { if (!ensure()) return; const t = ac.currentTime; tone(t, 0.22, 2400, 220, 0.4, 'sawtooth'); tone(t, 0.3, 900, 120, 0.35, 'square'); tone(t, 0.25, 110, 40, 0.8); noise(t, 0.18, 9000, 1500, 0.5, 'highpass'); noise(t + 0.05, 0.8, 2500, 200, 0.18, 'lowpass'); },
    whine(up = true, dur = 0.4) { if (!ensure()) return; const t = ac.currentTime; tone(t, dur, up ? 400 : 1600, up ? 1600 : 300, 0.12, 'sine'); tone(t, dur, up ? 800 : 3200, up ? 3200 : 600, 0.05, 'triangle'); },
    reloadEject() { if (!ensure()) return; const t = ac.currentTime; tick(t, 900, 0.55); tick(t + 0.028, 1900, 0.3); tone(t, 0.11, 230, 80, 0.45, 'triangle'); noise(t + 0.03, 0.34, 7000, 2500, 0.22, 'highpass'); api.whine(false, 0.3); },
    whoosh(i = 0) { if (!ensure()) return; const t = ac.currentTime, up = i ? 0.82 : 1; noise(t, 0.1, 350 * up, 1700 * up, 0.16, 'bandpass', 1.6); noise(t + 0.09, 0.15, 1700 * up, 300 * up, 0.2, 'bandpass', 1.6); },
    spinCatch() { if (!ensure()) return; const t = ac.currentTime; tick(t, 2100, 0.34); tone(t, 0.05, 320, 180, 0.16, 'triangle'); },
    slam() { if (!ensure()) return; const t = ac.currentTime; tick(t, 2400, 0.6); tone(t, 0.14, 150, 55, 0.8); tone(t, 0.3, 1180, 1140, 0.12, 'square'); tone(t, 0.38, 1730, 1680, 0.07, 'triangle'); noise(t, 0.09, 5000, 900, 0.5, 'bandpass', 1.2); tick(t + 0.035, 3100, 0.25); },
    powerUp(dur = 0.42) { if (!ensure()) return; const t = ac.currentTime; tone(t, dur, 260, 1900, 0.14, 'sine'); tone(t + 0.02, dur, 390, 2850, 0.06, 'triangle'); tone(t + dur * 0.8, 0.22, 2093, 2093, 0.08, 'sine'); },
    cellOut() { if (!ensure()) return; const t = ac.currentTime; tick(t, 1100, 0.5); tone(t, 0.12, 200, 90, 0.4, 'triangle'); api.whine(false, 0.35); },
    cellIn() { if (!ensure()) return; const t = ac.currentTime; tick(t, 1700, 0.5); tone(t, 0.08, 300, 150, 0.35, 'triangle'); tick(t + 0.07, 2600, 0.4); api.whine(true, 0.45); },
    fizzle() { if (!ensure()) return; const t = ac.currentTime; noise(t, 0.12, 6000, 1800, 0.25, 'bandpass', 2); tone(t, 0.1, 500, 200, 0.1, 'square'); },
    shot() { if (!ensure()) return; const t = ac.currentTime;
      noise(t, 0.9, 5000, 180, 0.9, 'lowpass'); noise(t, 0.05, 9000, 3000, 0.6, 'highpass'); tone(t, 0.28, 130, 38, 0.9); tone(t, 0.08, 900, 200, 0.25, 'sawtooth');
      noise(t + 0.16, 1.3, 1400, 120, 0.22, 'lowpass'); },   // ridge tail
    cock() { if (!ensure()) return; const t = ac.currentTime; tick(t, 1800, 0.3); tick(t + 0.045, 2300, 0.32); tick(t + 0.09, 2900, 0.38); tone(t + 0.09, 0.05, 420, 300, 0.12, 'triangle'); },
    hammer() { if (!ensure()) return; const t = ac.currentTime; tick(t, 3300, 0.45); tone(t, 0.05, 260, 140, 0.25, 'triangle'); },
    dry() { if (!ensure()) return; const t = ac.currentTime; tick(t, 3400, 0.4); },
    gate(open) { if (!ensure()) return; const t = ac.currentTime; tick(t, open ? 1500 : 2000, 0.4); tone(t, 0.05, open ? 600 : 800, 420, 0.15, 'triangle'); },
    load(i = 0) { if (!ensure()) return; const t = ac.currentTime; tick(t, 2100 + i * 90, 0.32); noise(t + 0.02, 0.05, 3500, 1200, 0.12, 'bandpass', 2); },
    eject() { if (!ensure()) return; const t = ac.currentTime; for (let i = 0; i < 4; i++) { tick(t + i * 0.07 + Math.random() * 0.03, 3200 + Math.random() * 1500, 0.22); } },
    hit(kind) { if (!ensure()) return; const t = ac.currentTime;
      if (kind === 'stone') { noise(t, 0.12, 4000, 700, 0.5, 'bandpass', 1.5); tone(t, 0.1, 340, 160, 0.3, 'triangle'); }
      else { noise(t, 0.2, 700, 150, 0.3, 'lowpass'); } },
    crack() { if (!ensure()) return; const t = ac.currentTime; noise(t, 0.5, 3000, 150, 0.8, 'lowpass'); tone(t, 0.4, 90, 30, 0.8); for (let i = 0; i < 7; i++) noise(t + 0.06 + i * 0.05, 0.1, 2500, 600, 0.3, 'bandpass', 2); },
    grab() { if (!ensure()) return; const t = ac.currentTime; tone(t, 0.5, 70, 35, 0.9); noise(t, 0.45, 600, 100, 0.7, 'lowpass'); },
    hurt() { if (!ensure()) return; const t = ac.currentTime; tone(t, 0.3, 160, 60, 0.5); },
    marker(head) { if (!ensure()) return; const t = ac.currentTime; tone(t, 0.07, head ? 1500 : 1000, head ? 1800 : 800, head ? 0.25 : 0.14, 'triangle'); },
    ring() { if (!ensure()) return; const t = ac.currentTime; tone(t, 0.55, 1568, 1550, 0.14, 'sine'); tone(t + 0.01, 0.4, 2349, 2330, 0.08, 'triangle'); },   // eye hit
    tonic() { if (!ensure()) return; const t = ac.currentTime; tone(t, 0.35, 523.25, 523.25, 0.08, 'sine'); tone(t + 0.08, 0.45, 659.25, 659.25, 0.08, 'sine'); tone(t + 0.16, 0.65, 783.99, 783.99, 0.07, 'triangle'); },
    chime() { if (!ensure()) return; const t = ac.currentTime; for (const [i, f] of [440, 554, 659].entries()) tone(t + i * 0.25, 1.6, f, f, 0.12); },
  };
  return api;
}
