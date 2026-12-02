// Asset registry: stable IDs -> optional local GLB URL + transform/material overrides,
// with a procedural fallback that is always ready. Missing or broken assets log a warning
// (visible in Studio) and keep the fallback; the driving scene never blanks.
//
// Loading notes:
// - GLBs are cached by URL (drei/useGLTF); every placement clones the scene graph but
//   shares geometry, materials and textures. Nothing shared is disposed by a chunk.
// - Draco-compressed GLBs decode offline with the decoder copied to /public/draco/gltf.
// - Lights exported from Blender (KHR_lights_punctual) are removed on load so the light
//   count never changes mid-drive; their positions become practical-lamp markers instead.
//   Empties named LAMP* do the same thing explicitly.

import { useGLTF } from '@react-three/drei';
import { Component, Suspense, useMemo, type ReactNode } from 'react';
import * as THREE from 'three';
import type { AssetId, AssetSpec } from '../config/types';
import { getMaterials, type MaterialKey } from '../rendering/materials';
import { useStore } from '../state/store';

export const DRACO_PATH = '/draco/gltf/';

/** Effective URL: a session upload (object URL) wins over the manifest URL. */
export function useAssetSpec(id: AssetId): AssetSpec & { effectiveUrl: string } {
  const spec = useStore((s) => s.config.assets[id]);
  const session = useStore((s) => s.sessionAssetUrls[id]);
  return useMemo(() => ({ ...spec, effectiveUrl: session || spec.url }), [spec, session]);
}

/** Pick one URL from a comma-separated list (variants), stable per seed. */
export function pickVariant(urlList: string, seed: number): string {
  const urls = urlList
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  return urls.length ? urls[Math.abs(seed) % urls.length] : '';
}

export class AssetErrorBoundary extends Component<{ id: string; url: string; fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    useStore.getState().warn(`Asset "${this.props.id}" failed to load from ${this.props.url}: ${(err as Error)?.message ?? err}. Using procedural fallback.`);
  }
  componentDidUpdate(prev: { url: string }) {
    if (prev.url !== this.props.url && this.state.failed) this.setState({ failed: false });
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export interface ClonedAsset {
  root: THREE.Object3D;
  /** Lamp positions in the clone's local space (before the spec transform). */
  lamps: THREE.Vector3[];
}

/** Clone a cached GLB, apply overrides, strip punctual lights and collect lamp markers. */
export function cloneAsset(scene: THREE.Object3D, spec: AssetSpec): ClonedAsset {
  const root = scene.clone(true);
  const mats = getMaterials();
  const lamps: THREE.Vector3[] = [];
  const lights: THREE.Object3D[] = [];
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  root.traverse((o) => {
    if ((o as THREE.Light).isLight) {
      lights.push(o);
      lamps.push(new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv));
      return;
    }
    if (/^LAMP/i.test(o.name)) lamps.push(new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv));
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = spec.castShadow;
    mesh.receiveShadow = spec.receiveShadow;
    const override = spec.materialOverrides[mesh.name];
    if (override && override in mats) mesh.material = mats[override as MaterialKey];
  });
  for (const l of lights) l.removeFromParent();
  return { root, lamps };
}

export function useGltf(url: string) {
  return useGLTF(url, DRACO_PATH, true);
}

/** Find a named marker node's position relative to the GLB root. */
export function findMarker(root: THREE.Object3D, name: string): THREE.Vector3 | null {
  const n = root.getObjectByName(name);
  if (!n) return null;
  root.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  n.getWorldPosition(v);
  return root.worldToLocal(v);
}

function AssetModel({ id, url, spec, validate }: { id: AssetId; url: string; spec: AssetSpec; validate?: (root: THREE.Object3D) => string[] }) {
  const gltf = useGltf(url);
  const { root } = useMemo(() => cloneAsset(gltf.scene, spec), [gltf, spec]);
  useMemo(() => {
    for (const msg of validate?.(root) ?? []) useStore.getState().warn(`Asset "${id}": ${msg}`);
  }, [root, id, validate]);
  return <primitive object={root} position={spec.position} rotation={spec.rotation} scale={spec.scale} dispose={null} />;
}

/** Renders the GLB for `id` when the manifest has a URL, else the procedural fallback. */
export function AssetSlot({ id, fallback, validate }: { id: AssetId; fallback: ReactNode; validate?: (root: THREE.Object3D) => string[] }) {
  const spec = useAssetSpec(id);
  const url = pickVariant(spec.effectiveUrl, 0);
  if (!url) return <>{fallback}</>;
  return (
    <AssetErrorBoundary id={id} url={url} fallback={fallback}>
      <Suspense fallback={fallback}>
        <AssetModel id={id} url={url} spec={spec} validate={validate} />
      </Suspense>
    </AssetErrorBoundary>
  );
}

export interface Placement {
  /** Anchor (base-center) in the parent space. */
  position: [number, number, number];
  rotationY: number;
  /** Placeholder box size above the anchor (w, h, d), used by fit modes. */
  size?: [number, number, number];
}

function AssetPlacements({ id, url, spec, placements, validate }: { id: AssetId; url: string; spec: AssetSpec; placements: Placement[]; validate?: (root: THREE.Object3D) => string[] }) {
  const gltf = useGltf(url);
  useMemo(() => {
    for (const msg of validate?.(gltf.scene) ?? []) useStore.getState().warn(`Asset "${id}": ${msg}`);
  }, [gltf, id, validate]);
  const clones = useMemo(() => placements.map(() => cloneAsset(gltf.scene, spec).root), [gltf, placements, spec]);
  // Authored bounds, used to re-base the model (base-center) and to fit it to placeholder boxes.
  const bounds = useMemo(() => new THREE.Box3().setFromObject(gltf.scene), [gltf]);
  const fitted = spec.fit !== 'none';
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  return (
    <>
      {clones.map((obj, i) => {
        const pl = placements[i];
        let scale: THREE.Vector3Tuple = [1, 1, 1];
        if (fitted && pl.size) {
          const sy = pl.size[1] / Math.max(size.y, 1e-4);
          scale = spec.fit === 'box' ? [pl.size[0] / Math.max(size.x, 1e-4), sy, pl.size[2] / Math.max(size.z, 1e-4)] : [1, sy, 1];
        }
        return (
          <group key={i} position={pl.position} rotation={[0, pl.rotationY, 0]}>
            <group scale={scale}>
              <group position={fitted ? [-center.x, -bounds.min.y, -center.z] : [0, 0, 0]}>
                <primitive object={obj} position={spec.position} rotation={spec.rotation} scale={spec.scale} dispose={null} />
              </group>
            </group>
          </group>
        );
      })}
    </>
  );
}

/** GLB replacement for repeated props. Placements are base-center positions in the parent space. */
export function AssetInstances({ id, placements, fallback, validate }: { id: AssetId; placements: Placement[]; fallback: ReactNode; validate?: (root: THREE.Object3D) => string[] }) {
  const spec = useAssetSpec(id);
  const url = pickVariant(spec.effectiveUrl, 0);
  if (!url) return <>{fallback}</>;
  return (
    <AssetErrorBoundary id={id} url={url} fallback={fallback}>
      <Suspense fallback={fallback}>
        <AssetPlacements id={id} url={url} spec={spec} placements={placements} validate={validate} />
      </Suspense>
    </AssetErrorBoundary>
  );
}
