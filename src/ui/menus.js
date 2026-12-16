/** Title screen (visit variants), pause menu, settings + controls. */
import * as G from '../arg/glyphs.js';
import { h, esc } from './util.js';
import { setState } from '../core/state.js';
import { writeSave, newGame } from '../core/save.js';
import { SAVE_KEYS } from '../core/config.js';
import { EV } from '../core/events.js';

const hasSave = () => { try { return !!localStorage.getItem(SAVE_KEYS.main); } catch { return false; } };

function titleArt(info) {
  // engraved horizon + sundial with a long, wrong shadow. Variants: camp (a distant tent+ember), figure (someone standing in the wheat).
  const fig = info.stage === 'figure' ? '<g class="fig" transform="translate(402 214)" fill="#2b2a26"><circle cx="0" cy="-17" r="2.6"/><path d="M-2.6 -14 L2.6 -14 L3.6 2 L-3.6 2Z"/></g>' : '';
  const camp = info.stage !== 'calm' ? '<g transform="translate(198 217)" stroke="#2b2a26" fill="none" stroke-width="1.2"><path d="M-9 4 L0 -9 L9 4Z"/><circle cx="14" cy="3" r="1.4" fill="#e8b923" stroke="#2b2a26" stroke-width=".7"/></g>' : '';
  let hatch = ''; for (let i = 0; i < 40; i++) { const y = 224 + i * 1.7, x = 20 + (i * 37) % 80; hatch += `<line x1="${x}" y1="${y}" x2="${540 - x}" y2="${y}" stroke="#2b2a26" stroke-opacity="${(0.5 - i * 0.011).toFixed(2)}" stroke-width=".7"/>`; }
  return `<svg class="art" viewBox="0 0 560 250"><line x1="10" y1="222" x2="550" y2="222" stroke="#2b2a26" stroke-width="1.5"/><line x1="10" y1="217" x2="10" y2="227" stroke="#2b2a26" stroke-width="1.1"/><line x1="550" y1="217" x2="550" y2="227" stroke="#2b2a26" stroke-width="1.1"/>${hatch}${camp}${fig}
  <g transform="translate(280 180)"><circle cx="-120" cy="-100" r="54" fill="none" stroke="#2b2a26" stroke-opacity=".22" stroke-width=".8" stroke-dasharray="2 5"/><ellipse cx="0" cy="38" rx="62" ry="9" fill="none" stroke="#2b2a26" stroke-width="1.4"/><ellipse cx="0" cy="38" rx="70" ry="11" fill="none" stroke="#8a7447" stroke-opacity=".45" stroke-width=".7"/><path d="M-6 38 L-3 -62 L3 -62 L6 38Z" fill="#2b2a26"/><path d="M0 -62 L82 38" stroke="#2b2a26" stroke-opacity=".35" stroke-width="1.2" stroke-dasharray="4 4"/><path d="M3 38 L108 40 L100 46 L8 44Z" fill="#2b2a26" fill-opacity=".28"/>
  <circle cx="-120" cy="-100" r="22" fill="#e8b923" stroke="#2b2a26" stroke-width="2"/>${Array.from({ length: 16 }, (_, i) => { const a = i * Math.PI / 8; return `<line x1="${-120 + Math.cos(a) * 28}" y1="${-100 + Math.sin(a) * 28}" x2="${-120 + Math.cos(a) * (i % 2 ? 36 : 42)}" y2="${-100 + Math.sin(a) * (i % 2 ? 36 : 42)}" stroke="#2b2a26" stroke-width="1.3"/>`; }).join('')}</g></svg>`;
}

export function createTitle(ui) {
  const { ctx } = ui; let root;
  return {
    id: 'title', pause: true, noClose: true,
    open() {
      const arg = ctx.modules?.byName?.get?.('arg'); const info = arg?.titleInfo?.() || { stage: 'calm', mark: false, doubled: false, line: '', visit: 0 };
      root = h('div', 'u-scr u-title'); root.innerHTML = titleArt(info);
      root.append(h('div', 'eyebrow', 'Meridian Survey Office &middot; Field Record'), h('h1', '', 'NOONTIDE'), h('div', 'tag', info.visit > 1 ? 'You have been here before.' : 'A survey of the steppe, in the high sun'));
      const menu = h('div', 'menu'); const save = hasSave();
      const go = h('button', 'u-btn pri', `<span class="sf"></span>${save ? 'Continue the survey' : 'Begin the survey'}`); go.onclick = () => ui.start();
      const set = h('button', 'u-btn', 'Instruments'); set.onclick = () => ui.open('settings');
      menu.append(go); if (save) { const ng = h('button', 'u-btn', 'New survey'); ng.onclick = () => { ng.classList.add('warn'); ng.textContent = 'This burns the field book. Sure?'; ng.onclick = () => ui.newGame(); }; menu.append(ng); } menu.append(set); root.append(menu);
      if (info.line) root.append(h('div', 'yl', esc(info.line)));
      if (info.mark) root.append(h('div', 'ymark', G.yellowSignSVG({ size: 54 })));
      if (info.doubled) root.append(h('div', 'ymark2', G.yellowSignSVG({ size: 54 })));
      root.append(h('div', 'foot', 'Headphones advised &middot; Click to capture the mouse &middot; Never look at the sun'));
      setTimeout(() => go.focus(), 50); return root;
    },
    onKey(e) { if (e.code === 'Enter' || e.code === 'Space') { ui.start(); return true; } return true; },
  };
}

