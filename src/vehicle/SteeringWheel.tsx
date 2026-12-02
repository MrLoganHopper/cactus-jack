import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AssetSlot } from '../assets/AssetRegistry';
import { getMaterials } from '../rendering/materials';
import { GLOSS_BLACK, WHEEL_LEATHER, WHEEL_METAL, makeMatcap } from '../rendering/matcap';
import { runtime } from '../simulation/runtime';
import { useStore } from '../state/store';

/**
 * The wheel sits at `cabin.wheelPosition` (relative to camera.eye) and spins about its
 * column axis (local Z of the WHEEL_PIVOT group). A GLB wheel (`steeringWheel` asset)
 * should face +Z (toward the driver), centered on its axle, in meters.
 *
 * Procedural wheel: a deep-dish three-spoke sports wheel. Thick leather rim (oval section,
 * fine grain), flat metal spokes with a long slot, leather sleeves where the side spokes meet
 * the rim, a hub with a glossy horn button. All studio-lit (matcap), so passing lights never
 * change its shade.
 */

/** Fine leather grain as a tiling bump texture (no DOM needed). */
function grainTexture() {
  const N = 128;
  const d = new Uint8Array(N * N * 4);
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const base = new Float32Array(N * N).map(() => rnd());
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      // a little blur so it reads as pebbled grain, not pixel noise
      let v = 0;
      for (const [di, dj, w] of [[0, 0, 0.4], [1, 0, 0.15], [-1, 0, 0.15], [0, 1, 0.15], [0, -1, 0.15]] as const) {
        v += base[((j + dj + N) % N) * N + ((i + di + N) % N)] * w;
      }
      const o = (j * N + i) * 4;
      d[o] = d[o + 1] = d[o + 2] = Math.round(v * 255);
      d[o + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

let wheelMats: { leather: THREE.MeshMatcapMaterial; metal: THREE.MeshMatcapMaterial; gloss: THREE.MeshMatcapMaterial; dark: THREE.MeshMatcapMaterial } | null = null;
function getWheelMaterials() {
  if (wheelMats) return wheelMats;
  const grain = grainTexture();
  grain.repeat.set(90, 6);
  wheelMats = {
    // nearly black everywhere; only the top of the rim catches a little of the windshield light
    leather: new THREE.MeshMatcapMaterial({ matcap: makeMatcap(WHEEL_LEATHER), bumpMap: grain, bumpScale: 0.4 }),
    metal: new THREE.MeshMatcapMaterial({ matcap: makeMatcap(WHEEL_METAL) }),
    gloss: new THREE.MeshMatcapMaterial({ matcap: makeMatcap({ ...GLOSS_BLACK, spec: 0.25 }) }),
    dark: new THREE.MeshMatcapMaterial({ matcap: makeMatcap({ ...WHEEL_LEATHER, diffuse: 0.06, spec: 0.02 }) }),
  };
  return wheelMats;
}

/** Flat spoke plate in its own frame: x runs from the hub (r0) to the rim (r1), with a long slot. */
function spokeGeometry(r0: number, r1: number, w0: number, w1: number, slotFrom: number) {
  const sh = new THREE.Shape();
  sh.moveTo(r0, -w0 / 2);
  sh.lineTo(r1, -w1 / 2);
  sh.quadraticCurveTo(r1 + w1 * 0.25, 0, r1, w1 / 2);
  sh.lineTo(r0, w0 / 2);
  sh.lineTo(r0, -w0 / 2);
  const sw = 0.0032;
  const a = r0 + (r1 - r0) * slotFrom,
    b = r1 - 0.016;
  const slot = new THREE.Path();
  slot.moveTo(a, -sw);
  slot.lineTo(b, -sw);
  slot.absarc(b, 0, sw, -Math.PI / 2, Math.PI / 2, false);
  slot.lineTo(a, sw);
  slot.absarc(a, 0, sw, Math.PI / 2, (3 * Math.PI) / 2, false);
  sh.holes.push(slot);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.0045, bevelEnabled: true, bevelSize: 0.0012, bevelThickness: 0.0012, bevelSegments: 2, curveSegments: 12 });
  g.translate(0, 0, -0.00225);
  return g;
}

