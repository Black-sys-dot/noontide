import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import manifest from '../../assets/manifest.json';
import { ASSET_BASE } from '../core/config.js';
import { bus } from '../core/bus.js';
import { EV } from '../core/events.js';
import { makePlaceholder } from './placeholders.js';

/**
 * AssetLoader contract (docs/TECH.md section 6):
 *   await assets.load(id, {lod=0}) -> THREE.Group  (always resolves; clone safe to mutate; group.userData.placeholder=true if fallback)
 *   group.animations is copied to group.userData.animations (AnimationClip[])
 *   assets.def(id) -> manifest entry | undefined
 */
export class AssetLoader {
  constructor(renderer) {
    this.defs = new Map(manifest.assets.map((a) => [a.id, a]));
    this.cache = new Map();
    this.gltf = new GLTFLoader(); this.aniso = renderer.capabilities.getMaxAnisotropy();
    this.ktx2 = new KTX2Loader().setTranscoderPath('basis/').detectSupport(renderer);
    this.gltf.setKTX2Loader(this.ktx2).setMeshoptDecoder(MeshoptDecoder);
  }
  def(id) { return this.defs.get(id); }
  url(id, lod) { return `${ASSET_BASE}${id}/${id}_lod${lod}.glb`; }
  async load(id, { lod = 0 } = {}) {
    const key = id + ':' + lod; const def = this.def(id);
    if (!this.cache.has(key)) this.cache.set(key, this._fetch(id, lod, def));
    const src = await this.cache.get(key);
    const g = src.userData.placeholder ? makePlaceholder(def) : cloneSkinned(src) /* SkeletonUtils: plain clone(true) shares the template's bones, so skinned meshes render at the origin / collapsed */;
    g.userData.animations = src.userData.animations || []; g.userData.placeholder = !!src.userData.placeholder; g.userData.def = def;
    return g;
  }
  async _fetch(id, lod, def) {
    try {
      const res = await fetch(this.url(id, lod), { method: 'HEAD' });
      const ok = res.ok && !(res.headers.get('content-type') || '').includes('text/html'); // vite dev SPA fallback returns html
      if (!ok) throw new Error('missing');
      const gltf = await this.gltf.loadAsync(this.url(id, lod));
      gltf.scene.userData.animations = gltf.animations; gltf.scene.traverse((o) => { if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true; for (const m of [].concat(o.material)) { if (!m) continue; if (m.map) m.map.colorSpace = THREE.SRGBColorSpace; if (m.emissiveMap) m.emissiveMap.colorSpace = THREE.SRGBColorSpace; for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (m[k]) m[k].anisotropy = this.aniso; } });
      return gltf.scene;
    } catch (e) {
      bus.emit(EV.ASSET_FALLBACK, { id, reason: String(e.message || e) });
      const p = makePlaceholder(def); p.userData.placeholder = true; return p;
    }
  }
}
