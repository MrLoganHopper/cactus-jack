import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { useStore } from '../state/store';
import { maxRenderScale, useGpu } from './gpuSafety';

const MIN_SCALE = 0.6;
const SLOW_MS = 28; // below ~35 fps: drop resolution
const FAST_MS = 17; // comfortably above ~60 fps: allow it back up

/**
 * Watches frame time and lowers the render resolution when the GPU falls behind, then
 * raises it again once there is headroom. Long frames are what make Windows reset the GPU,
 * so this keeps the work per frame inside what the machine can sustain.
 */
export function AdaptiveResolution() {
  const setDpr = useThree((s) => s.setDpr);
  const configDpr = useStore((s) => s.config.quality.dpr);
  const caps = useGpu((s) => s.caps);
  const max = maxRenderScale(configDpr, caps);
  const st = useRef({ acc: 0, n: 0, scale: max, good: 0 });

  useEffect(() => {
    st.current.scale = max;
    setDpr(max);
    useGpu.setState({ scale: max });
  }, [max, setDpr]);

  useFrame((_, dt) => {
    const s = st.current;
    if (dt > 0.5) return; // tab switches and load hitches are not GPU load
    s.acc += dt;
    s.n++;
    if (s.acc < 1) return;
    const avg = (s.acc / s.n) * 1000;
    s.acc = 0;
    s.n = 0;
    let next = s.scale;
    if (avg > SLOW_MS && s.scale > MIN_SCALE) {
      next = Math.max(MIN_SCALE, s.scale * 0.85);
      s.good = 0;
    } else if (avg < FAST_MS) {
      if (++s.good >= 4 && s.scale < max) {
        next = Math.min(max, s.scale * 1.1);
        s.good = 0;
      }
    } else s.good = 0;
    if (Math.abs(next - s.scale) > 0.005) {
      s.scale = next;
      setDpr(next);
      useGpu.setState({ scale: next });
    }
  });
  return null;
}
