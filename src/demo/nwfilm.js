// Test-only films of the Noonwife in the game: ?shot&nwfilm=a,b (scripts/nwfilm.sh). Muted headless captures, never in play.
import * as THREE from 'three';
import { EV } from '../core/events.js';

export async function nwfilm(o) {
  const { list, fps, live, P, C, state, bus, ground, step, draw, camera, canvas, renderer, shadows, lights } = o;
  await Promise.race([fps.ready, new Promise((r) => setTimeout(r, 15000))]);
  const wait = [];
  const log = (s) => fetch('/__shot_log?' + encodeURIComponent(s)).catch(() => {});
  addEventListener('error', (e) => log('ERR ' + e.message));
  const S = fps.S; S.cap = true; S.started = true; S.paused = false; window.__fpsPaused = false;
  live.gameMode = true; state.player.hp = 1e6;
  for (const m of [live.saint, live.saint2, live.king, live.noonwife]) if (m) live.mod.despawn(m, 'cap');
  const home = { x: P.x, z: P.z, yaw: C.yaw };
  let t = 0;
  const run = (sec, f) => { for (let i = 0; i < Math.round(sec * 60); i++) { t += 1 / 60; step(1 / 60); state.player.hp = 1e6; f?.(); } };
  const dir = () => [-Math.sin(C.yaw), -Math.cos(C.yaw)];
  let m = null;
  const spawn = (d, side = 0, opts = {}) => {
    if (m) live.mod.despawn(m, 'cap');
    P.x = home.x; P.z = home.z; P.y = ground.height(P.x, P.z); C.yaw = home.yaw;
    const [fx, fz] = dir();
    m = live.spawn('noonwife', P.x + fx * d - fz * side, P.z + fz * d + fx * side, { state: 'hunt', omenDur: 0, persistent: true, ...opts }, false);
    m.yaw = Math.atan2(P.x - m.pos.x, P.z - m.pos.z); m.sync?.(); m.attackCd = 0;
    live.noonwife = m;
    return m;
  };
  const aim = (y = 1.7) => { const dx = m.pos.x - P.x, dz = m.pos.z - P.z; C.yaw = Math.atan2(-dx, -dz); C.pitch = Math.atan2(m.pos.y + y - P.y - 1.62, Math.hypot(dx, dz)); };
  const save = (name) => {
    wait.push(fetch('/__shot_frame?name=' + name + '.jpg', { method: 'POST', body: canvas.toDataURL('image/jpeg', 0.86).split(',')[1] }));
  };
  /** the player's view. (The shadow pass looks for new casters once a second of real time: a film is faster.) */
  const settle = () => { step(1e-4); shadows.foreignT = 0; for (let i = 0; i < 4; i++) { shadows.lastHook = -1; draw(false); } };
  const shot = (name) => { settle(); shadows.lastHook = -1; draw(true); save(name); };
  /** a film camera beside her: angle from her front, distance, height */
  const side = (name, a = 0.9, d = 6, h = 1.8) => {
    settle();
    const keep = camera.position.clone(), rot = camera.rotation.clone();
    camera.position.set(m.pos.x + Math.sin(m.yaw + a) * d, m.pos.y + h, m.pos.z + Math.cos(m.yaw + a) * d);
    camera.lookAt(m.pos.x, m.pos.y + 1.6, m.pos.z); camera.updateMatrixWorld(true);
    shadows.lastHook = -1; draw(false); save(name);
    camera.position.copy(keep); camera.rotation.copy(rot); camera.updateMatrixWorld(true);
  };
  const info = (tag) => log(`${tag} state=${m.state} mode=${m._ctl?.mode} clip=${(m._ctl?.clipT || 0).toFixed(2)} d=${Math.hypot(m.pos.x - P.x, m.pos.z - P.z).toFixed(2)} speed=${(m.speed || 0).toFixed(2)} lod=${m.rig?.lod} real=${!!m.rig?.hasSkeleton}`);

  const SC = {
    looks() {
      spawn(5.2); aim(); run(1.6, () => { m.attackCd = 5; }); aim(); shot('looks_fp'); info('looks');
      side('looks_front', 0.05, 4.6, 1.7); side('looks_q', 0.75, 4.6, 1.8); side('looks_side', 1.57, 5, 1.7); side('looks_back', 3.14, 5, 1.9); side('looks_far', 0.3, 14, 2.4);
      let sunAt = null; lights.traverse((l) => { if (l.isDirectionalLight && !sunAt) sunAt = l.position.clone().sub(l.target.position).normalize(); });
      log(`casters ${shadows.foreign.length} hers ${shadows.foreign.filter((x) => /wife/.test(x.name + x.parent?.name)).length} enabled ${shadows.enabled} sun ${sunAt?.toArray().map((v) => v.toFixed(2))} yaw ${m.yaw.toFixed(2)}`);
      const toSun = Math.atan2(sunAt.x, sunAt.z) - m.yaw; side('looks_shadow', toSun + 0.5, 6, 3.2); side('looks_shadow2', toSun + 2.2, 6, 3.2); side('looks_contre', toSun + Math.PI, 5, 1.2);
      m.rig.setLod(1); side('looks_lod1', 0.4, 6, 1.8); m.rig.setLod(2); side('looks_lod2', 0.4, 12, 2.0); m.rig.setLod(0);
    },
    watched() {
      spawn(14); run(0.4, () => aim());
      for (let i = 0; i < 6; i++) { run(0.25, () => aim()); if (i % 2 === 0) shot(`watched_fp${i}`); side(`watched_s${i}`, 1.3, 6, 1.6); info('watched' + i); }
    },
    unwatched() {
      spawn(22); run(0.6, () => aim()); shot('unwatched_0');
      const away = () => { aim(); C.yaw += Math.PI; };
      run(1.6, away); info('away');
      for (let i = 0; i < 6; i++) { run(0.11, away); side(`unwatched_s${i}`, 1.45, 6.5, 1.6); }
      run(0.5, away); aim(); shot('unwatched_1'); info('back');
    },
    sweep() {
      spawn(3.7); m.attackCd = 0; aim(1.85); run(1 / 60);
      let hp = -1;
      for (let i = 0; i < 46; i++) { // every 1/30 s from the wind-up through the follow-through
        run(1 / 30, () => { if (m.state === 'attack' && m.stateT < 0.3) aim(1.85); });
        const at = m.state === 'attack' ? m.stateT : 0.8 + 0.25 + (m.stateT || 0);
        if (i % 6 === 5 || (at > 0.82 && at < 1.08)) shot(`sweep_fp${String(i).padStart(2, '0')}_${Math.round(at * 100)}`);
        if (i === 26) info('strike');
      }
      info('end');
    },
    stagger() {
      spawn(7); m.attackCd = 9; run(1.2, () => aim()); S.cd = 0; S.loaded.fill(true); aim(1.8); run(0.05); aim(1.8);
      const ok = fps.fire(); log('fired ' + ok + ' stagger=' + m.fpsStagger);
      for (let i = 0; i < 10; i++) { run(0.22, () => aim()); shot(`stagger_fp${i}`); if (i % 2 === 0) side(`stagger_s${i}`, 1.2, 6, 1.7); info('stagger' + i); }
    },
    standoff() {
      spawn(13); run(0.5, () => aim());
      bus.emit(EV.SHADE_BUBBLE, { position: new THREE.Vector3(P.x, P.y, P.z), radius: 9, ttl: 60 }); run(5, () => aim());
      for (let i = 0; i < 6; i++) { run(0.55, () => aim()); shot(`standoff_fp${i}`); if (i % 2 === 0) side(`standoff_s${i}`, 0.4, 6, 1.6); info('standoff' + i); }
    },
    leaving() {
      spawn(7); m.attackCd = 20; run(1.0, () => aim()); m.leave('truce');
      for (let i = 0; i < 10; i++) { run(0.28, () => aim()); shot(`leave_fp${i}`); info('leave' + i); if (m.removing) break; }
      m = null; spawn(6); m.attackCd = 20; run(1.0, () => aim()); m.setState('resolved', { reason: 'answered' });
      for (let i = 0; i < 9; i++) { run(0.45, () => aim()); side(`bow_s${i}`, 0.7, 6, 1.9); }
    },
    others() { // the quiet states, a picture or two each
      spawn(30, 0, { state: 'omen', omenDur: 1 }); run(0.5, () => aim()); info('omen'); shot('omen_a'); run(0.8, () => aim()); info('omen2'); shot('omen_b');
      spawn(24, 0, { state: 'sighting' }); run(1.5, () => aim()); info('sighting'); shot('sighting_a'); run(1.5, () => aim()); info('sighting2'); shot('sighting_b');
      spawn(9, 0, { state: 'approach' }); run(4.5, () => aim()); info('riddle'); shot('riddle_fp'); side('riddle_side', 0.5, 5, 1.8);
      run(0.6, () => aim()); shot('riddle_fp2');
    },
    smooth() { // walk, hunt, sweep at 60 frames a second against a plain backdrop, close: skirt and veil
      const mini = new THREE.Scene(); mini.background = new THREE.Color(0x8d99a6);
      mini.add(new THREE.HemisphereLight(0xcfdcff, 0x6a5030, 1.1)); const sun = new THREE.DirectionalLight(0xfff0d0, 2.0); sun.position.set(3, 6, 4); mini.add(sun);
      const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
      const film = (tag, seconds) => {
        const home0 = m.group.parent;
        for (let i = 0; i < Math.round(seconds * 60); i++) {
          run(1 / 60, () => aim());
          mini.add(m.group);
          const a = m.yaw + 1.15;
          cam.position.set(m.pos.x + Math.sin(a) * 5.2, m.pos.y + 1.35, m.pos.z + Math.cos(a) * 5.2); cam.lookAt(m.pos.x, m.pos.y + 1.35, m.pos.z);
          renderer.setRenderTarget(null); renderer.render(mini, cam); save(`${tag}_${String(i).padStart(4, '0')}`);
          home0.add(m.group);
        }
        info(tag);
      };
      const free = () => { m.attackCd = 99; };
      spawn(30); free(); run(1.0, () => { aim(); free(); }); film('walk', 2.5);
      spawn(40); free(); run(0.3, () => aim()); const away = C.yaw; C.yaw += Math.PI; run(2.2, free); C.yaw = away;
      m.lookedAt = false; film('hunt', 0);
      { const keep = aim; const back = () => { keep(); C.yaw += Math.PI; }; const home0 = m.group.parent;
        for (let i = 0; i < 150; i++) {
          run(1 / 60, () => { back(); free(); });
          mini.add(m.group); const a = m.yaw + 1.15;
          cam.position.set(m.pos.x + Math.sin(a) * 5.2, m.pos.y + 1.35, m.pos.z + Math.cos(a) * 5.2); cam.lookAt(m.pos.x, m.pos.y + 1.35, m.pos.z);
          renderer.render(mini, cam); save(`hunt_${String(i).padStart(4, '0')}`); home0.add(m.group);
        }
        info('hunt'); }
      spawn(3.7); m.attackCd = 0; run(1 / 60, () => aim()); film('sweep', 2.2);
    },
    legs() { // walk, then walk into hunt, every frame at 60 a second, from the side and from the front, close on the skirt
      const mini = new THREE.Scene(); mini.background = new THREE.Color(0x8d99a6);
      mini.add(new THREE.HemisphereLight(0xcfdcff, 0x6a5030, 1.1)); const sun = new THREE.DirectionalLight(0xfff0d0, 2.0); sun.position.set(3, 6, 4); mini.add(sun);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x6f675a })); mini.add(floor);
      const cam = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 100);
      const view = (name, a, d) => {
        cam.position.set(m.pos.x + Math.sin(m.yaw + a) * d, m.pos.y + 1.0, m.pos.z + Math.cos(m.yaw + a) * d); cam.lookAt(m.pos.x, m.pos.y + 0.85, m.pos.z);
        renderer.setRenderTarget(null); renderer.render(mini, cam); save(name);
      };
      spawn(34); run(1.2, () => { aim(); m.attackCd = 99; });
      const host = m.group.parent;
      for (let i = 0; i < 240; i++) { // 1.5 s watched (walk), then the player turns away (hunt)
        run(1 / 60, () => { aim(); if (i >= 90) C.yaw += Math.PI; m.attackCd = 99; });
        floor.position.set(m.pos.x, m.pos.y, m.pos.z); mini.add(m.group);
        const n = String(i).padStart(4, '0'); view('side_' + n, 1.57, 4.6); view('front_' + n, 0.12, 4.6);
        host.add(m.group);
        if (i % 30 === 0) info('legs' + i);
      }
    },
    reel() { // the player's view, every frame at 60 a second: sweep, stagger, leaving
      let n = 0;
      const rec = (sec, each) => { for (let i = 0; i < Math.round(sec * 60); i++) { run(1 / 60, () => each?.(i)); shadows.lastHook = -1; draw(true); save('reel_' + String(n++).padStart(4, '0')); each?.after?.(i); } };
      // walk, walk into hunt, hunt, seen by the player at 4 m (she is filmed running while the game has him looking away)
      spawn(8); m.attackCd = 99;
      const keep = () => { P.x = m.pos.x + Math.sin(m.yaw) * 4; P.z = m.pos.z + Math.cos(m.yaw) * 4; P.y = ground.height(P.x, P.z); m.percep.aware = 1; m.percep.lostFor = 0; m.percep.lastX = P.x; m.percep.lastZ = P.z; };
      const tick = (away) => { keep(); run(1 / 60, () => { aim(1.55); if (away) C.yaw += Math.PI; m.attackCd = 99; }); keep(); };
      for (let i = 0; i < 70; i++) tick(false);
      for (let i = 0; i < 240; i++) {
        tick(i >= 90);
        // no step here: the game keeps the gaze of the last one, only the picture is turned on her
        camera.position.set(P.x, P.y + 1.62, P.z); camera.lookAt(m.pos.x, m.pos.y + 1.55, m.pos.z); camera.updateMatrixWorld(true);
        shadows.lastHook = -1; draw(true); save('reel_' + String(n++).padStart(4, '0'));
        if (i % 40 === 0) { info('wh' + i); log(`wh aware=${m.percep.aware.toFixed(2)} lost=${m.percep.lostFor.toFixed(1)} looked=${m.lookedAt} speed=${m.speed.toFixed(2)} state=${m.state} inW=${ground.height(m.pos.x, m.pos.z).toFixed(2)}`); }
      }
      info('walkhunt ' + n);
      spawn(3.7); m.attackCd = 0; aim(1.85); settle(); rec(2.4, () => { if (m.state === 'attack' && m.stateT < 0.3) aim(1.85); }); info('sweep ' + n);
      spawn(6.5); m.attackCd = 9; run(1.0, () => aim()); S.cd = 0; S.loaded.fill(true); aim(1.8); run(0.05); aim(1.8); log('fired ' + fps.fire() + ' stagger=' + m.fpsStagger);
      settle();
      for (let k = 0; k < 9; k++) { rec(0.3, () => aim()); side('stg_' + k, 1.57, 4.6, 1.4); info('stg' + k); }
      spawn(6.5); m.attackCd = 20; run(0.8, () => aim()); settle(); m.leave('truce'); rec(2.6, () => { if (m && !m.removing) aim(); }); info('leave ' + n);
    },
    face() {
      spawn(3); m.attackCd = 99; run(1.0, () => { aim(2.8); m.attackCd = 99; }); aim(2.7); shot('face_3m'); info('face');
      const keep = camera.position.clone(), rot = camera.rotation.clone();
      for (const [n, a] of [['face_a', 0.1], ['face_b', 0.8]]) {
        settle(); camera.position.set(m.pos.x + Math.sin(m.yaw + a) * 1.5, m.pos.y + 2.85, m.pos.z + Math.cos(m.yaw + a) * 1.5); camera.lookAt(m.pos.x, m.pos.y + 2.9, m.pos.z); camera.updateMatrixWorld(true);
        shadows.lastHook = -1; draw(false); save(n);
      }
      camera.position.copy(keep); camera.rotation.copy(rot); camera.updateMatrixWorld(true);
    },
    perf() {
      spawn(5); m.attackCd = 99; run(2, () => { aim(); m.attackCd = 99; });
      const rig = m.rig, N = 600;
      let a = performance.now(); for (let i = 0; i < N; i++) rig.tick(1 / 60, t + i / 60, m._ctl); const cpu = (performance.now() - a) / N;
      rig.tick(1 / 60, t, m._ctl);
      const gl = renderer.getContext(), px = new Uint8Array(4), on = [], off = [];
      step(1e-4);
      for (let i = 0; i < 60; i++) {
        m.group.visible = i % 2 === 0; const b = performance.now(); for (let k = 0; k < 4; k++) draw(true); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); (i % 2 ? off : on).push((performance.now() - b) / 4);
      }
      m.group.visible = true;
      const med = (x) => x.sort((p, q) => p - q)[x.length >> 1], mean = (x) => x.reduce((p, q) => p + q, 0) / x.length;
      log(`PERF cpu rig.tick ${cpu.toFixed(3)} ms; frame with ${med(on).toFixed(2)}/${mean(on).toFixed(2)} without ${med(off).toFixed(2)}/${mean(off).toFixed(2)} ms (median/mean) lod=${rig.lod} canvas ${canvas.width}x${canvas.height}`);
    },
  };
  for (const name of list) {
    const b = performance.now();
    try { SC[name](); } catch (e) { log(`ERR ${name}: ${e.message} ${String(e.stack).slice(0, 400)}`); }
    await Promise.all(wait.splice(0));
    log(`done ${name} ${((performance.now() - b) / 1000).toFixed(1)} s`);
  }
}
