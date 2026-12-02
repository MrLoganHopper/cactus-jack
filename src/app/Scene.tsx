import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { Atmosphere, FogEnvironment, MaterialsSync } from '../rendering/Atmosphere';
import { Effects } from '../rendering/Effects';
import { RenderDriver } from '../rendering/RenderDriver';
import { ShaderWarmup } from '../rendering/ShaderWarmup';
import { DebugHelpers, FreeCamera } from '../studio/DebugHelpers';
import { useStore } from '../state/store';
import { AdaptiveResolution } from '../rendering/AdaptiveResolution';
import { handleContextLost, useGpu } from '../rendering/gpuSafety';
import { CarRig } from '../vehicle/CarRig';
import { PracticalLights } from '../world/PracticalLights';
import { WorldRoot } from '../world/WorldRoot';

/** Context loss + shadow settings live with the renderer. */
function RendererGuards() {
  const gl = useThree((s) => s.gl);
  const shadowsCfg = useStore((s) => s.config.quality.shadows);
  const shadowsCap = useGpu((s) => s.caps.shadows);
  const shadows = shadowsCfg && shadowsCap;
  useEffect(() => {
    gl.shadowMap.enabled = shadows;
    gl.shadowMap.needsUpdate = true;
  }, [gl, shadows]);
  useEffect(() => {
    const el = gl.domElement;
    const lost = (e: Event) => {
      e.preventDefault();
      handleContextLost();
    };
    el.addEventListener('webglcontextlost', lost);
    return () => el.removeEventListener('webglcontextlost', lost);
  }, [gl]);
  return null;
}

/** One scene graph shared by Experience and Studio. */
export function Scene() {
  const mode = useStore((s) => s.mode);
  const freeCamera = useStore((s) => s.studio.freeCamera);
  return (
    <>
      <RendererGuards />
      <AdaptiveResolution />
      <MaterialsSync />
      <Atmosphere />
      <FogEnvironment />
      <PracticalLights />
      <WorldRoot />
      <CarRig />
      {mode === 'studio' && <DebugHelpers />}
      {mode === 'studio' && freeCamera && <FreeCamera />}
      <Effects />
      <RenderDriver />
      <ShaderWarmup />
    </>
  );
}