function ProceduralWheel({ radius: R, thickness: T }: { radius: number; thickness: number }) {
  const M = getWheelMaterials();
  const dish = R * 0.2; // hub sits this far behind the rim plane
  const geo = useMemo(() => {
    const r0 = R * 0.17,
      r1 = R - T * 0.55;
    return {
      rim: new THREE.TorusGeometry(R, T, 32, 180),
      sleeve: new THREE.CylinderGeometry(T * 1.13, T * 1.13, R * 0.2, 32, 1),
      sideSpoke: spokeGeometry(r0, r1, R * 0.3, R * 0.17, 0.5),
      bottomSpoke: spokeGeometry(r0, r1, R * 0.26, R * 0.15, 0.3),
      hub: new THREE.CylinderGeometry(R * 0.24, R * 0.26, R * 0.12, 48, 1),
      button: new THREE.SphereGeometry(R * 0.17, 40, 20),
      bezel: new THREE.TorusGeometry(R * 0.175, R * 0.012, 12, 64),
      boss: new THREE.CylinderGeometry(R * 0.16, R * 0.2, R * 0.3, 32, 1),
      incl: Math.atan2(dish, r1 - r0),
    };
  }, [R, T, dish]);
  useEffect(() => () => Object.values(geo).forEach((g) => typeof g === 'object' && g.dispose()), [geo]);
  // side spokes sit a little below horizontal, the third points straight down
  const spokes: [number, THREE.BufferGeometry][] = [
    [Math.PI + 0.14, geo.sideSpoke],
    [-0.14, geo.sideSpoke],
    [-Math.PI / 2, geo.bottomSpoke],
  ];
  return (
    <group>
      {/* oval-section leather rim */}
      <mesh geometry={geo.rim} material={M.leather} scale={[1, 1, 1.18]} />
      {/* leather sleeves where the side spokes meet the rim */}
      {[Math.PI + 0.14, -0.14].map((a) => (
        <mesh key={a} geometry={geo.sleeve} material={M.dark} position={[Math.cos(a) * R, Math.sin(a) * R, 0]} rotation={[0, 0, a]} scale={[1, 1, 1.16]} />
      ))}
      {spokes.map(([a, g]) => (
        <group key={a} rotation={[0, 0, a]} position={[0, 0, -dish]}>
          <mesh geometry={g} material={M.metal} rotation={[0, -geo.incl, 0]} />
        </group>
      ))}
      {/* hub, bezel and horn button */}
      <group position={[0, 0, -dish]}>
        <mesh geometry={geo.hub} material={M.dark} rotation={[Math.PI / 2, 0, 0]} />
        <mesh geometry={geo.bezel} material={M.metal} position={[0, 0, R * 0.065]} />
        <mesh geometry={geo.button} material={M.gloss} position={[0, 0, R * 0.06]} scale={[1, 1, 0.35]} />
        <mesh geometry={geo.boss} material={M.dark} rotation={[Math.PI / 2, 0, 0]} position={[0, 0, -R * 0.2]} />
      </group>
    </group>
  );
}

export function SteeringWheel() {
  const c = useStore((s) => s.config.cabin);
  const spin = useRef<THREE.Group>(null);
  useFrame(() => {
    if (spin.current) spin.current.rotation.z = runtime.view.wheel;
  });
  const columnMat = getMaterials().cabinDark;
  return (
    <group name="WHEEL_PIVOT" position={c.wheelPosition} rotation={[(c.wheelTiltDeg * Math.PI) / 180, 0, 0]}>
      <mesh material={columnMat} position={[0, 0, -0.08]} scale={[0.045, 0.045, 0.14]}>
        <boxGeometry />
      </mesh>
      <group ref={spin}>
        <AssetSlot id="steeringWheel" fallback={<ProceduralWheel radius={c.wheelRadius} thickness={c.wheelThickness} />} />
      </group>
    </group>
  );
}
