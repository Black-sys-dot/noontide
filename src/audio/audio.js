/**
 * NOONTIDE audio module (WebAudio, fully procedural; no sample files required).
 * API (props on the module): play(id,{pos,gain}), setAmbience(band), setNoonSilence(w|null), speak(line,{kind,pos}) -> Promise,
 *   radio {power,tune,startBroadcast,coords,analyser,...}, getAnalyser() (radio AnalyserNode for the in-game spectrum tool),
 *   bell(n), toll(kind,count,wrong13), stinger(kind), setVolume(bus, 0..1), engine (null if WebAudio unavailable), unlocked.
 * Consumed events: see names.js + core EV (WEAPON_FIRED, HIT, PLAYER_HURT/DIED, MONSTER_*, RIDDLE_*, SHADE_BUBBLE, GEAR_TOGGLE, PHOTO_TAKEN,
 *   ARG_CLUE/SOLVED, JOURNAL_READ, YELLOW_*, TRUE_NOON, SUNWEIGHT_BAND, STATE_CHANGE settings.*) and player:step, combat:reload/charge/lever,
 *   radio:power/tune/broadcast, audio:settings/play/speak/stinger, yellow:performance. Emits audio:bell, audio:ready, audio:speakdone, radio:broadcast.
 */
import { EV, AEV } from './names.js';
import { createEngine } from './engine.js';
import { createAmbience } from './ambience.js';
import { createSfx } from './sfx.js';
import { createMusic } from './music.js';
import { createRadio } from './radio.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const SETTING_BUS = { volume: 'master', masterVolume: 'master', sfxVolume: 'sfx', musicVolume: 'music', ambienceVolume: 'ambience', voiceVolume: 'voice' };

