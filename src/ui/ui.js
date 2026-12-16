/**
 * ui module: HUD + screens, all DOM/CSS (+2D canvases). Contract TECH s5 / s12 (UI section).
 *
 * PUBLIC API (props on the module, `ctx.modules.get('ui')`):
 *   openDoc(doc,{next,gate,noCollect})        aged-paper reader (arg calls this); gate = sealed Act II confirm
 *   openPhrase({mode:'eye'|'sign',title,hint,onSubmit(tokOrTokens,text)->{ok,msg}})   phrase / glyph entry
 *   showRiddle({id,riddleId,text,options:[{id,label,glyph}],timeoutSec}) -> Promise<answerId>  (also reacts to riddle:start payloads)
 *   toast(text,ms)  subtitle(text,ms,who)    (or emit EV.TOAST / EV.SUBTITLE)
 *   open(id,...args) close(id) closeAll() isOpen(id) anyOpen  ids: title pause settings book map doc phrase riddle
 *   openBook(tab='papers'|'plates'|'radio')  openMap()  start()  paused (ctx.paused mirror)
 * Screens set ctx.paused (world frozen; main still calls ui.update(0)), player.frozen, and release / restore pointer lock.
 * Keys: Tab field book, M map, P plates, N wireless, Esc pause/close (riddles can't be dismissed).
 * Settings are written through setState('settings.*') (+ EV.SETTINGS_CHANGE): quality fov sens invertY volume sfxVolume musicVolume ambienceVolume voiceVolume.
 * Player's own gear overlays (goggles/vignette/flash/viewfinder) stay on; only its compass panel is hidden by CSS (the ribbon replaces it).
 */
import { EV } from '../core/events.js';
import { SAVE_KEYS } from '../core/config.js';
import { newGame } from '../core/save.js';
import { CSS } from './style.js';
import { createHud } from './hud.js';
import { createSheet, createPhrase } from './paper.js';
import { createMap } from './map.js';
import { createBook } from './book.js';
import { createRiddle } from './riddle.js';
import { createTitle, createPause, createSettings } from './menus.js';

const editable = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable);

