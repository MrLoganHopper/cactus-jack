// Studio-only diagnostics drawn in the scene: lane paths, sockets, world axes, light helpers.
// Hidden during clean screenshot capture.
import { Line, OrbitControls, PerspectiveCamera } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { localToWorld } from '../simulation/math';
import { makeSample } from '../simulation/paths';
import { runtime } from '../simulation/runtime';
import { exitSocketLocal, geometryFromConfig, localPath, type Exit } from '../simulation/segments';
import { useStore } from '../state/store';
import type { RouteNode } from '../simulation/planner';

function nodePaths(nodes: RouteNode[], cfg = useStore.getState().config) {
  const g = geometryFromConfig(cfg);
  const out: { points: [number, number, number][]; color: string }[] = [];
  const s = makeSample();
  const tmp = { x: 0, z: 0 };
  for (const n of nodes) {
    const exits: Exit[] = n.module === 'junction' ? (n.exit ? [n.exit] : ['left', 'straight', 'right']) : ['straight'];
    for (const e of exits) {
      const p = localPath(n.module, e, g);
      const pts: [number, number, number][] = [];
      for (let d = 0; d <= p.length; d += Math.min(2, p.length / 4)) {
        p.sample(d, s);
        localToWorld(n.pose, s.x, s.z, tmp);
        pts.push([tmp.x, 0.08, tmp.z]);
      }
      out.push({ points: pts, color: n.candidate ? '#6f6f6f' : n.module === 'junction' ? '#ffcc33' : '#33ddff' });
    }
  }
  return out;
}

function Sockets({ nodes }: { nodes: RouteNode[] }) {
  const g = geometryFromConfig(useStore.getState().config);
  return (
    <>
      {nodes.map((n) => {
        const exits: Exit[] = n.module === 'junction' ? ['left', 'straight', 'right'] : ['straight'];
        return (
          <group key={n.id}>
            <axesHelper args={[3]} position={[n.pose.x, 0.1, n.pose.z]} rotation={[0, n.pose.yaw, 0]} />
            {exits.map((e) => {
              const loc = exitSocketLocal(n.module, e, g);
              const w = localToWorld(n.pose, loc.x, loc.z, { x: 0, z: 0 });
              return <axesHelper key={e} args={[2]} position={[w.x, 0.15, w.z]} rotation={[0, n.pose.yaw + loc.yaw, 0]} />;
            })}
          </group>
        );
      })}
    </>
  );
}

function LightHelpers() {
  const scene = useThree((s) => s.scene);
  const helpers = useMemo(() => {
    const hs: THREE.SpotLightHelper[] = [];
    scene.traverse((o) => {
      if ((o as THREE.SpotLight).isSpotLight) hs.push(new THREE.SpotLightHelper(o as THREE.SpotLight, '#ffaa33'));
    });
    return hs;
  }, [scene]);
  useEffect(() => {
    helpers.forEach((h) => scene.add(h));
    return () => helpers.forEach((h) => (scene.remove(h), h.dispose()));
  }, [helpers, scene]);
  useFrame(() => helpers.forEach((h) => h.update()));
  return null;
}

export function DebugHelpers() {
  const st = useStore((s) => s.studio);
  const nodes = useStore((s) => s.activeNodes);
  const worldMode = useStore((s) => s.worldMode);
  const paths = useMemo(() => (st.showPaths && worldMode === 'road' ? nodePaths(nodes) : []), [st.showPaths, nodes, worldMode]);
  if (st.cleanCapture) return null;
  return (
    <group name="studio-debug">
      {paths.map((p, i) => (
        <Line key={i} points={p.points} color={p.color} lineWidth={2} />
      ))}
      {st.showSockets && worldMode === 'road' && <Sockets nodes={nodes} />}
      {st.showAxes && <axesHelper args={[20]} />}
      {st.showLightHelpers && <LightHelpers />}
    </group>
  );
}

/** Orbit camera that never touches the driving pose. Starts above and behind the car. */
export function FreeCamera() {
  const v = runtime.view;
  const start = useMemo<[number, number, number]>(() => [v.x + 18, 14, v.z + 24], []); // eslint-disable-line react-hooks/exhaustive-deps
  const target = useMemo<[number, number, number]>(() => [v.x, 1, v.z - 10], []); // eslint-disable-line react-hooks/exhaustive-deps
  const far = useStore((s) => s.config.camera.far);
  return (
    <>
      <PerspectiveCamera makeDefault position={start} fov={55} near={0.1} far={far * 2} />
      <OrbitControls target={target} makeDefault />
    </>
  );
}
