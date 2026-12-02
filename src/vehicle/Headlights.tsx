import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import type { HeadlightConfig } from '../config/types';
import { useStore } from '../state/store';
import { useGpu } from '../rendering/gpuSafety';
import { endingView } from '../world/destination/endingView';
import { level } from './ignition';

function Headlight({ cfg, master, shadowsOn, mapSize }: { cfg: HeadlightConfig; master: number; shadowsOn: boolean; mapSize: number }) {
  const light = useRef<THREE.SpotLight>(null);
  const target = useRef<THREE.Object3D>(null);
  useLayoutEffect(() => {
    if (light.current && target.current) light.current.target = target.current;
  }, []);
  const cast = cfg.castShadow && shadowsOn;
  // off until the engine starts (they flicker on), and fade out as we leave the car at the ending
  const base = cfg.enabled ? cfg.intensity * master : 0;
  useFrame(() => {
    if (light.current) light.current.intensity = base * (1 - endingView.p) * level('head');
  });
  useLayoutEffect(() => {
    const l = light.current;
    if (!l) return;
    l.shadow.mapSize.set(mapSize, mapSize);
    l.shadow.bias = cfg.shadowBias;
    l.shadow.normalBias = cfg.shadowNormalBias;
    l.shadow.camera.near = 0.5;
    l.shadow.camera.far = Math.max(20, cfg.distance || 150);
    l.shadow.map?.dispose();
    l.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    l.shadow.camera.updateProjectionMatrix();
  }, [mapSize, cfg.shadowBias, cfg.shadowNormalBias, cfg.distance]);
  return (
    <>
      <spotLight
        ref={light}
        position={cfg.position}
        color={cfg.color}
        intensity={cfg.enabled ? cfg.intensity * master : 0}
        angle={cfg.angle}
        penumbra={cfg.penumbra}
        distance={cfg.distance}
        decay={cfg.decay}
        castShadow={cast}
      />
      <object3D ref={target} position={cfg.target} />
    </>
  );
}

/** Two headlights attached to the vehicle root (not the shaking camera). */
export function Headlights() {
  const l = useStore((s) => s.config.lighting);
  const q = useStore((s) => s.config.quality);
  const caps = useGpu((s) => s.caps);
  const dest = useStore((s) => s.worldMode === 'destination');
  const endScale = useStore((s) => s.config.ending.headlightScale);
  const master = l.headlightMaster * (dest ? endScale : 1);
  return (
    <group name="headlights">
      <Headlight cfg={l.headlightLeft} master={master} shadowsOn={q.shadows && caps.shadows} mapSize={Math.min(q.shadowMapSize, caps.shadowMapSize)} />
      <Headlight cfg={l.headlightRight} master={master} shadowsOn={q.shadows && caps.shadows} mapSize={Math.min(q.shadowMapSize, caps.shadowMapSize)} />
    </group>
  );
}
