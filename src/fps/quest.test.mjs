import { createCover } from './cover.js';
import * as THREE from 'three';
/** node src/fps/quest.test.mjs — stage machine, stage clock, cache position, cipher, shade spot, cover BVH, and the audio path on a stub AudioContext. */
import assert from 'node:assert/strict';
import { STAGES, nextStage, CLOCK, advanceHour, WINDOW, inWindow, shadowDir, cachePosition, PACE, caesar, ringSolved, CIPHER_SHIFT, pickShadeSpot } from './quest-core.js';
import { buildBVH, rayBVH } from './cover.js';
import { sunDirection } from '../core/sun.js';
import { CIPHER_F1 } from '../arg/content.js';
import { CHAPTERS, val, dayRules, SAINT_CAP } from './chapters.js';
import { LANDMARKS, SPOTS, RULES, surveyPct, perksFor, newRewards } from './survey.js';
import { parseSave, parseSettings, readSave, writeSave, clearSave, readSettings, DEFAULT_SETTINGS } from './save.js';
import { EV } from '../core/events.js';
import { state as gstate } from '../core/state.js';
import createMonsters from '../monsters/monsters.js';

// stage machine: the full chain, and no skipping
let s = 'journal';
for (const ev of ['journal_read', 'inscription_read', 'cache_dug', 'decoded', 'noon_survived', 'reading_done', 'ridge_reached', 'king_seen']) s = nextStage(s, ev);
assert.equal(s, 'end');
assert.equal(nextStage('journal', 'decoded'), 'journal'); assert.equal(nextStage('end', 'king_seen'), 'end');
for (const k of STAGES) assert.ok(CLOCK[k], 'clock for ' + k);

// clock: monotonic, stops at the cap; the shadow window lasts long enough to walk 45 m
let h = 9.35, t = 0; while (h < WINDOW[1] && t < 600) { const n = advanceHour('cache', h, 0.1); assert.ok(n >= h); h = n; t += 0.1; }
assert.ok(t > 90 && t < 200, 'window lasts ' + t.toFixed(0) + ' s');
assert.equal(advanceHour('noon', CLOCK.noon.cap, 10), CLOCK.noon.cap);
assert.ok(inWindow(10) && !inWindow(9) && !inWindow(10.6));

// cache: exactly opposite the sun at ten, 60 paces out; slides along the same line when something is in the way
const mono = { x: 410, z: -460 }, c = cachePosition(mono, 10, 60), sun = sunDirection(10), d = shadowDir(10);
assert.ok(Math.abs(Math.hypot(c.x - mono.x, c.z - mono.z) - 60 * PACE) < 1e-6);
const cross = (c.x - mono.x) * sun.z - (c.z - mono.z) * sun.x, dot = (c.x - mono.x) * sun.x + (c.z - mono.z) * sun.z;
assert.ok(Math.abs(cross) < 1e-6 && dot < 0, 'cache lies on the shadow line');
assert.ok(c.z < mono.z, 'morning sun in the south-east throws the shadow north-west');
const c2 = cachePosition(mono, 10, 60, (x, z) => Math.hypot(x - c.x, z - c.z) < 1);
assert.ok(Math.abs((c2.x - mono.x) * d.z - (c2.z - mono.z) * d.x) < 1e-6 && Math.hypot(c2.x - c.x, c2.z - c.z) > 1);

// cipher
assert.equal(caesar(CIPHER_F1, CIPHER_SHIFT), 'THE FIRST WORD IS SHADOW. THE SUN TAKES IT AT NOON.');
assert.ok(ringSolved(3) && ringSolved(29) && ringSolved(-23) && !ringSolved(0));

// shade spot: picks the middle of the shaded, unblocked patch
const spot = pickShadeSpot({ x: 0, z: 0 }, (x, z) => x >= 3 && x <= 9 && z >= -3 && z <= 3, (x) => x < 4);
assert.ok(spot && spot.x >= 4 && spot.x <= 9 && Math.abs(spot.z) <= 2);
assert.equal(pickShadeSpot({ x: 0, z: 0 }, () => false, () => false), null);

