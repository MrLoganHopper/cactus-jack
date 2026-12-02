// Module registry: maps module ids to their placeholder builders.
import type { ModuleId } from '../../config/types';
import { mulberry32 } from '../../simulation/prng';
import type { RouteNode } from '../../simulation/planner';
import { moduleLength, geometryFromConfig } from '../../simulation/segments';
import type { Config } from '../../config/types';
import type { BuildCtx, ModuleBuild } from '../parts';
import { buildCorridor } from './Corridor';
import { buildConnector, buildDesolate } from './Desolate';
import { buildElevated } from './Elevated';
import { buildJunction } from './Junction';
import { buildOpen } from './Straight';
import { buildTunnel } from './Tunnel';
import { buildUnderpass } from './Underpass';

const BUILDERS: Record<ModuleId, (c: BuildCtx) => ModuleBuild> = {
  open: buildOpen,
  corridor: buildCorridor,
  underpass: buildUnderpass,
  elevated: buildElevated,
  tunnel: buildTunnel,
  desolate: buildDesolate,
  junction: buildJunction,
  connector: buildConnector,
};

export interface Neighbors {
  prev?: ModuleId;
  next?: ModuleId;
}

/** Chunks between two junctions share a key (route block + choice history). */
export const blockKeyOf = (node: RouteNode) => node.id.slice(0, Math.max(0, node.id.lastIndexOf('-')));

export function buildModule(node: RouteNode, cfg: Config, nb: Neighbors = {}): ModuleBuild {
  const g = geometryFromConfig(cfg);
  const ctx: BuildCtx = {
    cfg,
    node,
    rng: mulberry32(node.seed),
    L: moduleLength(node.module, g),
    W: cfg.world.roadWidth,
    prev: nb.prev,
    next: nb.next,
    blockKey: blockKeyOf(node),
  };
  return BUILDERS[node.module](ctx);
}
