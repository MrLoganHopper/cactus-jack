// Shared post pipeline for Experience and Studio:
//   scene (HDR half-float) -> bloom -> [exposure + tone map + grade] -> vignette -> grain -> sRGB encode
// Exactly one tone-mapping stage: GradeEffect when post is on (composer forces renderer
// tone mapping off), the renderer's own tone mapping when post is off.
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { ToneMapMode } from '../config/types';
import { runtime } from '../simulation/runtime';
import { useStore } from '../state/store';
import { level } from '../vehicle/ignition';
import { AtmosphereEffect, MAX_GLOW_LAMPS } from './AtmosphereEffect';
import { GradeEffect } from './GradeEffect';
import { useGpu } from './gpuSafety';
import { glowLamps } from '../world/PracticalLights';
import { currentAmbience } from '../world/WorldRoot';
import { GrainEffect } from './GrainEffect';

const RENDERER_TONEMAP: Record<ToneMapMode, THREE.ToneMapping> = {
  aces: THREE.ACESFilmicToneMapping,
  agx: THREE.AgXToneMapping,
  neutral: THREE.NeutralToneMapping,
  reinhard: THREE.ReinhardToneMapping,
  linear: THREE.LinearToneMapping,
};

export function Effects() {
  const post = useStore((s) => s.config.post);
  const quality = useStore((s) => s.config.quality);
  const caps = useGpu((s) => s.caps);
  const atmosphere = useStore((s) => s.config.atmosphere);
  const gl = useThree((s) => s.gl);
  const grade = useMemo(() => new GradeEffect(), []);
  const grain = useMemo(() => new GrainEffect(), []);
  const atmo = useMemo(() => new AtmosphereEffect(), []);
  const tmp = useMemo(() => ({ v: new THREE.Vector3(), c: new THREE.Color() }), []);

  // Post off: the renderer does the (single) display transform.
  useEffect(() => {
    if (!post.enabled) {
      gl.toneMapping = RENDERER_TONEMAP[post.toneMapping];
      gl.toneMappingExposure = post.exposure;
    }
  }, [gl, post.enabled, post.toneMapping, post.exposure]);

  useFrame((state) => {
    const s = useStore.getState();
    {
      // atmosphere uniforms (camera, fog, headlights, lamp halos)
      const a = s.config.atmosphere;
      const e = s.config.ending;
      const dest = s.worldMode === 'destination';
      const u = atmo.uniforms;
      const cam = state.camera;
      cam.updateMatrixWorld();
      cam.getWorldPosition(u.get('uCamPos')!.value as THREE.Vector3);
      (u.get('uCamRot')!.value as THREE.Matrix3).setFromMatrix4(cam.matrixWorld);
      (u.get('uProjInv')!.value as THREE.Matrix4).copy(cam.projectionMatrixInverse);
      (u.get('uFogColor')!.value as THREE.Color).set(dest ? e.fogColor : a.fogColor);
      u.get('uDensity')!.value = (dest ? e.fogDensity : a.fogDensity) * (dest ? 1 : currentAmbience.fogMultiplier);
      u.get('uHeightDensity')!.value = a.heightFog;
      u.get('uHeightFalloff')!.value = a.heightFalloff;
      u.get('uGroundY')!.value = -0.08 - currentAmbience.terrainDrop;
      const yaw = runtime.view.yaw;
      (u.get('uCarFwd')!.value as THREE.Vector3).set(-Math.sin(yaw), -0.04, -Math.cos(yaw)).normalize();
      const hl = s.config.lighting;
      const beamOn = (hl.headlightLeft.enabled || hl.headlightRight.enabled) ? hl.headlightMaster * (dest ? e.headlightScale : 1) * level('head') : 0;
      (u.get('uBeamColor')!.value as THREE.Color).set(hl.headlightLeft.color);
      u.get('uBeam')!.value = a.beamScatter * beamOn;
      u.get('uBeamRange')!.value = a.beamRange;
      (u.get('uLampColor')!.value as THREE.Color).set(hl.practicalColor);
      u.get('uLampGlow')!.value = a.lampGlow;
      u.get('uLampSize')!.value = a.lampGlowSize;
      (u.get('uLamps')!.value as Float32Array).set(glowLamps.data);
      u.get('uLampCount')!.value = dest ? 0 : Math.min(MAX_GLOW_LAMPS, glowLamps.count);
      void tmp;
    }
    const dest = s.worldMode === 'destination';
    const offset = dest ? s.config.ending.exposureOffset : 0;
    grade.apply(s.config.post, offset);
    if (!post.enabled) gl.toneMappingExposure = s.config.post.exposure * Math.pow(2, offset);
    const p = s.config.post;
    grain.set(p.grainAmount, p.grainSize, p.grainLuminanceResponse, p.grainSpeed);
    // the grain never stops (only an explicit Studio freeze holds it)
    grain.frozen = s.studio.freezeTime;
  });

  if (!post.enabled) return null;
  const graded = post.graded;
  const ms = quality.preset === 'low' ? 0 : Math.min(post.multisampling, caps.multisampling);
  return (
    <EffectComposer multisampling={ms} frameBufferType={THREE.HalfFloatType}>
      {atmosphere.volumetric ? <primitive object={atmo} dispose={null} /> : null}
      {graded && post.bloomEnabled && caps.bloom ? (
        <Bloom mipmapBlur intensity={post.bloomIntensity} luminanceThreshold={post.bloomThreshold} luminanceSmoothing={post.bloomSmoothing} />
      ) : null}
      <primitive object={grade} dispose={null} />
      {graded && post.vignetteEnabled ? <Vignette offset={post.vignetteOffset} darkness={post.vignetteDarkness} /> : null}
      {graded && post.grainEnabled ? <primitive object={grain} dispose={null} /> : null}
    </EffectComposer>
  );
}
