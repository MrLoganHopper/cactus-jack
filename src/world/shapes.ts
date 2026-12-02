// Shared unit geometries for structural placeholders. Every shape fits a 1×1×1 box
// centered at the origin (long axis = Z for beams, Y for columns), so instance matrices
// scale them exactly like the old unit boxes and they stay instanced.
import * as THREE from 'three';

export type ShapeKey = 'box' | 'cyl' | 'taper' | 'chamfer' | 'hammer' | 'girder' | 'jersey' | 'tuft' | 'blade' | 'wedge';

/** Extrude an XY profile (inside [-0.5, 0.5]²) along Z, centered, with flat (hard-edge) normals. */
function prism(profile: [number, number][]) {
  const shape = new THREE.Shape(profile.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -0.5);
  const flat = g.index ? g.toNonIndexed() : g;
  flat.computeVertexNormals();
  return flat;
}

/** A clump of thin leaning grass blades in a unit box (base at y=-0.5). */
function bladeClump(blades: number, seed: number) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const pos: number[] = [];
  for (let i = 0; i < blades; i++) {
    const a = rnd() * Math.PI * 2;
    const r = rnd() * 0.28;
    const bx = Math.cos(a) * r,
      bz = Math.sin(a) * r;
    const lean = 0.15 + rnd() * 0.35;
    const la = a + (rnd() - 0.5) * 1.2;
    const h = 0.55 + rnd() * 0.45;
    const tx = bx + Math.cos(la) * lean,
      tz = bz + Math.sin(la) * lean;
    const w = 0.035 + rnd() * 0.04;
    const px = -Math.sin(a) * w,
      pz = Math.cos(a) * w;
    // one tapered blade (triangle): two base corners, one tip
    pos.push(bx - px, -0.5, bz - pz, bx + px, -0.5, bz + pz, Math.max(-0.5, Math.min(0.5, tx)), -0.5 + h, Math.max(-0.5, Math.min(0.5, tz)));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

const c = 0.17;
const chamfer = prism([
  [-0.5 + c, -0.5],
  [0.5 - c, -0.5],
  [0.5, -0.5 + c],
  [0.5, 0.5 - c],
  [0.5 - c, 0.5],
  [-0.5 + c, 0.5],
  [-0.5, 0.5 - c],
  [-0.5, -0.5 + c],
]).rotateX(-Math.PI / 2); // extrusion axis Z -> Y (vertical column)

export const SHAPES: Record<ShapeKey, THREE.BufferGeometry> = {
  box: new THREE.BoxGeometry(1, 1, 1),
  /** Round column. */
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 28, 1),
  /** Round column with a slight flare toward the base. */
  taper: new THREE.CylinderGeometry(0.43, 0.5, 1, 28, 1),
  /** Square column with chamfered vertical edges. */
  chamfer,
  /** Hammerhead pier cap: wide top band tapering down to the column (X across, Z thickness). */
  hammer: prism([
    [-0.5, 0.5],
    [-0.5, 0.22],
    [-0.17, -0.5],
    [0.17, -0.5],
    [0.5, 0.22],
    [0.5, 0.5],
  ]),
  /** Box-girder deck section: slab with overhangs on top, sloped webs, narrow soffit (X across, length Z). */
  girder: prism([
    [-0.5, 0.5],
    [-0.5, 0.36],
    [-0.36, 0.28],
    [-0.25, -0.5],
    [0.25, -0.5],
    [0.36, 0.28],
    [0.5, 0.36],
    [0.5, 0.5],
  ]),
  /** Haunch / fillet: right-angle triangle prism, right angle at (-X, +Y) (length Z). */
  wedge: prism([
    [-0.5, 0.5],
    [-0.5, -0.5],
    [0.5, 0.5],
  ]),
  /** Grass tuft: a low, ragged cone (base at -0.5, tip at +0.5). */
  tuft: bladeClump(14, 7),
  /** One grass blade, tapering and curling forward (+Z) toward the tip; base at y=-0.5. */
  blade: (() => {
    const g = new THREE.BufferGeometry();
    const p = [
      -0.5, -0.5, 0, 0.5, -0.5, 0, 0.32, -0.05, 0.12,
      -0.5, -0.5, 0, 0.32, -0.05, 0.12, -0.32, -0.05, 0.12,
      -0.32, -0.05, 0.12, 0.32, -0.05, 0.12, 0.0, 0.5, 0.45,
    ];
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    return g;
  })(),
  /** Jersey barrier / parapet profile (X across, length Z). */
  jersey: prism([
    [-0.5, -0.5],
    [-0.5, -0.4],
    [-0.3, -0.18],
    [-0.16, 0.5],
    [0.16, 0.5],
    [0.3, -0.18],
    [0.5, -0.4],
    [0.5, -0.5],
  ]),
};
