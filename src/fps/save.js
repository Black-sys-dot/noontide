/** Versioned save and settings in localStorage. Every read tolerates a missing, broken or hand-edited value; every write is guarded. */
import { CHAPTERS } from './chapters.js';
import { LANDMARKS, SPOTS } from './survey.js';

export const SAVE_KEY = 'noontide.fps.save', SETTINGS_KEY = 'noontide.fps.settings';
export const SAVE_VERSION = 1;
export const DEFAULT_SETTINGS = Object.freeze({ sens: 1, vol: 0.8, quality: 'high', fov: 62, invertY: false, fps: 60 });
export const QUALITIES = ['low', 'medium', 'balanced', 'high', 'ultra'];
export const FPS_CAPS = [30, 60, 0];   // 0: as fast as the display
export const freshStats = () => ({ kills: 0, heads: 0, small: 0, tonics: 0, deaths: 0, struck: 0, noonStruck: 0, byShadow: true, noonOut: 0 });

const num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const list = (v, ok) => (Array.isArray(v) ? [...new Set(v.filter((x) => ok.includes(x)))] : []);
const stats = (v) => { const out = freshStats(); for (const k in out) { if (typeof out[k] === 'boolean') { if (typeof v?.[k] === 'boolean') out[k] = v[k]; } else out[k] = num(v?.[k], 0, 1e7, 0); } return out; };

/** A save object from whatever was stored, or null when there is nothing usable. */
export function parseSave(raw) {
  let s; try { s = JSON.parse(raw); } catch (e) { return null; }
  if (!s || typeof s !== 'object' || s.v !== SAVE_VERSION || !Object.hasOwn(CHAPTERS, s.stage)) return null;
  const day = Math.floor(num(s.day, 1, 9999, 0)); if (!day) return null;
  const c = CHAPTERS[s.stage];
  const at = Array.isArray(s.at) && s.at.length >= 3 && s.at.every(Number.isFinite) && Math.hypot(s.at[0] - 420, s.at[1] + 520) < 600 ? s.at.slice(0, 3) : null;
  return {
    v: SAVE_VERSION, day, stage: s.stage, hour: num(s.hour, 0, 23.99, c.hour), at, tonics: Math.floor(num(s.tonics, 0, 5, 3)), vigour: num(s.vigour, 1, 100, 100),
    survey: list(s.survey, LANDMARKS.map((l) => l.id)), spots: list(s.spots, SPOTS.map((p) => p.id)), notes: list(s.notes, ['journal', 'stone', 'fragment']),
    stats: stats(s.stats), base: stats(s.base), nwDone: !!s.nwDone, playSec: num(s.playSec, 0, 1e8, 0),
    ...(s.jester === true ? { jester: true } : {}), // the jester of the ridge road is beaten
    ...(s.jester === true && s.jesterAt && [s.jesterAt.x, s.jesterAt.z, s.jesterAt.yaw].every(Number.isFinite) ? { jesterAt: { x: s.jesterAt.x, z: s.jesterAt.z, yaw: s.jesterAt.yaw, horn: Array.isArray(s.jesterAt.horn) && s.jesterAt.horn.length === 16 && s.jesterAt.horn.every(Number.isFinite) ? [...s.jesterAt.horn] : null } } : {}), // where he fell
  };
}
export function parseSettings(raw) {
  let s; try { s = JSON.parse(raw); } catch (e) { s = null; }
  const d = DEFAULT_SETTINGS;
  return { sens: num(s?.sens, 0.3, 2.5, d.sens), vol: num(s?.vol, 0, 1, d.vol), quality: QUALITIES.includes(s?.quality) ? s.quality : d.quality, fov: Math.round(num(s?.fov, 55, 85, d.fov)), invertY: s?.invertY === true, fps: FPS_CAPS.includes(s?.fps) ? s.fps : d.fps };
}
const store = () => { try { return globalThis.localStorage || null; } catch (e) { return null; } };
const get = (k, st) => { try { return (st || store())?.getItem(k) ?? null; } catch (e) { return null; } };
const set = (k, v, st) => { try { const s = st || store(); if (!s) return false; s.setItem(k, v); return true; } catch (e) { console.warn('[save] write failed', e?.message); return false; } };
export const readSave = (st) => parseSave(get(SAVE_KEY, st));
export const writeSave = (data, st) => set(SAVE_KEY, JSON.stringify({ ...data, v: SAVE_VERSION }), st);
export const clearSave = (st) => { try { (st || store())?.removeItem(SAVE_KEY); } catch (e) { /* private mode */ } };
export const readSettings = (st) => parseSettings(get(SETTINGS_KEY, st));
export const writeSettings = (s, st) => set(SETTINGS_KEY, JSON.stringify(s), st);
