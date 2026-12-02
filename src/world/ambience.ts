// Position-driven ambience: terrain drop (fake elevation) and per-module fog multiplier.
// A pure function of route position, so it is deterministic and never pops at seams.
import type { Config } from '../config/types';
import type { DrivingController } from '../simulation/controller';
import { smoothstep } from '../simulation/math';

export interface Ambience {
  terrainDrop: number;
  fogMultiplier: number;
}

const RAMP = 55;

export function ambienceAt(ctl: DrivingController, cfg: Config, out: Ambience): Ambience {
  out.terrainDrop = 0;
  out.fogMultiplier = 1;
  if (ctl.worldMode !== 'road') return out;
  const node = ctl.currentNode();
  if (!node) return out;
  const L = ctl.nodeLength(node);
  const d = ctl.distance;
  const blend = smoothstep(0, RAMP, d) * smoothstep(0, RAMP, L - d);
  if (node.module === 'elevated') out.terrainDrop = cfg.world.modules.elevated.terrainDrop * blend;
  if (node.module === 'desolate' || node.module === 'connector') {
    const m = cfg.world.modules.desolate.fogMultiplier;
    // lead-in desolates stay foggy all the way into the connector
    const b = node.leadIn ? (node.module === 'connector' ? 1 : Math.max(blend, smoothstep(0, RAMP, d))) : blend;
    out.fogMultiplier = 1 + (m - 1) * b;
  }
  return out;
}
