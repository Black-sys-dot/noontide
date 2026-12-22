import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ENEMY_CFG, TAU, clamp, lerp, smoothstep, rnd, angDiff } from './config.js';
import { U } from '../../world/shaderlib.js';

/**
 * Builds the moth body geometry (fuzzy thorax, tapered abdomen, head, tiny antennae)
 * oriented with +Z forward and ~6.5 cm length.
 */
function buildMothBodyGeometry() {
  const parts = [];
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3();

  const push = (geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
    geo.applyMatrix4(_m);
    parts.push(geo.index ? geo.toNonIndexed() : geo);
  };

  // Fuzzy thorax + abdomen capsule along Z
  push(new THREE.CapsuleGeometry(0.013, 0.036, 4, 8), 0, 0, -0.004, Math.PI / 2, 0, 0, 1.0, 1.0, 0.9);
  // Head
  push(new THREE.SphereGeometry(0.011, 7, 6), 0, 0.003, 0.025, 0, 0, 0, 1.0, 0.85, 0.9);
  // Two feathered antennae
  for (const s of [-1, 1]) {
    push(new THREE.CylinderGeometry(0.0012, 0.0024, 0.024, 4), s * 0.009, 0.011, 0.036, 0.95, 0, -s * 0.42);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  merged.computeVertexNormals();
  return merged;
}

/**
 * Builds a single wing mesh geometry (span along +X out to ~0.09 m -> 18 cm total wingspan).
 * Includes forewing apex + scalloped hindwing lobe, UV (0..1 span, 0..1 chord).
 */
function buildWingGeometry(side = 1) {
  const nx = 8;
  const nz = 5;
  const pos = [];
  const uvs = [];
  const idx = [];

  for (let ix = 0; ix <= nx; ix++) {
    const u = ix / nx; // 0 = root, 1 = wingtip
    for (let iz = 0; iz <= nz; iz++) {
      const v = iz / nz; // 0 = trailing edge, 1 = leading edge
      const span = 0.008 + u * 0.082; // 0.09 m half-span => 0.18 m wingspan
      // Leading edge sweeps gracefully back; trailing edge has forewing/hindwing scallop
      const leadZ = 0.024 + Math.sin(u * Math.PI * 0.82) * 0.015 - u * u * 0.014;
      const trailScallop = -0.028 - Math.sin(u * Math.PI) * 0.012 + Math.sin(u * Math.PI * 3.0) * 0.0025;
      const z = lerp(trailScallop, leadZ, v) * (1.0 - 0.38 * Math.pow(u, 2.8));
      // Subtle camber arch
      const camber = Math.sin(v * Math.PI) * 0.0035 * (1.0 - u * 0.5);
      pos.push(span * side, camber, z);
      uvs.push(u, v);
    }
  }

  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      const a = ix * (nz + 1) + iz;
      const b = (ix + 1) * (nz + 1) + iz;
      const c = (ix + 1) * (nz + 1) + (iz + 1);
      const d = ix * (nz + 1) + (iz + 1);
      if (side > 0) idx.push(a, b, c, a, c, d);
      else idx.push(a, c, b, a, d, c);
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
 * Custom shader material for Noon Moth wings:
 * powdery chalk-white, faint grey veins, slight translucency, sun backlight & rim light.
 */
function createWingMaterial(side) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uSide: { value: side },
      uSunDir: { value: new THREE.Vector3(0.3, 0.85, 0.4).normalize() },
      uSunCol: { value: new THREE.Vector3(1.0, 0.96, 0.86) },
      uFogColor: { value: new THREE.Color(0xe9e2cf) },
      uFogDensity: { value: 0.0012 },
    },
    vertexShader: /* glsl */`
      attribute vec4 aWing; // x: flapAngle (rad), y: velPhase (rad), z: opacity (0..1), w: hitFlash
      uniform float uSide;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vAlpha;
      varying float vFlash;

      void main() {
        vUv = uv;
        vAlpha = aWing.z;
        vFlash = aWing.w;

        vec3 p = position;
        float hingeX = uSide * 0.008;
        float lx = p.x - hingeX;
        float ang = aWing.x * uSide;
        float ca = cos(ang);
        float sa = sin(ang);

        // Trailing-edge aero flex during stroke
        float flex = (1.0 - uv.y) * uv.x * sin(aWing.y) * 0.012;
        vec3 bent = vec3(lx, p.y + flex, p.z);
        vec3 rotP = vec3(
          hingeX + bent.x * ca - bent.y * sa,
          bent.x * sa + bent.y * ca,
          bent.z
        );

        // Rotate local normal by flap angle
        vec3 nL = normal;
        vec3 rotN = vec3(
          nL.x * ca - nL.y * sa,
          nL.x * sa + nL.y * ca,
          nL.z
        );

        mat4 instM = mat4(1.0);
        #ifdef USE_INSTANCING
          instM = instanceMatrix;
        #endif
        vec4 wp = modelMatrix * instM * vec4(rotP, 1.0);
        vWorldPos = wp.xyz;
        vAlpha *= smoothstep(0.8, 1.5, distance((modelMatrix * instM * vec4(0.0, 0.0, 0.0, 1.0)).xyz, cameraPosition)); // never a raw wing on the lens
        vWorldNormal = normalize(mat3(modelMatrix) * mat3(instM) * rotN);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vAlpha;
      varying float vFlash;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        if (vAlpha < 0.02) discard;

        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        if (!gl_FrontFacing) N = -N;

        // Radial & branching wing venation in UV space
        float u = vUv.x;
        float v = vUv.y;
        float fan = (v - 0.5) / (0.28 + u * 0.85);
        float vein1 = exp(-pow(abs(sin(fan * 11.0 + u * 2.2)), 0.55) * 7.5);
        float vein2 = exp(-pow(abs(sin((fan * 22.0 - u * 4.5))), 0.6) * 9.0) * smoothstep(0.28, 0.78, u);
        float veins = clamp(vein1 * 0.7 + vein2 * 0.45, 0.0, 1.0) * smoothstep(0.05, 0.25, u) * (1.0 - smoothstep(0.86, 1.0, u));

        // Powdery moth scale grain + faint dusky outer border
        float dust = hash21(floor(vUv * 42.0)) * 0.045;
        float borderDust = smoothstep(0.78, 0.99, u) * 0.14 + (1.0 - smoothstep(0.0, 0.12, v)) * 0.10;

        vec3 chalkWhite = vec3(0.94, 0.92, 0.87);
        vec3 veinGrey = vec3(0.64, 0.62, 0.58);
        vec3 baseCol = mix(chalkWhite - dust, veinGrey, veins * 0.55 + borderDust);

        // Lighting: diffuse + sun backlight translucency + pale sky rim light
        float ndl = abs(dot(N, uSunDir)) * 0.48 + max(dot(N, uSunDir), 0.0) * 0.35;
        float scatter = pow(max(dot(-V, uSunDir), 0.0), 2.2) * 0.42 + 0.12;
        float rim = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.1);

        vec3 lit = baseCol * (0.48 + 0.55 * ndl * uSunCol);
        lit += vec3(1.0, 0.96, 0.86) * scatter * (1.0 - veins * 0.45) * 0.38;
        lit += vec3(0.86, 0.93, 1.0) * rim * 0.52;
        lit += vec3(1.0, 0.95, 0.8) * vFlash * 0.75;

        // Slight membrane translucency (stronger near trailing/outer edge)
        float edgeFade = smoothstep(0.0, 0.08, v) * (1.0 - 0.18 * smoothstep(0.82, 1.0, u));
        float alpha = clamp((0.84 - veins * 0.06) * edgeFade, 0.0, 0.92) * vAlpha;

        // Match scene exponential fog
        float dist = length(cameraPosition - vWorldPos);
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        lit = mix(lit, uFogColor, clamp(fogF, 0.0, 1.0));

        gl_FragColor = vec4(lit, alpha);
      }
    `,
  });
}

