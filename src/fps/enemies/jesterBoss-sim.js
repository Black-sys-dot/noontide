/** Test only: ?shot&fpsdbg=bossrun drives the real game through the jester fight with fixed steps and logs "[boss] ok" lines.
 *  &stills saves frames from the player's view; &film=1|2 saves every frame of a scripted part (scripts/jestershot.mjs). */
export async function bossSim(o) {
  const { Q, fps, P, C, state, step, draw, canvas, shadows, camera } = o;
  const film = +(Q.get('film') || 0), stills = Q.has('stills');
  const log = (s) => { console.warn('[boss] ' + s); return fetch('/__shot_log?' + encodeURIComponent('[boss] ' + s)).catch(() => {}); };
  addEventListener('error', (e) => log('FAIL page error ' + e.message));
  const check = (ok, what) => log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  await Promise.race([fps.ready, new Promise((r) => setTimeout(r, 15000))]);
  const boss = fps.boss, quest = fps.quest, core = boss.core, S = fps.S;
  check(await boss.load(), 'model loaded and warmed');
  const ev = []; boss.listen((name, a, b) => ev.push({ name, a, b, t: T }));
  let T = 0, cost = 0, worst = 0, frames = 0, filming = false, nFrame = 0, god = true, autoAim = true;
  const spikes = []; const up = boss.update; boss.update = (dt) => { const t0 = performance.now(); up(dt); const ms = performance.now() - t0; if (core.st !== 'dormant') { cost += ms; frames++; worst = Math.max(worst, ms); if (ms > 2.5) spikes.push([ms, `${core.st}/${core.out.mode}@${(core.out.clipT ?? core.t).toFixed(1)}`]); } };
  const wait = [];
  const send = (name, q) => { wait.push(fetch('/__shot_frame?name=' + name + '.jpg', { method: 'POST', body: canvas.toDataURL('image/jpeg', q).split(',')[1] })); };
  const paint = () => { draw(true); };
  const bone = (n) => boss.moves.bones[n].getWorldPosition(camera.position.clone());
  const aimAt = (v) => { const dx = v.x - camera.position.x, dy = v.y - camera.position.y, dz = v.z - camera.position.z; return [Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))]; };
  let look = 'him';
  const turn = (k) => {
    if (!autoAim || !boss.loaded || !core.out.visible) return;
    const [y, p] = aimAt(bone('spine2')); let ty = y, tp = Math.max(-0.25, Math.min(0.35, p));
    if (look === 'away') { ty = y + Math.PI * 0.75; tp = -0.05; }
    const d = Math.atan2(Math.sin(ty - C.yaw), Math.cos(ty - C.yaw)); C.yaw += d * k; C.pitch += (tp - C.pitch) * k;
  };
  const tick = async (dt = 1 / 60) => {
    T += dt; turn(filming ? 0.12 : 1); step(dt); if (god) state.player.hp = 100;
    if (filming) { if (nFrame % 60 === 0) shadows.foreignT = 0; shadows.lastHook = -1; paint(); send('f' + String(nFrame++).padStart(5, '0'), 0.85); if (wait.length > 40) await Promise.all(wait.splice(0)); }
  };
  const run = async (sec, until) => { for (let i = 0; i < Math.round(sec * 60); i++) { if (until?.()) return true; await tick(); } return until ? until() : true; };
  const shot = (name) => { if (!stills) return; step(1e-4); shadows.foreignT = 0; for (let i = 0; i < 3; i++) { shadows.lastHook = -1; draw(false); } shadows.lastHook = -1; paint(); send(name, 0.88); };
  const seen = (name, from) => ev.slice(from).find((e) => e.name === name);
  /** wait for a clean shot at him, then fire once */
  const shoot = async (at = 'spine2') => { await run(8, () => S.cd <= 0 && !S.reload); turn(1); step(1e-4); [C.yaw, C.pitch] = aimAt(bone(at)); step(1e-4); [C.yaw, C.pitch] = aimAt(bone(at)); return fps.fire(); };

  const begin = () => {
    quest.begin(); quest.jump('ridge'); const a = boss.cfg.arena; quest.place(a.x + 27, a.z, a, -0.02);
    S.cap = true; S.started = true; S.paused = false; window.__fpsPaused = false; quest.state.persist = false;
  };
  if (film === 2) await soundFile(log);
  begin();
  const entrance = async () => {
    const n0 = ev.length;
    check(await run(3, () => core.st === 'enter'), 'encounter triggers at the field');
    look = 'him'; await run(0.5); shot('ent0_far');
    for (let k = 1; k <= 3; k++) {
      look = 'him'; await run(1.1); look = 'away'; const moved = await run(3, () => core.step >= k); await run(0.3); look = 'him'; await run(filming ? 0.7 : 0.2); shot('ent' + k + '_closer');
      check(moved, `look away and back: step ${k}, he stands ${Math.hypot(core.x - P.x, core.z - P.z).toFixed(0)} m off`);
    }
    await run(4, () => !!seen('eyes', n0)); await run(0.45); shot('ent4_eyes');
    check(await run(4, () => core.st === 'fight'), `fight begins (entrance ${(T).toFixed(1)} s)`);
  };
  const attack = async (k, tag = k) => {
    await run(9, () => !core.act && core.st === 'fight');
    const n0 = ev.length; core.want = k; core.wantT = 0; core.gap = 0; core.hold = 0; core.wait = 0;
    if (k === 'leap' || k === 'cart') { const A = boss.cfg.arena; core.x = A.x - 5; core.z = A.z; core.hop = null; P.x = A.x + 3; P.z = A.z; }      // room for a long one: both well inside the field
    const began = await run(9, () => core.act?.name === k || (!core.act && !core.want && ((core.want = k), false)));
    const ok = began && (await run(7, () => !!seen('eyes', n0)));
    await run(0.3); shot(tag + '_1warn');
    const C0 = boss.cfg;
    const hitAt = k === 'grab' ? 3.36 : k === 'leap' ? core.act?.clip.land + 0.08 : k === 'whip' ? 2.22 : 1.55;
    await run(5, () => !core.act || core.act.t >= hitAt); shot(tag + '_2hit');
    if (k === 'whip') { await run(5, () => !core.act || core.act.t >= 4.1); shot(tag + '_2bhit'); }
    await run(5, () => !core.act || core.act.t >= core.act.openEnd - 0.5); shot(tag + '_3open');
    check(ok && !!seen('cue', n0), `${tag}: eyes, strike, open (began ${!!began}, eyes ${!!seen('eyes', n0)}, attacks ${ev.slice(n0).filter((e) => e.name === 'attack').map((e) => e.a)})`);
  };

  /** the filmed player: strafes, keeps a sensible distance, steps out of each attack when the eyes light, aims before firing */
  async function playFilm() {
    filming = true; autoAim = true; boss.cfg.p2.combo = 0;      // (one thing at a time on film)
    const v = { x: 0, z: 0 }; let want = 7, side = 1, dodge = null, shots = 0, cool = 0, shooting = true, moving = true;
    const move = (dt) => {
      const A = boss.cfg.arena, dx = core.x - P.x, dz = core.z - P.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d; let tx = 0, tz = 0;
      if (dodge && (dodge.t -= dt) <= 0) dodge = null;
      if (moving && core.st !== 'enter' && core.st !== 'done' && core.st !== 'defeat') {
        if (dodge) { tx = dodge.x * dodge.v; tz = dodge.z * dodge.v; }
        else { const k = Math.max(-1, Math.min(1, (d - want) * 0.8)); tx = -uz * side * 1.3 + ux * k * 3; tz = ux * side * 1.3 + uz * k * 3; }
        if (Math.hypot(P.x - A.x, P.z - A.z) > 20) { tx += (A.x - P.x) * 0.15; tz += (A.z - P.z) * 0.15; }
      }
      const m = Math.min(1, (12 * dt) / (Math.hypot(tx - v.x, tz - v.z) || 1e-3)); v.x += (tx - v.x) * m; v.z += (tz - v.z) * m; P.vx = v.x; P.vz = v.z;
    };
    const frame = async () => {
      const dt = 1 / 60; move(dt); cool -= dt;
      if (shooting && core.vulnerable() && cool <= 0 && S.cd <= 0 && !S.reload && (!core.act || core.act.t > 0.5)) { const [y] = aimAt(bone('spine2')); if (Math.abs(Math.atan2(Math.sin(y - C.yaw), Math.cos(y - C.yaw))) < 0.04) { fps.fire(); cool = 0.55; shots++; } }
      if (!core.act) core.wait = 0;
      await tick(dt);
    };
    const play = async (sec, until) => { for (let i = 0; i < Math.round(sec * 60); i++) { if (until?.()) return true; await frame(); } return until ? until() : true; };
    const step2 = (dist, away) => { const dx = core.x - P.x, dz = core.z - P.z, d = Math.hypot(dx, dz) || 1; side = -side; dodge = away ? { x: -dx / d * 0.75 - dz / d * side * 0.66, z: -dz / d * 0.75 + dx / d * side * 0.66, v: 5, t: dist } : { x: -dz / d * side, z: dx / d * side, v: 4.5, t: dist }; };
    const act = async (k, range) => {
      want = range; await play(1.2, () => !core.act && Math.abs(Math.hypot(core.x - P.x, core.z - P.z) - range) < 1.2);
      const n0 = ev.length; core.want = k; core.wantT = 0; core.gap = 0;
      for (let i = 0; i < 600 && !seen('attack', n0); i++) { if (!core.act) { core.want = k; core.gap = 0; } await frame(); }
      await play(3, () => !!seen('eyes', n0)); await play(0.22);
      if (k === 'grab') step2(0.7); else if (k === 'leap') step2(0.9, true); else if (k === 'cart') step2(0.8);
      else { step2(0.9, true); await play(3, () => (core.act?.t ?? 9) > 3.3); step2(0.6); }
      core.gap = 2; await play(8, () => !core.act && !core.hop); core.gap = 2;
      check(!!seen('attack', n0), `film: ${k}`);
    };
    // entrance: look at him, away, back - three times
    await play(2.2, () => core.st === 'enter');
    for (let n = 1; n <= 3; n++) { look = 'him'; await play(1.0); look = 'away'; await play(3, () => core.step >= n); await play(0.25); look = 'him'; }
    await play(6, () => core.st === 'fight'); core.gap = 3;
    shooting = false; await play(0.4); { const [y, p] = aimAt(bone('spine2')); C.yaw = y; C.pitch = p; } if (!core.out.eyes) { fps.fire(); } await play(0.8); shooting = true;
    await act('grab', 4.3); await act('leap', 8); await act('whip', 4.2);
    core.hp = core.cfg.hp * 0.5 + 10; shooting = true; core.gap = 9; want = 6;
    { const n0 = ev.length; core.want = 'leap'; core.gap = 0; for (let i = 0; i < 900 && !seen('tear', n0); i++) { if (!core.act && core.st === 'fight') { core.want = 'leap'; core.gap = 0; want = 7; } await frame(); } }
    await play(10, () => core.phase === 2 && core.st === 'fight'); core.gap = 2;
    await act('cart', 7.5);
    core.hp = 10; await act('leap', 8);
    for (let i = 0; i < 600 && core.st === 'fight'; i++) { if (!core.act && !core.hop) { core.want = 'whip'; core.gap = 0; } await frame(); }
    await play(9, () => core.st === 'done');
    // walk up to what is left
    const h = () => boss.moves.bones.head.getWorldPosition(camera.position.clone());
    autoAim = false;
    for (let i = 0; i < 380; i++) { const q = h(), dx = q.x - P.x, dz = q.z - P.z, d = Math.hypot(dx, dz); const sp = d > 2.8 ? Math.min(2.4, (d - 2.8) * 3) : 0; P.vx = (dx / d) * sp; P.vz = (dz / d) * sp; const [y, p] = aimAt(q), e = Math.atan2(Math.sin(y - C.yaw), Math.cos(y - C.yaw)); C.yaw += e * 0.08; C.pitch += (p - C.pitch) * 0.08; await tick(); }
    check(boss.remains && boss.heapShown, `film: defeat, heap shown (${shots} shots)`);
  }

  if (!film) {
    await entrance();
    // performing: the bullet rings off
    await run(3, () => !core.out.eyes && !core.act); const hp0 = core.hp; await shoot(); await run(0.12); shot('ring_blackeyes'); check(boss.lastHit === 'ring' && core.hp === hp0, `black eyes: bullet rings off (${boss.lastHit})`);
    for (const k of ['grab', 'leap', 'whip']) await attack(k);
    await run(8, () => !core.act); core.want = 'leap'; core.gap = 0; await run(9, () => core.vulnerable()); const hp1 = core.hp; await shoot(); await run(0.08); check(boss.lastHit === 'hit' && core.hp < hp1, `lit eyes: hit for ${(hp1 - core.hp)}`);
    // the player is hit when he does not move
    const h0 = ev.filter((e) => e.name === 'hitPlayer').length; check(h0 > 0, `standing still he gets hit (${h0} hits so far)`);
    core.hp = core.cfg.hp * 0.5 + 10; await run(8, () => !core.act); core.want = 'whip'; core.gap = 0; await run(9, () => core.vulnerable()); await shoot();
    check(await run(9, () => core.st === 'tear'), 'half health: the horn tears');
    await run(1.8, () => core.t >= 1.8); shot('tear_1pull'); await run(3, () => core.t >= 3.1); shot('tear_2torn'); await run(3, () => core.t >= 3.7); shot('tear_3straw'); await run(3, () => core.t >= 5.9); shot('tear_4after');
    const hpT = core.hp; await shoot(); check(core.hp === hpT, 'no damage while the horn tears');
    check(await run(5, () => core.st === 'fight' && core.phase === 2), 'phase two');
    look = 'him'; const [, ] = [0, 0]; await run(0.2); if (boss.moves.horn.position) { autoAim = false; const h = boss.moves.horn.position; [C.yaw, C.pitch] = aimAt(h); step(1e-4); [C.yaw, C.pitch] = aimAt(h); shot('tear_5horn_in_wheat'); autoAim = true; }
    await attack('cart'); await attack('leap', 'p2leap');
    check(ev.filter((e) => e.name === 'tear').length === 1, 'phase change exactly once');
    // defeat
    await run(9, () => !core.act); core.hp = 10; core.want = 'grab'; core.gap = 0; await run(12, () => core.vulnerable()); await shoot();
    check(await run(2, () => core.st === 'defeat'), 'defeat'); const d0 = core.t; void d0;
    await run(2, () => core.t >= 1.5); shot('defeat_1knee'); await run(4, () => core.t >= 4.6); shot('defeat_2bow'); await run(4, () => core.t >= 6.1); shot('defeat_3empty'); await run(4, () => core.t >= 6.28); shot('defeat_3burst'); await run(4, () => core.t >= 6.75); shot('defeat_3after'); await run(4, () => core.st === 'done'); await run(0.6);
    { const m = boss.moves.bones.head.matrixWorld.elements, h = camera.position.clone().set(m[12], m[13], m[14]), dx = h.x - P.x, dz = h.z - P.z, l = Math.hypot(dx, dz); P.x = h.x - (dx / l) * 2.6; P.z = h.z - (dz / l) * 2.6; step(1 / 60); autoAim = false; [C.yaw, C.pitch] = aimAt(h); step(1e-4); [C.yaw, C.pitch] = aimAt(h); shot('defeat_4mask'); autoAim = true; }
    check(core.st === 'done' && boss.remains && quest.state.jester, 'the mask remains, saved as beaten');
    check(boss.heapShown, 'the heap of cloth lies where he fell');
    { const at = JSON.parse(JSON.stringify(quest.state.jesterAt)); boss.reset(); quest.state.jester = false; await tick(); check(!boss.heapShown, 'new run: heap gone'); core.setDefeated(); quest.state.jester = true; quest.state.jesterAt = at; await tick(); check(boss.heapShown && boss.remains && boss.hornLies === !!at.horn, `after loading: heap, mask and horn lie again (horn ${!!at.horn})`); shot('defeat_5loaded'); }
    await run(1); check(core.st === 'done', 'does not come back in this run');
    // a new run, and dying
    god = true; begin(); await run(1); check(await run(2, () => core.st === 'enter'), 'new game: he is there again');
    check(await run(30, () => core.st === 'fight'), 'entrance also finishes for one who never looks away');
    god = false; state.player.hp = 8; core.want = 'grab'; core.gap = 0; await run(20, () => S.dead); check(S.dead, 'he can kill the player (normal death flow)');
    document.getElementById('fpsRetry').click(); S.paused = false; window.__fpsPaused = false; god = true; step(1 / 60);
    check(core.st !== 'fight' && core.hp === core.cfg.hp && core.phase === 1, `retry: encounter from the beginning (${core.st})`);
    check(await run(3, () => core.st === 'enter'), 'and the entrance plays again');
    P.x = boss.cfg.arena.x + 75; await run(0.2); const left = core.st === 'leave'; await run(3); check(left && core.st === 'dormant' && !quest.state.jester, 'flee beyond 60 m: gone, main quest untouched');
    check(quest.state.stage === 'ridge', `quest stage still ${quest.state.stage}`);
    // end on a phase-two moment with the bar up (the page screenshot shows the HUD)
    begin(); await run(2, () => core.st === 'enter'); await run(30, () => core.st === 'fight'); core.hp = core.cfg.hp * 0.62; core.want = 'grab'; core.gap = 0; await run(14, () => core.vulnerable()); await run(0.5);
  } else {
    await playFilm();
    filming = false;
  }
  await Promise.all(wait);
  await log(`cost per frame: mean ${(cost / Math.max(1, frames)).toFixed(2)} ms, worst ${worst.toFixed(1)} ms over ${frames} frames (boss.update, capped machine)`);
  spikes.sort((a, b) => b[0] - a[0]); await log(`frames over 2.5 ms: ${spikes.length}; ${spikes.slice(0, 10).map(([m, w]) => `${m.toFixed(1)}:${w}`).join(' ')}`);
  await log(film ? `filmed ${nFrame} frames` : 'run done');
  boss.update = up; step(1e-4); shadows.lastHook = -1; paint();
}

