import { describe, expect, it } from 'vitest';
import { levelAt } from '../vehicle/ignition';

describe('ignition', () => {
  it('everything is dark before the key turns', () => {
    for (const g of ['dash', 'head', 'radio'] as const) expect(levelAt(g, 0)).toBe(0);
  });
  it('comes on in order: dash, then headlights, then radio', () => {
    expect(levelAt('dash', 0.4)).toBeGreaterThan(0);
    expect(levelAt('head', 0.4)).toBe(0);
    expect(levelAt('head', 1.5)).toBe(1);
    expect(levelAt('radio', 1.3)).toBe(0);
    expect(levelAt('radio', 2)).toBe(1);
  });
  it('the headlights flicker (go dark again) before settling', () => {
    const samples = Array.from({ length: 60 }, (_, i) => levelAt('head', 1.1 + i * 0.006));
    const firstOn = samples.findIndex((v) => v > 0.5);
    expect(samples.slice(firstOn).some((v) => v < 0.2)).toBe(true);
    expect(levelAt('head', 3)).toBe(1);
  });
  it('the dash dims while cranking and is full after the engine catches', () => {
    expect(levelAt('dash', 0.7)).toBeLessThan(0.7);
    expect(levelAt('dash', 1.2)).toBe(1);
  });
});
