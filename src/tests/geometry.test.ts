import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../config/defaults';
import { composePose, footprintsOverlap, localToWorld, makeFootprint, normalizeAngle, worldToLocal } from '../simulation/math';
import { makeSample } from '../simulation/paths';
import { exitSocketLocal, geometryFromConfig, localPath, turnRadius, segmentDefinition } from '../simulation/segments';

const g = geometryFromConfig(DEFAULT_CONFIG);

describe('socket transform math', () => {
  it('straight module exit is (0,0,-180) at yaw 0', () => {
    const d = segmentDefinition('open', g);
    expect(d.exits.straight).toEqual({ position: [0, 0, -180], yaw: 0 });
  });
  it('left turn yaw is positive and points toward -X', () => {
    const p = composePose({ x: 0, z: 0, yaw: 0 }, exitSocketLocal('junction', 'left', g));
    expect(p.yaw).toBeCloseTo(Math.PI / 2);
    const ahead = composePose(p, { x: 0, z: -10, yaw: 0 });
    expect(ahead.x).toBeLessThan(p.x);
  });
  it('composes through rotated junctions (four lefts return to start heading)', () => {
    let pose = { x: 0, z: 0, yaw: 0 };
    for (let i = 0; i < 4; i++) pose = composePose(pose, exitSocketLocal('junction', 'left', g));
    expect(normalizeAngle(pose.yaw)).toBeCloseTo(0);
    expect(pose.x).toBeCloseTo(0);
    expect(pose.z).toBeCloseTo(0);
  });
  it('local/world round trip', () => {
    const parent = { x: 12, z: -40, yaw: 1.1 };
    const w = localToWorld(parent, 3, -7, { x: 0, z: 0 });
    const l = worldToLocal(parent, w.x, w.z);
    expect(l.x).toBeCloseTo(3);
    expect(l.z).toBeCloseTo(-7);
  });
  it('footprint overlap', () => {
    const a = makeFootprint({ x: 0, z: 0, yaw: 0 }, -5, 5, -100, 0);
    const b = makeFootprint({ x: 0, z: -50, yaw: Math.PI / 2 }, -5, 5, -100, 0);
    const c = makeFootprint({ x: 50, z: 0, yaw: 0 }, -5, 5, -100, 0);
    expect(footprintsOverlap(a, b)).toBe(true);
    expect(footprintsOverlap(a, c)).toBe(false);
  });
});

describe('junction paths', () => {
  for (const exit of ['left', 'straight', 'right'] as const) {
    it(`${exit}: endpoints and tangents match lane sockets`, () => {
      const p = localPath('junction', exit, g);
      const s0 = p.sample(0, makeSample());
      const s1 = p.sample(p.length, makeSample());
      expect(s0.x).toBeCloseTo(g.laneOffset);
      expect(s0.z).toBeCloseTo(0);
      expect(s0.yaw).toBeCloseTo(0);
      const sock = exitSocketLocal('junction', exit, g);
      expect(normalizeAngle(s1.yaw - sock.yaw)).toBeCloseTo(0, 5);
      // lane endpoint = socket + right(yaw) * laneOffset
      expect(s1.x).toBeCloseTo(sock.x + Math.cos(sock.yaw) * g.laneOffset, 4);
      expect(s1.z).toBeCloseTo(sock.z - Math.sin(sock.yaw) * g.laneOffset, 4);
    });
  }
  it('turn radii are within the 12–18 m target and lengths approximate a quarter circle', () => {
    for (const e of ['left', 'right'] as const) {
      const r = turnRadius(e, g);
      expect(r).toBeGreaterThanOrEqual(12);
      expect(r).toBeLessThanOrEqual(18);
      expect(localPath('junction', e, g).length / ((Math.PI / 2) * r)).toBeCloseTo(1, 2);
    }
  });
  it('is arc-length parameterized and tangent continuous', () => {
    const p = localPath('junction', 'left', g);
    const a = makeSample(), b = makeSample();
    const ds = 0.25;
    for (let s = 0; s + ds <= p.length; s += ds) {
      p.sample(s, a);
      p.sample(s + ds, b);
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(ds, 2);
      expect(Math.abs(normalizeAngle(b.yaw - a.yaw))).toBeLessThan(0.05);
    }
  });
});
