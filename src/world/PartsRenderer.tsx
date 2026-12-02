import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { AssetInstances, useAssetSpec, type Placement } from '../assets/AssetRegistry';
import type { AssetId } from '../config/types';
import { getMaterials, materialForShape, type MaterialKey } from '../rendering/materials';
import { SHAPES, type ShapeKey } from './shapes';
import { useStore } from '../state/store';
import type { BoxPart } from './parts';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

/** One InstancedMesh of unit boxes sharing a material. Disposes only its own instance buffers. */
function BoxInstances({ parts, mat, cast, receive, shape }: { parts: BoxPart[]; mat: MaterialKey; cast: boolean; receive: boolean; shape: ShapeKey }) {
  const mesh = useMemo(() => {
    const im = new THREE.InstancedMesh(SHAPES[shape], getMaterials()[materialForShape(mat, shape)], parts.length);
    parts.forEach((pt, i) => {
      _p.set(pt.p[0], pt.p[1], pt.p[2]);
      _s.set(pt.s[0], pt.s[1], pt.s[2]);
      _q.setFromEuler(_e.set(pt.rx ?? 0, pt.ry ?? 0, 0, 'YXZ'));
      im.setMatrixAt(i, _m.compose(_p, _q, _s));
    });
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.computeBoundingBox();
    im.castShadow = cast;
    im.receiveShadow = receive;
    return im;
  }, [parts, mat, cast, receive, shape]);
  useEffect(() => () => mesh.dispose(), [mesh]);
  return <primitive object={mesh} dispose={null} />;
}

function groupKey(p: BoxPart) {
  return `${p.shape ?? 'box'}|${p.mat}|${p.cast ? 1 : 0}|${p.receive ? 1 : 0}`;
}

function InstancedGroups({ parts }: { parts: BoxPart[] }) {
  const groups = useMemo(() => {
    const map = new Map<string, BoxPart[]>();
    for (const p of parts) {
      const k = groupKey(p);
      let arr = map.get(k);
      if (!arr) map.set(k, (arr = []));
      arr.push(p);
    }
    return [...map.entries()];
  }, [parts]);
  return (
    <>
      {groups.map(([k, ps]) => (
        <BoxInstances key={k} parts={ps} mat={ps[0].mat} cast={!!ps[0].cast} receive={!!ps[0].receive} shape={ps[0].shape ?? 'box'} />
      ))}
    </>
  );
}

/** Parts tagged with an asset id: GLB placements when the manifest has a URL, boxes otherwise. */
/** Road and junction GLBs are anchored at the segment ENTRY socket (origin), not per box. */
const SOCKET_ANCHORED = new Set<AssetId>(['roadStraight', 'junction']);

function AssetGroup({ id, parts, validate }: { id: AssetId; parts: BoxPart[]; validate?: (root: THREE.Object3D) => string[] }) {
  const spec = useAssetSpec(id);
  const placements = useMemo<Placement[]>(
    () =>
      SOCKET_ANCHORED.has(id)
        ? [{ position: [0, 0, 0], rotationY: 0 }]
        : parts.map((p) => {
            const bottom = p.p[1] - p.s[1] / 2;
            const top = p.p[1] + p.s[1] / 2;
            // Placeholders extend below grade (for the elevated terrain drop); GLBs stand on the ground.
            const anchor = p.anchorY ?? (bottom < 0 && top > 0 ? 0 : bottom);
            return { position: [p.p[0], anchor, p.p[2]], rotationY: p.ry ?? 0, size: [p.s[0], top - anchor, p.s[2]] };
          }),
    [parts, id],
  );
  const fallback = <InstancedGroups parts={parts} />;
  if (!spec.effectiveUrl) return fallback;
  return <AssetInstances id={id} placements={placements} fallback={fallback} validate={SOCKET_ANCHORED.has(id) ? validate : undefined} />;
}

export function PartsRenderer({ parts, validate }: { parts: BoxPart[]; validate?: (root: THREE.Object3D) => string[] }) {
  // Hide placeholder pieces that belong to a swapped asset (e.g. lamp arms when streetLamp has a GLB).
  const assets = useStore((s) => s.config.assets);
  const session = useStore((s) => s.sessionAssetUrls);
  const { plain, byAsset } = useMemo(() => {
    const plain: BoxPart[] = [];
    const byAsset = new Map<AssetId, BoxPart[]>();
    for (const p of parts) {
      if (p.hideWith && (session[p.hideWith] || assets[p.hideWith].url)) continue;
      if (!p.asset) {
        plain.push(p);
        continue;
      }
      let arr = byAsset.get(p.asset);
      if (!arr) byAsset.set(p.asset, (arr = []));
      arr.push(p);
    }
    return { plain, byAsset: [...byAsset.entries()] };
  }, [parts, assets, session]);
  return (
    <>
      <InstancedGroups parts={plain} />
      {byAsset.map(([id, ps]) => (
        <AssetGroup key={id} id={id} parts={ps} validate={validate} />
      ))}
    </>
  );
}
