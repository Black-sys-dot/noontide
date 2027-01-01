#!/usr/bin/env node
/**
 * FILM variant of shot.mjs (one page load, every reload frame saved: --extra "mute&film=full,short"; scripts/film.sh).
 * Headless RTX capture of the showcase (demo.html). Never uses the Intel iGPU / the Claude browser pane.
 *   node scripts/shot.mjs --views 1,2,3 --t 10.5 --out <dir> [--q high] [--extra "cam=..&x=1"] [--name tag] [--timeout 180]
 *   --views  list of view ids (1..5, or "cam1","cam2" for the ground close-ups = ?view=N as given); "none" = no view param
 *   --t      hour(s), comma list ok (e.g. 10.5,17.5): every view is shot at every hour
 * How: starts vite (--bypass-lock, free port) with a tiny wrapper config adding two endpoints. In ?shot mode demo.html adds an <img src=/__shot_hold>
 * that keeps the page `load` event pending; demo.js hits /__shot_ready after the scene is built and N warm frames, which releases it, and
 * `firefox --headless --screenshot` (run through prime-run on the NVIDIA GPU, own profile with WebGL forced on) grabs the frame.
 */
import { spawn } from 'node:child_process';
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const views = arg('views', '1,2,3,4,5').split(',');
const hours = arg('t', '10.5').split(',');
const out = resolve(arg('out', join(root, 'shots')));
const extra = arg('extra', ''); const batchFile = arg('batch', ''); // --batch <json file>: [{name, extra}] shots in ONE vite run
const extra0 = extra; const q = arg('q', 'high'); const timeout = +arg('timeout', 240) * 1000; const tag = arg('name', '');
mkdirSync(out, { recursive: true });

const freePort = () => new Promise((res, rej) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });
const tmp = mkdtempSync(join(tmpdir(), 'noontide-shot-'));
const profile = join(tmp, 'profile'); mkdirSync(profile);
writeFileSync(join(profile, 'user.js'), [
  'user_pref("webgl.force-enabled", true);', 'user_pref("webgl.disabled", false);', 'user_pref("layers.acceleration.force-enabled", true);',
  'user_pref("webgl.enable-webgl2", true);', 'user_pref("gfx.webrender.all", true);', 'user_pref("browser.shell.checkDefaultBrowser", false);',
  'user_pref("datareporting.policy.dataSubmissionEnabled", false);', 'user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);',
].join('\n'));
const cfg = join(tmp, 'vite.shot.config.mjs');
writeFileSync(cfg, `
import { writeFileSync } from 'node:fs';
import base from ${JSON.stringify(join(root, 'vite.config.js'))};
let waiters = []; let ready = 0;
const shotPlugin = { name: 'shot-hold', configureServer(s) { s.middlewares.use((req, res, next) => {
  const u = req.url || '';
  if (u.startsWith('/__shot_hold')) { const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
    const done = () => { res.setHeader('content-type', 'image/gif'); res.setHeader('cache-control', 'no-store'); res.end(gif); };
    if (ready) return done(); const t = setTimeout(done, 600000); waiters.push(() => { clearTimeout(t); done(); }); return; }
  if (u.startsWith('/__shot_log')) { console.log('[log] ' + decodeURIComponent(u.slice(12)).split(String.fromCharCode(10)).join(' // ').slice(0, 1400)); res.end('ok'); return; }
  if (u.startsWith('/__shot_frame?name=')) { const n = u.slice(19).replace(/[^a-z0-9_.]/g, ''); let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { writeFileSync(${JSON.stringify(out)} + '/' + n, Buffer.from(b, 'base64')); res.end('ok'); }); return; }
  if (u.startsWith('/__shot_reset')) { ready = 0; res.end('ok'); return; }
  if (u.startsWith('/__shot_ready')) { console.log('[page] ' + decodeURIComponent(u.slice(14))); ready = 1; waiters.splice(0).forEach((f) => f()); res.end('ok'); return; }
  next(); }); } };
export default { ...base, root: ${JSON.stringify(root)}, plugins: [...(base.plugins || []), shotPlugin], server: { ...(base.server || {}), watch: null } };
`);

const kids = [];
const killAll = () => { for (const k of kids) { try { process.kill(-k.pid, 'SIGKILL'); } catch { try { k.kill('SIGKILL'); } catch {} } } try { rmSync(tmp, { recursive: true, force: true }); } catch {} };
process.on('exit', killAll); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { killAll(); process.exit(1); });

async function startVite() {
  const port = await freePort();
  const p = spawn('npx', ['vite', '--config', cfg, '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  kids.push(p); let log = ''; p.stdout.on('data', (d) => { log += d; for (const l of String(d).split('\n')) if (l.startsWith('[page]') || l.startsWith('[log]')) console.log(l); }); p.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 120; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/demo.html`); if (r.ok) return port; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  throw new Error('vite did not start:\n' + log);
}
function shoot(url, file) {
  return new Promise((res, rej) => {
    const env = { ...process.env, MOZ_HEADLESS: '1', __NV_PRIME_RENDER_OFFLOAD: '1', __GLX_VENDOR_LIBRARY_NAME: 'nvidia' };
    const p = spawn('prime-run', ['firefox', '--headless', '--new-instance', '--profile', profile, '--window-size=1280,720', '--screenshot', file, url], { env, detached: true, stdio: ['ignore', 'ignore', 'pipe'] });
    kids.push(p); let err = ''; p.stderr.on('data', (d) => (err += d));
    const to = setTimeout(() => { try { process.kill(-p.pid, 'SIGKILL'); } catch {} rej(new Error('firefox timeout ' + url)); }, timeout);
    p.on('exit', () => { clearTimeout(to); try { process.kill(-p.pid, 'SIGKILL'); } catch {} existsSync(file) && statSync(file).size > 1000 ? res() : rej(new Error('no screenshot for ' + url + '\n' + err.slice(-600))); });
  });
}

const port = await startVite();
console.log('vite on', port);
try {
  const jobs = batchFile ? JSON.parse(readFileSync(batchFile, 'utf8')) : [{ name: tag, extra: extra0 }];
  for (const job of jobs) for (const h of hours) for (const v of views) {
    await fetch(`http://127.0.0.1:${port}/__shot_reset`).catch(() => {});
    const jt = job.name, ex = job.extra;
    const name = `${jt ? jt + '_' : ''}${v === 'none' ? 'free' : 'view' + v}_t${h}.png`;
    const url = `http://127.0.0.1:${port}/demo.html?mute&shot&q=${q}&t=${h}${v === 'none' ? '' : '&view=' + v}${ex ? '&' + ex : ''}`;
    const file = join(out, name); const t0 = Date.now();
    try { await shoot(url, file); console.log('saved', file, ((Date.now() - t0) / 1000).toFixed(1) + 's'); } catch (e) { console.log('FAILED', name, String(e.message).slice(0, 200)); }
  }
} finally { killAll(); }
