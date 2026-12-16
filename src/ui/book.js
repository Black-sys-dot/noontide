/** The Field Book (Tab): Papers (journals/fragments/notes/play pages/Rules/plates-docs), Plates (album), Wireless (radio). */
import { h, esc } from './util.js';
import { docView, kindLabel } from './paper.js';
import { createAlbumView } from './album.js';
import { createRadioView } from './radio.js';

const GROUPS = [['journal', 'Journals'], ['fragment', 'Fragments'], ['note', 'Notes'], ['plate', 'Developed plates'], ['item', 'Items'], ['play', 'The King in Yellow']];

export function createBook(ui) {
  const { ctx } = ui; const { state, bus, EV } = ctx; const mod = (n) => ctx.modules?.byName?.get?.(n) || null;
  let root, book, left, right, tabs = {}, tab = 'papers', view = null, album, radio, cur = null, offs = [];
  const arg = () => mod('arg');
  function entries() {
    const out = []; const a = arg(); if (!a) return out;
    for (const e of a.journals.list()) out.push({ id: e.id, doc: e.doc, read: e.read, kind: e.doc.kind || 'journal', via: 'j' });
    for (const id of state.yellow.pages || []) { const d = a.yellow.page(id); if (d) out.push({ id, doc: d, read: a.yellow.isRead(id), kind: 'play', via: 'y' }); }
    return out;
  }
  function renderIndex() {
    left.innerHTML = ''; const idx = h('div', 'u-idx'); const es = entries();
    if (!es.length) idx.append(h('div', 'u-empty', 'Nothing in the book yet. Journals, torn pages and notes you find will be pasted in here.'));
    for (const [k, label] of GROUPS) {
      let list = es.filter((e) => e.kind === k); if (k === 'journal') list = list.filter((e) => e.id !== 'rules').concat(); if (!list.length && k !== 'journal') continue;
      if (k === 'play') list.sort((a, b) => (a.doc.page || 0) - (b.doc.page || 0));
      if (!list.length) continue; idx.append(h('h3', '', label));
      for (const e of list) {
        const row = h('div', 'u-ent' + (cur === e.id ? ' on' : ''), `<span class="m ${e.read ? '' : 'new'}"></span><span>${esc(e.kind === 'play' ? 'Page ' + e.doc.page + ' – ' + e.doc.title : e.doc.title)}<small>${esc(e.kind === 'play' ? (e.doc.act === 2 && !e.read ? 'folded, sealed in yellow-edged paper' : e.doc.place || '') : e.doc.sub || e.doc.place || kindLabel(e.kind))}</small></span>`);
        row.onclick = () => openEntry(e); idx.append(row);
      }
    }
    const rules = es.find((e) => e.id === 'rules'); if (rules) { idx.append(h('h3', '', 'The Board')); const row = h('div', 'u-ent' + (cur === 'rules' ? ' on' : ''), `<span class="m ${rules.read ? '' : 'new'}"></span><span>${esc(rules.doc.title)}<small>${esc(rules.doc.sub || '')}</small></span>`); row.onclick = () => openEntry(rules); idx.append(row); }
    left.append(idx);
  }
  function openEntry(e) {
    cur = e.id; ui.inline = (doc, o) => { view.show(doc, o); }; // arg -> ui.openDoc lands in our right page
    try { if (e.via === 'y') arg().yellow.readPage(e.id); else arg().journals.open(e.id); } finally { ui.inline = null; }
    renderIndex();
  }
  function setTab(t) {
    if (t === 'radio' && false) return; tab = t; ui.refresh(); for (const k in tabs) tabs[k].classList.toggle('on', k === t);
    radio.unmount(); right.innerHTML = ''; view = null; book.classList.toggle('wide', t !== 'papers');
    if (t === 'papers') {
      renderIndex(); view = docView(ui, { onClose: () => { cur = null; setTab('papers'); } }); view.el.style.flex = '1'; right.append(view.el);
      const first = h('div', 'u-empty', 'Select a paper from the list.<div class="u-rule"></div><span style="font-size:13px">Tab closes the book. <span class="u-kbd">M</span> the map.</span>'); view.el.querySelector('.body').append(first);
    } else if (t === 'plates') { const wrap = h('div'); right.append(wrap); album.mount(wrap); right.prepend(h('h2', 'd-title', 'Plates'), h('div', 'u-rule')); }
    else { const wrap = h('div'); right.append(wrap); radio.mount(wrap); }
  }
  return {
    id: 'book', pause: true, // the wireless pauses the world too (monsters frozen); main keeps audio.update running, ui.update advances the clock + arg radio while it is open
    open({ tab: t = 'papers' } = {}) {
      root = h('div', 'u-scr u-veil'); book = h('div', 'u-paper u-book fold'); left = h('div', 'l'); right = h('div', 'r'); const x = h('button', 'u-x', '×'); x.onclick = () => ui.close('book');
      const tb = h('div', 'u-tabs'); const mk = (id, label, extra = '') => { const b = h('button', 'u-tab', extra + label); b.onclick = () => setTab(id); tabs[id] = b; tb.append(b); };
      mk('papers', 'Papers'); mk('plates', 'Plates'); mk('radio', 'Wireless'); const mp = h('button', 'u-tab', 'Map'); mp.onclick = () => ui.open('map'); tb.append(mp);
      album = createAlbumView(ui); radio = createRadioView(ui);
      book.append(left, right, x, tb); root.append(book); cur = null; setTab(t);
      offs = [bus.on(EV.PHOTO_TAKEN, () => album.refresh())]; return root;
    },
    update(dt, t) { if (tab === 'radio') radio.update(dt, t); },
    onKey(e) {
      if (e.code === 'Escape' || e.code === 'Tab') { if (tab === 'plates' && album.back()) return true; ui.close('book'); return true; }
      if (tab === 'radio' && radio.onKey(e)) return true; if (e.code === 'KeyP') { setTab('plates'); return true; } if (e.code === 'KeyN') { setTab('radio'); return true; }
      if (tab === 'papers' && view && view.hasNext && e.code === 'Space') { view.next(); return true; } return false;
    },
    setTab: (t) => setTab(t), get tab() { return tab; },
    close() { radio?.unmount(); offs.forEach((f) => f()); offs = []; ui.inline = null; },
  };
}
