// Studio-only route source: a single module at the origin with plain neighbors,
// looping forever. Separate from the experience run state.

import type { ModuleId } from '../config/types';
import { composePose } from './math';
import type { RouteNode, RouteSource } from './planner';
import { exitSocketLocal, type Exit, type GeometryParams, moduleLength } from './segments';

export class PreviewRoute implements RouteSource {
  readonly nodes: RouteNode[];
  readonly choices: Exit[] = [];
  readonly endsWithDestination = false;
  private cands: Partial<Record<Exit, RouteNode>> = {};

  constructor(
    readonly target: ModuleId,
    readonly geometry: GeometryParams,
    readonly seed: number,
    readonly exit: Exit = 'straight',
  ) {
    const neighbor: ModuleId = target === 'connector' ? 'desolate' : 'open';
    const leadLen = moduleLength(neighbor, geometry);
    const lead: RouteNode = { index: 0, id: 'pv-lead', module: neighbor, seed: seed + 1, pose: { x: 0, z: leadLen, yaw: 0 }, block: 0 };
    const main: RouteNode = { index: 1, id: `pv-${target}`, module: target, seed, pose: { x: 0, z: 0, yaw: 0 }, block: 0 };
    this.nodes = [lead, main];
    if (target === 'junction') {
      main.exit = exit;
      main.junctionOrdinal = 0;
      for (const e of ['left', 'straight', 'right'] as const) {
        const pose = composePose(main.pose, exitSocketLocal('junction', e, geometry));
        this.cands[e] = { index: 2, id: `pv-stub-${e}`, module: 'open', seed: seed + 7, pose, block: 1, candidate: true };
      }
      this.nodes.push({ ...this.cands[exit]!, candidate: false });
    } else if (target !== 'connector') {
      const pose = composePose(main.pose, exitSocketLocal(target, 'straight', geometry));
      this.nodes.push({ index: 2, id: 'pv-tail', module: 'open', seed: seed + 3, pose, block: 0 });
    }
  }
  getNode(i: number) {
    return this.nodes[i];
  }
  candidates(junctionIndex: number) {
    return junctionIndex === 1 && this.target === 'junction' ? this.cands : {};
  }
  commit() {
    /* preview junction exit is fixed by the Studio setting */
  }
  isTerminal() {
    return false;
  }
  loopTarget(i: number) {
    return i >= this.nodes.length ? 1 : undefined;
  }
}
