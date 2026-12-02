// Driver's-eye cabin: a near-black frame with a windshield opening shaped like a real car's
// (A-pillars leaning in toward the roof, a crowned dash line with a cowl over the gauges).
// The interior stays dark so the windshield reads as the only window out. An optional logo on the glass,
// rear-view mirror (optional hanging ornament, off by default), a wiper, and the red
// instrument glow. Everything here is positioned relative to camera.eye so framing is
// edited like a 2D layout (config group `cabin`), but it still lives in 3D (parallax,
// look-into-turn, shake).
//
// Replace the procedural frame with your own Blender cabin via the `carInterior` asset
// (vehicle origin, -Z forward). Gauges, wheel and radio stay functional on top of it.
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AssetSlot, findMarker } from '../assets/AssetRegistry';
import type { Config } from '../config/types';
import { runtime } from '../simulation/runtime';
import { useStore } from '../state/store';
import { endingView } from '../world/destination/endingView';
import { level } from './ignition';
import { WINDSHIELD_ANCHOR } from './Logo';

type Cabin = Config['cabin'];

function roundedRectPath(path: THREE.Path, L: number, R: number, T: number, B: number, rt: number, rb: number) {
  rt = Math.min(rt, (R - L) / 2, (T - B) / 2);
  rb = Math.min(rb, (R - L) / 2, (T - B) / 2);
  path.moveTo(L + rb, B);
  path.lineTo(R - rb, B);
  path.quadraticCurveTo(R, B, R, B + rb);
  path.lineTo(R, T - rt);
  path.quadraticCurveTo(R, T, R - rt, T);
  path.lineTo(L + rt, T);
  path.quadraticCurveTo(L, T, L, T - rt);
  path.lineTo(L, B + rb);
  path.quadraticCurveTo(L, B, L + rb, B);
  return path;
}

/**
 * Height of the dash's top edge at x (frame plane): a gentle crown across the width plus a
 * rounded cowl over the instrument cluster (centered where the gauges project onto the plane).
 */
export function dashLine(c: Cabin) {
  const L = c.windowLeft,
    R = c.windowRight;
  const mid = (L + R) / 2,
    half = Math.max(1e-3, (R - L) / 2);
  const gz = Math.max(0.05, -c.gaugePosition[2]);
  const bx = (c.gaugePosition[0] * c.frameDistance) / gz;
  const bw = Math.max(1e-3, c.binnacleWidth / 2);
  return (x: number) => {
    const u = Math.min(1, Math.abs((x - mid) / half));
    let y = c.windowBottom + c.dashCurve * (1 - u * u);
    const t = Math.abs((x - bx) / bw);
    if (t < 1) y += c.binnacleHeight * Math.sqrt(1 - t ** 4);
    return y;
  };
}

/** Windshield opening: A-pillars lean inward by pillarSlant at the roof, all corners rounded. */
export function windshieldOutline(c: Cabin) {
  const dy = dashLine(c);
  const L = c.windowLeft,
    R = c.windowRight,
    T = c.windowTop;
  const slant = Math.max(0, Math.min(c.pillarSlant, (R - L) / 3));
  const rb = Math.max(0.001, c.windowBottomRadius),
    rt = Math.max(0.001, c.windowTopRadius);
  const pts: THREE.Vector2[] = [];
  const quad = (a: THREE.Vector2, k: THREE.Vector2, b: THREE.Vector2) => {
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push(new THREE.Vector2((1 - t) ** 2 * a.x + 2 * (1 - t) * t * k.x + t * t * b.x, (1 - t) ** 2 * a.y + 2 * (1 - t) * t * k.y + t * t * b.y));
    }
  };
  const BL = new THREE.Vector2(L, dy(L)),
    BR = new THREE.Vector2(R, dy(R)),
    TR = new THREE.Vector2(R - slant, T),
    TL = new THREE.Vector2(L + slant, T);
  const along = (a: THREE.Vector2, b: THREE.Vector2, d: number) => a.clone().add(b.clone().sub(a).setLength(d));
  // dash line, left to right
  for (let i = 0; i <= 80; i++) {
    const x = L + rb + ((R - rb - (L + rb)) * i) / 80;
    pts.push(new THREE.Vector2(x, dy(x)));
  }
  quad(pts[pts.length - 1], BR, along(BR, TR, rb));
  quad(along(TR, BR, rt), TR, along(TR, TL, rt));
  quad(along(TL, TR, rt), TL, along(TL, BL, rt));
  quad(along(BL, TL, rb), BL, new THREE.Vector2(L + rb, dy(L + rb)));
  return pts;
}

