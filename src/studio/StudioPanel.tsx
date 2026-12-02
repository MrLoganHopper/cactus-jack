// Leva controls generated from the typed config + metadata, so every setting is editable
// without hand-wiring. Edits write to the store (live). Preset import / reset bumps
// configVersion and the panel resyncs from the store.

import { button, folder, useControls } from 'leva';
import { useEffect, useMemo } from 'react';
import { FIELD_META, NUMERIC_OPTION_PATHS, type NumberMeta, type OptionsMeta } from '../config/meta';
import type { ConfigGroupKey, ModuleId } from '../config/types';
import { ARCHETYPES } from '../config/types';
import { isPlainObject } from '../config/validate';
import { requestCapture } from '../rendering/RenderDriver';
import { runtime } from '../simulation/runtime';
import type { Exit } from '../simulation/segments';
import { useStore } from '../state/store';

const HEX = /^#[0-9a-f]{6}$/i;
const QUALITY_BUNDLES = {
  low: { dpr: 1, shadows: false, shadowMapSize: 512, multisampling: 0 },
  medium: { dpr: 1.5, shadows: true, shadowMapSize: 1024, multisampling: 4 },
  high: { dpr: 2, shadows: true, shadowMapSize: 2048, multisampling: 8 },
} as const;

const levaKey = (rel: string) => rel.replace(/\./g, '_');

function normalize(full: string, v: unknown, template: unknown): unknown {
  if (Array.isArray(template)) {
    if (Array.isArray(v)) return v.map(Number);
    if (isPlainObject(v)) return [Number(v.x), Number(v.y), Number(v.z)];
  }
  if (typeof template === 'string' && HEX.test(template) && typeof v === 'string') return v.slice(0, 7).toUpperCase();
  if (NUMERIC_OPTION_PATHS.has(full)) return Number(v);
  return v;
}

function onEdit(full: string, value: unknown, template: unknown) {
  const s = useStore.getState();
  const v = normalize(full, value, template);
  if (full === 'quality.preset' && typeof v === 'string' && v in QUALITY_BUNDLES) {
    const b = QUALITY_BUNDLES[v as keyof typeof QUALITY_BUNDLES];
    const c = s.config;
    s.replaceConfig({
      ...c,
      quality: { ...c.quality, preset: v as 'low' | 'medium' | 'high', dpr: b.dpr, shadows: b.shadows, shadowMapSize: b.shadowMapSize },
      post: { ...c.post, multisampling: b.multisampling },
    });
    useStore.setState({ needsRegen: s.needsRegen });
    return;
  }
  s.setConfigPath(full, v);
}

type Schema = Record<string, unknown>;

function buildSchema(group: string, obj: Record<string, unknown>, prefix = ''): Schema {
  const schema: Schema = {};
  for (const [k, v] of Object.entries(obj)) {
    const rel = prefix ? `${prefix}.${k}` : k;
    const full = `${group}.${rel}`;
    if (isPlainObject(v)) {
      if (Object.keys(v).length === 0) continue; // free-form records (materialOverrides): edit via JSON
      schema[k] = folder(buildSchema(group, v, rel) as never, { collapsed: true });
      continue;
    }
    const meta = FIELD_META[full];
    const onChange = (val: unknown, _path: string, ctx: { initial: boolean }) => {
      if (!ctx.initial) onEdit(full, val, v);
    };
    const base = { label: k, onChange, transient: true };
    if (meta && 'options' in meta) {
      const opts = (meta as OptionsMeta).options;
      schema[levaKey(rel)] = NUMERIC_OPTION_PATHS.has(full)
        ? { ...base, value: String(v), options: opts }
        : { ...base, value: v, options: opts };
    } else if (typeof v === 'number') {
      const m = meta as NumberMeta | undefined;
      schema[levaKey(rel)] = m ? { ...base, value: v, min: m.min, max: m.max, step: m.step } : { ...base, value: v, step: 0.01 };
    } else if (Array.isArray(v)) {
      schema[levaKey(rel)] = { ...base, value: [...v], step: 0.01 };
    } else {
      schema[levaKey(rel)] = { ...base, value: v };
    }
  }
  return schema;
}

function flatten(obj: Record<string, unknown>, group: string, prefix = '', out: Record<string, unknown> = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const rel = prefix ? `${prefix}.${k}` : k;
    if (isPlainObject(v)) {
      if (Object.keys(v).length) flatten(v, group, rel, out);
    } else out[levaKey(rel)] = NUMERIC_OPTION_PATHS.has(`${group}.${rel}`) ? String(v) : Array.isArray(v) ? [...v] : v;
  }
  return out;
}

