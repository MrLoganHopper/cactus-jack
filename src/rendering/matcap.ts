// Studio-lit "matcap" textures for the cabin. A matcap bakes the lighting into a sphere image
// looked up by the surface normal (in view space), so cabin pieces keep exactly the same shade
// whatever the world's lamps, tunnels and fog are doing outside.
//
// The baked light comes from above and slightly ahead (daylight through the windshield
// falling on the tops of the wheel and dash), with an optional faint glow from below
// (the instruments). Generated as DataTextures: no DOM needed.
import * as THREE from 'three';

export interface MatcapSpec {
  /** Darkest value (faces turned away from the light), 0..1 sRGB. */
  base: number;
  /** Extra brightness on faces turned toward the light. */
  diffuse: number;
  /** Highlight strength and tightness (Phong exponent). */
  spec: number;
  shininess: number;
  /** Brushed-metal band: a second, horizontal stretched highlight. */
  brushed?: number;
  /** Faint light from below (instrument glow), 0..1. */
  under?: number;
  /** How far light wraps around the form (default 0.35); 0 = only faces turned to the light. */
  wrap?: number;
  /** Tightens the lit area toward the top (default 1; higher = only the very top catches light). */
  focus?: number;
}

const SIZE = 128;

export function makeMatcap(spec: MatcapSpec): THREE.DataTexture {
  const data = new Uint8Array(SIZE * SIZE * 4);
  const L = new THREE.Vector3(0, 0.88, -0.25).normalize().add(new THREE.Vector3(0, 0, 0.35)).normalize();
  const H = L.clone().add(new THREE.Vector3(0, 0, 1)).normalize();
  for (let j = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE; i++) {
      const x = (i + 0.5) / SIZE * 2 - 1;
      const y = (j + 0.5) / SIZE * 2 - 1;
      const r2 = x * x + y * y;
      const z = Math.sqrt(Math.max(0, 1 - Math.min(1, r2)));
      const n = new THREE.Vector3(x, y, z).normalize();
      const w = spec.wrap ?? 0.35;
      const f = spec.focus ?? 1;
      const d = Math.pow(Math.max(0, n.dot(L)), f);
      const wrap = Math.pow(Math.max(0, (n.dot(L) + w) / (1 + w)), f); // soft wrap so shadows never go flat
      const s = Math.pow(Math.max(0, n.dot(H)), spec.shininess) * spec.spec;
      const band = spec.brushed ? Math.exp(-Math.pow((y - 0.45) / 0.09, 2)) * Math.pow(1 - Math.abs(x), 1.5) * spec.brushed : 0;
      const under = spec.under ? Math.max(0, -n.y) * Math.pow(1 - z, 1.5) * spec.under : 0;
      const v = Math.min(1, spec.base + spec.diffuse * (0.65 * wrap + 0.35 * d) + s + band + under);
      const o = (j * SIZE + i) * 4;
      data[o] = data[o + 1] = data[o + 2] = Math.round(v * 255);
      data[o + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Leather / soft-touch plastic: broad, gentle sheen. */
export const LEATHER: MatcapSpec = { base: 0.035, diffuse: 0.16, spec: 0.07, shininess: 10, under: 0.03 };
/** Dark anodized metal (spokes): crisp highlight and a brushed streak. */
export const DARK_METAL: MatcapSpec = { base: 0.05, diffuse: 0.2, spec: 0.45, shininess: 48, brushed: 0.18, under: 0.04 };
/** Steering wheel leather: almost black, only the top of the rim catches a little light. */
export const WHEEL_LEATHER: MatcapSpec = { base: 0.012, diffuse: 0.13, spec: 0.05, shininess: 14, wrap: 0, focus: 3 };
/** Steering wheel spokes / hub: near-black metal with a faint edge glint on top. */
export const WHEEL_METAL: MatcapSpec = { base: 0.015, diffuse: 0.05, spec: 0.12, shininess: 60, wrap: 0, focus: 3, brushed: 0.04 };
/** Glossy black (horn button): deep black with one sharp reflection. */
export const GLOSS_BLACK: MatcapSpec = { base: 0.015, diffuse: 0.05, spec: 0.6, shininess: 90 };
