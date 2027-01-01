/**
 * The engine that runs the chapters (chapters.js): day 1's story, night, sleep and the free days after it.
 * Owns the day clock, what spawns when, shade, interactions, the survey, tonic drops, checkpoints, saving and the cards. Pure rules: quest-core.js.
 */
import * as THREE from 'three';
import { bus } from '../core/bus.js';
import { EV } from '../core/events.js';
import { MONO, CAMP, SKULL, KING } from '../demo/dressing.js';
import { NOONWIFE } from '../monsters/noonwife.js';
import { SAINT } from '../monsters/hollowSaint.js';
import { KING as KING_CFG } from '../monsters/king.js';
import { CIPHER_F1 } from '../arg/content.js';
import { nextStage, advanceHour, cachePosition, inWindow, ringSolved, pickShadeSpot, WINDOW } from './quest-core.js';
import { CHAPTERS, val, dayRules, SAINT_CAP } from './chapters.js';
import { LANDMARKS, SPOTS, RULES, REWARDS, SURVEY_SEC, surveyPct, perksFor, newRewards } from './survey.js';
import { writeSave, clearSave, freshStats } from './save.js';
import { createCover } from './cover.js';
import { createCampfire, createCache } from './campfire.js';
import { createQuestUi } from './quest-ui.js';
import { createQuestAudio } from './quest-audio.js';
import { createQuestSim } from './quest-sim.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rnd = (a, b) => a + Math.random() * (b - a);
const HOLD_NEED = 36, FREE_HOLD = 28, SIGN_NEED = 30, RIDGE_NEED = 30, SKULL_R = 32, GRAB_GRACE = 2.2;
const RIDGE = { x: 440, z: -591 };                       // the authored viewpoint toward the King's crest
const SAINT_ARC = [0.3, -1.15, 1.25, -0.45, 2.7];        // where the next Saint stands up, as an angle off the view: ahead, sides, rarely behind

const NOTES = {
  journal: { title: 'The first leaf', text: 'Shade is safety. The saints walk where you are lit. The Lady of Noon cannot be killed.' },
  stone: { title: 'The First Gnomon', text: 'TEN / SIXTY. At ten, sixty paces where its shadow points.' },
  fragment: { title: 'Fragment I', text: 'The first word is SHADOW. The sun takes it at noon.' },
};
const PAGES = {
  journal: {
    title: 'Field Book, the first leaf', sub: 'Camp Zero · in another surveyor\'s hand', blocks: [
      { t: 'hand', x: 'The sun here does not burn. It weighs. By noon a man cannot stand upright under it, and then things come out to walk.' },
      { t: 'rule', x: 'Shade is safety. What hunts by daylight will not follow you into it.' },
      { t: 'rule', x: 'The saints walk where you are lit. In shade they are only stone. Break them or outrun them: two shots to the eyes, four to the stone.' },
      { t: 'rule', x: 'The Lady of Noon cannot be killed. A shot only staggers her. Reach the shade and hold it until she tires of waiting.' },
      { t: 'hand', x: 'The first standing stone lies west of this camp; the cairns lead to it. Something is written on its foot. I did not live to read it at the right hour.' },
      { t: 'hand', x: 'Survey what you find (stand close, hold E) and look behind the cairns. J opens your own field book.' },
    ],
  },
  stone: {
    title: 'The First Gnomon', sub: 'Cut into its foot, in the sun-script', blocks: [
      { t: 'glyph', x: 'TEN / SIXTY' },
      { t: 'hand', x: 'Beneath it, in pencil: the Gnomons tell hours, and hours tell places. When the sun says ten, walk where my shadow points.' },
      { t: 'hand', x: 'Sixty paces. Not before. Not after.' },
    ], button: 'Remember it',
  },
};

