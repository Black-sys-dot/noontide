import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { buildNoonwife, buildSaint, buildGlarekin, buildKing, buildShadow, buildStag, animateStatic, glowTex } from './proc.js';
import { patchCloth, setClothTime, makeGlarekinShell, makeGlarekinCore } from './shaders.js';
import { clamp } from './util.js';
import { createWifeRig } from './wifeRig.js'; // NOONWIFE-V2

/**
 * Model service: loads public/assets/<id>/<id>_lod{0,1,2}.glb when present (via ctx.assets), else returns eerie procedural rigs.
 * Rigs are POOLED: acquire(kind) / release(rig).
 * Supports current STATIC single-mesh GLBs (via procedural transforms + onBeforeCompile vertex shaders) AND stays compatible
 * with future rigged GLBs (optional skeleton / AnimationMixer + named bone hooks).
 */
const BUILDERS = {
  noonwife: () => buildNoonwife(),
  hollow_saint: (o) => buildSaint(o?.pose | 0),
  glarekin: () => buildGlarekin(),
  king_in_yellow: () => buildKing(),
  your_shadow: () => buildShadow(),
  echo_stag: () => buildStag(),
};
const ASSET_IDS = { noonwife: 'noonwife', hollow_saint: 'hollow_saint', glarekin: 'glarekin', king_in_yellow: 'king_in_yellow' };

// GLB front axis: finished Hunyuan assets face -Z; game rigs use +Z forward.
const FACE_YAW = { noonwife: Math.PI, hollow_saint: Math.PI, glarekin: Math.PI, king_in_yellow: Math.PI };
let _realCoronaMat = null;

