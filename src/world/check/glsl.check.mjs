/**
 * Validates every world shader with glslangValidator (/usr/bin). Usage: node src/world/check/glsl.check.mjs
 * Resolves three's chunk includes exactly like the renderer (via ShaderLib.standard + our onBeforeCompile patch) and prepends a hand-built
 * GLSL ES 3.00 prefix that mimics WebGLProgram's. Exits non-zero on any error.
 */
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveShaders } from '../shaderlib.js';
import { Terrain } from '../terrain.js';
import { Vegetation } from '../vegetation.js';
import { Landmarks } from '../landmarks.js';

const dir = join(process.env.GLSL_TMP || tmpdir(), 'noontide-glsl'); mkdirSync(dir, { recursive: true });
const jobs = { run() { return { promise: new Promise(() => {}), cancel() {} }; }, pump() {} };
const ctx = { assets: null, modules: { byName: new Map() }, camera: null };
const terrain = new Terrain(ctx, jobs), veg = new Vegetation(ctx, jobs, new THREE.Group());
const lm = new Landmarks(ctx, { addLandmark() {} }, { depthMat: null, addCaster() {} }, veg);
const tex = new THREE.Texture();
const mats = [['terrain', terrain.material], ...veg.materials().map((m, i) => ['veg' + i + '_' + m.customProgramCacheKey(), m]), ['stone', lm.stoneMat], ['chalk', lm.chalkMat], ['prop', lm.propMat], ['brass', lm.brassMat],
  ['signstone', lm.mat('signstone', { map: tex, color: 0xffffff }, { fColor: '#include <map_fragment>\ndiffuseColor.rgb *= 0.85;' })]];

const VP = (m) => `#version 300 es
#define attribute in
#define varying out
#define texture2D texture
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
uniform mat4 modelMatrix; uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix; uniform mat4 viewMatrix; uniform mat3 normalMatrix; uniform vec3 cameraPosition; uniform bool isOrthographic;
attribute vec3 position; attribute vec3 normal; attribute vec2 uv;
${m.vertexColors ? 'attribute vec3 color;\n#define USE_COLOR' : ''}
`;
const FP = (m) => `#version 300 es
#define varying in
layout(location = 0) out highp vec4 pc_fragColor;
#define gl_FragColor pc_fragColor
#define texture2D texture
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
uniform mat4 viewMatrix; uniform vec3 cameraPosition; uniform bool isOrthographic;
vec4 linearToOutputTexel(vec4 v){ return v; }
${m.vertexColors ? '#define USE_COLOR' : ''}
`;
const COMMON = (m, frag) => `#define STANDARD
#define USE_FOG
#define FOG_EXP2
#define NUM_DIR_LIGHTS 1
#define NUM_HEMI_LIGHTS 1
#define NUM_SPOT_LIGHTS 0
#define NUM_POINT_LIGHTS 0
#define NUM_RECT_AREA_LIGHTS 0
#define NUM_SPOT_LIGHT_MAPS 0
#define NUM_SPOT_LIGHT_COORDS 0
#define NUM_CLIPPING_PLANES 0
#define UNION_CLIPPING_PLANES 0
#define NUM_SUN_LIGHTS 0
#define NUM_LIGHT_PROBE_GRIDS 0
#define NUM_DIR_LIGHT_SHADOWS 0
#define NUM_SPOT_LIGHT_SHADOWS 0
#define NUM_POINT_LIGHT_SHADOWS 0
#define UNROLLED_LOOP_INDEX i
#define average avg_three
#define USE_ALPHAHASH_NOT
${m.side === THREE.DoubleSide ? '#define DOUBLE_SIDED' : ''}
${m.alphaTest > 0 ? '#define USE_ALPHATEST' : ''}
${m.alphaToCoverage ? '#define ALPHA_TO_COVERAGE' : ''}
${m.map ? '#define USE_MAP\n#define MAP_UV uv\n#define USE_UV' : ''}
${Object.entries(m.defines || {}).map(([k, v]) => `#define ${k} ${v}`).join('\n')}
`;
let fail = 0;
const run = (name, stage, src) => {
  const f = join(dir, `${name.replace(/[^\w-]/g, '_')}.${stage}`); writeFileSync(f, src);
  const r = spawnSync('/usr/bin/glslangValidator', ['-S', stage, f], { encoding: 'utf8' });
  if (r.status !== 0) { fail++; console.log(`FAIL ${name} [${stage}]\n${(r.stdout + r.stderr).split('\n').slice(0, 14).join('\n')}`); } else console.log(`ok   ${name} [${stage}] (${src.split('\n').length} lines)`);
};
for (const [name, m] of mats) {
  const { vertex, fragment } = resolveShaders(m);
  run(name, 'vert', VP(m) + COMMON(m) + vertex);
  run(name, 'frag', FP(m) + COMMON(m) + fragment);
}
// shadow-pass materials (ShaderMaterial: three prefixes the same attribute/uniform block)
for (const [name, m] of [['shadow_tree', veg.sTree], ['shadow_rock', veg.sRock], ['shadow_slab', veg.sSlab]]) {
  const d = Object.entries(m.defines || {}).map(([k, v]) => `#define ${k} ${v}`).join('\n');
  run(name, 'vert', VP({}) + d + '\n' + m.vertexShader); run(name, 'frag', FP({}) + d + '\n' + m.fragmentShader);
}
console.log(fail ? `\n${fail} shader stage(s) FAILED` : '\nall world shaders validate');
process.exit(fail ? 1 : 0);
