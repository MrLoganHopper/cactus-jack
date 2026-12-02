import { describe, expect, it } from 'vitest';
import { RideModel, jointInCell, type RideParams } from '../vehicle/ride';

const P: RideParams = { intensity: 1, hz: 1.4, damping: 0.32, roughness: 1, vibration: 1, joints: 1, headBob: 1, lean: 1, sway: 1, cruiseSpeed: 18 };

function drive(p: RideParams, seconds: number, brakeAt = -1) {
  const m = new RideModel();
  let s = 0,
    speed = 18,
    maxAbs = { y: 0, pitch: 0, roll: 0 },
    minPitch = 0;
  const dt = 1 / 60;
  for (let i = 0; i < seconds * 60; i++) {
    const t = i * dt;
    if (brakeAt >= 0 && t > brakeAt && t < brakeAt + 2) speed = Math.max(0, speed - 3.5 * dt);
    s += speed * dt;
    const o = m.update(dt, s, speed, 0, p);
    for (const v of Object.values(o)) expect(Number.isFinite(v)).toBe(true);
    maxAbs = { y: Math.max(maxAbs.y, Math.abs(o.bodyY)), pitch: Math.max(maxAbs.pitch, Math.abs(o.bodyPitch)), roll: Math.max(maxAbs.roll, Math.abs(o.bodyRoll)) };
    if (t > brakeAt && t < brakeAt + 2) minPitch = Math.min(minPitch, o.bodyPitch);
  }
  return { maxAbs, minPitch };
}

describe('ride model', () => {
  it('stays within believable car motion on a normal road', () => {
    const { maxAbs } = drive(P, 60);
    expect(maxAbs.y).toBeLessThan(0.03); // under 3 cm of bounce
    expect(maxAbs.pitch).toBeLessThan((0.8 * Math.PI) / 180);
    expect(maxAbs.roll).toBeLessThan((0.6 * Math.PI) / 180);
    expect(maxAbs.y).toBeGreaterThan(0.002); // and it does move
  });
  it('dives the nose under braking', () => {
    const { minPitch } = drive(P, 40, 30);
    expect(minPitch).toBeLessThan((-0.3 * Math.PI) / 180);
  });
  it('is perfectly still at zero intensity and deterministic otherwise', () => {
    const zero = drive({ ...P, intensity: 0 }, 10).maxAbs;
    expect(zero).toEqual({ y: 0, pitch: 0, roll: 0 });
    expect(drive(P, 10)).toEqual(drive(P, 10));
  });
  it('ignores scrubs and restarts instead of treating them as huge bumps', () => {
    const m = new RideModel();
    m.update(1 / 60, 10, 18, 0, P);
    const o = m.update(1 / 60, 500, 18, 0, P);
    expect(Math.abs(o.bodyY)).toBeLessThan(0.001);
  });
  it('keeps lane changes calm: no sway or lean from steering alone', () => {
    const m = new RideModel();
    let s = 0,
      maxX = 0,
      maxRoll = 0;
    const dt = 1 / 60;
    for (let i = 0; i < 300; i++) {
      s += 18 * dt;
      // straight road, no curvature: whatever the arrow keys do, the body stays level
      const o = m.update(dt, s, 18, 0, { ...P, roughness: 0, vibration: 0, joints: 0 });
      maxX = Math.max(maxX, Math.abs(o.camX));
      maxRoll = Math.max(maxRoll, Math.abs(o.bodyRoll));
    }
    expect(maxX).toBeLessThan(1e-6);
    expect(maxRoll).toBeLessThan(1e-6);
  });

  it('sways the head outward in a curve', () => {
    const m = new RideModel();
    let s = 0,
      minX = 0;
    const dt = 1 / 60;
    for (let i = 0; i < 240; i++) {
      s += 12 * dt;
      const o = m.update(dt, s, 12, i > 30 ? 1 / 30 : 0, { ...P, roughness: 0, vibration: 0, joints: 0 });
      minX = Math.max(minX, o.camX);
    }
    expect(minX).toBeGreaterThan(0.01); // turning left pushes the head right
  });

  it('places expansion joints sparsely', () => {
    let n = 0;
    for (let c = 0; c < 1000; c++) if (jointInCell(c) !== null) n++;
    expect(n).toBeGreaterThan(450);
    expect(n).toBeLessThan(750);
  });
});
