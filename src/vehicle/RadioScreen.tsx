// Red in-dash radio display (canvas texture on a 3D plane). Click the left third for
// previous, the middle to play/pause, the right third to skip. Swap music by editing
// public/audio/playlist.json.
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { audio } from '../audio/AudioEngine';
import { player } from '../audio/MusicPlayer';
import { runtime } from '../simulation/runtime';
import { useStore } from '../state/store';
import { level } from './ignition';

const W = 512;
const H = 200;
type Zone = 'prev' | 'toggle' | 'next' | null;

const fmt = (s: number) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function icon(g: CanvasRenderingContext2D, kind: Exclude<Zone, null>, cx: number, cy: number, playing: boolean) {
  g.beginPath();
  if (kind === 'toggle') {
    if (playing) {
      g.rect(cx - 11, cy - 12, 7, 24);
      g.rect(cx + 4, cy - 12, 7, 24);
    } else {
      g.moveTo(cx - 9, cy - 13);
      g.lineTo(cx + 13, cy);
      g.lineTo(cx - 9, cy + 13);
      g.closePath();
    }
  } else {
    const d = kind === 'next' ? 1 : -1;
    for (const off of [-9, 5]) {
      const x = cx + off * d;
      g.moveTo(x - 7 * d, cy - 11);
      g.lineTo(x + 7 * d, cy);
      g.lineTo(x - 7 * d, cy + 11);
      g.closePath();
    }
    g.rect(cx + 13 * d - (d > 0 ? 0 : 3), cy - 11, 3, 22);
  }
  g.fill();
}

export function RadioScreen() {
  const c = useStore((s) => s.config.cabin);
  const hover = useRef<Zone>(null);
  const last = useRef('');
  const { canvas, lit, tex, mat } = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    // the lit parts (text, icons, bar) are drawn here first, then blurred onto the display
    const lit = document.createElement('canvas');
    lit.width = W;
    lit.height = H;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map: tex, fog: false, transparent: true });
    return { canvas, lit, tex, mat };
  }, []);
  useEffect(() => () => (tex.dispose(), mat.dispose()), [tex, mat]);

  useFrame(() => {
    // dark until the radio flickers on after the engine starts
    mat.color.setScalar(Math.max(0.2, c.glowIntensity * 0.75) * level('radio'));
    const t = player.current;
    const marquee = Math.floor(runtime.visualTime * 5);
    const key = [t?.title, t?.artist, player.status, player.index, Math.floor(player.currentTime), hover.current, marquee, c.glowColor, c.screenBlur, c.screenGlow].join('|');
    if (key === last.current) return;
    last.current = key;
    const main = canvas.getContext('2d')!;
    const red = c.glowColor;
    main.clearRect(0, 0, W, H);
    main.shadowBlur = 0;
    main.globalAlpha = 1;
    // panel
    main.fillStyle = '#0b0101';
    roundRect(main, 0, 0, W, H, 18);
    main.fill();
    // LCD window
    main.fillStyle = '#1a0202';
    roundRect(main, 18, 14, W - 36, 112, 8);
    main.fill();
    // lit layer
    const g = lit.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    g.globalAlpha = 1;
    g.shadowColor = red;
    g.shadowBlur = 12;
    g.fillStyle = red;
    g.strokeStyle = red;
    g.textBaseline = 'middle';

    // top row: track number + time
    g.font = 'bold 20px monospace';
    g.textAlign = 'left';
    const count = player.tracks.length;
    g.fillText(count ? `TRK ${String(player.index + 1).padStart(2, '0')}/${String(count).padStart(2, '0')}` : 'RADIO', 34, 36);
    g.textAlign = 'right';
    const timeText = player.duration ? `${fmt(player.currentTime)} / ${fmt(player.duration)}` : fmt(player.currentTime);
    g.fillText(player.status === 'playing' || player.status === 'paused' ? timeText : '--:--', W - 34, 36);

    // main line: marquee title
    let line: string;
    switch (player.status) {
      case 'blocked':
        line = 'CLICK TO PLAY';
        break;
      case 'empty':
        line = 'NO TRACKS';
        break;
      case 'error':
        line = 'MISSING FILE';
        break;
      case 'idle':
        line = 'CLICK TO PLAY';
        break;
      case 'loading':
        line = 'LOADING';
        break;
      default:
        line = t ? `${t.title}${t.artist ? '  -  ' + t.artist : ''}`.toUpperCase() : '';
    }
    g.font = 'bold 40px monospace';
    g.textAlign = 'left';
    const maxW = W - 68;
    const textW = g.measureText(line).width;
    g.save();
    g.beginPath();
    g.rect(34, 56, maxW, 60);
    g.clip();
    if (textW <= maxW) g.fillText(line, 34, 86);
    else {
      const gap = 80;
      const span = textW + gap;
      const off = ((marquee * 9) % span) | 0;
      g.fillText(line, 34 - off, 86);
      g.fillText(line, 34 - off + span, 86);
    }
    g.restore();

    // progress bar
    const p = player.duration ? player.currentTime / player.duration : 0;
    g.shadowBlur = 6;
    g.fillRect(34, 112, (W - 68) * p, 3);
    g.globalAlpha = 0.25;
    g.fillRect(34, 112, W - 68, 3);
    g.globalAlpha = 1;

    // buttons
    const zones: Exclude<Zone, null>[] = ['prev', 'toggle', 'next'];
    zones.forEach((z, i) => {
      const cx = (W / 3) * i + W / 6;
      const cy = 162;
      if (hover.current === z) {
        g.globalAlpha = 0.22;
        roundRect(g, cx - 62, cy - 26, 124, 52, 10);
        g.fill();
        g.globalAlpha = 1;
      }
      g.shadowBlur = hover.current === z ? 18 : 10;
      icon(g, z, cx, cy, player.isPlaying);
    });
    // composite: a wide soft halo, then the lights themselves, softly out of focus
    main.save();
    main.globalCompositeOperation = 'lighter';
    if (c.screenGlow > 0) {
      main.filter = `blur(${c.screenGlow}px)`;
      main.globalAlpha = 0.9;
      main.drawImage(lit, 0, 0);
      main.drawImage(lit, 0, 0);
    }
    main.filter = c.screenBlur > 0 ? `blur(${c.screenBlur}px)` : 'none';
    main.globalAlpha = 1;
    main.drawImage(lit, 0, 0);
    main.restore();
    tex.needsUpdate = true;
  });

  const zoneAt = (e: ThreeEvent<PointerEvent | MouseEvent>): Zone => {
    const u = e.uv?.x ?? 0.5;
    return u < 1 / 3 ? 'prev' : u < 2 / 3 ? 'toggle' : 'next';
  };

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    const cfg = useStore.getState().config.audio;
    audio.unlock(cfg);
    if (player.status === 'blocked' || player.status === 'idle' || player.status === 'loading') {
      void player.play();
      return;
    }
    const z = zoneAt(e);
    if (z === 'prev') player.prev();
    else if (z === 'next') player.next();
    else player.toggle();
  };

  const h = (c.screenWidth * H) / W;
  return (
    <group position={c.screenPosition} rotation={[(c.screenTiltDeg * Math.PI) / 180, 0, 0]} name="radio">
      <mesh
        material={mat}
        scale={[c.screenWidth, h, 1]}
        onClick={onClick}
        onPointerMove={(e) => {
          e.stopPropagation();
          hover.current = zoneAt(e);
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          hover.current = null;
          document.body.style.cursor = '';
        }}
      >
        <planeGeometry />
      </mesh>
    </group>
  );
}
