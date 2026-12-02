// Primitive "parts": every placeholder module is a list of boxes in segment-local space.
// The renderer groups parts by material into one InstancedMesh each, so a chunk costs a
// handful of draw calls. Parts tagged with an assetId are swapped for a GLB at the same
// placement (base-center) when the asset manifest provides a URL.

import type { AssetId, Config, ModuleId, Vec3 } from '../config/types';
import type { MaterialKey } from '../rendering/materials';
import type { Rng } from '../simulation/prng';
import type { RouteNode } from '../simulation/planner';
import type { ShapeKey } from './shapes';

export interface BoxPart {
  /** Center position (segment-local). */
  p: Vec3;
  /** Size (x, y, z). */
  s: Vec3;
  /** Rotation about Y (radians). Applied after rx (pitch), so beams can yaw and climb. */
  ry?: number;
  rx?: number;
  /** Unit shape (default box). See world/shapes.ts. */
  shape?: ShapeKey;
  mat: MaterialKey;
  cast?: boolean;
  receive?: boolean;
  asset?: AssetId;
  /** World-up anchor for GLB swaps (segment-local Y). Default: ground level if the box crosses it, else its bottom. */
  anchorY?: number;
  /** Hide this placeholder piece when the given asset has a GLB (e.g. a lamp arm when the streetLamp model is used). */
  hideWith?: AssetId;
}

export interface ModuleBuild {
  parts: BoxPart[];
  /** Practical lamp positions (segment-local) for the shared light pool. */
  lamps: Vec3[];
}

export interface BuildCtx {
  cfg: Config;
  rng: Rng;
  node: RouteNode;
  /** Travel length of the module. */
  L: number;
  /** Road width. */
  W: number;
  /** Neighboring modules on the committed route (undefined = unknown / continues). */
  prev?: ModuleId;
  next?: ModuleId;
  /** Shared by every straight chunk between two junctions, so structures can continue across seams. */
  blockKey: string;
}

/** Depth that structures extend below grade, so lowered terrain never reveals floating geometry. */
export const SUB = 22;

export function emptyBuild(): ModuleBuild {
  return { parts: [], lamps: [] };
}

/** Rotate a local offset (x,z) about Y and add to an origin. */
export function rotY(ox: number, oz: number, x: number, z: number, a: number): [number, number] {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [ox + x * c + z * s, oz - x * s + z * c];
}
