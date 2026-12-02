// Shared material library. Materials are created once and updated in place from config
// (no recompiles, no per-chunk materials). Chunks never dispose these.
//
// Realism comes from one world-space surface shader (patched into MeshStandardMaterial)
// with a few feature flags per material:
//   ROAD     asphalt: aggregate grain, cracks, repair patches, polished wheel ruts,
//            crumbling edges into gravel, wet puddles that reflect the foggy sky
//   MARKING  painted lines that are faded, patchy and worn through
//   GRAVEL   shoulders: coarse speckle, blending into the field soil at their edges
//   GROUND   ploughed field: furrows, clods, sparse grass patches, wet hollows
//   WEATHER  concrete: streaks, formwork seams, base grime, soot on undersides
//   EDGES    concrete: chipped/lighter arrises, from each instance's own box size
//   FORM     cast walls: plywood formwork panels (joints, slight pour-to-pour tone shifts),
//            rows of tie holes with faint rust runs beneath them
// Every instanced piece also gets its own slight tone shift, so repeats never match.

import * as THREE from 'three';
import type { Config } from '../config/types';
import { LEATHER, makeMatcap } from './matcap';

export type MaterialKey =
  | 'asphalt'
  | 'concrete'
  | 'concreteDark'
  | 'concreteRound'
  | 'concreteDarkRound'
  | 'grass'
  | 'tuft'
  | 'straw'
  | 'shoulder'
  | 'cabin'
  | 'cabinDark'
  | 'marking'
  | 'edgeMarking'
  | 'lamp'
  | 'lampDim'
  | 'gauge'
  | 'blinker'
  | 'void'
  | 'cube'
  | 'field'
  | 'wall'
  | 'wallDark';

/** Shared uniforms for the world-space surface patch (live-tunable from config). */
export const noiseUniforms = {
  uNoiseAmount: { value: 0.2 },
  uNoiseScale: { value: 0.35 },
  uWeather: { value: 0.6 },
  uGrime: { value: 0.5 },
  uBump: { value: 0.5 },
  uSeam: { value: 1.2 },
  uWet: { value: 0.5 },
  uWear: { value: 0.6 },
  uCracks: { value: 0.5 },
  uForm: { value: 1 },
  uGroundColor: { value: new THREE.Color('#1A1A1A') },
  uGrassTone: { value: new THREE.Color('#333333') },
  uGravelColor: { value: new THREE.Color('#2E2E2E') },
  uAsphaltColor: { value: new THREE.Color('#1F1F1F') },
  uLaneLines: { value: 1 },
  uDashLen: { value: 3 },
  uDashGap: { value: 6 },
  uMarkW: { value: 0.15 },
  uMarkCol: { value: new THREE.Color('#B5B5B5') },
  uEdgeCol: { value: new THREE.Color('#8C8C8C') },
};

const NOISE_GLSL = /* glsl */ `
varying vec3 vNoiseWorld;
varying vec3 vNoiseNormal;
varying vec3 vNoiseLocal;
varying vec3 vNoiseLocalN;
varying vec3 vNoiseScale;
varying float vNoiseSeed;
uniform float uNoiseAmount;
uniform float uNoiseScale;
uniform float uWeather;
uniform float uGrime;
uniform float uBump;
uniform float uSeam;
uniform float uWet;
uniform float uWear;
uniform float uCracks;
uniform float uForm;
uniform vec3 uGroundColor;
uniform vec3 uGrassTone;
uniform vec3 uGravelColor;
uniform vec3 uAsphaltColor;
uniform float uLaneLines;
uniform float uDashLen;
uniform float uDashGap;
uniform float uMarkW;
uniform vec3 uMarkCol;
uniform vec3 uEdgeCol;
float nHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float nValue(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(nHash(i), nHash(i + vec3(1,0,0)), f.x), mix(nHash(i + vec3(0,1,0)), nHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(nHash(i + vec3(0,0,1)), nHash(i + vec3(1,0,1)), f.x), mix(nHash(i + vec3(0,1,1)), nHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float nFbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * nValue(p); p *= 2.07; a *= 0.5; } return s; }
vec2 nHash2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
// distance to the nearest Voronoi cell border (crack network)
float nCrack(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    float d = length(g + nHash2(i + g) - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
  }
  return d2 - d1;
}
`;

