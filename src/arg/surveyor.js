/** The Other Surveyor (GDD 9.3): still-warm camps, notes to the player, a hat on a cairn, map markers you did not place, edited chunks that only photos reveal. + map data. */
import * as THREE from 'three';
import { OS_NOTES, OS_HAT_NOTE, TEA, EDITED_CHUNKS, SAVE_NOTES } from './content.js';
import { makeTripodTea, makeSignBoard, makeHat, makeCairn, makeGroundMessage } from './props.js';
import { MONOLITHS } from './puzzles.js';

const GRID = 40, CELL = 50, HALF = 1000;
const CAMPS = [
  { id: 'c1', x: -34, z: 596, level: 0, note: 'os_1', name: 'a camp, still warm' },
  { id: 'c2', x: 214, z: 322, level: 2, note: 'os_2', name: 'a camp, still warm' },
  { id: 'c3', x: -284, z: -62, level: 4, note: 'os_3', name: 'a camp, still warm' },
  { id: 'c4', x: 362, z: -338, level: 6, note: 'os_4', name: 'a camp, still warm' },
  { id: 'c5', x: 586, z: -652, level: 8, note: 'os_5', name: 'a camp, still warm' },
];
const HAT = { id: 'hat', x: 36, z: 612, level: 1 };
const LANDMARKS = [
  ['camp_zero', 'Camp Zero', 'camp'], ['windbreak_barrow', 'Windbreak Barrow', 'barrow'], ['monolith_a', 'First Gnomon', 'monolith'], ['tent_ring', "Surveyors' Tent Ring", 'camp'],
  ['monolith_b', 'Gnomon of Whispers', 'monolith'], ['hollow_birch', 'The Hollow Birch', 'tree'], ['monolith_c', 'Gnomon of Noon', 'monolith'], ['giant_skull', 'Giant Skull', 'skull'], ['eye_gate', 'The Eye', 'eye'],
  ['monolith_y', 'Unlisted Gnomon', 'monolith'],
];

