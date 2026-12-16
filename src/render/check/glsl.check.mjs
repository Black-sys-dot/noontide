// node src/render/check/glsl.check.mjs
// Extracts every GLSL string used by the render module, wraps it with the prelude Three.js would add (RawShaderMaterial
// + GLSL3, or ShaderMaterial / postprocessing EffectPass) and compiles it as GLSL ES 3.00 with glslangValidator.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as THREE from 'three';
import { EffectPass, SMAAEffect } from 'postprocessing';
import * as SKY from '../shaders/sky.glsl.js';
import * as CLD from '../shaders/clouds.glsl.js';
import * as PST from '../shaders/post.glsl.js';

const dir = mkdtempSync(join(tmpdir(), 'glsl-'));
const jobs = [];
const def = (o) => Object.entries(o || {}).map(([k, v]) => `#define ${k} ${v}`).join('\n');
const raw = (name, stage, src, defines) => src && jobs.push({ name, stage, src: `#version 300 es\n${def(defines)}\n${src}` });
// ---- RawShaderMaterial (GLSL3): three adds only the version line and defines
raw('sky.vert', 'vert', SKY.skyVert);
raw('sky.frag', 'frag', SKY.skyFrag); raw('sky.frag[LOW]', 'frag', SKY.skyFrag, { LOW: 1 });
raw('clouds.quadVert', 'vert', CLD.quadVert);
for (const n of [24, 64]) raw(`clouds.march[${n}]`, 'frag', CLD.marchFrag, { STEPS_MAX: n });
raw('clouds.resolve', 'frag', CLD.resolveFrag);
raw('clouds.compVert', 'vert', CLD.compVert); raw('clouds.comp', 'frag', CLD.compFrag);
raw('clouds.spriteVert', 'vert', CLD.spriteVert); raw('clouds.spriteFrag', 'frag', CLD.spriteFrag);
raw('clouds.shadow', 'frag', CLD.shadowFrag);
raw('post.shaft[24]', 'frag', PST.shaftFrag, { SHAFT_N: 24 }); raw('post.shaft[40]', 'frag', PST.shaftFrag, { SHAFT_N: 40 });
raw('post.shaftVert', 'vert', PST.shaftVert);
raw('post.capture[aces]', 'frag', PST.captureFrag, {}); raw('post.capture[agx]', 'frag', PST.captureFrag, { TONEMAP_AGX: 1 });

// ---- postprocessing EffectPass shaders (ShaderMaterial prelude emulated)
const C = THREE.ShaderChunk;
const fragPre = (defs) => `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;
#define varying in
layout(location = 0) out highp vec4 pc_fragColor;
#define gl_FragColor pc_fragColor
#define gl_FragDepthEXT gl_FragDepth
#define texture2D texture
#define textureCube texture
#define texture2DProj textureProj
#define texture2DLodEXT textureLod
#define texture2DGradEXT textureGrad
#define HIGH_PRECISION
#define average average_three_
${def(defs)}
uniform mat4 viewMatrix; uniform vec3 cameraPosition; uniform bool isOrthographic;
vec4 linearToOutputTexel(vec4 v){ return v; }
`;
const vertPre = (defs) => `#version 300 es
precision highp float; precision highp int;
#define attribute in
#define varying out
#define texture2D texture
${def(defs)}
uniform mat4 modelMatrix; uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix; uniform mat4 viewMatrix; uniform mat3 normalMatrix; uniform vec3 cameraPosition;
in vec3 position; in vec3 normal; in vec2 uv;
`;
const resolveIncludes = (s) => s.replace(/#include <(\w+)>/g, (_, n) => C[n] ?? `/*missing ${n}*/`);
export function effectJobs(label, effects) {
  const cam = new THREE.PerspectiveCamera();
  const p = new EffectPass(cam, ...effects);
  p.initialize({ capabilities: { isWebGL2: true }, extensions: { get() { return null; } }, getContext() { return {}; }, getPixelRatio() { return 1; } }, false, THREE.HalfFloatType);
  const m = p.fullscreenMaterial;
  jobs.push({ name: `pass:${label}.frag`, stage: 'frag', src: resolveIncludes(fragPre(m.defines) + m.fragmentShader) });
  if (process.env.DUMP) writeFileSync(`${process.env.DUMP}/${label}.frag`, jobs[jobs.length - 1].src);
  jobs.push({ name: `pass:${label}.vert`, stage: 'vert', src: resolveIncludes(vertPre(m.defines) + m.vertexShader) });
}
const { effectLists } = await import('../post.js').then((m) => m.__shaderCheck?.() ?? { effectLists: [] }).catch((e) => { console.log('post.js load:', e.message); return { effectLists: [] }; });
for (const [label, list] of effectLists) effectJobs(label, list);

let bad = 0;
for (const j of jobs) {
  const f = join(dir, j.name.replace(/[^\w.]/g, '_') + '.' + j.stage);
  writeFileSync(f, j.src);
  const r = spawnSync('/usr/bin/glslangValidator', ['-S', j.stage, f], { encoding: 'utf8' });
  const ok = r.status === 0;
  console.log((ok ? 'OK   ' : 'FAIL ') + j.name);
  if (!ok) { bad++; console.log((r.stdout + r.stderr).split('\n').slice(0, 30).join('\n')); }
}
rmSync(dir, { recursive: true, force: true });
console.log(bad ? `${bad} shader(s) FAILED` : `all ${jobs.length} shaders OK`);
process.exit(bad ? 1 : 0);