export function createPause(ui) {
  return {
    id: 'pause', pause: true,
    open() {
      const root = h('div', 'u-scr u-veil'); const m = h('div', 'u-paper u-menu fold'); m.append(h('h2', '', 'Camp Chair'), h('div', 'u-rule'));
      const add = (t, fn, cls = '') => { const b = h('button', 'u-btn ' + cls, t); b.onclick = fn; m.append(b); return b; };
      add('Resume', () => ui.close('pause'), 'pri'); add('Field book', () => { ui.close('pause', true); ui.open('book'); }); add('Map', () => { ui.close('pause', true); ui.open('map'); }); add('Instruments', () => ui.open('settings'));
      add('Save now', () => { writeSave(); ui.hud.toast('Entered in the log.', 1800); }); add('Return to title', () => { writeSave(); ui.close('pause', true); ui.open('title'); });
      m.append(h('div', 'u-fleur', '&#10022; &middot; &#10022;'), h('div', 'u-confirm', 'Time is stopped. The sun is not impressed.')); root.append(m); return root;
    },
    onKey(e) { if (e.code === 'Escape') { ui.close('pause'); return true; } return false; },
  };
}

const KEYS = [['W A S D', 'Move'], ['Shift', 'Run'], ['Ctrl / C', 'Crouch'], ['Space', 'Jump'], ['E', 'Use / take'], ['V', 'First / third person'], ['T', 'Swap shoulder'], ['LMB', 'Fire'], ['RMB', 'Aim down sights'], ['R', 'Reload'], ['1 2 3 4', 'Revolver, carbine, grenade, lantern'], ['X', 'Throw shade grenade'], ['B', 'Ammo type'], ['H', 'Holster'], ['G', 'Smoked goggles'], ['Q', 'Sun-compass (wheel: ghost shadow)'], ['F', 'Field camera (LMB: plate)'], ['L', 'Lantern'], ['Tab', 'Field book'], ['M', 'Map'], ['P', 'Plates'], ['N', 'Wireless'], ['Esc', 'Pause'], ['`', 'Hold: fast-forward (debug)']];

export function createSettings(ui) {
  const { ctx } = ui; const { state } = ctx; const S = state.settings;
  const setv = (k, v) => { setState('settings.' + k, v); ctx.bus.emit(EV.SETTINGS_CHANGE, { key: k, value: v }); clearTimeout(setv._t); setv._t = setTimeout(writeSave, 400); };
  return {
    id: 'settings', pause: true,
    open() {
      const root = h('div', 'u-scr u-veil'); const m = h('div', 'u-paper u-set fold'); const x = h('button', 'u-x', '×'); x.onclick = () => ui.close('settings'); m.append(x, h('h2', '', 'Instruments'), h('div', 'u-rule'));
      const slider = (label, key, min, max, step, fmt = (v) => v.toFixed(2), fallback = 0.8) => { const r = h('div', 'u-row', `<label>${label}</label>`); const inp = h('input'); inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; const cur = typeof S[key] === 'number' ? S[key] : fallback; inp.value = cur; const o = h('output', '', fmt(cur)); inp.oninput = () => { const v = +inp.value; o.textContent = fmt(v); setv(key, v); }; r.append(inp, o); m.append(r); };
      m.append(h('h4', '', 'Sight'));
      { const r = h('div', 'u-row', '<label>Quality</label>'); const sel = h('select'); for (const q of ['auto', 'low', 'medium', 'high', 'ultra']) { const o = h('option', '', q === 'auto' ? `auto (${ctx.quality.guess()})` : q); o.value = q; sel.append(o); } sel.value = S.quality || 'auto'; sel.onchange = () => { setv('quality', sel.value); ctx.quality.set(sel.value === 'auto' ? ctx.quality.guess() : sel.value); }; r.append(sel); m.append(r); }
      slider('Field of view', 'fov', 50, 110, 1, (v) => Math.round(v) + '°', 70);
      m.append(h('h4', '', 'Hand'));
      slider('Sensitivity', 'sens', 0.2, 3, 0.05, (v) => v.toFixed(2), 1);
      { const r = h('div', 'u-row', '<label>Invert Y</label>'); const sw = h('div', 'u-sw' + (S.invertY ? ' on' : '')); sw.onclick = () => { const v = !S.invertY; sw.classList.toggle('on', v); setv('invertY', v); }; r.append(sw); m.append(r); }
      m.append(h('h4', '', 'Sound'));
      slider('Master', 'volume', 0, 1, 0.01, (v) => Math.round(v * 100) + '%'); slider('Effects', 'sfxVolume', 0, 1, 0.01, (v) => Math.round(v * 100) + '%', 1); slider('Music', 'musicVolume', 0, 1, 0.01, (v) => Math.round(v * 100) + '%', 1); slider('Ambience', 'ambienceVolume', 0, 1, 0.01, (v) => Math.round(v * 100) + '%', 1); slider('Voices', 'voiceVolume', 0, 1, 0.01, (v) => Math.round(v * 100) + '%', 1);
      m.append(h('h4', '', 'Keys')); const k = h('div', 'u-keys'); for (const [a, b] of KEYS) k.append(h('span', '', `<span class="u-kbd">${esc(a)}</span>`), h('span', '', esc(b))); m.append(k);
      const back = h('button', 'u-btn pri', 'Done'); back.style.cssText = 'display:block;margin:18px auto 0'; back.onclick = () => ui.close('settings'); m.append(back); root.append(m); return root;
    },
    onKey(e) { if (e.code === 'Escape') { ui.close('settings'); return true; } return e.target?.tagName !== 'INPUT' && e.target?.tagName !== 'SELECT'; },
    keys: KEYS, resetNewGame() { newGame(); },
  };
}
