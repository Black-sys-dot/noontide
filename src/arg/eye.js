/** The Eye (M1 finale). MINIMAL: phrase gate at (640,-720), armed until true noon, sets flags.m1_complete, grants radio + P6. TODO: chamber geometry, table doc UI. */
import { checkEye } from './puzzles.js';
import { EYE, FINAL_PHRASE } from './content.js';
export function createEye(A) {
  const { state, bus, EV } = A; let armed = null, opened = !!state.flags.m1_complete;
  function open() {
    opened = true; armed = null; state.flags.m1_complete = true; state.flags.radio = true; A.yellow.markSign('eye_door'); A.solve('eye');
    A.yellow.collectPage('p6', { quiet: true }); A.journals.collect('survey_table'); bus.emit(EV.ARG_EYE, { state: 'open' }); A.toast(EYE.open, 6000);
    A.journals.open('survey_table', { next: [] }); A.addClue('survey_table'); setTimeout(() => bus.emit(EV.FINALE_SHADOW ?? 'finale:shadow', { distance: 40 }), 8000); A.save();
  }
  const api = {
    get state() { return opened ? 'open' : armed ? 'armed' : 'closed'; },
    tryPhrase(text) {
      const r = checkEye({ phrase: text, hour: state.time.hour, shadowGone: A.shadowGone() });
      if (r.ok) open(); else if (r.phraseOk) { armed = text; bus.emit(EV.ARG_EYE, { state: 'armed' }); A.toast(EYE.armed); } else { bus.emit(EV.ARG_EYE, { state: 'wrong' }); A.toast(EYE.wrongPhrase); }
      return r;
    },
    init() {
      const [x, z] = A.landmark('eye_gate');
      A.interact.add({ id: 'eye', x, z, radius: 6, prompt: () => (opened ? null : 'Speak to the Eye'), use: () => { const ui = A.ui(); if (ui?.openPhrase) ui.openPhrase({ mode: 'eye', title: 'The Eye', hint: EYE.closed, onSubmit: (tok, text) => { const r = api.tryPhrase(text); return { ok: r.ok, msg: r.ok ? EYE.open : r.phraseOk ? EYE.armed : EYE.wrongPhrase }; } }); else A.toast(EYE.closed + ' (' + FINAL_PHRASE.length + ' letters)', 6000); } });
    },
    update() { if (armed && !opened && checkEye({ phrase: armed, hour: state.time.hour, shadowGone: A.shadowGone() }).ok) { const [x, z] = A.landmark('eye_gate'); if (Math.hypot(x - state.player.pos[0], z - state.player.pos[2]) < 12) open(); } },
  };
  return api;
}
