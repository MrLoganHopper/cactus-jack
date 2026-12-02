// Ride model: how a real car moves the driver's view. Pure and renderer-agnostic.
//
//  ROAD     a height profile under each of the four wheels, a function of distance traveled
//           (long swells shared by both tracks, shorter ripples per track, fine texture),
//           plus expansion joints that the front and then the rear axle thump over.
//  BODY     sprung mass on springs/dampers: heave, pitch and roll follow the wheel inputs
//           with the lag and overshoot of a ~1.4 Hz suspension. Braking dives the nose,
//           accelerating squats it, cornering leans the body outward.
//  WHEELS   unsprung harshness (~11 Hz): sharp, small, what you feel through the seat.
//  HEAD     the driver's head rides on the body but lags it a little (neck as a soft spring):
//           it sinks/rises against bumps, nods under braking, and sways sideways in corners.
//           Lane changes (arrow keys) add no sway or lean: the view turns into them instead
//           (controller lookYaw), so the cabin glides rather than bouncing.
//  BUZZ     tiny engine/tire vibration, stronger with speed.
//
// The body motion is applied to the whole car (cabin, camera and headlights move together,
// so the cabin stays nearly fixed on screen while the world moves); head and buzz go on the
// camera only, so the cabin drifts slightly against the view, as it does from a real seat.

export interface RideParams {
  /** Master scale (1 = a normal road). */
  intensity: number;
  /** Body natural frequency (Hz) and damping ratio. */
  hz: number;
  damping: number;
  /** Scales: road unevenness, fine vibration, joint thumps, head lag, lean from braking/cornering. */
  roughness: number;
  vibration: number;
  joints: number;
  headBob: number;
  lean: number;
  /** Sideways head sway against lane changes and corners. */
  sway: number;
  /** Cruise speed, for scaling the vibration with speed. */
  cruiseSpeed: number;
}

export interface RideOutput {
  /** Body (whole car): vertical offset (m), pitch (rad, + = nose up), roll (rad, + = right side up). */
  bodyY: number;
  bodyPitch: number;
  bodyRoll: number;
  /** Extra head motion on the camera only: offsets (m) and rotations (rad). */
  camX: number;
  camY: number;
  camPitch: number;
  camRoll: number;
}

const WHEELBASE = 2.7;
const TRACK = 1.55;
const FRONT = WHEELBASE / 2;
const REAR = -WHEELBASE / 2;
/** Substep for the springs (stable for the stiff wheel-hop mode). */
const STEP = 1 / 480;
/** One expansion joint per cell (at a random spot in it), some cells have none. */
const JOINT_CELL = 46;

function hash(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/** Smooth 1D value noise in [-1, 1]. */
export function noise1(x: number, seed: number) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = hash(i + seed * 1013.17);
  const b = hash(i + 1 + seed * 1013.17);
  return (a + (b - a) * u) * 2 - 1;
}

/** Road height (m) under one wheel track (0 = left, 1 = right) at distance s. */
export function roadHeight(s: number, track: 0 | 1) {
  // long swells and mid undulations are shared by both tracks (the road heaves as a whole)
  const shared = noise1(s / 38, 1) * 0.012 + noise1(s / 9, 2) * 0.005;
  // shorter ripples differ left/right, which is what rocks the body side to side
  const own = noise1(s / 6.5, 3 + track * 7) * 0.0028 + noise1(s / 1.9, 5 + track * 7) * 0.0011;
  return shared + own;
}

/** Position of the expansion joint in a cell, or null when the cell has none. */
export function jointInCell(cell: number): number | null {
  if (hash(cell * 3.17 + 0.5) > 0.6) return null;
  return cell * JOINT_CELL + (0.1 + 0.8 * hash(cell * 7.31 + 2.3)) * JOINT_CELL;
}

/** Joints crossed when a point moves from a to b (a < b). */
function jointsCrossed(a: number, b: number, out: number[]) {
  out.length = 0;
  for (let cell = Math.floor(a / JOINT_CELL); cell <= Math.floor(b / JOINT_CELL); cell++) {
    const j = jointInCell(cell);
    if (j !== null && j > a && j <= b) out.push(j);
  }
  return out;
}

interface Spring {
  x: number;
  v: number;
}

const spring = (): Spring => ({ x: 0, v: 0 });

/** One substep of a damped spring pulled toward `target`. Returns its acceleration. */
function stepSpring(sp: Spring, target: number, w: number, zeta: number, h: number) {
  const a = w * w * (target - sp.x) - 2 * zeta * w * sp.v;
  sp.v += a * h;
  sp.x += sp.v * h;
  return a;
}

export class RideModel {
  private heave = spring();
  private pitch = spring();
  private roll = spring();
  private hop = spring();
  private headY = spring();
  private headP = spring();
  private headX = spring();
  private aLong = 0;
  private lastS: number | null = null;
  private lastSpeed = 0;
  private buzzT = 0;
  private crossed: number[] = [];
  readonly out: RideOutput = { bodyY: 0, bodyPitch: 0, bodyRoll: 0, camX: 0, camY: 0, camPitch: 0, camRoll: 0 };

  reset() {
    for (const sp of [this.heave, this.pitch, this.roll, this.hop, this.headY, this.headP, this.headX]) sp.x = sp.v = 0;
    this.aLong = 0;
    this.lastS = null;
    this.lastSpeed = 0;
  }

