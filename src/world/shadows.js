import * as THREE from 'three';
import { U } from './shaderlib.js';

/**
 * Camera-fitted cascaded sun shadows, independent of three's own shadow maps (those keep serving dynamic entities through the render module's sun).
 * Each cascade is an orthographic depth render of `rig.root` (world casters: monoliths, skull, ribs, tents, rocks, trees; shared geometry, depth-only
 * materials) into a DepthTexture with hardware compare; receivers sample them in shaderlib.worldSunVis (rotated PCF, normal-offset + slope bias).
 * Stable: the cascade sphere is rotation-invariant and the light-space centre is snapped to whole texels (no shimmer when the camera turns/moves).
 * Foreign casters (player, monsters: any Mesh with castShadow in the main scene) join the two nearest cascades through layer 3 + an override material.
 */
const PRESETS = {
  low: { n: 1, size: 1024, dist: 170, every: [1, 3, 6, 10] },
  medium: { n: 2, size: 2048, dist: 260, every: [1, 3, 6, 10] },
  high: { n: 3, size: 2048, dist: 360, every: [1, 3, 6, 10] },
  ultra: { n: 4, size: 4096, dist: 560, every: [1, 2, 5, 8] },
};
/* the march of shaderlib.hfShadow from every point of the ground, stored: it only changes with the sun */
const HS_SIZE = 1024;
const HS_FRAG = /* glsl */`
uniform sampler2D uHeightTex; uniform vec4 uHRect; uniform vec3 uSunDirW; uniform float uHMax; varying vec2 vUv;
void main(){
  vec2 xz = uHRect.xy + vUv / uHRect.zw; vec3 wp = vec3(xz.x, texture2D(uHeightTex, vUv).r, xz.y), L = uSunDirW;
  vec2 vis = vec2(1.0); float t = 2.5;
  for (int i = 0; i < 16; i++) {
    vec3 p = wp + L * t; vec2 uv = (p.xz - uHRect.xy) * uHRect.zw;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 || p.y > min(uHMax + 0.03 * t, 300.0)) break;
    float h = texture2D(uHeightTex, uv).r;
    vis = min(vis, smoothstep(vec2(-0.2), vec2(0.5 + t * 0.03), vec2(p.y + 0.6 - h, p.y + 3.5 - h)));
    t += max(2.0, t * 0.3);
  }
  gl_FragColor = vec4(vis, 0.0, 1.0);
}`;
const PAD = 0.15, FOREIGN_LAYER = 3, ZEXT_TABLE = [90, 115, 140, 140];

function makeRT(size) {
  const dt = new THREE.DepthTexture(size, size); dt.type = THREE.UnsignedIntType; dt.format = THREE.DepthFormat;
  dt.compareFunction = THREE.LessEqualCompare; dt.minFilter = dt.magFilter = THREE.LinearFilter; dt.generateMipmaps = false;
  const rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true, stencilBuffer: false, depthTexture: dt, format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
  return rt;
}

