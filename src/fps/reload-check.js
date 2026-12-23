/**
 * In-page check of the reload against everything that can interrupt it: demo.html?fpsdbg=rlcheck (also with &gun=v1 or &revolver).
 * Prints one line per case to the console: the ammo count, and the largest one-frame jump of anything seen on screen.
 */
import * as THREE from 'three';

export function rlCheck({ fxState, S, C, P, step, fire, reload, tonic, reset, resume, pause, die, setAim, state, vm, vmCam, camera, root, cfg, mag, energy }) {
  const out = (s) => console.warn('[rlcheck] ' + s);
  const ammo = () => S.loaded.filter(Boolean).length;
  const v = new THREE.Vector3(), inv = new THREE.Matrix4();
  const parts = () => ({ trigger: [root.getObjectByName('arcflare') || root, [0, 0.0165, -0.039]], muzzle: [root.getObjectByName('arcflare') || root, [0, 0.05, -0.19]], handL: [root.getObjectByName('hand_L'), [0, 0, 0]], handR: [root.getObjectByName('hand_R'), [0, 0, 0]] });
  /** camera-space positions, and whether each is inside the picture */
  function probe() {
    vm.position.copy(camera.position); vm.quaternion.copy(camera.quaternion); vm.updateMatrixWorld(true); inv.copy(vm.matrixWorld).invert();
    const res = {};
    for (const [k, [o, p]] of Object.entries(parts())) { if (!o) continue; v.fromArray(p).applyMatrix4(o.matrixWorld).applyMatrix4(inv); const h = -v.z * Math.tan(cfg.vmFov * Math.PI / 360); res[k] = { p: v.clone(), seen: -v.z > 0.01 && Math.abs(v.y) < h && Math.abs(v.x) < h * 16 / 9 }; }
    return res;
  }
  let prev = null, worst = {};
  const frame = () => { step(1 / 60); const now = probe(); if (prev) for (const k in now) if (now[k].seen || prev[k].seen) worst[k] = Math.max(worst[k] || 0, now[k].p.distanceTo(prev[k].p)); prev = now; };
  const run = (sec) => { for (let i = 0; i < Math.round(sec * 60); i++) frame(); };
  const finish = () => { let i = 0; while (S.reload && i++ < 600) frame(); run(0.4); };
  const jumps = () => Object.entries(worst).map(([k, d]) => `${k}=${(d * 100).toFixed(1)}`).join(' ');
  const setup = (rounds) => { setAim(false); reset(); resume(); S.perk = null; S.autoReload = 0; state.player.hp = 60; for (let i = 0; i < mag; i++) S.loaded[i] = i < rounds; prev = null; run(1.0); worst = {}; prev = probe(); };
  const fails = [];
  const expect = (label, ok, extra = '') => { if (!ok) fails.push(label); out(`${ok ? 'ok  ' : 'FAIL'} ${label} ammo=${ammo()} jump(cm) ${jumps()} ${extra}`); };

  // after an interrupt that stops or freezes the reload: within 0.25 s no effect is on screen and no reload sound is left running
  const quiet = (label, extra = '') => { const q = fxState(); expect(`${label} quiet`, !q.fx && !q.sound, `effects=${q.fx ? 'VISIBLE' : 'off'} sound=${q.sound ? 'RUNNING' : 'stopped'} ${extra}`); };
  const variants = energy ? [['full', 0], ['short', 5]] : [['cylinder', 3]];
  for (const [name, rounds] of variants) {
    setup(rounds); reload(); let n = 0; while (S.reload && n++ < 600) frame(); run(0.4);
    expect(`${name} uninterrupted`, ammo() === mag, `took ${(n / 60).toFixed(2)}s`);
    for (const at of [0.1, 0.3, 0.45, 0.65, 0.9, 1.15, 1.4, 1.75]) {
      if (energy && at > (name === 'full' ? 2.2 : 1.2)) continue;
      for (const act of ['fire', 'sprint', 'tonic', 'pause', 'death', 'again', 'aim']) {
        setup(rounds); if (!reload()) { fails.push('reload refused'); continue; }
        while (S.reload && S.reload.t < at) frame();
        const before = ammo(), t0 = S.reload?.t; worst = {}; let note = '', want = mag;
        if (act === 'fire') { const did = fire(); note = did ? 'fired' : 'refused'; if (did) want = S.reload ? mag : before - 1; frame(); if (did) { run(0.5); want = before - 1; } }
        else if (act === 'sprint') { for (let i = 0; i < 30; i++) { P.sprint = true; P.speed = 6; P.grounded = true; P.phase = i * 0.35; frame(); } P.sprint = false; P.speed = 0; P.phase = 0; }
        else if (act === 'tonic') { tonic(); note = 'hp=' + Math.round(state.player.hp); }
        else if (act === 'pause') { pause(true); const a = probe(); run(0.5); const b = probe(); const slid = a.trigger.p.distanceTo(b.trigger.p); quiet(`${name} pause@${at}`); note = 'held=' + (S.reload?.t === t0 && slid < 0.01) + ' idle-drift-cm=' + (slid * 100).toFixed(2); if (note.startsWith('held=false')) fails.push('pause moved'); resume(); }
        else if (act === 'death') { die(); const tD = S.reload?.t; run(0.25); quiet(`${name} death@${at}`); run(0.25); note = 'frozen=' + (S.reload?.t === tD); reset(); resume(); state.player.hp = 60; prev = null; frame(); want = mag; }
        else if (act === 'again') { const r = reload(); note = 'second=' + r + ' same=' + (S.reload?.t === t0); if (r) fails.push('second reload accepted'); }
        else { setAim(true); }
        finish();
        // the revolver keeps its old rule: firing cuts the reload short and the remaining rounds go in at once
        expect(`${name} ${act}@${at}`, (!energy && act === 'fire' ? ammo() >= before - 1 && ammo() <= mag : ammo() === want) && !fxState().fx, note); setAim(false);
      }
    }
    // retry / weapon reset at any moment, the gun or the cell in mid-air: everything back in the hand, quiet
    for (const at of [0.1, 0.3, 0.45, 0.65, 0.9, 1.15, 1.4, 1.75]) {
      if (at > (name === 'full' ? 2.2 : 1.2)) continue;
      setup(rounds); const hold = probe(); reload(); while (S.reload && S.reload.t < at) frame();
      const flew = probe().muzzle.p.distanceTo(hold.muzzle.p);
      reset(); resume(); run(0.25); quiet(`${name} reset@${at}`);
      const now = probe(), off = Math.max(now.muzzle.p.distanceTo(hold.muzzle.p), now.trigger.p.distanceTo(hold.trigger.p), now.handR.p.distanceTo(hold.handR.p));
      expect(`${name} reset@${at} gun in hand`, !S.reload && off < 0.01, `was ${(flew * 100).toFixed(1)} cm away, now ${(off * 100).toFixed(2)} cm from the hold`);
    }
    // a shot that cuts the end of the reload short
    { setup(rounds); reload(); const end = S.reload.end; while (S.reload && S.reload.t < end * 0.86) frame(); const did = fire(); run(0.25); expect(`${name} cut by a shot`, did && !S.reload && !fxState().fx && !fxState().sound, 'fired=' + did); }
    // aimed from the start
    setup(rounds); setAim(true); run(0.8); worst = {}; reload(); finish(); expect(`${name} aimed`, ammo() === mag, 'aimT=' + C.aimT.toFixed(2));
    // a faster-hands perk
    setup(rounds); S.perk = { reload: 1.5, aim: 1 }; reload(); let m = 0; while (S.reload && m++ < 600) frame(); run(0.4); expect(`${name} perk x1.5`, ammo() === mag, `took ${(m / 60).toFixed(2)}s`); S.perk = null;
  }
  // the last shot reloads on its own
  setup(1); const shot = fire(); run(0.45); const began = !!S.reload; finish(); expect('auto-reload on the last shot', shot && began && ammo() === mag);
  out(fails.length ? 'FAILED: ' + [...new Set(fails)].join(', ') : 'ALL OK');
}
