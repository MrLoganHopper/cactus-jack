// UI + configuration state (Zustand). Continuously changing values (pose, distance,
// steering, clocks) live in the simulation runtime, never here.

import { create } from 'zustand';
import { DEFAULT_CONFIG } from '../config/defaults';
import { requiresRegeneration } from '../config/meta';
import { BOOT_PRESET, BUILTIN_PRESETS } from '../config/presets';
import type { Config, ConfigGroupKey, ModuleId } from '../config/types';
import { cloneConfig, getPath, mergeConfig, setPath } from '../config/validate';
import type { Phase, WorldMode } from '../simulation/controller';
import type { RouteNode } from '../simulation/planner';
import type { Exit } from '../simulation/segments';

export type AppMode = 'experience' | 'studio';

export interface StudioState {
  preview: ModuleId | null;
  previewExit: Exit;
  freeCamera: boolean;
  showPaths: boolean;
  showSockets: boolean;
  showAxes: boolean;
  showLightHelpers: boolean;
  hideCabin: boolean;
  freezeTime: boolean;
  infinite: boolean;
  showDiagnostics: boolean;
  cleanCapture: boolean;
}

export interface AppState {
  mode: AppMode;
  config: Config;
  /** Bumped when the whole config is replaced (preset import/reset) so Studio controls resync. */
  configVersion: number;
  needsRegen: boolean;
  started: boolean;
  paused: boolean;
  phase: Phase;
  worldMode: WorldMode;
  activeNodes: RouteNode[];
  runId: number;
  studio: StudioState;
  /** Session-only object URLs for locally uploaded GLBs (never exported). */
  sessionAssetUrls: Record<string, string>;
  warnings: string[];
  fatal: string | null;

  setConfigPath: (path: string, value: unknown) => void;
  replaceConfig: (c: Config) => void;
  resetGroup: (g: ConfigGroupKey) => void;
  setStudio: (p: Partial<StudioState>) => void;
  warn: (msg: string) => void;
  clearWarnings: () => void;
}

function bootConfig(): Config {
  const r = mergeConfig(BUILTIN_PRESETS[BOOT_PRESET]);
  return r.config ?? cloneConfig(DEFAULT_CONFIG);
}

const mode: AppMode =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('mode') === 'studio' ? 'studio' : 'experience';

export const useStore = create<AppState>((set, get) => ({
  mode,
  config: bootConfig(),
  configVersion: 0,
  needsRegen: false,
  started: false,
  paused: false,
  phase: 'ready',
  worldMode: 'road',
  activeNodes: [],
  runId: 0,
  studio: {
    preview: null,
    previewExit: 'straight',
    freeCamera: false,
    showPaths: false,
    showSockets: false,
    showAxes: false,
    showLightHelpers: false,
    hideCabin: false,
    freezeTime: false,
    infinite: false,
    showDiagnostics: true,
    cleanCapture: false,
  },
  sessionAssetUrls: {},
  warnings: [],
  fatal: null,

  setConfigPath: (path, value) => {
    const cur = get().config;
    const prev = getPath(cur, path);
    if (JSON.stringify(prev) === JSON.stringify(value)) return;
    set({
      config: setPath(cur, path, value),
      needsRegen: get().needsRegen || requiresRegeneration(path),
    });
  },
  replaceConfig: (c) => set((s) => ({ config: c, configVersion: s.configVersion + 1, needsRegen: true })),
  resetGroup: (g) => {
    const cur = get().config;
    set((s) => ({
      config: { ...cur, [g]: cloneConfig(DEFAULT_CONFIG[g]) },
      configVersion: s.configVersion + 1,
      needsRegen: true,
    }));
  },
  setStudio: (p) => set((s) => ({ studio: { ...s.studio, ...p } })),
  warn: (msg) => {
    if (get().warnings.includes(msg)) return;
    console.warn('[inevitable]', msg);
    set((s) => ({ warnings: [...s.warnings.slice(-30), msg] }));
  },
  clearWarnings: () => set({ warnings: [] }),
}));

export const getConfig = () => useStore.getState().config;
