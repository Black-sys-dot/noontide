/** Sundial mechanic: caches revealed ONLY while a monolith's real shadow points at them (+/-4 deg) and the player is within 6 m. */
import * as THREE from 'three';
import { MONOLITHS, cacheSpot, cacheRevealed, shadowPointsAt, ghostShadow, revealWindow, hourOf, inTrueNoon, y4Beacon, CACHE_RADIUS } from './puzzles.js';
import { makeTablet, makeGlint, makeTin } from './props.js';

export function createSundial(A) {
  const { state, bus, EV } = A; const S = state.arg;
  const mono = {}; const caches = {}; let ghostLines = null, tabletY = null, lastRev = {};
  const DIGITS = y4Beacon();
  function build(id) {
    const base = MONOLITHS[id]; const pos = A.landmark('monolith_' + id.toLowerCase(), base.pos); const m = { ...base, pos };
    mono[id] = m; return m;
  }
  function placeCache(id) {
    const m = mono[id]; const spot = cacheSpot(m); m.spot = spot;
    const g = new THREE.Group(); const tin = makeTin(); const glint = makeGlint(); g.add(tin, glint); g.userData.glint = glint; g.userData.tin = tin;
    glint.visible = false; tin.visible = false; A.props.add(g, spot[0], spot[1], { cull: 600 }); caches[id] = g;
    A.interact.add({
      id: 'cache_' + id, x: spot[0], z: spot[1], radius: 2.6,
      visible: () => !S.caches.includes(id) && cacheRevealed(m, state.time.hour, A.playerXZ()),
      prompt: () => (m.trueNoon && !inTrueNoon(state.time.hour) ? 'Dig (the earth is not yet still)' : 'Dig'),
      use: () => dig(id),
    });
    if (S.caches.includes(id)) { tin.visible = true; }
  }
  function placeTablet(id) {
    const m = mono[id]; const t = makeTablet(m.inscription); const tz = m.pos[1] + 6.2;
    A.props.add(t, m.pos[0], tz, { cull: 300 });
    A.interact.add({ id: 'tab_' + id, x: m.pos[0], z: tz, radius: 4.2, prompt: () => 'Read the inscription', use: () => readTablet(id) });
  }
  function readTablet(id) {
    const m = mono[id]; A.addClue('insc_' + id);
    const doc = { id: 'insc_' + id, kind: 'inscription', title: `Inscription, ${m.name}`, sub: 'A band of rings at the foot of the stone', place: m.name, blocks: [{ t: 'hand', x: 'The band has two lines. The first line, I take it, is the hour. The second is a distance, in paces.' }, { t: 'glyphs', x: m.inscription[0] }, { t: 'glyphs', x: m.inscription[1] }, { t: 'small', x: 'Copy it into the journal if you wish to read it later. The rings do not forget, but one does.' }] };
    A.ui()?.openDoc?.(doc, { noCollect: true });
    A.journals.remember(doc);
  }
  function dig(id) {
    const m = mono[id];
    if (m.trueNoon && !inTrueNoon(state.time.hour)) { A.toast('The earth will not give it up. The sun is not yet standing still.'); return; }
    if (S.caches.includes(id)) return; S.caches.push(id);
    const g = caches[id]; g.userData.tin.visible = true; g.userData.glint.visible = false;
    bus.emit(EV.ARG_CACHE, { id, state: 'found', pos: m.spot });
    A.solve('gnomon_' + id.toLowerCase());
    const first = { A: ['f1', 'plate_eye'], B: ['f2', 'wax'], C: ['f3', 'note_c'] }[id];
    const pages = { A: ['p3'], B: [], C: ['p7'] }[id];
    for (const d of first) A.journals.collect(d);
    for (const p of pages) A.yellow.collectPage(p, { quiet: true });
    A.addClue('cache_' + id, `Something is buried here. (${m.name})`);
    A.journals.open(first[0], { next: first.slice(1) });
    if (pages.length) setTimeout(() => A.toast(pages[0] === 'p7' ? 'A page folded in yellow-edged paper is in the tin. It is marked DO NOT READ.' : 'A loose page, torn from a bound script, is in the tin.', 5000), 1200);
    A.save();
  }
  function ghostFor(m, hour, line, solid) {
    const gs = ghostShadow(m, hour); const N = 24, far = 120;
    const set = (ln, len) => { const p = ln.geometry.attributes.position; for (let i = 0; i < N; i++) { const k = i / (N - 1), x = m.pos[0] + gs.dir[0] * len * k, z = m.pos[1] + gs.dir[1] * len * k; p.setXYZ(i, x, A.heightAt(x, z) + 0.35, z); } p.needsUpdate = true; ln.computeLineDistances(); ln.geometry.computeBoundingSphere(); ln.visible = gs.up; };
    set(line, far); set(solid, Math.max(1, gs.length));
  }
  function mkLine(dashed, color) {
    const N = 24, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const ln = new THREE.Line(g, dashed ? new THREE.LineDashedMaterial({ color, dashSize: 2.5, gapSize: 1.8, transparent: true, opacity: 0.8, depthTest: false }) : new THREE.LineBasicMaterial({ color, depthTest: false })); ln.frustumCulled = false; ln.renderOrder = 30; ln.visible = false; return ln;
  }
  const api = {
    monoliths: mono, caches,
    ghostShadow(id, hour) { const m = mono[id] || MONOLITHS[id]; return ghostShadow(m, hour); },
    spot(id) { return mono[id]?.spot ?? null; }, found: (id) => S.caches.includes(id),
    revealed(id) { return !!mono[id] && !S.caches.includes(id) && cacheRevealed(mono[id], state.time.hour, A.playerXZ()); },
    window: (id) => revealWindow(mono[id] || MONOLITHS[id]), pointing: (id) => shadowPointsAt(mono[id], state.time.hour),
    init() {
      for (const id of ['A', 'B', 'C', 'Y']) build(id);
      for (const id of ['A', 'B', 'C']) { placeCache(id); placeTablet(id); }
      ghostLines = { dash: mkLine(true, 0xb5893a), solid: mkLine(false, 0xf2e6b8) }; A.root.add(ghostLines.dash, ghostLines.solid);
      if (state.yellow.y4) api.showPlaque();
    },
    showPlaque() {
      if (tabletY) return; const m = mono.Y; tabletY = makeTablet([DIGITS.text.split('/')[0].trim(), DIGITS.text.split('/')[1].trim()], { w: 2.2, h: 1.5 });
      A.props.add(tabletY, m.pos[0], m.pos[1] + 6.2, { cull: 300 });
      A.interact.add({ id: 'tab_Y', x: m.pos[0], z: m.pos[1] + 6.2, radius: 4, prompt: () => 'Read the plaque', use: () => { A.addClue('plaque_y'); A.journals.open({ id: 'plaque_y', kind: 'inscription', title: 'A plaque that was not there before', sub: 'At the foot of the Unlisted Gnomon', place: 'Monolith Y', blocks: [{ t: 'glyphs', x: '2417' }, { t: 'glyphs', x: '1092' }, { t: 'hand', x: 'Two grids of four, in digits. There is nothing on the steppe at those numbers. There is nothing on the steppe at all, by that reckoning.' }] }); } });
    },
    update(dt, t) {
      const hour = state.time.hour, pxz = A.playerXZ();
      for (const id of ['A', 'B', 'C']) {
        const m = mono[id], g = caches[id], found = S.caches.includes(id); if (!g) continue;
        const near = Math.hypot(m.spot[0] - pxz[0], m.spot[1] - pxz[1]) < 40; if (!near) { g.userData.glint.visible = false; continue; }
        const rev = !found && cacheRevealed(m, hour, pxz);
        g.userData.glint.visible = rev; g.userData.tin.visible = rev || found; if (rev) g.userData.glint.userData.pulse(t);
        if (rev !== !!lastRev[id]) { lastRev[id] = rev; bus.emit(EV.ARG_CACHE, { id, state: rev ? 'revealed' : 'hidden', pos: m.spot }); }
      }
      // ghost shadow (sun-compass tool owned by player; we draw it from player.compass.ghost)
      const c = A.player()?.compass?.ghost;
      if (c?.active && state.player.gear.compass) {
        let best = null, bd = 260; for (const id of ['A', 'B', 'C', 'Y']) { const m = mono[id]; const d = Math.hypot(m.pos[0] - pxz[0], m.pos[1] - pxz[1]); if (d < bd) { bd = d; best = m; } }
        if (best) ghostFor(best, c.hour, ghostLines.dash, ghostLines.solid); else { ghostLines.dash.visible = ghostLines.solid.visible = false; }
      } else ghostLines.dash.visible = ghostLines.solid.visible = false;
    },
  };
  return api;
}