const VERTEX_INJECT = /* glsl */ `#include <project_vertex>
  vec4 nW = vec4(transformed, 1.0);
  vec3 nN = objectNormal;
  vec3 nS = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
  vNoiseSeed = 0.5;
  #ifdef USE_INSTANCING
    nW = instanceMatrix * nW;
    nN = mat3(instanceMatrix) * nN;
    nS *= vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vNoiseSeed = fract(sin(dot(instanceMatrix[3].xyz, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  #endif
  vNoiseWorld = (modelMatrix * nW).xyz;
  vNoiseNormal = normalize(mat3(modelMatrix) * nN);
  vNoiseLocal = position;
  vNoiseLocalN = objectNormal;
  vNoiseScale = nS;`;

export interface SurfaceFlags {
  stretchY: number;
  weather?: boolean;
  edges?: boolean;
  road?: boolean;
  marking?: boolean;
  gravel?: boolean;
  ground?: boolean;
  form?: boolean;
}

function colorBlock(f: SurfaceFlags) {
  let s = /* glsl */ `
    vec3 wN = normalize(vNoiseNormal);
    vec3 nP = vNoiseWorld * vec3(1.0, ${f.stretchY.toFixed(3)}, 1.0) * uNoiseScale;
    float nV = nFbm(nP) - 0.5;
    float nFine = nValue(vNoiseWorld * uNoiseScale * 9.0) - 0.5;
    float tone = 1.0 + (nV * 1.6 + nFine * 0.4) * uNoiseAmount;
    // every instance is a slightly different pour / batch
    tone *= 0.9 + vNoiseSeed * 0.2;
    bool unitLocal = all(lessThanEqual(abs(vNoiseLocal), vec3(0.501)));
    vec2 xz = vNoiseWorld.xz;
  `;
  if (f.weather) {
    s += /* glsl */ `
    float vert = 1.0 - abs(wN.y);
    float streak = smoothstep(0.48, 0.86, nFbm(vec3((vNoiseWorld.x * 0.73 + vNoiseWorld.z * 0.68) * 2.4, vNoiseWorld.y * 0.09, 3.7 + vNoiseSeed * 9.0)));
    tone *= 1.0 - streak * vert * 0.5 * uWeather;
    float sd = abs(fract(vNoiseWorld.y / uSeam + 0.5) - 0.5) * uSeam;
    cSeam = (1.0 - smoothstep(0.008, 0.03, sd)) * vert;
    tone *= 1.0 - cSeam * 0.28 * uWeather;
    tone *= 1.0 - (1.0 - smoothstep(0.0, 2.4, vNoiseWorld.y + 0.1 + nFine * 0.6)) * 0.5 * uGrime;
    tone *= 1.0 - smoothstep(-0.25, -0.9, wN.y) * 0.4 * uWeather;
    // mineral blooms: pale, blotchy, mostly under joints
    tone *= 1.0 + smoothstep(0.68, 0.8, nFbm(vNoiseWorld * 0.45 + 11.0)) * 0.14 * uWeather;
    cRough += streak * 0.12 - cSeam * 0.1;
    cBumpH += (nValue(vNoiseWorld * 6.0) * 0.55 + nValue(vNoiseWorld * 21.0) * 0.45) * 0.012 - cSeam * 0.006;
    `;
  }
  if (f.form) {
    s += /* glsl */ `
    {
      // formwork panels on vertical faces: 2 x seam wide, one seam (pour lift) high, rows staggered
      float fv = smoothstep(0.6, 0.9, 1.0 - abs(wN.y));
      vec2 tg = normalize(vec2(-wN.z, wN.x) + vec2(1e-5));
      float pu = dot(vNoiseWorld.xz, tg);
      float pv = vNoiseWorld.y;
      vec2 pc = vec2(pu / (2.0 * uSeam) + floor(pv / uSeam) * 0.5, pv / uSeam);
      vec2 cell = floor(pc);
      vec2 fr = fract(pc);
      vec2 dE = min(fr, 1.0 - fr) * vec2(2.0 * uSeam, uSeam);
      float joint = 1.0 - smoothstep(0.004, 0.014, min(dE.x, dE.y));
      // each panel face cures a little differently
      float panel = (nHash(vec3(cell, 3.17)) - 0.5) * 0.14 + (nValue(vec3(pc * vec2(6.0, 2.0), 1.3)) - 0.5) * 0.05;
      // tie holes: two columns, two rows per panel, each with a faint run below it
      vec2 th = (fract(pc * 2.0) - 0.5) * vec2(uSeam, uSeam * 0.5);
      float hole = 1.0 - smoothstep(0.011, 0.02, length(th));
      float runW = 0.006 + nValue(vec3(pc * 9.0, 7.0)) * 0.01;
      float run = (1.0 - smoothstep(runW, runW + 0.01, abs(th.x))) * smoothstep(-uSeam * 0.24, -0.02, th.y) * step(th.y, -0.015);
      run *= smoothstep(0.35, 0.75, nHash(vec3(floor(pc * 2.0), 8.1)));
      tone *= 1.0 + fv * uForm * (panel - joint * 0.3 - hole * 0.55 - run * 0.16);
      cBumpH -= fv * uForm * (joint * 0.004 + hole * 0.007);
      cRough += fv * uForm * (hole * 0.1 - run * 0.05);
    }
    `;
  }
  if (f.edges) {
    s += /* glsl */ `
    {
      // distance (m) to this piece's nearest arris, using its own unit box and scale
      vec3 aN = abs(normalize(vNoiseLocalN));
      vec3 e = (0.5 - abs(vNoiseLocal)) * vNoiseScale;
      float edge = 1e3;
      if (aN.x < 0.85) edge = min(edge, e.x);
      if (aN.y < 0.85) edge = min(edge, e.y);
      if (aN.z < 0.85) edge = min(edge, e.z);
      edge = unitLocal ? edge : 1e3;
      float chipN = nValue(vNoiseWorld * 7.0);
      float chip = 1.0 - smoothstep(0.015, 0.07 + chipN * 0.06, edge);
      tone *= 1.0 + chip * 0.22 * uWeather;
      tone *= 1.0 - (1.0 - smoothstep(0.08, 0.5, edge)) * (1.0 - chip) * 0.12 * uWeather;
      cRough += chip * 0.08;
      cBumpH -= chip * chipN * 0.01;
    }
    `;
  }
  if (f.road) {
    s += /* glsl */ `
    {
      float agg = nValue(vNoiseWorld * 38.0);
      tone *= 0.86 + agg * 0.26;
      // repair patches (darker, smoother rectangles of newer asphalt)
      float pN = nFbm(vec3(floor(xz * vec2(0.45, 0.18)) * 0.7, 1.3));
      float patchM = step(0.66, pN);
      tone *= mix(1.0, 0.86, patchM);
      cRough -= patchM * 0.08;
      // crack network, only where the surface is old
      float oldness = smoothstep(0.35, 0.7, nFbm(vec3(xz * 0.06, 7.1)));
      float cr = nCrack(xz * 0.55 + vec2(nValue(vNoiseWorld * 1.3), nValue(vNoiseWorld * 1.7 + 3.0)) * 0.9);
      float crack = (1.0 - smoothstep(0.0, 0.05, cr)) * oldness * uCracks * (1.0 - patchM);
      tone *= 1.0 - crack * 0.6;
      cBumpH -= crack * 0.006;
      // lanes: polished wheel ruts and crumbling edges (straight road slabs only)
      float onRoad = (unitLocal && wN.y > 0.9 && vNoiseScale.x < 12.0) ? 1.0 : 0.0;
      float lat = vNoiseLocal.x * vNoiseScale.x;
      float halfW = 0.5 * vNoiseScale.x;
      float al = abs(lat);
      float dRut = min(abs(al - 1.0), abs(al - 2.6));
      float rut = (1.0 - smoothstep(0.12, 0.42, dRut + nFine * 0.1)) * onRoad;
      tone *= 1.0 + rut * 0.04 * uWear;
      cRough -= rut * 0.08 * uWear;
      float ed = halfW - al;
      float crumble = (1.0 - smoothstep(0.0, 0.25 + nValue(vNoiseWorld * 2.3) * 0.55, ed)) * onRoad;
      diffuseColor.rgb = mix(diffuseColor.rgb, uGravelColor * (0.7 + agg * 0.6), crumble * 0.9);
      cRough += crumble * 0.1;
      cBumpH += (agg * 0.004 + crumble * agg * 0.012);
      // standing water: long streaks in the wheel ruts (reflecting the haze), the odd puddle
      float lon = vNoiseLocal.z * vNoiseScale.z;
      float streakN = nFbm(vec3(lat * 1.4, lon * 0.16, 2.0 + vNoiseSeed * 5.0));
      float rutWet = rut * smoothstep(0.5, 0.7, streakN) * 0.45;
      float pud = smoothstep(0.66, 0.74, nFbm(vec3(xz * 0.13, 2.0))) * (1.0 - crumble);
      cWet = max(cWet, max(rutWet, pud * 0.5) * uWet);
      // painted lane lines: part of the surface, faded, grainy and worn through
      float lonR = (0.5 - vNoiseLocal.z) * vNoiseScale.z;
      float aaL = fwidth(lat) + 0.003;
      float hw = uMarkW * 0.5;
      float edgeLine = 1.0 - smoothstep(hw - aaL, hw + aaL, abs(al - (halfW - 0.35)));
      float period = uDashLen + uDashGap;
      float ph = mod(lonR - uDashGap * 0.5, period);
      float aaZ = fwidth(lonR) + 0.02;
      float dashOn = smoothstep(-aaZ, aaZ, ph) * (1.0 - smoothstep(uDashLen - aaZ, uDashLen + aaZ, ph));
      float centerLine = (1.0 - smoothstep(hw - aaL, hw + aaL, al)) * dashOn;
      float wearL = smoothstep(0.25, 0.8, nFbm(vNoiseWorld * 3.2 + 3.1) * 0.7 + nValue(vNoiseWorld * 22.0) * 0.5 + nFbm(vNoiseWorld * 0.35) * 0.3);
      float paint = max(edgeLine, centerLine) * onRoad * uLaneLines * (1.0 - wearL * 0.85 * uWear) * (1.0 - crumble * 0.8);
      paint *= (0.3 + nValue(vNoiseWorld * 55.0) * 0.35) * (0.6 + 0.4 * nFbm(vNoiseWorld * 0.2 + 7.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, edgeLine > 0.5 ? uEdgeCol : uMarkCol, clamp(paint, 0.0, 1.0));
      cRough -= paint * 0.12;
    }
    `;
  }
  if (f.marking) {
    s += /* glsl */ `
    {
      float wear = smoothstep(0.38, 0.8, nFbm(vNoiseWorld * 1.4 + 3.1) + nValue(vNoiseWorld * 16.0) * 0.4);
      diffuseColor.rgb = mix(diffuseColor.rgb, uAsphaltColor * (0.8 + nFine), wear * 0.85 * uWear);
      tone *= 0.85 + nValue(vNoiseWorld * 30.0) * 0.25;
      cWet = smoothstep(0.6, 0.68, nFbm(vec3(xz * 0.16, 2.0))) * uWet * 0.8;
    }
    `;
  }
  if (f.gravel) {
    s += /* glsl */ `
    {
      float g1 = nValue(vNoiseWorld * 22.0), g2 = nValue(vNoiseWorld * 55.0);
      tone *= 0.72 + g1 * 0.4 + g2 * 0.2;
      cBumpH += g1 * 0.012 + g2 * 0.006;
      // feather both edges into the field soil so the shoulder never reads as a slab
      float onTop = (unitLocal && wN.y > 0.9) ? 1.0 : 0.0;
      float e = (0.5 - abs(vNoiseLocal.x)) * vNoiseScale.x;
      float soil = (1.0 - smoothstep(0.0, 0.5 + nValue(vNoiseWorld * 1.9) * 0.9, e)) * onTop;
      diffuseColor.rgb = mix(diffuseColor.rgb, uGroundColor * (0.8 + g1 * 0.4), soil * 0.85);
      cRough += 0.05;
    }
    `;
  }
  if (f.ground) {
    s += /* glsl */ `
    {
      vec2 fdir = normalize(vec2(0.28, 1.0));
      vec2 fperp = vec2(-fdir.y, fdir.x);
      float wob = nFbm(vec3(xz * 0.03, 4.0)) * 6.0;
      float fur = sin(dot(xz, fperp) * 8.4 + wob) * 0.5 + 0.5;
      float clod = nValue(vNoiseWorld * 4.0) * 0.6 + nValue(vNoiseWorld * 11.0) * 0.4;
      float grassM = smoothstep(0.56, 0.76, nFbm(vec3(xz * 0.07, 9.0)) + nValue(vNoiseWorld * 2.2) * 0.18);
      float fieldFade = smoothstep(0.35, 0.6, nFbm(vec3(xz * 0.012, 5.0)));   // some fields fallow, some ploughed
      tone *= 0.72 + fur * 0.32 * fieldFade + (clod - 0.5) * 0.3;
      diffuseColor.rgb = mix(diffuseColor.rgb, uGrassTone * (0.75 + nValue(vNoiseWorld * 9.0) * 0.5), grassM * 0.7);
      cBumpH += (fur * 0.05 * fieldFade + clod * 0.025) * (1.0 - grassM * 0.7) + grassM * nValue(vNoiseWorld * 26.0) * 0.012;
      cRough += grassM * 0.05;
      // water lying in the furrows
      float wetT = pow(1.0 - fur, 4.0) * fieldFade * smoothstep(0.45, 0.7, nFbm(vec3(xz * 0.05, 1.0)));
      cWet = max(cWet, wetT * 0.7 * uWet);
    }
    `;
  }
  s += /* glsl */ `
    diffuseColor.rgb *= max(0.0, tone);
    diffuseColor.rgb *= 1.0 - cWet * 0.12;   // wet surfaces read a touch darker; the sheen comes from reflection
  `;
  return s;
}

