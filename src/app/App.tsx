import { Canvas } from '@react-three/fiber';
import { Leva } from 'leva';
import { useEffect } from 'react';
import * as THREE from 'three';
import { audio } from '../audio/AudioEngine';
import { player } from '../audio/MusicPlayer';
import { clearInput, installInput } from '../simulation/input';
import { runtime } from '../simulation/runtime';
import { preloadEngineStart } from '../audio/EngineStart';
import { useStore } from '../state/store';
import { BLOCKED_MESSAGE, maxRenderScale, useGpu } from '../rendering/gpuSafety';
import { ignitionOn } from '../vehicle/ignition';
import { StudioOverlay } from '../studio/StudioOverlay';
import { StudioPanel } from '../studio/StudioPanel';
import { FadeOverlay, FatalOverlay, PauseOverlay, RecoveringOverlay, StartOverlay } from './Overlays';
import { Scene } from './Scene';

export function App() {
  const mode = useStore((s) => s.mode);
  const fatal = useStore((s) => s.fatal);
  const quality = useStore((s) => s.config.quality);
  const gpu = useGpu();
  const engineUrl = useStore((s) => s.config.audio.engineStartUrl);
  useEffect(() => void preloadEngineStart(engineUrl), [engineUrl]);

  useEffect(() => {
    if (mode === 'studio') {
      // Studio boots driving (lights already on) so changes are visible immediately.
      ignitionOn();
      runtime.controller.start();
      useStore.setState({ started: true });
    }
    const dispose = installInput({
      isActive: () => {
        const s = useStore.getState();
        return s.started && !s.paused;
      },
      onPause: () => {
        const s = useStore.getState();
        if (!s.started) return;
        clearInput();
        const paused = !s.paused;
        if (s.config.audio.pauseWithExperience) {
          if (paused) player.suspend();
          else player.resume();
        }
        useStore.setState({ paused });
      },
      onRestart: () => {
        const s = useStore.getState();
        runtime.restart(s.started);
        useStore.setState({ paused: false });
      },
    });
    const onVis = () => {
      const s = useStore.getState();
      if (document.hidden && s.mode === 'experience' && s.started && !s.paused) {
        if (s.config.audio.pauseWithExperience) player.suspend();
        useStore.setState({ paused: true });
      }
    };
    // Browsers only allow sound after a user gesture: the first click/key starts the radio.
    const unlock = () => {
      if (useStore.getState().started) audio.unlock(useStore.getState().config.audio);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      dispose();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [mode]);

  if (gpu.blocked) return <FatalOverlay message={BLOCKED_MESSAGE} />;

  const dpr = maxRenderScale(quality.dpr, gpu.caps);
  return (
    <>
      {fatal ? (
        <FatalOverlay message={fatal} />
      ) : gpu.recovering ? (
        <RecoveringOverlay />
      ) : (
        <Canvas
          key={gpu.canvasKey}
          dpr={dpr}
          shadows={{ type: THREE.PCFShadowMap, enabled: quality.shadows && gpu.caps.shadows }}
          gl={{ antialias: false, powerPreference: 'high-performance', stencil: false }}
          style={{ position: 'fixed', inset: 0 }}
          onCreated={({ gl }) => {
            gl.outputColorSpace = THREE.SRGBColorSpace;
            if (import.meta.env.DEV) Object.assign(window, { __gl: gl });
          }}
        >
          <Scene />
        </Canvas>
      )}
      <FadeOverlay />
      {mode === 'experience' && (
        <>
          <StartOverlay />
          <PauseOverlay />
        </>
      )}
      {mode === 'studio' && (
        <>
          <StudioPanel />
          <StudioOverlay />
        </>
      )}
      <Leva hidden={mode !== 'studio'} collapsed={false} titleBar={{ title: 'look-dev' }} theme={{ sizes: { rootWidth: '340px', controlWidth: '150px' } }} />
    </>
  );
}