function frameGeometry(c: Cabin) {
  const outer = new THREE.Shape();
  // far bigger than the view, so it still covers everything when the opening is scaled down
  outer.moveTo(-24, -20);
  outer.lineTo(24, -20);
  outer.lineTo(24, 20);
  outer.lineTo(-24, 20);
  outer.lineTo(-24, -20);
  outer.holes.push(new THREE.Path(windshieldOutline(c)));
  return new THREE.ShapeGeometry(outer, 16);
}

/**
 * Where the logo sits during the drive: bottom-right of the windshield, just above the dash.
 * An invisible anchor at the logo's bottom-right corner (scale.x = width); the logo itself is
 * drawn once by vehicle/Logo.tsx, which moves it onto the end frame at the ending.
 */
function WindshieldLogoAnchor({ c }: { c: Cabin }) {
  const w = c.logoWidth;
  const right = c.windowRight - c.windowBottomRadius - c.logoMargin;
  const dy = dashLine(c);
  const bottom = Math.max(dy(right - w), dy(right - w / 2), dy(right)) + c.logoMargin;
  return <object3D name={WINDSHIELD_ANCHOR} position={[right, bottom, -c.frameDistance + 0.004]} scale={[w, w, 1]} />;
}

function mirrorGeometry(w: number, h: number) {
  const s = roundedRectPath(new THREE.Shape(), -w / 2, w / 2, h / 2, -h / 2, h * 0.45, h * 0.5) as THREE.Shape;
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, -0.01);
  return g;
}

/** A thin box from a to b (eye-relative points). */
function Bar({ a, b, thickness, depth, material }: { a: THREE.Vector3Tuple; b: THREE.Vector3Tuple; thickness: number; depth: number; material: THREE.Material }) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const mid = va.clone().add(vb).multiplyScalar(0.5);
  const len = va.distanceTo(vb);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), vb.clone().sub(va).normalize());
  return (
    <mesh position={mid} quaternion={q} scale={[len, thickness, depth]} material={material}>
      <boxGeometry />
    </mesh>
  );
}