/** Patch a standard material with the world-space surface shader. */
function patchSurface(mat: THREE.MeshStandardMaterial, f: SurfaceFlags) {
  mat.onBeforeCompile = (shader) => {
    for (const [k, u] of Object.entries(noiseUniforms)) shader.uniforms[k] = u;
    shader.vertexShader =
      'varying vec3 vNoiseWorld;\nvarying vec3 vNoiseNormal;\nvarying vec3 vNoiseLocal;\nvarying vec3 vNoiseLocalN;\nvarying vec3 vNoiseScale;\nvarying float vNoiseSeed;\n' +
      shader.vertexShader.replace('#include <project_vertex>', VERTEX_INJECT);
    shader.fragmentShader = NOISE_GLSL + shader.fragmentShader
      .replace('void main() {', 'void main() {\n  float cSeam = 0.0;\n  float cRough = 0.0;\n  float cBumpH = 0.0;\n  float cWet = 0.0;')
      .replace('#include <color_fragment>', `#include <color_fragment>\n${colorBlock(f)}`)
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + nV * 0.25 * uNoiseAmount + cRough, 0.02, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.07, cWet);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          // procedural bump, faded with distance to avoid shimmer; water is flat
          float fadeB = smoothstep(70.0, 8.0, length(vViewPosition));
          float bh = cBumpH * uBump * fadeB * (1.0 - cWet);
          vec3 sX = dFdx(-vViewPosition);
          vec3 sY = dFdy(-vViewPosition);
          vec3 r1 = cross(sY, normal);
          vec3 r2 = cross(normal, sX);
          float det = dot(sX, r1);
          vec3 grad = sign(det) * (dFdx(bh) * r1 + dFdy(bh) * r2);
          normal = normalize(abs(det) * normal - grad);
        }`,
      );
  };
  mat.customProgramCacheKey = () => `surface-${JSON.stringify(f)}`;
}

const std = (color: string, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });

function surface(color: string, roughness: number, f: SurfaceFlags, extra: THREE.MeshStandardMaterialParameters = {}) {
  const m = std(color, roughness, extra);
  patchSurface(m, f);
  return m;
}

let lib: Record<MaterialKey, THREE.Material> | null = null;

export function getMaterials(): Record<MaterialKey, THREE.Material> {
  if (lib) return lib;
  const markingExtra = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };
  lib = {
    asphalt: surface('#1F1F1F', 0.92, { stretchY: 1, road: true, edges: false }),
    concrete: surface('#6A6A6A', 0.88, { stretchY: 0.25, weather: true, edges: true }),
    concreteDark: surface('#484848', 0.9, { stretchY: 0.25, weather: true, edges: true }),
    concreteRound: surface('#6A6A6A', 0.88, { stretchY: 0.25, weather: true }),
    concreteDarkRound: surface('#484848', 0.9, { stretchY: 0.25, weather: true }),
    grass: surface('#1A1A1A', 1, { stretchY: 1, ground: true }),
    tuft: std('#202020', 1, { side: THREE.DoubleSide }),
    straw: std('#6A6A6A', 1, { side: THREE.DoubleSide }),
    shoulder: surface('#2E2E2E', 0.97, { stretchY: 1, gravel: true }),
    // cabin pieces are studio-lit (matcap): no world light, lamp or tunnel changes their shade
    cabin: new THREE.MeshMatcapMaterial({ matcap: makeMatcap(LEATHER), color: '#FFFFFF' }),
    cabinDark: new THREE.MeshMatcapMaterial({ matcap: makeMatcap(LEATHER), color: '#B3B3B3' }),
    marking: surface('#B5B5B5', 0.7, { stretchY: 1, marking: true }, markingExtra),
    edgeMarking: surface('#8C8C8C', 0.75, { stretchY: 1, marking: true }, markingExtra),
    lamp: new THREE.MeshBasicMaterial({ color: '#D9D9D9' }),
    lampDim: new THREE.MeshBasicMaterial({ color: '#5A5A5A' }),
    gauge: new THREE.MeshBasicMaterial({ color: '#C98A3E' }),
    blinker: new THREE.MeshBasicMaterial({ color: '#41C46A' }),
    void: new THREE.MeshBasicMaterial({ color: '#000000' }),
    // the slab: weathered, board-formed concrete (pour lines, tie holes, runs, chipped arrises)
    // (same flags as `wall`, so it reuses the already-compiled wall shader instead of compiling one at the ending)
    cube: surface('#8A8A8A', 0.9, { stretchY: 0.25, weather: true, edges: true, form: true }),
    field: surface('#1C1C1C', 1, { stretchY: 1, ground: true }),
    // cast-in-place walls (tunnels, retaining walls): concrete plus formwork detail
    wall: surface('#6A6A6A', 0.88, { stretchY: 0.25, weather: true, edges: true, form: true }),
    wallDark: surface('#484848', 0.9, { stretchY: 0.25, weather: true, edges: true, form: true }),
  };
  for (const m of Object.values(lib)) (m as THREE.Material & { userData: object }).userData.shared = true;
  return lib;
}

/** How strongly each surface shows the foggy sky light (wet road reflects most). */
export const ENV_RESPONSE: Partial<Record<MaterialKey, number>> = {
  asphalt: 2.0,
  marking: 2.2,
  edgeMarking: 2.2,
  shoulder: 1.2,
  grass: 0.8,
  field: 0.8,
  tuft: 0.6,
  straw: 0.6,
  concrete: 1,
  concreteDark: 1,
  concreteRound: 1,
  concreteDarkRound: 1,
  cube: 1,
  wall: 1,
  wallDark: 1,
};

/** Round columns get the concrete look without arris wear (their silhouette has no edges). */
export function materialForShape(mat: MaterialKey, shape: string): MaterialKey {
  if (shape === 'cyl' || shape === 'taper') {
    if (mat === 'concrete') return 'concreteRound';
    if (mat === 'concreteDark') return 'concreteDarkRound';
  }
  return mat;
}

const textureLoader = new THREE.TextureLoader();
const textureCache = new Map<string, THREE.Texture>();

function loadTexture(url: string, onError: (msg: string) => void) {
  let t = textureCache.get(url);
  if (!t) {
    t = textureLoader.load(url, undefined, undefined, () => onError(`Texture failed to load: ${url} (using flat color)`));
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    textureCache.set(url, t);
  }
  return t;
}

/** Default cabin colors: at these, the matcap shows its baked studio light unchanged. */
const CABIN_REF = '#121416';
const CABIN_DARK_REF = '#08090A';

/** Update shared materials in place from config. Cheap; called when config.materials/lighting/ending change. */
export function updateMaterials(c: Config, onWarn: (msg: string) => void) {
  const L = getMaterials();
  const m = c.materials;
  const setStd = (k: MaterialKey, color: string, rough?: number) => {
    const mat = L[k] as THREE.MeshStandardMaterial;
    mat.color.set(color);
    if (rough !== undefined) mat.roughness = rough;
  };
  setStd('asphalt', m.asphalt, m.asphaltRoughness);
  setStd('concrete', m.concrete, m.concreteRoughness);
  setStd('concreteRound', m.concrete, m.concreteRoughness);
  setStd('concreteDark', m.concreteDark, Math.min(1, m.concreteRoughness + 0.05));
  setStd('concreteDarkRound', m.concreteDark, Math.min(1, m.concreteRoughness + 0.05));
  setStd('wall', m.concrete, m.concreteRoughness);
  setStd('wallDark', m.concreteDark, Math.min(1, m.concreteRoughness + 0.05));
  setStd('grass', m.grass, m.grassRoughness);
  setStd('tuft', new THREE.Color(m.grass).multiplyScalar(1.35).getStyle(), 1);
  setStd('straw', m.dryGrass, 1);
  setStd('shoulder', m.shoulder);
  // matcap cabin: the config colors scale the baked studio light, relative to the default colors
  const rel = (hex: string, ref: string, k: number) => {
    const c = new THREE.Color(hex),
      r = new THREE.Color(ref);
    return new THREE.Color(Math.min(4, c.r / r.r) * k, Math.min(4, c.g / r.g) * k, Math.min(4, c.b / r.b) * k);
  };
  (L.cabin as THREE.MeshMatcapMaterial).color.copy(rel(m.cabin, CABIN_REF, 1));
  (L.cabinDark as THREE.MeshMatcapMaterial).color.copy(rel(m.cabinDark, CABIN_DARK_REF, 0.7));
  setStd('marking', c.world.markingColor);
  setStd('edgeMarking', c.world.edgeMarkingColor);
  setStd('cube', c.ending.cubeColor, c.ending.cubeRoughness);
  setStd('field', c.ending.fieldColor);
  const u = noiseUniforms;
  u.uNoiseAmount.value = m.noiseAmount;
  u.uNoiseScale.value = m.noiseScale;
  u.uWeather.value = m.weathering;
  u.uGrime.value = m.grime;
  u.uBump.value = m.bump;
  u.uSeam.value = m.seamSpacing;
  u.uWet.value = m.wetness;
  u.uWear.value = m.roadWear;
  u.uCracks.value = m.cracks;
  u.uForm.value = m.formwork;
  u.uGroundColor.value.set(m.grass);
  u.uGrassTone.value.set(m.grass).multiplyScalar(1.7);
  u.uGravelColor.value.set(m.shoulder);
  u.uAsphaltColor.value.set(m.asphalt);
  u.uLaneLines.value = c.world.laneMarkings ? 1 : 0;
  u.uDashLen.value = c.world.dashLength;
  u.uDashGap.value = c.world.dashGap;
  u.uMarkW.value = c.world.markingWidth;
  u.uMarkCol.value.set(c.world.markingColor);
  u.uEdgeCol.value.set(c.world.edgeMarkingColor);

  const lampColor = new THREE.Color(c.lighting.practicalColor);
  (L.lamp as THREE.MeshBasicMaterial).color.copy(lampColor).multiplyScalar(c.lighting.practicalEmissive);
  (L.lampDim as THREE.MeshBasicMaterial).color.copy(lampColor).multiplyScalar(c.lighting.practicalEmissive * 0.15);
  (L.gauge as THREE.MeshBasicMaterial).color.set('#C98A3E').multiplyScalar(c.lighting.dashboardGlow * 0.12);

  for (const [key, url] of [
    ['concrete', m.concreteTextureUrl],
    ['asphalt', m.asphaltTextureUrl],
  ] as const) {
    const mat = L[key] as THREE.MeshStandardMaterial;
    const next = url ? loadTexture(url, onWarn) : null;
    if (next) next.repeat.set(m.textureRepeat, m.textureRepeat);
    if (mat.map !== next) {
      mat.map = next;
      mat.needsUpdate = true;
    }
  }
}

/** Shared unit geometries (never disposed by chunks). */
export const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  circle: new THREE.CircleGeometry(0.5, 24),
};