/** every cue one after another into a wav (saved beside the frames), so the sounds can be judged and their peak measured */
async function soundFile(log) {
  const { createJesterAudio } = await import('./jesterBoss-audio.js');
  const probe = createJesterAudio(), len = probe.names.reduce((s, n) => s + probe.seconds(n) + 0.35, 0.3), sr = 44100;
  const ac = new OfflineAudioContext(2, Math.ceil(len * sr), sr), au = createJesterAudio({ offline: ac });
  let t = 0.2; const order = [];
  for (const n of au.names) { au.at(t); au.play(n, 3, 0, 1); order.push(`${n}@${t.toFixed(1)}`); t += au.seconds(n) + 0.35; }
  const buf = await ac.startRendering(), ch = [buf.getChannelData(0), buf.getChannelData(1)], n = buf.length, out = new DataView(new ArrayBuffer(44 + n * 4));
  const text = (at, s) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); text(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true); out.setUint32(24, sr, true); out.setUint32(28, sr * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); text(36, 'data'); out.setUint32(40, n * 4, true);
  let peak = 0; for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) { const v = Math.max(-1, Math.min(1, ch[c][i])); peak = Math.max(peak, Math.abs(v)); out.setInt16(44 + i * 4 + c * 2, v * 32767, true); }
  const bytes = new Uint8Array(out.buffer); let bin = ''; for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
  await fetch('/__shot_frame?name=sounds.wav', { method: 'POST', body: btoa(bin) });
  await log(`sounds: peak ${(20 * Math.log10(peak)).toFixed(1)} dBFS; ${order.join(' ')}`);
}
