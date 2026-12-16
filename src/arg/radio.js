/** Radio bridge. Audio owns broadcasts; we gate by flags.radio, log the transcript when tuned (Y2). */
import { NUMBERS_LINE } from './content.js';
import { natoSpell } from './ciphers.js';
export function createRadioBridge(A) {
  const { bus, state } = A; let on = false, tunedT = 0, bc = false;
  const api = {
    status: () => ({ has: !!state.flags.radio, on, broadcasting: bc }),
    power(v = true) { if (!state.flags.radio) return; on = !!v; bus.emit('radio:power', { on }); },
    tune(f) { if (typeof f === 'number') bus.emit('radio:tune', { freq: f }); else api.power(f); },
    init() { bus.on('radio:broadcast', (e) => { if (e?.from !== 'audio') return; bc = !!e.on; if (!bc && tunedT > 15 && e.id !== 'coords') { state.arg.radioLog.push(natoSpell(NUMBERS_LINE).join(' / ')); A.solve('y2'); A.addClue('numbers_heard', 'You have written down what the voice said.'); } if (bc) tunedT = 0; }); },
    update(dt) { const r = A.audio()?.radio; if (bc && on && r && Math.abs(r.freq - r.stationFreq) < 0.035) tunedT += dt; },
  };
  return api;
}
