/** Procedural ambience: wind/wheat, birds (silent by noon), insects, sun-hum, night crickets/owls, birch creaks, noon pressure. */
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export function createAmbience(E) {
  const { ac, buses } = E; const out = buses.ambience.in;
  const mkG = (v = 0, dest = out) => { const g = ac.createGain(); g.gain.value = v; g.connect(dest); return g; };
  const bp = (f, q, dest) => { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; b.connect(dest); return b; };
  // --- wind body
  const windG = mkG(0), windF = bp(450, 0.7, windG); E.loopNoise('brown', windF);
  const windHiG = mkG(0), windHiF = bp(2600, 1.1, windHiG); E.loopNoise('pink', windHiF); // wheat rustle
  const woodWindG = mkG(0), wwF = bp(900, 0.5, woodWindG); E.loopNoise('pink', wwF); // wind in leaves
  // --- insects: AM-modulated narrow noise
  const insG = mkG(0), insF = bp(5200, 7, insG), insAM = ac.createGain(); insAM.gain.value = 0.5; E.loopNoise('white', insAM); insAM.connect(insF);
  const lfo = ac.createOscillator(); lfo.frequency.value = 38; const lfoG = ac.createGain(); lfoG.gain.value = 0.5; lfo.connect(lfoG); lfoG.connect(insAM.gain); lfo.start();
  const ins2G = mkG(0), ins2F = bp(3300, 9, ins2G); E.loopNoise('white', ins2F);
  // --- sun hum: beating sines + thin partial
  const humG = mkG(0), hum = [0, 1, 2].map((i) => { const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = 2400; const g = ac.createGain(); g.gain.value = [0.5, 0.45, 0.12][i]; o.connect(g); g.connect(humG); o.start(); return o; });
  const humTrem = ac.createOscillator(); humTrem.frequency.value = 5.3; const humTG = ac.createGain(); humTG.gain.value = 0.0; humTrem.connect(humTG); humTG.connect(humG.gain); humTrem.start();
  // --- pressure: felt sub at noon
  const subG = mkG(0), sub = ac.createOscillator(); sub.type = 'sine'; sub.frequency.value = 34; sub.connect(subG); sub.start();
  // --- crickets / pooled voices
  const critO = [0, 1, 2].map(() => { const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = 4300 + Math.random() * 400; const g = mkG(0); o.connect(g); o.start(); return { o, g }; });
  let critIdx = 0;
  const S = { nextBird: 2, nextCrit: 1, nextOwl: 10, nextCreak: 6, nextWrong: 0, wrongDone: -1, sil: 0 };
  const birdVoices = [0, 1].map(() => { const o = ac.createOscillator(); o.type = 'sine'; const g = mkG(0, out); o.connect(g); o.start(); return { o, g, until: 0 }; });
  let birdIdx = 0;

  function chirp(v, t, f0, f1, dur, gain, pan) {
    v.o.frequency.cancelScheduledValues(t); v.o.frequency.setValueAtTime(f0, t); v.o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    v.g.gain.cancelScheduledValues(t); v.g.gain.setValueAtTime(0, t); v.g.gain.linearRampToValueAtTime(gain, t + dur * 0.15); v.g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  function birdPhrase(density, W, wrong) {
    const t = ac.currentTime + 0.02; const n = 2 + (Math.random() * 4 | 0); let tt = t;
    const base = (wrong ? 1100 : 2400) + Math.random() * 1800;
    for (let i = 0; i < n; i++) {
      const v = birdVoices[birdIdx++ % 2], d = 0.06 + Math.random() * 0.08;
      const up = Math.random() < 0.5; chirp(v, tt, base * (up ? 0.8 : 1.2), base * (up ? 1.25 : 0.75), d, (wrong ? 0.05 : 0.045) * (0.5 + density), 0);
      tt += d + 0.05 + Math.random() * 0.07;
    }
  }
  function cricket(t, gain) {
    const v = critO[critIdx++ % 3]; v.o.frequency.setValueAtTime(4100 + Math.random() * 500, t); const n = 3 + (Math.random() * 3 | 0);
    for (let i = 0; i < n; i++) { const a = t + i * 0.075; v.g.gain.setValueAtTime(0, a); v.g.gain.linearRampToValueAtTime(gain, a + 0.012); v.g.gain.linearRampToValueAtTime(0, a + 0.05); }
  }
  function owl(t, gain) {
    const sp = E.spatial({ x: E.listenerPos.x + (Math.random() - 0.5) * 120, y: E.listenerPos.y + 6, z: E.listenerPos.z + (Math.random() - 0.5) * 120 }, 'ambience', 1); if (!sp) return;
    const o = ac.createOscillator(); o.type = 'sine'; const g = ac.createGain(); g.gain.value = 0; o.connect(g); g.connect(sp.input);
    const f = 380 + Math.random() * 60; const seq = [[0, 0.35, f, f * 0.93], [0.55, 0.9, f * 0.95, f * 0.86], [1.15, 1.7, f * 0.95, f * 0.8]].slice(0, Math.random() < 0.4 ? 1 : 3);
    const vib = ac.createOscillator(); vib.frequency.value = 6; const vg = ac.createGain(); vg.gain.value = 5; vib.connect(vg); vg.connect(o.frequency);
    for (const [a, b, f0, f1] of seq) { o.frequency.setValueAtTime(f0, t + a); o.frequency.linearRampToValueAtTime(f1, t + b); g.gain.setValueAtTime(0, t + a); g.gain.linearRampToValueAtTime(gain, t + a + 0.08); g.gain.linearRampToValueAtTime(0, t + b); }
    const end = t + seq[seq.length - 1][1] + 0.2; o.start(t); vib.start(t); o.stop(end); vib.stop(end); o.onended = () => { sp.release(); g.disconnect(); };
  }
  function creak(gain) {
    const sp = E.spatial({ x: E.listenerPos.x + (Math.random() - 0.5) * 50, y: E.listenerPos.y + 2 + Math.random() * 4, z: E.listenerPos.z + (Math.random() - 0.5) * 50 }, 'ambience', 1); if (!sp) return;
    const t = ac.currentTime, d = 0.5 + Math.random() * 1.1; const o = ac.createOscillator(); o.type = 'sawtooth'; const f = 70 + Math.random() * 80;
    o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * (0.6 + Math.random() * 0.8), t + d);
    const lfo2 = ac.createOscillator(); lfo2.frequency.value = 17 + Math.random() * 20; const lg = ac.createGain(); lg.gain.value = 18; lfo2.connect(lg); lg.connect(o.frequency);
    const fl = ac.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = 600 + Math.random() * 500; fl.Q.value = 4;
    const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + d * 0.3); g.gain.linearRampToValueAtTime(0, t + d);
    o.connect(fl); fl.connect(g); g.connect(sp.input); o.start(t); lfo2.start(t); o.stop(t + d); lfo2.stop(t + d); o.onended = () => { sp.release(); g.disconnect(); };
  }

  let acc = 0;
  /** ctxs: {W, hour, region, wind(0..1), tier, dt, exposure, noonSilence} */
  function update(c) {
    acc += c.dt; const t = ac.currentTime; if (acc < 0.1) return; const dt = acc; acc = 0;
    const W = c.W, hour = c.hour, day = clamp((Math.sin(Math.PI * (hour - 6) / 12) + 0.1) / 0.35);
    const night = 1 - day, region = c.region;
    const steppe = region === 'steppe' ? 1 : region === 'ridge' ? 0.4 : 0.2, wood = region === 'wood' ? 1 : 0.0;
    const calm = 1 - ss(0.88, 0.97, W); // wind dies at zenith
    const noonSil = c.noonSilence ?? 0;
    const gust = clamp(c.wind ?? (0.35 + 0.25 * Math.sin(c.time * 0.31) + 0.2 * Math.sin(c.time * 0.97 + 1.3)), 0, 1);
    const wv = (0.25 + 0.75 * gust) * calm;
    E.smooth(windG.gain, 0.5 * wv * (1 - 0.5 * wood) * (0.7 + 0.3 * night), 0.4); windF.frequency.setTargetAtTime(280 + gust * 700, t, 0.3);
    E.smooth(windHiG.gain, 0.12 * wv * wv * steppe * (1 - noonSil), 0.4); windHiF.frequency.setTargetAtTime(1900 + gust * 2600, t, 0.3);
    E.smooth(woodWindG.gain, 0.16 * wv * wood, 0.5); wwF.frequency.setTargetAtTime(700 + gust * 900, t, 0.3);
    // insects: day heat, fade at true noon silence; very slight at night
    const ins = (day * (0.25 + 0.75 * ss(0.05, 0.5, W)) * (1 - ss(0.9, 1.0, W) * 0.8) * (region === 'ridge' ? 0.3 : 1)) * (1 - noonSil * 0.6);
    E.smooth(insG.gain, 0.022 * ins, 0.6); E.smooth(ins2G.gain, 0.012 * ins * (1 - wood * 0.6), 0.6); lfo.frequency.setTargetAtTime(30 + 18 * W + Math.sin(c.time * 0.2) * 4, t, 0.5);
    // sun hum
    const hw = ss(0.45, 1.0, W) * (1 + c.tier * 0.12), base = 1500 + 2100 * W;
    E.smooth(humG.gain, 0.0016 + 0.032 * hw * hw, 0.8); hum[0].frequency.setTargetAtTime(base, t, 0.6); hum[1].frequency.setTargetAtTime(base * 1.0045 + c.tier * 3, t, 0.6); hum[2].frequency.setTargetAtTime(base * 2.51, t, 0.6);
    humTG.gain.setTargetAtTime(0.0015 * hw, t, 0.5);
    E.smooth(subG.gain, 0.12 * Math.pow(ss(0.7, 1, W), 2), 1.0); sub.frequency.setTargetAtTime(30 + 10 * W, t, 1);
    // birds
    const birdD = clamp(day * (1 - ss(0.5, 0.78, W)) * (c.W < 0.78 ? 1 : 0)) * (region === 'ridge' ? 0.5 : 1) * (1 + (hour < 9 ? 0.5 : 0));
    S.nextBird -= dt; if (birdD > 0.02 && S.nextBird <= 0) { birdPhrase(birdD, W, false); S.nextBird = (1.5 + Math.random() * 4) / (0.2 + birdD); }
    if (c.tier >= 1 && W > 0.9 && S.wrongDone !== c.day && Math.random() < 0.01) { birdPhrase(0.5, W, true); S.wrongDone = c.day; } // the one wrong bird
    // night: crickets & owls
    const nightD = clamp((night - 0.2) / 0.8) * (1 - ss(0.2, 0.3, W)) * (1 - noonSil);
    S.nextCrit -= dt; if (nightD > 0.05 && S.nextCrit <= 0) { cricket(t + 0.02, 0.012 * nightD); S.nextCrit = 0.35 + Math.random() * 0.5; }
    S.nextOwl -= dt; if (nightD > 0.4 && S.nextOwl <= 0) { owl(t + 0.05, 0.05 * nightD * (0.6 + 0.6 * wood)); S.nextOwl = (wood ? 14 : 28) + Math.random() * 25; }
    // birch creaks
    S.nextCreak -= dt; if (wood && S.nextCreak <= 0) { creak(0.03 + 0.06 * wv + (W > 0.6 ? 0.03 : 0)); S.nextCreak = 3 + Math.random() * 8 / (0.5 + wv); }
  }
  return { update, dispose() {} };
}
