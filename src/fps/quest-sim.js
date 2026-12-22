/**
 * Verification only (?fpsdbg=q_* and ?fpsdbg=questrun&part=1..6): drives the real quest with fixed steps and logs every transition.
 * The "player" is moved along straight walks (with the game's own collisions) and kept alive; part 3 lets him die and retries; part 4 goes night -> sleep -> day 2 -> survey reward -> save -> reload -> continue;
 * part 5 (a second page load in the same browser profile) continues that save; part 6 times a whole free day.
 */
import { inWindow, WINDOW, pickShadeSpot } from './quest-core.js';
import * as THREE from 'three';
import { readSave } from './save.js';
import { surveyPct, SPOTS, LANDMARKS } from './survey.js';
import { createCache } from './campfire.js';

const DT = 0.1;
export function createQuestSim(q, o) {
  const { P, C, Q, state, S, bus, ctl, camera } = o;
  let step = null, immortal = true; const hits = {}; bus.on('player:hurt', (e) => { const k = e?.source + ':' + e?.amount; hits[k] = (hits[k] || 0) + 1; });
  const say = (m) => console.warn('[quest] ' + m);
  // &mortal: the player can die, and fights back like an ordinary one (a shot every 0.7 s at whatever is near, three in four on target, a tonic under 45)
  const mortal = Q.has('mortal'), _w = new THREE.Vector3(); let shotT = 0, low = 100, deaths = 0, drunk = 0;
  function fight() {
    let best = null, bd = 28;
    for (const m of q.saints()) if (m.rise >= 1 && m.dist < bd) { bd = m.dist; best = _w.set(m.pos.x, m.pos.y + 1.3, m.pos.z).clone(); }
    for (const t of o.ctl.enemies()?.targets() || []) { t.object.getWorldPosition(_w); const d = _w.distanceTo(camera.position); if (d < Math.min(bd, 18)) { bd = d; best = _w.clone(); } }
    if (!best || (shotT -= DT) > 0) return;
    const miss = Math.random() < 0.25 ? 0.12 : 0, dx = best.x - camera.position.x, dy = best.y - camera.position.y, dz = best.z - camera.position.z;
    C.yaw = Math.atan2(-dx, -dz) + miss; C.pitch = Math.atan2(dy, Math.hypot(dx, dz)); camera.lookAt(best); if (o.ctl.fire()) shotT = 0.7;
  }
  const tick = () => {
    if (!mortal && immortal) state.player.hp = 100;
    state.player.pos[0] = P.x; state.player.pos[1] = P.y; state.player.pos[2] = P.z;
    if (mortal) {
      if (S.dead) { deaths++; say(`DIED in ${q.state.stage} at hour ${q.state.hour.toFixed(2)}`); document.getElementById('fpsRetry').click(); ctl.resume(); }
      low = Math.min(low, state.player.hp); const n = q.state.stats.tonics; if (state.player.hp < 45) o.ctl.tonic(); drunk += q.state.stats.tonics - n; fight();
    }
    step(DT);
  };
  const wait = (sec, until = () => false) => { for (let i = 0; i < sec / DT; i++) { if (until()) return true; tick(); } return until(); };
  const face = (t) => { C.yaw = Math.atan2(-(t.x - P.x), -(t.z - P.z)); };
  function walk(t, radius = 2, until = null, max = 90) {
    let dodge = 0, side = 1, mark = q.dist(t);
    for (let i = 0; i < max / DT; i++) {
      if (until ? until() : q.dist(t) < radius) return true;
      face(t); const a = C.yaw + (dodge > 0 ? side * 1.4 : 0); dodge -= DT;
      const sp = Math.min(5, q.dist(t) / DT); P.x -= Math.sin(a) * sp * DT; P.z -= Math.cos(a) * sp * DT; P.speed = sp; tick();
      if (i % 20 === 19) { const d = q.dist(t); if (mark - d < 2 && d > radius + 1) { dodge = 1.2; side = -side; } mark = d; }
    }
    say(`STUCK walking to (${t.x.toFixed(0)},${t.z.toFixed(0)}), ${q.dist(t).toFixed(1)} m left in ${q.state.stage}`); return false;
  }
  const expect = (stage) => say(`${q.state.stage === stage ? 'ok  ' : 'FAIL'} expected stage ${stage}, got ${q.state.stage} (t=${q.state.t.toFixed(0)}s)`);

  function part1() {
    q.begin(); wait(1.5); walk(q.BOOK, 2.2); q.interact(); say('page open: ' + q.reading?.kind); q.close(); expect('gnomon');
    walk(q.MONO, 0, () => q.dist(q.MONO) < q.monoR() - 0.3); say(`stone at ${q.dist(q.MONO).toFixed(1)} m (reach ${q.monoR().toFixed(1)})`); q.interact(); q.close(); expect('cache');
    walk(q.CACHE, 3); say(`at cache, hour ${q.state.hour.toFixed(2)}, window ${WINDOW}`); wait(80, () => inWindow(q.state.hour)); face(q.MONO);
    say(`dig in window=${inWindow(q.state.hour)} fallback=${q.state.fallback}`); q.interact(); expect('cipher'); say('page open: ' + q.reading?.kind);
    q.close(); expect('cipher'); q.interact(); for (let i = 0; i < 3; i++) q.key('KeyD'); q.close(); expect('noon');
  }
  function part2() {
    q.jump('noon'); say('jumped to noon'); const spot = q.skullSpot; say(`skull shade spot ${spot ? `${spot.x},${spot.z}` : 'NONE'} ; from cache ${q.dist(spot || q.SKULL).toFixed(0)} m`);
    walk(spot || q.SKULL, 1.2); face(q.SIGN); let k = 0; wait(110, () => { if (k++ % 100 === 0) { const L = o.getLive(), n = L.noonwife, fc = L.mod.fc; say(`hold=${q.state.hold.toFixed(1)} shade=${q.state.shade} pShade=${fc.pShade} skull=${q.dist(q.SKULL).toFixed(0)} nw=${n ? `${n.state}${n.removing ? ' removed' : ''} ${q.dist(n.pos).toFixed(0)}m ${n.leaveReason || ''}` : 'none'}`); } return q.state.stage !== 'noon'; }); say(`noon: shade=${q.state.shade} noonwifeSeen=${q.state.noon.seen} outOfShade=${q.state.stats.noonOut.toFixed(0)}s struck=${q.state.stats.noonStruck}`); expect('sign');
    walk(q.SIGN, 3.5); wait(50, () => q.state.stage !== 'sign'); say(`saints around ${q.saints().length}`); expect('ridge');
    walk(q.RIDGE, 5); if (mortal) q.state.tonics = 2; say(`at ridge, ${q.dist(q.RIDGE).toFixed(1)} m${mortal ? ', 2 tonics, circling' : ''}`); let turn = 0; wait(60, () => { if (mortal && !S.dead) { turn += DT * 0.75; const g = { x: q.RIDGE.x + Math.cos(turn) * 5.5, z: q.RIDGE.z + Math.sin(turn) * 5.5 }, d = q.dist(g), sp = Math.min(4.5, d / DT); if (d > 0.05) { P.x += (g.x - P.x) / d * sp * DT; P.z += (g.z - P.z) / d * sp * DT; P.speed = sp; } } return q.state.stage !== 'ridge'; }); expect('dusk');
    wait(45, () => { face(q.KING); C.pitch = 0.02; return q.state.stage === 'end'; }); expect('end'); say(`end overlay up, S.ended=${S.ended}`);
  }
  function part3() {
    q.jump('noon'); wait(6); const tonics = q.state.tonics, hp0 = state.player.hp; immortal = false;
    state.player.hp = 0; bus.emit('player:hurt', { amount: 100, source: 'noonwife', hp: 0 }); say(`death: S.dead=${S.dead} stage=${q.state.stage} hp before ${hp0}`);
    document.getElementById('fpsRetry').click(); ctl.resume(); immortal = true; step(DT);
    say(`retry: S.dead=${S.dead} paused=${S.paused} stage=${q.state.stage} hp=${state.player.hp} tonics=${q.state.tonics} (was ${tonics}) saints=${q.saints().length} hour=${q.state.hour.toFixed(2)}`);
    wait(4); ctl.pause(true); o.hud.overlay('pause'); document.getElementById('fpsRestart').click(); ctl.resume(); step(DT); say(`pause -> last checkpoint: stage=${q.state.stage} hour=${q.state.hour.toFixed(2)} deaths=${q.state.stats.deaths}`); expect('noon');
    q.newGame(); ctl.resume(); step(DT); say(`new game: stage=${q.state.stage} hour=${q.state.hour.toFixed(2)} tonics=${q.state.tonics} deaths=${q.state.stats.deaths}`); expect('journal');
  }

  const check = (ok, what) => say(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  const summary = () => `day=${q.state.day} stage=${q.state.stage} survey=${surveyPct(q.state.survey)}% caches=${q.state.spots.length} tonics=${q.state.tonics} kills=${q.state.stats.kills}`;
  function surveyAt(id) { const l = q.marks.find((m) => m.id === id), p = l.at.slice().sort((a, b) => q.dist(a) - q.dist(b))[0]; walk(p, p.reach - 1); q.holdE(true); wait(4, () => q.state.survey.includes(id)); q.holdE(false); check(q.state.survey.includes(id), `surveyed ${id} (${surveyPct(q.state.survey)}%)`); }
  function part4() {
    q.state.persist = true; q.jump('dusk'); wait(45, () => { face(q.KING); C.pitch = 0.02; return q.state.stage === 'end'; }); expect('end'); check(S.ended && !!document.getElementById('fpsStay'), 'day 1 card offers "Stay the night"');
    check(readSave()?.stage === 'night', 'the card saved a night checkpoint');
    document.getElementById('fpsStay').click(); ctl.resume(); step(DT); expect('night'); wait(3); check(q.saints().length === 0, `night is empty (${q.saints().length} saints)`);
    walk(q.TENT, q.tentReach - 0.6); step(DT); q.interact(); wait(6, () => q.state.stage === 'free'); wait(3); expect('free'); check(q.state.day === 2, `woke on day ${q.state.day}`);
    const max0 = q.perks().tonicMax; surveyAt('camp'); surveyAt('sign'); check(q.perks().tonicMax === max0 + 1 && q.state.tonics >= max0, `25% reward: tonic slots ${max0} -> ${q.perks().tonicMax}, carrying ${q.state.tonics}`);
    const sp = q.spots.find((x) => x.id === 's1'); walk(sp, 1.4); step(DT); q.interact(); check(q.state.spots.includes('s1') && q.reading?.kind === 'rule', 'cache s1 found, its page is open'); q.close(); step(DT);
    const sv = readSave(), before = summary(); say(`saved: ${JSON.stringify(sv)}`); check(!!sv && sv.day === 2 && sv.survey.length === 2 && sv.spots.includes('s1'), 'save holds day, survey and cache');
    ctl.showTitle(); step(DT); check(!q.active && ctl.title().visible, 'title screen is up, Continue offered');
    ctl.startGame(readSave()); ctl.resume(); wait(1); say(`before: ${before}`); say(`after:  ${summary()}`);
    check(q.state.day === 2 && q.state.stage === 'free' && q.state.survey.length === 2 && q.state.spots.length === 1 && q.perks().tonicMax === max0 + 1, 'continue restores day 2, survey, cache and reward');
  }
  function part5() {
    const sv = readSave(); check(!!sv, `save survived a page reload: ${sv ? `day ${sv.day} ${sv.stage} survey ${sv.survey.join('+')} caches ${sv.spots.join('+')}` : 'none'}`); if (!sv) return;
    ctl.startGame(sv); ctl.resume(); wait(1); say(`continued: ${summary()}`); check(q.state.day === sv.day && q.state.survey.length === sv.survey.length, 'continued after reload');
  }
  function part6() {
    q.jump('free'); const t0 = q.state.t; let shade = null, noons = 0, most = 0, seen = false, leg = 0, legT = 0;
    for (let i = 0; i < 9000 && q.state.stage === 'free'; i++) {
      most = Math.max(most, q.saints().length); const hunting = q.state.noon.seen;
      if (hunting && !seen) { noons++; shade = q.skullSpot; say(`noonwife at hour ${q.state.hour.toFixed(2)}, ${q.dist(shade).toFixed(0)} m to shade`); } seen = hunting;
      if (hunting && q.dist(shade) > 1.5) { face(shade); const sp = 5; P.x -= Math.sin(C.yaw) * sp * DT; P.z -= Math.cos(C.yaw) * sp * DT; P.speed = sp; }
      else if (!hunting) { const l = q.marks[leg % q.marks.length].at[0]; if (q.dist(l) < 4 || (legT += DT) > 60) { leg++; legT = 0; } else { face(l); const a = C.yaw + (Math.floor(legT / 3) % 4 === 3 ? 1.2 : 0); P.x -= Math.sin(a) * 4 * DT; P.z -= Math.cos(a) * 4 * DT; P.speed = 4; } }
      tick();
    }
    expect('summary'); say(`free day: ${(q.state.t - t0).toFixed(0)} s, noonwife ${noons}x, most saints at once ${most}, ${summary()}`); check(most <= 8, 'saint cap held');
  }

  const still = (sec) => wait(sec);
  const CAPS = {
    q_journal() { q.begin(); still(0.8); },
    q_read() { q.begin(); walk(q.BOOK, 2.2); q.interact(); },
    q_gnomon() { q.jump('gnomon'); walk(q.MONO, 0, () => q.dist(q.MONO) < 22); C.pitch = 0.12; still(0.3); },
    q_stone() { q.jump('gnomon'); walk(q.MONO, 0, () => q.dist(q.MONO) < q.monoR() - 0.3); q.interact(); },
    q_cache() { q.jump('cache'); walk(q.CACHE, 7); q.state.hour = 10; face(q.CACHE); C.pitch = -0.32; still(0.5); },
    q_cairn() { q.jump('cache'); q.state.hour = 10.6; walk(q.CACHE, 4); face(q.CACHE); C.pitch = -0.32; still(0.5); },
    q_cipher() { q.jump('cipher'); q.interact(); },
    q_cipher_solved() { q.jump('cipher'); q.interact(); for (let i = 0; i < 3; i++) q.key('KeyD'); },
    q_boot() { still(2); say(`boot: active=${q.state.active} stage=${q.state.stage} hour=${q.state.hour.toFixed(2)}`); }, // the normal (non-capture) start path, via the microtask in fps.js
    q_cover() { // fire at a prop with a Saint straight behind it, then at the same Saint in the open
      q.jump('sign'); const it = q.ensureCover().items, eye = () => P.y + 1.62;
      const tree = it.filter((i) => i.mat === 'wood').sort((a, b) => Math.hypot(a.x - q.MONO.x, a.z - q.MONO.z) - Math.hypot(b.x - q.MONO.x, b.z - q.MONO.z));
      const shoot = (label, m, t) => { const dx = t.x - P.x, dz = t.z - P.z; C.yaw = Math.atan2(-dx, -dz); C.pitch = Math.atan2(t.y - eye(), Math.hypot(dx, dz)); P.bodyYaw = P.prevBodyYaw = C.yaw; tick(); o.S.cd = 0; o.S.loaded.fill(true); o.S.lastHit = null; const hp0 = m.hp, fired = o.ctl.fire(), h = o.S.lastHit;
        say(`cover ${label}: fired=${fired} hit=${h ? `${h.kind}:${h.name} at ${h.dist.toFixed(1)} m` : 'nothing'} | saint ${Math.hypot(m.pos.x - P.x, m.pos.z - P.z).toFixed(1)} m, points ${m.fpsPts || 0}, hp ${hp0}->${m.hp}`); return h; };
      const put = (m, x, z) => { m.pos.set(x, o.heightAt(x, z), z); m.sync(); };
      const trial = (label, T, stand, behind) => { let found = null; // walk round the prop until the eye-to-chest line is clear of everything else
        for (let k = 0; k < 16 && !found; k++) { const a = k * Math.PI / 8, x = T.x + Math.sin(a) * stand, z = T.z + Math.cos(a) * stand; q.place(x, z, T); const bx = T.x - Math.sin(a) * behind, bz = T.z - Math.cos(a) * behind, aim = { x: bx, y: o.heightAt(bx, bz) + 1.3, z: bz };
          const from = { x, y: eye(), z }, d = { x: aim.x - x, y: aim.y - from.y, z: aim.z - z }, l = Math.hypot(d.x, d.y, d.z); d.x /= l; d.y /= l; d.z /= l; const w = q.cover.raycast(from, d, l); if (w && Math.hypot(w.point.x - T.x, w.point.z - T.z) < (T.r || 3)) found = { a, aim, x, z }; }
        if (!found) { say(`cover ${label}: no line found`); return; }
        const m = q.spawnSaint(); put(m, found.aim.x, found.aim.z); shoot(`${label} (saint behind)`, m, found.aim);
        const sx = found.x + Math.cos(found.a) * 5 - Math.sin(found.a) * 2, sz = found.z - Math.sin(found.a) * 5 - Math.cos(found.a) * 2; put(m, sx, sz); shoot(`${label} control (saint in the open)`, m, { x: sx, y: o.heightAt(sx, sz) + 1.3, z: sz }); o.getLive().mod.despawn(m, 'test');
        return found; };
      trial('tree', { x: tree[0].x, z: tree[0].z, r: 0.7 }, 7, 2.5);
      const f = trial('monolith', { x: q.MONO.x, z: q.MONO.z, r: 3.5 }, 12, 5);
      if (f) { const m = q.spawnSaint(); put(m, f.aim.x, f.aim.z); q.place(f.x, f.z, f.aim); C.pitch = 0.02; o.S.cd = 0; o.S.loaded.fill(true); tick(); o.ctl.fire(); tick(); }
    },
    q_straw() { // strawlings at 5, 9 and 14 m in the wheat, then a mask and three moths pushed at the lens (they must be held off)
      q.jump('sign'); q.place(q.SIGN.x + 6, q.SIGN.z + 4, q.SIGN, -0.16); still(1.5); const EN = o.ctl.enemies(), sub = EN._sub, f = { x: -Math.sin(C.yaw), z: -Math.cos(C.yaw) };
      const live = sub.strawlings._pool.filter((s) => s.active).slice(0, 3);
      [[5, -1.6], [9, 1.3], [14, -2.5]].forEach(([d, side], i) => { const s = live[i]; if (!s) return; const x = P.x + f.x * d - f.z * side, z = P.z + f.z * d + f.x * side; s.pos.set(x, o.heightAt(x, z), z); s.vel.set(0, 0, 0); s.state = 'dormant'; s.stateT = 0; });
      for (const s of sub.strawlings._pool) if (s.active && !live.includes(s)) s.pos.x += 80;
      const eyeY = P.y + 1.62, near = (p, d, side, up) => p.set(P.x + f.x * d - f.z * side, eyeY + up, P.z + f.z * d + f.x * side);
      const mk = sub.masks._pool.find((m) => m.active); if (mk) { near(mk.pos, 0.6, 0.3, 0); mk.state = 'recover'; mk.stateT = 0; mk.opacity = 1; }
      const mo = sub.moths._pool.filter((m) => m.active).slice(0, 4); mo.forEach((m, i) => { near(m.pos, 0.25 + i * 0.05, (i - 1.5) * 0.15, -0.2); m.state = 'flock'; });
      tick(); const d = (p) => Math.hypot(p.x - P.x, p.y - eyeY, p.z - P.z).toFixed(2);
      say(`straw: ${live.length} strawlings placed; mask at ${mk ? d(mk.pos) : '-'} m from the eye; moths at ${mo.map((m) => d(m.pos)).join(', ')} m`);
    },
    q_noon_dread() { q.jump('noon'); walk(q.skullSpot, 0, () => q.dist(q.skullSpot) < 40); q.state.hour = 11.3; face(q.SKULL); C.pitch = 0.08; still(0.3); },
    q_noon_hunt() { q.jump('noon'); q.state.hour = 11.45; walk(q.skullSpot, 0, () => q.state.noon.seen); still(1.0); const n = o.getLive().noonwife; face(n.pos); C.pitch = 0.06; still(0.9); face(n.pos); tick(); },
    q_noon_shade() { q.jump('noon'); q.state.hour = 11.6; walk(q.skullSpot, 1.2); still(14); const n = o.getLive().noonwife; if (n) face(n.pos); C.pitch = 0.05; still(0.2); },
    q_skull() { q.jump('noon'); const s = q.skullSpot; q.place(s.x - 22, s.z - 16, { x: s.x, z: s.z }, 0.05); still(0.3); },
    q_sign() { q.jump('sign'); walk(q.SIGN, 3.5); still(7); face(q.SIGN); C.pitch = -0.15; still(0.1); },
    q_saint() { q.jump('sign'); walk(q.SIGN, 3.5); const m = q.spawnSaint(); m.pos.set(P.x + 9, 0, P.z + 3); m.pos.y = o.heightAt(m.pos.x, m.pos.z); m.sync(); face(m.pos); still(0.2); },
    q_ridge() { q.jump('ridge'); walk(q.RIDGE, 0, () => q.dist(q.RIDGE) < 30); face(q.KING); C.pitch = 0.05; still(0.3); },
    q_dusk() { q.jump('dusk'); face(q.KING); C.pitch = 0.03; still(2.2); },
    q_end() { q.jump('dusk'); wait(45, () => { face(q.KING); C.pitch = 0.02; return q.state.stage === 'end'; }); },
    q_title() { ctl.showTitle(null); still(1); },
    q_title_save() { ctl.showTitle({ day: 3, stage: 'night' }); still(1); },
    q_settings() { ctl.showTitle(null); ctl.title().page('settings'); still(1); },
    q_controls() { ctl.showTitle(null); ctl.title().page('controls'); still(1); },
    q_pause() { q.jump('gnomon'); still(1); ctl.pause(true); o.hud.overlay('pause'); },
    q_saints() { q.jump('gnomon'); face(q.MONO); C.pitch = 0.02; still(7); face(q.MONO); tick(); say(`saints: ${q.saints().map((m) => `${q.dist(m.pos).toFixed(0)}m`).join(' ')}`); },
    q_book() { q.jump('sign'); Object.assign(q.state, { survey: ['camp', 'sign', 'gnomon', 'cairns'], spots: ['s1', 's2', 's4'], notes: ['journal', 'stone', 'fragment'], day: 2 }); still(0.5); q.openBook(); },
    q_book_new() { q.begin(); still(0.5); q.openBook(); },
    q_night() { q.jump('night'); q.state.hour = 20.4; const p = q.TENT; q.place(p.x - 10, p.z + 10, { x: p.x, z: p.z + 3 }, -0.1); still(3); },
    q_sleep() { q.jump('night'); q.state.hour = 20.4; walk(q.TENT, q.tentReach - 0.6); face(q.TENT); C.pitch = -0.12; still(1); },
    q_wake() { q.jump('night'); walk(q.TENT, q.tentReach - 0.6); q.sleep(); still(5); },
    q_day2() { q.jump('free'); q.state.hour = 8.5; face(q.MONO); C.pitch = 0.0; still(12); face(q.MONO); tick(); say(`saints: ${q.saints().map((m) => `${q.dist(m.pos).toFixed(0)}m`).join(' ')}`); },
    q_survey() { q.jump('free'); const l = q.marks.find((m) => m.id === 'sign').at[0]; q.place(l.x + 2.5, l.z + 3.2, l, -0.2); still(0.3); q.holdE(true); still(1.4); },
    q_spot() { q.jump('free'); const s = q.spots.find((x) => x.id === 's1'); q.place(s.x - 1.1, s.z + 1.3, s, -0.62); still(0.4); },
    q_spot4() { q.jump('free'); const s = q.spots.find((x) => x.id === 's4'); q.place(s.x + 1.2, s.z + 1.2, s, -0.62); still(0.4); },
    q_rule() { q.jump('free'); const s = q.spots.find((x) => x.id === 's2'); q.place(s.x - 1, s.z + 1, s, -0.6); still(0.3); q.interact(); },
    q_summary() { q.jump('free'); q.state.hour = 18.69; wait(10, () => S.ended); },
    q_scorch() { q.jump('sign'); q.place(q.SIGN.x + 3, q.SIGN.z + 5, q.SIGN, -0.5); o.ctl.enemies()?.reset(); still(0.3); for (let i = 0; i < 4; i++) { C.yaw += (i % 2 ? 0.16 : -0.09); C.pitch = -0.5 - i * 0.04; o.S.cd = 0; step(1 / 60); o.ctl.fire(); wait(0.4); } still(0.2); },
    // &t= sets the hour: caption and prompt readability
    q_caption() { const t = +(Q.get('t') || 10.5); q.jump(t >= 18.7 ? 'night' : 'free'); q.state.nwDone = true; q.state.hour = t; o.ctl.enemies()?.reset(); const l = q.marks.find((m) => m.id === 'sign').at[0]; q.place(l.x + 2.5, l.z + 3.2, l, -0.22); still(0.3); o.hud.toast('She is gone. Take a last reading at the Yellow Sign before the light goes long.', 9); },
    q_book_full() { q.jump('sign'); Object.assign(q.state, { survey: LANDMARKS.map((l) => l.id), spots: SPOTS.map((s) => s.id), notes: ['journal', 'stone', 'fragment'], day: 12 }); still(0.3); q.openBook(); const p = document.querySelector('#qRead .page'); say(`book ${innerWidth}x${innerHeight}: page ${p.clientWidth}x${p.clientHeight}, content height ${p.scrollHeight}, ${p.scrollHeight > p.clientHeight + 1 ? 'OVERFLOWS' : 'fits'}`); },
    q_fire() { const t = +(Q.get('t') || 10.5), night = t >= 18.7; q.jump(night ? 'night' : 'free'); q.state.nwDone = true; q.state.hour = t; o.ctl.enemies()?.reset(); q.place(q.fire.x - 2.3, q.fire.z + 2.3, q.fire, -0.42); still(night ? 2.5 : 0.5); },
    q_caches() { q.jump('free'); q.state.nwDone = true; q.state.hour = +(Q.get('t') || 10.5); o.ctl.enemies()?.reset(); q.place(399, -401, { x: 399, z: -404 }, -0.72); [0, 1, 2].forEach((k) => { const m = createCache(k), x = 399 + (k - 1) * 0.75, z = -402.8; m.position.set(x, o.heightAt(x, z), z); o.scene.add(m); }); still(0.3); },
    q_dead() { q.jump('noon'); wait(3); immortal = false; state.player.hp = 0; bus.emit('player:hurt', { amount: 100, source: 'noonwife', hp: 0 }); },
  };
  return {
    run(name, stepFn) {
      step = stepFn; immortal = true; S.started = true; ctl.resume();
      try {
        if (name === 'questrun') ({ 1: part1, 2: part2, 3: part3, 4: part4, 5: part5, 6: part6 })[Q.get('part') || 1]();
        else if (CAPS[name]) CAPS[name]();
        else say('unknown capture ' + name);
        camera.updateMatrixWorld(true); if (mortal) say(`mortal: deaths=${deaths} lowest vigour=${low.toFixed(0)} tonics drunk=${drunk} hp at end=${state.player.hp.toFixed(0)} shots=${S.shots} saints broken=${q.state.stats.kills} small=${q.state.stats.small}`);
        say(`${name} done: stage=${q.state.stage} hour=${q.state.hour.toFixed(2)} at (${P.x.toFixed(0)},${P.z.toFixed(0)}) shade=${q.state.shade} t=${q.state.t.toFixed(0)}s struck=${q.state.stats.struck} ${JSON.stringify(hits)}`);
      } catch (e) { say('FAILED ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 3).join(' | ')); }
      if (!S.paused && !window.__fpsTitle) ctl.pause(true);
    },
  };
}
