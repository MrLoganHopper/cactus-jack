import { describe, expect, it } from 'vitest';
import { fitFov } from '../rendering/fitFov';

const hfov = (v: number, a: number) => (2 * Math.atan(Math.tan((v * Math.PI) / 360) * a) * 180) / Math.PI;

describe('fitFov', () => {
  it('keeps the designed fov at and above the design aspect', () => {
    expect(fitFov(65, 16 / 9, 16 / 9)).toBe(65);
    expect(fitFov(65, 21 / 9, 16 / 9)).toBe(65);
  });
  it('keeps the designed horizontal view on taller windows', () => {
    for (const a of [4 / 3, 1, 9 / 16]) expect(hfov(fitFov(65, a, 16 / 9), a)).toBeCloseTo(hfov(65, 16 / 9), 6);
  });
  it('is off at fitAspect 0', () => expect(fitFov(65, 0.5, 0)).toBe(65));
});
