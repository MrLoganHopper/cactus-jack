// Vehicle root follows the path pose. Inside it, the car body rides on its suspension
// (see ride.ts): heave, pitch and roll move the cabin, headlights and camera together, so the
// cabin stays nearly fixed on screen while the world bobs. The camera rig adds the driver's
// head lag, wheel harshness and engine buzz on top, plus look-into-turn yaw and roll.
import { PerspectiveCamera } from '@react-three/drei';
import { fitFov } from '../rendering/fitFov';
import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import type * as THREE from 'three';
import { runtime } from '../simulation/runtime';
import { useStore } from '../state/store';
import { endingView, updateEndingView } from '../world/destination/endingView';
import { EndFrame } from './EndFrame';
import { Headlights } from './Headlights';
import { CabinGlow } from './Interior';
import { Logo } from './Logo';
import { Interior } from './Interior';
import { RadioScreen } from './RadioScreen';
import { RideModel } from './ride';
import { SteeringWheel } from './SteeringWheel';

const DEG = Math.PI / 180;
/** Body pitch/roll pivot (vehicle-local): roughly the center of mass, between the axles. */
const PIVOT: [number, number, number] = [0, 0.5, -0.55];
const UNPIVOT: [number, number, number] = [-PIVOT[0], -PIVOT[1], -PIVOT[2]];
/** shakeAmplitude that counts as a normal road (older presets keep their meaning). */
const NORMAL_SHAKE = 0.006;

export function CarRig() {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const camRig = useRef<THREE.Group>(null);
  const driver = useRef<THREE.Group>(null);
  const ride = useMemo(() => new RideModel(), []);
  const cam = useStore((s) => s.config.camera);
  const freeCamera = useStore((s) => s.studio.freeCamera);
  const hideCabin = useStore((s) => s.studio.hideCabin);
  // same composition on any window: widen the fov on windows taller than fitAspect
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  const fov = fitFov(cam.fov, aspect, cam.fitAspect);

  useFrame((_, delta) => {
    const v = runtime.view;
    const s = useStore.getState();
    const c = s.config;
    if (root.current) {
      root.current.position.set(v.x, 0, v.z);
      root.current.rotation.set(0, v.yaw, 0);
    }
    const ctl = runtime.controller;
    const holding = ctl.endingStage === 'hold';
    updateEndingView(s.paused ? 0 : Math.min(delta, 0.1), s.worldMode === 'destination', ctl.destDistance, holding, c.ending);
    const p = endingView.p;
    const frozen = s.studio.freezeTime || (ctl.endingStage === 'hold' && c.ending.freezeOnHold);
    const k = c.camera;
    const r = ride.update(s.paused || !s.started ? 0 : Math.min(delta, 0.1), v.odometer, v.speed, v.curvature, {
      intensity: k.shakeAmplitude / NORMAL_SHAKE,
      hz: k.suspensionHz,
      damping: k.suspensionDamping,
      roughness: k.roadRoughness,
      vibration: k.vibration,
      joints: k.jointBumps,
      headBob: k.headBob,
      lean: k.bodyLean,
      sway: k.headSway,
      cruiseSpeed: c.drive.cruiseSpeed,
    });
    // frozen captures (Studio freeze, final hold) show the car at rest; the ride calms as we leave the car
    const m = frozen ? 0 : 1 - p;
    if (body.current) {
      body.current.position.set(PIVOT[0], PIVOT[1] + r.bodyY * m, PIVOT[2]);
      body.current.rotation.set(r.bodyPitch * m, 0, r.bodyRoll * m);
    }
    // the ending: the cabin slides back past the camera ("driving out of the windshield")
    if (driver.current) {
      // slow at first, so the windshield visibly drifts back before it passes the camera (~p 0.65)
      driver.current.position.z = p * p * 1.9;
      driver.current.visible = k.showInterior && !s.studio.hideCabin && p < 0.995;
    }
    if (camRig.current) {
      const en = c.ending;
      const q = p * p * (3 - 2 * p);
      const lerp = (a: number, b: number) => a + (b - a) * q;
      // mouse parallax once stopped: the camera slides and keeps looking at a point orbitFocus ahead,
      // so the near frame swings against the mouse while the slab and text shift less
      const ox = endingView.mx * en.orbitX,
        oy = endingView.my * en.orbitY;
      const F = Math.max(1, en.orbitFocus);
      // head-look while driving: the mouse turns the view (and leans the head a touch), so the
      // windshield and dash swing against it like they do when steering
      const hx = endingView.lx,
        hy = endingView.ly;
      camRig.current.position.set(
        lerp(k.eye[0], en.finalEye[0]) + r.camX * m + ox + hx * 0.03,
        lerp(k.eye[1], en.finalEye[1]) + r.camY * m + oy + hy * 0.012,
        lerp(k.eye[2], en.finalEye[2]),
      );
      camRig.current.rotation.set(
        lerp(k.pitchDeg, en.finalPitchDeg) * DEG + r.camPitch * m - Math.atan2(oy, F) + hy * k.mouseLookPitchDeg * DEG,
        (v.lookYaw + k.yawDeg * DEG) * (1 - q) + Math.atan2(ox, F) - hx * k.mouseLookYawDeg * DEG,
        (v.roll + k.rollDeg * DEG) * (1 - q) + r.camRoll * m,
        'YXZ',
      );
    }
  }, -1);

  return (
    <group ref={root} name="vehicle-root">
      <group ref={body} name="vehicle-body" position={PIVOT}>
        <group position={UNPIVOT}>
          <Headlights />
          <EndFrame />
          {/* outside the driver rig: hidden cabin must never change the scene's light count */}
          <CabinGlow />
          {/* one logo: windshield during the drive, end frame at the ending */}
          <Logo />
          <group ref={driver} name="driver-rig" visible={cam.showInterior && !hideCabin}>
            <Interior />
            {/* wheel + radio are laid out relative to the eye (config group `cabin`) */}
            <group position={cam.eye}>
              <SteeringWheel />
              <RadioScreen />
            </group>
          </group>
          <group ref={camRig} name="camera-rig">
            <PerspectiveCamera makeDefault={!freeCamera} fov={fov} near={cam.near} far={cam.far} />
          </group>
        </group>
      </group>
    </group>
  );
}
