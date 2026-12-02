// The final framing: a flat black rectangular box around the camera (same black as the cabin
// frame, hard edge at the opening) whose far end is the only opening onto the world.
// It is there, at its final size, for the whole final segment. The windshield starts that segment
// scaled down just enough to keep the frame hidden behind the cabin's black (fitScale), then opens
// up and slides back past the camera, revealing the frame as if it had always been there.
// Lives on the car body (not the camera), so the mouse orbit moves the frame against the world.
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Config } from '../config/types';
import { windshieldOutline } from './Interior';
import { FRAME_ANCHOR } from './Logo';
import { runtime } from '../simulation/runtime';
import { useStore } from '../state/store';
import { endingView } from '../world/destination/endingView';

/** Near end of the box, behind the camera (m), so orbiting never shows its edge. */
const NEAR = 0.6;

function tubeGeometry(e: Config['ending']) {
  const X = e.frameHalfWidth,
    T = e.frameTop,
    B = e.frameBottom,
    D = e.frameDistance;
  const pos: number[] = [];
  const idx: number[] = [];
  // four walls, each a strip from the near end (behind the camera) to the opening
  const walls: [number, number, number, number][] = [
    [-X, B, X, B], // floor
    [X, T, -X, T], // ceiling
    [-X, T, -X, B], // left
    [X, B, X, T], // right
  ];
  for (const [ax, ay, bx, by] of walls) {
    const o = pos.length / 3;
    pos.push(ax, ay, NEAR, bx, by, NEAR, ax, ay, -D, bx, by, -D);
    idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export function EndFrame() {
  const e = useStore((s) => s.config.ending);
  const root = useRef<THREE.Group>(null);
  const cabin = useStore((s) => s.config.cabin);
  const outline = useMemo(() => windshieldOutline(cabin), [cabin]);
  const frameObj = useRef<THREE.Object3D | null>(null);
  const held = useRef(Infinity);
  const scene = useThree((s) => s.scene);
  const tmp = useMemo(() => ({ inv: new THREE.Matrix4(), cam: new THREE.Vector3(), w: new THREE.Vector3() }), []);
  const geo = useMemo(() => tubeGeometry(e), [e.frameHalfWidth, e.frameTop, e.frameBottom, e.frameDistance]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => geo.dispose(), [geo]);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, fog: false, toneMapped: false }), []);
  useEffect(() => void mat.color.set(e.frameColor), [e.frameColor, mat]);

  /**
   * Largest windshield-opening scale (about the eye) at which the whole opening, seen from the
   * camera, still falls inside the end frame's opening, so the frame stays hidden behind the black
   * cabin. Measured while the car is in the final segment before the transition starts.
   */
  function fitScale(camera: THREE.Camera) {
    let fo = frameObj.current;
    if (!fo || !fo.parent) fo = frameObj.current = scene.getObjectByName('windshield-frame') ?? null;
    const rig = fo?.parent?.parent; // windshield-hole group's parent (unscaled, at the eye)
    if (!fo || !rig || e.frameTop <= 0 || e.frameBottom >= 0) return 1;
    const g = root.current!;
    g.updateWorldMatrix(true, false);
    rig.updateWorldMatrix(true, false);
    camera.updateWorldMatrix(true, false);
    tmp.inv.copy(g.matrixWorld).invert();
    tmp.cam.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(tmp.inv);
    const D = e.frameDistance;
    const fits = (sc: number) => {
      for (const pt of outline) {
        tmp.w.set(pt.x * sc, pt.y * sc, -cabin.frameDistance).applyMatrix4(rig.matrixWorld).applyMatrix4(tmp.inv);
        const dz = tmp.w.z - tmp.cam.z;
        if (dz > -0.02) return false;
        const t = (-D - tmp.cam.z) / dz;
        const qx = tmp.cam.x + (tmp.w.x - tmp.cam.x) * t;
        const qy = tmp.cam.y + (tmp.w.y - tmp.cam.y) * t;
        if (Math.abs(qx) > e.frameHalfWidth * 0.97 || qy > e.frameTop * 0.97 || qy < e.frameBottom * 0.97) return false;
      }
      return true;
    };
    let lo = 0.05,
      hi = 1;
    if (fits(hi)) return 1;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  useFrame((state) => {
    // there for the whole destination drive (it switches in under the black fade)
    const st = useStore.getState().studio;
    const on = runtime.controller.worldMode === 'destination' && !st.hideCabin && !st.freeCamera;
    if (root.current) root.current.visible = on;
    if (!on || !root.current) {
      held.current = Infinity;
      endingView.hole = 1;
      return;
    }
    // the windshield starts just small enough to hide the frame, then opens up past it
    const p = endingView.p;
    if (p <= 0) held.current = Math.min(held.current, fitScale(state.camera));
    const fit = Number.isFinite(held.current) ? held.current : 1;
    const u = Math.min(1, p / Math.max(0.05, e.windshieldOpen));
    endingView.hole = fit + (1 - fit) * u * u * (3 - 2 * u);
  });

  return (
    <group ref={root} position={e.finalEye} rotation={[(e.finalPitchDeg * Math.PI) / 180, 0, 0]} visible={false}>
      <group>
        <mesh geometry={geo} material={mat} renderOrder={-2} />
        {/* where the (single) logo ends up: bottom-right of the opening, part of the frame */}
        <object3D name={FRAME_ANCHOR} position={[e.frameHalfWidth - 0.12, e.frameBottom + 0.1, -e.frameDistance + 0.03]} scale={[e.endLogoWidth, e.endLogoWidth, 1]} />
      </group>
    </group>
  );
}
