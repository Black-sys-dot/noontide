/**
 * The jester on the ridge road, in the game: loads him (and stays silently off when his files are not there), shows what
 * jesterBoss-core.js decides, keeps his feet on the ground, answers bullets, sounds, dust, the leap's mark and the small bar.
 */
import * as THREE from 'three';
import { U as SHADE_U } from '../../world/shaderlib.js';
import { createBossCore, JESTER_CFG, rayCapsule, assetsPresent } from './jesterBoss-core.js';
import { createJesterAudio } from './jesterBoss-audio.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const WINDY = 0.3;   // the grass shader's own wind strength (world/shaderlib.js)

export function createJesterBoss({ scene, camera, renderer, heightAt, P, C, Q, S, hud, fx, snd, colliders = [], quest, hurt, onEngage, cfg = JESTER_CFG }) {
  const forced = Q.get('boss') === 'jester';
  const au = createJesterAudio({ mute: Q.has('mute'), volume: () => S.vol });
  let core = null, moves = null, jester = null, foolShared = null, loading = null, off = false, clock = 0, teleport = -1, shade = 0, shadeT = 0, silent = false, silentK = 0;
  const listeners = [];
  // scratch: nothing here allocates per frame
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), qf = new THREE.Quaternion(), ax = new THREE.Vector3(), m1 = new THREE.Matrix4();
  const look = new THREE.Vector3(), ahead = new THREE.Vector3(), ctl = { mode: 'idle', clipT: undefined, dist: undefined, look, eyes: false };
  const player = { x: 0, z: 0, yaw: 0, crouch: 0, reloading: false };
  const feet = [{ s: 'L', dh: 0, up: false, x: 0, z: 0 }, { s: 'R', dh: 0, up: false, x: 0, z: 0 }];
  let restAnkle = 0.2, lookK = 0, react = 0, reactSide = 1, markT = -1, markLen = 1, shockT = -1, lastHit = null, remains = false, hornDown = false;
  const hornAt = new THREE.Matrix4();

  // ------------------------------------------------------------ small world things: shadow blob, the mark, the shock ring
  const disc = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 2, 32, 32, 31); r.addColorStop(0, 'rgba(0,0,0,0.55)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: disc, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  blob.visible = false; scene.add(blob);
  const ringMesh = (color, inner) => {
    const g = new THREE.RingGeometry(inner, 1, 56, 1).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    m.visible = false; m.frustumCulled = false; m.renderOrder = 3; m.userData.base = Float32Array.from(g.attributes.position.array); scene.add(m); return m;
  };
  const mark = ringMesh(0x5a0f14, 0.84), shock = ringMesh(0xe8d5a2, 0.8);
  /** lay a unit ring on the ground at (x, z) with radius r, `lift` above it (the wheat hides anything flat) */
  function drape(m, x, z, r, lift) {
    const p = m.geometry.attributes.position, base = m.userData.base;
    for (let i = 0; i < p.count; i++) { const px = x + base[i * 3] * r, pz = z + base[i * 3 + 2] * r; p.setXYZ(i, px, heightAt(px, pz) + lift, pz); }
    p.needsUpdate = true;
  }
  // low and small: a big sprite cuts into the ground with a hard edge and lies over his legs
  const dust = (x, z, n, r, size, up) => { const sz = Math.min(0.34, size * 0.4); for (let k = 0; k < n; k++) { const a = (k / n) * 6.283 + 0.3, ox = Math.cos(a), oz = Math.sin(a), px = x + ox * r * 1.2, pz = z + oz * r * 1.2; if (Math.hypot(px - P.x, pz - P.z) < 3.5) continue; fx.puff(dp.set(px, heightAt(px, pz) + 0.1, pz), 0xcdb98a, sz, 0.8, dv.set(ox * 1.3, up * 0.15, oz * 1.3), 1.5, 0.35); } };
  const dp = new THREE.Vector3(), dv = new THREE.Vector3();

  // ------------------------------------------------------------ the lit eyes must read across the field: a cold glint over each
  const halo = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(210,238,255,0.85)'); r.addColorStop(0.45, 'rgba(120,190,255,0.22)'); r.addColorStop(1, 'rgba(120,190,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const glints = [0, 1].map(() => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); s.visible = false; s.renderOrder = 4; scene.add(s); return s; });
  const eyeNodes = [], headRest = new THREE.Quaternion(); let litFor = 0;
  function glint(dt, on) {
    litFor = on ? litFor + dt : 0;
    let show = on && eyeNodes.length === 2;
    if (show) {
      moves.bones.head.getWorldQuaternion(q1).multiply(headRest); v1.set(0, 0, 1).applyQuaternion(q1);      // where the mask looks
      moves.bones.head.getWorldPosition(v2); v3.copy(camera.position).sub(v2).normalize();
      show = v1.dot(v3) > 0.15;
    }
    for (let i = 0; i < 2; i++) {
      const s = glints[i]; s.visible = show; if (!show) continue;
      const e = eyeNodes[i]; s.position.copy(e.at).applyMatrix4(e.mesh.matrixWorld);
      v4.copy(camera.position).sub(s.position); const d = v4.length(); s.position.addScaledVector(v4, 0.09 / d);
      const flicker = litFor < 0.22 && Math.sin(litFor * 95) < -0.2 ? 0.25 : 1;
      s.scale.setScalar((0.055 + d * 0.0085) * (1 + 0.9 * Math.max(0, 1 - litFor / 0.35)) * flicker);
    }
  }

  // ------------------------------------------------------------ the bar: thin, the HUD's colours, a name and nothing else
  const bar = document.createElement('div'); bar.id = 'fpsBoss';
  bar.style.cssText = 'position:absolute;top:88px;left:50%;transform:translateX(-50%);width:min(340px,32vw);text-align:center;opacity:0;transition:opacity .6s;pointer-events:none';
  bar.innerHTML = '<div style="font:600 17px \'CormorantLoad\',\'Cormorant Garamond\',Georgia,serif;letter-spacing:.22em;color:#efe3c2;text-shadow:0 1px 3px #000,0 0 8px #000;margin-bottom:3px"></div><div style="height:4px;background:#3b2f1a;border:1px solid #2a2116;overflow:hidden"><i style="display:block;height:100%;width:100%;background:linear-gradient(#b3361f,#7c1d10);transform-origin:left"></i></div>';
  bar.firstChild.textContent = cfg.name.toUpperCase(); hud.el.appendChild(bar);
  const fill = bar.querySelector('i'); let barOn = false, barHp = -1;

  // ------------------------------------------------------------ sound and air
  const where = { d: 3, pan: 0 };
  function hear(x, z) { const dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz) || 1; where.d = d; where.pan = (dx * Math.cos(C.yaw) - dz * Math.sin(C.yaw)) / d; return where; }
  const sound = (name, gain = 1, x = core.out.x, z = core.out.z) => { const w = hear(x, z); au.play(name, w.d, w.pan, gain); };
  function hush(on) { if (on === silent) return; silent = on; quest()?.au.silence(on ? 1 : null); }
  const clearMark = () => { markT = -1; mark.visible = false; };

  // ------------------------------------------------------------ what the fight says
  function on(name, a, b, c) {
    if (name === 'trigger') { onEngage?.(); quest()?.checkpoint(); hush(true); sound('rattle', 1.6); }
    else if (name === 'relocate') { sound('rattle', 1.3); if (b) { dust(core.x, core.z, 7, 0.6, 0.6, 1.2); sound('cloth'); } }
    else if (name === 'headsnap') sound('creak', 1.5);
    else if (name === 'eyes') { sound('laugh', 1.5); sound('chain', 0.8); if (b !== undefined && Math.abs(b) > 0.9) { quest()?.ui.arc(b, true); sound('rattle', 1.4); } }
    else if (name === 'start') hush(false);
    else if (name === 'cue') {
      if (a === 'lunge') { sound('whoosh', 1.3); sound('cloth'); }
      else if (a === 'snap') sound('snap', 1.2);
      else if (a === 'cloth') sound('cloth', 0.8);
      else if (a === 'takeoff') { sound('whoosh'); sound('cloth', 1.2); dust(core.x, core.z, 6, 0.5, 0.5, 0.8); }
      else if (a === 'slam') { sound('slam', 1.3, b, c); sound('chain', 0.8, b, c); dust(b, c, 16, 1.2, 0.9, 1.1); shockT = 0; shock.userData.x = b; shock.userData.z = c; clearMark(); S.kickV += 2.4 / (1 + Math.hypot(b - P.x, c - P.z) * 0.35); }
      else if (a === 'draw') sound('chain');
      else if (a === 'circle') { sound('chain', 1.2); sound('whoosh', 0.7); }
      else if (a === 'raise') sound('rattle', 1.1);
      else if (a === 'lash') sound('lash', 1.3);
      else if (a === 'crack') { sound('crack', 1.2, b, c); dust(b, c, 7, 0.5, 0.45, 1.4); }
      else if (a === 'wheel') { sound('whoosh', 1.2); sound('chain', 0.7); }
      else if (a === 'hop') { sound('cloth', 1.1); sound('chain', 0.6); }
      else if (a === 'stop') { sound('snap'); dust(core.x, core.z, 8, 0.8, 0.6, 0.9); }
      else if (a === 'bow') sound('cloth', 1.2);
      else if (a === 'empty') { sound('cloth', 1.6); sound('chain', 1.2); }
      else if (a === 'burst') burst();
      else if (a === 'impact') impact();
      else if (a === 'headfall') { sound('ring', 1.2); sound('drop', 1.3); }
    } else if (name === 'mark') { markT = 0; markLen = c; drape(mark, a, b, cfg.leap.radius, 0.45); mark.visible = true; }
    else if (name === 'hitPlayer') {
      const dx = P.x - core.x, dz = P.z - core.z, l = Math.hypot(dx, dz) || 1; P.vx += (dx / l) * 6; P.vz += (dz / l) * 6;      // thrown back, so he is not left filling the view
      hurt(a, new THREE.Vector3(core.x, heightAt(core.x, core.z) + 1.5, core.z));
    }
    else if (name === 'ring') { if (react <= 0) { react = 0.8; reactSide = -reactSide; } }
    else if (name === 'tear') { hush(true); sound('creak', 1.4); clearMark(); }
    else if (name === 'torn') {
      sound('tear', 1.6); const p = jester.bones.head.getWorldPosition(new THREE.Vector3()); fx.chipBurst(p, new THREE.Vector3(0, 1, 0), 30, 0xe6dfcc, 3.5, 1);
      for (let i = 0; i < 6; i++) fx.puff(p.clone(), 0xc9a86a, 0.35, 1.6, new THREE.Vector3(Math.sin(i * 2.1) * 0.8, 0.6 - i * 0.12, Math.cos(i * 2.1) * 0.8), 2.5, 0.8);
    } else if (name === 'defeat') { sound('hurt', 1.4); sound('creak', 1.2); clearMark(); }
    else if (name === 'mask') { remains = true; blob.visible = false; hush(false); const q = quest(); if (q) { q.state.jester = true; q.state.jesterAt = { x: moves.root.position.x, z: moves.root.position.z, yaw: moves.root.rotation.y, horn: hornDown ? hornAt.toArray() : null }; q.checkpoint(); } }
    else if (name === 'leave') { sound('cloth', 1.4); hush(false); clearMark(); }
    else if (name === 'gone') { dust(a, b, 10, 0.5, 0.9, 1.6); sound('rattle', 1.2); }
    else if (name === 'reset') { hush(false); clearMark(); shock.visible = false; shockT = -1; react = 0; }
    for (const f of listeners) f(name, a, b, c);
  }
  core = createBossCore({ cfg, emit: on });

  // ------------------------------------------------------------ what is left on the ground: under a burst of straw the crushed rig gives way to a heap of cloth
  const HEAP = import.meta.glob('../../monsters/jesterHeap.js');      // optional: without it (or heap.glb) the clip stays as it is
  let heap = null; const bodyMeshes = [], hidden = [];
  async function loadHeapFor(m) {
    try {
      const get = HEAP['../../monsters/jesterHeap.js']; if (!get) return;
      const r = await fetch('/assets/fool/heap.glb', { method: 'HEAD' }); if (!r.ok || /text\/html/i.test(r.headers.get('content-type') || '')) return;
      heap = await (await get()).loadHeap(); heap.object.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
      const head = new Set(); m.jester.head.object.traverse((o) => head.add(o)); m.root.traverse((o) => { if (o.isMesh && !head.has(o)) bodyMeshes.push(o); });
    } catch (e) { heap = null; console.info('[boss] no heap', e?.message); }
  }
  const feetMid = (out) => { const B = moves.bones; return out.setFromMatrixPosition(B.footL.matrixWorld).add(v2.setFromMatrixPosition(B.footR.matrixWorld)).multiplyScalar(0.5); };
  function burst() {
    feetMid(v1); const x = v1.x, z = v1.z, y = heightAt(x, z);
    // thick and short: a wall of chaff from the ground to his knee-high pile, gone in half a second, with straw flung out of it
    for (let i = 0; i < 48; i++) { const a = i * 2.4, r = 0.08 + (i % 6) * 0.17; fx.puff(v4.set(x + Math.cos(a) * r, y + 0.2 + (i % 4) * 0.2, z + Math.sin(a) * r), i % 3 ? 0xd2b978 : 0xab8f4e, 1.35 - (i % 4) * 0.12, 0.5 + (i % 4) * 0.09, v3.set(Math.cos(a) * 0.5, 0.25, Math.sin(a) * 0.5), 1.1, 1); }
    fx.chipBurst(v4.set(x, y + 0.35, z), v3.set(0, 1, 0), 110, 0xd8b862, 3, 3);
  }
  function impact() {
    if (!heap) return;
    feetMid(v1); const x = v1.x, z = v1.z, y = heightAt(x, z);
    for (const o of bodyMeshes) { hidden.push([o, o.layers.mask]); o.layers.set(31); }      // (layers: the moves set `visible` themselves)
    v3.set(heightAt(x - 0.5, z) - heightAt(x + 0.5, z), 1, heightAt(x, z - 0.5) - heightAt(x, z + 0.5)).normalize();
    heap.object.position.set(x, y + 0.03, z); heapAt.copy(heap.object.position);
    heap.object.quaternion.setFromUnitVectors(v4.set(0, 1, 0), v3).multiply(q1.setFromAxisAngle(v4, moves.root.rotation.y));
    scene.add(heap.object); blob.visible = false;
  }
  // the head ends in front of the heap, the mask to the player (the placing of fool/_work/h1/standing.jpg), rolling there as the clip lets it fall
  const headRel = new THREE.Matrix4(), headTo = new THREE.Matrix4(), heapAt = new THREE.Vector3(), tp = new THREE.Vector3(), tq = new THREE.Quaternion(), ts = new THREE.Vector3(), hp = new THREE.Vector3(), hq = new THREE.Quaternion(), hs = new THREE.Vector3(), eu = new THREE.Euler();
  function layHead(t) {
    const w = ss(6.75, 7.8, t); if (!heap?.object.parent || w <= 0) return;
    const yaw = moves.root.rotation.y, x = heapAt.x + Math.cos(yaw) * 0.25 + Math.sin(yaw) * 1.15, z = heapAt.z - Math.sin(yaw) * 0.25 + Math.cos(yaw) * 1.15;
    const head = moves.bones.head, obj = moves.jester.head.object;
    headTo.compose(tp.set(x, heightAt(x, z) + 0.16, z), tq.setFromEuler(eu.set(-0.35, yaw + 0.3, 0.25, 'YXZ')), ts.setScalar(obj.scale.x)).multiply(headRel).decompose(tp, tq, ts);
    head.matrixWorld.decompose(hp, hq, hs);
    head.matrixWorld.compose(hp.lerp(tp, w), hq.slerp(tq, w), hs.lerp(ts, w));
    for (let i = 0; i < head.children.length; i++) head.children[i].updateMatrixWorld(true);
  }
  function restoreBody() { for (const [o, mask] of hidden) o.layers.mask = mask; hidden.length = 0; if (heap) scene.remove(heap.object); }
  /** the torn horn on its own spot in the field */
  function keepHorn() { const b = moves.bones.hornL0; b.matrixWorld.copy(hornAt); for (let i = 0; i < b.children.length; i++) b.children[i].updateMatrixWorld(true); }
  /** after loading a save made beyond him: heap, mask and horn lie where they were left */
  function layRemains(at) {
    const x = at?.x ?? cfg.arena.x, z = at?.z ?? cfg.arena.z, root = moves.root;
    moves.reset(); root.position.set(x, heightAt(x, z), z); root.rotation.y = at?.yaw ?? 0; root.visible = true;
    if (at?.horn) { moves.horn.torn = moves.horn.free = true; moves.horn.since = 9; moves.jester.setState('broken'); hornAt.fromArray(at.horn); hornDown = true; }
    ctl.mode = 'defeat'; ctl.clipT = 8; ctl.dist = undefined; ctl.eyes = false; look.set(x, 1.6, z + 5);
    for (let i = 0; i < 2; i++) moves.tick(1 / 60, clock + i / 60, ctl);      // (the first pose after reset() is the clip's own: nothing to blend)
    foolShared.uSunDir.value.copy(SHADE_U.uSunDirW.value); foolShared.uHeight.value = renderer.domElement.height;
    impact(); layHead(8); if (hornDown) keepHorn(); remains = true;
  }

  // ------------------------------------------------------------ loading (once; any failure leaves him off)
  function load() {
    if (loading) return loading;
    loading = (async () => {
      if (!(await assetsPresent((u, o) => fetch(u, o)))) { off = true; return false; }
      const [J, M, F] = await Promise.all([import('../../monsters/jester.js'), import('../../monsters/jesterMoves.js'), import('../../monsters/foolToon.js')]);
      const j = await J.loadJester(); foolShared = F.foolShared;
      const m = M.createJesterMoves(j), root = m.root;
      root.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; if (!/_ink$|halo/.test(o.name)) o.castShadow = true; } });
      // one hidden pass now, so the first sight of him builds nothing: clips, pose, shaders and textures
      root.position.set(cfg.arena.x, heightAt(cfg.arena.x, cfg.arena.z), cfg.arena.z); scene.add(root);
      for (const k of ['grab', 'whip', 'tear', 'leap', 'cart', 'defeat']) m.clip(k, k === 'cart' ? 7.2 : 6);
      for (let d = 3; d <= 10; d += 0.25) m.clip('leap', d);      // every length he can jump, made now and not mid-fight
      m.root.updateMatrixWorld(true); m.bones.head.getWorldQuaternion(headRest).invert(); eyeNodes.length = 0;
      for (const n of ['eyedisc_L', 'eyedisc_R']) { let mesh = m.jester.head.object.getObjectByName(n); if (mesh && !mesh.isMesh) mesh = mesh.getObjectByProperty('isMesh', true); if (mesh) { mesh.geometry.computeBoundingBox(); eyeNodes.push({ mesh, at: mesh.geometry.boundingBox.getCenter(new THREE.Vector3()) }); } }
      m.root.updateMatrixWorld(true); headRel.copy(m.jester.head.object.matrixWorld).invert().multiply(m.bones.head.matrixWorld);      // (bone in the head's own frame, at rest)
      for (let i = 0; i < 4; i++) m.tick(1 / 60, i / 60, { mode: 'idle' });
      restAnkle = m.bones.footL.getWorldPosition(v1).y - root.position.y;
      const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }), was = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(rt);
        const done = renderer.compileAsync?.(root, camera, scene);
        root.traverse((o) => { for (const mt of o.material ? [].concat(o.material) : []) { if (mt.map) renderer.initTexture(mt.map); for (const u of Object.values(mt.uniforms || {})) if (u.value?.isTexture && u.value.image) renderer.initTexture(u.value); } });
        renderer.setRenderTarget(was); await done;
      } catch (e) { renderer.setRenderTarget(was); }
      // draw everything once, hidden pieces too: geometry and textures go to the card now and not when the horn breaks or he falls
      await loadHeapFor(m);
      for (const part of [root, heap?.object]) {
        if (!part) continue;
        const shown = []; part.traverse((o) => { shown.push([o, o.visible]); o.visible = true; });
        const parked = !part.parent; if (parked) { part.position.copy(root.position); scene.add(part); }
        try { renderer.setRenderTarget(rt); await renderer.compileAsync?.(part, camera, scene); renderer.setRenderTarget(rt); renderer.render(part, camera); } catch (e) { /* the first frame pays instead */ }
        renderer.setRenderTarget(was);
        for (const [o, vis] of shown) o.visible = vis;
        if (parked) scene.remove(part);
      }
      au.unlock();
      m.root.updateMatrixWorld(true);
      rt.dispose(); root.visible = false; m.reset();
      jester = j; moves = m;
      return true;
    })().catch((e) => { off = true; console.info('[boss] the jester is not available', e?.message); return false; });
    return loading;
  }

  // ------------------------------------------------------------ bones: turn one in world space; a leg to the ground
  function worldTurn(bone, delta) { bone.getWorldQuaternion(q2); bone.parent.getWorldQuaternion(q3).invert(); bone.quaternion.copy(q3.multiply(delta).multiply(q2)); bone.updateWorldMatrix(false, true); }
  function footToGround(f, dt, weight) {
    const B = moves.bones, thigh = B['thigh' + f.s], shin = B['shin' + f.s], foot = B['foot' + f.s], root = moves.root;
    foot.updateWorldMatrix(true, false); const A = v1.setFromMatrixPosition(foot.matrixWorld); f.x = A.x; f.z = A.z;
    const lift = A.y - root.position.y - restAnkle;
    // footfall: it was clearly up and is down again
    if (lift > 0.09) f.up = true; else if (f.up && lift < 0.035) { f.up = false; sound('step', 1, A.x, A.z); }
    const want = clamp(heightAt(A.x, A.z) - root.position.y, -0.35, 0.35) * weight * (1 - ss(0.15, 0.6, lift));
    f.dh += (want - f.dh) * (1 - Math.exp(-18 * dt));
    if (Math.abs(f.dh) < 0.002) return;
    foot.getWorldQuaternion(qf);
    const H = v2.setFromMatrixPosition(thigh.matrixWorld), K = v3.setFromMatrixPosition(shin.matrixWorld);
    const T = v4.copy(A); T.y += f.dh;
    const l1 = H.distanceTo(K), l2 = K.distanceTo(A), d = clamp(H.distanceTo(T), Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.002);
    const u = H.sub(K), v = A.sub(K);
    const now = u.angleTo(v), next = Math.acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
    ax.crossVectors(u, v); if (ax.lengthSq() < 1e-6) ax.set(Math.cos(core.out.yaw), 0, -Math.sin(core.out.yaw)); ax.normalize();
    worldTurn(shin, q1.setFromAxisAngle(ax, next - now));
    // then the whole leg swings from the hip so the ankle lands on the target
    H.setFromMatrixPosition(thigh.matrixWorld); A.setFromMatrixPosition(foot.matrixWorld);
    worldTurn(thigh, q1.setFromUnitVectors(A.sub(H).normalize(), T.sub(H).normalize()));
    foot.parent.getWorldQuaternion(q3).invert(); foot.quaternion.copy(q3.multiply(qf)); foot.updateWorldMatrix(false, true);
  }
  /** the flat stroke hangs lower than the hand that swings it: only one who ducks is under it */
  function droop(t) {
    const w = ss(1.55, 1.95, t) * (1 - ss(2.6, 3.0, t)); if (w <= 0 || !moves.whip.group.visible) return;
    const hand = v1.copy(moves.whip.points[0]); moves.root.worldToLocal(hand);
    for (let n = 0; n < moves.whip.group.children.length; n++) {
      const p = moves.whip.group.children[n].geometry?.attributes.position; if (!p) continue; const a = p.array;
      for (let i = 0; i < a.length; i += 3) { const k = clamp(Math.hypot(a[i] - hand.x, a[i + 2] - hand.z) / 2.4); a[i + 1] = Math.max(0.04, a[i + 1] - 0.85 * w * k * k * (3 - 2 * k)); }
      p.needsUpdate = true;
    }
  }

  // ------------------------------------------------------------ nobody stands inside him
  /** the player is eased out to arm's length, then kept out of rocks and trunks the way his own walking is (demo.js stepPlayer) */
  function keepOff(dt) {
    const o = core.out, dx = P.x - o.x, dz = P.z - o.z, l = Math.hypot(dx, dz), need = 1.5 - l;
    if (need <= 0 || l < 0.01 || remains) return;
    const ux = dx / l, uz = dz / l, s = Math.min(need, 9 * dt), inward = P.vx * ux + P.vz * uz;
    P.x += ux * s; P.z += uz * s;
    if (inward < 0) { P.vx -= ux * inward; P.vz -= uz * inward; }
    for (let i = 0; i < colliders.length; i++) { const c = colliders[i], cx = P.x - c.x, cz = P.z - c.z, d = Math.hypot(cx, cz), m = c.r + 0.45; if (d < m && d > 1e-4) { P.x = c.x + (cx / d) * m; P.z = c.z + (cz / d) * m; } }
  }

  // ------------------------------------------------------------ per frame
  function show(dt) {
    const o = core.out, root = moves.root;
    if (remains) { glints[0].visible = glints[1].visible = false; return; }      // the costume and the mask lie where they fell: nothing moves them again
    if (!o.visible) { root.visible = false; blob.visible = false; return; }
    const snap = o.teleport !== teleport;
    if (snap) { teleport = o.teleport; moves.reset(); hornDown = false; for (const f of feet) { f.dh = 0; f.up = false; f.x = o.x; f.z = o.z; } lookK = o.lookAhead ? 0 : 1; }
    root.visible = true;
    // height: the lowest of the ground under him and his feet, followed softly; the higher foot is lifted by its knee
    const gy = Math.min(heightAt(o.x, o.z), heightAt(feet[0].x, feet[0].z) + 0.02, heightAt(feet[1].x, feet[1].z) + 0.02);
    root.position.set(o.x, snap ? gy : root.position.y + (gy - root.position.y) * (1 - Math.exp(-9 * dt)), o.z);
    root.rotation.y = o.yaw;
    lookK += ((o.lookAhead ? 0 : 1) - lookK) * (1 - Math.exp(-(core.st === 'enter' ? 28 : 6) * dt));
    ahead.set(o.x + Math.sin(o.yaw) * 8, root.position.y + 2.6, o.z + Math.cos(o.yaw) * 8);
    look.lerpVectors(ahead, camera.position, lookK);
    let mode = o.mode, t = o.clipT;
    if (mode === 'leave') { mode = 'grab'; t = Math.min(o.clipT * 0.9, 1.5); }
    ctl.mode = mode; ctl.clipT = t; ctl.dist = o.dist; ctl.eyes = o.eyes;
    moves.tick(dt, clock, ctl);
    glint(dt, o.eyes);
    if (mode === 'defeat') layHead(t);
    keepOff(dt);
    // the torn horn, once it has come to rest, stays on its spot in the field whatever he does (and however the ground runs under him)
    if (mode === 'defeat') { if (hornDown) keepHorn(); }
    else if (moves.horn.free) {
      const b = moves.bones.hornL0;
      if (!hornDown && moves.horn.since > 1.4) { b.updateWorldMatrix(true, false); hornAt.copy(b.matrixWorld); hornDown = true; }
      if (hornDown) { b.parent.updateWorldMatrix(true, false); m1.copy(b.parent.matrixWorld).invert().multiply(hornAt).decompose(b.position, b.quaternion, b.scale); b.updateMatrixWorld(true); }
    }
    // the drawn light: the game's sun, his own shade
    if ((shadeT -= dt) <= 0) { shadeT = 0.25; shade = quest()?.shadedAt(o.x, o.z) ? 1 : 0; }
    foolShared.uShade.value += (shade - foolShared.uShade.value) * (1 - Math.exp(-4 * dt));
    foolShared.uSunDir.value.copy(SHADE_U.uSunDirW.value);
    foolShared.uGlow.value = 0.45 + 0.35 * foolShared.uShade.value;
    foolShared.uHeight.value = renderer.domElement.height;
    // feet follow the ground except while he is in the air or upside down
    let grounded = 1;
    if (mode === 'leap') { const land = 2.2 + 0.3 * clamp(((o.dist ?? 6) - 3) / 7); grounded = 1 - ss(0.9, 1.2, t) * (1 - ss(land, land + 0.3, t)); }
    else if (mode === 'cart') grounded = 1 - ss(0.4, 0.8, t) * (1 - ss(2.7, 3.2, t));
    else if (mode === 'defeat') grounded = 1 - ss(5.4, 5.7, t);
    else if (mode === 'hop') grounded = 1 - Math.sin(Math.PI * clamp(t / cfg.hopTime, 0, 1));
    for (let i = 0; i < 2; i++) footToGround(feet[i], dt, grounded);
    // struck while he only performs: a tiny bow and the head on one side
    if (react > 0) {
      react = Math.max(0, react - dt); const e = Math.sin(Math.PI * (1 - react / 0.8)) ** 2;
      if (mode === 'idle' || mode === 'walk' || mode === 'run') {
        worldTurn(moves.bones.spine1, q1.setFromAxisAngle(ax.set(Math.cos(o.yaw), 0, -Math.sin(o.yaw)), 0.16 * e));
        worldTurn(moves.bones.head, q1.setFromAxisAngle(ax.set(Math.sin(o.yaw), 0, Math.cos(o.yaw)), 0.42 * e * reactSide));
      }
    }
    if (mode === 'whip') droop(t);
    blob.visible = true; blob.position.set(o.x, heightAt(o.x, o.z) + 0.04, o.z);
  }

  function effects(dt) {
    if (markT >= 0) { markT += dt; mark.material.opacity = ss(0, 0.15, markT) * (0.7 + 0.2 * Math.sin(markT * 18)); if (markT > markLen + 0.4) clearMark(); }
    if (shockT >= 0) { shockT += dt; drape(shock, shock.userData.x, shock.userData.z, cfg.leap.radius * (0.5 + shockT * 3.2), 0.14 - shockT * 0.12); shock.material.opacity = 0.45 * (1 - ss(0.05, 0.6, shockT)); shock.visible = shockT < 0.6; if (shockT >= 0.6) shockT = -1; }
    // the air stands still while it is silent
    if (silent || silentK > 0) { silentK += ((silent ? 1 : 0) - silentK) * (1 - Math.exp(-2.5 * dt)); if (!silent && silentK < 0.01) silentK = 0; SHADE_U.uWind.value.z = WINDY * (1 - silentK); }
    const want = core.st === 'fight' || core.st === 'tear';
    if (want !== barOn) { barOn = want; bar.style.opacity = want ? 1 : 0; }
    const k = Math.round((core.hp / cfg.hp) * 400) / 400; if (k !== barHp) { barHp = k; fill.style.transform = `scaleX(${k})`; }
  }

  const QUIET = 12; let quietT = 0; // nobody else walks or flies into his last scene: the field stays his until some seconds after
  function update(dt) {
    if (off || !(dt > 0)) return;
    const q = quest(); if (!q?.active) { quietT = 0; return; }
    quietT = core.st === 'defeat' ? QUIET : Math.max(0, quietT - dt);
    const beaten = !!q.state.jester;
    if (beaten !== core.defeated) { if (beaten) core.setDefeated(); else { clearRemains(); core.reset(true); } }
    const stage = q.state.stage, eligible = forced || stage === 'ridge' || stage === 'free';
    if (!moves) { if (beaten || eligible || stage === 'sign') load(); return; }
    if (beaten && !remains && core.st === 'done') layRemains(q.state.jesterAt);
    clock += dt;
    player.x = P.x; player.z = P.z; player.yaw = C.yaw; player.crouch = P.crouch || 0; player.reloading = !!S.reload;
    if (eligible || core.st !== 'dormant') core.update(dt, player);
    show(dt); effects(dt);
  }

  // ------------------------------------------------------------ bullets
  const CAPS = [['hips', 'spine2', 0.24], ['spine2', 'neck', 0.3], ['thighL', 'shinL', 0.19], ['thighR', 'shinR', 0.19], ['shinL', 'footL', 0.11], ['shinR', 'footR', 0.11],
    ['upperarmL', 'forearmL', 0.12], ['upperarmR', 'forearmR', 0.12], ['forearmL', 'handL', 0.1], ['forearmR', 'handR', 0.1]];
  const ca = new THREE.Vector3(), cb = new THREE.Vector3(), hitOut = { t: 0, head: false, p: new THREE.Vector3(), n: new THREE.Vector3() };
  function raycast(o, d, max) {
    if (!moves || !moves.root.visible || !(core.engaged() || core.st === 'leave' || core.st === 'defeat')) return null;
    const B = moves.bones; let best = max, head = false;
    for (let i = 0; i < CAPS.length; i++) { const c = CAPS[i]; const t = rayCapsule(o, d, ca.setFromMatrixPosition(B[c[0]].matrixWorld), cb.setFromMatrixPosition(B[c[1]].matrixWorld), c[2]); if (t < best) best = t; }
    ca.setFromMatrixPosition(B.head.matrixWorld); ca.y += 0.14; const th = rayCapsule(o, d, ca, ca, 0.29); if (th < best + 0.1 && th < max) { best = th; head = true; }
    if (best >= max) return null;
    hitOut.t = best; hitOut.head = head; hitOut.p.copy(o).addScaledVector(d, best); hitOut.n.copy(d).negate();
    return hitOut;
  }
  function hit(h) {
    const res = core.damage(h.head ? 50 : 25, h.head); lastHit = res;
    if (res === 'ring') { fx.spark(h.p, h.n, 9, 0.05); sound('ring', 1.2); }
    else if (res === 'hit') { fx.spark(h.p, h.n, h.head ? 12 : 7); fx.chipBurst(h.p, h.n, h.head ? 12 : 7, 0xe6dfcc, 2.8, 0.7); hud.hitMarker(h.head); snd.marker(h.head); sound('hurt', h.head ? 1.2 : 0.8); }
    return res;
  }

  function clearRemains() { restoreBody(); remains = false; hornDown = false; teleport = -1; if (moves) { moves.reset(); moves.root.visible = false; } }
  if (forced) load();
  return {
    core, cfg, update, raycast, hit, load,
    reset() { quietT = 0; core.reset(); if (moves && !core.defeated) { clearRemains(); moves.root.visible = false; blob.visible = false; } bar.style.opacity = 0; barOn = false; au.unlock(); },
    get engaged() { return core.engaged() || core.st === 'defeat' || quietT > 0; }, get loaded() { return !!moves; }, get off() { return off; }, get moves() { return moves; }, get lastHit() { return lastHit; }, get remains() { return remains; }, get heapShown() { return !!heap?.object.parent; }, get hornLies() { return hornDown; },
    listen: (f) => listeners.push(f),
  };
}
