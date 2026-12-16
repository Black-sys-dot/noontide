/** Aged-paper document renderer (journals, fragments, notes, play pages, Rules board, plates). Block types: see arg/content.js header. */
import * as G from '../arg/glyphs.js';
import { h, esc, hash01 } from './util.js';

const KIND_LABEL = { journal: 'Field journal', fragment: 'Fragment', note: 'Note', play: 'Play script', plate: 'Plate', item: 'Item' };
export const kindLabel = (k) => KIND_LABEL[k] || 'Paper';

function glyphLine(x, bits) { const text = x ?? (bits ? G.decodeBits(bits) : ''); return G.textSVG(text, { size: 38, color: '#a8651f', gap: 5 }); }

function tableSVG(state) {
  const pins = state?.arg?.pins || []; const W = 360, H = 200;
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><rect x="2" y="2" width="${W - 4}" height="${H - 4}" fill="#efe6cc" stroke="#2b2a26" stroke-width="1.2"/>`;
  for (let i = 1; i < 8; i++) s += `<line x1="${i * 45}" y1="2" x2="${i * 45}" y2="${H - 2}" stroke="#8a7447" stroke-width=".5" opacity=".5"/>`;
  for (let j = 1; j < 5; j++) s += `<line x1="2" y1="${j * 40}" x2="${W - 2}" y2="${j * 40}" stroke="#8a7447" stroke-width=".5" opacity=".5"/>`;
  const marks = pins.length ? pins.slice(-9) : [{ x: -200, z: 300 }, { x: 150, z: -100 }, { x: 420, z: 220 }];
  for (const p of marks) { const x = ((p.x + 1000) / 2000) * (W - 20) + 10, y = ((p.z + 1000) / 2000) * (H - 20) + 10; s += `<g stroke="#2a2a3a" stroke-width="1.6" stroke-linecap="round"><line x1="${x - 4}" y1="${y - 4}" x2="${x + 4}" y2="${y + 4}"/><line x1="${x + 4}" y1="${y - 4}" x2="${x - 4}" y2="${y + 4}"/></g><text x="${x + 6}" y="${y - 5}" font-size="10" font-family="'Cormorant Garamond',Georgia,serif" font-style="italic" font-weight="600" fill="#a8651f">${state?.time?.day + 1 || 2}</text>`; }
  return s + '</svg>';
}
function sundialSVG() {
  return `<svg viewBox="-60 -60 120 120" width="120" height="120" xmlns="http://www.w3.org/2000/svg" style="display:block;margin:auto"><circle r="50" fill="none" stroke="#2b2a26" stroke-width="1.2"/><circle r="44" fill="none" stroke="#2b2a26" stroke-width=".5"/>${Array.from({ length: 12 }, (_, i) => { const a = i * 30 * Math.PI / 180; return `<line x1="${Math.sin(a) * 44}" y1="${-Math.cos(a) * 44}" x2="${Math.sin(a) * 50}" y2="${-Math.cos(a) * 50}" stroke="#2b2a26"/>`; }).join('')}<path d="M0 0 L14 -36 L0 -4Z" fill="#2b2a26"/><line x1="0" y1="0" x2="-28" y2="30" stroke="#8a7447" stroke-dasharray="3 3"/></svg>`;
}

/** Render one block to an element. */
function block(b, i, { state, gen }) {
  const t = b.t; const el = h('div', 'b ' + t); el.style.setProperty('--i', i);
  const tilt = (hash01((gen || '') + i) - 0.5) * 0.9; el.style.setProperty('--tilt', tilt.toFixed(2) + 'deg');
  switch (t) {
    case 'hand': case 'type': case 'stage': case 'small': el.innerHTML = esc(b.x); break;
    case 'speech': el.innerHTML = `<span class="who">${esc(b.who)}</span><span class="x">${esc(b.x)}</span>`; break;
    case 'cipher': el.textContent = b.x; break;
    case 'glyphs': el.innerHTML = glyphLine(b.x, b.bits); break;
    case 'sign': el.innerHTML = G.yellowSignSVG({ size: 120 }); break;
    case 'margin': el.textContent = b.x; if (b.yellow) el.classList.add('yellow'); break;
    case 'rule': el.innerHTML = '<div class="u-rule"></div>'; break;
    case 'rules': el.className = 'b rules' + (b.torn ? ' torn' : '') + (b.burned ? ' burned' : '') + (b.burnedHidden ? ' hidden' : ''); el.innerHTML = `<span class="n">${b.n}.</span><span class="t">${esc(b.x)}</span>`; break;
    case 'surveytable': el.className = 'b table'; el.innerHTML = tableSVG(state); break;
    case 'sundial': el.innerHTML = sundialSVG(); break;
    default: el.textContent = b.x || ''; break;
  }
  return el;
}

/** doc -> element (header + blocks). Act II play pages get the subtly-wrong treatment. */
export function renderDoc(doc, { state, back = false } = {}) {
  const wrap = h('div', 'u-doc' + (doc.kind === 'play' && doc.act === 2 ? ' d-wrong' : ''));
  const head = h('div', 'd-head');
  head.append(h('div', 'd-place', esc(doc.place || kindLabel(doc.kind))), h('h2', 'd-title', esc(back ? 'Overleaf' : doc.title)));
  if (doc.sub && !back) head.append(h('p', 'd-sub', esc(doc.sub)));
  if (doc.kind === 'play' && doc.page) head.append(h('div', 'd-place', 'Page ' + doc.page + (doc.act === 2 ? ' – Act II' : '')));
  wrap.append(head, h('div', 'u-rule'));
  const bl = h('div', 'd-blocks'); const blocks = back ? doc.back || [] : doc.blocks || [];
  blocks.forEach((b, i) => bl.append(block(b, i, { state, gen: doc.id })));
  wrap.append(bl);
  return wrap;
}

/** Wrap a rendered doc in a paper sheet with extra classes by kind. */
export function paperClass(doc) { return 'u-paper' + (doc.kind === 'fragment' || doc.kind === 'note' ? ' scrap' : '') + (doc.kind === 'play' ? ' fold yedge' : ' fold'); }

/** Reusable reader: header+blocks, Turn over, Next, gate (sealed Act II). onShow(doc) lets the host restyle its paper. */
export function docView(ui, { onClose, onShow } = {}) {
  const { state } = ui.ctx; let doc = null, queue = [], opts = {}, back = false, gated = false;
  const el = h('div', 'u-docview'); el.style.cssText = 'display:flex;flex-direction:column;min-height:0;flex:1'; const bodyEl = h('div', 'body'), footEl = h('div', 'foot'); el.append(bodyEl, footEl);
  function fill() {
    onShow?.(doc, gated); bodyEl.innerHTML = ''; footEl.innerHTML = ''; bodyEl.scrollTop = 0;
    if (gated) {
      const g = h('div', 'u-gate', `<div class="warn">${esc(opts.gate.warn || 'ACT II')}</div><div style="margin-bottom:12px">${G.yellowSignSVG({ size: 60, outline: true })}</div><p>${esc(opts.gate.text)}</p>`);
      const row = h('div', 'row'); const a = h('button', 'u-btn pri', '<span class="sf"></span>Break the seal'), b = h('button', 'u-btn', 'Put it away');
      a.onclick = () => { try { opts.gate.onReveal?.(); } catch (e) { console.error(e); } gated = false; fill(); }; b.onclick = () => onClose?.();
      row.append(a, b); g.append(row); bodyEl.append(g); return;
    }
    bodyEl.append(renderDoc(doc, { state, back }));
    if (doc.back?.length) { const t = h('button', 'u-btn sm', back ? 'Face' : 'Turn over'); t.onclick = () => { back = !back; fill(); }; footEl.append(t); } else footEl.append(h('span'));
    const r = h('div'); r.style.cssText = 'display:flex;gap:8px';
    if (doc.id === 'wax') { const pl = h('button', 'u-btn sm pri', 'Play the cylinder'); pl.onclick = () => { pl.disabled = true; try { ui.ctx.modules?.byName?.get?.('arg')?.journals?.playCylinder?.(); } catch (e) { console.error(e); } }; r.append(pl); }
    if (queue.length) { const n = h('button', 'u-btn sm pri', `Next paper (${queue.length}) \u203a`); n.onclick = next; r.append(n); }
    if (onClose) { const close = h('button', 'u-btn sm', queue.length ? 'Close' : 'Put away'); close.onclick = () => onClose(); r.append(close); }
    footEl.append(r);
  }
  function next() { if (queue.length && !gated) show(queue.shift(), { ...opts, gate: null, next: queue }); }
  function show(d, o = {}) { doc = d; opts = o; back = false; gated = !!o.gate; queue = (o.next || []).slice(); fill(); }
  return { el, show, next, get gated() { return gated; }, get hasNext() { return queue.length > 0; } };
}

/** Open-doc sheet screen (single paper over the world). */
export function createSheet(ui) {
  let root, sheet, view;
  return {
    id: 'doc', pause: true,
    open(d, o = {}) {
      root = h('div', 'u-scr u-veil'); sheet = h('div', 'u-paper u-sheet'); const x = h('button', 'u-x', '\u00d7'); x.onclick = () => ui.close('doc');
      view = docView(ui, { onClose: () => ui.close('doc'), onShow: (doc) => { sheet.className = paperClass(doc) + ' u-sheet'; } }); sheet.append(x, view.el); root.append(sheet); view.show(d, o); return root;
    },
    replace(d, o) { view.show(d, o); },
    onKey(e) {
      if (e.code === 'Escape') { ui.close('doc'); return true; }
      if (view.gated) return true;
      if (e.code === 'KeyE' || e.code === 'Enter') { if (view.hasNext) view.next(); else ui.close('doc'); return true; }
      return false;
    },
  };
}

/** Phrase / glyph entry dialog. opts {mode:'eye'|'sign', title, hint, onSubmit(tok,text)->{ok,msg}} */
export function createPhrase(ui) {
  let root, o, text = '', toks = [], lineEl, latinEl, msgEl, sign = null, signSvg, busy = false;
  const LET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const redraw = () => { lineEl.innerHTML = text ? G.textSVG(text.replace(/ /g, ' '), { size: 38, color: '#a8651f', gap: 5 }) : '<span style="font:italic 15px var(--serif);color:#7a7260">&nbsp;</span>'; latinEl.textContent = text; };
  const add = (c) => { if (busy || text.length >= 40) return; text += c; redraw(); };
  const back = () => { if (busy) return; text = text.slice(0, -1); redraw(); };
  function submit() {
    if (busy) return; let res;
    try {
      if (o.mode === 'sign') res = o.onSubmit({ bits: sign.bits.map((b) => (b ? 1 : 0)).join(''), centre: sign.centre, twin: sign.twin }, '');
      else { if (!text.trim()) return; res = o.onSubmit(G.encode(text), text.trim()); }
    } catch (e) { console.error(e); res = { ok: false, msg: '' }; }
    res = res || {}; msgEl.textContent = res.msg || ''; msgEl.className = 'msg' + (res.ok ? '' : ' bad');
    if (res.ok) { busy = true; setTimeout(() => ui.close('phrase'), 2200); } else { root._box.classList.remove('shake'); void root._box.offsetWidth; root._box.classList.add('shake'); }
  }
  function signUI(box) {
    sign = { bits: [0, 0, 0, 0, 0], centre: false, twin: false };
    const wrap = h('div', 'u-slot'); signSvg = h('div'); const draw = () => {
      const cx = 0, R = 60; let s = `<svg viewBox="-110 -110 220 220">`;
      s += `<circle r="${R}" fill="none" stroke="#2b2a26" stroke-width="3"/>`;
      if (sign.twin) s += `<circle cx="${R * 0.45}" r="${R}" fill="none" stroke="#2b2a26" stroke-width="3"/>`;
      for (let i = 0; i < 5; i++) {
        const a = (-90 + 72 * i) * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
        if (sign.bits[i]) s += `<line x1="${c * R}" y1="${sn * R}" x2="${c * R * 1.6}" y2="${sn * R * 1.6}" stroke="#a8651f" stroke-width="4.5" stroke-linecap="round"/>`; else s += `<circle cx="${c * R * 1.3}" cy="${sn * R * 1.3}" r="7" fill="#a8651f"/>`;
        s += `<circle class="hit" data-i="${i}" cx="${c * R * 1.3}" cy="${sn * R * 1.3}" r="17" fill="transparent" stroke="${sign.bits[i] ? 'transparent' : 'rgba(43,42,38,.25)'}" stroke-dasharray="3 3" style="cursor:pointer"/>`;
      }
      if (sign.centre) s += `<circle r="12" fill="#a8651f"/>`;
      s += `<circle class="hit" data-i="c" r="22" fill="transparent" stroke="rgba(43,42,38,.25)" stroke-dasharray="3 3" style="cursor:pointer"/></svg>`;
      signSvg.innerHTML = s;
      signSvg.querySelectorAll('.hit').forEach((n) => { n.onclick = () => { if (busy) return; const k = n.dataset.i; if (k === 'c') sign.centre = !sign.centre; else sign.bits[+k] ^= 1; draw(); }; });
    };
    draw();
    const tg = h('div', 'tg'); const tw = h('button', 'u-btn sm', 'Second ring'); tw.onclick = () => { sign.twin = !sign.twin; tw.classList.toggle('on', sign.twin); draw(); };
    const clr = h('button', 'u-btn sm', 'Clear'); clr.onclick = () => { sign.bits = [0, 0, 0, 0, 0]; sign.centre = false; sign.twin = false; tw.classList.remove('on'); draw(); };
    tg.append(tw, clr); wrap.append(signSvg, tg); box.append(wrap);
  }
  function build(opts) {
    o = opts; text = ''; busy = false; root = h('div', 'u-scr u-veil'); const box = h('div', 'u-paper fold u-phrase' + (o.mode === 'sign' ? ' yedge' : '')); root._box = box;
    const x = h('button', 'u-x', '×'); x.onclick = () => ui.close('phrase');
    box.append(x, h('h2', 'd-title', esc(o.title || 'Speak')), h('div', 'u-rule'), h('p', 'hint', esc(o.hint || '')));
    if (o.mode === 'sign') signUI(box);
    else {
      lineEl = h('div', 'line'); latinEl = h('div', 'latin'); box.append(lineEl, latinEl);
      const kb = h('div', 'u-kb');
      for (const c of LET) { const k = h('button', 'u-key', G.glyphSVG(G.encodeChar(c), { size: 30, color: '#2b2a26' }) + c); k.onclick = () => add(c); kb.append(k); }
      const sp = h('button', 'u-key wide', 'SPACE'); sp.onclick = () => add(' '); const bs = h('button', 'u-key wide', '⌫'); bs.onclick = back; kb.append(sp, bs); box.append(kb);
      redraw();
    }
    msgEl = h('div', 'msg'); box.append(msgEl);
    const row = h('div'); row.style.cssText = 'display:flex;gap:12px;justify-content:center'; const go = h('button', 'u-btn pri', o.mode === 'sign' ? 'Press the hand to the stone' : 'Speak'); go.onclick = submit; const no = h('button', 'u-btn', 'Step back'); no.onclick = () => ui.close('phrase'); row.append(go, no); box.append(row);
    root.append(box); return root;
  }
  return {
    id: 'phrase', pause: true, open: build,
    onKey(e) {
      if (e.code === 'Escape') { ui.close('phrase'); return true; }
      if (o.mode === 'sign') { if (e.code === 'Enter') { submit(); return true; } return false; }
      if (e.code === 'Enter') { submit(); return true; } if (e.code === 'Backspace') { back(); return true; }
      if (e.code === 'Space') { add(' '); e.preventDefault(); return true; }
      if (/^Key[A-Z]$/.test(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey) { add(e.code.slice(3)); return true; }
      return true; // swallow everything else (no accidental hotkeys)
    },
  };
}
