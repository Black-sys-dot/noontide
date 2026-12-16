/**
 * arg module: Three Gnomons chain, Yellow Thread (Y1-Y4, Carcosa tiers 0-2), Other Surveyor, meta layer. Contract TECH 5.
 *
 * PUBLIC API (props on the module, `ctx.modules.get('arg')`):
 *   glyphs  {encode,decode,render...}  (src/arg/glyphs.js)      sundial {ghostShadow(id,hour), monoliths, revealed(id), spot(id), found(id)}
 *   journals {read(id), collect(id), list(), docs}               yellow {readPage(id), collectPage(id), markSign(where), enterGlyph(tok), tier, pages, ...}
 *   radio {tune(on|freq), power(on), status()}                  eye {state, tryPhrase(text)->{ok,phraseOk,reason}}
 *   enterPhrase(text)->bool   enterGlyph({bits,centre,twin})->bool   interaction {current}   evidence()   map {markers(), landmarks(), reveal grid}
 *   titleInfo()  carcosa {tier,intensity,twinSuns,blackStars}  debug {...}
 * Events emitted: arg:clue, arg:solved, arg:journal, yellow:page, yellow:sign, yellow:tier, yellow:performance(start|end), arg:cache, arg:eye, arg:bell,
 *   time:truenoon (only if nobody else did that day), shadow:lost, king:perform, finale:shadow, ui:toast, ui:subtitle.
 * Soft deps (all guarded): world.landmarks/heightAt, ui.openDoc/openPhrase, player.compass.ghost, monsters.byId, audio.bell/radio.
 */
import * as THREE from 'three';
import { setState } from '../core/state.js';
import { writeSave } from '../core/save.js';
import { sunElevation } from '../core/sun.js';
import { inTrueNoon, MONOLITHS, trueNoonDelta } from './puzzles.js';
import * as glyphs from './glyphs.js';
import { ALL_DOCS, PLAY } from './content.js';
import { createSundial } from './sundial.js';
import { createJournals } from './journals.js';
import { createYellow } from './yellow.js';
import { createSurveyor } from './surveyor.js';
import { createEye } from './eye.js';
import { createMeta } from './meta.js';
import { createRadioBridge } from './radio.js';

const LM_IDS = { camp_zero: ['camp_zero'], monolith_a: ['monolith_a'], monolith_b: ['monolith_b'], monolith_c: ['monolith_c'], monolith_y: ['monolith_y'], yellow_sign_stone: ['yellow_sign_stone', 'sign_stone'], windbreak_barrow: ['windbreak_barrow'], tent_ring: ['tent_ring'], hollow_birch: ['hollow_birch'], giant_skull: ['giant_skull'], eye_gate: ['eye_gate', 'eye'] };
const FALLBACK = { camp_zero: [0, 700], monolith_a: [120, 140], monolith_b: [-380, -210], monolith_c: [410, -460], monolith_y: [612, 345], yellow_sign_stone: [603, 331], windbreak_barrow: [-60, 380], tent_ring: [-300, -120], hollow_birch: [-455, -330], giant_skull: [520, -560], eye_gate: [640, -720] };

