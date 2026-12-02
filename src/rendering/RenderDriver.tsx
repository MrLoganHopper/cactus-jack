// Frame orchestration:
//   priority -2: reset renderer stats, advance the fixed-step simulation
//   priority  1: EffectComposer renders (when post is enabled)
//   priority  2: render directly when post is off, update fade, capture screenshots, sample stats
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { audio } from '../audio/AudioEngine';
import { runtime } from '../simulation/runtime';
import { useStore } from '../state/store';
import { lampCount } from '../world/lamps';

export const diagnostics = { fps: 0, frameMs: 0, calls: 0, triangles: 0, geometries: 0, textures: 0, lamps: 0, steps: 0 };

let fadeEl: HTMLDivElement | null = null;
export function registerFadeElement(el: HTMLDivElement | null) {
  fadeEl = el;
}

let acc = 0;
let frames = 0;

let captureRequest: { clean: boolean; framesToWait: number } | null = null;
export function requestCapture(clean = true) {
  captureRequest = { clean, framesToWait: clean ? 2 : 0 };
  if (clean) useStore.getState().setStudio({ cleanCapture: true });
}

function downloadDataUrl(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
}

export function RenderDriver() {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    gl.info.autoReset = false;
  }, [gl]);

  useFrame((_, delta) => {
    gl.info.reset();
    const s = useStore.getState();
    runtime.update(delta, s.paused || !s.started);
    audio.update(s.config.audio, runtime.controller.endingStage === 'hold', delta);
  }, -2);

  useFrame((state, delta) => {
    const s = useStore.getState();
    if (!s.config.post.enabled) gl.render(state.scene, state.camera);
    if (fadeEl) fadeEl.style.opacity = String(runtime.controller.fade);

    if (captureRequest) {
      if (captureRequest.framesToWait > 0) captureRequest.framesToWait--;
      else {
        // Read back in the same task as the composited render: no preserveDrawingBuffer needed.
        const url = gl.domElement.toDataURL('image/png');
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        downloadDataUrl(url, `inevitable-${s.config.name}-${stamp}.png`);
        if (captureRequest.clean) s.setStudio({ cleanCapture: false });
        captureRequest = null;
      }
    }

    acc += delta;
    frames++;
    if (acc >= 0.5) {
      diagnostics.fps = frames / acc;
      diagnostics.frameMs = (acc / frames) * 1000;
      acc = 0;
      frames = 0;
    }
    diagnostics.calls = gl.info.render.calls;
    diagnostics.triangles = gl.info.render.triangles;
    diagnostics.geometries = gl.info.memory.geometries;
    diagnostics.textures = gl.info.memory.textures;
    diagnostics.lamps = lampCount();
    diagnostics.steps = runtime.stepsLastFrame;
  }, 2);
  return null;
}