export function createSurveyor(A) {
  const { state, bus, EV } = A; const S = state.arg; const Y = state.yellow;
  S.os.dousedDay ??= {}; const camps = {}; let hat = null, chunkObjs = [], dirty = false, accT = 0, unlockT = 0;
  const grid = new Uint8Array(GRID * GRID); for (let i = 0; i < S.surveyed.length; i++) grid[i] = S.surveyed.charCodeAt(i) === 49 ? 1 : 0;
  const cellIdx = (x, z) => { const i = Math.floor((x + HALF) / CELL), j = Math.floor((z + HALF) / CELL); return i < 0 || j < 0 || i >= GRID || j >= GRID ? -1 : j * GRID + i; };
  const syncGrid = () => { let s = ''; for (let i = 0; i < grid.length; i++) s += grid[i] ? '1' : '0'; S.surveyed = s; };
  function revealAround(x, z, R = 3.2) {
    const ci = Math.floor((x + HALF) / CELL), cj = Math.floor((z + HALF) / CELL); let ch = false;
    for (let j = Math.floor(cj - R); j <= cj + R; j++) for (let i = Math.floor(ci - R); i <= ci + R; i++) { if (i < 0 || j < 0 || i >= GRID || j >= GRID) continue; if ((i - ci) ** 2 + (j - cj) ** 2 > R * R) continue; if (!grid[j * GRID + i]) { grid[j * GRID + i] = 1; ch = true; } }
    if (ch) { syncGrid(); dirty = true; }
  }
  const unlockedCamps = () => CAMPS.filter((c) => A.evidence() >= c.level);
  function noteDoc(c) {
    const destroyed = camps[c.id]?.rebuilt; const n = destroyed ? OS_NOTES.os_destroyed : OS_NOTES[c.note]; const lines = [...n.x];
    const last = S.riddles.log[S.riddles.log.length - 1];
    if (!destroyed && last?.correct && c.id !== 'c1') lines.push(`You answered ${String(last.answerId).toUpperCase()} when she asked. So did I.`);
    if (!destroyed && S.photos.length >= 3 && c.id === 'c4') lines.push('You have taken ' + S.photos.length + ' plates. Do not develop the one with the tall shape in it.');
    if (Y.visits >= 3 && c.id === 'c2') lines.push('You keep coming back to this country. Do you know why?');
    return { id: 'os_note_' + c.id + (destroyed ? '_d' : ''), kind: 'note', title: n.title, sub: n.sub, place: 'Camp of L.V.', blocks: [{ t: 'small', x: TEA }, ...lines.map((x) => ({ t: 'hand', x }))] };
  }
  function buildCamp(c) {
    if (camps[c.id]) return; const doused = S.os.doused.includes(c.id); const rebuilt = doused && (A.day() > (S.os.dousedDay[c.id] ?? 0));
    const off = rebuilt ? [14, 7] : [0, 0]; const x = c.x + off[0], z = c.z + off[1];
    const g = new THREE.Group(); const tea = makeTripodTea(); g.add(tea); const sign = makeSignBoard(rebuilt ? 'I REBUILT IT.' : c.id === 'c3' ? 'DO NOT LOOK BEHIND YOU AT NOON.' : 'TIDIED.'); sign.position.set(1.7, 0, 0.6); sign.rotation.y = -0.6; g.add(sign);
    A.props.add(g, x, z, { cull: 380, rot: 0.3 * c.id.charCodeAt(1) });
    A.props.spawn('expedition_tent', x - 3.2, z - 2.6, { rot: 0.4 + c.id.charCodeAt(1) * 0.5, cull: 380 });
    const o = { c, g, tea, ember: tea.userData.ember, doused: doused && !rebuilt, rebuilt, x, z, read: S.os.read.includes(c.id) };
    if (o.doused) o.ember.visible = false; camps[c.id] = o;
    A.interact.add({
      id: 'camp_' + c.id, x, z, radius: 3.4,
      prompt: () => (!o.read ? 'Examine the camp' : o.doused ? 'Read the note again' : 'Scatter the coals'),
      use: () => {
        if (!o.read) { o.read = true; S.os.read.push(c.id); A.addClue('os_camp_' + c.id, 'The tea is still warm.'); A.journals.remember(noteDoc(c)); A.journals.open(noteDoc(c)); }
        else if (o.doused) { A.journals.open(noteDoc(c)); }
        else { o.doused = true; o.ember.visible = false; S.os.doused.push(c.id); S.os.dousedDay[c.id] = A.day(); A.addClue('douse_' + c.id); A.toast('You scatter the coals. You have the distinct impression of being thanked, sourly.', 5000); }
      },
    });
  }
  function buildHat() {
    if (hat) return; const g = new THREE.Group(); const cairn = makeCairn(1.1); g.add(cairn); const h = makeHat(); h.position.y = cairn.userData.top + 0.02; g.add(h); A.props.add(g, HAT.x, HAT.z, { cull: 300 }); hat = g;
    A.interact.add({ id: 'os_hat', x: HAT.x, z: HAT.z, radius: 2.6, prompt: () => 'Examine the hat', use: () => { A.addClue('os_hat', 'A hat on a cairn. It is damp.'); A.toast(OS_HAT_NOTE, 7000); } });
  }
  function buildChunk(e) {
    const size = 10, seg = 8; const geo = new THREE.PlaneGeometry(size, size, seg, seg); geo.rotateX(-Math.PI / 2); const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, A.heightAt(e.x + p.getX(i), e.z + p.getZ(i)) + 0.14);
    const col = e.id === 'ec_4' ? 0xe0cf6a : 0xf6f1de; const patch = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: col, transparent: true, opacity: 0.55, depthWrite: false })); patch.position.set(e.x, 0, e.z); patch.receiveShadow = true;
    const msg = makeGroundMessage(e.text, 10, { sign: !!e.sign }); msg.position.set(e.x, A.heightAt(e.x, e.z) + 0.3, e.z); msg.visible = false;
    A.root.add(patch, msg); chunkObjs.push({ e, patch, msg });
  }
  const api = {
    camps, map: null,
    init() {
      for (const c of unlockedCamps()) buildCamp(c);
      if (A.evidence() >= HAT.level) buildHat();
      for (const e of EDITED_CHUNKS) if (A.evidence() >= e.minLevel) buildChunk(e);
      bus.on(EV.PHOTO_RENDER, (p) => {
        if (!p) return;
        if (p.phase === 'begin') {
          const px = state.player.pos[0], pz = state.player.pos[2];
          for (const o of chunkObjs) { const d = Math.hypot(o.e.x - px, o.e.z - pz); const sph = new THREE.Sphere(new THREE.Vector3(o.e.x, A.heightAt(o.e.x, o.e.z), o.e.z), 8); if (d < 110 && p.frustum?.intersectsSphere(sph)) { o.msg.visible = true; p.glyphs?.push(o.e.id); p.tags?.push('edited:' + o.e.id); if (o.e.sign) p.tags?.push('sign:' + o.e.id); } }
        } else for (const o of chunkObjs) o.msg.visible = false;
      });
      bus.on(EV.PHOTO_TAKEN, (p) => {
        for (const t of p?.tags || []) if (t.startsWith('edited:')) {
          const id = t.slice(7), e = EDITED_CHUNKS.find((q) => q.id === id); if (!e || S.edited.includes(id)) continue; S.edited.push(id);
          A.journals.remember({ id: 'plate_' + id, kind: 'plate', title: 'Plate: ' + (e.where.charAt(0).toUpperCase() + e.where.slice(1)), sub: 'Where the eye saw only ground', place: 'Field camera', blocks: [{ t: 'hand', x: 'On the plate, where the eye saw only wrongness, there is a line of rings laid out on the ground like a carpenter\'s chalk-line.' }, { t: 'glyphs', x: e.text }, ...(e.sign ? [{ t: 'sign' }] : [])] });
          A.addClue('edited_' + id, 'The lens shows what the eye is spared: a message in the ground.');
        }
      });
      const alt = () => unlockedCamps().length;
      api.map = {
        size: 2000, grid: GRID, cell: CELL,
        revealed: (i, j) => !!grid[j * GRID + i], cellAt: cellIdx,
        revealedCount: () => { let n = 0; for (let i = 0; i < grid.length; i++) n += grid[i]; return n; },
        landmarks() { return LANDMARKS.filter(([id]) => (id !== 'monolith_y' || A.solved('y1')) && (id === 'camp_zero' || (() => { const [x, z] = A.landmark(id); const k = cellIdx(x, z); return k >= 0 && grid[k]; })())).map(([id, name, kind]) => { const [x, z] = A.landmark(id); return { id, name, kind, x, z }; }); },
        /** markers you did not place: the Other Surveyor */
        notYours() {
          const out = unlockedCamps().map((c) => ({ id: 'm_' + c.id, x: c.x + (camps[c.id]?.rebuilt ? 14 : 0), z: c.z + (camps[c.id]?.rebuilt ? 7 : 0), kind: 'sun' }));
          if (A.evidence() >= HAT.level) out.push({ id: 'm_hat', x: HAT.x, z: HAT.z, kind: 'hat' });
          if (state.flags.m1_complete) for (const m of S.pins.slice(-3)) out.push({ id: 'm_tmw_' + m.x | 0, x: m.x + 11, z: m.z - 7, kind: 'tomorrow' });
          return out;
        },
        pins: () => S.pins,
        /** call when the map opens: returns how many markers appeared since last time (UI toasts "a marker you did not place") */
        onOpen() { const n = api.map.notYours().filter((m) => !S.altSeen.includes(m.id)); n.forEach((m) => S.altSeen.push(m.id)); return n.length; },
      };
      void alt;
    },
    update(dt, t) {
      accT -= dt; if (accT <= 0) { accT = 0.4; revealAround(state.player.pos[0], state.player.pos[2]); }
      unlockT -= dt;
      if (unlockT <= 0) {
        unlockT = 2; const px = state.player.pos[0], pz = state.player.pos[2]; const far = (x, z) => Math.hypot(x - px, z - pz) > 90;
        for (const c of unlockedCamps()) if (!camps[c.id] && far(c.x, c.z)) buildCamp(c);
        if (!hat && A.evidence() >= HAT.level && far(HAT.x, HAT.z)) buildHat();
        for (const e of EDITED_CHUNKS) if (A.evidence() >= e.minLevel && !chunkObjs.some((o) => o.e.id === e.id) && far(e.x, e.z)) buildChunk(e);
      }
      for (const k in camps) { const o = camps[k]; if (o.ember.visible) o.ember.scale.setScalar(0.9 + 0.12 * Math.sin(t * 5 + o.x)); }
    },
  };
  void MONOLITHS; void SAVE_NOTES;
  return api;
}
