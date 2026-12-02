// Global fill lighting, background and exponential fog. In destination mode the fixed
// ending palette is used so every route ends under identical light.
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import { currentAmbience } from '../world/WorldRoot';
import { ENV_RESPONSE, getMaterials, updateMaterials, type MaterialKey } from './materials';

export function Atmosphere() {
  const scene = useThree((s) => s.scene);
  const a = useStore((s) => s.config.atmosphere);
  const l = useStore((s) => s.config.lighting);
  const e = useStore((s) => s.config.ending);
  const dest = useStore((s) => s.worldMode === 'destination');
  const fog = useMemo(() => new THREE.FogExp2('#000000', 0.01), []);
  const bg = useMemo(() => new THREE.Color(), []);
  const hemi = useRef<THREE.HemisphereLight>(null);

  useEffect(() => {
    scene.fog = fog;
    scene.background = bg;
    return () => {
      scene.fog = null;
      scene.background = null;
    };
  }, [scene, fog, bg]);

  useEffect(() => {
    // with the atmosphere pass the sky is simply "infinitely far fog"
    bg.set(a.volumetric ? (dest ? e.fogColor : a.fogColor) : dest ? e.background : a.background);
    fog.color.set(dest ? e.fogColor : a.fogColor);
  }, [dest, a.background, a.fogColor, a.volumetric, e.background, e.fogColor, bg, fog]);

  const post = useStore((s) => s.config.post.enabled);
  useFrame(() => {
    // the depth-based atmosphere pass replaces scene fog (kept at 0 so shaders never recompile)
    const volumetric = post && a.volumetric;
    fog.density = volumetric ? 0 : dest ? e.fogDensity : a.fogDensity * currentAmbience.fogMultiplier;
  });

  return (
    <>
      <hemisphereLight
        ref={hemi}
        color={dest ? e.hemiSky : l.hemiSky}
        groundColor={dest ? e.hemiGround : l.hemiGround}
        intensity={dest ? e.hemiIntensity : l.hemiIntensity}
      />
      <directionalLight
        position={dest ? e.moonPosition : l.dirPosition}
        color={dest ? e.moonColor : l.dirColor}
        intensity={dest ? e.moonIntensity : l.dirIntensity}
      />
    </>
  );
}

/**
 * Sky light from the fog: a soft gradient environment (bright haze above, dark ground below)
 * prefiltered with PMREM. Wet asphalt and puddles reflect it, everything else gets a gentle fill.
 */
export function FogEnvironment() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const a = useStore((s) => s.config.atmosphere);
  const e = useStore((s) => s.config.ending);
  const dest = useStore((s) => s.worldMode === 'destination');
  const fogHex = dest ? e.fogColor : a.fogColor;
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const env = new THREE.Scene();
    const fogc = new THREE.Color(fogHex);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: fogc.clone().multiplyScalar(1.25) },
        uMid: { value: fogc.clone() },
        uLow: { value: fogc.clone().multiplyScalar(0.12) },
      },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader:
        'uniform vec3 uTop, uMid, uLow; varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 c = h > 0.0 ? mix(uMid, uTop, pow(h, 0.7)) : mix(uMid, uLow, pow(-h, 0.35)); gl_FragColor = vec4(c, 1.0); }',
    });
    const geo = new THREE.SphereGeometry(10, 32, 16);
    env.add(new THREE.Mesh(geo, mat));
    const rt = pm.fromScene(env, 0.03);
    // imported GLB materials use the scene environment; the shared library gets the map
    // directly so each surface can respond differently (three ignores per-material
    // intensity when the map only comes from scene.environment)
    scene.environment = rt.texture;
    const lib = getMaterials();
    for (const k of Object.keys(ENV_RESPONSE) as MaterialKey[]) {
      const m = lib[k] as THREE.MeshStandardMaterial;
      if (m.envMap !== rt.texture) {
        m.envMap = rt.texture;
        m.needsUpdate = true;
      }
    }
    return () => {
      if (scene.environment === rt.texture) scene.environment = null;
      rt.dispose();
      pm.dispose();
      geo.dispose();
      mat.dispose();
    };
  }, [gl, scene, fogHex]);
  useEffect(() => {
    scene.environmentIntensity = a.envIntensity;
    const lib = getMaterials();
    for (const [k, f] of Object.entries(ENV_RESPONSE)) (lib[k as MaterialKey] as THREE.MeshStandardMaterial).envMapIntensity = (f ?? 1) * a.envIntensity;
  }, [scene, a.envIntensity]);
  return null;
}

/** Keeps the shared material library in sync with config (in-place updates). */
export function MaterialsSync() {
  const materials = useStore((s) => s.config.materials);
  const world = useStore((s) => s.config.world);
  const lighting = useStore((s) => s.config.lighting);
  const ending = useStore((s) => s.config.ending);
  useEffect(() => {
    updateMaterials(useStore.getState().config, (m) => useStore.getState().warn(m));
  }, [materials, world, lighting, ending]);
  return null;
}
