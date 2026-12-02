import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type * as THREE from 'three';
import { GEO, getMaterials } from '../rendering/materials';
import { runtime } from '../simulation/runtime';
import { useStore } from '../state/store';
import { ambienceAt, type Ambience } from './ambience';
import { DestinationScene } from './destination/DestinationScene';
import { SegmentView } from './SegmentView';

const amb: Ambience = { terrainDrop: 0, fogMultiplier: 1 };
export const currentAmbience = amb;

/** Large grass plane that follows the car (snapped so textures never swim). */
function Terrain() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const m = ref.current;
    if (!m) return;
    ambienceAt(runtime.controller, useStore.getState().config, amb);
    const v = runtime.view;
    m.position.set(Math.round(v.x / 50) * 50, -0.08 - amb.terrainDrop, Math.round(v.z / 50) * 50);
  });
  return <mesh ref={ref} geometry={GEO.plane} material={getMaterials().grass} scale={[4000, 1, 4000]} receiveShadow dispose={null} />;
}

/** Streams the active route chunks, or the single canonical destination after handoff. */
export function WorldRoot() {
  const worldMode = useStore((s) => s.worldMode);
  const nodes = useStore((s) => s.activeNodes);
  if (worldMode === 'destination') return <DestinationScene />;
  return (
    <group name="road-world">
      <Terrain />
      {nodes.map((n) => (
        <SegmentView key={n.id} node={n} />
      ))}
    </group>
  );
}
