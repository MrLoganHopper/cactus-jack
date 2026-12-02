// The Cactus Jack logo: ONE logo that belongs to whichever frame you're looking through.
// Two invisible anchors mark where it sits: the bottom-right of the windshield (inside the
// cabin, so it moves, scales and slides with the windshield) and the bottom-right of the end
// frame's opening. While the windshield opens up at the ending, the logo glides from the first
// anchor to the second, so it reads as the same logo shifting into its new place.
// Anchors mark the logo's bottom-right corner; their scale.x is the logo's width.
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { textureAspect, useOptionalTexture } from '../rendering/useOptionalTexture';
import { runtime } from '../simulation/runtime';
import { useStore } from '../state/store';
import { endingView, smooth01 } from '../world/destination/endingView';

export const WINDSHIELD_ANCHOR = 'logo-anchor-windshield';
export const FRAME_ANCHOR = 'logo-anchor-frame';

/** Plane whose origin is its bottom-right corner (so anchors don't need the image's aspect). */
function cornerPlane() {
  const g = new THREE.PlaneGeometry(1, 1);
  g.translate(-0.5, 0.5, 0);
  return g;
}

const m4 = new THREE.Matrix4();
const pa = new THREE.Vector3(),
  pb = new THREE.Vector3(),
  sa = new THREE.Vector3(),
  sb = new THREE.Vector3();
const qa = new THREE.Quaternion(),
  qb = new THREE.Quaternion();

export function Logo() {
  const url = useStore((s) => s.config.cabin.logoUrl);
  const opacity = useStore((s) => s.config.cabin.logoOpacity);
  const tex = useOptionalTexture(url);
  const mesh = useRef<THREE.Mesh>(null);
  const geo = useMemo(cornerPlane, []);
  useEffect(() => () => geo.dispose(), [geo]);
  // writes depth where the ink is (alphaTest drops the empty background), so the depth-based
  // fog pass treats the logo as the near object it is instead of fogging it like the far road
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.25, depthWrite: true, fog: false, toneMapped: false }),
    [],
  );
  useEffect(() => {
    mat.map = tex;
    mat.needsUpdate = true;
  }, [tex, mat]);
  useEffect(() => void (mat.opacity = opacity), [opacity, mat]);
  const anchors = useRef<{ a: THREE.Object3D | null; b: THREE.Object3D | null }>({ a: null, b: null });

  // after the car, cabin, windshield and frame have all been placed for this frame
  useFrame((state) => {
    const m = mesh.current;
    if (!m || !tex) return;
    const st = useStore.getState();
    const found = anchors.current;
    if (!found.a?.parent) found.a = state.scene.getObjectByName(WINDSHIELD_ANCHOR) ?? null;
    if (!found.b?.parent) found.b = state.scene.getObjectByName(FRAME_ANCHOR) ?? null;
    const dest = runtime.controller.worldMode === 'destination';
    // 0 = on the windshield, 1 = on the end frame
    const t = dest ? smooth01(0.3, 0.65, endingView.p) : 0;
    const a = found.a,
      b = dest ? found.b : null;
    const cabinShown = st.config.camera.showInterior && !st.studio.hideCabin;
    m.visible = !!a && (cabinShown || t > 0) && !st.studio.freeCamera;
    if (!a || !m.visible) return;
    a.updateWorldMatrix(true, false);
    a.matrixWorld.decompose(pa, qa, sa);
    if (b && t > 0) {
      b.updateWorldMatrix(true, false);
      b.matrixWorld.decompose(pb, qb, sb);
      pa.lerp(pb, t);
      qa.slerp(qb, t);
      sa.lerp(sb, t);
    }
    const w = sa.x;
    sa.set(w, w * textureAspect(tex), 1);
    // world pose -> this mesh's parent space
    m4.compose(pa, qa, sa);
    const parent = m.parent!;
    parent.updateWorldMatrix(true, false);
    m4.premultiply(parent.matrixWorld.clone().invert());
    m4.decompose(m.position, m.quaternion, m.scale);
  }, 0.5);

  return <mesh ref={mesh} name="cactus-jack-logo" geometry={geo} material={mat} renderOrder={2} visible={false} />;
}