export function createQuest(o) {
  const { scene, camera, state, Q, C, P, heightAt, getLive, setHour, placed, colliders, paths, hud, fx, snd, S, cfg, ctl } = o;
  const ui = createQuestUi();
  const au = createQuestAudio({ audio: o.audio, bus });
  const testTonic = Q.has('testtonic');
  let cover = null, sim = null;
  const Qs = { active: false, day: 1, stage: 'journal', t: 0, st: 0, hour: CHAPTERS.journal.hour, tonics: 3, reading: null, shade: false, shadeT: 0, hold: 0, sign: 0, ridge: 0, fallback: false, spT: 6, spN: 0, lastGrab: -9, kingT: 0, endT: -1, fadeT: -1, fadeMid: null, shift: 0, noon: {}, nwDone: false, cp: null, stats: freshStats(), base: freshStats(), survey: [], spots: [], notes: [], stocked: new Set(), surveyT: 0, surveyId: null, taught: false, capT: 0,
    jester: false, persist: !Q.has('perf') && !Q.has('fpsdbg') && !Q.has('fpscap') && !Q.has('boss'), log: [] };
  NOONWIFE.standoffSec = 1e9; NOONWIFE.loseSec = 1e9; NOONWIFE.windupSec = 0.8; NOONWIFE.attackCd = 2.2;
  SAINT.windupSec = 0.7; SAINT.minW = -1; KING_CFG.holdByTier[0] = 2.8; // minW: the sun being up is enough (shade and night are handled here)
  const perks = () => perksFor(surveyPct(Qs.survey));
  const applyPerks = () => { const p = perks(); S.perk = p; cfg.tonicHeal = p.heal; };
  const context = () => ({ hour: Qs.hour, st: Qs.st, seen: !!Qs.noon.seen, shade: Qs.shade, sign: Qs.sign, day: Qs.day });

  const dist = (a, b) => Math.hypot(a.x - (b?.x ?? P.x), a.z - (b?.z ?? P.z));
  const blocked = (x, z, pad = 0.45) => (colliders || []).some((c) => Math.hypot(x - c.x, z - c.z) < c.r + pad);
  const pathDist = (x, z) => { let best = 1e9; for (const pl of paths || []) for (let i = 1; i < pl.length; i++) { const [ax, az] = pl[i - 1], [bx, bz] = pl[i], dx = bx - ax, dz = bz - az, u = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)); best = Math.min(best, Math.hypot(x - ax - dx * u, z - az - dz * u)); } return best; };
  const CACHE = cachePosition(MONO, 10, 60, (x, z) => blocked(x, z, 4) || pathDist(x, z) < 3.5);
  const at = (n) => placed?.get(n);
  const BOOK = at('book') || { x: CAMP.x - 3, z: CAMP.z + 3 };
  const SIGN = at('sign') || { x: 424, z: -512 };
  const TENT = at('tent') || { x: CAMP.x, z: CAMP.z };
  const radiusAt = (p) => (colliders || []).find((k) => Math.hypot(k.x - p.x, k.z - p.z) < 1)?.r || 0;
  const tentReach = Math.max(4.5, radiusAt(TENT) + 2.5);
  const marks = LANDMARKS.map((l) => ({ ...l, at: (l.point ? [l.point] : l.props.map((n) => at(n)).filter(Boolean)).map((p) => ({ x: p.x, z: p.z, reach: Math.max(l.reach, radiusAt(p) + 3) })) }));
  const monoR = () => { const c = (colliders || []).find((k) => Math.hypot(k.x - MONO.x, k.z - MONO.z) < 1); return (c?.r || 4) + 4.5; };
  let skullSpot = null;
  const shadedAt = (x, z, h = state.time.hour) => (cover ? cover.shaded(x, z, h) : false);
  // the skull's own shade if it has a standing patch of useful size, else the ribs behind it
  function findSkullShade() { // a spot with bone against the player's face hides the fight: keep 1.3 m of air around the eyes
    const crowded = (x, z) => { if (blocked(x, z)) return true; const o2 = { x, y: heightAt(x, z) + 1.65, z }; for (let a = 0; a < 8; a++) if (cover.raycast(o2, { x: Math.cos(a * Math.PI / 4), y: 0, z: Math.sin(a * Math.PI / 4) }, 1.3)) return true; return false; };
    const f = (r) => pickShadeSpot(SKULL, (x, z) => shadedAt(x, z, 12), crowded, r, 0.75), near = f(14); skullSpot = near && near.cells >= 8 ? near : f(24); console.warn(`[quest] skull shade: near=${near ? `${near.cells} cells at ${Math.hypot(near.x - SKULL.x, near.z - SKULL.z).toFixed(1)} m` : 'none'}; using ${skullSpot ? `(${skullSpot.x.toFixed(1)},${skullSpot.z.toFixed(1)})` : 'none'}`); return skullSpot; }
  function ensureCover() {
    if (cover) return cover;
    const t0 = performance.now(); cover = createCover(placed, heightAt, o.occluders); Qs.coverMs = performance.now() - t0; findSkullShade(); Qs.coverAllMs = performance.now() - t0;
    console.info(`[quest] cover ${cover.items.length} props, ${cover.tris} tris, ${cover.solids.length} occluders, ${(performance.now() - t0).toFixed(0)} ms; skull shade ${skullSpot ? `(${skullSpot.x.toFixed(0)},${skullSpot.z.toFixed(0)}) ${skullSpot.cells} m2` : 'NONE'}; cache (${CACHE.x.toFixed(1)},${CACHE.z.toFixed(1)})`);
    return cover;
  }
  // monsters see the same shade the player does (demo props are not in the world module's colliders)
  let envPatched = null;
  function patchEnv() {
    const env = getLive()?.mod?.svc?.env; if (!env || envPatched === env) return; envPatched = env; const orig = env.exposureAt.bind(env), hurt = env.hurtPlayer.bind(env);
    env.exposureAt = (x, z) => {
      if (!Qs.active) return orig(x, z);
      if (Math.abs(x - P.x) + Math.abs(z - P.z) < 0.6) return Qs.shade ? 0 : 1; // the quest decides the player's shade: it is what the HUD shows
      return shadedAt(x, z) ? 0 : orig(x, z);
    };
    env.hurtPlayer = (n, src, opts) => { // a ring of Saints must not take the whole bar in one breath
      if (Qs.active && src === 'hollow_saint') { if (Qs.shade || Qs.t - Qs.lastGrab < GRAB_GRACE) return; Qs.lastGrab = Qs.t; n = Math.round(cfg.saintDamage * api.enemyDamage); }
      else if (Qs.active && src === 'noonwife') n = Math.round(n * api.enemyDamage);
      hurt(n, src, opts);
    };
  }

  // ---------------------------------------------------------------- small world objects (reused GLBs + sprites)
  const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,250,220,1)'); r.addColorStop(0.25, 'rgba(255,205,90,.85)'); r.addColorStop(1, 'rgba(255,170,30,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const mkGlow = (s) => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); m.scale.setScalar(s); m.visible = false; scene.add(m); return m; };
  const glint = mkGlow(0.6), drops = [], props = [];
  function cloneProp(name, x, z, scale = 1) {
    const src = at(name); if (!src) return null; const m = src.root.clone(); m.position.set(x, heightAt(x, z) + (src.root.position.y - (src.lift || 0) - heightAt(src.x, src.z)) * scale, z); m.scale.multiplyScalar(scale); scene.add(m); props.push(m); return m;
  }
  const clearProps = () => { for (const m of props.splice(0)) scene.remove(m); for (const d of drops.splice(0)) scene.remove(d.s); };
  function drop(pos) { const s = mkGlow(0.55); s.visible = true; s.position.set(pos.x, heightAt(pos.x, pos.z) + 0.5, pos.z); drops.push({ s, t: 0 }); }

  // the lantern-lit camp: one warm light by the fire ring (always in the scene so nothing recompiles) and a few embers
  const fire = (() => { const a = at('seat0'), b = at('seat1'); return a && b ? { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 } : { x: CAMP.x, z: CAMP.z + 4.6 }; })();
  const lamp = new THREE.PointLight(0xffa552, 0, 30, 1.5); lamp.position.set(fire.x, heightAt(fire.x, fire.z) + 1.3, fire.z); scene.add(lamp);
  const campfire = createCampfire(scene, fire.x, heightAt(fire.x, fire.z), fire.z);
  const halo = mkGlow(1.5); halo.position.set(fire.x, heightAt(fire.x, fire.z) + 0.4, fire.z);
  const bookLamp = mkGlow(0.34); { const b = at('book')?.box; bookLamp.position.set(BOOK.x - 0.31, (b ? b.max.y : heightAt(BOOK.x, BOOK.z) + 0.6) + 0.04, BOOK.z); }
  function setLamp(k, t = 0) {
    lamp.intensity = 20 * k * (1 + 0.07 * Math.sin(t * 11) + 0.05 * Math.sin(t * 23));
    campfire.update(k, t); halo.visible = k > 0.02; halo.material.opacity = 0.1 * k * (1 + 0.2 * Math.sin(t * 13));
    bookLamp.visible = k > 0.02; bookLamp.material.opacity = 0.65 * k;
  }

  // hidden supplies: the field-book satchel tucked behind cairns, boulders and birches
  const spots = SPOTS.map((s) => { const a = s.point ? { x: s.point[0], z: s.point[1] } : at(s.at); if (!a) return null; const [ox, oz] = s.off || [0, 0], l = Math.hypot(ox, oz) || 1; let x = a.x + ox, z = a.z + oz; for (let i = 0; i < 8 && blocked(x, z, 0.25); i++) { x += (ox / l) * 0.35; z += (oz / l) * 0.35; } return { ...s, x, z, mesh: null }; }).filter(Boolean);
  const stocked = (s) => !Qs.spots.includes(s.id) || Qs.stocked.has(s.id);
  function dressSpots() { for (const s of spots) { if (s.mesh) { scene.remove(s.mesh); s.mesh = null; } if (stocked(s)) { s.mesh = createCache(s.rule % 3); s.mesh.position.set(s.x, heightAt(s.x, s.z), s.z); s.mesh.rotation.y = s.rule * 1.3; scene.add(s.mesh); } } }

  // ---------------------------------------------------------------- stage machine, checkpoints, saving
  const log = (m) => { Qs.log.push(m); console.warn('[quest] ' + m); };
  function persist() {
    if (!Qs.persist || !Qs.cp) return;
    writeSave({ ...Qs.cp, jester: Qs.jester, jesterAt: Qs.jesterAt, day: Qs.day, survey: Qs.survey, spots: Qs.spots, notes: Qs.notes, stats: Qs.stats, base: Qs.base, playSec: Math.round(Qs.t) });
  }
  const checkpoint = (stage = Qs.stage, hour = Qs.hour) => { Qs.cp = { stage, hour, at: [P.x, P.z, C.yaw], tonics: Qs.tonics, vigour: Math.max(1, Math.round(Math.min(cfg.hp, state.player.hp))), nwDone: Qs.nwDone }; persist(); };
  /** Progress made (survey, a cache): free days and nights move the checkpoint here; the story keeps its own and only stores the progress. */
  const checkpointHere = () => { if (Qs.stage === 'free' || Qs.stage === 'night') checkpoint(); else persist(); };
  const note = (id) => { if (!Qs.notes.includes(id)) Qs.notes.push(id); };
  function despawnAll(kinds, why) { const L = getLive(); for (const m of L?.cast || []) if (!m.removing && kinds.includes(m.kind)) L.mod.despawn(m, why); }
  function enter(stage) {
    const c = CHAPTERS[stage];
    Qs.stage = stage; Qs.st = 0; Qs.filled = false; Qs.spT = c.spawnDelay ?? 5; Qs.hold = 0; Qs.sign = 0; Qs.ridge = 0; Qs.kingT = 0; Qs.noon = { bells: false, warned: false, ready: false, gap: 0, seen: false };
    SAINT.lurch = Qs.day > 1 ? dayRules(Qs.day).lurch : 3.4;
    if (c.stinger) au.stinger(c.stinger);
    if (c.say) hud.toast(c.say, 5);
    if (stage === 'sign') au.silence(null);
    if (stage === 'free') hud.toast(`Day ${Qs.day}. Survey what you can before dusk.`, 5);
    if (stage === 'dusk') { despawnAll(['hollow_saint', 'noonwife'], 'dusk'); const L = getLive(); if (L) L.king = L.spawn('king_in_yellow', KING.x, KING.z, { mode: 'stage', ttl: 1e9 }, false); /* 'glimpse' times out once the sun is weak */ }
    if (stage === 'night') { au.silence(null); despawnAll(['hollow_saint', 'noonwife', 'king_in_yellow'], 'night'); ctl.enemies()?.reset(); }
    checkpoint();
  }
  function emit(event) {
    const from = Qs.stage, to = nextStage(from, event); if (to === from) return false;
    log(`${from} -> ${to} (${event}) day=${Qs.day} t=${Qs.t.toFixed(0)}s hour=${Qs.hour.toFixed(2)} hp=${Math.round(Math.min(state.player.hp, cfg.hp))} tonics=${Qs.tonics} kills=${Qs.stats.kills}`);
    if (to === 'end') { Qs.stage = 'end'; finishStory(); } else if (to === 'summary') { Qs.stage = 'summary'; finishDay(); } else enter(to);
    return true;
  }
  const playTime = () => `${Math.floor(Qs.t / 60)} min ${String(Math.floor(Qs.t % 60)).padStart(2, '0')} s`;
  const card = (lab, title, body) => `<div class="card" style="transform:translateX(max(0px,min(25vw,calc(50vw - 370px))))"><div class="lab">${lab}</div><h1>${title}</h1><hr>${body}<button id="fpsStay">Stay the night</button><button id="fpsQuit2">Title screen</button></div>`;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  function finishStory() {
    const s = Qs.stats, li = [];
    li.push(s.byShadow ? 'You read the hour from the stone and found the cache by its shadow.' : 'The hour passed you by; you found the cache by the cairn left for you.');
    li.push(s.noonStruck ? `The Lady of Noon reached you ${s.noonStruck === 1 ? 'once' : s.noonStruck + ' times'} before the shade took you in.` : 'The Lady of Noon never laid her blade on you.');
    li.push(s.kills ? `${plural(s.kills, 'Saint')} broken${s.heads ? `, ${s.heads} through the eyes` : ''}.` : 'You broke no Saint. You simply walked in shade.');
    li.push(s.deaths ? `The sun took you ${s.deaths === 1 ? 'once' : s.deaths + ' times'} on the way.` : 'You did not fall once.');
    // hold the dusk view: turn to the King and set the card to one side of him
    { const dx = KING.x - P.x, dz = KING.z - P.z; C.yaw = Math.atan2(-dx, -dz); C.pitch = Math.atan2(heightAt(KING.x, KING.z) + 2 - (P.y + 1.62), Math.hypot(dx, dz)); P.bodyYaw = P.prevBodyYaw = C.yaw; ui.fade(0); ui.reset(); }
    checkpoint('night', CHAPTERS.night.hour); // Continue from here lands in the night
    ctl.end(card('Field book &middot; Entry the first', 'Dusk', `${li.map((l) => `<p style="font-size:21px">${l}</p>`).join('')}<p style="font-size:18px">${plural(s.tonics, 'tonic')} drunk &middot; ${playTime()} &middot; ${surveyPct(Qs.survey)}% surveyed</p><hr><p style="font-size:22px">On the ridge stood a king who was not there this morning.<br>The first word is <b style="letter-spacing:.2em">SHADOW</b>.</p>`));
  }
  function finishDay() {
    const s = Qs.stats, b = Qs.base, d = (k) => s[k] - b[k], li = [];
    li.push(d('noonStruck') ? `The Lady of Noon reached you ${d('noonStruck') === 1 ? 'once' : d('noonStruck') + ' times'}.` : 'The Lady of Noon never reached you.');
    li.push(`${plural(d('kills'), 'Saint')} and ${plural(d('small'), 'lesser thing')} broken.`);
    li.push(d('deaths') ? `The sun took you ${d('deaths') === 1 ? 'once' : d('deaths') + ' times'}.` : 'You did not fall.');
    li.push(`${surveyPct(Qs.survey)}% surveyed, ${Qs.spots.length} of ${SPOTS.length} caches found.`);
    ui.reset(); checkpoint('night', CHAPTERS.night.hour);
    ctl.end(card('Field book &middot; Evening', `Day ${Qs.day}`, `${li.map((l) => `<p style="font-size:21px">${l}</p>`).join('')}<hr><p style="font-size:20px">Tomorrow the light will weigh a little more.</p>`));
  }
  /** "Stay the night" on either card. */
  function stay() { if (Qs.stage !== 'end' && Qs.stage !== 'summary') return; ctl.uncard(); Qs.hour = CHAPTERS.night.hour; setHour(Qs.hour); emit('stay'); ctl.resume(); ctl.lock(); }
  /** Sleeping: fade to black, then dawn of the next day. */
  function sleep() { if (Qs.stage !== 'night' || Qs.fadeT >= 0) return; au.stinger('page'); Qs.fadeT = 0; Qs.fadeMid = wake; }
  function wake() {
    Qs.day++; Qs.base = { ...Qs.stats }; Qs.nwDone = false; Qs.stocked = new Set(Qs.spots); dressSpots();
    Qs.tonics = perks().tonicMax; state.player.hp = cfg.hp; hud.snapHp?.(cfg.hp); Qs.hour = CHAPTERS.free.hour; setHour(Qs.hour);
    const p = spawnPoint(); place(p.x, p.z, MONO, -0.05); emit('slept');
  }

  // ---------------------------------------------------------------- reading
  function openPage(kind, onClose, page) {
    Qs.reading = { kind, onClose }; ctl.pause(true); ui.prompt(''); au.stinger('page');
    if (kind === 'cipher') drawCipher(); else if (kind === 'book') ui.book(bookData(), close); else ui.page(page || PAGES[kind], close);
    ui.el.style.display = 'none';
  }
  function bookData() {
    const goal = CHAPTERS[Qs.stage].goal(helpers())[0];
    return { day: Qs.day, clock: clockStr(Qs.hour), pct: surveyPct(Qs.survey), caches: Qs.spots.length, cacheTotal: SPOTS.length,
      goals: [goal, `Survey the landmarks: ${Qs.survey.length} of ${marks.length}`, `Find the hidden caches behind cairns, boulders and birches: ${Qs.spots.length} of ${SPOTS.length}`].filter(Boolean),
      survey: marks.map((l) => ({ name: l.name, done: Qs.survey.includes(l.id) })), rewards: REWARDS.map((r) => ({ ...r, have: surveyPct(Qs.survey) >= r.at })),
      notes: Qs.notes.map((n) => NOTES[n]), rules: RULES.map((r, i) => (spots.some((s) => s.rule === i + 1 && Qs.spots.includes(s.id)) ? r : null)),
      learned: ['The saints walk where you are lit. In shade they are stone; in sun, shoot them or outrun them.', 'The Lady of Noon cannot be killed. Hold the shade until she leaves.', 'Night is safe. Sleep in the tent to reach the next dawn.'] };
  }
  const openBook = () => { if (Qs.active && !Qs.reading && !S.paused && !S.dead && !S.ended) openPage('book'); };
  const drawCipher = () => ui.cipher(CIPHER_F1, Qs.shift, rotate, close);
  function rotate(d) { if (Qs.reading?.kind !== 'cipher') return; const was = ringSolved(Qs.shift); Qs.shift += d; drawCipher(); if (!was && ringSolved(Qs.shift)) au.stinger('solve'); else snd.hammer(); }
  function close() {
    const r = Qs.reading; if (!r) return; Qs.reading = null; ui.closePage(); ui.el.style.display = ''; ctl.resume(); r.onClose?.();
  }
  function key(code) { // while a page is open
    if (!Qs.reading) return false;
    if (code === 'KeyE' || code === 'Escape' || (code === 'KeyJ' && Qs.reading.kind === 'book') || (code === 'Enter' && Qs.reading.kind !== 'cipher')) close();
    else if (Qs.reading.kind === 'cipher' && (code === 'KeyA' || code === 'ArrowLeft')) rotate(-1);
    else if (Qs.reading.kind === 'cipher' && (code === 'KeyD' || code === 'ArrowRight')) rotate(1);
    return true;
  }
  addEventListener('keydown', (e) => { if (!Qs.reading) return; e.stopImmediatePropagation(); e.preventDefault(); if (e.repeat) return; if (e.code === 'KeyE') eUsed = true; key(e.code); if (!Qs.reading) ctl.lock(); }, true);
  // E held down: surveying
  let eHeld = false, eUsed = false;
  addEventListener('keydown', (e) => { if (e.code === 'KeyE') eHeld = true; else if (e.code === 'KeyJ' && !e.repeat) openBook(); });
  addEventListener('keyup', (e) => { if (e.code === 'KeyE') eHeld = eUsed = false; });
  addEventListener('blur', () => { eHeld = eUsed = false; });
  const holdE = (on) => { eHeld = on; eUsed = false; }; // the scripted playthrough

  const landmarkHere = () => marks.find((l) => !Qs.survey.includes(l.id) && l.at.some((p) => dist(p) < p.reach));
  const spotHere = () => spots.find((s) => stocked(s) && dist(s) < 1.9);
  function nextSurvey() { let best = null, bd = 1e9; for (const l of marks) if (!Qs.survey.includes(l.id)) for (const p of l.at) { const d = dist(p); if (d < bd) { bd = d; best = { x: p.x, z: p.z, name: l.name }; } } return best; }
  function survey(l) {
    const before = surveyPct(Qs.survey); Qs.survey.push(l.id); const pct = surveyPct(Qs.survey), got = newRewards(before, pct), max0 = perksFor(before).tonicMax;
    applyPerks(); Qs.tonics += perks().tonicMax - max0; au.stinger(got.length ? 'solve' : 'clue');
    hud.toast(got.length ? `${l.name} surveyed, ${pct}%. ${got.map((r) => `${r.name}: ${r.text}`).join(' ')}` : `${l.name} surveyed. ${pct}% of the map.`, got.length ? 6 : 3.5);
    log(`surveyed ${l.id} ${pct}%${got.length ? ' reward ' + got.map((r) => r.name).join(',') : ''}`); checkpointHere();
  }
  function search(s) {
    const first = !Qs.spots.includes(s.id); if (first) Qs.spots.push(s.id); Qs.stocked.delete(s.id); if (s.mesh) { scene.remove(s.mesh); s.mesh = null; }
    const room = Qs.tonics < perks().tonicMax; if (room) { Qs.tonics++; snd.tonic(); }
    log(`cache ${s.id} rule ${s.rule}${room ? ' + tonic' : ''}`); checkpointHere();
    if (first) openPage('rule', null, { title: `Rule ${s.rule}`, sub: `Rules of the Light · a torn page, ${Qs.spots.length} of ${SPOTS.length} found`, blocks: [{ t: 'rule', x: RULES[s.rule - 1] }, ...(room ? [{ t: 'hand', x: 'Wrapped with it, a tonic. It goes in the satchel.' }] : [])] });
    else hud.toast(room ? 'Someone has left a tonic here again.' : 'A tonic, but the satchel is full.', 2.5);
  }

  /** What E would do right now: [prompt, action] or [prompt, null, landmark] for a hold, or null. */
  function interaction() {
    if (!Qs.active || Qs.fadeT >= 0) return null;
    const st = Qs.stage;
    const read = () => openPage('journal', () => { note('journal'); if (Qs.stage === 'journal') { bus.emit(EV.JOURNAL_READ, { id: 'j1' }); emit('journal_read'); } });
    const carving = () => openPage('stone', () => { note('stone'); emit('inscription_read'); });
    if (st === 'journal') return dist(BOOK) < 2.8 ? ['Read the field book', read] : null;
    if (st === 'gnomon' && dist(MONO) < monoR()) return ['Read the carving', carving];
    if (st === 'cache' && dist(CACHE) < 4.5 && (Qs.fallback || inWindow(Qs.hour))) return ['Dig where the shadow points', () => {
      Qs.stats.byShadow = !Qs.fallback; cloneProp('book', CACHE.x, CACHE.z, 0.9); fx.puff(new THREE.Vector3(CACHE.x, heightAt(CACHE.x, CACHE.z) + 0.2, CACHE.z), 0xb89a68, 0.8, 1.6, new THREE.Vector3(0, 0.7, 0), 3.4, 0.6); snd.hit('stone'); emit('cache_dug'); openPage('cipher', decoded);
    }];
    if (st === 'cipher' && dist(CACHE) < 4.5) return ['Turn the cipher ring', () => openPage('cipher', decoded)];
    if (st === 'night' && dist(TENT) < tentReach) return ['Sleep until dawn', sleep];
    const s = spotHere(); if (s) return ['Search what is hidden here', () => search(s)];
    const l = landmarkHere(); if (l) return [`Hold to survey: ${l.name}`, null, l];
    if (dist(BOOK) < 2.8) return ['Read the field book', read];
    if (dist(MONO) < monoR()) return ['Read the carving', carving];
    return null;
  }
  const decoded = () => { if (ringSolved(Qs.shift)) { note('fragment'); emit('decoded'); } };
  function interact() { if (Qs.reading) { close(); return true; } if (S.paused || S.dead || S.ended) return false; const it = interaction(); if (!it?.[1]) return false; eUsed = true; it[1](); return true; }

  // ---------------------------------------------------------------- spawning
  const saints = () => (getLive()?.cast || []).filter((m) => m.kind === 'hollow_saint' && !m.removing && !m.dead);
  const saintTarget = () => Math.min(SAINT_CAP, val(CHAPTERS[Qs.stage].saints, context()));
  /** A Saint stands up out of the wheat, in the sun, ahead or to the side far more often than behind. */
  function spawnSaint() {
    const L = getLive(); if (!L) return null;
    const n = Qs.spN++, first = Qs.stage === 'gnomon' && n < 2; // the first two stand on the way to the Gnomon
    for (let i = 0; i < 12; i++) {
      let base = C.yaw, rel = SAINT_ARC[(n + i) % SAINT_ARC.length] + rnd(-0.22, 0.22), r = Math.abs(rel) < 0.8 ? rnd(34, 48) : rnd(28, 40);
      if (first) { base = Math.atan2(-(MONO.x - P.x), -(MONO.z - P.z)); rel = (n ? -1 : 1) * rnd(0.3, 0.6) + i * 0.11 * (n ? -1 : 1); r = rnd(27, 36); }
      const x = P.x - Math.sin(base + rel) * r, z = P.z - Math.cos(base + rel) * r;
      if (blocked(x, z, 1.2) || Math.hypot(x - CAMP.x, z - CAMP.z) < 16 || (i < 8 && shadedAt(x, z))) continue;
      const m = L.spawn('hollow_saint', x, z, { state: 'approach', persistent: true, yaw: Math.atan2(P.x - x, P.z - z) }, false);
      m.rise = 0; const y = heightAt(x, z); for (let k = 0; k < 5; k++) fx.puff(_p.set(x + rnd(-0.6, 0.6), y + rnd(0.1, 0.8), z + rnd(-0.6, 0.6)), 0xc9b88e, rnd(0.6, 1.1), rnd(1.2, 2), _v.set(rnd(-0.5, 0.5), rnd(0.5, 1.2), rnd(-0.5, 0.5)), 2.8, 0.5);
      return m;
    }
    return null;
  }
  function spawnNoonwife() {
    const L = getLive(); if (!L) return;
    const r = 46; let a;
    if (Qs.stage === 'free') { const rel = (Math.random() < 0.5 ? -1 : 1) * rnd(0.25, 0.9); a = Math.atan2(-Math.sin(C.yaw + rel), -Math.cos(C.yaw + rel)); }
    else { const dx = P.x - SKULL.x, dz = P.z - SKULL.z, base = Math.hypot(dx, dz) > 4 ? Math.atan2(dx, dz) : C.yaw + Math.PI; a = base + rnd(-0.5, 0.5); }
    L.noonwife = L.spawn('noonwife', P.x + Math.sin(a) * r, P.z + Math.cos(a) * r, { state: 'hunt', omenDur: 0, persistent: true }, false);
    Qs.noon.seen = true; au.stinger('sign'); hud.toast('She is walking the wheat. Reach the shade and hold it.', 4.5);
  }
  const noonOmens = (dt) => {
    const n = Qs.noon;
    if (!n.bells && Qs.hour >= 10.95) { n.bells = true; au.noonBells(); hud.toast('The birds have stopped. A bell is counting to twelve.', 4.5); }
    au.silence(ss(10.9, 11.45, Qs.hour));
  };
  let shadowT = 0;
  function director(dt) {
    const L = getLive(); if (!L) return;
    const alive = saints(); for (const m of alive) if (m.dist > 110) L.mod.despawn(m, 'streamed');
    for (const m of alive) if (m.rise < 1 && m.group) { m.rise = Math.min(1, m.rise + dt / 1.3); m.group.position.y = m.pos.y - (1 - ss(0, 1, m.rise)) * 2.4; }
    if ((shadowT -= dt) <= 0) { shadowT = 0.5; // only the three nearest Saints throw shadows
      alive.sort((a, b) => a.dist - b.dist).forEach((m, i) => { const on = i < 3 && m.dist < 45; if (m.shadowOn !== on && m.group) { m.shadowOn = on; m.group.traverse((o) => { if (o.isMesh) o.castShadow = on; }); } }); }
    if (ctl.boss?.()?.engaged) { for (const m of alive) L.mod.despawn(m, 'jester'); Qs.spT = Math.max(Qs.spT, 6); return; } // the jester has the field to himself
    const want = saintTarget();
    // the field fills quickly once, then a broken Saint is only replaced after a breather
    if (alive.length >= want) Qs.filled = true;
    if ((Qs.spT -= dt) <= 0 && alive.length < want) { Qs.spT = Qs.filled ? rnd(9, 13) : 1.8; spawnSaint(); }
    const nw = L.noonwife && !L.noonwife.removing ? L.noonwife : null;
    if (nw && nw.state === 'standoff' && nw.dist > 9) { nw.step?.(P.x, P.z, 2.6, dt); nw.sync?.(); } // she comes to the edge of the shade and waits there
    if (Qs.stage === 'noon') {
      const n = Qs.noon; noonOmens(dt);
      if (!nw && Qs.hour >= 11.4 && (n.seen ? (n.gap += dt) > 9 : dist(SKULL) < 60 || Qs.st > 60)) { n.gap = 0; spawnNoonwife(); }
      if (nw && nw.state !== 'leaving') {
        const safe = Qs.shade && dist(SKULL) < SKULL_R;
        Qs.hold = clamp(Qs.hold + (safe ? dt : -0.4 * dt), 0, HOLD_NEED);
        if (!safe) Qs.stats.noonOut += dt;
        if (Qs.hold >= HOLD_NEED) { nw.leave?.('shade'); emit('noon_survived'); }
      }
    } else if (Qs.stage === 'free') {
      const n = Qs.noon;
      if (!Qs.nwDone) {
        if (!n.warned && Qs.hour >= 10.6) { n.warned = true; hud.toast('The birds are going quiet. Noon is near.', 4); }
        if (!n.ready && Qs.hour >= 10.8) { n.ready = true; checkpoint(); }
        if (Qs.hour >= 10.6) noonOmens(dt);
        if (!nw && Qs.hour >= 11.4 && Qs.hour < 12.9 && (!n.seen || (n.gap += dt) > 9)) { n.gap = 0; spawnNoonwife(); }
        if (nw && nw.state !== 'leaving') { Qs.hold = clamp(Qs.hold + (Qs.shade ? dt : -0.4 * dt), 0, FREE_HOLD); if (!Qs.shade) Qs.stats.noonOut += dt; }
        if (Qs.hold >= FREE_HOLD || Qs.hour >= 13) { nw?.leave?.('shade'); Qs.nwDone = true; n.seen = false; au.silence(null); hud.toast('She is gone. The birds come back.', 4); log(`noon passed (day ${Qs.day}) hour=${Qs.hour.toFixed(2)}`); checkpoint(); }
      }
      if (Qs.hour >= 18.7) emit('day_over');
    } else if (nw && Qs.stage !== 'end') L.mod.despawn(nw, 'noon-over');
    if (Qs.stage === 'sign') {
      if (dist(SIGN) < 5) Qs.sign = Math.min(1, Qs.sign + dt / SIGN_NEED);
      if (Qs.sign >= 1) emit('reading_done');
    }
    if (Qs.stage === 'ridge' && dist(RIDGE) < 9 && Qs.fadeT < 0) {
      if (!Qs.ridge) { const room = Qs.tonics < perks().tonicMax; if (room) Qs.tonics++; hud.toast(room ? 'A tonic is wedged in the rocks. Hold this ground until the light goes long.' : 'Hold this ground until the light goes long.', 4.5); au.stinger('sign'); }
      Qs.ridge = Math.min(1, Qs.ridge + dt / RIDGE_NEED);
      if (Qs.ridge >= 1) { Qs.fadeT = 0; Qs.fadeMid = () => { Qs.hour = CHAPTERS.dusk.hour; setHour(Qs.hour); emit('ridge_reached'); }; }
    }
    if (Qs.stage === 'dusk') {
      const k = L.king; let seen = false;
      if (k && Qs.st > 1.5) { const dx = k.pos.x - camera.position.x, dy = k.pos.y + 2.4 - camera.position.y, dz = k.pos.z - camera.position.z; camera.getWorldDirection(_v); seen = (dx * _v.x + dy * _v.y + dz * _v.z) / Math.hypot(dx, dy, dz) > Math.cos(14 * Math.PI / 180); }
      if (Qs.endT < 0) { if (seen) Qs.kingT += dt; if (Qs.kingT > 0.4 && !Qs.sawKing) { Qs.sawKing = true; au.king(); hud.toast('He was not there this morning.', 3.5); } if (Qs.sawKing) Qs.kingT += dt; if (Qs.kingT > 5 || Qs.st > 30) Qs.endT = 0; }
      else { Qs.endT += dt; if (Qs.endT > 0.8) emit('king_seen'); }
    }
  }
  const _v = new THREE.Vector3(), _p = new THREE.Vector3();

  // ---------------------------------------------------------------- per frame
  const surfaceAt = (x, z) => (Math.hypot(x - SKULL.x, z - SKULL.z) < 40 || Math.hypot(x - KING.x, z - KING.z) < 24 ? 'chalk' : pathDist(x, z) < 1.6 ? 'dust' : 'wheat');
  const bearing = (p) => Math.atan2((p.x - P.x) * Math.cos(C.yaw) - (p.z - P.z) * Math.sin(C.yaw), -(p.x - P.x) * Math.sin(C.yaw) - (p.z - P.z) * Math.cos(C.yaw));
  const clockStr = (h) => { const m = Math.floor(h * 60); return String((m / 60) | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  function helpers() {
    return { at: { BOOK, MONO, CACHE, SIGN, RIDGE, KING, SKULL, SKULL_R, skullSpot: skullSpot || SKULL, TENT, tentReach },
      dist, bearing, m: (p) => `${Math.round(dist(p))} m`, hour: Qs.hour, clock: clockStr(Qs.hour), shade: Qs.shade, fallback: Qs.fallback, seen: !!Qs.noon.seen, nwDone: Qs.nwDone, next: nextSurvey(), surveyPct: surveyPct(Qs.survey) };
  }
  function update(dt) {
    if (!Qs.active || S.paused || S.dead || S.ended) return;
    ensureCover(); patchEnv(); Qs.t += dt; Qs.st += dt;
    Qs.hour = advanceHour(Qs.stage, Qs.hour, dt); setHour(Qs.hour);
    if ((Qs.shadeT -= dt) <= 0) { Qs.shadeT = 0.2; Qs.shade = shadedAt(P.x, P.z, Qs.hour); }
    if (Qs.stage === 'cache' && !Qs.fallback && (Qs.hour > WINDOW[1] || Qs.st > 170)) { Qs.fallback = true; cloneProp('cairn0', CACHE.x + 1.4, CACHE.z + 0.4, 0.6); au.stinger('clue'); hud.toast('Someone has stacked a small cairn along the shadow line.', 5); }
    if (Qs.stage === 'cache' && !Qs.fallback && inWindow(Qs.hour) && dist(CACHE) < 10 && !Qs.turned) { Qs.turned = true; hud.toast('The ground near here has been turned.', 3); }
    director(dt);
    // a fade used to jump the clock: run the mid action at full black, then fade back
    if (Qs.fadeT >= 0) { const was = Qs.fadeT; Qs.fadeT += dt; if (was < 1 && Qs.fadeT >= 1) { const f = Qs.fadeMid; Qs.fadeMid = null; f?.(); } ui.fade(Qs.fadeT < 1 ? ss(0, 1, Qs.fadeT) : 1 - ss(1.2, 2.4, Qs.fadeT)); if (Qs.fadeT > 2.4) Qs.fadeT = -1; }
    if (S.ended) return;
    // second wind: left alone long enough, the worst of a bad fight mends itself
    if (S.noHurt > 5 && state.player.hp < 60) state.player.hp = Math.min(60, state.player.hp + 3 * dt);
    // camp refills the tonic
    const max = perks().tonicMax;
    if (!testTonic && Qs.tonics < max && dist(CAMP) < 8) { Qs.tonics = max; hud.toast('Tonic refilled at camp.', 2.5); snd.tonic(); }
    for (let i = drops.length - 1; i >= 0; i--) { const d = drops[i]; d.t += dt; d.s.position.y = heightAt(d.s.position.x, d.s.position.z) + 0.5 + Math.sin(d.t * 3) * 0.08;
      if (Math.hypot(d.s.position.x - P.x, d.s.position.z - P.z) < 2 && Qs.tonics < max) { Qs.tonics++; snd.tonic(); hud.toast('A tonic, out of the broken stone.', 2); scene.remove(d.s); drops.splice(i, 1); } else if (d.t > 60) { scene.remove(d.s); drops.splice(i, 1); } }
    const sunny = (state.sun.weight ?? 0) > 0.05 && Qs.stage !== 'night';
    if (!Qs.taught && Qs.shade && sunny && Qs.stage !== 'journal' && saints().some((m) => m.dist < 40)) { Qs.taught = true; hud.toast('In the shade the saints stand still. They walk where you are lit.', 5); }
    // HUD
    const [t, s, a] = CHAPTERS[Qs.stage].goal(helpers()); ui.objective(t, s, a);
    const it = interaction(); ui.prompt(it ? it[0] : '', it && !it[1]);
    const hl = it?.[2];
    if (hl && eHeld && !eUsed) { if (Qs.surveyId !== hl.id) { Qs.surveyId = hl.id; Qs.surveyT = 0; } Qs.surveyT += dt; if (Qs.surveyT >= SURVEY_SEC) { Qs.surveyT = 0; eUsed = true; survey(hl); } } else Qs.surveyT = Math.max(0, Qs.surveyT - dt * 2);
    if (hl && Qs.surveyT > 0) ui.progress('Surveying', Qs.surveyT / SURVEY_SEC);
    else if (Qs.stage === 'noon' && Qs.noon.seen) ui.progress(Qs.shade ? 'Holding the shade' : 'Out of the shade', Qs.hold / HOLD_NEED);
    else if (Qs.stage === 'free' && Qs.noon.seen) ui.progress(Qs.shade ? 'Holding the shade' : 'Out of the shade', Qs.hold / FREE_HOLD);
    else if (Qs.stage === 'sign' && Qs.sign > 0 && dist(SIGN) < 5) ui.progress('Taking the reading', Qs.sign);
    else if (Qs.stage === 'ridge' && Qs.ridge > 0) ui.progress('The light goes long', Qs.ridge);
    else ui.progress('');
    ui.shade(Qs.shade && sunny);
    const nw = getLive()?.noonwife; const near = nw && !nw.removing ? 1 - ss(8, 45, Math.hypot(nw.pos.x - P.x, nw.pos.z - P.z)) : 0;
    const build = Qs.stage === 'noon' || (Qs.stage === 'free' && !Qs.nwDone && Qs.hour < 13) ? ss(10.85, 11.45, Qs.hour) * 0.55 + near * 0.45 : 0;
    ui.dread(build * (0.85 + 0.15 * Math.sin(Qs.t * (2 + 3 * near))) * (Qs.shade ? 0.4 : 1), Qs.shade && sunny ? 0.55 : 0);
    ui.tick(dt);
    setLamp(Math.max(ss(18.4, 19.4, Qs.hour), 1 - ss(5.6, 6.6, Qs.hour)), Qs.t);
    // a glint marks what can be picked up (a hidden cache only from a few steps away)
    const near2 = spots.find((q) => stocked(q) && dist(q) < 7), g = Qs.stage === 'journal' ? BOOK : near2; glint.visible = !!g;
    if (g) { const b = g === BOOK ? at('book')?.box : null; glint.position.set(g.x, b ? (b.min.y + b.max.y) / 2 : heightAt(g.x, g.z) + 0.3, g.z); glint.material.opacity = 0.14 + 0.07 * Math.sin(Qs.t * 2.4); } // a faint breathing halo
    au.footsteps(P, surfaceAt(P.x, P.z));
  }

  // ---------------------------------------------------------------- monster cues
  const behind = (p, min) => { const a = bearing(p); return Math.abs(a) > min ? a : null; };
  let grindCd = 0;
  bus.on(EV.MONSTER_SOUND, (e) => {
    if (!Qs.active || S.paused || e?.kind !== 'hollow_saint' || e.sound !== 'grind' || !e.position) return;
    const d = dist(e.position), a = behind(e.position, 1.0); if (a == null || d > 40 || performance.now() < grindCd) return;
    grindCd = performance.now() + 700; au.scrape(e.position, { gain: 1.9 * (1 - d / 60) }); if (d < 24) ui.arc(a);
  });
  bus.on(EV.MONSTER_ATTACK, (e) => {
    if (!Qs.active || e?.phase !== 'windup') return; const m = getLive()?.cast.find((c) => c.id === e.id); if (!m) return;
    au.attackTell(m.pos); ui.arc(bearing(m.pos), true);
  });
  bus.on('player:hurt', (e) => { if (!Qs.active || S.dead) return; Qs.stats.struck++; if (e?.source === 'noonwife') Qs.stats.noonStruck++; });

  // ---------------------------------------------------------------- new game / continue / retry (no page reload)
  function clearWorld() {
    const L = getLive();
    if (L) { L.gameMode = true; for (const m of L.cast) if (!m.removing) L.mod.despawn(m, 'reset'); for (let i = L.cast.length - 1; i >= 0; i--) if (L.cast[i].removing) L.cast.splice(i, 1); L.noonwife = L.king = L.saint = L.saint2 = null; }
    ui.reset(); au.silence(null); Qs.fadeT = -1; Qs.endT = -1; Qs.fadeMid = null; Qs.sawKing = false; Qs.turned = false; Qs.reading = null; Qs.surveyT = 0; Qs.lastGrab = -9; ui.closePage(); ui.el.style.display = '';
  }
  function place(x, z, lookAt, pitch = -0.08) { P.x = x; P.z = z; P.y = heightAt(x, z); P.vx = P.vz = P.vy = P.speed = 0; P.grounded = true; C.free = null; C.pv = null; if (lookAt) C.yaw = Math.atan2(-(lookAt.x - x), -(lookAt.z - z)); C.pitch = pitch; P.bodyYaw = P.prevBodyYaw = C.yaw; }
  function spawnPoint() { const d = { x: 396 - BOOK.x, z: -396 - BOOK.z }, l = Math.hypot(d.x, d.z) || 1; return { x: BOOK.x + d.x / l * 4.5, z: BOOK.z + d.z / l * 4.5 }; }
  const reset0 = () => { Object.assign(Qs, { jester: false, jesterAt: null, active: true, day: 1, t: 0, spN: 0, tonics: 3, fallback: false, shift: 0, nwDone: false, stats: freshStats(), base: freshStats(), survey: [], spots: [], notes: [], stocked: new Set(), taught: false, cp: null, log: [], hour: CHAPTERS.journal.hour }); applyPerks(); };
  /** Start (or restart) from the first dawn. */
  function begin() {
    clearWorld(); clearProps(); reset0(); setHour(Qs.hour); state.player.hp = cfg.hp;
    const p = spawnPoint(); place(p.x, p.z, BOOK, -0.3); ensureCover(); dressSpots(); enter('journal');
  }
  function newGame() { if (Qs.persist) clearSave(); begin(); }
  /** Put the world back to a checkpoint. Survey, caches and stats are progress and are not rolled back. */
  function resumeFrom(c) {
    clearWorld(); Qs.hour = c.stage === 'sign' ? Math.max(c.hour, 13.4) : c.hour; setHour(Qs.hour); Qs.tonics = Math.min(perks().tonicMax, Math.max(c.tonics, 3)); Qs.nwDone = !!c.nwDone;
    if (c.at) { place(c.at[0], c.at[1], null); C.yaw = P.bodyYaw = P.prevBodyYaw = c.at[2]; } else { const p = spawnPoint(); place(p.x, p.z, BOOK); }
    if (c.stage === 'cipher') { Qs.shift = 0; cloneProp('book', CACHE.x, CACHE.z, 0.9); }
    enter(c.stage);
  }
  /** Retry from the latest checkpoint. */
  function retry() {
    const c = Qs.cp; if (!c || c.stage === 'journal') return Qs.day > 1 ? null : begin();
    Qs.stats.deaths++; resumeFrom(c); log(`retry at ${c.stage}`);
  }
  function continueGame(sv) {
    clearWorld(); clearProps(); reset0();
    Object.assign(Qs, { jester: !!sv.jester, jesterAt: sv.jesterAt || null, day: sv.day, t: sv.playSec, stats: { ...sv.stats }, base: { ...sv.base }, survey: [...sv.survey], spots: [...sv.spots], notes: [...sv.notes] });
    applyPerks(); ensureCover(); dressSpots(); state.player.hp = Math.max(40, sv.vigour); hud.snapHp?.(state.player.hp); resumeFrom(sv); Qs.tonics = Math.min(perks().tonicMax, Math.max(sv.tonics, 2));
    log(`continue day ${sv.day} at ${sv.stage} hour ${Qs.hour.toFixed(2)} survey ${surveyPct(Qs.survey)}% caches ${Qs.spots.length}`);
  }
  /** The dawn steppe behind the title screen: no game running, nothing alive. */
  const TITLE_HOUR = 6.35;
  function title() {
    Qs.active = false; clearWorld(); clearProps(); Qs.cp = null; setLamp(0.5); glint.visible = false; setHour(TITLE_HOUR);
    place(399.5, -405, { x: MONO.x + 7, z: MONO.z }, 0.07);
  }
  /** Debug: drop straight into a stage at its natural starting place (captures and the simulated playthrough). */
  function jump(stage) {
    begin(); if (stage === 'journal') return;
    const camp = spawnPoint(), spot = { gnomon: [camp, MONO], cache: [{ x: MONO.x - 3, z: MONO.z - 11 }, CACHE], cipher: [CACHE, MONO], noon: [CACHE, SKULL], sign: [skullSpot || SKULL, SIGN], ridge: [{ x: SIGN.x + 1, z: SIGN.z - 4 }, RIDGE], dusk: [RIDGE, KING], night: [camp, BOOK], free: [camp, MONO] };
    const [p, look] = spot[stage]; place(p.x, p.z, look); Qs.day = stage === 'free' ? 2 : 1; Qs.hour = CHAPTERS[stage].hour; setHour(Qs.hour); Qs.shift = 0; enter(stage); Qs.shade = shadedAt(P.x, P.z, Qs.hour);
  }

  const api = {
    state: Qs, ui, au, fire, CACHE, BOOK, SIGN, RIDGE, MONO, SKULL, KING, TENT, marks, spots, get cover() { return cover; }, get skullSpot() { return skullSpot; },
    checkpoint: () => checkpoint(), begin, newGame, continueGame, title, retry, jump, update, interact, key, close, emit, rotate, saints, monoR, dist, ensureCover, shadedAt, place, spawnSaint, blocked,
    stay, sleep, openBook, holdE, survey, search, perks, tentReach,
    get reading() { return Qs.reading; }, get active() { return Qs.active; },
    /** Night is calm: nothing may hurt. */
    get safe() { return Qs.active && (Qs.stage === 'night' || Qs.fadeT >= 0); },
    get enemyDamage() { return Qs.day > 1 ? dayRules(Qs.day).damage : 1; },
    /** called by fps.js */
    canTonic: () => testTonic || Qs.tonics > 0,
    useTonic: () => { if (!testTonic) Qs.tonics--; Qs.stats.tonics++; },
    get tonics() { return testTonic ? null : Qs.tonics; },
    /** Sun strength the small enemies are allowed to feel (chapters.js). */
    enemySun(W) { if (!Qs.active) return 0; return Math.min(W, val(CHAPTERS[Qs.stage].sun, context())); },
    onShatter(pos, head) { Qs.stats.kills++; if (head) Qs.stats.heads++; if (Qs.active && !testTonic && Math.random() < (head ? 0.65 : 0.4)) drop(pos); },
    onSmallKill(pos) { Qs.stats.small++; if (Qs.active && !testTonic && Math.random() < 0.05) drop(pos); },
    capture(name, step) { sim ||= createQuestSim(api, o); sim.run(name, step); },
  };
  return api;
}
