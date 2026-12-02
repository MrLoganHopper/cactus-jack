// The floating text at the end of the drive: a 3D plane (your designed image at ending.textUrl,
// or placeholder type until it exists) plus an optional button image beneath it, placed in the final
// camera's frame. It fades in once the car has stopped, floats gently, and tilts against the
// mouse with its own weight, so it reads as a separate object in depth from the frame and slab.
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { textureAspect, useOptionalTexture } from '../../rendering/useOptionalTexture';
import { useStore } from '../../state/store';
import { endingView, smooth01 } from './endingView';

/** Placeholder type: name over price, heavy grotesque, near-black, transparent background. */
function placeholderTexture(name: string, price: string) {
  const W = 1024,
    H = 420;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#151515';
  g.textBaseline = 'alphabetic';
  const face = '"Helvetica Neue", Helvetica, Arial, sans-serif';
  let size = 220;
  g.font = `800 ${size}px ${face}`;
  const w = g.measureText(name.toUpperCase()).width;
  size = Math.floor((size * (W * 0.98)) / Math.max(1, w));
  g.font = `800 ${size}px ${face}`;
  g.fillText(name.toUpperCase(), 0, size * 0.86);
  g.font = `800 ${Math.round(size * 0.52)}px ${face}`;
  g.fillText(price, 0, size * 0.86 + size * 0.72);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function Showcase() {
  const e = useStore((s) => s.config.ending);
  const anchor = useRef<THREE.Group>(null);
  const tilt = useRef<THREE.Group>(null);
  const btn = useRef<THREE.Mesh>(null);
  const press = useRef(0);
  const designed = useOptionalTexture(e.textUrl);
  const placeholder = useMemo(() => placeholderTexture(e.productName, e.productPrice), [e.productName, e.productPrice]);
  useEffect(() => () => placeholder.dispose(), [placeholder]);
  const tex = designed ?? placeholder;
  const buttonTex = useOptionalTexture(e.buttonUrl);
  // smooth transparency for the soft, fuzzy ink edges; it still writes depth where the ink is
  // (alphaTest drops the near-empty fringe), so the fog treats the lettering as a real object
  const textMat = useMemo(
    // toneMapped off: shows the artwork's own ink color, unchanged by the scene's exposure curve
    () => new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.12, depthWrite: true, side: THREE.DoubleSide, toneMapped: false }),
    [],
  );
  const btnMat = useMemo(() => new THREE.MeshBasicMaterial({ alphaHash: true }), []);
  useEffect(() => {
    textMat.map = tex;
    textMat.needsUpdate = true;
  }, [tex, textMat]);
  useEffect(() => {
    btnMat.map = buttonTex;
    btnMat.needsUpdate = true;
  }, [buttonTex, btnMat]);

  useFrame((state, dt) => {
    const show = smooth01(0.4, 2.0, endingView.hold);
    textMat.opacity = show;
    btnMat.opacity = show;
    if (anchor.current) anchor.current.visible = show > 0.001;
    const a = (e.textTiltDeg * Math.PI) / 180;
    if (tilt.current) {
      // the text turns against the mouse, harder than the world moves
      tilt.current.rotation.set(endingView.my * a * 0.6, -endingView.mx * a, 0);
      tilt.current.position.y = e.textOffset[1] + Math.sin(state.clock.elapsedTime * 0.7) * e.textFloat;
    }
    press.current = Math.max(0, press.current - dt * 4);
    if (btn.current) {
      const k = 1 - 0.12 * Math.sin(press.current * Math.PI);
      btn.current.scale.set(e.buttonSize * k, e.buttonSize * k, 1);
    }
  });

  const onClick = (ev: ThreeEvent<MouseEvent>) => {
    ev.stopPropagation();
    if (endingView.hold < 1) return;
    press.current = 1;
    window.dispatchEvent(new CustomEvent('inevitable:add-to-cart', { detail: { product: e.productName, price: e.productPrice } }));
  };

  const th = e.textWidth * textureAspect(tex);
  const stopZ = e.stopZ;
  return (
    // the final camera's pose: eye above the stop point, pitched like the final shot
    <group ref={anchor} position={[e.finalEye[0], e.finalEye[1], stopZ + e.finalEye[2]]} rotation={[(e.finalPitchDeg * Math.PI) / 180, 0, 0]} visible={false}>
      <group ref={tilt} position={e.textOffset}>
        <mesh material={textMat} scale={[e.textWidth, th, 1]}>
          <planeGeometry />
        </mesh>
        {/* the button appears only once its image exists at ending.buttonUrl (no placeholder) */}
        {e.button && buttonTex && (
          <mesh
            ref={btn}
            material={btnMat}
            position={[e.buttonOffset[0] - e.textOffset[0], e.buttonOffset[1] - e.textOffset[1], e.buttonOffset[2] - e.textOffset[2]]}
            onClick={onClick}
            onPointerOver={() => (document.body.style.cursor = 'pointer')}
            onPointerOut={() => (document.body.style.cursor = '')}
          >
            <planeGeometry />
          </mesh>
        )}
      </group>
    </group>
  );
}
