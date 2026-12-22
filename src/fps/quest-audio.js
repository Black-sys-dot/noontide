/** Glue between the quest / FPS layer and the procedural audio module (src/audio): footsteps, stingers, spatial monster cues. All calls are safe when muted or locked. */
import { EV } from '../core/events.js';

export function createQuestAudio({ audio, bus }) {
  const E = () => { const e = audio?.engine; return e && e.ac.state === 'running' ? e : null; };
  let stride = 0, lx = null, lz = 0, nb = null;
  /** Short filtered-noise gesture at a world position (HRTF), so its direction can be heard. */
  function scrape(pos, { f0 = 420, f1 = 160, dur = 0.55, gain = 1.4, q = 2.5 } = {}) {
    const e = E(); if (!e) return; const sp = e.spatial({ x: pos.x, y: pos.y + 1.2, z: pos.z }, 'sfx', 4); if (!sp) return;
    const ac = e.ac, t = ac.currentTime, s = ac.createBufferSource(); nb ||= e.noise('brown'); s.buffer = nb; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.04);
    const am = ac.createOscillator(); am.type = 'square'; am.frequency.value = 23; const ag = ac.createGain(); ag.gain.value = gain * 0.55; am.connect(ag); ag.connect(g.gain);
    g.gain.linearRampToValueAtTime(0.0001, t + dur); s.connect(f); f.connect(g); g.connect(sp.input);
    s.onended = () => { sp.release(); g.disconnect(); }; s.start(t, Math.random() * 2); am.start(t); s.stop(t + dur + 0.05); am.stop(t + dur + 0.05);
  }
  return {
    scrape,
    attackTell(pos) { scrape(pos, { f0: 900, f1: 3200, dur: 0.42, gain: 2.2, q: 5 }); },
    stinger(kind) { if (E()) audio.stinger(kind); },
    noonBells() { if (E()) bus.emit(EV.TRUE_NOON, { day: 1 }); },
    king() { if (E()) bus.emit(EV.YELLOW_SIGN_SEEN, { where: 'ridge', count: 1 }); },
    silence(v) { audio?.setNoonSilence?.(v); },
    volume(v) { audio?.setVolume?.('master', v); },
    footsteps(P, surface) {
      if (lx === null) { lx = P.x; lz = P.z; return; }
      const d = Math.hypot(P.x - lx, P.z - lz); lx = P.x; lz = P.z;
      audio?.setRegion?.(surface === 'chalk' ? 'ridge' : 'steppe');
      if (!P.grounded || d > 1.5) return;
      stride += d; const run = P.speed > 4.5, len = run ? 1.9 : P.crouch > 0.5 ? 0.9 : 1.35;
      if (stride >= len) { stride = 0; bus.emit(EV.PLAYER_FOOTSTEP, { surface, run, crouch: P.crouch > 0.5, speed: P.speed }); }
    },
  };
}