export default function create(ctx) {
  const { bus, state, EV } = ctx;
  const mod = (n) => ctx.modules?.byName?.get?.(n) || null;
  const root = new THREE.Group(); root.name = 'arg_props';
  const A = { ctx, THREE, bus, EV, state, setState, root, mod, interact: null, props: null };
  A.world = () => mod('world'); A.ui = () => mod('ui'); A.audio = () => mod('audio'); A.player = () => mod('player');
  A.heightAt = (x, z) => { try { const w = A.world(); const h = w?.heightAt?.(x, z); return Number.isFinite(h) ? h : 0; } catch { return 0; } };
  A.day = () => state.time.day | 0; A.hour = () => state.time.hour;
  A.playerXZ = () => [state.player.pos[0], state.player.pos[2]];
  A.toast = (text, ms = 3500) => bus.emit(EV.TOAST, { text, ms });
  A.subtitle = (text, ms = 4000, who = '') => bus.emit(EV.SUBTITLE, { text, ms, who });
  A.save = () => { try { writeSave(); } catch {} };
  // ---- ensure persistent shapes
  const S = state.arg, Y = state.yellow;
  const defArr = (o, k) => { if (!Array.isArray(o[k])) o[k] = []; };
  ['clues', 'solved', 'journals', 'photos', 'caches', 'pins', 'edited', 'radioLog', 'altSeen'].forEach((k) => defArr(S, k));
  for (const k of ['pages', 'read', 'signWhere']) defArr(Y, k);
  if (typeof S.surveyed !== 'string' || S.surveyed.length !== 1600) S.surveyed = '0'.repeat(1600);
  S.notes ??= ''; S.os ??= { doused: [], rebuilt: [], read: [] }; S.riddles ??= { log: [], correct: 0 };
  Y.act2Read |= 0; Y.signsSeen |= 0; Y.tier |= 0; Y.stone ??= false; Y.y4 ??= false; Y.visits |= 0; Y.firstVisit ??= Date.now();
  state.flags ||= {};
  // ---- landmarks
  A.landmark = (id, fb) => {
    try {
      const L = A.world()?.landmarks; const cands = LM_IDS[id] || [id];
      if (L) for (const c of cands) {
        let v = typeof L.get === 'function' ? L.get(c) : Array.isArray(L) ? L.find((q) => q.id === c) : typeof L === 'function' ? L(c) : L[c];
        const p = v?.pos ?? v?.position ?? v; if (p) { const x = p.x ?? p[0], z = p.z ?? p[2] ?? p[1]; if (Number.isFinite(x) && Number.isFinite(z)) return [x, z]; }
      }
    } catch {}
    return FALLBACK[id] || fb || [0, 0];
  };
  // ---- clues
  A.hasClue = (id) => S.clues.includes(id);
  A.addClue = (id, text) => { if (S.clues.includes(id)) return false; S.clues.push(id); bus.emit(EV.ARG_CLUE, { clueId: id }); if (text) A.toast(text); bus.emit(EV.STATE_CHANGE, { path: 'arg.clues', value: S.clues, prev: S.clues }); return true; };
  A.solve = (id) => { if (S.solved.includes(id)) return false; S.solved.push(id); bus.emit(EV.ARG_SOLVED, { puzzleId: id }); A.save(); return true; };
  A.solved = (id) => S.solved.includes(id);
  A.evidence = () => Math.min(12, S.clues.length + (A.day() - 1) * 2 + (A.solved('gnomon_a') ? 1 : 0));
  A.docs = ALL_DOCS;
  // ---- interaction registry (E to interact)
  const items = new Map(); let current = null;
  A.interact = {
    add(def) { items.set(def.id, { radius: 2.2, ...def }); return def.id; }, remove(id) { items.delete(id); }, has: (id) => items.has(id),
    get current() { return current; },
  };
  function pickInteraction() {
    const px = state.player.pos[0], pz = state.player.pos[2]; let best = null, bd = 1e9;
    for (const it of items.values()) {
      const dx = it.x - px, dz = it.z - pz; const d = Math.hypot(dx, dz); if (d > it.radius || d >= bd) continue;
      if (it.visible && !it.visible()) continue; const t = it.prompt ? it.prompt() : 'Examine'; if (!t) continue; bd = d; best = { id: it.id, text: t, key: 'E', def: it };
    }
    current = best;
  }
  // ---- prop manager
  const tracked = [];
  A.props = {
    add(obj, x, z, { y = 0, rot = 0, cull = 420, ground = true } = {}) { obj.position.set(x, (ground ? A.heightAt(x, z) : 0) + y, z); obj.rotation.y = rot; root.add(obj); tracked.push({ obj, x, z, cull }); return obj; },
    spawn(assetId, x, z, { y = 0, rot = 0, scale = 1, cull = 420, tint } = {}) {
      const holder = new THREE.Group(); A.props.add(holder, x, z, { y, rot, cull });
      Promise.resolve(ctx.assets.load(assetId)).then((g) => { if (!g) return; g.scale.multiplyScalar(scale); if (tint) g.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.color?.set(tint); } }); holder.add(g); }).catch(() => {});
      return holder;
    },
    remove(obj) { root.remove(obj); const i = tracked.findIndex((t) => t.obj === obj); if (i >= 0) tracked.splice(i, 1); },
  };
  // ---- day / true-noon / shadow tracking
  let lastHour = state.time.hour, lastDay = A.day(), lastTNDay = -1, shadowGone = false, noonHold = 0;
  bus.on(EV.TRUE_NOON, ({ day } = {}) => { lastTNDay = day ?? A.day(); });
  A.shadowGone = () => !!(state.flags.shadowLost) || shadowGone;
  A.trueNoon = () => inTrueNoon(state.time.hour);
  A.holdNoon = (sec) => { noonHold = sec; };
  function trackTime(dt) {
    const h = state.time.hour;
    if (noonHold > 0) { noonHold -= dt; state.time.hour = 12 + 0.0001; }
    if (h < lastHour - 12) { if (A.day() === lastDay) setState('time.day', lastDay + 1); }
    if (lastHour < 12 && h >= 12 && lastHour > 11 && lastTNDay !== A.day()) { lastTNDay = A.day(); bus.emit(EV.TRUE_NOON, { day: A.day() }); }
    lastHour = state.time.hour; lastDay = A.day();
    const g = inTrueNoon(state.time.hour); if (g !== shadowGone) { shadowGone = g; state.flags.shadowLost = g; bus.emit(EV.SHADOW_LOST ?? 'shadow:lost', { lost: g }); }
  }
  // ---- subsystems
  A.sundial = createSundial(A); A.journals = createJournals(A); A.yellow = createYellow(A); A.surveyor = createSurveyor(A); A.eye = createEye(A); A.radio = createRadioBridge(A); A.meta = createMeta(A);
  A.carcosa = A.yellow.carcosa; ctx.carcosa = A.carcosa;

  const api = {
    name: 'arg', deps: [],
    glyphs, sundial: A.sundial, journals: A.journals, yellow: A.yellow, radio: A.radio, eye: A.eye, surveyor: A.surveyor, carcosa: A.carcosa, A,
    get interaction() { return A.interact; },
    evidence: A.evidence, docs: A.docs, plateUrl: 'arg/plate_0001.png',
    enterPhrase(text) { return A.eye.tryPhrase(text).ok; },
    enterGlyph(tok) { return A.yellow.enterGlyph(tok); },
    get map() { return A.surveyor.map; }, titleInfo: () => A.meta.titleInfo(),
    pins: { add(x, z, label = '') { S.pins.push({ x, z, label, day: A.day() }); if (S.pins.length > 40) S.pins.shift(); bus.emit(EV.STATE_CHANGE, { path: 'arg.pins', value: S.pins, prev: S.pins }); }, remove(i) { S.pins.splice(i, 1); }, list: () => S.pins },
    init() {
      ctx.scene.add(root);
      A.meta.init(); A.sundial.init(); A.journals.init(); A.yellow.init(); A.surveyor.init(); A.eye.init(); A.radio.init();
      bus.on(EV.STATE_CHANGE, ({ path } = {}) => { if (path === 'arg.photos') A.surveyor.onAlbum?.(); });
    },
    update(dt, t) {
      trackTime(dt);
      A.meta.update(dt, t); A.sundial.update(dt, t); A.yellow.update(dt, t); A.surveyor.update(dt, t); A.eye.update(dt, t); A.radio.update(dt, t); A.journals.update(dt, t);
      pickInteraction();
      if (ctx.input.wasPressed('interact') && current && !ctx.paused) { try { current.def.use?.(); } catch (e) { console.error('[arg] interact', e); } }
      // cull props (cheap, 2 Hz)
      cullT -= dt; if (cullT <= 0) { cullT = 0.5; const px = state.player.pos[0], pz = state.player.pos[2]; for (const o of tracked) o.obj.visible = Math.hypot(o.x - px, o.z - pz) < o.cull; }
    },
    debug: {
      giveAll() { for (const id of Object.keys(ALL_DOCS)) if (!ALL_DOCS[id].m2) A.journals.collect(id); for (const id of Object.keys(PLAY)) if (!PLAY[id].m2) A.yellow.collectPage(id); },
      setHour(h) { state.time.hour = h; },
      noon() { state.time.hour = 12; },
      tp(x, z) { const p = A.player(); if (p?.pos) { p.pos.set(x, A.heightAt(x, z) + 0.1, z); } state.player.pos[0] = x; state.player.pos[2] = z; },
      tpMonolith(id) { const m = MONOLITHS[id]; const s = A.sundial.spot(id) || m.pos; this.tp(s[0], s[1]); },
      pointShadowAt(id) { const [a] = A.sundial.window(id); state.time.hour = a + 0.27 + (MONOLITHS[id].trueNoon ? 0 : 0); },
      readPage(id) { return A.yellow.readPage(id, { force: true }); },
      sign(w = 'debug_' + Math.random().toString(36).slice(2, 5)) { A.yellow.markSign(w); const next = Object.keys(PLAY).find((id) => PLAY[id].act === 2 && !PLAY[id].m2 && !Y.read.includes(id)); if (next) A.yellow.readPage(next, { force: true }); return Y.tier; }, // debug: also reads the next Act II page so the Carcosa tier rises
      tier(n) { const need = [0, 1, 3, 6][n | 0] ?? 0; for (const id of Object.keys(PLAY)) { if ((Y.act2Read | 0) >= need) break; if (PLAY[id].act === 2 && !Y.read.includes(id)) A.yellow.readPage(id, { force: true }); } return Y.tier; },
      state: () => ({ arg: S, yellow: Y }),
      reset() { for (const k of ['clues', 'solved', 'journals', 'caches', 'pins', 'edited', 'radioLog']) S[k].length = 0; },
    },
    dispose() { ctx.scene.remove(root); },
  };
  let cullT = 0;
  return api;
}