function ProceduralFrame() {
  const c = useStore((s) => s.config.cabin);
  const frameMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#040506', side: THREE.DoubleSide, fog: false }), []);
  useEffect(() => void frameMat.color.set(c.frameColor), [c.frameColor, frameMat]);
  const shapeKey = [c.windowLeft, c.windowRight, c.windowTop, c.windowBottom, c.windowTopRadius, c.windowBottomRadius, c.pillarSlant, c.dashCurve, c.binnacleWidth, c.binnacleHeight, c.frameDistance, ...c.gaugePosition].join('|');
  const frame = useMemo(() => frameGeometry(c), [shapeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const mirror = useMemo(() => mirrorGeometry(c.mirrorWidth, c.mirrorHeight), [c.mirrorWidth, c.mirrorHeight]);
  useEffect(() => () => frame.dispose(), [frame]);
  useEffect(() => () => mirror.dispose(), [mirror]);

  const ornament = useRef<THREE.Group>(null);
  const mirrorRig = useRef<THREE.Group>(null);
  const holeRig = useRef<THREE.Group>(null);
  useFrame(() => {
    if (holeRig.current) {
      const s = runtime.controller.worldMode === 'destination' ? endingView.hole : 1;
      holeRig.current.scale.set(s, s, 1);
    }
    // ending: the mirror lifts away up to the headliner before the cabin slides past the camera
    if (mirrorRig.current) {
      // (fully up for the whole final segment: it is lifted while the screen is black)
      const t = runtime.controller.worldMode === 'destination' ? 1 : Math.min(1, endingView.p / 0.4);
      mirrorRig.current.position.y = c.mirrorPosition[1] + t * t * 0.7;
    }
    if (!ornament.current) return;
    const v = runtime.view;
    // sways against steering/turns, with a little road buzz
    const target = v.steer * 0.35 + v.curvature * v.speed * 0.25 + Math.sin(v.odometer * 1.7) * 0.03;
    ornament.current.rotation.z += (target - ornament.current.rotation.z) * 0.08;
  });

  const [mx, my, mz] = c.mirrorPosition;
  return (
    <group name="cabin-frame">
      {/* cabin floor: on tall (phone) screens the view reaches steeply down, and without it the
          road under the car shows through below the dash */}
      <mesh material={frameMat} position={[0, -0.7, (0.6 - c.frameDistance) / 2]} rotation={[-Math.PI / 2, 0, 0]} scale={[8, 0.6 + c.frameDistance, 1]}>
        <planeGeometry />
      </mesh>
      {/* scaled about the eye in the final segment: the windshield starts small and opens up */}
      <group ref={holeRig} name="windshield-hole">
        <mesh name="windshield-frame" geometry={frame} material={frameMat} position={[0, 0, -c.frameDistance]} renderOrder={-1} />
        <WindshieldLogoAnchor c={c} />
      </group>
      {c.mirror && (
        <group ref={mirrorRig} position={[mx, my, mz]}>
          <mesh geometry={mirror} material={frameMat} />
          {/* stalk up to the headliner */}
          <mesh material={frameMat} position={[0, c.mirrorHeight / 2 + 0.2, -0.02]} scale={[0.018, 0.4, 0.018]}>
            <boxGeometry />
          </mesh>
          {c.ornament && (
            <group ref={ornament} position={[0, -c.mirrorHeight / 2, 0]}>
              <mesh material={frameMat} position={[0, -0.07, 0]} scale={[0.003, 0.14, 0.003]}>
                <boxGeometry />
              </mesh>
              <mesh material={frameMat} position={[0, -0.16, 0]} scale={[0.022, 0.05, 0.006]}>
                <boxGeometry />
              </mesh>
            </group>
          )}
        </group>
      )}
      {c.wiper && (
        <group>
          <Bar a={c.wiperStart} b={c.wiperEnd} thickness={0.008} depth={0.008} material={frameMat} />
          <Bar
            a={[c.wiperStart[0] + (c.wiperEnd[0] - c.wiperStart[0]) * 0.12, c.wiperStart[1] + (c.wiperEnd[1] - c.wiperStart[1]) * 0.12, c.wiperStart[2] + 0.006]}
            b={[c.wiperEnd[0], c.wiperEnd[1], c.wiperEnd[2] + 0.006]}
            thickness={0.018}
            depth={0.006}
            material={frameMat}
          />
        </group>
      )}
    </group>
  );
}

// ---------------------------------------------------------------------------
// Red instrument cluster drawn to a canvas: speedometer + tach, blinker arrows.

const GW = 512;
const GH = 192;

function drawDial(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, value01: number, label: string, ticks: number) {
  const a0 = Math.PI * 0.75;
  const a1 = Math.PI * 2.25;
  g.lineWidth = 3;
  g.beginPath();
  g.arc(cx, cy, r, a0, a1);
  g.stroke();
  for (let i = 0; i <= ticks; i++) {
    const a = a0 + ((a1 - a0) * i) / ticks;
    const r0 = i % 2 === 0 ? r - 14 : r - 8;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    g.stroke();
  }
  const a = a0 + (a1 - a0) * Math.min(1, Math.max(0, value01));
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(cx, cy);
  g.lineTo(cx + Math.cos(a) * (r - 18), cy + Math.sin(a) * (r - 18));
  g.stroke();
  g.font = 'bold 18px monospace';
  g.textAlign = 'center';
  g.fillText(label, cx, cy + r * 0.55);
}

function arrow(g: CanvasRenderingContext2D, x: number, y: number, dir: -1 | 1) {
  g.beginPath();
  g.moveTo(x + dir * 14, y);
  g.lineTo(x - dir * 2, y - 11);
  g.lineTo(x - dir * 2, y - 4);
  g.lineTo(x - dir * 14, y - 4);
  g.lineTo(x - dir * 14, y + 4);
  g.lineTo(x - dir * 2, y + 4);
  g.lineTo(x - dir * 2, y + 11);
  g.closePath();
  g.fill();
}

function Gauges() {
  const c = useStore((s) => s.config.cabin);
  const { canvas, tex, mat } = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = GW;
    canvas.height = GH;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
    return { canvas, tex, mat };
  }, []);
  useEffect(() => () => (tex.dispose(), mat.dispose()), [tex, mat]);
  const last = useRef('');

  useFrame(() => {
    // dark until the key turns, then flickers on with the dash
    mat.color.setScalar(c.glowIntensity * level('dash'));
    const v = runtime.view;
    const ctl = runtime.controller;
    const kmh = v.speed * 3.6;
    const blinkOn = Math.floor(runtime.visualTime * 3) % 2 === 0;
    const inWindow = ctl.phase === 'approachingJunction' || (ctl.phase === 'turning' && ctl.currentNode()?.exit !== 'straight');
    const exit = ctl.latch ?? (ctl.phase === 'turning' ? ctl.currentNode()?.exit : null);
    const left = inWindow && blinkOn && exit === 'left';
    const right = inWindow && blinkOn && exit === 'right';
    const key = `${Math.round(kmh)}|${left}|${right}|${c.glowColor}|${c.accentColor}`;
    if (key === last.current) return;
    last.current = key;
    const g = canvas.getContext('2d')!;
    g.clearRect(0, 0, GW, GH);
    g.shadowBlur = 0;
    g.strokeStyle = g.fillStyle = c.glowColor;
    g.shadowColor = c.glowColor;
    g.shadowBlur = 10;
    drawDial(g, 128, 104, 78, kmh / 200, `${Math.round(kmh).toString().padStart(3, ' ')}`, 20);
    const rpm = 0.12 + Math.min(1, v.speed / 30) * 0.45 + (v.speed > 0.1 ? Math.sin(runtime.visualTime * 9) * 0.004 : 0);
    drawDial(g, 384, 104, 78, rpm, 'x1000', 16);
    g.fillStyle = c.accentColor;
    g.shadowColor = c.accentColor;
    if (left) arrow(g, 228, 34, -1);
    if (right) arrow(g, 284, 34, 1);
    tex.needsUpdate = true;
  });

  const w = c.gaugeWidth;
  return (
    <mesh position={c.gaugePosition} material={mat} scale={[w, (w * GH) / GW, 1]}>
      <planeGeometry />
    </mesh>
  );
}

