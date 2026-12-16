/** Meta layer: console banner/commands, save _note, tab title, real-noon bell, visits, title info. Browser-only, no network. */
import { CONSOLE, RULES, HELP_TEXT, SAVE_NOTES } from './content.js';
import { SAVE_KEYS } from '../core/config.js';
export function createMeta(A) {
  const { ctx, bus, EV, state } = A; const Y = state.yellow; let bell = false, bellDone = false, tick = 0;
  const log = (...a) => console.log('%c' + a[0], 'font:12px Georgia,serif;color:#2b2a26;background:#e9e2cf;padding:4px 8px;border-left:4px solid #E8B923', ...a.slice(1));
  const level = () => Math.min(CONSOLE.hints.length - 1, A.solved('gnomon_a') + A.solved('gnomon_b') + A.solved('gnomon_c') + (A.solved('eye') ? 1 : 0) + (Y.signsSeen ? 1 : 0));
  function patchNote() { try { const raw = localStorage.getItem(SAVE_KEYS.main); if (!raw) return; const d = JSON.parse(raw); d._note = Y.signsSeen >= 7 ? SAVE_NOTES.seven(Y.firstSignAt?.day ?? 1) : Y.signsSeen ? SAVE_NOTES.sign : SAVE_NOTES.default; localStorage.setItem(SAVE_KEYS.main, JSON.stringify(d)); } catch {} }
  return {
    titleInfo() { const v = Y.visits; return { visit: v, stage: v >= 10 ? 'figure' : v >= 5 ? 'camp' : 'calm', signs: Y.signsSeen, mark: Y.signsSeen >= 1, doubled: Y.signsSeen >= 3, line: Y.tier >= 1 ? 'Have you seen the Yellow Sign?' : '' }; },
    init() {
      Y.visits = (Y.visits | 0) + 1; const now = new Date(); const m = now.getHours() * 60 + now.getMinutes(); bell = Math.abs(m - 720) <= 10 && !/nonoon/.test(location.search);
      log(CONSOLE.banner[0] + '\n' + CONSOLE.banner[1] + '\n' + CONSOLE.hintBase);
      ctx.help = () => log(HELP_TEXT); ctx.rules = () => log(RULES.filter((r) => !r.photoOnly).map((r) => r.n + '. ' + r.x).join('\n'));
      ctx.shadow = () => log(A.shadowGone() ? 'Your shadow is gone.' : 'Your shadow is at your feet. For now.');
      bus.on(EV.ARG_CLUE, () => { if (Math.random() < 0.4) log(CONSOLE.hints[level()]); });
      bus.on(EV.YELLOW_SIGN_SEEN, () => { log('Have you seen the Yellow Sign?'); patchNote(); }); bus.on(EV.SAVE, patchNote);
      document.addEventListener('visibilitychange', () => { document.title = document.hidden && Y.signsSeen ? 'the sun has moved' : 'NOONTIDE'; });
    },
    update(dt) {
      if (bell && !bellDone && !ctx.paused) { bellDone = true; try { A.audio()?.bell?.(1); } catch {} bus.emit(EV.ARG_BELL, { kind: 'noon_open' }); A.toast('Somewhere, a bell tolls once.', 5000); A.holdNoon(30); }
      tick -= dt; if (tick <= 0) { tick = 1; const n = new Date(); document.title = Y.tier >= 1 && n.getHours() === 12 && n.getMinutes() === 0 && n.getSeconds() % 2 ? 'NOONTIDE - ?' : document.hidden && Y.signsSeen ? 'the sun has moved' : 'NOONTIDE'; }
    },
  };
}
