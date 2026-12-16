import * as THREE from 'three';
import W from './weapons.json';
import { EV } from '../core/events.js';
import { setState } from '../core/state.js';

/**
 * Umbral lantern (slot 4 / L): a cone of shade. Registered cone is queryable:
 *   combat.lanternCone() -> {pos, dir, range, halfAngle} | null   (shared object, do not retain)
 *   combat.inLanternCone(point, margin=0) -> bool
 * Burns oil (state.inventory.oil, seconds) only while on; refuels 1 oil per 6 s while off.
 */
const VERT = `varying vec3 vN; varying vec3 vV; varying float vT; uniform float uLen;
void main(){ vT = position.z / uLen; vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`;
const FRAG = `varying vec3 vN; varying vec3 vV; varying float vT; uniform float uOn; uniform float uTime;
void main(){ float f = abs(dot(normalize(vN), normalize(vV))); float edge = pow(1.0 - f, 2.2);
  float body = 0.20 * smoothstep(0.0, 0.12, vT) * (1.0 - 0.55 * vT) * (0.35 + 0.65 * (1.0 - edge));
  float rim = edge * 0.38 * smoothstep(0.02, 0.2, vT) * (1.0 - 0.4 * vT) * (0.85 + 0.15 * sin(uTime * 3.0 + vT * 18.0));
  vec3 col = mix(vec3(0.02, 0.1, 0.13), vec3(0.18, 0.62, 0.66), rim * 2.2);
  float a = (body + rim) * uOn; gl_FragColor = vec4(col * a, a * 0.85); }`;

export function createLantern(ctx, getAim) {
  const { scene, state, bus } = ctx; const D = W.lantern;
  const cone = { pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1), range: D.range, halfAngle: D.halfAngleDeg * Math.PI / 180 };
  const h = D.range, r = Math.tan(cone.halfAngle) * h;
  const geo = new THREE.ConeGeometry(r, h, 36, 1, true); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, h / 2);
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uLen: { value: h }, uOn: { value: 0 }, uTime: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 3; scene.add(mesh);
  let on = !!state.player.gear.lantern, fade = 0, refuel = 0, burn = 0;
  const _q = new THREE.Quaternion(), _z = new THREE.Vector3(0, 0, 1), _t = new THREE.Vector3();
  if (on && state.inventory.oil <= 0) on = false;

  const L = {
    cone, get on() { return on; },
    toggle(force) {
      const want = force ?? !on; if (want === on) return; if (want && state.inventory.oil < 1) { bus.emit(EV.TOAST, { text: 'The lantern is dry.', ms: 1800 }); return; }
      on = want; setState('player.gear.lantern', on); bus.emit(EV.GEAR_TOGGLE, { gear: 'lantern', on });
    },
    /** origin/dir provided by combat each frame (hand position, aim direction) */
    update(dt, origin, dir) {
      if (on) { burn += dt; while (burn >= 1) { burn -= 1; state.inventory.oil = Math.max(0, state.inventory.oil - 1); } if (state.inventory.oil <= 0) { L.toggle(false); bus.emit(EV.TOAST, { text: 'The lantern gutters out.', ms: 2200 }); } }
      else { refuel += dt; if (refuel >= D.refuelEvery) { refuel = 0; state.inventory.oil = Math.min(D.oil, state.inventory.oil + 1); } }
      fade += ((on ? 1 : 0) - fade) * Math.min(1, dt * 6); mat.uniforms.uOn.value = fade; mat.uniforms.uTime.value += dt; mesh.visible = fade > 0.01;
      cone.pos.copy(origin); cone.dir.copy(dir).normalize();
      if (mesh.visible) { mesh.position.copy(cone.pos); mesh.quaternion.setFromUnitVectors(_z, cone.dir); }
    },
    active() { return on ? cone : null; },
    contains(p, margin = 0) {
      if (!on) return false; _t.copy(p).sub(cone.pos); const d = _t.length(); if (d > cone.range + margin) return false; if (d < 0.5) return true;
      const ang = Math.acos(Math.min(1, Math.max(-1, _t.dot(cone.dir) / d))); return ang <= cone.halfAngle + margin / Math.max(d, 1);
    },
    dispose() { mesh.removeFromParent(); geo.dispose(); mat.dispose(); },
  };
  return L;
}
