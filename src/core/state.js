import { bus } from './bus.js';
import { EV } from './events.js';
import { TIME, PLAYER } from './config.js';
/** Single shared game state. Mutate ONLY via setState(path, value) so subscribers/saves see it. */
export const state = {
  time: { hour: TIME.startHour, day: 1 },
  sun: { weight: 0, band: 'calm', exposure: 1 }, // exposure: 0 shade .. 1 full sun ON PLAYER (written by world/player)
  player: { hp: PLAYER.hp, pos: [0, 0, 700], camera: 'third', yaw: 0, pitch: 0, dread: 0, stamina: 100, shoulder: 1, gear: { goggles: false, compass: false, camera: false, lantern: false } },
  inventory: { revolverAmmo: 24, carbineAmmo: 16, silver: 12, shadeGrenades: 2, oil: 90, plates: 12 },
  arg: { clues: [], solved: [], journals: [], photos: [], visits: 0, lastNoonSeen: null },
  yellow: { pages: [], act2Read: 0, signsSeen: 0, firstSignAt: null, tier: 0 }, // persisted ALSO under SAVE_KEYS.yellow
  flags: {},
  settings: { quality: 'auto', fov: 70, sens: 1.0, invertY: false, volume: 0.8 },
};
export function getState(path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), state); }
export function setState(path, value) {
  const keys = path.split('.'); const last = keys.pop();
  const obj = keys.reduce((o, k) => o[k], state);
  const prev = obj[last]; if (prev === value) return;
  obj[last] = value; bus.emit(EV.STATE_CHANGE, { path: keys.concat(last).join('.'), value, prev });
}