export default function create(ctx) {
  const { bus, state } = ctx;
  const mod = (n) => ctx.modules?.byName?.get?.(n) || null;
  const ui = { name: 'ui', deps: [], ctx, stack: [], inline: null, hud: null, started: false };
  const screens = {}; const offs = []; let host, lastT = 0, lastPaused = null, lastOpen = '', pending = [], lockTimer = 0;

  // ---------------- focus stack / pause ----------------
  ui.refresh = function refresh() {
    const any = ui.stack.length > 0, pausing = ui.stack.some((s) => s.screen.pause !== false);
    ctx.paused = pausing; const p = mod('player'); if (p) { try { p.frozen = any; } catch {} }
    if (any && document.pointerLockElement) { ui._exiting = true; document.exitPointerLock?.(); }
    ui.hud?.root.classList.toggle('off', ui.stack.some((s) => s.id === 'title'));
    if (lastPaused !== pausing) { lastPaused = pausing; bus.emit(EV.UI_PAUSE, { paused: pausing, why: ui.stack.at(-1)?.id || null }); }
    const top = ui.stack.at(-1)?.id || null; if (top !== lastOpen) { lastOpen = top; bus.emit(EV.UI_OPEN, { screen: top }); }
  };
  function relock() {
    if (!ui.started || ui.stack.length) return; const c = ctx.renderer?.domElement || document.getElementById('game');
    try { const r = c.requestPointerLock?.(); r?.catch?.(() => {}); } catch {}
    clearTimeout(lockTimer); lockTimer = setTimeout(() => { if (!ctx.input.locked && !ui.stack.length) ui.hud.toast('Click to look.', 2200); }, 350);
  }
  ui.open = function open(id, ...args) {
    const sc = screens[id]; if (!sc) return null; if (ui.stack.some((s) => s.id === id)) return null;
    if ((id === 'map' && ui.stack.at(-1)?.id === 'book') || (id === 'book' && ui.stack.at(-1)?.id === 'map')) ui.close(ui.stack.at(-1).id, true);
    const root = sc.open(...args); root.addEventListener('mousedown', (e) => { if (!editable(e.target)) e.preventDefault?.(); }); host.append(root);
    ui.stack.push({ id, screen: sc, root }); ui.refresh(); return sc;
  };
  ui.close = function close(id, quiet = false) {
    const i = ui.stack.findIndex((s) => s.id === id); if (i < 0) return; const [e] = ui.stack.splice(i, 1);
    try { e.screen.close?.(); } catch (er) { console.error(er); } e.root.classList.add('closing'); setTimeout(() => e.root.remove(), 180);
    ui.refresh(); if (!ui.stack.length) { if (!quiet) relock(); flushPending(); }
  };
  ui.closeAll = () => { while (ui.stack.length) ui.close(ui.stack.at(-1).id, true); relock(); };
  ui.isOpen = (id) => ui.stack.some((s) => s.id === id);
  Object.defineProperty(ui, 'anyOpen', { get: () => ui.stack.length > 0 });
  Object.defineProperty(ui, 'paused', { get: () => !!ctx.paused });
  const blocking = () => ui.stack.some((s) => s.id === 'title' || s.id === 'riddle');
  function flushPending() { while (pending.length && !blocking()) { const [fn] = pending.splice(0, 1); try { fn(); } catch (e) { console.error(e); } } }

  // ---------------- content APIs used by other modules ----------------
  ui.openDoc = (doc, opts = {}) => {
    if (!doc) return; if (ui.inline) { ui.inline(doc, opts); return; }
    const go = () => { const top = ui.stack.at(-1); if (top?.id === 'doc') top.screen.replace(doc, opts); else { if (top?.id === 'pause') ui.close('pause', true); ui.open('doc', doc, opts); } };
    if (blocking()) pending.push(go); else go();
  };
  ui.openPhrase = (opts = {}) => { const go = () => ui.open('phrase', opts); if (blocking()) pending.push(go); else go(); };
  ui.showRiddle = (opts = {}) => {
    const sc = screens.riddle; if (sc.active) return sc.promise();
    if (ui.isOpen('title')) return Promise.reject(new Error('title'));
    for (const id of ['pause', 'book', 'map', 'doc', 'phrase', 'settings']) if (ui.isOpen(id)) ui.close(id, true);
    ui.open('riddle', opts); return sc.promise();
  };
  ui.toast = (t, ms) => ui.hud?.toast(t, ms); ui.subtitle = (t, ms, who) => ui.hud?.subtitle(t, ms, who);
  ui.openBook = (tab = 'papers') => { const top = ui.stack.at(-1); if (top?.id === 'book') top.screen.setTab(tab); else if (!ui.stack.length || top?.id === 'map' || top?.id === 'pause') { if (top?.id === 'pause') ui.close('pause', true); ui.open('book', { tab }); } };
  ui.openMap = () => { const top = ui.stack.at(-1); if (!ui.stack.length || top?.id === 'book' || top?.id === 'pause') { if (top?.id === 'pause') ui.close('pause', true); ui.open('map'); } };
  ui.openPause = () => { if (!ui.started || ui.stack.length) return; ui.open('pause'); };
  ui.start = () => { if (ui.started) return; ui.started = true; ui.close('title'); ui.hud.showHint(16); };
  ui.newGame = () => {
    try { const orig = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === SAVE_KEYS.main) return; return orig.call(this, k, v); }; newGame(); } catch {}
    location.reload();
  };

  // ---------------- input ----------------
  function onKey(e) {
    if (!ui.started && !ui.stack.length) return; if (e.ctrlKey || e.metaKey || e.altKey) return;
    const top = ui.stack.at(-1), ed = editable(e.target);
    if (top) {
      if (!ed) e.stopPropagation(); if (e.code === 'Tab') e.preventDefault();
      if (e.repeat && e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') return;
      let handled = false; try { handled = !!top.screen.onKey?.(e); } catch (er) { console.error(er); }
      if (handled) { if (!ed) e.preventDefault(); return; }
      if (ed) return;
      if (top.id === 'book' && e.code === 'KeyM') { ui.openMap(); return; }
      if (top.id === 'map' && e.code === 'Tab') { ui.openBook('papers'); return; }
      if (e.code === 'Escape' && !top.screen.noClose) { ui.close(top.id); }
      return;
    }
    if (e.repeat) return;
    switch (e.code) {
      case 'Tab': e.preventDefault(); ui.openBook('papers'); break; case 'KeyM': ui.openMap(); break;
      case 'KeyP': ui.openBook('plates'); break; case 'KeyN': ui.openBook('radio'); break; case 'Escape': ui.openPause(); break; default: break;
    }
  }
  const stopMouse = (e) => e.stopPropagation();

  // The wireless pauses the world (monsters, player) but the sky still turns, so a noon broadcast can start while you listen.
  function wirelessTick(dt) {
    const h1 = state.time.hour + dt * 24 / ctx.config.TIME.dayLengthSec;
    if (h1 >= 24) state.time.day = (state.time.day | 0) + 1;
    state.time.hour = h1 % 24;
    try { mod('arg')?.radio?.update?.(dt, 0); } catch {}
  }

  // ---------------- module ----------------
  Object.assign(ui, {
    init() {
      const st = document.createElement('style'); st.id = 'u-css'; st.textContent = CSS; document.head.appendChild(st);
      host = document.createElement('div'); host.id = 'u-screens'; document.body.appendChild(host);
      for (const t of ['mousedown', 'mouseup', 'wheel', 'click']) host.addEventListener(t, stopMouse);
      host.addEventListener('contextmenu', (e) => e.preventDefault());
      ui.hud = createHud(ui);
      Object.assign(screens, { title: createTitle(ui), pause: createPause(ui), settings: createSettings(ui), book: createBook(ui), map: createMap(ui), doc: createSheet(ui), phrase: createPhrase(ui), riddle: createRiddle(ui) });
      window.addEventListener('keydown', onKey, true);
      document.addEventListener('pointerlockchange', () => {
        const locked = document.pointerLockElement === (ctx.renderer?.domElement || null);
        if (!locked && ui._exiting) { ui._exiting = false; return; }
        if (!locked && ui.started && !ui.stack.length) ui.openPause(); // Esc (consumed by the browser) or focus loss
      });
      offs.push(bus.on(EV.RIDDLE_START, (p) => { if (p?.respond) setTimeout(() => { if (!screens.riddle.active && !ui.isOpen('riddle')) ui.showRiddle(p).then((a) => p.respond(a), () => {}); }, 0); }));
      offs.push(bus.on(EV.RIDDLE_END, (p) => { const R = (state.arg.riddles ??= { log: [], correct: 0 }); R.log.push({ id: p?.riddleId, result: p?.result, day: state.time.day | 0 }); if (R.log.length > 60) R.log.shift(); if (p?.result === 'correct') R.correct = (R.correct | 0) + 1; }));
      offs.push(bus.on(EV.PLAYER_DIED, () => { for (const id of ['pause', 'book', 'map', 'doc', 'phrase']) ui.close(id, true); }));
      if (/[?&]notitle/.test(location.search)) { ui.started = true; ui.refresh(); } else { ui.open('title'); }
    },
    update(dt, t) {
      const real = Math.min(0.1, Math.max(0, t - lastT)); lastT = t; ui.hud.update(real, t);
      if (ctx.paused && real > 0 && screens.book?.tab === 'radio' && ui.isOpen('book')) wirelessTick(real);
      for (const e of ui.stack) e.screen.update?.(real, t);
    },
    dispose() { offs.forEach((f) => f()); window.removeEventListener('keydown', onKey, true); ui.hud?.dispose(); host?.remove(); document.getElementById('u-css')?.remove(); },
  });
  return ui;
}
