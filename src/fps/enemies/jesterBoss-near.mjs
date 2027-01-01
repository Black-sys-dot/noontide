// 5 minutes each, uneven frame times: a player who stands, one who walks into him, one who circles, one who backs off
import { createBossCore, JESTER_CFG as C } from './jesterBoss-core.js';
import { clipFor } from '../../monsters/jesterClips.js';
const push = !process.argv.includes('nopush');
export function run(kind, phase, seed, secs = 300, log) {
  let q = seed; const rng = () => ((q = (q * 16807) % 2147483647) / 2147483647);
  let began = 0, lastK = ''; const core = createBossCore({ cfg: C, rng, emit: (e, a) => { if (e === 'attack') { began++; lastK = a; } }, clips: (k, d) => clipFor(k, d) });
  const A = C.arena, p = { x: A.x + 27, z: A.z, yaw: 0, crouch: 0, reloading: false };
  for (let t = 0; t < 40 && core.st !== 'fight'; t += 1 / 60) core.update(1 / 60, p);
  if (phase === 2) { core.hp = C.hp * 0.5; core.phase = 2; }
  let idle = 0, longest = 0, near = 99, nearIdle = 0, nearIdleMax = 0, since = 0, gap = 0, n = 0, worst = '';
  for (let t = 0; t < secs;) {
    const dt = 1 / 144 + rng() * (1 / 30 - 1 / 144); t += dt;
    let dx = core.x - p.x, dz = core.z - p.z, d = Math.hypot(dx, dz) || 1e-3; dx /= d; dz /= d;
    let vx = 0, vz = 0;
    if (kind === 'into') { if (d > 0.3) { vx = dx * 6; vz = dz * 6; } }
    else if (kind === 'circle') { vx = -dz * 3.5 + dx * (d - 4); vz = dx * 3.5 + dz * (d - 4); }
    else if (kind === 'back') { if (d < 12) { vx = -dx * 2.5; vz = -dz * 2.5; } }
    p.x += vx * dt; p.z += vz * dt;
    const h = Math.hypot(p.x - A.x, p.z - A.z); if (h > 29) { p.x = A.x + (p.x - A.x) * 29 / h; p.z = A.z + (p.z - A.z) * 29 / h; }
    p.yaw = Math.atan2(-(core.x - p.x), -(core.z - p.z));
    core.update(dt, p);
    // the view's soft push, as a rule: nobody stands inside him
    if (push) { const ex = p.x - core.x, ez = p.z - core.z, l = Math.hypot(ex, ez); if (l < 1.3 && l > 0.01) { const s = Math.min(1.3 - l, 9 * dt); p.x += (ex / l) * s; p.z += (ez / l) * s; } }
    const d2 = Math.hypot(p.x - core.x, p.z - core.z); near = Math.min(near, d2);
    since += dt; if (began > n) { n = began; gap = Math.max(gap, since); since = 0; }
    if (core.st === 'fight' && !core.act) { idle += dt; if (idle > longest) { longest = idle; worst = `t ${t.toFixed(1)} after ${lastK}`; } } else idle = 0;
    // "idle close": no attack running, not already springing away, nearer than `near`
    if (core.st === 'fight' && !core.act && !core.hop && d2 < C.near) { nearIdle += dt; nearIdleMax = Math.max(nearIdleMax, nearIdle); } else nearIdle = 0;
  }
  return { began, longest, near, nearIdleMax, gap, worst };
}
if (process.argv[1].endsWith('near.mjs')) for (const kind of ['stand', 'into', 'circle', 'back']) for (const phase of [1, 2]) {
  const r = run(kind, phase, 11 + phase);
  console.log(kind.padEnd(6), 'phase', phase, 'attacks', r.began, 'longest no-attack', r.longest.toFixed(2), 's; longest between starts', r.gap.toFixed(1), 's; closest', r.near.toFixed(2), 'm; idle-near longest', r.nearIdleMax.toFixed(2), 's');
}