function wrapReal(kind, templates, height) {
  const root = new THREE.Group(); root.name = kind + '_model';
  const lods = {}; const mats = []; const clothMats = []; const glareShells = []; const glareCores = [];
  const body = new THREE.Group(); body.name = kind + '_body'; root.add(body);
  const bb = new THREE.Box3().setFromObject(templates[0], true);
  const yMin = bb.min.y, ySpan = Math.max(0.01, bb.max.y - bb.min.y);
  const sc = height / ySpan;
  const faceYaw = FACE_YAW[kind] ?? Math.PI;
  const faceSign = Math.abs(faceYaw - Math.PI) < 0.1 ? -1 : 1;

  const fitWrap = (tpl) => {
    const g = cloneSkinned(tpl);
    g.traverse((o) => {
      if (o.isMesh && o.material) {
        o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
        const arr = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of arr) {
          mats.push(m);
          const isMask = /mask/i.test(o.name || '');
          if (kind === 'noonwife' && m.isMeshStandardMaterial) {
            patchCloth(m, { yMin, ySpan, hemFrac: 0.72, sway: 0.11, invScale: 1 / sc, headStartFrac: 0.74, faceSign });
            clothMats.push(m);
          } else if (kind === 'king_in_yellow' && !isMask && m.isMeshStandardMaterial) {
            m.transparent = true;
            patchCloth(m, { yMin, ySpan, hemFrac: 0.86, sway: 0.2, invScale: 1 / sc, tattered: true, faceSign });
            clothMats.push(m);
          }
        }
        o.frustumCulled = o.isSkinnedMesh ? false : o.frustumCulled;
      }
    });
    const w = new THREE.Group();
    w.rotation.y = faceYaw;
    g.scale.setScalar(sc);
    g.position.set(-(bb.min.x + bb.max.x) / 2 * sc, -bb.min.y * sc, -(bb.min.z + bb.max.z) / 2 * sc);
    w.add(g); w.userData.inner = g;
    return w;
  };

  const hiW = fitWrap(templates[0]);
  const midW = templates[1] ? fitWrap(templates[1]) : null;
  const loW = templates[2] ? fitWrap(templates[2]) : null;
  body.add(hiW); if (midW) body.add(midW); if (loW) body.add(loW);

  const hi = hiW.userData.inner, mid = midW?.userData.inner || null, lo = loW?.userData.inner || null;
  lods.hi = hi; lods.mid = mid; lods.lo = lo;

  let shell = null, core = null, corona = null;
  if (kind === 'glarekin') {
    hi.traverse((o) => {
      if (o.name === 'shell' && o.isMesh) { o.material = shell = makeGlarekinShell(); o.renderOrder = 5; glareShells.push(shell); }
      if (o.name === 'core' && o.isMesh) { o.material = core = makeGlarekinCore(); o.renderOrder = 4; glareCores.push(core); }
    });
    // Current static single-mesh GLB has no 'shell'/'core' sub-meshes: wrap the single mesh with an additive corona shell + dark core!
    if (!shell) {
      const attachShell = (group) => {
        if (!group) return;
        const overlays = [];
        group.traverse((o) => {
          if (!o.isMesh || o.userData._isOverlay) return;
          const origMats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of origMats) {
            m.transparent = true;
            m.depthWrite = false;
            if (m.color) m.color.multiplyScalar(0.28);
            glareCores.push(m);
          }
          o.renderOrder = 4;
          const sm = makeGlarekinShell();
          mats.push(sm);
          glareShells.push(sm);
          const ov = new THREE.Mesh(o.geometry, sm);
          ov.name = 'glarekin_shell_overlay';
          ov.userData._isOverlay = true;
          ov.scale.setScalar(1.06);
          ov.renderOrder = 5;
          overlays.push([o.parent, ov, o]);
        });
        for (const [parent, ov, src] of overlays) {
          ov.position.copy(src.position);
          ov.rotation.copy(src.rotation);
          ov.scale.copy(src.scale).multiplyScalar(1.06);
          parent.add(ov);
        }
      };
      attachShell(hi);
      attachShell(mid);
      _realCoronaMat ||= new THREE.SpriteMaterial({ map: glowTex(), color: 0xfff1c0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 });
      corona = new THREE.Sprite(_realCoronaMat.clone());
      corona.scale.setScalar(1.4);
      corona.position.set(0, height * 0.6, 0.35);
      corona.renderOrder = 6;
      body.add(corona);
      mats.push(corona.material);
    }
  }

  // Optional skeleton / AnimationMixer hook for rigged GLBs
  let hasSkeleton = false;
  hi.traverse((o) => { if (o.isSkinnedMesh && o.skeleton) hasSkeleton = true; });
  const headNode = hi.getObjectByName('head') || hi.getObjectByName('Head') || hi.getObjectByName('neck') || null;
  const anims = templates[0].userData?.animations;
  const mixer = anims?.length ? new THREE.AnimationMixer(hi) : null;
  const actions = {};
  if (mixer) for (const c of anims) actions[c.name] = mixer.clipAction(c);

  let seed = (Math.random() * 65535) | 1;
  const rig = {
    root, kind, height, lods, materials: mats, clothMats,
    parts: { shell, core, corona, body, head: headNode },
    real: true, hasSkeleton, mixer, actions, lod: 0, eyeLocal: null,
    _ph: (seed % 628) * 0.01, _tw: 0, _ty: 0, _tz: 0, _seed: seed,
    _nextRand() { rig._seed = (rig._seed * 1664525 + 1013904223) >>> 0; return rig._seed / 4294967296; },
  };
  const eye = hi.getObjectByName('eye_crack');
  if (eye) rig.eyeLocal = eye.position.clone();

  rig.setLod = (l) => {
    rig.lod = l;
    const useMid = l === 1 && midW, useLo = l >= 2 && loW;
    hiW.visible = !useMid && !useLo;
    if (midW) midW.visible = !!useMid;
    if (loW) loW.visible = !!useLo;
  };
  rig.setFade = (a) => {
    for (const m of clothMats) if (m.userData?.cloth) m.userData.cloth.uDissolve.value = 1 - a;
    for (const m of mats) {
      if (m.userData?.cloth && kind === 'noonwife') continue; // noonwife uses shader dissolve
      m.transparent = a < 1;
      m.opacity = a;
    }
  };
  rig.play = (re, fadeSec = 0.2) => {
    if (!mixer) return;
    const k = Object.keys(actions).find((n) => re.test(n));
    if (!k || rig._cur === k) return;
    actions[k].reset().fadeIn(fadeSec).play();
    if (rig._cur && actions[rig._cur]) actions[rig._cur].fadeOut(fadeSec);
    rig._cur = k;
  };
  rig.tick = (dt, t, c) => {
    // 1. Shader uniforms (cloth sway, head/veil vertex twist, dissolve)
    const sw = c.sway ?? 1;
    const shaderHeadYaw = !mixer && !headNode && kind === 'noonwife' ? (c.headYaw || 0) : 0;
    const shaderHeadTilt = !mixer && !headNode && kind === 'noonwife' ? (c.headTilt || 0) : 0;
    for (let i = 0; i < clothMats.length; i++) {
      const m = clothMats[i];
      setClothTime(m, t + i * 0.7, sw, shaderHeadYaw, shaderHeadTilt);
      if (c.dissolve !== undefined) m.userData.cloth.uDissolve.value = c.dissolve;
    }

    // 2. Skeletal mixer OR static-GLB procedural motion
    if (mixer) {
      mixer.timeScale = c.frozen ? 0 : (c.animSpeed ?? 1);
      mixer.update(dt);
      if (c.anim) rig.play(c.anim);
      if (headNode && !c.frozen) {
        headNode.rotation.y = c.headYaw || 0;
        headNode.rotation.x = c.headTilt || 0;
      }
    } else {
      animateStatic(kind, body, rig, dt, t, c);
    }

    // 3. Glarekin shell / core / corona pulse
    const pulse = c.pulse ?? 1;
    const jit = c.jitter ?? 0;
    for (let i = 0; i < glareShells.length; i++) {
      const u = glareShells[i].uniforms;
      u.uTime.value = t; u.uVis.value = c.vis; u.uGoggle.value = c.goggle; u.uFade.value = c.fade ?? 1;
      u.uPulse.value = pulse; u.uJitter.value = jit;
    }
    const coreOp = clamp(Math.max((c.goggle || 0) * 0.9, (c.vis || 0) * 0.28), 0, 0.9) * (c.fade ?? 1);
    for (let i = 0; i < glareCores.length; i++) glareCores[i].opacity = coreOp;
    if (corona) {
      corona.material.opacity = (c.vis || 0) * (1 - (c.goggle || 0) * 0.8) * 0.75 * (c.fade ?? 1) * clamp(0.6 + 0.4 * pulse, 0.3, 1.5);
      corona.scale.setScalar(1.25 + 0.45 * pulse);
    }

    // 4. Noonwife veil/emissive goggle dampening
    if (kind === 'noonwife') {
      const em = (c.goggles ? 0.15 : 1) * (c.glow ?? 1);
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        if (m.emissive && m.emissiveIntensity > 0) m.emissiveIntensity = em;
      }
    }
  };
  rig.reset = () => {
    rig._cur = null; mixer?.stopAllAction(); rig.setFade(1);
    body.position.set(0, 0, 0); body.rotation.set(0, 0, 0); body.scale.set(1, 1, 1);
    for (const m of clothMats) {
      if (m.userData?.cloth) {
        m.userData.cloth.uDissolve.value = 0;
        m.userData.cloth.uHeadYaw.value = 0;
        m.userData.cloth.uHeadTilt.value = 0;
      }
    }
  };
  rig.dispose = () => { mats.forEach((m) => m.dispose?.()); };
  rig.setLod(0);
  return rig;
}

