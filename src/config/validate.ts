import { DEFAULT_CONFIG, SCHEMA_VERSION } from './defaults';
import { FIELD_META, NUMERIC_OPTION_PATHS, type NumberMeta, type OptionsMeta } from './meta';
import type { Config } from './types';

export interface ValidationResult {
  ok: boolean;
  config: Config | null;
  errors: string[];
  warnings: string[];
}

const HEX6 = /^#[0-9a-f]{6}$/i;
const HEX = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i;

export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function cloneConfig<T>(c: T): T {
  return JSON.parse(JSON.stringify(c)) as T;
}

function normalizeHex(v: string): string {
  if (v.length === 4) v = '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
  return v.toUpperCase();
}

function mergeValue(
  template: unknown,
  incoming: unknown,
  path: string,
  errors: string[],
  warnings: string[],
): unknown {
  if (incoming === undefined) return cloneConfig(template);
  const meta = FIELD_META[path];

  if (typeof template === 'number') {
    if (typeof incoming !== 'number' || !Number.isFinite(incoming)) {
      errors.push(`${path}: expected a finite number, got ${JSON.stringify(incoming)}`);
      return template;
    }
    if (NUMERIC_OPTION_PATHS.has(path) && meta && 'options' in meta) {
      const opts = (meta as OptionsMeta).options.map(Number);
      if (!opts.includes(incoming)) {
        const nearest = opts.reduce((a, b) => (Math.abs(b - incoming) < Math.abs(a - incoming) ? b : a));
        warnings.push(`${path}: ${incoming} is not one of ${opts.join(', ')}; using ${nearest}`);
        return nearest;
      }
      return incoming;
    }
    if (meta && 'min' in meta) {
      const m = meta as NumberMeta;
      let v = m.integer ? Math.round(incoming) : incoming;
      if (v < m.min || v > m.max) {
        const clamped = Math.min(m.max, Math.max(m.min, v));
        warnings.push(`${path}: ${incoming} outside [${m.min}, ${m.max}]; clamped to ${clamped}`);
        v = clamped;
      }
      return v;
    }
    return incoming;
  }

  if (typeof template === 'string') {
    if (typeof incoming !== 'string') {
      errors.push(`${path}: expected a string, got ${JSON.stringify(incoming)}`);
      return template;
    }
    if (HEX6.test(template)) {
      if (!HEX.test(incoming)) {
        errors.push(`${path}: expected a hex color like #14263D, got "${incoming}"`);
        return template;
      }
      return normalizeHex(incoming);
    }
    if (meta && 'options' in meta && !(meta as OptionsMeta).options.includes(incoming)) {
      errors.push(`${path}: "${incoming}" is not one of ${(meta as OptionsMeta).options.join(', ')}`);
      return template;
    }
    return incoming;
  }

  if (typeof template === 'boolean') {
    if (typeof incoming !== 'boolean') {
      errors.push(`${path}: expected true/false, got ${JSON.stringify(incoming)}`);
      return template;
    }
    return incoming;
  }

  if (Array.isArray(template)) {
    if (
      !Array.isArray(incoming) ||
      incoming.length !== template.length ||
      !incoming.every((x) => typeof x === 'number' && Number.isFinite(x))
    ) {
      errors.push(`${path}: expected an array of ${template.length} numbers`);
      return cloneConfig(template);
    }
    return [...incoming];
  }

  if (isPlainObject(template)) {
    if (!isPlainObject(incoming)) {
      errors.push(`${path}: expected an object`);
      return cloneConfig(template);
    }
    // Free-form string records (e.g. materialOverrides) have an empty template.
    if (Object.keys(template).length === 0) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(incoming)) {
        if (typeof v === 'string') out[k] = v;
        else warnings.push(`${path}.${k}: ignored non-string value`);
      }
      return out;
    }
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(template)) {
      out[key] = mergeValue(template[key], incoming[key], path ? `${path}.${key}` : key, errors, warnings);
    }
    for (const key of Object.keys(incoming)) {
      if (!(key in template)) warnings.push(`${path ? path + '.' : ''}${key}: unknown field ignored`);
    }
    return out;
  }
  return cloneConfig(template);
}

/**
 * Merge a (possibly partial) preset onto a base config (defaults by default).
 * Atomic: if any error is found, config is null and nothing should be applied.
 * Out-of-range numbers are clamped with a warning; unknown fields are ignored with a warning.
 */
export function mergeConfig(partial: unknown, base: Config = DEFAULT_CONFIG): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isPlainObject(partial)) {
    return { ok: false, config: null, errors: ['Preset must be a JSON object'], warnings };
  }
  const sv = partial.schemaVersion;
  if (sv === undefined) warnings.push(`schemaVersion missing; assuming ${SCHEMA_VERSION}`);
  else if (typeof sv !== 'number' || !Number.isInteger(sv)) errors.push('schemaVersion must be an integer');
  else if (sv > SCHEMA_VERSION) errors.push(`schemaVersion ${sv} is newer than supported (${SCHEMA_VERSION})`);

  const merged = mergeValue(base, partial, '', errors, warnings) as Config;
  merged.schemaVersion = SCHEMA_VERSION;
  if (typeof partial.name === 'string') merged.name = partial.name;

  const r = merged.route;
  if (r.minSegmentsBetweenJunctions > r.maxSegmentsBetweenJunctions) {
    warnings.push('route.minSegmentsBetweenJunctions > max; swapping');
    [r.minSegmentsBetweenJunctions, r.maxSegmentsBetweenJunctions] = [r.maxSegmentsBetweenJunctions, r.minSegmentsBetweenJunctions];
  }
  const w = merged.world;
  if (w.connectorFadeAt >= w.connectorLength) {
    warnings.push('world.connectorFadeAt must be < connectorLength; clamped');
    w.connectorFadeAt = Math.max(5, w.connectorLength - 5);
  }
  if (w.laneOffset + merged.drive.maxLateralOffset > w.roadWidth / 2) {
    warnings.push('lane offset + max lateral offset exceeds half road width; car may leave asphalt');
  }

  if (errors.length) return { ok: false, config: null, errors, warnings };
  return { ok: true, config: merged, errors, warnings };
}

export function parsePresetJson(text: string, base: Config = DEFAULT_CONFIG): ValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { ok: false, config: null, errors: [`Invalid JSON: ${(e as Error).message}`], warnings: [] };
  }
  return mergeConfig(parsed, base);
}

export function serializeConfig(c: Config): string {
  return JSON.stringify(c, null, 2);
}

/** Read a nested value by dotted path. */
export function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (isPlainObject(o) ? o[k] : undefined), obj);
}

/** Immutable set by dotted path (structural sharing). */
export function setPath<T>(obj: T, path: string, value: unknown): T {
  const keys = path.split('.');
  const rec = (o: unknown, idx: number): unknown => {
    const src = (isPlainObject(o) ? o : {}) as Record<string, unknown>;
    if (idx === keys.length - 1) return { ...src, [keys[idx]]: value };
    return { ...src, [keys[idx]]: rec(src[keys[idx]], idx + 1) };
  };
  return rec(obj, 0) as T;
}
