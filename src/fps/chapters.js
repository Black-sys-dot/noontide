/**
 * THE GAME AS DATA: every chapter (stage) of a day, in play order. quest.js is the engine that runs this list.
 *
 * HOW TO ADD A CHAPTER
 *   1. Insert an entry in STORY. `id` names it, `on` is the one event that finishes it (quest.js `emit(on)`); the next entry follows.
 *   2. Fill the data: hour (used when jumping there), clock {cap, rate per second}, saints (how many may be alive), sun (how much
 *      sunlight the small enemies feel: 0 none, 0.2 moths and strawlings, 0.4+ masks too), say/stinger (on entry), goal (top-left line).
 *   3. Only if it needs a new mechanic (a new hold, spawn or interaction) add it in quest.js director() / interaction(), keyed by `id`.
 * Numbers may also be functions of the context c = { hour, st, seen, shade, sign, day }.
 * `goal(h)` returns [title, subtitle, bearing|null]; h = { at, m(p), bearing(p), dist(p), hour, clock, shade, ... } (see quest.js objective()).
 */
export const PACE = 0.75;                            // metres per surveyor's pace
export const WINDOW = [9.6, 10.45];                  // hours in which the Gnomon's shadow "tells the place"
export const SAINT_CAP = 8;

export const STORY = [
  { id: 'journal', on: 'journal_read', hour: 6.2, clock: { cap: 6.6, rate: 0.02 }, saints: 0, sun: 0,
    goal: (h) => ['Read the field book at the camp', h.m(h.at.BOOK), h.bearing(h.at.BOOK)] },
  { id: 'gnomon', on: 'inscription_read', hour: 6.8, clock: { cap: 9.3, rate: 0.075 }, saints: 2, sun: 0.2, spawnDelay: 2.5, stinger: 'clue',
    say: 'Shade is safety. The saints walk where you are lit.', goal: (h) => ['Find the First Gnomon', h.m(h.at.MONO), h.bearing(h.at.MONO)] },
  { id: 'cache', on: 'cache_dug', hour: 9.35, clock: { cap: 10.7, rate: (h) => (h < WINDOW[0] ? 0.05 : h < WINDOW[1] ? 0.0065 : 0.02) }, saints: 4, sun: 0.36, stinger: 'clue',
    say: 'TEN, SIXTY. The stone is telling an hour and a distance.',
    goal: (h) => (h.fallback ? ['Dig at the cairn by the shadow line', h.m(h.at.CACHE), h.bearing(h.at.CACHE)]
      : [h.hour < WINDOW[0] ? 'Wait for ten. Sixty paces where the shadow points' : 'Sixty paces where the shadow points', `${Math.round(h.dist(h.at.MONO) / PACE)} paces from the Gnomon · ${h.clock}`, null]) },
  { id: 'cipher', on: 'decoded', hour: 10.1, clock: { cap: 10.7, rate: 0.01 }, saints: 4, sun: 0.36, stinger: 'page',
    goal: (h) => ['Read the fragment', h.m(h.at.CACHE), h.bearing(h.at.CACHE)] },
  { id: 'noon', on: 'noon_survived', hour: 10.7, clock: { cap: 12.6, rate: (h) => (h < 11.45 ? 0.032 : 0.008) }, stinger: 'solve',
    saints: (c) => (!c.seen ? 3 : c.shade ? 0 : 2), sun: (c) => (c.seen ? 0 : 0.3),
    say: 'THE FIRST WORD IS SHADOW. Noon is coming: go to the giant\u2019s bones.',
    goal: (h) => {
      if (h.shade && h.dist(h.at.SKULL) < h.at.SKULL_R) return ['Hold the shade until she leaves', h.seen ? '' : 'Wait here. Noon is close.', null];
      return [h.seen ? 'Get into the shade of the giant\u2019s bones' : 'Reach the giant\u2019s bones before noon', h.m(h.at.skullSpot), h.bearing(h.at.skullSpot)];
    } },
  { id: 'sign', on: 'reading_done', hour: 12.8, clock: { cap: 14.8, rate: (h) => (h < 13.4 ? 0.2 : 0.012) }, saints: (c) => (c.sign > 0.45 ? 8 : 7), sun: 0.4, stinger: 'solve',
    say: 'She is gone. Take a last reading at the Yellow Sign.',
    goal: (h) => ['Take a reading at the Yellow Sign', h.dist(h.at.SIGN) < 5 ? 'Stay by the stone. Watch your back.' : h.m(h.at.SIGN), h.bearing(h.at.SIGN)] },
  { id: 'ridge', on: 'ridge_reached', hour: 14.2, clock: { cap: 16.0, rate: 0.016 }, saints: 7, sun: 0.4, stinger: 'sign',
    say: 'The reading is wrong. Something is on the western ridge.',
    goal: (h) => (h.dist(h.at.RIDGE) < 9 ? ['Keep watch until the light goes long', 'The Saints are closing in', null] : ['Climb to the western viewpoint', h.m(h.at.RIDGE), h.bearing(h.at.RIDGE)]) },
  { id: 'dusk', on: 'king_seen', hour: 18.55, clock: { cap: 19.0, rate: (h) => (h < 18.6 ? 1.2 : 0.006) }, saints: 0, sun: 0, stinger: 'page',
    say: 'Dusk. Someone stands on the western ridge.', goal: (h) => ['Look west, to the ridge', '', h.bearing(h.at.KING)] },
  { id: 'end', on: 'stay', hour: 19.0, clock: { cap: 19.2, rate: 0.01 }, saints: 0, sun: 0, goal: () => ['', '', null] },
];