export function createModels(ctx) {
  const real = new Map(); const pool = new Map();
  let wife = null; // NOONWIFE-V2
  const sizes = { noonwife: 3.2, hollow_saint: 2.6, glarekin: 1.1, king_in_yellow: 4 };
  const api = {
    real,
    /** Probe assets once. If a real glb exists it is used for that kind; otherwise the procedural rig. Never throws. */
    async preload(kinds = Object.keys(ASSET_IDS)) {
      for (const kind of kinds) {
        const id = ASSET_IDS[kind]; if (!id || !ctx.assets?.load) continue;
        // NOONWIFE-V2: her rigged model (wifeRig.js); the old static one only if it is missing
        if (kind === 'noonwife') {
          try { const g = await ctx.assets.load('noonwife_v2', { lod: 0 }); if (!g.userData.placeholder) { const c = cloneSkinned(g); c.userData.animations = g.userData.animations; createWifeRig(c).dispose(); wife = g; continue; } } catch (e) { console.warn('[models] noonwife_v2', e); }
        }
        try {
          const g0 = await ctx.assets.load(id, { lod: 0 }); if (g0.userData.placeholder) continue;
          const tpls = [g0];
          for (const l of [1, 2]) {
            try { const g = await ctx.assets.load(id, { lod: l }); if (!g.userData.placeholder) tpls[l] = g; } catch (e) { /* optional */ }
          }
          real.set(kind, tpls);
        } catch (e) { /* procedural */ }
      }
    },
    acquire(kind, opts) {
      const key = kind === 'hollow_saint' ? kind + (opts?.pose | 0) : kind;
      const list = pool.get(key);
      let rig = list?.pop();
      if (!rig) {
        if (kind === 'noonwife' && wife) { const g = cloneSkinned(wife); g.userData.animations = wife.userData.animations; rig = createWifeRig(g); } // NOONWIFE-V2
        else if (real.has(kind)) rig = wrapReal(kind, real.get(kind), sizes[kind]);
        else { const b = BUILDERS[kind]; if (!b) throw new Error('no model for ' + kind); rig = b(opts); }
        rig.poolKey = key;
      }
      rig.root.visible = true; rig.reset?.(); rig.setLod(0); return rig;
    },
    release(rig) {
      if (!rig) return;
      rig.root.removeFromParent(); rig.root.visible = false; rig.reset?.();
      let l = pool.get(rig.poolKey); if (!l) pool.set(rig.poolKey, (l = []));
      if (l.length < 24) l.push(rig); else rig.dispose?.();
    },
    dispose() { for (const l of pool.values()) l.forEach((r) => r.dispose?.()); pool.clear(); },
  };
  return api;
}