export default function create(ctx) {
  const { bus, state } = ctx;
  let E = null, amb = null, sfx = null, music = null, radio = null;
  const offs = []; let unlocked = false, time = 0, region = 'steppe', surface = 'grass', omen = false, silenceOverride = null;
  let forcedRegion = null, kingExtra = 0, performance = false, stepAcc = 0, lastPos = null, evSteps = 0, wasBand = null, regionT = 0, sinceStep = 99;
  const mod = (n) => { try { return ctx.modules.get(n); } catch { return null; } };
  const on = (evt, fn) => { if (evt) offs.push(bus.on(evt, fn)); };
  const normRegion = (r) => { const s = String((r && (r.id || r.name)) || r || '').toLowerCase(); return /wood|birch/.test(s) ? 'wood' : /ridge|chalk/.test(s) ? 'ridge' : 'steppe'; };
  const playerPos = () => { const p = state.player?.pos; return p ? { x: p[0] ?? p.x, y: p[1] ?? p.y ?? 0, z: p[2] ?? p.z } : null; };
  const hooks = {
    region: () => region, surface: () => surface, playerPos, W: () => state.sun?.weight ?? 0, emit: (e, p) => bus.emit(e, p),
    king: (v) => { kingExtra = Math.max(kingExtra, v); setTimeout(() => { kingExtra = 0; }, 8000); },
    m1Complete: () => !!state.flags?.m1_complete, buf: (n) => sfx.buffers[n],
  };
  function readWind() {
    if (typeof state.wind === 'number') return state.wind; if (state.wind && typeof state.wind.strength === 'number') return state.wind.strength;
    const w = mod('world'), r = mod('render'); const p = playerPos();
    for (const m of [w, r]) { if (!m) continue; try { if (typeof m.windAt === 'function' && p) { const v = m.windAt(p.x, p.z); if (typeof v === 'number') return clamp(v); if (v && typeof v.strength === 'number') return clamp(v.strength); } if (typeof m.wind === 'number') return clamp(m.wind); if (m.wind && typeof m.wind.strength === 'number') return clamp(m.wind.strength); } catch {} }
    return undefined;
  }
  const readDread = () => { const d = state.player?.dread ?? state.dread ?? mod('player')?.dread; return typeof d === 'number' ? d : 0; };
  function applySettings() {
    if (!E) return; const s = state.settings || {};
    for (const [k, b] of Object.entries(SETTING_BUS)) if (typeof s[k] === 'number') E.setBusVol(b, clamp(s[k]));
    if (s.audio && typeof s.audio === 'object') for (const [k, v] of Object.entries(s.audio)) if (typeof v === 'number') E.setBusVol(k, clamp(v));
  }
  const MUTE = typeof location !== 'undefined' && /[?&]mute(=|&|$)/.test(location.search); // ?mute: master gain 0, context never resumed
  function unlock() {
    if (MUTE || unlocked || !E) return; unlocked = true; E.ac.resume().then(() => { bus.emit(AEV.READY, {}); }).catch(() => { unlocked = false; });
  }
  function play(id, o = {}) {
    if (!sfx) return; const g = o.gain ?? 1, B = sfx.buffers;
    switch (id) {
      case 'bell': sfx.bellStrike('noon', 1, 1); break; case 'toll': sfx.toll('noon', o.count || 12, !!o.wrong13); break;
      case 'chapel': sfx.toll('chapel', 12, true); break;
      case 'footstep': sfx.footstep(o); break; case 'revolver': case 'carbine': sfx.fired({ weapon: id }); break;
      case 'heartbeat': E.shot(B.heart, E.buses.sfx.in, { gain: g }); break;
      case 'whisper': sfx.speak(o.text || 'shadow', { kind: 'noonwife', pos: o.pos }); break;
      default: if (id?.startsWith?.('stinger:')) music?.stinger(id.slice(8)); else if (B[id]) sfx.playAt(B[id], o.pos, { gain: g, rate: o.rate || 1 });
    }
  }
  function wire() {
    on(EV.WEAPON_FIRED, (e) => sfx.fired(e)); on(AEV.CHARGE, (e) => sfx.setCharge(!!e.on, e.level || 0)); on(AEV.RELOAD, (e) => sfx.reload(e)); on(AEV.LEVER, () => sfx.reload({ weapon: 'carbine' }));
    on(EV.HIT, (e) => sfx.hit(e)); on(EV.PLAYER_HURT, (e) => sfx.hurt(e)); on(EV.PLAYER_DIED, () => { E.duck('ambience', 0.1, 0.3, 6, 3); sfx.toll('chapel', 1); });
    on(AEV.STEP, (e) => { evSteps++; sinceStep = 0; sfx.footstep(e || {}); });
    on(EV.GEAR_TOGGLE, (e) => sfx.gear(e)); on(EV.PHOTO_TAKEN, (e) => { sfx.photo(); if (e?.revealed?.length || e?.glyphs?.length) music.stinger('photo'); });
    on(EV.SHADE_BUBBLE, (e) => sfx.bubble(e));
    on(EV.ARG_CLUE, () => music.stinger('clue')); on(EV.JOURNAL_READ, () => music.stinger('clue')); on(EV.ARG_SOLVED, () => music.stinger('solve'));
    on(EV.YELLOW_PAGE, (e) => music.stinger(e?.act === 2 ? 'sign' : 'page')); on(EV.YELLOW_SIGN_SEEN, () => { music.stinger('sign'); sfx.reversedChord(); hooks.king(0.8); });
    on(EV.YELLOW_TIER, (e) => { if (e?.tier >= 2) sfx.applause(3, 0.03); });
    on(AEV.PERFORMANCE, (e) => { performance = e?.phase === 'start'; if (performance) { kingExtra = 1; sfx.applause(6, 0.12); } else kingExtra = 0; });
    on(EV.TRUE_NOON, () => sfx.toll('noon', 12, (state.yellow?.tier || 0) >= 2));
    on(EV.SUNWEIGHT_BAND, (e) => { if (e.band === 'zenith' && e.prev !== 'zenith') E.duck('music', 0.4, 2, 6, 6); });
    on(EV.MONSTER_STATE, (e) => { if (/noonwife|wife/.test(e.kind || '')) omen = /omen|sight|approach/.test(e.to || ''); if (/saint/.test(e.kind || '') && /fro|stone/.test(e.to || '')) sfx.onMonsterGone?.(-1); });
    on(EV.MONSTER_SPAWN, (e) => { if (/king|yellow/.test(e.kind || '')) hooks.king(0.9); });
    on(EV.MONSTER_DESPAWN, (e) => { sfx.onMonsterGone(e.id); if (/noonwife|wife/.test(e.kind || '')) omen = false; });
    on(EV.RIDDLE_START, (e) => { omen = false; sfx.speak(sfx.riddleText(e || {}), { kind: 'noonwife' }); });
    on(EV.RIDDLE_ANSWER, (e) => { music.stinger(e?.correct ? 'solve' : 'sign'); if (e?.correct) E.duck('ambience', 1, 0.1, 0, 0.5); });
    on(AEV.RADIO_POWER, (e) => radio.power(!!(e?.on ?? true))); on(AEV.RADIO_TUNE, (e) => { if (typeof e?.freq === 'number') radio.tune(e.freq); if (e?.on != null) radio.power(!!e.on); });
    on(AEV.RADIO_BROADCAST, (e) => { if (e?.from === 'audio') return; if (e?.id === 'coords') radio.coords(e.digits); else if (e?.on === false) radio.stopBroadcast(); else radio.startBroadcast(e?.id); });
    on(AEV.AUDIO_SETTINGS, (e) => { for (const [k, v] of Object.entries(e || {})) E.setBusVol(k === 'volume' ? 'master' : k, clamp(+v)); });
    on(AEV.AUDIO_PLAY, (e) => play(e?.id, e || {})); on(AEV.AUDIO_SPEAK, (e) => sfx.speak(e?.line, e || {})); on(AEV.AUDIO_STINGER, (e) => music.stinger(e?.kind));
    on(EV.STATE_CHANGE, (e) => { if (e?.path?.startsWith('settings.')) applySettings(); });
  }
  const api = {
    name: 'audio', deps: [],
    get engine() { return E; }, get unlocked() { return unlocked; }, get radio() { return radio; },
    play, speak: (l, o) => sfx?.speak(l, o), bell: (n = 1) => sfx?.bellStrike('noon', n, 12), toll: (k, c, w) => sfx?.toll(k, c, w), stinger: (k) => music?.stinger(k),
    setRegion(r) { forcedRegion = r || null; }, // a host that knows its ground better than world.regionAt (the FPS demo)
    setNoonSilence(w) { silenceOverride = w == null ? null : clamp(w); },
    setAmbience(band) { wasBand = band; }, // band-state hint; ambience is driven continuously from state.sun.weight
    setVolume(b, v) { E?.setBusVol(b, clamp(v)); }, getAnalyser: () => radio?.analyser || null,
    init() {
      E = createEngine(); if (!E) return;
      if (MUTE) { E.master.gain.value = 0; const sb = E.setBusVol; E.setBusVol = (n, v) => { if (n !== 'master') sb(n, v); }; try { E.ac.suspend(); } catch {} }
      try { sfx = createSfx(E, hooks); amb = createAmbience(E); music = createMusic(E); radio = createRadio(E, hooks); } catch (e) { console.error('[audio] init failed', e); E = null; return; }
      applySettings(); wire();
      const gesture = () => { unlock(); if (E.ac.state === 'running') { for (const ev of ['pointerdown', 'keydown', 'touchstart', 'click']) window.removeEventListener(ev, gesture, true); } };
      for (const ev of ['pointerdown', 'keydown', 'touchstart', 'click']) window.addEventListener(ev, gesture, true);
      document.addEventListener('visibilitychange', () => { if (!E) return; if (document.hidden) E.ac.suspend(); else if (unlocked) E.ac.resume(); });
      window.noontideAudio = api;
    },
    update(dt, t) {
      if (!E || E.ac.state !== 'running') return; time += dt; const W = state.sun?.weight ?? 0, hour = state.time?.hour ?? 12, tier = state.yellow?.tier || 0, p = playerPos();
      E.updateListener(ctx.camera);
      regionT -= dt; if (regionT <= 0 && p) { regionT = 0.5; const w = mod('world'); try { region = normRegion(w?.regionAt?.(p.x, p.z) ?? (p.x < -150 ? 'wood' : p.x > 250 && p.z < -150 ? 'ridge' : 'steppe')); } catch { region = 'steppe'; } surface = region === 'wood' ? 'leaves' : region === 'ridge' ? 'chalk' : 'grass'; }
      if (forcedRegion) region = forcedRegion;
      const dread = readDread(), noonSilence = Math.max(silenceOverride ?? 0, omen ? 0.85 : 0, ss(0.78, 0.96, W));
      amb.update({ dt, time, W, hour, region, wind: readWind(), tier, day: state.time?.day ?? 1, noonSilence, exposure: state.sun?.exposure ?? 1 });
      music.update({ dt, time, W, hour, dread, tier });
      radio.update(dt, { hour, tier, day: state.time?.day ?? 1 });
      sfx.heartbeat(dread, dt, E.ac.currentTime);
      // fallback footsteps from motion if no step events arrive
      sinceStep += dt;
      if (p) { if (lastPos && evSteps === 0 && (state.player?.grounded ?? true)) { const d = Math.hypot(p.x - lastPos.x, p.z - lastPos.z); if (d < 3) { stepAcc += d; const stride = d / Math.max(dt, 1e-3) > 4.5 ? 1.8 : 1.25; if (stepAcc > stride) { stepAcc = 0; sfx.footstep({ run: d / Math.max(dt, 1e-3) > 4.5 }); } } } lastPos = p; }
      let list = []; const mm = mod('monsters'); try { const a = mm?.all; list = Array.isArray(a) ? a : a ? [...(a.values?.() || a)] : []; } catch {}
      const kn = sfx.updateMonsters(dt, list, time, p);
      sfx.updateKing(dt, tier, Math.max(kingExtra, kn));
    },
    onQuality() {},
    dispose() { offs.forEach((f) => f()); try { E?.ac.close(); } catch {} E = null; },
  };
  void wasBand;
  return api;
}
