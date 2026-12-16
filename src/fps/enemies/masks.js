import * as THREE from 'three';
import { ENEMY_CFG, TAU, clamp, lerp, smoothstep, rnd, angDiff } from './config.js';

/**
 * Builds the procedural porcelain Pallid Mask shell (~0.45 m tall, +Z forward)
 * with sculpted brow/nose/cheeks/elongated chin and cut-out almond eye holes.
 */
function buildProceduralMaskGeometry() {
  const cols = 26;
  const rows = 28;
  const pos = [];
  const uvs = [];
  const idx = [];

  for (let iy = 0; iy <= rows; iy++) {
    const v = iy / rows; // 0 = chin, 1 = forehead
    const phi = lerp(-Math.PI * 0.46, Math.PI * 0.46, v);
    for (let ix = 0; ix <= cols; ix++) {
      const u = ix / cols; // 0 = left edge, 1 = right edge
      const theta = lerp(-Math.PI * 0.44, Math.PI * 0.44, u);

      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      const ct = Math.cos(theta);
      const st = Math.sin(theta);

      // Base theatrical oval ellipsoid (~0.30 m wide, ~0.45 m tall)
      let x = st * cp * 0.155;
      let y = sp * 0.225;
      let z = ct * cp * 0.115;

      // Elongated uncanny chin taper
      if (v < 0.45) {
        const chinT = (0.45 - v) / 0.45;
        x *= 1.0 - 0.26 * chinT * chinT;
        y -= 0.022 * chinT * chinT;
      }

      // Subtle brow ridge & cheekbones
      const brow = Math.exp(-Math.pow((v - 0.67) / 0.08, 2)) * (1.0 - Math.abs(theta) * 0.4);
      const cheek = Math.exp(-Math.pow((v - 0.46) / 0.11, 2)) * Math.exp(-Math.pow((Math.abs(x) - 0.075) / 0.045, 2));
      z += brow * 0.015 + cheek * 0.012;

      // Delicate narrow nose bridge
      const noseX = Math.exp(-Math.pow(x / 0.022, 2));
      const noseY = smoothstep(0.36, 0.50, v) * (1.0 - smoothstep(0.56, 0.72, v));
      z += noseX * noseY * 0.026;

      // Thin closed lips ridge
      const lipX = Math.exp(-Math.pow(x / 0.044, 2));
      const lipY = Math.exp(-Math.pow((v - 0.26) / 0.022, 2));
      z += lipX * lipY * 0.008;

      // Gently curl rim inward around outer silhouette
      const rim = Math.pow(Math.max(Math.abs(u - 0.5) * 2, Math.abs(v - 0.5) * 2), 3.0);
      z -= rim * 0.018;

      pos.push(x, y, z);
      uvs.push(u, v);
    }
  }

  // Test if triangle centroid falls inside either tilted almond eye cutout
  const inEyeHole = (cx, cy) => {
    for (const s of [-1, 1]) {
      const dx = cx - s * 0.056;
      const dy = cy - 0.046;
      const ang = s * -0.14;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const rx = dx * ca - dy * sa;
      const ry = dx * sa + dy * ca;
      if ((rx * rx) / (0.036 * 0.036) + (ry * ry) / (0.020 * 0.020) < 1.0) return true;
    }
    return false;
  };

  for (let iy = 0; iy < rows; iy++) {
    for (let ix = 0; ix < cols; ix++) {
      const a = iy * (cols + 1) + ix;
      const b = a + 1;
      const c = a + (cols + 1) + 1;
      const d = a + (cols + 1);
      const cx = (pos[a * 3] + pos[b * 3] + pos[c * 3] + pos[d * 3]) * 0.25;
      const cy = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1] + pos[d * 3 + 1]) * 0.25;
      if (inEyeHole(cx, cy)) continue;
      idx.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds hairline fracture lines across the mask face, revealed when damaged.
 */
function buildCrackGeometry() {
  const segs = [
    [-0.075, 0.06, 0.108, -0.02, 0.095, 0.118, 0.008],
    [-0.02, 0.095, 0.118, 0.035, 0.15, 0.104, 0.006],
    [0.055, 0.025, 0.112, 0.095, -0.045, 0.102, 0.007],
    [0.095, -0.045, 0.102, 0.045, -0.125, 0.095, 0.006],
    [-0.04, -0.02, 0.116, -0.075, -0.11, 0.098, 0.007],
  ];
  const pos = [];
  const idx = [];
  let v0 = 0;
  for (const [x0, y0, z0, x1, y1, z1, w] of segs) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const l = Math.hypot(dx, dy) || 1;
    const px = (-dy / l) * w;
    const py = (dx / l) * w;
    pos.push(
      x0 - px, y0 - py, z0,
      x0 + px, y0 + py, z0,
      x1 + px * 0.4, y1 + py * 0.4, z1,
      x1 - px * 0.4, y1 - py * 0.4, z1,
    );
    idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
    v0 += 4;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Builds a procedural Verlet ribbon strip (world-space vertex buffer updated each frame).
 */
function createVerletRibbon(sceneRoot) {
  const N = 10;
  const segLen = 0.072;
  const baseHalfW = 0.026;
  const pos = new Float32Array(N * 2 * 3);
  const idx = [];
  for (let i = 0; i < N - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(pos, 3);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attr);
  geo.setIndex(idx);

  const mat = new THREE.MeshStandardMaterial({
    color: 0xe8b923,
    emissive: 0x3b2a00,
    emissiveIntensity: 0.35,
    roughness: 0.65,
    metalness: 0.02,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.96,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  sceneRoot.add(mesh);

  const curr = Array.from({ length: N }, () => new THREE.Vector3());
  const prev = Array.from({ length: N }, () => new THREE.Vector3());
  const _diff = new THREE.Vector3();
  const _tan = new THREE.Vector3();
  const _side = new THREE.Vector3();
  const _up = new THREE.Vector3(0, 1, 0);

  function resetAt(anchorWorld) {
    for (let i = 0; i < N; i++) {
      curr[i].copy(anchorWorld).add(new THREE.Vector3(i * 0.015, -i * segLen * 0.85, -i * segLen * 0.45));
      prev[i].copy(curr[i]);
    }
    syncGeometry(new THREE.Vector3(1, 0, 0));
  }

  function step(dt, anchorWorld, sideAxisWorld, time) {
    const dt2 = dt * dt;
    curr[0].copy(anchorWorld);
    prev[0].copy(anchorWorld);

    for (let i = 1; i < N; i++) {
      const c = curr[i];
      const p = prev[i];
      const vx = (c.x - p.x) * 0.92;
      const vy = (c.y - p.y) * 0.92;
      const vz = (c.z - p.z) * 0.92;
      p.copy(c);
      const flutter = Math.sin(time * 7.2 + i * 0.75) * 3.8 + Math.cos(time * 4.5 + i * 0.4) * 2.2;
      const ax = sideAxisWorld.x * flutter + Math.sin(time * 1.9 + i) * 1.8;
      const ay = -6.8 + Math.cos(time * 5.1 + i * 0.6) * 1.4;
      const az = sideAxisWorld.z * flutter + Math.cos(time * 2.1 + i) * 1.8;
      c.x += vx + ax * dt2;
      c.y += vy + ay * dt2;
      c.z += vz + az * dt2;
    }

    // Distance constraints (4 relaxation passes)
    for (let iter = 0; iter < 4; iter++) {
      curr[0].copy(anchorWorld);
      for (let i = 0; i < N - 1; i++) {
        _diff.subVectors(curr[i + 1], curr[i]);
        const d = _diff.length() || 1e-4;
        const corr = (d - segLen) / d;
        if (i === 0) {
          curr[i + 1].addScaledVector(_diff, -corr);
        } else {
          curr[i].addScaledVector(_diff, corr * 0.5);
          curr[i + 1].addScaledVector(_diff, -corr * 0.5);
        }
      }
    }

    syncGeometry(sideAxisWorld);
  }

  function syncGeometry(sideAxisWorld) {
    for (let i = 0; i < N; i++) {
      if (i < N - 1) _tan.subVectors(curr[i + 1], curr[i]);
      else _tan.subVectors(curr[i], curr[i - 1]);
      _side.crossVectors(_tan, sideAxisWorld);
      if (_side.lengthSq() < 1e-5) _side.crossVectors(_tan, _up);
      if (_side.lengthSq() < 1e-5) _side.set(1, 0, 0);
      _side.normalize();

      const t = i / (N - 1);
      // Slight frayed notch at tip
      const hw = baseHalfW * (1 - t * 0.68) * (i === N - 1 ? 0.35 : 1.0);
      const o = i * 6;
      pos[o + 0] = curr[i].x - _side.x * hw;
      pos[o + 1] = curr[i].y - _side.y * hw;
      pos[o + 2] = curr[i].z - _side.z * hw;
      pos[o + 3] = curr[i].x + _side.x * hw;
      pos[o + 4] = curr[i].y + _side.y * hw;
      pos[o + 5] = curr[i].z + _side.z * hw;
    }
    attr.needsUpdate = true;
    geo.computeVertexNormals();
  }

  return { mesh, mat, resetAt, step, dispose: () => { geo.dispose(); mat.dispose(); } };
}

/**
 * Checks in browser whether public/assets/pallid_mask/pallid_mask_lod0.glb exists,
 * and if so loads and normalizes it to 0.45 m height facing +Z.
 */
async function tryLoadMaskGlb(url) {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  try {
    const res = await fetch(url, { method: 'HEAD' });
    if (!res.ok || /text\/html/i.test(res.headers.get('content-type') || '')) return null;
    const [{ GLTFLoader }, { MeshoptDecoder }, { KTX2Loader }] = await Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      import('three/examples/jsm/libs/meshopt_decoder.module.js'),
      import('three/examples/jsm/loaders/KTX2Loader.js'),
    ]);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const renderer = window.noontide?.renderer;
    if (renderer) {
      const k2 = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer);
      loader.setKTX2Loader(k2);
    }
    const gltf = await loader.loadAsync(url);
    const model = gltf.scene;
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const sz = box.getSize(new THREE.Vector3());
    const scale = ENEMY_CFG.masks.height / Math.max(sz.y, 0.01);
    model.scale.setScalar(scale);
    model.updateMatrixWorld(true);
    box.setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    model.position.sub(center);

    const wrap = new THREE.Group();
    wrap.rotation.y = Math.PI; // project asset convention: Hunyuan GLBs face -Z
    wrap.add(model);
    return wrap;
  } catch {
    return null;
  }
}

/**
 * Creates and manages Pallid Masks (2-5 floating porcelain stalkers from late morning).
 */
export function createPallidMasks({ scene, groundHeight, getSunweight, getPlayer, damagePlayer, sfx, fx }) {
  const cfg = ENEMY_CFG.masks;
  const MAX = cfg.maxPool;

  const root = new THREE.Group();
  root.name = 'enemies_masks';
  scene.add(root);

  const procGeo = buildProceduralMaskGeometry();
  const crackGeo = buildCrackGeometry();
  const eyeSocketGeo = new THREE.SphereGeometry(0.115, 14, 12, -Math.PI * 0.4, Math.PI * 0.8, Math.PI * 0.2, Math.PI * 0.55);
  const eyeDiscGeo = new THREE.CircleGeometry(0.5, 24);

  const bodyHbGeo = new THREE.BoxGeometry(...cfg.bodyHitboxSize);
  const eyeHbGeo = new THREE.BoxGeometry(...cfg.eyeHitboxSize);
  const hbMat = new THREE.MeshBasicMaterial({ visible: false });

  let loadedGlbTemplate = null;
  // Async optional GLB check at load time
  const glbReady = tryLoadMaskGlb(cfg.glbUrl).then((wrap) => {
    if (!wrap) return;
    loadedGlbTemplate = wrap;
    for (const m of masks) attachGlbVisual(m, wrap);
  });

  function attachGlbVisual(m, template) {
    if (m.glbGroup) return;
    const clone = template.clone(true);
    const glbMats = [];
    clone.traverse((o) => {
      if (o.isMesh && o.material) {
        o.material = Array.isArray(o.material) ? o.material.map((mt) => mt.clone()) : o.material.clone();
        for (const mt of [].concat(o.material)) {
          mt.side = THREE.FrontSide;
          mt.userData._origOpacity = mt.opacity ?? 1;
          mt.userData._origTransparent = !!mt.transparent;
          mt.userData._origEmissive = mt.emissive ? mt.emissive.getHex() : 0;
          mt.userData._origEmissiveI = mt.emissiveIntensity ?? 0;
          glbMats.push(mt);
        }
        o.castShadow = true;
      }
    });
    m.glbMats = glbMats;
    m.procGroup.visible = false;
    // pitch-black eye voids: unlit disc just behind the eye band inside the mask + unlit black backfaces on the mask shell
    if (!template.userData.box) { template.updateMatrixWorld(true); template.userData.box = new THREE.Box3().setFromObject(template); }
    { const bx = template.userData.box, sz = bx.getSize(new THREE.Vector3()), c = bx.getCenter(new THREE.Vector3());
      const disc = new THREE.Mesh(eyeDiscGeo, m.eyeBackMat); disc.userData.noShatter = true;
      disc.scale.set(Math.min(sz.x * 0.56, 0.17), Math.min(sz.y * 0.18, 0.075), 1);
      disc.position.set(c.x, c.y + sz.y * 0.10, bx.max.z - Math.min(0.065, sz.z * 0.25));
      m.visualRoot.add(disc); m.eyeDisc = disc;
      m.crackMesh.position.set(c.x, c.y, Math.max(0, bx.max.z - 0.115));
      m.eyeHitbox.position.set(c.x, c.y + sz.y * 0.10, Math.max(cfg.eyeHitboxOffset[2], bx.max.z - 0.04)); }
    m.eyeInnerMat = new THREE.MeshBasicMaterial({ color: 0x020202, side: THREE.BackSide, transparent: false, opacity: 1 });
    const inners = []; clone.traverse((o) => { if (o.isMesh) inners.push(o); });
    for (const o of inners) { const bk = new THREE.Mesh(o.geometry, m.eyeInnerMat); bk.userData.noShatter = true; o.add(bk); }
    m.glbGroup = clone;
    m.visualRoot.add(clone);
  }

  const masks = Array.from({ length: MAX }, (_, i) => {
    const group = new THREE.Group();
    group.name = `pallid_mask_${i}`;
    group.visible = false;
    root.add(group);

    const visualRoot = new THREE.Group();
    group.add(visualRoot);

    const procGroup = new THREE.Group();
    visualRoot.add(procGroup);

    const porcelainMat = new THREE.MeshStandardMaterial({
      color: 0xf5f0e4,
      roughness: 0.15,
      metalness: 0.04,
      emissive: 0x000000,
      emissiveIntensity: 0,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1,
    });

    const maskMesh = new THREE.Mesh(procGeo, porcelainMat);
    maskMesh.castShadow = true;
    procGroup.add(maskMesh);

    // Recessed pitch-black unlit eye socket liner behind the cut-out eye holes
    const eyeBackMat = new THREE.MeshBasicMaterial({
      color: 0x020202,
      side: THREE.DoubleSide,
      transparent: false,
      opacity: 1,
    });
    const eyeBack = new THREE.Mesh(eyeSocketGeo, eyeBackMat);
    eyeBack.position.set(0, 0.035, -0.015);
    eyeBack.scale.set(1.15, 0.85, 0.92);
    eyeBack.userData.noShatter = true;
    procGroup.add(eyeBack);

    // Hairline crack decal mesh shown after taking body damage (attached to visualRoot so both proc and GLB show it)
    const crackMat = new THREE.MeshBasicMaterial({
      color: 0x2a1f12,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const crackMesh = new THREE.Mesh(crackGeo, crackMat);
    crackMesh.visible = false;
    crackMesh.userData.noShatter = true;
    visualRoot.add(crackMesh);

    const ribbon = createVerletRibbon(root);

    // Hitboxes: eyeHitbox sits slightly forward of bodyHitbox so shots to the eye area hit it first
    const bodyHitbox = new THREE.Mesh(bodyHbGeo, hbMat);
    bodyHitbox.position.set(0, 0, -0.02);
    group.add(bodyHitbox);

    const eyeHitbox = new THREE.Mesh(eyeHbGeo, hbMat);
    eyeHitbox.position.set(...cfg.eyeHitboxOffset);
    group.add(eyeHitbox);

    return {
      idx: i,
      kind: 'pallid_mask',
      active: false,
      state: 'drift', // 'drift' | 'pause' | 'lunge' | 'recover' | 'flee' | 'retreat'
      group,
      visualRoot,
      procGroup,
      glbGroup: null,
      glbMats: null,
      porcelainMat,
      eyeBackMat,
      crackMesh,
      ribbon,
      bodyHitbox,
      eyeHitbox,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      yaw: 0,
      spinVel: 0,
      tiltZ: 0,
      pitchX: 0,
      hp: cfg.hp,
      stateT: 0,
      flash: 0,
      opacity: 1,
      seed: rnd(0, TAU),
      hitDealt: false,
      fleeDir: new THREE.Vector3(),
    };
  });

  let elapsed = 0;
  let everEmergent = false;
  const _anchor = new THREE.Vector3();
  const _sideAxis = new THREE.Vector3();
  const _v1 = new THREE.Vector3();

  function computeAnchorWorld(m, outAnchor, outSide) {
    m.group.updateMatrixWorld(true);
    outAnchor.set(0.142, 0.055, -0.015).applyMatrix4(m.visualRoot.matrixWorld);
    outSide.set(1, 0, 0).transformDirection(m.visualRoot.matrixWorld);
  }

  function spawnOne(m, pPos, customPos = null) {
    m.active = true;
    m.state = 'drift';
    m.hp = cfg.hp;
    m.stateT = 0;
    m.flash = 0;
    m.opacity = 0.05;
    m.spinVel = 0;
    m.tiltZ = 0;
    m.pitchX = 0;
    m.hitDealt = false;
    m.crackMesh.visible = false;
    const fade = m.opacity < 0.99;
    m.porcelainMat.opacity = m.opacity;
    m.eyeBackMat.transparent = fade; m.eyeBackMat.opacity = m.opacity;
    if (m.eyeInnerMat) { m.eyeInnerMat.transparent = fade; m.eyeInnerMat.opacity = m.opacity; }
    if (m.glbMats) for (const mt of m.glbMats) { mt.transparent = fade || mt.userData._origTransparent; mt.opacity = mt.userData._origOpacity * m.opacity; }
    m.ribbon.mat.opacity = 0.96;

    if (loadedGlbTemplate && !m.glbGroup) attachGlbVisual(m, loadedGlbTemplate);

    if (customPos) {
      m.pos.copy(customPos);
    } else {
      const a = rnd(0, TAU);
      const r = rnd(cfg.spawnMinR, cfg.spawnMaxR);
      const x = pPos.x + Math.cos(a) * r;
      const z = pPos.z + Math.sin(a) * r;
      m.pos.set(x, Math.max(groundHeight(x, z) + cfg.hoverHeight, pPos.y + 1.5), z);
    }
    m.yaw = Math.atan2(pPos.x - m.pos.x, pPos.z - m.pos.z);
    m.vel.set(0, 0, 0);

    m.group.visible = true;
    m.bodyHitbox.visible = true;
    m.eyeHitbox.visible = true;
    syncVisual(m);
    computeAnchorWorld(m, _anchor, _sideAxis);
    m.ribbon.resetAt(_anchor);
    m.ribbon.mesh.visible = true;
  }

  function despawn(m) {
    m.active = false;
    m.group.visible = false;
    m.bodyHitbox.visible = false;
    m.eyeHitbox.visible = false;
    m.ribbon.mesh.visible = false;
  }

  function syncVisual(m) {
    m.group.position.copy(m.pos);
    m.group.rotation.y = m.yaw;
    m.visualRoot.rotation.set(m.pitchX, 0, m.tiltZ);
  }

  function hit(target, damage, point, dir) {
    const m = target?.enemy;
    if (!m || !m.active) return { killed: false };

    const isHead = target.head === true;
    const effDamage = isHead ? damage * cfg.headDamageMul : damage;
    m.hp -= effDamage;
    m.flash = 1.0;

    if (m.hp <= 0) {
      const nPieces = Math.round(rnd(cfg.shatterMin, cfg.shatterMax));
      fx.spawnMaskShatter(m.visualRoot, point || m.pos, dir, nPieces);
      sfx?.play?.(isHead ? 'mask_headshot' : 'mask_shatter', m.pos);
      despawn(m);
      return { killed: true };
    }

    // Non-lethal hit: reveal crack decal + recoil spin + brief flee
    m.crackMesh.visible = true;
    m.spinVel = (Math.random() < 0.5 ? -1 : 1) * 21.0;
    m.state = 'flee';
    m.stateT = 0;
    const player = getPlayer();
    const awayX = m.pos.x - player.pos.x;
    const awayZ = m.pos.z - player.pos.z;
    const al = Math.hypot(awayX, awayZ) || 1;
    const side = Math.random() < 0.5 ? -1 : 1;
    m.fleeDir.set(
      (awayX / al) * 0.55 - (awayZ / al) * 0.8 * side,
      0.15,
      (awayZ / al) * 0.55 + (awayX / al) * 0.8 * side,
    ).normalize();

    fx.spawnDust(point || m.pos, 6, 0xf4efe4, { speed: 1.8, scale: 0.75, life: 0.45, gravity: 2.0 });
    sfx?.play?.('mask_crack', m.pos);
    return { killed: false };
  }

  function targetCount(W) {
    if (W < ENEMY_CFG.sun.maskMinW) return 0;
    return Math.round(lerp(cfg.minCount, cfg.maxCount, smoothstep(ENEMY_CFG.sun.maskMinW, 0.95, W)));
  }

  function update(dt, sunOverride = null) {
    if (dt <= 0) return;
    elapsed += dt;

    const W = sunOverride != null ? sunOverride : clamp(getSunweight(), 0, 1);
    const player = getPlayer();
    const pPos = player.pos;
    const pHeadY = pPos.y + 1.54;

    if (W >= ENEMY_CFG.sun.maskMinW) everEmergent = true;
    const shouldRetreat = W < (everEmergent ? ENEMY_CFG.sun.maskRetreatW : ENEMY_CFG.sun.maskMinW);
    const desired = shouldRetreat ? 0 : targetCount(W);

    let activeCount = 0;
    for (const m of masks) if (m.active) activeCount++;

    if (shouldRetreat) {
      for (const m of masks) {
        if (m.active && m.state !== 'retreat') {
          m.state = 'retreat';
          m.stateT = 0;
        }
      }
    } else if (activeCount < desired) {
      const slot = masks.find((m) => !m.active);
      if (slot) spawnOne(slot, pPos);
    }

    for (const m of masks) {
      if (!m.active) continue;
      m.stateT += dt;
      m.flash = Math.max(0, m.flash - dt * 5.5);

      const dx = pPos.x - m.pos.x;
      const dz = pPos.z - m.pos.z;
      const distXZ = Math.hypot(dx, dz);

      if (distXZ > cfg.despawnR && m.state !== 'retreat') {
        despawn(m);
        continue;
      }

      const targetYaw = Math.atan2(dx, dz);
      const bobY = Math.sin(elapsed * cfg.bobFreq + m.seed) * cfg.bobAmp;
      const baseHoverY = Math.max(groundHeight(m.pos.x, m.pos.z) + cfg.hoverHeight, pHeadY) + bobY;

      if (m.state === 'retreat') {
        m.opacity = Math.max(0, m.opacity - dt * 0.65);
        m.yaw += angDiff(m.yaw, targetYaw + Math.PI) * clamp(dt * 3, 0, 1);
        m.pos.y += 1.2 * dt;
        const inv = 1 / Math.max(distXZ, 0.1);
        m.pos.x -= dx * inv * 2.5 * dt;
        m.pos.z -= dz * inv * 2.5 * dt;
        const fade = m.opacity < 0.99;
        m.porcelainMat.opacity = m.opacity;
        m.eyeBackMat.transparent = fade; m.eyeBackMat.opacity = m.opacity;
        if (m.eyeInnerMat) { m.eyeInnerMat.transparent = fade; m.eyeInnerMat.opacity = m.opacity; }
        if (m.glbMats) for (const mt of m.glbMats) { mt.transparent = fade || mt.userData._origTransparent; mt.opacity = mt.userData._origOpacity * m.opacity; }
        m.ribbon.mat.opacity = m.opacity * 0.96;
        if (m.opacity <= 0.02 || m.stateT > 2.0) {
          despawn(m);
          continue;
        }
      } else {
        m.opacity = Math.min(1, m.opacity + dt * 1.4);
        const fade = m.opacity < 0.99;
        m.porcelainMat.opacity = m.opacity;
        m.eyeBackMat.transparent = fade; m.eyeBackMat.opacity = m.opacity;
        if (m.eyeInnerMat) { m.eyeInnerMat.transparent = fade; m.eyeInnerMat.opacity = m.opacity; }
        if (m.glbMats) for (const mt of m.glbMats) { mt.transparent = fade || mt.userData._origTransparent; mt.opacity = mt.userData._origOpacity * m.opacity; }
        m.ribbon.mat.opacity = m.opacity * 0.96;
      }

      if (m.state === 'drift') {
        m.yaw += angDiff(m.yaw, targetYaw) * clamp(dt * 12, 0, 1);
        m.tiltZ = lerp(m.tiltZ, Math.sin(elapsed * 1.1 + m.seed) * 0.08, dt * 4);
        m.pitchX = lerp(m.pitchX, 0.04, dt * 4);

        const spd = cfg.driftSpeedBase + cfg.driftSpeedNoonBonus * W;
        const inv = 1 / Math.max(distXZ, 1e-4);
        const weave = Math.sin(elapsed * 1.4 + m.seed) * 0.55;
        m.vel.set(
          (dx * inv - dz * inv * weave) * spd,
          (baseHoverY - m.pos.y) * 3.0,
          (dz * inv + dx * inv * weave) * spd,
        );
        m.pos.addScaledVector(m.vel, dt);

        if (player.alive && distXZ <= cfg.pauseDist) {
          m.state = 'pause';
          m.stateT = 0;
          m.vel.set(0, 0, 0);
        }
      } else if (m.state === 'pause') {
        // Eerie hover pause before fast lunge, tilting head slightly
        m.yaw += angDiff(m.yaw, targetYaw) * clamp(dt * 14, 0, 1);
        const pauseDur = lerp(cfg.pauseDurBase, cfg.pauseDurMin, W);
        const p = clamp(m.stateT / pauseDur);
        m.tiltZ = lerp(m.tiltZ, 0.24 * (m.idx % 2 === 0 ? 1 : -1), dt * 6);
        m.pitchX = lerp(m.pitchX, -0.22 * p, dt * 8);
        m.pos.y = lerp(m.pos.y, baseHoverY + 0.12 * p, dt * 5);

        if (m.stateT >= pauseDur) {
          m.state = 'lunge';
          m.stateT = 0;
          m.hitDealt = false;
          _v1.set(pPos.x - m.pos.x, pHeadY - m.pos.y, pPos.z - m.pos.z).normalize();
          m.vel.copy(_v1).multiplyScalar(cfg.lungeSpeed);
          sfx?.play?.('mask_lunge', m.pos);
        }
      } else if (m.state === 'lunge') {
        m.yaw += angDiff(m.yaw, targetYaw) * clamp(dt * 10, 0, 1);
        m.pitchX = lerp(m.pitchX, 0.18, dt * 16);
        m.tiltZ = lerp(m.tiltZ, 0, dt * 10);
        m.pos.addScaledVector(m.vel, dt);
        const minY = groundHeight(m.pos.x, m.pos.z) + 0.45;
        if (m.pos.y < minY) m.pos.y = minY;

        const dHead = Math.hypot(pPos.x - m.pos.x, pHeadY - m.pos.y, pPos.z - m.pos.z);
        if (!m.hitDealt && player.alive && dHead < cfg.contactRadius) {
          m.hitDealt = true;
          damagePlayer?.(cfg.contactDamage, m.pos.clone());
          sfx?.play?.('mask_attack', m.pos);
          m.state = 'recover';
          m.stateT = 0;
        } else if (m.stateT >= cfg.lungeDur) {
          m.state = 'recover';
          m.stateT = 0;
        }
      } else if (m.state === 'recover') {
        m.yaw += angDiff(m.yaw, targetYaw) * clamp(dt * 10, 0, 1);
        m.pitchX = lerp(m.pitchX, 0, dt * 6);
        const inv = 1 / Math.max(distXZ, 1e-4);
        m.pos.x -= dx * inv * 3.8 * dt;
        m.pos.z -= dz * inv * 3.8 * dt;
        m.pos.y = lerp(m.pos.y, baseHoverY, dt * 4);
        if (m.stateT >= cfg.recoverDur) {
          m.state = 'drift';
          m.stateT = 0;
        }
      } else if (m.state === 'flee') {
        // Recoil spin decays while mask darts aside/away briefly when shot
        if (Math.abs(m.spinVel) > 0.4) {
          m.yaw += m.spinVel * dt;
          m.spinVel *= Math.exp(-5.8 * dt);
        } else {
          m.spinVel = 0;
          m.yaw += angDiff(m.yaw, targetYaw) * clamp(dt * 8, 0, 1);
        }
        m.tiltZ = Math.sin(m.stateT * 14) * 0.25 * clamp(1 - m.stateT / cfg.fleeDur);
        const spd = cfg.fleeSpeed * (1 - 0.35 * clamp(m.stateT / cfg.fleeDur));
        m.pos.addScaledVector(m.fleeDir, spd * dt);
        m.pos.y = lerp(m.pos.y, baseHoverY + 0.15, dt * 5);

        if (m.stateT >= cfg.fleeDur) {
          m.state = 'drift';
          m.stateT = 0;
        }
      }

      // Apply hit flash emissive glow
      if (m.flash > 0.01) {
        m.porcelainMat.emissive.setHex(0xffe8a3);
        m.porcelainMat.emissiveIntensity = m.flash * 1.4;
        if (m.glbMats) for (const mt of m.glbMats) if (mt.emissive) { mt.emissive.setHex(0xffe8a3); mt.emissiveIntensity = m.flash * 1.4; }
      } else {
        m.porcelainMat.emissiveIntensity = 0;
        if (m.glbMats) for (const mt of m.glbMats) if (mt.emissive) { mt.emissive.setHex(mt.userData._origEmissive); mt.emissiveIntensity = mt.userData._origEmissiveI; }
      }

      syncVisual(m);
      computeAnchorWorld(m, _anchor, _sideAxis);
      m.ribbon.step(dt, _anchor, _sideAxis, elapsed + m.seed);
    }

    root.updateMatrixWorld(true);
  }

  function appendTargets(out) {
    for (const m of masks) {
      if (!m.active || m.state === 'retreat') continue;
      out.push({ object: m.eyeHitbox, head: true, enemy: m });
      out.push({ object: m.bodyHitbox, head: false, enemy: m });
    }
  }

  function spawnDebug(origin, forward) {
    reset();
    const m = masks[0];
    const x = origin.x + forward.x * 4.8 + forward.z * 1.3;
    const z = origin.z + forward.z * 4.8 - forward.x * 1.3;
    const y = Math.max(groundHeight(x, z) + cfg.hoverHeight, origin.y + 1.54);
    spawnOne(m, origin, new THREE.Vector3(x, y, z));
    m.opacity = 1;
    m.porcelainMat.opacity = 1;
    m.eyeBackMat.transparent = false; m.eyeBackMat.opacity = 1;
    if (m.eyeInnerMat) { m.eyeInnerMat.transparent = false; m.eyeInnerMat.opacity = 1; }
    if (m.glbMats) for (const mt of m.glbMats) { mt.transparent = mt.userData._origTransparent; mt.opacity = mt.userData._origOpacity; }
    m.ribbon.mat.opacity = 0.96;
    root.updateMatrixWorld(true);
  }

  function reset() {
    for (const m of masks) despawn(m);
    everEmergent = false;
  }

  function aliveCount() {
    let n = 0;
    for (const m of masks) if (m.active) n++;
    return n;
  }

  return {
    root,
    update,
    hit,
    appendTargets,
    spawnDebug,
    reset,
    aliveCount,
    ready: glbReady,
    _pool: masks,
  };
}
