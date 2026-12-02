import { Suspense, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { AssetErrorBoundary, cloneAsset, findMarker, pickVariant, useAssetSpec, useGltf } from '../assets/AssetRegistry';
import type { AssetId, AssetSpec, Config, ModuleId } from '../config/types';
import { localToWorld } from '../simulation/math';
import { runtime } from '../simulation/runtime';
import type { RouteNode } from '../simulation/planner';
import { exitSocketLocal, geometryFromConfig, moduleLength } from '../simulation/segments';
import { useStore } from '../state/store';
import { registerLamps, unregisterLamps } from './lamps';
import { buildModule } from './modules';
import type { ModuleBuild } from './parts';
import { PartsRenderer } from './PartsRenderer';

/** Whole-module overrides: one Blender set replaces every placeholder in that module. */
export const MODULE_ASSET: Record<ModuleId, AssetId> = {
  open: 'moduleOpen',
  corridor: 'moduleCorridor',
  underpass: 'moduleUnderpass',
  elevated: 'moduleElevated',
  tunnel: 'moduleTunnel',
  desolate: 'moduleDesolate',
  junction: 'moduleJunction',
  connector: 'moduleConnector',
};

/** Validate GLB socket markers against runtime sockets (config stays authoritative). */
function socketValidator(node: RouteNode, cfg: Config) {
  const g = geometryFromConfig(cfg);
  return (root: THREE.Object3D) => {
    const msgs: string[] = [];
    const expect: [string, number, number][] = [['ENTRY', 0, 0]];
    if (node.module === 'junction') {
      for (const [name, e] of [
        ['EXIT_STRAIGHT', 'straight'],
        ['EXIT_LEFT', 'left'],
        ['EXIT_RIGHT', 'right'],
      ] as const) {
        const s = exitSocketLocal('junction', e, g);
        expect.push([name, s.x, s.z]);
      }
    } else expect.push(['EXIT_STRAIGHT', 0, -moduleLength(node.module, g)]);
    for (const [name, x, z] of expect) {
      const m = findMarker(root, name);
      if (!m) continue;
      const err = Math.hypot(m.x - x, m.z - z);
      if (err > 0.1) msgs.push(`marker ${name} is ${err.toFixed(2)} m from the runtime socket (${x}, 0, ${z}); sockets in config win, model not stretched`);
    }
    return msgs;
  };
}

/** Register segment-local lamp positions (world-space) for the practical light pool. */
function useLampRegistration(key: string, node: RouteNode, lamps: THREE.Vector3Tuple[] | THREE.Vector3[]) {
  useEffect(() => {
    const arr = new Float32Array(lamps.length * 3);
    const tmp = { x: 0, z: 0 };
    lamps.forEach((l, i) => {
      const [x, y, z] = Array.isArray(l) ? l : [l.x, l.y, l.z];
      localToWorld(node.pose, x, z, tmp);
      arr[i * 3] = tmp.x;
      arr[i * 3 + 1] = y;
      arr[i * 3 + 2] = tmp.z;
    });
    registerLamps(key, arr);
    return () => unregisterLamps(key);
  }, [key, node, lamps]);
}

function ProceduralModule({ node, build, validate }: { node: RouteNode; build: ModuleBuild; validate: (r: THREE.Object3D) => string[] }) {
  useLampRegistration(`${node.id}:proc`, node, build.lamps);
  return <PartsRenderer parts={build.parts} validate={validate} />;
}

function ModuleModel({ node, url, spec, validate, assetId }: { node: RouteNode; url: string; spec: AssetSpec; validate: (r: THREE.Object3D) => string[]; assetId: AssetId }) {
  const gltf = useGltf(url);
  const { root, lamps } = useMemo(() => cloneAsset(gltf.scene, spec), [gltf, spec]);
  useMemo(() => {
    for (const msg of validate(root)) useStore.getState().warn(`Asset "${assetId}" (${url}): ${msg}`);
  }, [root, validate, assetId, url]);
  // lamp markers are in clone space; apply the spec transform to get segment-local positions
  const local = useMemo(() => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...spec.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...spec.rotation)),
      new THREE.Vector3(...spec.scale),
    );
    return lamps.map((p) => p.clone().applyMatrix4(m));
  }, [lamps, spec]);
  useLampRegistration(`${node.id}:glb`, node, local);
  return <primitive object={root} position={spec.position} rotation={spec.rotation} scale={spec.scale} dispose={null} />;
}

/** One streamed chunk: a whole-module GLB if configured, else placeholder parts (with per-prop GLB swaps). */
export function SegmentView({ node }: { node: RouteNode }) {
  const world = useStore((s) => s.config.world);
  const cfg = useStore.getState().config;
  const assetId = MODULE_ASSET[node.module];
  const spec = useAssetSpec(assetId);
  const url = pickVariant(spec.effectiveUrl, node.seed);
  // Rebuild only when world settings change (live geometry tweaks in Studio).
  // Neighbors let structures continue across seams (or peel away before a junction).
  const src = runtime.controller.source;
  const prev = node.candidate ? 'junction' : src.getNode(node.index - 1)?.module;
  const next = node.candidate ? undefined : src.getNode(node.index + 1)?.module;
  const build = useMemo(() => buildModule(node, { ...cfg, world }, { prev, next }), [node, world, prev, next]); // eslint-disable-line react-hooks/exhaustive-deps
  const validate = useMemo(() => socketValidator(node, { ...cfg, world }), [node, world]); // eslint-disable-line react-hooks/exhaustive-deps

  const procedural = <ProceduralModule node={node} build={build} validate={validate} />;
  return (
    <group position={[node.pose.x, 0, node.pose.z]} rotation={[0, node.pose.yaw, 0]} name={`segment:${node.id}:${node.module}`}>
      {url ? (
        <AssetErrorBoundary id={assetId} url={url} fallback={procedural}>
          <Suspense fallback={procedural}>
            <ModuleModel node={node} url={url} spec={spec} validate={validate} assetId={assetId} />
          </Suspense>
        </AssetErrorBoundary>
      ) : (
        procedural
      )}
    </group>
  );
}
