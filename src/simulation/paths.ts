// Arc-length parameterized paths in segment-local coordinates (XZ plane).
// Distance along a path is always arc length in meters, never raw spline t.

export interface PathSample {
  x: number;
  z: number;
  /** Heading of the tangent (yaw, Three.js convention: forward = (-sin, -cos)). */
  yaw: number;
  /** Signed curvature dYaw/ds (1/m). Positive = turning left. */
  curvature: number;
}

export interface LocalPath {
  readonly length: number;
  sample(s: number, out: PathSample): PathSample;
}

export const makeSample = (): PathSample => ({ x: 0, z: 0, yaw: 0, curvature: 0 });

export const yawFromTangent = (dx: number, dz: number) => Math.atan2(-dx, -dz);

export class LinePath implements LocalPath {
  readonly length: number;
  private readonly dx: number;
  private readonly dz: number;
  private readonly yaw: number;
  constructor(
    private readonly x0: number,
    private readonly z0: number,
    x1: number,
    z1: number,
  ) {
    this.length = Math.hypot(x1 - x0, z1 - z0);
    this.dx = (x1 - x0) / (this.length || 1);
    this.dz = (z1 - z0) / (this.length || 1);
    this.yaw = yawFromTangent(this.dx, this.dz);
  }
  sample(s: number, out: PathSample) {
    const t = Math.min(Math.max(s, 0), this.length);
    out.x = this.x0 + this.dx * t;
    out.z = this.z0 + this.dz * t;
    out.yaw = this.yaw;
    out.curvature = 0;
    return out;
  }
}

type P = [number, number];

/** Cubic Bezier sampled through an arc-length lookup table. */
export class BezierPath implements LocalPath {
  readonly length: number;
  private readonly ts: Float64Array;
  private readonly ss: Float64Array;
  constructor(
    private readonly p0: P,
    private readonly p1: P,
    private readonly p2: P,
    private readonly p3: P,
    resolution = 256,
  ) {
    this.ts = new Float64Array(resolution + 1);
    this.ss = new Float64Array(resolution + 1);
    let px = p0[0],
      pz = p0[1],
      acc = 0;
    for (let i = 0; i <= resolution; i++) {
      const t = i / resolution;
      const x = this.bx(t),
        z = this.bz(t);
      if (i > 0) acc += Math.hypot(x - px, z - pz);
      this.ts[i] = t;
      this.ss[i] = acc;
      px = x;
      pz = z;
    }
    this.length = acc;
  }
  private bx(t: number) {
    const u = 1 - t;
    return u * u * u * this.p0[0] + 3 * u * u * t * this.p1[0] + 3 * u * t * t * this.p2[0] + t * t * t * this.p3[0];
  }
  private bz(t: number) {
    const u = 1 - t;
    return u * u * u * this.p0[1] + 3 * u * u * t * this.p1[1] + 3 * u * t * t * this.p2[1] + t * t * t * this.p3[1];
  }
  private d1(t: number, i: 0 | 1) {
    const u = 1 - t;
    const a = this.p0[i],
      b = this.p1[i],
      c = this.p2[i],
      d = this.p3[i];
    return 3 * u * u * (b - a) + 6 * u * t * (c - b) + 3 * t * t * (d - c);
  }
  private d2(t: number, i: 0 | 1) {
    const u = 1 - t;
    const a = this.p0[i],
      b = this.p1[i],
      c = this.p2[i],
      d = this.p3[i];
    return 6 * u * (c - 2 * b + a) + 6 * t * (d - 2 * c + b);
  }
  /** Map arc length to spline parameter t. */
  tAt(s: number) {
    const ss = this.ss;
    if (s <= 0) return 0;
    if (s >= this.length) return 1;
    let lo = 0,
      hi = ss.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (ss[mid] < s) lo = mid;
      else hi = mid;
    }
    const f = (s - ss[lo]) / (ss[hi] - ss[lo] || 1);
    return this.ts[lo] + f * (this.ts[hi] - this.ts[lo]);
  }
  sample(s: number, out: PathSample) {
    const t = this.tAt(s);
    out.x = this.bx(t);
    out.z = this.bz(t);
    const dx = this.d1(t, 0),
      dz = this.d1(t, 1);
    const ddx = this.d2(t, 0),
      ddz = this.d2(t, 1);
    out.yaw = yawFromTangent(dx, dz);
    const v2 = dx * dx + dz * dz;
    out.curvature = v2 > 1e-9 ? (dz * ddx - dx * ddz) / Math.pow(v2, 1.5) : 0;
    return out;
  }
}

/** Kappa for a circle-approximating cubic Bezier quarter arc. */
export const BEZIER_ARC_K = 0.5522847498;
