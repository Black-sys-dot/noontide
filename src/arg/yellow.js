/** The Yellow Thread (GDD 9.4): play pages, Carcosa tiers 0-2 (3 designed), Sign sightings, Y3 stone, Y4 performance. Persists in state.yellow (key noontide.yellow). */
import { PLAY, SONG_1, SONG_2 } from './content.js';
import { tierFor, y3Sign, inTrueNoon, MONOLITHS } from './puzzles.js';

export function createYellow(A) {
  const { state, bus, EV, setState } = A; const Y = state.yellow;
  const carcosa = { tier: Y.tier | 0, intensity: 0, target: 0, twinSuns: false, blackStars: false, reflectionSky: false };
  let perf = null, tierPulse = 0;
  const intensityFor = (t) => [0, 0.34, 0.67, 1][Math.min(3, t)];
  function recalc(emit = true) {
    const t = tierFor(Y.act2Read | 0); const changed = t !== Y.tier; Y.tier = t; carcosa.tier = t; carcosa.target = intensityFor(t); carcosa.twinSuns = t >= 3; carcosa.blackStars = t >= 3; carcosa.reflectionSky = t >= 3;
    if (changed && emit) { bus.emit(EV.YELLOW_TIER, { tier: t, intensity: carcosa.target }); A.toast(['', 'The sky seems a little more yellow than it was.', 'Somewhere, a great many people have stopped talking.', 'Black stars.'][t] || '', 5200); A.save(); }
  }
  const api = {
    carcosa, get tier() { return Y.tier; }, get pages() { return Y.pages; }, get signsSeen() { return Y.signsSeen; },
    page: (id) => PLAY[id],
    collectPage(id, { quiet = false } = {}) {
      const d = PLAY[id]; if (!d || Y.pages.includes(id)) return false; Y.pages.push(id); bus.emit(EV.STATE_CHANGE, { path: 'yellow.pages', value: Y.pages, prev: Y.pages });
      if (!quiet) A.toast(`Play page ${d.page} collected.`); A.addClue('page_' + id); A.save(); return true;
    },
    isRead: (id) => Y.read.includes(id),
    /** Open a play page. Act II pages are sealed until the reader confirms (UI), because reading them is the unlock. */
    readPage(id, { force = false } = {}) {
      const d = PLAY[id]; if (!d) return null; api.collectPage(id, { quiet: true });
      const commit = () => { api.commitRead(id); };
      const ui = A.ui();
      if (d.act === 1 || Y.read.includes(id) || force) { commit(); if (ui?.openDoc) ui.openDoc(d, { noCollect: true }); else A.toast(d.title); return d; }
      if (ui?.openDoc) ui.openDoc(d, { gate: { warn: d.warn || 'ACT II', text: 'The page is folded and sealed in yellow-edged paper. If you read it, you will have read it.', onReveal: commit }, noCollect: true });
      else commit();
      return d;
    },
    commitRead(id) {
      const d = PLAY[id]; if (!d || Y.read.includes(id)) return; Y.read.push(id);
      if (d.act === 2) { Y.act2Read = (Y.act2Read | 0) + 1; }
      bus.emit(EV.YELLOW_PAGE, { pageId: id, act: d.act }); if (!A.hasClue('read_' + id)) A.addClue('read_' + id);
      if (!state.arg.read.includes(id)) { state.arg.read.push(id); bus.emit(EV.JOURNAL_READ, { journalId: id }); }
      if (d.clue) A.addClue(d.clue === 'y1' ? 'p3_read' : d.clue);
      if (d.sign) api.markSign(d.sign);
      recalc(true); A.save();
    },
    /** Seeing the Sign = persistent state. Each distinct `where` counts once. */
    markSign(where) {
      if (!where || Y.signWhere.includes(where)) return false;
      Y.signWhere.push(where); Y.signsSeen = Y.signWhere.length; if (!Y.firstSignAt) Y.firstSignAt = { day: A.day(), at: Date.now() };
      bus.emit(EV.YELLOW_SIGN_SEEN, { where, count: Y.signsSeen }); bus.emit(EV.STATE_CHANGE, { path: 'yellow.signsSeen', value: Y.signsSeen, prev: Y.signsSeen - 1 }); A.save(); return true;
    },
    /** Y3: draw the Sign (twin rings + all five rays, glyph 11111) on the Yellow Sign Stone. */
    enterGlyph(tok) {
      if (!y3Sign(tok || {})) return false;
      if (!Y.stone) { Y.stone = true; A.solve('y3'); A.addClue('sign_entered'); A.toast('The stone is warm. Somewhere to the east, something clears its throat.', 6000); A.save(); }
      return true;
    },
    stoneUse() {
      const ui = A.ui(); api.markSign('stone_y'); A.addClue('stone_seen');
      if (Y.stone) { A.toast('The stone is warm under your hand.'); return; }
      if (!ui?.openPhrase) { A.toast('A stone carved with a question. A smooth place waits for a hand.'); return; }
      ui.openPhrase({ mode: 'sign', title: 'The Yellow Sign Stone', hint: 'A waist-high slab. Carved around its edge, over and over: Have you seen the Yellow Sign? In the middle, a smooth place the size of a hand.', onSubmit: (tok) => ({ ok: api.enterGlyph(tok), msg: y3Sign(tok) ? 'The carving takes the shape as if it had been waiting.' : 'Nothing answers. The stone is only stone.' }) });
    },
    startPerformance() {
      if (perf) return; const m = A.sundial.monoliths.Y; const px = state.player.pos[0], pz = state.player.pos[2];
      let dx = m.pos[0] - px, dz = m.pos[1] - pz; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const fx = m.pos[0] + dx * 26, fz = m.pos[1] + dz * 26; perf = { t: 0, step: 0, fx, fz };
      Y.lastPerfDay = A.day(); bus.emit(EV.ARG_PERFORMANCE, { phase: 'start', id: 'monolith_y', pos: [m.pos[0], m.pos[1]] });
      A.addClue('performance'); A.toast('Applause, from no one, in a very large room.', 4500);
      bus.emit(EV.KING_PERFORM, { position: [fx, A.heightAt(fx, fz), fz], ttl: 30, line: SONG_1.slice(0, 2).join(' ') });
    },
    init() {
      recalc(false); carcosa.intensity = carcosa.target;
      const [sx, sz] = A.landmark('yellow_sign_stone');
      A.interact.add({ id: 'sign_stone', x: sx, z: sz, radius: 3.2, prompt: () => 'Touch the stone', use: () => api.stoneUse() });
      bus.on(EV.PHOTO_TAKEN, (p) => { if (p?.tags?.some((t) => t === 'sign:ec_3')) api.markSign('chunk_ec_3'); });
    },
    update(dt, t) {
      carcosa.intensity += (carcosa.target - carcosa.intensity) * Math.min(1, dt * 0.4);
      // Y1: reaching the Unlisted Gnomon with the stage directions in hand
      if (!A.solved('y1') && Y.pages.includes('p3')) { const m = A.sundial.monoliths.Y; if (m && Math.hypot(m.pos[0] - state.player.pos[0], m.pos[1] - state.player.pos[2]) < 30) { A.solve('y1'); A.addClue('monolith_y', 'A fourth Gnomon, on no chart. The stage directions were a map.'); } }
      // Y4: performance at true noon, Sign entered, P7+P8 read (P9 is the reward that makes tier 2, so the gate cannot be tier 2)
      const m = A.sundial.monoliths.Y;
      if (!perf && m && Y.stone && Y.tier >= 1 && (Y.act2Read | 0) >= 2 && inTrueNoon(state.time.hour) && Y.lastPerfDay !== A.day() && Math.hypot(m.pos[0] - state.player.pos[0], m.pos[1] - state.player.pos[2]) < 45) api.startPerformance();
      if (perf) {
        perf.t += dt; const T = perf.t;
        if (perf.step === 0 && T > 5) { perf.step = 1; A.subtitle(SONG_1.slice(0, 2).join(' / '), 6000, 'a voice'); try { A.audio()?.speak?.(SONG_1.slice(0, 2).join(' '), { kind: 'king' }); } catch {} }
        if (perf.step === 1 && T > 13) { perf.step = 2; A.subtitle(SONG_1.slice(2).join(' / '), 6000, 'a voice'); try { A.audio()?.speak?.(SONG_1.slice(2).join(' '), { kind: 'king' }); } catch {} }
        if (perf.step === 2 && T > 22) { perf.step = 3; A.subtitle(SONG_2, 5000, 'a voice'); if (!Y.y4) { Y.y4 = true; A.solve('y4'); api.collectPage('p9', { quiet: true }); A.sundial.showPlaque(); setTimeout(() => A.toast('You take a warm page from the foot of the stone. A plaque has appeared that was not there before.', 6000), 3000); A.addClue('plaque_y'); } }
        if (T > 32) { bus.emit(EV.ARG_PERFORMANCE, { phase: 'end', id: 'monolith_y' }); perf = null; }
      }
    },
  };
  return api;
}
