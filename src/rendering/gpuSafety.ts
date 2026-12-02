// GPU safety: keeps the experience inside what the machine's GPU can sustain, and recovers
// when the graphics driver resets.
//
// - Integrated / mobile GPUs (Qualcomm Adreno, Intel, Mali, software renderers) start with
//   lighter caps: render scale 1, no MSAA, small shadow maps, fewer lamp lights.
// - When the WebGL context is lost (Windows resets the GPU if a frame takes too long), the
//   canvas is rebuilt one safety level lower instead of showing a dead screen. The level is
//   remembered for 12 hours so the next reload does not crash the driver again.
// - Add ?gpu=reset to the URL to clear the remembered level.

import { create } from 'zustand';

export interface GpuCaps {
  maxDpr: number;
  multisampling: number;
  shadowMapSize: number;
  shadows: boolean;
  bloom: boolean;
  practicalPool: number;
}

const KEY = 'inevitable.gpuSafety';
const TTL_MS = 12 * 60 * 60 * 1000;
const MAX_LEVEL = 2;
/** After this many driver resets in one page session we stop rebuilding and explain instead. */
const MAX_RECOVERIES = 3;

export function webgl2Available() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function detectRenderer(): string {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return '';
  }
}

export function isWeakGpu(renderer: string) {
  return /adreno|mali|powervr|intel|microsoft basic|swiftshader|llvmpipe|software|softpipe/i.test(renderer);
}

export function capsFor(weak: boolean, level: number): GpuCaps {
  const caps: GpuCaps = { maxDpr: 3, multisampling: 8, shadowMapSize: 4096, shadows: true, bloom: true, practicalPool: 12 };
  if (weak || level >= 1) Object.assign(caps, { maxDpr: 1, multisampling: 0, shadowMapSize: 512, practicalPool: 4 });
  if (level >= 2) Object.assign(caps, { maxDpr: 0.75, shadows: false, bloom: false, practicalPool: 2 });
  return caps;
}

function readLevel(): number {
  try {
    if (new URLSearchParams(window.location.search).get('gpu') === 'reset') {
      localStorage.removeItem(KEY);
      return 0;
    }
    const raw = localStorage.getItem(KEY);
    if (!raw) return 0;
    const v = JSON.parse(raw) as { level: number; t: number };
    if (Date.now() - v.t > TTL_MS) return 0;
    return Math.max(0, Math.min(MAX_LEVEL, v.level | 0));
  } catch {
    return 0;
  }
}

function writeLevel(level: number) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ level, t: Date.now() }));
  } catch {
    /* storage can be unavailable; the level then lasts for this page only */
  }
}

interface GpuState {
  renderer: string;
  weak: boolean;
  level: number;
  caps: GpuCaps;
  /** Bumped to rebuild the canvas with a fresh WebGL context. */
  canvasKey: number;
  recoveries: number;
  recovering: boolean;
  /** The browser refuses to create WebGL contexts (it disables WebGL after repeated GPU crashes). */
  blocked: boolean;
  /** Current adaptive render scale (devicePixelRatio actually used). */
  scale: number;
}

const isBrowser = typeof window !== 'undefined';
const renderer = isBrowser ? detectRenderer() : '';
const weak = isWeakGpu(renderer);
const level = isBrowser ? readLevel() : 0;

export const useGpu = create<GpuState>(() => ({
  renderer,
  weak,
  level,
  caps: capsFor(weak, level),
  canvasKey: 0,
  recoveries: 0,
  recovering: false,
  blocked: isBrowser ? !webgl2Available() : false,
  scale: 1,
}));

/** Called from the canvas' webglcontextlost handler. */
export function handleContextLost() {
  const s = useGpu.getState();
  if (s.recovering) return;
  const next = Math.min(MAX_LEVEL, s.level + 1);
  writeLevel(next);
  const recoveries = s.recoveries + 1;
  useGpu.setState({ level: next, caps: capsFor(s.weak, next), recovering: true, recoveries });
  // Give the driver a moment to come back, then build a new canvas (new context).
  window.setTimeout(() => {
    if (recoveries > MAX_RECOVERIES || !webgl2Available()) {
      useGpu.setState({ recovering: false, blocked: true });
      return;
    }
    useGpu.setState((g) => ({ recovering: false, canvasKey: g.canvasKey + 1 }));
  }, 1500);
}

export function resetGpuSafety() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  useGpu.setState((g) => ({ level: 0, caps: capsFor(g.weak, 0) }));
}

/** Highest render scale allowed by the config, the GPU caps and the screen. */
export function maxRenderScale(configDpr: number, caps: GpuCaps) {
  const device = isBrowser ? Math.max(1, window.devicePixelRatio) : 1;
  return Math.min(configDpr, caps.maxDpr, device);
}

export const BLOCKED_MESSAGE =
  'Your browser has switched off graphics acceleration. Browsers do this after the GPU driver resets a few times. ' +
  'Fully quit and reopen the browser (paste chrome://restart or edge://restart into the address bar), then open this page again. ' +
  'It will come back at a lighter quality level. If it still fails, turn on "Use graphics acceleration when available" in the browser settings under System.';