export class ShadowRig {
  constructor(renderer, ctx) {
    this.renderer = renderer; this.ctx = ctx; this.scene = new THREE.Scene(); this.scene.name = 'shadow_casters'; this.root = new THREE.Group(); this.scene.add(this.root);
    this.preset = 'medium'; this.cfg = PRESETS.medium; this.rts = []; this.cams = []; this.state = [];
    this.bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.frame = 0; this.lastHook = -1; this.foreign = []; this.foreignT = 0; this.enabled = true;
    this.hook = this._makeHook(); this.stats = { passes: 0, casters: 0, ms: 0 };
    this._fwd = new THREE.Vector3(); this._rt = new THREE.Vector3(); this._up = new THREE.Vector3();
    this._zA = new THREE.Vector3(); this._xA = new THREE.Vector3(); this._yA = new THREE.Vector3();
    this._upY = new THREE.Vector3(0, 1, 0); this._upZ = new THREE.Vector3(0, 0, 1);
    this._basis = new THREE.Matrix4(); this._quat = new THREE.Quaternion(); this._mid = new THREE.Vector3();
    this._delta = new THREE.Vector3(); this._sph = new THREE.Sphere(); this._visSaved = [];
    this._corners = Array.from({ length: 8 }, () => new THREE.Vector3()); this._splits = [];
    for (let i = 0; i < 4; i++) { this.cams.push(new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100)); this.state.push({ ready: false, last: -999, center: new THREE.Vector3(), sun: new THREE.Vector3(), R: 0 }); }
    this.setQuality(ctx.quality?.preset || 'medium');
  }
  _makeHook() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false })); m.frustumCulled = false; m.renderOrder = -1000; m.name = 'shadow_hook'; m.matrixAutoUpdate = false;
    m.onBeforeRender = (renderer, scene, camera) => { if (camera === this.ctx.camera || camera.userData.mainCamera) this.render(renderer, scene, camera); };
    return m;
  }
  setQuality(preset) {
    this.preset = preset; this.cfg = PRESETS[preset] || PRESETS.medium;
    for (const rt of this.rts) { rt.depthTexture.dispose(); rt.dispose(); }
    this.rts = []; for (let i = 0; i < 4; i++) this.rts.push(makeRT(i < this.cfg.n ? this.cfg.size : 4));
    // allocate + clear every depth target now: a never-rendered depth texture bound to a sampler2DShadow is GL_INVALID_OPERATION (unused cascades, night, first frames)
    { const r = this.renderer, prev = r.getRenderTarget(); for (const rt of this.rts) { r.setRenderTarget(rt); r.clear(true, true, false); } r.setRenderTarget(prev); }
    U.uSM0.value = this.rts[0].depthTexture; U.uSM1.value = this.rts[1].depthTexture; U.uSM2.value = this.rts[2].depthTexture; U.uSM3.value = this.rts[3].depthTexture;
    U.uSInfo.value.y = 1 / this.cfg.size; for (const s of this.state) { s.ready = false; s.last = -999; }
  }
  _bakeHills(renderer) {
    const L = U.uSunDirW.value;
    if (!U.uHeightTex.value || (this.hs && this.hs.sun.dot(L) > 0.999995 && this.hs.height === U.uHeightTex.value)) return;   // ~0.2 degrees
    if (!this.hs) {
      const rt = new THREE.WebGLRenderTarget(HS_SIZE, HS_SIZE, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      const mat = new THREE.ShaderMaterial({ uniforms: { uHeightTex: U.uHeightTex, uHRect: U.uHRect, uSunDirW: U.uSunDirW, uHMax: U.uHMax }, vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: HS_FRAG, depthTest: false, depthWrite: false });
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false;
      const scene = new THREE.Scene(); scene.add(quad);
      this.hs = { rt, scene, cam: new THREE.Camera(), sun: new THREE.Vector3(), height: null };
    }
    const prev = renderer.getRenderTarget(); renderer.setRenderTarget(this.hs.rt); renderer.render(this.hs.scene, this.hs.cam); renderer.setRenderTarget(prev);
    this.hs.sun.copy(L); this.hs.height = U.uHeightTex.value; U.uHsTex.value = this.hs.rt.texture; U.uHsOn.value = 1;
  }
  addCaster(o) { this.root.add(o); }
  removeCaster(o) { this.root.remove(o); }
  /** Splits (view depth) for cascade i of n over [near, far]. */
  _split(i, n, near, far) { const u = near + (far - near) * i / n, l = near * Math.pow(far / near, i / n); return u * 0.25 + l * 0.75; }

  _scanForeign(scene) {
    const mine = this.root, list = [];
    scene.traverse((o) => { if (o.isMesh && o.castShadow && !o.isInstancedMesh && o.visible) { let p = o, ok = true; while (p) { if (p === mine) { ok = false; break; } p = p.parent; } if (ok) { o.layers.enable(FOREIGN_LAYER); list.push(o); } } });
    this.foreign = list;
  }

  render(renderer, scene, camera) {
    const t0 = performance.now(); const now = t0;
    if (now - this.lastHook < 2) return; this.lastHook = now; this.frame++;
    const L = U.uSunDirW.value; const sunUp = THREE.MathUtils.clamp(L.y * 3.0, 0, 1); U.uSInfo.value.w = sunUp;
    if (!this.enabled || L.y < 0.03) { U.uSInfo.value.x = 0; return; }
    this._bakeHills(renderer);
    const cfg = this.cfg, n = cfg.n; U.uSInfo.value.x = n; U.uSInfo.value.z = cfg.dist;
    if (now - this.foreignT > 1000) { this.foreignT = now; this._scanForeign(scene); }
    const fov = THREE.MathUtils.degToRad(camera.fov), th = Math.tan(fov / 2), tw = th * camera.aspect;
    const fwd = this._fwd, rt = this._rt, up = this._up; camera.getWorldDirection(fwd); rt.setFromMatrixColumn(camera.matrixWorld, 0); up.setFromMatrixColumn(camera.matrixWorld, 1);
    const near = Math.max(0.4, camera.near), splits = this._splits, ends = U.uSplit.value; splits.length = 0;
    for (let i = 1; i <= n; i++) splits.push(i === n ? cfg.dist : this._split(i, n, near, cfg.dist));
    ends.set(splits[0], splits[1] ?? splits[0], splits[2] ?? splits[1] ?? splits[0], splits[3] ?? splits[2] ?? splits[1] ?? splits[0]);
    // light basis
    const zA = this._zA.copy(L).normalize(), xA = this._xA.crossVectors(Math.abs(zA.y) > 0.99 ? this._upZ : this._upY, zA).normalize(), yA = this._yA.crossVectors(zA, xA);
    const basis = this._basis.makeBasis(xA, yA, zA), quat = this._quat.setFromRotationMatrix(basis);
    // renderer state
    const prevRT = renderer.getRenderTarget(), prevAuto = renderer.autoClear, prevShadow = renderer.shadowMap.autoUpdate, prevInfo = renderer.info.autoReset, prevXR = renderer.xr.enabled;
    renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; renderer.info.autoReset = false; renderer.xr.enabled = false;
    const children = this.root.children, visSaved = this._visSaved; visSaved.length = children.length;
    for (let c = 0; c < children.length; c++) visSaved[c] = children[c].visible;
    let passes = 0, farDone = false, zn = near; const corners = this._corners, mid = this._mid, k2 = tw * tw + th * th;
    for (let i = 0; i < n; i++) {
      const zf = splits[i], st = this.state[i], cam = this.cams[i];
      // Tighter minimum bounding sphere along view ray for the frustum slice [zn, zf]
      const dOpt = Math.min(zf, 0.5 * (zn + zf) * (1 + k2));
      mid.copy(camera.position).addScaledVector(fwd, dOpt);
      let k = 0; for (const d of [zn, zf]) for (const sy of [-1, 1]) for (const sx of [-1, 1]) { corners[k].copy(camera.position).addScaledVector(fwd, d).addScaledVector(rt, sx * tw * d).addScaledVector(up, sy * th * d); k++; }
      let R = 0; for (let c = 0; c < 8; c++) R = Math.max(R, corners[c].distanceTo(mid)); R = Math.ceil(R * 8) / 8;
      // the map is drawn 15% wider than the view slice and kept while the slice stays inside it: looking around or walking no longer redraws every cascade every frame
      const pad = R * PAD, Rm = R + pad, texel = (2 * Rm) / this.cfg.size;
      const cx = mid.dot(xA), cy = mid.dot(yA); mid.addScaledVector(xA, Math.floor(cx / texel) * texel - cx).addScaledVector(yA, Math.floor(cy / texel) * texel - cy);
      const sunMoved = st.sun.dot(L) < (i === 0 ? 0.99999 : 0.99995);
      const due = this.frame - st.last >= cfg.every[i];
      const jumped = !st.ready || Math.abs(R - st.R) > 1e-4 || mid.distanceToSquared(st.center) > pad * pad;
      // animated casters (player, monsters) are refreshed on a slower beat when nothing else moves; only one far cascade is redrawn per frame, so their cost never stacks
      const anim = this.foreign.length > 0 && (i === 0 ? (this.frame & 1) === 0 : i === 1 && this.frame - st.last >= 6);
      const need = jumped || (i === 0 ? ((sunMoved && due) || anim) : (!farDone && ((due && sunMoved) || anim)));
      if (need) {
        if (i > 0) farDone = true;
        const zExt = ZEXT_TABLE[i] ?? 140;
        cam.left = -Rm; cam.right = Rm; cam.top = Rm; cam.bottom = -Rm; cam.near = 0.1; cam.far = 2 * Rm + zExt * 2; cam.updateProjectionMatrix();
        cam.position.copy(mid).addScaledVector(zA, Rm + zExt); cam.quaternion.copy(quat); cam.updateMatrixWorld(true);
        const m = U.uSMat.value[i]; m.copy(this.bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
        U.uTexel.value.setComponent(i, texel); U.uRange.value.setComponent(i, cam.far - cam.near);
        // Cull casters to this cascade's orthographic XY bounds and skip far-only / detail chunks
        for (let c = 0; c < children.length; c++) {
          const o = children[c];
          if (!visSaved[c]) { o.visible = false; continue; }
          const ud = o.userData;
          if (ud.shadowMaxCascade !== undefined && i > ud.shadowMaxCascade) { o.visible = false; continue; }
          let bs = o.geometry?.boundingSphere;
          if (!bs && o.geometry) { o.geometry.computeBoundingSphere(); bs = o.geometry.boundingSphere; }
          if (!bs) { o.visible = true; continue; }
          this._sph.copy(bs).applyMatrix4(o.matrix);
          const rad = this._sph.radius;
          if (ud.shadowMaxDist !== undefined && this._sph.center.distanceTo(camera.position) - rad > ud.shadowMaxDist) { o.visible = false; continue; }
          this._delta.subVectors(this._sph.center, mid);
          o.visible = Math.abs(this._delta.dot(xA)) <= Rm + rad && Math.abs(this._delta.dot(yA)) <= Rm + rad;
        }
        renderer.setRenderTarget(this.rts[i]); renderer.clear(true, true, false);
        cam.layers.set(0); renderer.render(this.scene, cam); passes++;
        if (i < 2 && this.foreign.length) {
          cam.layers.set(FOREIGN_LAYER); const bg = scene.background, fog = scene.fog, ov = scene.overrideMaterial; scene.background = null; scene.fog = null; scene.overrideMaterial = this.depthMat; scene.matrixWorldAutoUpdate = false; // the main render already updated every matrix this frame
          renderer.render(scene, cam); scene.background = bg; scene.fog = fog; scene.overrideMaterial = ov; scene.matrixWorldAutoUpdate = true; passes++; cam.layers.set(0);
        }
        if (!st.ready) { st.ready = true; st.last = this.frame - (i === 0 ? 0 : Math.min(cfg.every[i] - 1, i)); }
        else st.last = this.frame;
        st.center.copy(mid); st.sun.copy(L); st.R = R;
      }
      zn = zf * 0.9;
    }
    for (let c = 0; c < children.length; c++) children[c].visible = visSaved[c];
    renderer.setRenderTarget(prevRT); renderer.autoClear = prevAuto; renderer.shadowMap.autoUpdate = prevShadow; renderer.info.autoReset = prevInfo; renderer.xr.enabled = prevXR;
    this.stats.passes = passes; this.stats.ms += (performance.now() - t0 - this.stats.ms) * 0.05; this.stats.casters = this.root.children.length;
  }
  dispose() { for (const rt of this.rts) { rt.depthTexture.dispose(); rt.dispose(); } this.rts = []; }
}
