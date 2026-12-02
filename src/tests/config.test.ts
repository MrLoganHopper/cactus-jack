import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../config/defaults';
import { BUILTIN_PRESETS } from '../config/presets';
import { cloneConfig, mergeConfig, parsePresetJson, serializeConfig, setPath } from '../config/validate';
import defaultJson from '../config/presets/default.json';

describe('configuration validation', () => {
  it('defaults validate cleanly', () => {
    const r = mergeConfig(DEFAULT_CONFIG);
    expect(r.ok).toBe(true);
    expect(r.warnings).toEqual([]);
    expect(r.config).toEqual(DEFAULT_CONFIG);
  });
  it('default.json matches DEFAULT_CONFIG (re-export from Studio after changing defaults.ts)', () => {
    expect(defaultJson).toEqual(DEFAULT_CONFIG);
  });
  it('all built-in presets validate', () => {
    for (const [name, p] of Object.entries(BUILTIN_PRESETS)) {
      const r = mergeConfig(p);
      expect(r.errors, name).toEqual([]);
      expect(r.ok).toBe(true);
    }
  });
  it('merges partial overrides onto defaults without mutating them', () => {
    const before = cloneConfig(DEFAULT_CONFIG);
    const r = mergeConfig({ schemaVersion: 1, drive: { cruiseSpeed: 22 } });
    expect(r.config!.drive.cruiseSpeed).toBe(22);
    expect(r.config!.drive.turnSpeed).toBe(DEFAULT_CONFIG.drive.turnSpeed);
    expect(DEFAULT_CONFIG).toEqual(before);
  });
  it('clamps out-of-range values with a warning', () => {
    const r = mergeConfig({ schemaVersion: 1, drive: { cruiseSpeed: 999 } });
    expect(r.ok).toBe(true);
    expect(r.config!.drive.cruiseSpeed).toBe(60);
    expect(r.warnings.some((w) => w.includes('drive.cruiseSpeed'))).toBe(true);
  });
  it('ignores unknown fields with a warning', () => {
    const r = mergeConfig({ schemaVersion: 1, bogus: 1, drive: { warp: 9 } });
    expect(r.ok).toBe(true);
    expect(r.warnings.filter((w) => w.includes('unknown')).length).toBe(2);
  });
  it('rejects type errors atomically', () => {
    const r = mergeConfig({ schemaVersion: 1, drive: { cruiseSpeed: 'fast' }, atmosphere: { fogColor: 'blue' } });
    expect(r.ok).toBe(false);
    expect(r.config).toBeNull();
    expect(r.errors.length).toBe(2);
  });
  it('rejects invalid JSON and future schema versions', () => {
    expect(parsePresetJson('{nope').ok).toBe(false);
    expect(mergeConfig({ schemaVersion: 99 }).ok).toBe(false);
  });
  it('export/import round-trips exactly', () => {
    const edited = setPath(setPath(DEFAULT_CONFIG, 'post.grainAmount', 0.77), 'lighting.headlightLeft.color', '#ABCDEF');
    const r = parsePresetJson(serializeConfig(edited));
    expect(r.ok).toBe(true);
    expect(r.config).toEqual(edited);
  });
});
