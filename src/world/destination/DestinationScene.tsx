// The single canonical destination: a narrowing asphalt approach into a field, one tall
// weathered concrete slab and the floating text (Showcase). Every route mounts exactly this
// component at the origin.
import { useMemo } from 'react';
import * as THREE from 'three';
import { AssetSlot } from '../../assets/AssetRegistry';
import type { Config } from '../../config/types';
import { GEO, getMaterials } from '../../rendering/materials';
import { mulberry32, randRange } from '../../simulation/prng';
import { useStore } from '../../state/store';
import { distantSpan } from '../modules/common';
import { emptyBuild } from '../parts';
import { PartsRenderer } from '../PartsRenderer';
import { Showcase } from './Showcase';

function approachGeometry(e: Config['ending']) {
  const behind = 260;
  const s = e.approachStartWidth / 2;
  const t = e.approachEndWidth / 2;
  const L = e.approachLength;
  // quad strip: behind -> entry -> narrowed end
  const pos = new Float32Array([-s, 0, behind, s, 0, behind, -s, 0, 0, s, 0, 0, -t, 0, -L, t, 0, -L]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1, 0, 2, 1, 2]), 2));
  g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4]);
  g.computeBoundingSphere();
  return g;
}

function buildSurroundings(e: Config['ending']) {
  const b = emptyBuild();
  const rng = mulberry32(e.seed);
  if (e.distantStructures) {
    distantSpan(b, -170, -330, 0.35, 520, 22, 14);
    distantSpan(b, 210, -260, -0.2, 480, 16, 12);
    distantSpan(b, 0, -520, Math.PI / 2, 700, 26, 14);
  }
  const cz = e.cubePosition[2];
  for (let i = 0; i < (e.grass ? 260 : 0); i++) {
    const x = randRange(rng, -90, 90);
    const z = randRange(rng, cz - 90, 40);
    if (Math.abs(x) < e.approachStartWidth / 2 + 1 && z > -e.approachLength) continue;
    if (Math.hypot(x - e.cubePosition[0], z - cz) < Math.max(e.slabSize[0], e.slabSize[2]) * 1.2) continue;
    const h = randRange(rng, 0.2, 0.7);
    b.parts.push({ p: [x, h / 2 - 0.04, z], s: [randRange(rng, 0.3, 1.2), h, randRange(rng, 0.3, 1.2)], ry: rng() * 3, mat: 'field', asset: 'grass' });
  }
  return b;
}

export function DestinationScene() {
  const e = useStore((s) => s.config.ending);
  const geo = useMemo(() => approachGeometry(e), [e]);
  const surroundings = useMemo(() => buildSurroundings(e), [e]);
  const mats = getMaterials();
  // the slab: a tall, thin block of weathered, board-formed concrete standing on the ground,
  // turned a little so its side reads
  const [sw, sh, sd] = e.slabSize;
  const cube = (
    <mesh geometry={GEO.box} material={mats.cube} position={[0, sh / 2, 0]} scale={[sw, sh, sd]} castShadow receiveShadow dispose={null} />
  );
  // `destinationSet` replaces field, approach road and surroundings (origin = car entry, -Z toward the cube).
  const set = (
    <>
      <mesh geometry={GEO.plane} material={mats.field} scale={[1600, 1, 1600]} position={[0, -0.04, -200]} receiveShadow dispose={null} />
      <mesh geometry={geo} material={mats.asphalt} receiveShadow />
      <PartsRenderer parts={surroundings.parts} />
    </>
  );
  return (
    <group name="destination">
      <AssetSlot id="destinationSet" fallback={set} />
      <group position={e.cubePosition} rotation={[0, (e.slabYawDeg * Math.PI) / 180, 0]}>
        <AssetSlot id="concreteCube" fallback={cube} />
      </group>
      <Showcase />
    </group>
  );
}
