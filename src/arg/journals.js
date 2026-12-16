/** Journals, fragments, notes, pickups and the Rules board. Documents themselves are rendered by ui/ (aged paper). */
import * as THREE from 'three';
import { ALL_DOCS, RULES, PLAY, FRAGMENTS, DOCS } from './content.js';
import { makeBook, makeSignBoard } from './props.js';

export function createJournals(A) {
  const { state, bus, EV } = A; const S = state.arg;
  S.read ??= []; S.extra ??= {};
  let board = null, burn = null, boardXZ = [3, 693];
  const PICKUPS = [
    { id: 'j1', at: 'camp_zero', d: [1.6, -3.2], docs: ['j1'], pages: [] },
    { id: 'pg1', at: 'camp_zero', d: [1.9, -3.0], docs: [], pages: ['p1'], after: 'j1', label: 'a loose page under the logbook' },
    { id: 'j2', at: 'windbreak_barrow', d: [3, 9], docs: ['j2'], pages: [] },
    { id: 'pg2', at: 'windbreak_barrow', d: [4.2, 9.4], docs: [], pages: ['p2'] },
    { id: 'j3', at: 'tent_ring', d: [3, 2], docs: ['j3'], pages: [] },
    { id: 'pg4', at: 'tent_ring', d: [4.2, 2.6], docs: [], pages: ['p4'] },
    { id: 'j4', at: 'giant_skull', d: [0, 14], docs: ['j4'], pages: [] },
    { id: 'pg5', at: 'giant_skull', d: [1.4, 14.6], docs: [], pages: ['p5'] },
    { id: 'pg8', at: 'hollow_birch', d: [2.2, 1.8], docs: [], pages: ['p8'] },
  ];
  const have = (id) => S.journals.includes(id);
  function rulesDoc() {
    return { id: 'rules', kind: 'journal', title: 'The Rules of the Light', sub: 'Copied from the camp board', place: 'Camp Zero',
      blocks: [{ t: 'hand', x: 'Nailed to the cart at Camp Zero, in two hands, partly torn.' }, { t: 'rule' }, ...RULES.map((r) => (r.photoOnly ? (S.rule10 ? { t: 'rules', n: r.n, x: r.x, burned: true } : { t: 'rules', n: r.n, x: '', burnedHidden: true }) : { t: 'rules', n: r.n, x: r.x, torn: r.torn }))] };
  }
  const api = {
    get(id) { if (id === 'rules') return rulesDoc(); return ALL_DOCS[id] || S.extra[id] || null; },
    remember(doc) { if (!S.extra[doc.id]) { S.extra[doc.id] = doc; } if (!have(doc.id)) S.journals.push(doc.id); },
    collect(id) { if (have(id)) return false; S.journals.push(id); bus.emit(EV.STATE_CHANGE, { path: 'arg.journals', value: S.journals, prev: S.journals }); return true; },
    isRead: (id) => S.read.includes(id),
    /** Opens a document in the UI; first open emits arg:journal. `next` = ids to show afterwards. */
    open(idOrDoc, { next = [] } = {}) {
      const doc = typeof idOrDoc === 'string' ? api.get(idOrDoc) : idOrDoc; if (!doc) return;
      if (!S.read.includes(doc.id)) { S.read.push(doc.id); bus.emit(EV.JOURNAL_READ, { journalId: doc.id }); if (doc.clue) A.addClue(doc.clue); }
      const ui = A.ui();
      if (ui?.openDoc) ui.openDoc(doc, { next: next.map((n) => api.get(n)).filter(Boolean), noCollect: true });
      else A.toast(doc.title + ': ' + (doc.blocks.find((b) => b.x)?.x || ''), 6000);
    },
    read(id) { return api.open(id); },
    list() { const out = []; for (const id of S.journals) { const d = api.get(id); if (d) out.push({ id, doc: d, read: S.read.includes(id) }); } return out; },
    docsOfKind(k) { return api.list().filter((e) => e.doc.kind === k); },
    playCylinder() {
      const lines = FRAGMENTS.wax.transcript; A.addClue('wax_played', 'The cylinder turns. There is a great deal of hiss, and then a voice counting.');
      lines.forEach((l, i) => setTimeout(() => A.subtitle(l, 3200, 'cylinder'), 1000 + i * 3600));
      setTimeout(() => { try { A.audio()?.toll?.('chapel', 13, true); } catch {} }, 1500);
    },
    init() {
      for (const p of PICKUPS) {
        const [bx, bz] = A.landmark(p.at); const x = bx + p.d[0], z = bz + p.d[1];
        const isPage = p.pages.length > 0; const prop = isPage ? A.props.spawn('play_script_book', x, z, { y: 0.02, rot: p.id.length }) : A.props.add(makeBook(), x, z, { rot: 0.5 + p.id.length, y: 0.0 });
        A.interact.add({
          id: 'pick_' + p.id, x, z, radius: 2.2,
          visible: () => !(isPage ? state.yellow.pages.includes(p.pages[0]) : have(p.docs[0])) && (!p.after || have(p.after)),
          prompt: () => (isPage ? 'Take the loose page' : 'Take the journal'),
          use: () => take(p, prop),
        });
        p.prop = prop; if (isPage ? state.yellow.pages.includes(p.pages[0]) : have(p.docs[0])) A.props.remove(prop);
      }
      // Rules board at Camp Zero (photograph it: rule 10 is burned and only a lens shows it)
      const [cx, cz] = A.landmark('camp_zero'); boardXZ = [cx + 3.4, cz - 7];
      board = makeSignBoard('THE RULES OF THE LIGHT', 1.5, 1.0); A.props.add(board, boardXZ[0], boardXZ[1], { rot: 0 });
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const c = cv.getContext('2d'); c.fillStyle = 'rgba(30,18,8,0.0)'; c.clearRect(0, 0, 512, 128); c.fillStyle = '#fff7d6'; c.font = 'bold 30px Georgia,serif'; c.textAlign = 'center'; c.fillText('IF YOU HAVE SEEN THE YELLOW SIGN,', 256, 50); c.fillText('SAY NOTHING, AND WATCH THE SKY.', 256, 92);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
      burn = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.32), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthTest: false })); burn.position.set(0, 0.78, 0.05); burn.visible = false; burn.renderOrder = 40; board.add(burn);
      A.interact.add({ id: 'rules_board', x: boardXZ[0], z: boardXZ[1] + 1.5, radius: 2.8, prompt: () => 'Read the Rules', use: () => { A.addClue('rules_board'); api.collect('rules'); api.open('rules'); } });
      bus.on(EV.PHOTO_RENDER, (p) => {
        if (!p || !burn) return;
        if (p.phase === 'begin') { const d = Math.hypot(state.player.pos[0] - boardXZ[0], state.player.pos[2] - boardXZ[1]); const sph = new THREE.Sphere(new THREE.Vector3(boardXZ[0], A.heightAt(boardXZ[0], boardXZ[1]) + 1, boardXZ[1]), 1.2); if (d < 40 && p.frustum?.intersectsSphere(sph)) { burn.visible = true; p.tags?.push('rule10'); } }
        else burn.visible = false;
      });
      bus.on(EV.PHOTO_TAKEN, (p) => { if (p?.tags?.includes('rule10') && !S.rule10) { S.rule10 = true; api.collect('rules'); A.addClue('rule10', 'The plate shows a tenth rule, burned into the board. The eye did not.'); } });
    },
    update() {},
  };
  function take(p, prop) {
    for (const d of p.docs) api.collect(d);
    A.props.remove(prop);
    if (p.pages.length) {
      const pg = p.pages[0]; A.yellow.collectPage(pg, { quiet: true });
      if (PLAY[pg].act === 1) A.yellow.readPage(pg); else A.toast('A page folded in yellow-edged paper. Not yours to read, perhaps. You pocket it.', 5000);
    } else api.open(p.docs[0]);
    A.addClue(p.docs[0] || p.pages[0]);
    A.save();
  }
  return api;
}