/**
 * Faint red bounce from the instruments; rim-lights the wheel like the reference photo.
 * Mounted outside the cabin group (see CarRig) and never hidden, only dimmed: the number of
 * lights in the scene is baked into every lit shader, so a light disappearing would force every
 * material on screen to recompile at once (a multi-second freeze, and on Windows a GPU reset).
 */
export function CabinGlow() {
  const c = useStore((s) => s.config.cabin);
  const eye = useStore((s) => s.config.camera.eye);
  const p = c.gaugePosition;
  const light = useRef<THREE.PointLight>(null);
  useFrame(() => {
    const st = useStore.getState();
    const shown = st.config.camera.showInterior && !st.studio.hideCabin;
    const q = endingView.p;
    if (!light.current) return;
    light.current.intensity = shown ? c.glowLight * level('dash') * (1 - q) : 0;
    // follows the cabin as it slides back at the ending
    light.current.position.set(eye[0] + p[0], eye[1] + p[1] + 0.04, eye[2] + p[2] + 0.12 + q * q * 1.9);
  });
  return <pointLight ref={light} color={c.glowColor} intensity={0} distance={0.9} decay={2} />;
}

/** Cabin contents. Rendered under the vehicle root; procedural pieces sit at camera.eye. */
export function Interior() {
  const eye = useStore((s) => s.config.camera.eye);
  const validate = useMemo(
    () => (root: THREE.Object3D) => {
      const m = findMarker(root, 'CAMERA_EYE');
      if (m && m.distanceTo(new THREE.Vector3(...eye)) > 0.05) {
        return [`CAMERA_EYE marker (${m.x.toFixed(2)}, ${m.y.toFixed(2)}, ${m.z.toFixed(2)}) differs from config camera.eye; config wins`];
      }
      return [];
    },
    [eye],
  );
  return (
    <group name="interior">
      <AssetSlot
        id="carInterior"
        validate={validate}
        fallback={
          <group position={eye}>
            <ProceduralFrame />
          </group>
        }
      />
      <group position={eye}>
        <Gauges />
      </group>
    </group>
  );
}
