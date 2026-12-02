import { describe, expect, it } from 'vitest';
import { hashSeed, mulberry32, randInt, weightedPick } from '../simulation/prng';

describe('PRNG', () => {
  it('is deterministic for a seed', () => {
    const a = mulberry32(42), b = mulberry32(42);
    const sa = Array.from({ length: 20 }, () => a());
    const sb = Array.from({ length: 20 }, () => b());
    expect(sa).toEqual(sb);
    expect(sa.every((v) => v >= 0 && v < 1)).toBe(true);
  });
  it('differs across seeds', () => {
    expect(mulberry32(1)()).not.toEqual(mulberry32(2)());
  });
  it('hashSeed is stable and order sensitive', () => {
    expect(hashSeed(42, 'block', 1, 'LS')).toBe(hashSeed(42, 'block', 1, 'LS'));
    expect(hashSeed(42, 'block', 1, 'LS')).not.toBe(hashSeed(42, 'block', 1, 'SL'));
  });
  it('randInt stays within bounds and weightedPick respects zero weights', () => {
    const r = mulberry32(7);
    for (let i = 0; i < 500; i++) {
      const v = randInt(r, 2, 3);
      expect(v === 2 || v === 3).toBe(true);
      expect(weightedPick(r, ['a', 'b'], (x) => (x === 'a' ? 0 : 1))).toBe('b');
    }
    expect(weightedPick(r, ['a'], () => 0)).toBeNull();
  });
});