/**
 * Creates and manages the Noon Moth swarm (boids, sun attraction, dive attacks, InstancedMesh).
 */
export function createNoonMoths({ scene, camera, groundHeight, getSunweight, getPlayer, damagePlayer, sfx, fx }) {
  const cfg = ENEMY_CFG.moths;
  const MAX = cfg.maxPool;

  const root = new THREE.Group();
  root.name = 'enemies_moths';
  scene.add(root);

  // Instanced body + left/right wing meshes
  const bodyGeo = buildMothBodyGeometry();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xf1ede0,
    roughness: 0.96,
    metalness: 0.0,
    emissive: 0x2f2c24,
    emissiveIntensity: 0.25,
  });
  bodyMat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    transformed *= smoothstep(0.8, 1.5, distance((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, cameraPosition));`); };
  const bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, MAX);
  bodyInst.frustumCulled = false;
  bodyInst.castShadow = true;
  bodyInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const leftWingGeo = buildWingGeometry(-1);
  const rightWingGeo = buildWingGeometry(1);
  const wingBuf = new Float32Array(MAX * 4);
  const wingAttr = new THREE.InstancedBufferAttribute(wingBuf, 4);
  wingAttr.setUsage(THREE.DynamicDrawUsage);
  leftWingGeo.setAttribute('aWing', wingAttr);
  rightWingGeo.setAttribute('aWing', wingAttr);

  const leftWingMat = createWingMaterial(-1);
  const rightWingMat = createWingMaterial(1);
  const leftWingInst = new THREE.InstancedMesh(leftWingGeo, leftWingMat, MAX);
  const rightWingInst = new THREE.InstancedMesh(rightWingGeo, rightWingMat, MAX);
  leftWingInst.frustumCulled = false;
  rightWingInst.frustumCulled = false;
  leftWingInst.renderOrder = 3;
  rightWingInst.renderOrder = 3;
  leftWingInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rightWingInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  root.add(bodyInst, leftWingInst, rightWingInst);

  // Invisible per-moth hitboxes so Raycaster maps uniquely to each moth
  const hbGeo = new THREE.IcosahedronGeometry(cfg.hitboxRadius, 0);
  const hbMat = new THREE.MeshBasicMaterial({ visible: false });
  const _hide = new THREE.Matrix4().makeScale(0, 0, 0);

  const moths = Array.from({ length: MAX }, (_, i) => {
    const hitbox = new THREE.Mesh(hbGeo, hbMat);
    hitbox.name = `moth_hb_${i}`;
    hitbox.visible = false;
    root.add(hitbox);

    bodyInst.setMatrixAt(i, _hide);
    leftWingInst.setMatrixAt(i, _hide);
    rightWingInst.setMatrixAt(i, _hide);

    return {
      idx: i,
      kind: 'noon_moth',
      active: false,
      state: 'flock', // 'flock' | 'telegraph' | 'dive' | 'retreat'
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      yaw: 0,
      pitch: 0,
      hp: cfg.hp,
      phase: rnd(0, TAU),
      glideSeed: rnd(0, TAU),
      stateT: 0,
      opacity: 0,
      flash: 0,
      hitbox,
    };
  });

  let diveTimer = 2.5;
  let elapsed = 0;

  const _m4 = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const _s = new THREE.Vector3(1, 1, 1);
  const _v1 = new THREE.Vector3();
  const _v2 = new THREE.Vector3();
  const _steer = new THREE.Vector3();
  const _sep = new THREE.Vector3();
  const _ali = new THREE.Vector3();
  const _coh = new THREE.Vector3();
  const _flock = [];

  function spawnOne(m, playerPos, nearCameraDir) {
    m.active = true;
    m.state = 'flock';
    m.hp = cfg.hp;
    m.stateT = 0;
    m.opacity = 0.05;
    m.flash = 0;
    m.phase = rnd(0, TAU);
    m.glideSeed = rnd(0, TAU);

    if (nearCameraDir) {
      m.pos.copy(nearCameraDir);
    } else {
      const ang = rnd(0, TAU);
      const rad = rnd(cfg.orbitMinR + 2, cfg.orbitMaxR);
      const x = playerPos.x + Math.cos(ang) * rad;
      const z = playerPos.z + Math.sin(ang) * rad;
      const gy = groundHeight(x, z);
      m.pos.set(x, gy + rnd(cfg.hoverMinH, cfg.hoverMaxH), z);
    }
    const vAng = rnd(0, TAU);
    m.vel.set(Math.cos(vAng) * 2.5, rnd(-0.3, 0.4), Math.sin(vAng) * 2.5);
    m.yaw = Math.atan2(m.vel.x, m.vel.z);
    m.pitch = 0;
    m.hitbox.visible = true;
    m.hitbox.position.copy(m.pos);
  }

  function killMoth(m, dir, silent = false, awayFromCamera = false) {
    if (!m.active) return false;
    m.active = false;
    m.hitbox.visible = false;
    bodyInst.setMatrixAt(m.idx, _hide);
    leftWingInst.setMatrixAt(m.idx, _hide);
    rightWingInst.setMatrixAt(m.idx, _hide);
    wingBuf[m.idx * 4 + 2] = 0;
    if (!silent) {
      bodyInst.instanceMatrix.needsUpdate = true;
      leftWingInst.instanceMatrix.needsUpdate = true;
      rightWingInst.instanceMatrix.needsUpdate = true;
      wingAttr.needsUpdate = true;
      fx.spawnMothDeath(m.pos, dir, awayFromCamera);
      sfx?.play?.('moth_die', m.pos);
    }
    return true;
  }

  function hit(target, damage, point, dir) {
    const m = target?.enemy || target;
    if (!m || !m.active) return { killed: false };
    m.hp -= damage;
    m.flash = 1.0;
    if (m.hp <= 0) {
      killMoth(m, dir, false);
      return { killed: true };
    }
    return { killed: false };
  }

  function targetCount(W) {
    if (W < ENEMY_CFG.sun.mothMinW) return 0;
    const noonBlend = smoothstep(0.45, 0.96, W);
    const lowBlend = smoothstep(ENEMY_CFG.sun.mothMinW, 0.55, W);
    return Math.round(lerp(cfg.minCountAtLowSun, lerp(cfg.minNoonCount, cfg.maxNoonCount, noonBlend), lowBlend));
  }

  function pickDivers(W) {
    _flock.length = 0;
    for (let i = 0; i < MAX; i++) if (moths[i].active && moths[i].state === 'flock') _flock.push(moths[i]);
    if (!_flock.length) return;
    const n = Math.min(_flock.length, Math.round(lerp(cfg.diveGroupMin, cfg.diveGroupMax, W)));
    // Prefer moths closer to the player so dives feel readable
    const p = getPlayer().pos;
    _flock.sort((a, b) => a.pos.distanceToSquared(p) - b.pos.distanceToSquared(p));
    const poolTop = Math.min(_flock.length, Math.max(n * 2, 5));
    for (let k = 0; k < n; k++) {
      const idx = Math.floor(Math.random() * (poolTop - k));
      const chosen = _flock.splice(idx, 1)[0];
      chosen.state = 'telegraph';
      chosen.stateT = 0;
      sfx?.play?.('moth_dive', chosen.pos);
    }
  }

  function update(dt, sunOverride = null) {
    if (dt <= 0) return;
    elapsed += dt;

    // Sync sun & fog uniforms from world/scene
    const sunDir = U?.uSunDirW?.value;
    if (sunDir && sunDir.lengthSq() > 0.1) {
      leftWingMat.uniforms.uSunDir.value.copy(sunDir).normalize();
      rightWingMat.uniforms.uSunDir.value.copy(sunDir).normalize();
    }
    if (scene.fog) {
      leftWingMat.uniforms.uFogColor.value.copy(scene.fog.color);
      rightWingMat.uniforms.uFogColor.value.copy(scene.fog.color);
      const dens = scene.fog.density ?? 0.0012;
      leftWingMat.uniforms.uFogDensity.value = dens;
      rightWingMat.uniforms.uFogDensity.value = dens;
    }

    const W = sunOverride != null ? sunOverride : clamp(getSunweight(), 0, 1);
    const player = getPlayer();
    const pPos = player.pos;
    const faceY = pPos.y + 1.55;
    const desired = targetCount(W);

    let activeCount = 0;
    for (const m of moths) if (m.active) activeCount++;

    // Spawn or dusk-retreat
    if (W < ENEMY_CFG.sun.mothMinW) {
      for (const m of moths) {
        if (m.active && m.state !== 'retreat') {
          m.state = 'retreat';
          m.stateT = 0;
        }
      }
    } else if (activeCount < desired) {
      const need = Math.min(3, desired - activeCount);
      for (let k = 0; k < need; k++) {
        const slot = moths.find((m) => !m.active);
        if (!slot) break;
        spawnOne(slot, pPos);
      }
    } else if (activeCount > desired + 4) {
      // Gently retire excess moths
      for (const m of moths) {
        if (m.active && m.state === 'flock') {
          m.state = 'retreat';
          m.stateT = 0;
          break;
        }
      }
    }

    // Dive scheduler
    if (player.alive && W >= ENEMY_CFG.sun.mothMinW) {
      diveTimer -= dt * (0.7 + 0.6 * W);
      if (diveTimer <= 0) {
        diveTimer = rnd(cfg.diveIntervalMin, cfg.diveIntervalMax);
        pickDivers(W);
      }
    }

    // Sunlight attraction point: sunward offset above the grass near player
    const sx = leftWingMat.uniforms.uSunDir.value.x;
    const sz = leftWingMat.uniforms.uSunDir.value.z;
    const sunAttractX = pPos.x + sx * 12;
    const sunAttractZ = pPos.z + sz * 12;

    for (let i = 0; i < MAX; i++) {
      const m = moths[i];
      if (!m.active) continue;

      m.stateT += dt;
      m.flash = Math.max(0, m.flash - dt * 6);

      if (m.state === 'retreat') {
        m.opacity = Math.max(0, m.opacity - dt * 0.7);
        m.vel.y = lerp(m.vel.y, 3.8, dt * 2.5);
        m.pos.addScaledVector(m.vel, dt);
        if (m.opacity <= 0.02 || m.stateT > 2.2) {
          killMoth(m, null, true);
          continue;
        }
      } else {
        m.opacity = Math.min(1, m.opacity + dt * 1.8);
      }

      if (m.state === 'flock') {
        // Boids separation, alignment, cohesion + sun attraction + player orbit leash
        _sep.set(0, 0, 0);
        _ali.set(0, 0, 0);
        _coh.set(0, 0, 0);
        let nAli = 0;
        let nCoh = 0;

        for (let j = 0; j < MAX; j++) {
          if (i === j || !moths[j].active) continue;
          const o = moths[j];
          _v1.subVectors(m.pos, o.pos);
          const d2 = _v1.lengthSq();
          if (d2 < 2.25 && d2 > 1e-5) {
            _sep.addScaledVector(_v1, 1.0 / d2);
          }
          if (d2 < 30.0) {
            _ali.add(o.vel);
            _coh.add(o.pos);
            nAli++;
            nCoh++;
          }
        }

        _steer.set(0, 0, 0);
        _steer.addScaledVector(_sep, 2.1);
        if (nAli > 0) {
          _ali.multiplyScalar(1 / nAli).sub(m.vel);
          _steer.addScaledVector(_ali, 1.15);
        }
        if (nCoh > 0) {
          _coh.multiplyScalar(1 / nCoh).sub(m.pos);
          _steer.addScaledVector(_coh, 0.85);
        }

        // Swirl + sunward drift
        const dx = m.pos.x - sunAttractX;
        const dz = m.pos.z - sunAttractZ;
        const sunD = Math.hypot(dx, dz) || 1;
        _steer.x += (-dx / sunD * 0.65 - dz / sunD * 0.9) * 1.5;
        _steer.z += (-dz / sunD * 0.65 + dx / sunD * 0.9) * 1.5;

        // Keep within player orbit ring
        const pdx = m.pos.x - pPos.x;
        const pdz = m.pos.z - pPos.z;
        const pDist = Math.hypot(pdx, pdz);
        if (pDist > cfg.despawnR) {
          // Recycle closer when player walks far away
          const a = rnd(0, TAU);
          const r = rnd(cfg.orbitMinR, cfg.orbitMaxR);
          m.pos.set(pPos.x + Math.cos(a) * r, groundHeight(pPos.x + Math.cos(a) * r, pPos.z + Math.sin(a) * r) + 2.0, pPos.z + Math.sin(a) * r);
        } else if (pDist > cfg.orbitMaxR) {
          _steer.x -= (pdx / pDist) * 4.5;
          _steer.z -= (pdz / pDist) * 4.5;
        } else if (pDist < cfg.orbitMinR * 0.7) {
          _steer.x += (pdx / Math.max(pDist, 0.1)) * 3.5;
          _steer.z += (pdz / Math.max(pDist, 0.1)) * 3.5;
        }

        // Height band above grass + erratic flutter wander
        const gy = groundHeight(m.pos.x, m.pos.z);
        const targetH = gy + lerp(cfg.hoverMinH, cfg.hoverMaxH, 0.5 + 0.5 * Math.sin(elapsed * 0.9 + m.glideSeed));
        _steer.y += (targetH - m.pos.y) * 2.8;
        _steer.x += Math.sin(elapsed * 3.7 + m.glideSeed * 3.1) * 1.6;
        _steer.z += Math.cos(elapsed * 3.3 + m.glideSeed * 2.7) * 1.6;

        m.vel.addScaledVector(_steer, dt);
        const maxSpd = cfg.boidsSpeed * (0.85 + 0.35 * W);
        if (m.vel.lengthSq() > maxSpd * maxSpd) m.vel.setLength(maxSpd);
        m.pos.addScaledVector(m.vel, dt);

        const minY = gy + 0.45;
        if (m.pos.y < minY) {
          m.pos.y = minY;
          m.vel.y = Math.max(0.4, m.vel.y);
        }
      } else if (m.state === 'telegraph') {
        // Hover & jitter facing the player's face before diving
        _v2.set(pPos.x, faceY, pPos.z).sub(m.pos);
        m.vel.lerp(_v1.set(0, 1.3, 0), dt * 6);
        m.pos.addScaledVector(m.vel, dt);
        m.yaw = Math.atan2(_v2.x, _v2.z);
        if (m.stateT >= cfg.diveTelegraphDur) {
          m.state = 'dive';
          m.stateT = 0;
        }
      } else if (m.state === 'dive') {
        _v2.set(pPos.x, faceY, pPos.z).sub(m.pos);
        const dist = _v2.length();
        if ((dist < cfg.contactRadius || (camera && m.pos.distanceTo(camera.position) < cfg.lensDist)) && player.alive) {
          damagePlayer?.(cfg.contactDamage, m.pos.clone());
          // Scatter away from the player's camera so torn wing shards never fly into the lens
          _v1.set(m.pos.x - pPos.x, 0, m.pos.z - pPos.z);
          if (_v1.lengthSq() < 1e-4) _v1.set(1, 0, 0);
          _v1.normalize();
          killMoth(m, _v1, false, true);
          continue;
        }
        if (m.stateT > cfg.diveMaxDur || !player.alive) {
          m.state = 'flock';
          m.stateT = 0;
          m.vel.y = 2.5;
        } else {
          _v2.normalize();
          // Tight evasive spiral weave as it dives
          const perpX = -_v2.z;
          const perpZ = _v2.x;
          const weave = Math.sin(elapsed * 16 + m.glideSeed) * 1.8;
          const diveSpd = cfg.diveSpeedBase + cfg.diveSpeedNoonBonus * W;
          _v1.copy(_v2).multiplyScalar(diveSpd);
          _v1.x += perpX * weave;
          _v1.z += perpZ * weave;
          m.vel.lerp(_v1, clamp(dt * 7.5, 0, 1));
          m.pos.addScaledVector(m.vel, dt);
          const gy = groundHeight(m.pos.x, m.pos.z) + 0.25;
          if (m.pos.y < gy) m.pos.y = gy;
        }
      }

      // Orientation toward flight velocity
      if (camera) { // nothing comes closer to the eye than lensDist
        _v1.subVectors(m.pos, camera.position); const d = _v1.length();
        if (d < cfg.lensDist) m.pos.copy(camera.position).addScaledVector(d > 1e-3 ? _v1.divideScalar(d) : _v1.set(0, 0, -1), cfg.lensDist);
      }

      const hSpd = Math.hypot(m.vel.x, m.vel.z);
      if (hSpd > 0.2 && m.state !== 'telegraph') {
        const wantYaw = Math.atan2(m.vel.x, m.vel.z);
        m.yaw += angDiff(m.yaw, wantYaw) * clamp(dt * 10, 0, 1);
      }
      const wantPitch = clamp(-m.vel.y * 0.14, -0.55, 0.55);
      m.pitch = lerp(m.pitch, wantPitch, clamp(dt * 8, 0, 1));

      // Flap-glide cycle: ~14 Hz beats alternating with brief poised glides
      const burstWave = Math.sin(elapsed * 2.4 + m.glideSeed);
      const isFlapping = m.state === 'dive' || m.state === 'telegraph' || burstWave > -0.35;
      const flapFreq = cfg.flapHz * (m.state === 'dive' ? 1.25 : 1.0);
      m.phase += TAU * flapFreq * (isFlapping ? 1.0 : 0.18) * dt;
      const flapAmp = isFlapping ? 0.72 : 0.10;
      const flapCenter = isFlapping ? 0.08 : 0.28;
      const flapAngle = flapCenter + Math.sin(m.phase) * flapAmp;

      // Update instanced matrices + shader attributes
      _e.set(m.pitch, m.yaw, Math.sin(elapsed * 5 + m.glideSeed) * 0.16);
      _q.setFromEuler(_e);
      _s.setScalar(1);
      _m4.compose(m.pos, _q, _s);

      bodyInst.setMatrixAt(i, _m4);
      leftWingInst.setMatrixAt(i, _m4);
      rightWingInst.setMatrixAt(i, _m4);

      wingBuf[i * 4 + 0] = flapAngle;
      wingBuf[i * 4 + 1] = m.phase;
      wingBuf[i * 4 + 2] = m.opacity;
      wingBuf[i * 4 + 3] = m.flash;

      m.hitbox.position.copy(m.pos);
    }

    bodyInst.instanceMatrix.needsUpdate = true;
    leftWingInst.instanceMatrix.needsUpdate = true;
    rightWingInst.instanceMatrix.needsUpdate = true;
    wingAttr.needsUpdate = true;
    root.updateMatrixWorld(true);
  }

  function appendTargets(out) {
    for (const m of moths) {
      if (!m.active || m.state === 'retreat') continue;
      out.push({ object: m.hitbox, head: false, enemy: m });
    }
  }

  function spawnDebug(origin, forward) {
    reset();
    for (let k = 0; k < 5; k++) {
      const m = moths[k];
      const side = (k - 2) * 0.55;
      const dist = 3.2 + (k % 2) * 0.7;
      const pos = new THREE.Vector3(
        origin.x + forward.x * dist - forward.z * side,
        Math.max(groundHeight(origin.x + forward.x * dist, origin.z + forward.z * dist) + 1.4, origin.y + 0.15 + (k % 3) * 0.22),
        origin.z + forward.z * dist + forward.x * side,
      );
      spawnOne(m, origin, pos);
      m.opacity = 1;
    }
    root.updateMatrixWorld(true);
  }

  function reset() {
    for (const m of moths) killMoth(m, null, true);
    bodyInst.instanceMatrix.needsUpdate = true;
    leftWingInst.instanceMatrix.needsUpdate = true;
    rightWingInst.instanceMatrix.needsUpdate = true;
    wingAttr.needsUpdate = true;
    diveTimer = 2.5;
  }

  function aliveCount() {
    let n = 0;
    for (const m of moths) if (m.active) n++;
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
    _pool: moths,
  };
}
