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
  const up = boss.update; boss.update = (dt) => { const t0 = performance.now(); up(dt); const ms = performance.now() - t0; if (core.st !== 'dormant') { cost += ms; frames++; worst = Math.max(worst, ms); } };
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
    const n0 = ev.length; core.want = k; core.wantT = 0; core.gap = 0; core.hold = 0;
    const began = await run(9, () => core.act?.name === k || (!core.act && !core.want && ((core.want = k), false)));
    const ok = began && (await run(7, () => !!seen('eyes', n0)));
    await run(0.3); shot(tag + '_1warn');
    const C0 = boss.cfg;
    const hitAt = k === 'grab' ? 3.36 : k === 'leap' ? core.act?.clip.land + 0.08 : k === 'whip' ? 2.22 : 1.55;
    await run(5, () => !core.act || core.act.t >= hitAt); shot(tag + '_2hit');
    if (k === 'whip') { await run(5, () => !core.act || core.act.t >= 4.1); shot(tag + '_2bhit'); }
    await run(5, () => !core.act || core.act.t >= core.act.openEnd - 0.5); shot(tag + '_3open');
    check(ok && !!seen('cue', n0), `${tag}: eyes, strike, open (${C0.name})`);
  };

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
    await run(2, () => core.t >= 1.5); shot('defeat_1knee'); await run(4, () => core.t >= 4.6); shot('defeat_2bow'); await run(4, () => core.t >= 6.1); shot('defeat_3empty'); await run(4, () => core.st === 'done'); await run(0.6);
    { const m = boss.moves.bones.head.matrixWorld.elements, h = camera.position.clone().set(m[12], m[13], m[14]), dx = h.x - P.x, dz = h.z - P.z, l = Math.hypot(dx, dz); P.x = h.x - (dx / l) * 2.6; P.z = h.z - (dz / l) * 2.6; step(1 / 60); autoAim = false; [C.yaw, C.pitch] = aimAt(h); step(1e-4); [C.yaw, C.pitch] = aimAt(h); shot('defeat_4mask'); autoAim = true; }
    check(core.st === 'done' && boss.remains && quest.state.jester, 'the mask remains, saved as beaten');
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
    filming = true;
    if (film === 1) {
      await entrance();
      await run(3, () => !core.out.eyes && !core.act); await shoot(); await run(0.8);
      for (const k of ['grab', 'leap']) { await attack(k); if (core.vulnerable()) await shoot(); await run(0.4); if (core.vulnerable()) await shoot(); await run(3, () => !core.act); }
    } else {
      filming = false; await entrance(); filming = true;
      await attack('whip'); await run(3, () => !core.act); core.hp = core.cfg.hp * 0.5 + 10; core.want = 'leap'; core.gap = 0; await run(9, () => core.vulnerable()); await shoot();
      await run(14, () => core.phase === 2 && core.st === 'fight'); await attack('cart'); await run(3, () => !core.act);
      core.hp = 10; core.want = 'whip'; core.gap = 0; await run(12, () => core.vulnerable()); await shoot(); await run(9.5);
    }
    filming = false;
  }
  await Promise.all(wait);
  await log(`cost per frame: mean ${(cost / Math.max(1, frames)).toFixed(2)} ms, worst ${worst.toFixed(1)} ms over ${frames} frames (boss.update, capped machine)`);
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
