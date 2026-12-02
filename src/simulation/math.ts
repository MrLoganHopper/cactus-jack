// Pure 2D (XZ-plane) transform math. Three.js conventions: Y up, local forward is -Z,
// yaw is a rotation about +Y. Positive yaw turns left (counter-clockwise seen from above).

export interface Pose2 {
  x: number;
  z: number;
  yaw: number;
}

export const TAU = Math.PI * 2;

/** Unit forward (travel) direction for a yaw. yaw=0 -> (0,-1). */
export function forwardX(yaw: number) {
  return -Math.sin(yaw);
}
export function forwardZ(yaw: number) {
  return -Math.cos(yaw);
}
/** Unit right direction for a yaw. yaw=0 -> (1,0). */
export function rightX(yaw: number) {
  return Math.cos(yaw);
}
export function rightZ(yaw: number) {
  return -Math.sin(yaw);
}

/** Transform a local point (lx, lz) by a parent pose into world space. */
export function localToWorld(parent: Pose2, lx: number, lz: number, out: { x: number; z: number }) {
  const c = Math.cos(parent.yaw);
  const s = Math.sin(parent.yaw);
  out.x = parent.x + lx * c + lz * s;
  out.z = parent.z - lx * s + lz * c;
  return out;
}

/** Compose parent pose with a local pose (socket alignment). */
export function composePose(parent: Pose2, local: Pose2): Pose2 {
  const p = localToWorld(parent, local.x, local.z, { x: 0, z: 0 });
  return { x: p.x, z: p.z, yaw: normalizeAngle(parent.yaw + local.yaw) };
}

export function worldToLocal(parent: Pose2, wx: number, wz: number) {
  const dx = wx - parent.x;
  const dz = wz - parent.z;
  const c = Math.cos(parent.yaw);
  const s = Math.sin(parent.yaw);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

export function normalizeAngle(a: number) {
  a = a % TAU;
  if (a > Math.PI) a -= TAU;
  if (a < -Math.PI) a += TAU;
  return a;
}

export function angleDiff(a: number, b: number) {
  return normalizeAngle(a - b);
}

/** Frame-rate independent exponential damping toward a target. */
export function damp(current: number, target: number, rate: number, dt: number) {
  return target + (current - target) * Math.exp(-rate * dt);
}

export function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(e0: number, e1: number, x: number) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Oriented rectangle in XZ for footprint overlap checks. */
export interface Footprint {
  corners: [number, number][];
}

export function makeFootprint(pose: Pose2, minX: number, maxX: number, minZ: number, maxZ: number): Footprint {
  const pts: [number, number][] = [
    [minX, minZ],
    [maxX, minZ],
    [maxX, maxZ],
    [minX, maxZ],
  ];
  return {
    corners: pts.map(([x, z]) => {
      const w = localToWorld(pose, x, z, { x: 0, z: 0 });
      return [w.x, w.z] as [number, number];
    }),
  };
}

/** Separating axis test for two convex quads. Touching edges do not count as overlap. */
export function footprintsOverlap(a: Footprint, b: Footprint, epsilon = 0.01): boolean {
  for (const poly of [a.corners, b.corners]) {
    for (let i = 0; i < poly.length; i++) {
      const [x1, z1] = poly[i];
      const [x2, z2] = poly[(i + 1) % poly.length];
      const nx = z2 - z1;
      const nz = x1 - x2;
      let minA = Infinity,
        maxA = -Infinity,
        minB = Infinity,
        maxB = -Infinity;
      for (const [x, z] of a.corners) {
        const p = x * nx + z * nz;
        minA = Math.min(minA, p);
        maxA = Math.max(maxA, p);
      }
      for (const [x, z] of b.corners) {
        const p = x * nx + z * nz;
        minB = Math.min(minB, p);
        maxB = Math.max(maxB, p);
      }
      const len = Math.hypot(nx, nz) || 1;
      if (maxA <= minB + epsilon * len || maxB <= minA + epsilon * len) return false;
    }
  }
  return true;
}