// cover BVH against a brute-force wall of 400 triangles
const tris = []; for (let i = 0; i < 20; i++) for (let j = 0; j < 10; j++) tris.push(i, j, 5, i + 1, j, 5, i, j + 1, 5, i + 1, j, 5, i + 1, j + 1, 5, i, j + 1, 5);
const bvh = buildBVH(new Float32Array(tris));
assert.ok(Math.abs(rayBVH(bvh, [7.3, 4.2, 0], [0, 0, 1], 100).t - 5) < 1e-6);
assert.equal(rayBVH(bvh, [7.3, 4.2, 0], [0, 0, -1], 100), null); assert.equal(rayBVH(bvh, [7.3, 4.2, 0], [0, 0, 1], 4), null);
assert.equal(rayBVH(bvh, [7.3, 4.2, 0], [0, 0, 1], 100, () => false), null);

// audio: nothing can be heard in tests (?mute never resumes the context), so run the whole path on a stub context to catch wiring errors
const node = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : t[k] ??= k === 'value' ? 0 : node()), set: (t, k, v) => ((t[k] = v), true), apply: () => node() });
class StubAC { constructor() { this.sampleRate = 8000; this.currentTime = 0; this.state = 'running'; return new Proxy(this, { get: (t, k) => (k in t ? t[k] : (t[k] = node())) }); }
  createBuffer(_c, n) { const a = new Float32Array(n); return { getChannelData: () => a, duration: n / 8000 }; } resume() { return Promise.resolve(); } suspend() { return Promise.resolve(); } }
const listeners = () => ({ addEventListener() {}, removeEventListener() {} });
globalThis.window = { AudioContext: StubAC, ...listeners() }; globalThis.document = { ...listeners(), hidden: false }; globalThis.location = { search: '' };
const errors = []; const ce = console.error; console.error = (...a) => errors.push(a.join(' '));
const [{ default: createAudio }, { createQuestAudio }, { bus }] = await Promise.all([import('../audio/audio.js'), import('./quest-audio.js'), import('../core/bus.js')]);
const state = { player: { pos: [440, 0, -600], grounded: true }, sun: { weight: 0.9 }, time: { hour: 11.5 }, settings: {} };
const mons = [{ id: 1, kind: 'hollow_saint', state: 'approach', pos: { x: 445, y: 0, z: -600 } }, { id: 2, kind: 'noonwife', state: 'hunt', pos: { x: 450, y: 0, z: -600 } }, { id: 3, kind: 'king_in_yellow', state: 'glimpse', pos: { x: 394, y: 0, z: -590 } }];
const audio = createAudio({ bus, state, camera: { matrixWorld: { elements: new Array(16).fill(0) } }, modules: { get: (n) => { if (n === 'monsters') return { all: mons }; throw new Error('none'); } } });
audio.init(); const qa = createQuestAudio({ audio, bus }), P = { x: 440, z: -600, grounded: true, speed: 6, crouch: 0 };
for (let i = 0; i < 40; i++) { P.x += 0.6; qa.footsteps(P, ['wheat', 'chalk', 'dust'][i % 3]); mons[0].pos.x -= 0.1; audio.update(0.1, i * 0.1); }
qa.scrape({ x: 1, y: 0, z: 1 }); qa.attackTell({ x: 1, y: 0, z: 1 }); for (const k of ['clue', 'solve', 'page', 'sign']) qa.stinger(k); qa.noonBells(); qa.king(); qa.silence(0.5); qa.volume(0.3);
bus.emit('player:hurt', { amount: 30 }); audio.update(0.1, 5);
console.error = ce; assert.deepEqual(errors, []);
// scattered hill trees and rocks (occluders from the demo): cylinders stop shots, crowns only shade; a missing list is fine
{
  const flat = () => 0, eye = { x: 0, y: 1.6, z: 0 }, east = { x: 1, y: 0, z: 0 };
  assert.equal(createCover(new Map(), flat).raycast(eye, east, 100), null);
  const c = createCover(new Map(), flat, [{ x: 10, z: 0, y: 0, r: 0.4, h: 5, kind: 'tree', crownR: 2.5, crownY: 4.5 }, { x: -8, z: 0, y: 0, r: 1.5, h: 2, kind: 'rock' }]);
  const tree = c.raycast(eye, east, 100); assert.equal(tree.name, 'hillTree'); assert.ok(Math.abs(tree.t - 9.6) < 1e-6 && tree.normal.x < -0.99);
  assert.equal(c.raycast(eye, { x: -1, y: 0, z: 0 }, 100).name, 'hillRock');
  assert.equal(c.raycast(eye, { x: 1, y: 0, z: 0.2 }, 100), null, 'passes beside the trunk');
  const up = { x: 10 / Math.hypot(10, 4), y: 4 / Math.hypot(10, 4), z: 0 }, high = { x: 0, y: 1.6, z: 1 };
  assert.equal(c.raycast(high, up, 100), null, 'bullets pass through the canopy');
  assert.ok(c.raycast(high, up, 100, true), 'the canopy shades');
  const d = sunDirection(10, new THREE.Vector3()), s = createCover(new Map(), flat, [{ x: d.x * 8, z: d.z * 8, y: 0, r: 0.2, h: 1, kind: 'tree', crownR: 2, crownY: 1.3 + d.y * 8 }]);
  assert.ok(s.shaded(0, 0, 10)); assert.ok(!s.shaded(20, 20, 10));
}