  /**
   * Advance by dt seconds. `s` = odometer (m), `speed` (m/s), `curvature` (1/m, + = turning left).
   * Returns the shared output object.
   */
  update(dt: number, s: number, speed: number, curvature: number, p: RideParams): RideOutput {
    const o = this.out;
    if (!(dt > 0) || p.intensity <= 0) {
      if (p.intensity <= 0) this.reset();
      this.write(0);
      return o;
    }
    // a scrub / restart / teleport is not something the car drives over
    if (this.lastS === null || s < this.lastS - 0.01 || s - this.lastS > Math.max(6, speed * dt * 3 + 1)) {
      this.reset();
      this.lastS = s;
      this.lastSpeed = speed;
    }
    const s0 = this.lastS!;
    const ds = s - s0;
    const k = p.intensity;
    const rough = p.roughness * k;

    // longitudinal acceleration (smoothed) for dive/squat
    const rawA = (speed - this.lastSpeed) / dt;
    this.aLong += (rawA - this.aLong) * (1 - Math.exp(-6 * dt));
    // sideways acceleration felt in the car (+ = toward the left): the curve, minus the lane change
    // only the road's curves load the body sideways; lane changes are kept calm (no bounce)
    const aLeft = speed * speed * curvature;
    const latG = aLeft / 9.81;

    // expansion joints: front axle then rear axle, each a sharp kick to the wheels and body
    const thump = 0.4 * p.joints * k;
    if (thump > 0 && ds > 0) {
      for (const [off, sign] of [
        [FRONT, 1],
        [REAR, -1],
      ] as const) {
        for (let n = jointsCrossed(s0 + off, s + off, this.crossed).length; n > 0; n--) {
          const kick = thump * Math.min(1, 0.4 + speed / Math.max(1, p.cruiseSpeed));
          this.hop.v += kick;
          this.heave.v += kick * 0.055;
          this.pitch.v += (sign * kick * 0.055) / FRONT;
        }
      }
    }

    const w = 2 * Math.PI * p.hz;
    const wRoll = w * 1.15;
    const wHop = 2 * Math.PI * 11;
    const wHead = 2 * Math.PI * 2.3;
    const n = Math.min(64, Math.max(1, Math.ceil(dt / STEP)));
    const h = dt / n;
    for (let i = 1; i <= n; i++) {
      const si = s0 + (ds * i) / n;
      const fl = roadHeight(si + FRONT, 0) * rough;
      const fr = roadHeight(si + FRONT, 1) * rough;
      const rl = roadHeight(si + REAR, 0) * rough;
      const rr = roadHeight(si + REAR, 1) * rough;
      const inHeave = (fl + fr + rl + rr) / 4;
      // nose up when the front wheels sit higher; squat on acceleration, dive on braking
      const inPitch = (fl + fr - rl - rr) / 2 / WHEELBASE + this.aLong * 0.0032 * p.lean * k;
      // right side up when the right wheels sit higher; lean outward in a turn
      const inRoll = (fr + rr - fl - rl) / 2 / TRACK - latG * 0.035 * p.lean * k;
      const aHeave = stepSpring(this.heave, inHeave, w, p.damping, h);
      stepSpring(this.pitch, inPitch, w * 1.05, p.damping, h);
      stepSpring(this.roll, inRoll, wRoll, p.damping, h);
      // unsprung harshness from the fine road texture
      stepSpring(this.hop, noise1(si / 0.45, 9) * 0.0006 * rough, wHop, 0.28, h);
      // the head lags the body: driven by the body's vertical acceleration, and nods with braking
      const hb = p.headBob * k;
      stepSpring(this.headY, -aHeave * 0.0045 * hb, wHead, 0.45, h);
      stepSpring(this.headP, this.aLong * 0.0012 * hb, wHead * 0.8, 0.5, h); // braking: head tips forward (looks down)
      // pushed left, the head swings right (and back): the cabin drifts across the view
      stepSpring(this.headX, aLeft * 0.012 * p.sway * k, 2 * Math.PI * 1.5, 0.42, h);
    }
    this.lastS = s;
    this.lastSpeed = speed;
    this.buzzT += dt;

    // engine / tire buzz: tiny, faster with speed, never zero while the engine runs
    const sf = 0.35 + Math.min(1.2, speed / Math.max(1, p.cruiseSpeed));
    this.write(p.vibration * k * sf);
    return o;
  }

  private write(vib: number) {
    const o = this.out;
    o.bodyY = this.heave.x;
    o.bodyPitch = this.pitch.x;
    o.bodyRoll = this.roll.x;
    const t = this.buzzT;
    const bx = (noise1(t * 31, 13) * 0.6 + noise1(t * 53, 17) * 0.4) * 0.00016 * vib;
    const by = (noise1(t * 37, 19) * 0.6 + noise1(t * 61, 23) * 0.4) * 0.00022 * vib;
    o.camX = bx + this.headX.x;
    o.camY = this.headY.x + this.hop.x * 0.35 + by;
    o.camPitch = this.headP.x + this.hop.x * 0.5 + by * 0.6;
    // the head tilts with its sway (right sway = right ear down)
    o.camRoll = bx * 0.8 + this.hop.x * 0.12 - this.headX.x * 0.5;
  }
}