function useConfigFolder(group: ConfigGroupKey, title: string, order: number) {
  const version = useStore((s) => s.configVersion);
  const schema = useMemo(() => {
    const s = buildSchema(group, useStore.getState().config[group] as Record<string, unknown>);
    s[`↺ reset ${title.toLowerCase()}`] = button(() => useStore.getState().resetGroup(group));
    return s;
  }, [group, title]);
  const [, set] = useControls(title, () => schema as never, { collapsed: true, order }) as unknown as [unknown, (v: Record<string, unknown>) => void];
  useEffect(() => {
    if (version === 0) return;
    try {
      set(flatten(useStore.getState().config[group] as Record<string, unknown>, group));
    } catch (e) {
      console.warn('Leva resync failed for', group, e);
    }
  }, [version, group, set]);
}

const PREVIEW_OPTIONS = ['(full route)', ...ARCHETYPES, 'junction', 'connector'];

function useStudioActions() {
  useControls(
    'Studio',
    () => ({
      'pause / resume': button(() => useStore.setState((s) => ({ paused: !s.paused, started: true }))),
      'step 1 frame': button(() => {
        useStore.setState({ paused: true, started: true });
        if (runtime.controller.phase === 'ready') runtime.controller.start();
        runtime.stepOnce();
      }),
      'restart / regenerate': button(() => runtime.restart(true)),
      'jump to ending': button(() => {
        useStore.setState({ started: true, paused: false });
        runtime.jumpToEnding();
      }),
      preview: {
        value: '(full route)',
        options: PREVIEW_OPTIONS,
        label: 'preview module',
        onChange: (v: string, _p: string, ctx: { initial: boolean }) => {
          if (ctx.initial) return;
          useStore.setState({ started: true });
          if (v === '(full route)') runtime.restart(true);
          else runtime.startPreview(v as ModuleId, useStore.getState().studio.previewExit);
        },
        transient: true,
      },
      previewExit: {
        value: 'straight',
        options: ['straight', 'left', 'right'],
        label: 'preview exit',
        onChange: (v: Exit, _p: string, ctx: { initial: boolean }) => {
          if (ctx.initial) return;
          const st = useStore.getState().studio;
          useStore.getState().setStudio({ previewExit: v });
          if (st.preview === 'junction') runtime.startPreview('junction', v);
        },
        transient: true,
      },
      scrub: {
        value: 0,
        min: 0,
        max: 400,
        step: 0.25,
        label: 'scrub (m, pauses)',
        onChange: (v: number, _p: string, ctx: { initial: boolean }) => {
          if (ctx.initial) return;
          useStore.setState({ paused: true, started: true });
          runtime.scrub(v);
        },
        transient: true,
      },
      view: folder(
        {
          freeCamera: { value: false, label: 'free/orbit camera', onChange: (v: boolean) => useStore.getState().setStudio({ freeCamera: v }), transient: true },
          hideCabin: { value: false, label: 'hide cabin', onChange: (v: boolean) => useStore.getState().setStudio({ hideCabin: v }), transient: true },
          freezeTime: { value: false, label: 'freeze grain/shake', onChange: (v: boolean) => useStore.getState().setStudio({ freezeTime: v }), transient: true },
          infinite: { value: false, label: 'infinite drive (next restart)', onChange: (v: boolean) => useStore.getState().setStudio({ infinite: v }), transient: true },
        },
        { collapsed: false },
      ),
      debug: folder(
        {
          showPaths: { value: false, label: 'lane paths', onChange: (v: boolean) => useStore.getState().setStudio({ showPaths: v }), transient: true },
          showSockets: { value: false, label: 'sockets', onChange: (v: boolean) => useStore.getState().setStudio({ showSockets: v }), transient: true },
          showAxes: { value: false, label: 'world axes', onChange: (v: boolean) => useStore.getState().setStudio({ showAxes: v }), transient: true },
          showLightHelpers: { value: false, label: 'light helpers', onChange: (v: boolean) => useStore.getState().setStudio({ showLightHelpers: v }), transient: true },
        },
        { collapsed: true },
      ),
      'screenshot PNG': button(() => requestCapture(true)),
    }),
    { order: -10 },
  );
}

export function StudioPanel() {
  useStudioActions();
  useConfigFolder('post', 'Post', 0);
  useConfigFolder('camera', 'Camera', 1);
  useConfigFolder('cabin', 'Cabin', 1.5);
  useConfigFolder('audio', 'Audio', 9.5);
  useConfigFolder('lighting', 'Lighting', 2);
  useConfigFolder('atmosphere', 'Atmosphere', 3);
  useConfigFolder('materials', 'Materials', 4);
  useConfigFolder('drive', 'Vehicle', 5);
  useConfigFolder('route', 'Route (regen)', 6);
  useConfigFolder('world', 'World', 7);
  useConfigFolder('ending', 'Ending', 8);
  useConfigFolder('quality', 'Quality', 9);
  useConfigFolder('assets', 'Assets', 10);
  return null;
}

