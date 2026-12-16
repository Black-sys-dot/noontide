/** The Noonwife's riddle: tense, timed, slowed-time styling, glyph options. showRiddle(opts) -> Promise<answerId>. Time keeps running (monsters own the clock). */
import * as G from '../arg/glyphs.js';
import { h, esc, clamp } from './util.js';

export function createRiddle(ui) {
  const { ctx } = ui; const { bus, EV } = ctx; let root, st = null, qEl, tm, tmb, slow, optsEl, cursorT = 0;
  const finish = (result) => {
    if (!st || st.done) return; st.done = true; root.classList.add('done-' + (result === 'correct' ? 'correct' : 'wrong'));
    slow.textContent = result === 'correct' ? 'She inclines her head.' : result === 'timeout' ? 'Silence.' : result === 'fled' ? 'You turned your back.' : 'The wheat goes still.';
    setTimeout(() => ui.close('riddle'), result === 'correct' ? 1800 : 1500);
  };
  const off = bus.on(EV.RIDDLE_END, (p) => { if (st && !st.done && (p?.id == null || p.id === st.id)) finish(p?.result || 'wrong'); });
  return {
    id: 'riddle', pause: false,
    promise: () => st?.promise,
    get active() { return !!st && !st.done; },
    open(o) {
      const secs = o.timeoutSec || 20; st = { id: o.id, riddleId: o.riddleId, t: 0, secs, done: false, picked: null, chars: 0, text: o.text || '', options: o.options || [] };
      st.promise = new Promise((res, rej) => { st.res = res; st.rej = rej; });
      root = h('div', 'u-scr u-riddle'); const lady = h('div', 'u-paper u-plate lady fold');
      lady.innerHTML = '<div class="who">The one who asks once</div><div class="q"></div><div class="tm"><b></b></div><div class="slow">time runs thin</div>';
      qEl = lady.querySelector('.q'); tm = lady.querySelector('.tm'); tmb = lady.querySelector('.tm b'); slow = lady.querySelector('.slow');
      optsEl = h('div', 'u-opts'); st.options.forEach((op, i) => {
        const c = h('div', 'u-opt u-paper', `<span class="k">${i + 1}</span><div class="gl">${G.textSVG(String(op.glyph || op.label || op.id).toUpperCase(), { size: 30, gap: 3, color: '#a8651f' })}</div><div class="lb">${esc(op.label || op.id)}</div>`);
        c.onclick = () => pick(op.id, c); optsEl.append(c);
      });
      root.append(lady, optsEl); return root;
    },
    update(dt) {
      if (!st || st.done) return; st.t += dt;
      if (st.chars < st.text.length) { st.chars = Math.min(st.text.length, st.chars + dt * 48); qEl.textContent = st.text.slice(0, st.chars | 0); }
      const left = clamp(1 - st.t / st.secs); tmb.style.width = (left * 100).toFixed(1) + '%';
      root.style.setProperty('--hurry', left < 0.3 ? 1 : 0); if (left < 0.3) tmb.style.background = '#a8651f';
      if (st.t >= st.secs && !st.timeoutAt) { st.timeoutAt = st.t; slow.textContent = 'Silence.'; }
      if (st.timeoutAt && st.t - st.timeoutAt > 1.6 && !st.picked) { const rej = st.rej; finish('timeout'); rej?.(new Error('timeout')); }
    },
    onKey(e) {
      if (st?.done) return true; const m = /^(Digit|Numpad)([1-9])$/.exec(e.code); if (m) { const i = +m[2] - 1, op = st.options[i]; if (op) pick(op.id, optsEl.children[i]); return true; }
      return true; // Esc must not dismiss a riddle: she asked once
    },
    close() { },
    dispose() { off(); },
  };
  function pick(id, node) {
    if (!st || st.done || st.picked) return; st.picked = id; node?.classList.add('picked'); [...optsEl.children].forEach((c) => { if (c !== node) c.classList.add('dim'); });
    st.res(id); setTimeout(() => { if (st && !st.done) finish('wrong'); }, 2200);
  }
}
