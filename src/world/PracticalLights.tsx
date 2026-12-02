import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { runtime } from '../simulation/runtime';
import { forwardX, forwardZ } from '../simulation/math';
import { useStore } from '../state/store';
import { forEachLamp } from './lamps';
import { MAX_GLOW_LAMPS } from '../rendering/AtmosphereEffect';
import { useGpu } from '../rendering/gpuSafety';

/** Nearest lamps for fog halos: [x, y, z, weight] x MAX_GLOW_LAMPS, refreshed every frame. */
export const glowLamps = { data: new Float32Array(MAX_GLOW_LAMPS * 4), count: 0 };

const MAX_POOL = 12;

/**
 * Fixed pool of point lights assigned each frame to the lamps nearest a point slightly
 * ahead of the car. Lights near the rank cutoff fade to zero so reassignment never pops.
 */
export function PracticalLights() {
  const lighting = useStore((s) => s.config.lighting);
  const worldMode = useStore((s) => s.worldMode);
  const pool = useGpu((s) => s.caps.practicalPool);
  const refs = useRef<(THREE.PointLight | null)[]>([]);
  const scratch = useMemo(() => ({ d: new Float32Array(1024), x: new Float32Array(1024), y: new Float32Array(1024), z: new Float32Array(1024), idx: new Uint16Array(1024) }), []);
  const color = useMemo(() => new THREE.Color(lighting.practicalColor), [lighting.practicalColor]);

  useFrame(() => {
    const n = Math.min(MAX_POOL, lighting.practicalPoolSize, pool);
    const v = runtime.view;
    const ax = v.x + forwardX(v.yaw) * 18;
    const az = v.z + forwardZ(v.yaw) * 18;
    let count = 0;
    if (worldMode === 'road') {
      forEachLamp((x, y, z) => {
        if (count >= 1024) return;
        scratch.x[count] = x;
        scratch.y[count] = y;
        scratch.z[count] = z;
        scratch.d[count] = Math.hypot(x - ax, z - az);
        scratch.idx[count] = count;
        count++;
      });
    }
    const order = Array.from(scratch.idx.subarray(0, count)).sort((a, b) => scratch.d[a] - scratch.d[b]);
    const cutoff = count > n ? scratch.d[order[n]] : lighting.practicalDistance * 3;
    // halos: the 16 nearest lamps, fading out by rank and distance so swaps never pop
    const gN = Math.min(MAX_GLOW_LAMPS, count);
    const gCut = count > MAX_GLOW_LAMPS ? scratch.d[order[MAX_GLOW_LAMPS]] : 400;
    for (let i = 0; i < gN; i++) {
      const k = order[i];
      const w = Math.min(1, Math.max(0, (gCut - scratch.d[k]) / 25)) * Math.min(1, Math.max(0, (260 - scratch.d[k]) / 80));
      glowLamps.data.set([scratch.x[k], scratch.y[k], scratch.z[k], w], i * 4);
    }
    glowLamps.count = gN;
    for (let i = 0; i < MAX_POOL; i++) {
      const l = refs.current[i];
      if (!l) continue;
      if (i < n && i < count) {
        const k = order[i];
        l.position.set(scratch.x[k], scratch.y[k], scratch.z[k]);
        const fade = Math.min(1, Math.max(0, (cutoff - scratch.d[k]) / 10));
        l.intensity = lighting.practicalIntensity * fade;
      } else {
        l.intensity = 0;
      }
      l.color.copy(color);
      l.distance = lighting.practicalDistance;
      l.decay = lighting.practicalDecay;
    }
  });

  return (
    <>
      {Array.from({ length: Math.min(MAX_POOL, lighting.practicalPoolSize, pool) }, (_, i) => (
        <pointLight key={i} ref={(r) => void (refs.current[i] = r)} intensity={0} castShadow={false} />
      ))}
    </>
  );
}
