/** WebAudio core: context, mixer buses, HRTF panner pool, procedural buffers, helpers. */
import { mulberry32 } from './dsp.js';

export function createEngine() {
  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AC) return null;
  const ac = new AC({ latencyHint: 'interactive' });
  const mk = (v = 1) => { const g = ac.createGain(); g.gain.value = v; return g; };
  const master = mk(0.8), limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -8; limiter.knee.value = 12; limiter.ratio.value = 8; limiter.attack.value = 0.004; limiter.release.value = 0.2;
  master.connect(limiter); limiter.connect(ac.destination);
  const buses = {};
  for (const k of ['sfx', 'ambience', 'music', 'voice']) { const g = mk(1), duck = mk(1); g.connect(duck); duck.connect(master); buses[k] = { in: g, duck, vol: 1 }; }
  // goggles muffle on ambience; reverb-ish echo send for open-air "slap"
  const ambFilter = ac.createBiquadFilter(); ambFilter.type = 'lowpass'; ambFilter.frequency.value = 20000;
  buses.ambience.duck.disconnect(); buses.ambience.duck.connect(ambFilter); ambFilter.connect(master);
  const rnd = mulberry32(1234);
  const rand = Math.random;

  /** Pre-rendered AudioBuffer from a fill function. */
  function buffer(seconds, fill, sr = ac.sampleRate) {
    const b = ac.createBuffer(1, Math.max(1, Math.floor(seconds * sr)), sr); fill(b.getChannelData(0), sr); return b;
  }
  const noiseBuf = {};
  function noise(kind = 'white') { // 4 s loopable
    if (noiseBuf[kind]) return noiseBuf[kind];
    noiseBuf[kind] = buffer(4, (d) => {
      let b0 = 0, b1 = 0, b2 = 0, last = 0;
      for (let i = 0; i < d.length; i++) {
        const w = rnd() * 2 - 1;
        if (kind === 'pink') { b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; }
        else if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
        else d[i] = w;
      }
      const f = 1500; for (let i = 0; i < f; i++) { const t = i / f; d[i] = d[i] * t + d[d.length - f + i] * (1 - t); } // seam blend
    });
    return noiseBuf[kind];
  }
  function loopNoise(kind, dest) { const s = ac.createBufferSource(); s.buffer = noise(kind); s.loop = true; s.loopStart = 0; s.start(0, rand() * 3); s.connect(dest); return s; }

  // ---- HRTF panner pool ----
  const pool = []; let poolFree = [];
  for (let i = 0; i < 12; i++) {
    const p = ac.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 3; p.rolloffFactor = 1.3; p.maxDistance = 600;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 20000; // air absorption
    lp.connect(p); const slot = { p, lp, busy: 0, bus: null, prio: 0 }; pool.push(slot); poolFree.push(slot);
  }
  const listenerPos = { x: 0, y: 0, z: 0 };
  /** Acquire a spatial slot. Returns {input, slot, release()} or null if no free slot of lower priority. */
  function spatial(pos, bus = 'sfx', prio = 1) {
    let slot = poolFree.pop();
    if (!slot) { slot = pool.filter((s) => s.prio < prio).sort((a, b) => a.prio - b.prio)[0]; if (!slot) return null; slot.release?.(); }
    slot.prio = prio; slot.busy = 1;
    place(slot, pos);
    slot.p.connect(buses[bus].in); slot.bus = bus;
    const rel = () => { if (!slot.busy) return; slot.busy = 0; slot.release = null; try { slot.p.disconnect(); } catch {} slot.lp.disconnect(); slot.lp.connect(slot.p); poolFree.push(slot); };
    slot.release = rel; return { input: slot.lp, slot, release: rel, set: (q) => place(slot, q) };
  }
  function place(slot, pos) {
    const t = ac.currentTime, p = slot.p; if (!pos) return;
    const x = pos.x ?? pos[0], y = pos.y ?? pos[1], z = pos.z ?? pos[2];
    if (p.positionX) { p.positionX.setTargetAtTime(x, t, 0.03); p.positionY.setTargetAtTime(y, t, 0.03); p.positionZ.setTargetAtTime(z, t, 0.03); } else p.setPosition(x, y, z);
    const d = Math.hypot(x - listenerPos.x, y - listenerPos.y, z - listenerPos.z);
    slot.lp.frequency.setTargetAtTime(Math.max(1400, 20000 / (1 + d / 40)), t, 0.05); // distance-filter
  }
  function updateListener(camera) {
    if (!camera) return; const l = ac.listener, e = camera.matrixWorld.elements;
    const px = e[12], py = e[13], pz = e[14]; listenerPos.x = px; listenerPos.y = py; listenerPos.z = pz;
    const fx = -e[8], fy = -e[9], fz = -e[10], ux = e[4], uy = e[5], uz = e[6], t = ac.currentTime;
    if (l.positionX) {
      l.positionX.setValueAtTime(px, t); l.positionY.setValueAtTime(py, t); l.positionZ.setValueAtTime(pz, t);
      l.forwardX.setValueAtTime(fx, t); l.forwardY.setValueAtTime(fy, t); l.forwardZ.setValueAtTime(fz, t);
      l.upX.setValueAtTime(ux, t); l.upY.setValueAtTime(uy, t); l.upZ.setValueAtTime(uz, t);
    } else { l.setPosition(px, py, pz); l.setOrientation(fx, fy, fz, ux, uy, uz); }
  }
  /** One-shot buffer play. dest: AudioNode. opts {gain, rate, filter:{type,freq,q}, when} */
  let oneShots = 0;
  function shot(buf, dest, { gain = 1, rate = 1, when = 0, lp = 0, hp = 0, maxVoices = 24, onend } = {}) {
    if (oneShots >= maxVoices) return null;
    const s = ac.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
    const g = ac.createGain(); g.gain.value = gain; let n = s; s.connect(g); n = g;
    if (lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; n.connect(f); n = f; }
    if (hp) { const f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; n.connect(f); n = f; }
    n.connect(dest); oneShots++;
    s.onended = () => { oneShots--; try { n.disconnect(); g.disconnect(); } catch {} onend?.(); };
    s.start(ac.currentTime + when); return s;
  }
  function duck(busName, to = 0.35, attack = 0.15, hold = 1, release = 1.5) {
    const g = buses[busName].duck.gain, t = ac.currentTime;
    g.cancelScheduledValues(t); g.setTargetAtTime(to, t, attack / 3); g.setTargetAtTime(1, t + attack + hold, release / 3);
  }
  const smooth = (p, v, tc = 0.3) => p.setTargetAtTime(v, ac.currentTime, tc);
  return { ac, master, buses, ambFilter, buffer, noise, loopNoise, spatial, shot, duck, smooth, updateListener, listenerPos, rand, mk, setBusVol(name, v) { const b = name === 'master' ? null : buses[name]; if (b) { b.vol = v; b.in.gain.setTargetAtTime(v, ac.currentTime, 0.05); } else if (name === 'master') master.gain.setTargetAtTime(v, ac.currentTime, 0.05); } };
}
