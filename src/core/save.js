import { state } from './state.js';
import { SAVE_KEYS } from './config.js';
import { bus } from './bus.js';
import { EV } from './events.js';
const VERSION = 1;
export function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEYS.main);
    if (raw) { const d = JSON.parse(raw); if (d.v === VERSION) for (const k of ['time', 'player', 'inventory', 'arg', 'flags']) Object.assign(state[k], d[k]); state.arg.visits++; }
    const y = localStorage.getItem(SAVE_KEYS.yellow); // survives "New Game" on purpose (ARG persistence)
    if (y) Object.assign(state.yellow, JSON.parse(y));
    const s = localStorage.getItem(SAVE_KEYS.settings); if (s) Object.assign(state.settings, JSON.parse(s));
  } catch (e) { console.warn('[save] load failed', e); }
}
export function writeSave() {
  try {
    const { time, player, inventory, arg, flags } = state;
    localStorage.setItem(SAVE_KEYS.main, JSON.stringify({ v: VERSION, _note: 'do not open this file at noon', savedAt: Date.now(), time, player, inventory, arg, flags }));
    localStorage.setItem(SAVE_KEYS.yellow, JSON.stringify(state.yellow));
    localStorage.setItem(SAVE_KEYS.settings, JSON.stringify(state.settings));
    bus.emit(EV.SAVE, {});
  } catch (e) { console.warn('[save] write failed', e); }
}
export function newGame() { localStorage.removeItem(SAVE_KEYS.main); /* yellow + settings intentionally kept */ }
