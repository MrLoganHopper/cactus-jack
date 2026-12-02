import { useEffect, useRef, useState } from 'react';
import { audio } from '../audio/AudioEngine';
import { playEngineStart } from '../audio/EngineStart';
import { registerFadeElement } from '../rendering/RenderDriver';
import { runtime } from '../simulation/runtime';
import { useStore } from '../state/store';
import { ignitionOn, ignitionStarted, turnKey } from '../vehicle/ignition';

const center: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 18,
  color: '#d6d8cf',
  letterSpacing: 3,
  fontSize: 12,
  zIndex: 10,
  textAlign: 'center',
};
const button: React.CSSProperties = {
  background: 'transparent',
  color: '#e8e2cf',
  border: '1px solid #8d8878',
  padding: '10px 26px',
  letterSpacing: 6,
  fontFamily: 'inherit',
  fontSize: 12,
  cursor: 'pointer',
};

/** Full-screen black used for the concealed destination handoff (opacity driven per frame). */
export function FadeOverlay() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    registerFadeElement(ref.current);
    return () => registerFadeElement(null);
  }, []);
  return <div ref={ref} style={{ position: 'fixed', inset: 0, background: '#000', opacity: 0, pointerEvents: 'none', zIndex: 5 }} />;
}

/** Start immediately with everything already on (Studio, tools). */
export function startExperience() {
  ignitionOn();
  audio.unlock(useStore.getState().config.audio);
  runtime.controller.start();
  useStore.setState({ started: true, paused: false });
}

/**
 * The first click: the key turns. The engine-start sound plays, the dash lights up and sags
 * while the starter cranks, the engine catches, the headlights and then the radio flicker on,
 * and the car pulls away after drive.startDelay seconds.
 */
function turnKeyAndGo() {
  if (ignitionStarted()) return;
  const cfg = useStore.getState().config;
  turnKey();
  playEngineStart(cfg.audio.enabled ? cfg.audio.engineVolume : 0);
  // the radio starts its music as its display comes on
  window.setTimeout(() => audio.unlock(useStore.getState().config.audio), 1600);
  window.setTimeout(() => {
    runtime.controller.start();
    useStore.setState({ started: true, paused: false });
  }, Math.max(0, cfg.drive.startDelay) * 1000);
}

/** No text: the car sits dark until someone clicks anywhere (or presses Enter / Space). */
export function StartOverlay() {
  const started = useStore((s) => s.started);
  const [keyTurned, setKeyTurned] = useState(false);
  useEffect(() => {
    if (started || keyTurned) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      turnKeyAndGo();
      setKeyTurned(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [started, keyTurned]);
  if (started || keyTurned) return null;
  return (
    <div
      aria-label="Start"
      role="button"
      style={{ position: 'fixed', inset: 0, zIndex: 10, cursor: 'pointer', background: 'transparent' }}
      onPointerDown={() => {
        turnKeyAndGo();
        setKeyTurned(true);
      }}
    />
  );
}

export function PauseOverlay() {
  const paused = useStore((s) => s.paused);
  const started = useStore((s) => s.started);
  if (!paused || !started) return null;
  return (
    <div style={{ ...center, background: 'rgba(4,6,8,0.45)' }}>
      <div style={{ letterSpacing: 10 }}>PAUSED</div>
      <div style={{ opacity: 0.6 }}>esc resume · r restart</div>
    </div>
  );
}

export function FatalOverlay({ message }: { message: string }) {
  return (
    <div style={{ ...center, background: '#07090b' }}>
      <div style={{ letterSpacing: 8 }}>INEVITABLE</div>
      <div style={{ opacity: 0.7, maxWidth: 520, lineHeight: 1.8, letterSpacing: 1 }}>{message}</div>
      <button style={button} onClick={() => window.location.reload()}>
        RELOAD
      </button>
    </div>
  );
}


export function RecoveringOverlay() {
  return (
    <div style={{ ...center, background: '#07090b' }}>
      <div style={{ letterSpacing: 8 }}>INEVITABLE</div>
      <div style={{ opacity: 0.7, maxWidth: 520, lineHeight: 1.8, letterSpacing: 1 }}>
        The graphics driver reset. Restarting at a lighter quality level.
      </div>
    </div>
  );
}
