// Segment definitions (module contract) and their lane-centered local paths.
// Geometry and paths are kept separate: these definitions are pure data and drive
// both the simulation and the placement of visual geometry.

import type { Config, ModuleId, Vec3 } from '../config/types';
import { ARCHETYPES } from '../config/types';
import type { Pose2 } from './math';
import { BEZIER_ARC_K, BezierPath, LinePath, type LocalPath } from './paths';

export type Exit = 'left' | 'straight' | 'right';
export const EXITS: readonly Exit[] = ['left', 'straight', 'right'];

export interface Socket {
  position: Vec3;
  yaw: number; // radians; travel direction, local -Z
}

export interface SegmentDefinition {
  id: string;
  kind: 'straight' | 'junction' | 'terminal';
  length: number;
  roadWidth: number;
  entry: Socket;
  exits: Partial<Record<Exit, Socket>>;
  assetId?: string;
  materialPreset: string;
  weight: number;
  params: Record<string, number | string | boolean>;
}

export interface GeometryParams {
  straightLength: number;
  roadWidth: number;
  laneOffset: number;
  junctionSize: number;
  connectorLength: number;
}

export function geometryFromConfig(c: Config): GeometryParams {
  return {
    straightLength: c.world.straightLength,
    roadWidth: c.world.roadWidth,
    laneOffset: c.world.laneOffset,
    junctionSize: c.world.junctionSize,
    connectorLength: c.world.connectorLength,
  };
}

export const isStraightModule = (m: ModuleId) => (ARCHETYPES as readonly string[]).includes(m) || m === 'connector';

export function moduleLength(m: ModuleId, g: GeometryParams) {
  if (m === 'junction') return g.junctionSize;
  if (m === 'connector') return g.connectorLength;
  return g.straightLength;
}

/** Exit socket in segment-local coordinates. */
export function exitSocketLocal(m: ModuleId, exit: Exit, g: GeometryParams): Pose2 {
  if (m !== 'junction') return { x: 0, z: -moduleLength(m, g), yaw: 0 };
  const J = g.junctionSize;
  switch (exit) {
    case 'straight':
      return { x: 0, z: -J, yaw: 0 };
    case 'left':
      return { x: -J / 2, z: -J / 2, yaw: Math.PI / 2 };
    case 'right':
      return { x: J / 2, z: -J / 2, yaw: -Math.PI / 2 };
  }
}

export function segmentDefinition(m: ModuleId, g: GeometryParams, weight = 1): SegmentDefinition {
  const toSocket = (p: Pose2): Socket => ({ position: [p.x, 0, p.z], yaw: p.yaw });
  if (m === 'junction') {
    return {
      id: 'junction',
      kind: 'junction',
      length: g.junctionSize,
      roadWidth: g.roadWidth,
      entry: { position: [0, 0, 0], yaw: 0 },
      exits: {
        left: toSocket(exitSocketLocal(m, 'left', g)),
        straight: toSocket(exitSocketLocal(m, 'straight', g)),
        right: toSocket(exitSocketLocal(m, 'right', g)),
      },
      assetId: 'junction',
      materialPreset: 'asphalt',
      weight: 0,
      params: {},
    };
  }
  return {
    id: m,
    kind: m === 'connector' ? 'terminal' : 'straight',
    length: moduleLength(m, g),
    roadWidth: g.roadWidth,
    entry: { position: [0, 0, 0], yaw: 0 },
    exits: { straight: toSocket(exitSocketLocal(m, 'straight', g)) },
    assetId: 'roadStraight',
    materialPreset: 'asphalt',
    weight,
    params: {},
  };
}

const pathCache = new Map<string, LocalPath>();

/** Lane-centered local path through a module for a given exit. */
export function localPath(m: ModuleId, exit: Exit, g: GeometryParams): LocalPath {
  const key = `${m}:${m === 'junction' ? exit : 's'}:${g.straightLength}:${g.junctionSize}:${g.laneOffset}:${g.connectorLength}`;
  let p = pathCache.get(key);
  if (p) return p;
  const lane = g.laneOffset;
  if (m !== 'junction' || exit === 'straight') {
    p = new LinePath(lane, 0, lane, -moduleLength(m, g));
  } else {
    const J = g.junctionSize;
    const sock = exitSocketLocal(m, exit, g);
    // lane endpoint = exit socket + right(yaw) * lane
    const ex = sock.x + Math.cos(sock.yaw) * lane;
    const ez = sock.z - Math.sin(sock.yaw) * lane;
    const r = exit === 'left' ? J / 2 + lane : J / 2 - lane;
    const k = BEZIER_ARC_K * r;
    // entry tangent (0,-1); exit tangent forward(yaw) = (-sin, -cos)
    const fx = -Math.sin(sock.yaw),
      fz = -Math.cos(sock.yaw);
    p = new BezierPath([lane, 0], [lane, -k], [ex - fx * k, ez - fz * k], [ex, ez]);
  }
  pathCache.set(key, p);
  return p;
}

/** Turn radius for documentation/diagnostics. */
export function turnRadius(exit: Exit, g: GeometryParams) {
  if (exit === 'straight') return Infinity;
  return exit === 'left' ? g.junctionSize / 2 + g.laneOffset : g.junctionSize / 2 - g.laneOffset;
}
