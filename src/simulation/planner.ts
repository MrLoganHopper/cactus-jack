// Seeded, lazy route planner. The world is an "apparent grid": only the chosen route is
// generated, plus the first segment of each candidate exit at an upcoming junction so the
// side branches are real geometry instead of a pop-in. Every block is seeded from
// (seed, blockIndex, choiceHistory), so seed + choices replays exactly.

import { ARCHETYPES, type ArchetypeId, type Config, type ModuleId } from '../config/types';
import { composePose, footprintsOverlap, makeFootprint, type Footprint, type Pose2 } from './math';
import { hashSeed, mulberry32, randInt, weightedPick } from './prng';
import { exitSocketLocal, type Exit, type GeometryParams, moduleLength } from './segments';

export interface RouteNode {
  index: number;
  /** Stable id: candidate and committed node share it, so streaming never remounts. */
  id: string;
  module: ModuleId;
  seed: number;
  /** World pose of the entry socket. */
  pose: Pose2;
  block: number;
  /** For junction nodes: committed exit (undefined until committed). */
  exit?: Exit;
  junctionOrdinal?: number;
  leadIn?: boolean;
  /** True for preview/stub nodes not part of the committed route. */
  candidate?: boolean;
}

export interface RouteSource {
  readonly choices: readonly Exit[];
  readonly geometry: GeometryParams;
  /** Returns undefined when the node is not determined yet (pending junction) or beyond the end. */
  getNode(i: number): RouteNode | undefined;
  candidates(junctionIndex: number): Partial<Record<Exit, RouteNode>>;
  commit(junctionIndex: number, exit: Exit): void;
  isTerminal(i: number): boolean;
  /** Preview sources may loop back. */
  loopTarget?(i: number): number | undefined;
  readonly endsWithDestination: boolean;
}

export interface PlannerParams {
  seed: number;
  junctionCount: number;
  minSegmentsBetweenJunctions: number;
  maxSegmentsBetweenJunctions: number;
  terminalLeadInCount: number;
  moduleWeights: Record<ArchetypeId, number>;
  allowRepeats: boolean;
  reserveDesolateForFinale: boolean;
  infinite: boolean;
  geometry: GeometryParams;
}

export function plannerParamsFromConfig(c: Config, geometry: GeometryParams, infinite = false): PlannerParams {
  return {
    seed: c.route.seed,
    junctionCount: c.route.junctionCount,
    minSegmentsBetweenJunctions: c.route.minSegmentsBetweenJunctions,
    maxSegmentsBetweenJunctions: c.route.maxSegmentsBetweenJunctions,
    terminalLeadInCount: c.route.terminalLeadInCount,
    moduleWeights: { ...c.route.moduleWeights },
    allowRepeats: c.route.allowRepeats,
    reserveDesolateForFinale: c.route.reserveDesolateForFinale,
    infinite,
    geometry,
  };
}

interface BlockSpec {
  module: ModuleId;
  seed: number;
  leadIn?: boolean;
}

/** Half width of the "core" footprint used for overlap checks (road plus near structures). */
export const FOOTPRINT_HALF_WIDTH = 12;

export function nodeFootprint(n: RouteNode, g: GeometryParams): Footprint {
  if (n.module === 'junction') {
    const J = g.junctionSize;
    return makeFootprint(n.pose, -J / 2, J / 2, -J, 0);
  }
  return makeFootprint(n.pose, -FOOTPRINT_HALF_WIDTH, FOOTPRINT_HALF_WIDTH, -moduleLength(n.module, g), 0);
}

export class RoutePlanner implements RouteSource {
  readonly nodes: RouteNode[] = [];
  readonly choices: Exit[] = [];
  readonly geometry: GeometryParams;
  readonly endsWithDestination: boolean;
  /** Overlap diagnostics: pairs of node ids whose core footprints intersect. */
  readonly overlaps: [string, string][] = [];
  private candidateCache = new Map<number, Partial<Record<Exit, RouteNode>>>();

  constructor(private readonly p: PlannerParams) {
    this.geometry = p.geometry;
    this.endsWithDestination = !p.infinite;
    this.appendBlock(0, { x: 0, z: 0, yaw: 0 }, null);
  }

  get params() {
    return this.p;
  }

  /** Decision budget: number of junctions in a finite run. */
  get finalBlock() {
    return this.p.infinite ? Infinity : this.p.junctionCount;
  }

  private history(block: number, extra?: Exit) {
    const h = this.choices.slice(0, block).map((c) => c[0].toUpperCase());
    if (extra) h.push(extra[0].toUpperCase());
    return h.join('');
  }

