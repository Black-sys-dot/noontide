// CPU pictures and films of the clips (no GPU, no browser).  Run through gentle, from the copy root:
//   node tools/fool/moves_render.mjs poses <clip>        key poses: rows = front / side / back   -> _work/m3/poses_<clip>.jpg
//   node tools/fool/moves_render.mjs consec <clip> [t]   12 consecutive 60 fps frames (default: the fastest moment)
//   node tools/fool/moves_render.mjs film <clip> <view>  view = q (three-quarter) | side          -> _work/m3/film_<clip>[_side].mp4
//   node tools/fool/moves_render.mjs sheet <clip> <yaw> t1,t2,...  [out]   free look
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import * as THREE from 'three';
import { loadRig } from './jload.mjs';
import { skin, draw, writePng, label } from './soft.mjs';
import { createJesterMoves } from '../../src/monsters/jesterMoves.js';
import { GRAB, leapClip, cartClip, TEARCLIP, STAGGER, WHIP, DEFEAT, IDLE_LEN, STRIDE, RUN_STRIDE } from '../../src/monsters/jesterClips.js';

const LD = +(process.env.LEAP_D || 6), LEAP = leapClip(LD), CART = cartClip(7.2), SPEED = 2.2;
export const CLIPS = {
  idle: { len: IDLE_LEN, keys: [0, 1.75, 2.8, 4.45, 4.69, 6.0], travel: () => 0 },
  walk: { len: STRIDE / SPEED * 3, keys: [0, 0.1, 0.24, 0.38, 0.55, 0.72].map((u) => (u + 1) * STRIDE / SPEED), travel: (t) => SPEED * t },
  grab: { len: GRAB.len, keys: [0.7, 1.22, 2.6, 3.04, 3.19, 3.31, 3.42, 4.2, 5.25, 5.8, 6.3], travel: GRAB.travel },
  tear: { len: TEARCLIP.len, keys: [0.09, 0.8, 1.12, 1.85, 2.2, 2.78, 3.02, 3.16, 4.1, 4.6, 6.3], travel: () => 0 },
  stagger: { len: 1.4, keys: [0.08, 0.22, 0.34, 0.55, 0.72, 0.9], travel: () => 0 },
  defeat: { len: DEFEAT.len, keys: [0.4, 1.6, 2.55, 3.3, 4.6, 5.6, 6.05, 6.35, 6.7, 7.05, 7.9], travel: () => 0 },
  run: { len: RUN_STRIDE / 5.5 * 4, keys: [0, 0.14, 0.3, 0.46, 0.64, 0.82].map((u) => (u + 2) * RUN_STRIDE / 5.5), travel: (t) => 5.5 * t },
  cart: { len: CART.len, keys: [0.3, 0.95, 1.2, 1.38, 1.56, 1.74, 2.1, 2.5, 2.85, 3.3, 4.6], travel: CART.travel },
  whip: { len: WHIP.len, keys: [0.45, 1.0, 1.62, 2.0, 2.2, 2.34, 2.75, 3.6, 3.95, 4.14, 5.2], travel: () => 0 },
  leap: { len: LEAP.len, keys: [0.95, 1.17, 1.34, 1.6, LEAP.land - 0.3, LEAP.land - 0.1, LEAP.land, LEAP.hit, LEAP.hit + 1, LEAP.hit + 2.6], travel: LEAP.travel },
};
const jester = await loadRig(), moves = createJesterMoves(jester), root = moves.root;
const scene = new THREE.Scene(); scene.add(root);
const eye = new THREE.Vector3();
/** plays a clip from the start at 60 fps and calls cb(t, frame) on every frame; the player stands where the camera is */
function play(name, until, cb, yaw = 35) {
  const c = CLIPS[name]; moves.reset(); root.position.set(0, 0, 0); root.rotation.set(0, 0, 0);
  let trav = 0;
  const look = new THREE.Vector3();
  const ctl = (t) => { const cyc = name === 'walk' || name === 'run'; look.set(0, 1.7, (cyc ? c.travel(t) : c.travel(c.len)) + 7); return { mode: name, clipT: cyc ? undefined : t, look, dist: name === 'leap' ? LD : name === 'cart' ? 7.2 : undefined }; };
  // the cloth settles first
  for (let i = 0; i < 90; i++) moves.tick(1 / 60, 0, ctl(0));
  if (name === 'defeat') for (let f = 0; f <= 390; f++) moves.tick(1 / 60, 0, { mode: 'tear', clipT: f / 60, look: look.set(0, 1.7, 7) });      // he is broken by then
  const N = Math.round(until * 60);
  for (let f = 0; f <= N; f++) {
    const t = f / 60, z = c.travel(t); root.position.z += z - trav; trav = z;
    moves.tick(f ? 1 / 60 : 0, t, ctl(t));
    if (cb(t, f) === false) return;
  }
}
const camFor = (name, yaw) => ({ yaw, target: [0, name === 'leap' ? 2.45 : name === 'whip' ? 1.8 : 1.55, 0], height: name === 'leap' ? 6.8 : name === 'whip' ? 7.5 : name === 'grab' || name === 'cart' ? 4.4 : 3.6 });
const follow = (cam) => ({ ...cam, target: [cam.target[0], cam.target[1], root.position.z] });
function save(img, w, h, out) { const tmp = out.replace(/\.jpg$/, '.tmp.png'); fs.writeFileSync(tmp, writePng(img, w, h)); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-q:v', '3', out]); fs.unlinkSync(tmp); console.log('saved', out, `${w}x${h}`); }
function grid(name, times, yaws, out, cw = 300, ch = 400) {
  const W = cw * times.length, H = ch * yaws.length, img = Buffer.alloc(W * H * 3);
  let i = 0;
  play(name, Math.max(...times) + 0.02, (t, f) => {
    while (i < times.length && f >= Math.round(times[i] * 60)) {
      const meshes = skin(root);
      yaws.forEach((yaw, r) => { draw(img, W, H, meshes, { ...follow(camFor(name, yaw)), x: i * cw, y: r * ch, w: cw, h: ch }); });
      label(img, W, i * cw + 6, 6, times[i].toFixed(2));
      i++;
    }
  });
  save(img, W, H, out);
}
/** the frame where some joint moves fastest */
function fastest(name) {
  let prev = null, best = 0, at = 1; const names = Object.keys(moves.bones), v = new THREE.Vector3();
  play(name, CLIPS[name].len, (t) => {
    const now = names.filter((n) => !/(horn|chain|strip|cape|sash|trouser|sleeve|thumb|index|middle|ring|pinky)/.test(n)).map((n) => root.worldToLocal(moves.bones[n].getWorldPosition(v)).clone());
    if (prev) { const d = Math.max(...now.map((p, i) => p.distanceTo(prev[i]))); if (d > best) { best = d; at = t; } }
    prev = now;
  });
  return at;
}
const [cmd, name, a, b, c] = process.argv.slice(2);
fs.mkdirSync('_work/m3', { recursive: true });
if (cmd === 'poses') grid(name, CLIPS[name].keys, [0, 90, 180], `_work/m3/poses_${name}.jpg`, name === 'grab' ? 320 : 280, 390);
else if (cmd === 'sheet') grid(name, b.split(',').map(Number), [Number(a)], c || '_work/m3/look.jpg', 360, 480);
else if (cmd === 'consec') {
  const t0 = a !== undefined ? +a : Math.max(0, fastest(name) - 6 / 60), f0 = Math.round(t0 * 60);
  const cw = 300, ch = 400, W = cw * 6, H = ch * 2, img = Buffer.alloc(W * H * 3);
  play(name, (f0 + 11) / 60, (t, f) => { const i = f - f0; if (i < 0) return; draw(img, W, H, skin(root), { ...follow(camFor(name, 55)), x: (i % 6) * cw, y: ((i / 6) | 0) * ch, w: cw, h: ch }); label(img, W, (i % 6) * cw + 6, ((i / 6) | 0) * ch + 6, t.toFixed(2)); });
  save(img, W, H, `_work/m3/consecutive_${name}.jpg`);
} else if (cmd === 'film') {
  const yaw = a === 'side' ? 90 : 35, W = 540, H = 720, img = Buffer.alloc(W * H * 3);
  const out = `_work/m3/film_${name}${a === 'side' ? '_side' : ''}.mp4`;
  const len = CLIPS[name].len, pipe = `${out}.pipe`;
  fs.rmSync(pipe, { force: true }); execFileSync('mkfifo', [pipe]);     // play() is synchronous: a named pipe holds it back to ffmpeg's pace
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', '60', '-i', pipe, '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', out], { stdio: ['ignore', 'inherit', 'inherit'] });
  const fd = fs.openSync(pipe, 'w');
  play(name, len - 1 / 60, () => {
    draw(img, W, H, skin(root), { ...follow(camFor(name, yaw)), w: W, h: H });
    for (let off = 0; off < img.length;) off += fs.writeSync(fd, img, off);
  });
  fs.closeSync(fd); ff.on('exit', (code) => { fs.rmSync(pipe, { force: true }); console.log(code ? 'ffmpeg failed' : 'saved ' + out); });
}