/** After day 1: night -> sleep -> a free day -> dusk summary -> night -> ... */
export const LATER = [
  { id: 'night', on: 'slept', next: 'free', hour: 19.6, clock: { cap: 22, rate: 0.02 }, saints: 0, sun: 0,
    say: 'Night. Nothing walks without the sun. Go back to camp and sleep.',
    goal: (h) => (h.dist(h.at.TENT) < h.at.tentReach ? ['Sleep in the tent', 'Dawn will come', null] : ['Go back to camp and sleep', h.m(h.at.TENT), h.bearing(h.at.TENT)]) },
  { id: 'free', on: 'day_over', next: 'summary', hour: 5.9, clock: { cap: 19, rate: (h) => (h < 7 ? 0.05 : h < 11 ? 0.028 : h < 13 ? 0.018 : 0.034) },
    saints: (c) => { const r = dayRules(c.day); if (c.hour > 18.3 || c.hour < 6.1) return 0; if (c.seen) return c.shade ? 0 : 2; if (c.hour < 8) return Math.max(2, r.saints - 2); if (c.hour < 10.8) return r.saints - 1; if (c.hour < 13) return 2; return c.hour < 17 ? r.saints : r.saints - 2; },
    sun: (c) => (c.seen || c.hour > 18.3 ? 0 : dayRules(c.day).sun),
    goal: (h) => {
      if (h.seen) return [h.shade ? 'Hold the shade until she leaves' : 'She walks the wheat. Get into any shade', '', null];
      if (h.hour >= 10.6 && h.hour < 13 && !h.nwDone) return ['Noon is near. Know where the shade is', h.clock, null];
      return h.next ? [`Survey: ${h.next.name}`, `${h.surveyPct}% surveyed · ${h.m(h.next)} · J field book`, h.bearing(h.next)]
        : ['The survey is complete. Live until dusk', `${h.clock} · J field book`, null];
    } },
  { id: 'summary', on: 'stay', next: 'night', hour: 19.0, clock: { cap: 19.2, rate: 0.01 }, saints: 0, sun: 0, goal: () => ['', '', null] },
];

export const CHAPTERS = Object.fromEntries([...STORY.map((c, i) => [c.id, { next: c.id === 'end' ? 'night' : STORY[i + 1]?.id, ...c }]), ...LATER.map((c) => [c.id, c])]);
export const val = (v, c) => (typeof v === 'function' ? v(c) : v);

/** Days after the first: a little more dangerous each day, capped. No enemy gains hit points. */
export function dayRules(day) {
  const n = Math.max(0, day - 2);
  return { saints: Math.min(SAINT_CAP, 5 + n), sun: Math.min(0.58, 0.36 + 0.044 * n), damage: Math.min(1.25, 1 + 0.05 * n), lurch: Math.min(4, 3.4 + 0.1 * n) };
}