  /** Pure: the module list for a block given its choice history. */
  private blockSpec(block: number, historyKey: string, prevArchetype: ArchetypeId | null): BlockSpec[] {
    const rng = mulberry32(hashSeed(this.p.seed, 'block', block, historyKey));
    const out: BlockSpec[] = [];
    const isFinal = block >= this.finalBlock;
    const ordinary = isFinal && block > 0 ? 0 : randInt(rng, this.p.minSegmentsBetweenJunctions, this.p.maxSegmentsBetweenJunctions);
    let prev = prevArchetype;
    for (let k = 0; k < ordinary; k++) {
      const pool = ARCHETYPES.filter((a) => {
        if (this.p.reserveDesolateForFinale && a === 'desolate') return false;
        if (!this.p.allowRepeats && a === prev) return false;
        return true;
      });
      let pick = weightedPick(rng, pool, (a) => this.p.moduleWeights[a]);
      if (!pick) pick = weightedPick(rng, ARCHETYPES, (a) => this.p.moduleWeights[a] + 0.001) ?? 'open';
      prev = pick;
      out.push({ module: pick, seed: Math.floor(rng() * 2 ** 31) });
    }
    if (!isFinal) {
      out.push({ module: 'junction', seed: Math.floor(rng() * 2 ** 31) });
    } else {
      for (let k = 0; k < this.p.terminalLeadInCount; k++) {
        out.push({ module: 'desolate', seed: Math.floor(rng() * 2 ** 31), leadIn: true });
      }
      out.push({ module: 'connector', seed: Math.floor(rng() * 2 ** 31), leadIn: true });
    }
    return out;
  }

  private lastArchetypeBefore(index: number): ArchetypeId | null {
    for (let i = index - 1; i >= 0; i--) {
      const m = this.nodes[i].module;
      if ((ARCHETYPES as readonly string[]).includes(m)) return m as ArchetypeId;
    }
    return null;
  }

  private buildNodes(block: number, historyKey: string, startPose: Pose2, startIndex: number, prevArch: ArchetypeId | null) {
    const specs = this.blockSpec(block, historyKey, prevArch);
    const nodes: RouteNode[] = [];
    let pose = startPose;
    let junctionOrdinal = block;
    specs.forEach((s, k) => {
      const node: RouteNode = {
        index: startIndex + k,
        id: `b${block}-${historyKey || '_'}-${k}`,
        module: s.module,
        seed: s.seed,
        pose,
        block,
        leadIn: s.leadIn,
      };
      if (s.module === 'junction') node.junctionOrdinal = junctionOrdinal++;
      nodes.push(node);
      if (s.module !== 'junction') pose = composePose(pose, exitSocketLocal(s.module, 'straight', this.geometry));
    });
    return nodes;
  }

  private appendBlock(block: number, startPose: Pose2, prevArch: ArchetypeId | null) {
    const nodes = this.buildNodes(block, this.history(block), startPose, this.nodes.length, prevArch);
    for (const n of nodes) {
      this.checkOverlap(n);
      this.nodes.push(n);
    }
  }

  private checkOverlap(n: RouteNode) {
    const fp = nodeFootprint(n, this.geometry);
    // Compare against recent committed nodes that are not adjacent.
    for (let i = Math.max(0, this.nodes.length - 16); i < this.nodes.length - 1; i++) {
      const o = this.nodes[i];
      if (footprintsOverlap(fp, nodeFootprint(o, this.geometry))) this.overlaps.push([o.id, n.id]);
    }
  }

  getNode(i: number): RouteNode | undefined {
    return this.nodes[i];
  }

  pendingJunctionIndex(): number | null {
    const last = this.nodes[this.nodes.length - 1];
    return last && last.module === 'junction' && !last.exit ? last.index : null;
  }

  isTerminal(i: number) {
    const n = this.nodes[i];
    return !!n && n.module === 'connector';
  }

  /** First node of the block each exit would lead to (deterministic, cached). */
  candidates(junctionIndex: number): Partial<Record<Exit, RouteNode>> {
    const cached = this.candidateCache.get(junctionIndex);
    if (cached) return cached;
    const j = this.nodes[junctionIndex];
    if (!j || j.module !== 'junction') return {};
    const out: Partial<Record<Exit, RouteNode>> = {};
    const block = j.block + 1;
    const prevArch = this.lastArchetypeBefore(junctionIndex);
    for (const e of ['left', 'straight', 'right'] as const) {
      const pose = composePose(j.pose, exitSocketLocal('junction', e, this.geometry));
      const hist = this.choices.slice(0, j.block).map((c) => c[0].toUpperCase()).join('') + e[0].toUpperCase();
      const first = this.buildNodes(block, hist, pose, junctionIndex + 1, prevArch)[0];
      out[e] = { ...first, candidate: true };
    }
    this.candidateCache.set(junctionIndex, out);
    return out;
  }

  commit(junctionIndex: number, exit: Exit) {
    const j = this.nodes[junctionIndex];
    if (!j || j.module !== 'junction' || j.exit) return;
    if (junctionIndex !== this.nodes.length - 1) return;
    j.exit = exit;
    this.choices.push(exit);
    const pose = composePose(j.pose, exitSocketLocal('junction', exit, this.geometry));
    this.appendBlock(j.block + 1, pose, this.lastArchetypeBefore(junctionIndex));
  }
}

/** Run a whole route headlessly with a fixed exit policy. Used by tests and Studio diagnostics. */
export function planFullRoute(p: PlannerParams, choose: (junctionOrdinal: number) => Exit, maxNodes = 10000) {
  const planner = new RoutePlanner(p);
  let guard = 0;
  while (guard++ < maxNodes) {
    const pending = planner.pendingJunctionIndex();
    if (pending === null) break;
    planner.commit(pending, choose(planner.nodes[pending].junctionOrdinal ?? 0));
  }
  return planner;
}
