// Validates monsters' GLSL shaders (patchCloth onBeforeCompile + makeGlarekinShell) via /usr/bin/glslangValidator.
// Run: node src/monsters/test/glsl.check.mjs
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { patchCloth, makeGlarekinShell } from '../shaders.js';

const dir = join(tmpdir(), 'noontide-monsters-glsl');
mkdirSync(dir, { recursive: true });

function expandIncludes(src) {
  return src.replace(/^[ \t]*#include\s+<([\w/]+)>/gm, (_, name) => expandIncludes(THREE.ShaderChunk[name] || ''));
}

const VP = `#version 300 es
#define attribute in
#define varying out
#define texture2D texture
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
uniform mat4 modelMatrix; uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix; uniform mat4 viewMatrix; uniform mat3 normalMatrix; uniform vec3 cameraPosition; uniform bool isOrthographic;
attribute vec3 position; attribute vec3 normal; attribute vec2 uv;
`;
const FP = `#version 300 es
#define varying in
layout(location = 0) out highp vec4 pc_fragColor;
#define gl_FragColor pc_fragColor
#define texture2D texture
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
uniform mat4 viewMatrix; uniform vec3 cameraPosition; uniform bool isOrthographic;
vec4 linearToOutputTexel(vec4 v){ return v; }
`;
const STD_COMMON = `#define STANDARD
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
#define DOUBLE_SIDED
`;

let fails = 0;
function check(name, stage, src) {
  const f = join(dir, `${name}.${stage}`);
  writeFileSync(f, src);
  const r = spawnSync('/usr/bin/glslangValidator', ['-S', stage, f], { encoding: 'utf8' });
  if (r.status !== 0) {
    fails++;
    console.error(`FAIL ${name} [${stage}]\n${r.stdout}${r.stderr}`);
  } else {
    console.log(`ok   ${name} [${stage}]`);
  }
}

for (const [name, tattered] of [['cloth_noonwife', false], ['cloth_king', true]]) {
  const mat = patchCloth(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }), { tattered });
  const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  mat.onBeforeCompile(sh, null);
  check(name, 'vert', VP + STD_COMMON + expandIncludes(sh.vertexShader));
  check(name, 'frag', FP + STD_COMMON + expandIncludes(sh.fragmentShader));
}

const gk = makeGlarekinShell();
check('glarekin_shell', 'vert', VP + gk.vertexShader);
check('glarekin_shell', 'frag', FP + gk.fragmentShader);

if (fails) process.exit(1);
console.log('all monster shaders OK');