// ---- days: the card leads to night, sleep to the next dawn, dusk to a summary, and round again
{
  let st = 'end'; for (const [ev, to] of [['stay', 'night'], ['slept', 'free'], ['day_over', 'summary'], ['stay', 'night'], ['slept', 'free']]) { st = nextStage(st, ev); assert.equal(st, to, ev); }
  assert.equal(nextStage('night', 'day_over'), 'night'); assert.equal(nextStage('free', 'slept'), 'free');
  const n0 = CHAPTERS.night.hour; assert.ok(advanceHour('night', n0, 1000) <= 22);
  let h = CHAPTERS.free.hour, t = 0; while (h < 18.7 && t < 2000) { h = advanceHour('free', h, 0.1); t += 0.1; }
  assert.ok(t > 300 && t < 700, 'a free day lasts ' + t.toFixed(0) + ' s');
}
// ---- enemy caps: no day and no moment asks for more than the cap, and nothing gains hit points
{
  let prev = dayRules(2);
  for (let day = 1; day < 60; day++) {
    const r = dayRules(day); assert.ok(r.saints <= SAINT_CAP && r.damage <= 1.25 && r.sun <= 0.58 && r.lurch <= 4 && !('hp' in r));
    if (day > 2) assert.ok(r.saints >= prev.saints && r.damage >= prev.damage && r.sun >= prev.sun, 'danger does not fall on day ' + day);
    prev = r;
    for (const k of STAGES) for (let hour = 5; hour < 23; hour += 0.5) for (const seen of [false, true]) for (const shade of [false, true]) {
      const c = { hour, day, seen, shade, sign: 1, st: 100 }, n = val(CHAPTERS[k].saints, c); assert.ok(n >= 0 && n <= SAINT_CAP, `${k} day ${day} asks ${n} saints`);
    }
  }
  assert.equal(val(CHAPTERS.night.saints, {}), 0); assert.equal(val(CHAPTERS.night.sun, {}), 0);
  assert.equal(val(CHAPTERS.gnomon.saints, {}), 2); assert.equal(val(CHAPTERS.ridge.saints, {}), 7);
  assert.equal(val(CHAPTERS.noon.saints, { seen: true, shade: true }), 0);
}
// ---- survey rewards
{
  assert.equal(LANDMARKS.length, 8); assert.equal(SPOTS.length, 10); assert.equal(RULES.length, 10);
  assert.equal(new Set(SPOTS.map((s) => s.rule)).size, 10);
  const ids = LANDMARKS.map((l) => l.id), at = (n) => surveyPct(ids.slice(0, n));
  assert.equal(at(0), 0); assert.equal(at(8), 100); assert.equal(surveyPct(['camp', 'camp', 'nonsense']), at(1));
  assert.deepEqual(perksFor(at(1)), perksFor(0));
  assert.equal(perksFor(at(2)).tonicMax, 4); assert.equal(perksFor(at(2)).reload, 1);
  assert.ok(perksFor(at(4)).reload > 1 && perksFor(at(6)).aim < 1 && perksFor(at(8)).tonicMax === 5 && perksFor(at(8)).heal > perksFor(at(6)).heal);
  for (let n = 1; n <= 8; n++) assert.equal(newRewards(at(n - 1), at(n)).length, n % 2 === 0 ? 1 : 0, 'one reward every two landmarks');
}
// ---- saves and settings: round trip, and anything broken is simply no save
{
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const st = mem(), data = { day: 3, stage: 'free', hour: 9.5, at: [400, -420, 1], tonics: 4, vigour: 61, survey: ['camp', 'sign'], spots: ['s1'], notes: ['journal'], stats: { kills: 7, deaths: 1, byShadow: false }, base: {}, nwDone: true, playSec: 812 };
  assert.equal(readSave(st), null); assert.ok(writeSave(data, st));
  const s = readSave(st); for (const k of ['day', 'stage', 'hour', 'tonics', 'vigour', 'survey', 'spots', 'notes', 'nwDone', 'playSec', 'at']) assert.deepEqual(s[k], data[k], k);
  assert.equal(s.stats.kills, 7); assert.equal(s.stats.byShadow, false); assert.equal(s.stats.small, 0);
  clearSave(st); assert.equal(readSave(st), null);
  for (const raw of [null, undefined, '', 'x', '{', '[]', '7', 'null', '{}', '{"v":99,"day":2,"stage":"free"}', '{"v":1,"day":2,"stage":"toString"}', '{"v":1,"day":2,"stage":"gone"}', '{"v":1,"day":"two","stage":"free"}']) assert.equal(parseSave(raw), null, String(raw));
  const bad = parseSave('{"v":1,"day":2.7,"stage":"free","hour":"x","at":[1,null,2],"tonics":1e9,"vigour":-4,"survey":"camp","spots":["s1","s1","zz"],"stats":5}');
  assert.equal(bad.day, 2); assert.equal(bad.hour, CHAPTERS.free.hour); assert.equal(bad.at, null); assert.equal(bad.tonics, 5); assert.equal(bad.vigour, 1); assert.deepEqual(bad.survey, []); assert.deepEqual(bad.spots, ['s1']); assert.equal(bad.stats.kills, 0);
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); }, removeItem() { throw new Error('denied'); } };
  assert.equal(readSave(throwing), null); assert.equal(writeSave(data, throwing), false); clearSave(throwing); assert.deepEqual(readSettings(throwing), DEFAULT_SETTINGS);
  assert.deepEqual(parseSettings('junk'), DEFAULT_SETTINGS);
  assert.deepEqual(parseSettings('{"sens":99,"vol":-1,"quality":"insane","fov":200,"invertY":"yes"}'), { sens: 2.5, vol: 0, quality: 'high', fov: 85, invertY: false, fps: 60 });
}
// ---- the Saint rule (GDD 7.2): they walk while the player is lit, watched or not; in shade they are stone
{
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 3000);
  const mon = createMonsters({ THREE, bus: (await import("../core/bus.js")).bus, EV, state: gstate, scene, camera, modules: { byName: new Map() }, assets: { load: async () => ({ userData: { placeholder: true } }) }, timeScale: 1 });
  await mon.init(); gstate.sun.weight = 1; gstate.sun.exposure = 1;
  const G = (x, z) => mon.svc.env.ground(x, z); gstate.player.pos = [0, G(0, 700), 700];
  camera.position.set(0, G(0, 700) + 1.6, 700); camera.updateMatrixWorld(); // looking north, straight at them
  let T = 0; const run = (sec) => { for (let i = 0; i < sec * 30; i++) mon.update(1 / 30, (T += 1 / 30)); };
  const m = mon.spawn('hollow_saint', new THREE.Vector3(0, 0, 665), { state: 'approach' }); run(0.2);
  const a = m.pos.clone(); run(2); assert.ok(m.pos.distanceTo(a) > 2, 'a watched Saint walks in sunlight');
  gstate.sun.exposure = 0; run(0.2); const b = m.pos.clone(); run(2); assert.ok(m.frozen && m.pos.distanceTo(b) < 1e-6, 'in shade it is stone');
  gstate.sun.exposure = 1; run(2); assert.ok(m.pos.distanceTo(b) > 1, 'and walks again');
}
console.log('quest tests: all passed');
process.exit(0);
