import * as THREE from 'three';
import W from './weapons.json';
import { EV } from '../core/events.js';
import { procGrenade } from './models.js';

/**
 * Shade grenades: thrown arc -> timed darkness bubble.
 *   combat.bubbles  [{pos, radius, ttl, age, r(current radius)}]   combat.shadeAt(point) -> bool (bubble OR lantern cone)
 * Emits EV.SHADE_BUBBLE {position, radius, ttl} on landing (world.exposureAt sets exposure 0 inside).
 */
const DOME_VERT = `varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`;
const DOME_FRAG = `varying vec3 vN; varying vec3 vV; varying vec3 vP; uniform float uFade; uniform float uTime;
void main(){ float f = abs(dot(normalize(vN), normalize(vV))); float rim = pow(1.0 - f, 2.5);
  float bands = 0.5 + 0.5 * sin(vP.y * 9.0 - uTime * 1.6 + atan(vP.z, vP.x) * 3.0);
  float a = (0.2 + 0.5 * rim + 0.07 * bands) * uFade; vec3 col = mix(vec3(0.02, 0.07, 0.1), vec3(0.18, 0.58, 0.64), rim * 0.8 + 0.1 * bands);
  gl_FragColor = vec4(col * a, a * 0.9); }`;

export function createGrenades(ctx, adapter, effects) {
  const { scene, state, bus } = ctx; const D = W.grenade;
  const domeGeo = new THREE.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2);
  const ringGeo = new THREE.RingGeometry(0.94, 1.0, 48); ringGeo.rotateX(-Math.PI / 2);
  const discGeo = new THREE.CircleGeometry(1, 40); discGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x4ce0d2, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const discMat = new THREE.MeshBasicMaterial({ color: 0x06151b, transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const MAXB = 4, bubbles = [], pool = [];
  for (let i = 0; i < MAXB; i++) {
    const m = new THREE.ShaderMaterial({ vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, uniforms: { uFade: { value: 0 }, uTime: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const g = new THREE.Group(); g.visible = false; const dome = new THREE.Mesh(domeGeo, m); dome.renderOrder = 4; dome.frustumCulled = false;
    const ring = new THREE.Mesh(ringGeo, ringMat), disc = new THREE.Mesh(discGeo, discMat); g.add(dome, ring, disc); scene.add(g);
    pool.push({ g, m, dome, ring, disc, active: false, pos: new THREE.Vector3(), radius: 0, ttl: 0, age: 0, r: 0 });
  }
  // flying grenades
  const flying = []; for (let i = 0; i < 4; i++) { const mesh = procGrenade(); mesh.visible = false; scene.add(mesh); flying.push({ mesh, active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), t: 0, prev: new THREE.Vector3() }); }
  // trajectory preview
  const PN = 34, pPos = new Float32Array(PN * 3); const pgeo = new THREE.BufferGeometry(); pgeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  const preview = new THREE.Line(pgeo, new THREE.LineBasicMaterial({ color: 0xe9e2cf, transparent: true, opacity: 0.7, depthTest: false })); preview.frustumCulled = false; preview.visible = false; preview.renderOrder = 10; scene.add(preview);
  const landRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x4ce0d2, transparent: true, opacity: 0.8, depthTest: false })); landRing.visible = false; landRing.renderOrder = 10; scene.add(landRing);
  const _p = new THREE.Vector3(), _v = new THREE.Vector3(), _n = new THREE.Vector3();
  let cooldown = 0, throwT = 0;

  /** Integrate an arc from (p,v); writes preview points if `write`; returns landing point in out. */
  function simulate(p, v, out, write) {
    _p.copy(p); _v.copy(v); const dt = 0.04; let n = 0; out.copy(p);
    for (let i = 0; i < PN; i++) {
      if (write) { pPos[i * 3] = _p.x; pPos[i * 3 + 1] = _p.y; pPos[i * 3 + 2] = _p.z; n = i + 1; }
      _v.y -= D.gravity * dt; const ox = _p.x, oy = _p.y, oz = _p.z; _p.addScaledVector(_v, dt);
      const gy = adapter.heightAt(_p.x, _p.z);
      const dx = _p.x - ox, dy = _p.y - oy, dz = _p.z - oz, dl = Math.hypot(dx, dy, dz);
      const c = dl > 1e-4 ? adapter.rayColliders(ox, oy, oz, dx / dl, dy / dl, dz / dl, dl) : -1;
      if (c >= 0) { _p.set(ox + dx / dl * c, oy + dy / dl * c, oz + dz / dl * c); out.copy(_p); if (write) { pPos[i * 3 + 3] = _p.x; pPos[i * 3 + 4] = _p.y; pPos[i * 3 + 5] = _p.z; n = i + 2; } break; }
      if (_p.y <= gy) { _p.y = gy; out.copy(_p); if (write) { pPos[i * 3 + 3] = _p.x; pPos[i * 3 + 4] = _p.y + 0.02; pPos[i * 3 + 5] = _p.z; n = i + 2; } break; }
      out.copy(_p);
    }
    if (write) { for (let k = n; k < PN; k++) { pPos[k * 3] = pPos[(n - 1) * 3]; pPos[k * 3 + 1] = pPos[(n - 1) * 3 + 1]; pPos[k * 3 + 2] = pPos[(n - 1) * 3 + 2]; } pgeo.attributes.position.needsUpdate = true; }
    return out;
  }
  const _land = new THREE.Vector3();
  function launchVel(dir, vel0, out) { out.copy(dir).multiplyScalar(D.speed); out.y += D.lift; if (vel0) out.addScaledVector(vel0, 0.5); return out; }

  function spawnBubble(pos) {
    let b = pool.find((x) => !x.active) || pool.reduce((a, c) => (a.age > c.age ? a : c)); // reuse the oldest if all busy
    b.active = true; b.pos.copy(pos); b.radius = D.radius; b.ttl = D.ttl; b.age = 0; b.r = 0; b.g.visible = true; b.g.position.copy(pos);
    if (!bubbles.includes(b)) bubbles.push(b);
    bus.emit(EV.SHADE_BUBBLE, { position: pos.clone(), radius: D.radius, ttl: D.ttl });
    effects.darkPuff(pos, 26, 6);
  }

  const G = {
    bubbles, get cooldown() { return cooldown; }, get ready() { return cooldown <= 0 && throwT <= 0; },
    count() { return state.inventory.shadeGrenades | 0; },
    /** origin, dir (unit aim), playerVel -> true if thrown */
    throw(origin, dir, playerVel) {
      if (!G.ready || G.count() <= 0) return false;
      const f = flying.find((x) => !x.active); if (!f) return false;
      state.inventory.shadeGrenades--; cooldown = D.cooldown; throwT = D.throwRate;
      f.active = true; f.t = 0; f.pos.copy(origin); launchVel(dir, playerVel, f.vel); f.mesh.visible = true; f.mesh.position.copy(f.pos);
      bus.emit(EV.GRENADE_THROWN, { position: origin.clone(), velocity: f.vel.clone() }); return true;
    },
    showPreview(origin, dir, playerVel, on) {
      preview.visible = landRing.visible = on; if (!on) return; launchVel(dir, playerVel, _n); simulate(origin, _n, _land, true);
      landRing.position.copy(_land); landRing.position.y += 0.05; landRing.scale.setScalar(D.radius);
    },
    update(dt) {
      cooldown = Math.max(0, cooldown - dt); throwT = Math.max(0, throwT - dt);
      for (const f of flying) {
        if (!f.active) continue; f.t += dt; f.prev.copy(f.pos); f.vel.y -= D.gravity * dt; f.pos.addScaledVector(f.vel, dt);
        f.mesh.position.copy(f.pos); f.mesh.rotation.x += dt * 9; f.mesh.rotation.z += dt * 5;
        if (Math.random() < 0.5) effects.spark(f.pos.x, f.pos.y + 0.05, f.pos.z, (Math.random() - 0.5), Math.random() * 0.6, (Math.random() - 0.5), 0.25);
        const gy = adapter.heightAt(f.pos.x, f.pos.z); let land = f.pos.y <= gy, lp = null;
        if (!land) { _v.copy(f.pos).sub(f.prev); const dl = _v.length(); if (dl > 1e-4) { const c = adapter.rayColliders(f.prev.x, f.prev.y, f.prev.z, _v.x / dl, _v.y / dl, _v.z / dl, dl); if (c >= 0) { land = true; lp = _p.copy(f.prev).addScaledVector(_v, c / dl); } } }
        if (land || f.t > 6) { const at = lp || _p.set(f.pos.x, Math.max(gy, f.pos.y), f.pos.z); if (!lp) at.y = gy; spawnBubble(at); f.active = false; f.mesh.visible = false; }
      }
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i]; b.age += dt; const u = Math.min(1, b.age / 0.6); b.r = b.radius * (1 - Math.pow(1 - u, 3));
        const fade = Math.min(1, Math.max(0, (b.ttl - b.age) / 2.5)); b.m.uniforms.uFade.value = Math.min(1, u * 1.5) * fade; b.m.uniforms.uTime.value += dt;
        b.dome.scale.setScalar(Math.max(0.01, b.r)); b.ring.scale.setScalar(Math.max(0.01, b.r)); b.disc.scale.setScalar(Math.max(0.01, b.r));
        b.ring.position.y = b.disc.position.y = 0.06; ringMat.opacity = 0.5; b.ring.rotation.y += dt * 0.15;
        if (b.age >= b.ttl) { b.active = false; b.g.visible = false; bubbles.splice(i, 1); }
      }
    },
    inBubble(p, margin = 0) { for (let i = 0; i < bubbles.length; i++) { const b = bubbles[i]; const dx = p.x - b.pos.x, dz = p.z - b.pos.z, dy = p.y - b.pos.y; if (dx * dx + dz * dz + dy * dy <= (b.r + margin) * (b.r + margin)) return true; } return false; },
    dispose() { for (const b of pool) b.g.removeFromParent(); for (const f of flying) f.mesh.removeFromParent(); preview.removeFromParent(); landRing.removeFromParent(); domeGeo.dispose(); ringGeo.dispose(); discGeo.dispose(); },
  };
  return G;
}
