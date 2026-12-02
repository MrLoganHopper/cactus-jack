// "desolate": sparse road, grass clumps, few roadside lights. Also the authored connector.
import { randRange } from '../../simulation/prng';
import { SUB, emptyBuild, type BuildCtx } from '../parts';
import { roadBase, roadsideGrass, streetLamp } from './common';
import { addStructures } from './structures';

export function buildDesolate(ctx: BuildCtx) {
  const b = emptyBuild();
  const { L, W, cfg, rng } = ctx;
  const m = cfg.world.modules.desolate;
  roadBase(ctx, b);
  const sw = cfg.world.shoulderWidth;
  roadsideGrass(ctx, b, 1.4 * m.vegetationDensity);
  const start = randRange(rng, 10, m.lightInterval);
  for (let z = start; z < L; z += m.lightInterval) {
    streetLamp(b, W / 2 + sw + 0.8, -z, -1, 8, 2.4);
  }
  // the odd overpass, never on the final lead-in (that stretch stays empty)
  addStructures(ctx, b, 'desolate');
  return b;
}

/**
 * Connector: the final authored piece. The road runs into a dark concrete portal; the
 * fade to the destination happens inside the unlit tunnel so the handoff is concealed.
 */
export function buildConnector(ctx: BuildCtx) {
  const b = emptyBuild();
  const { L, W, cfg } = ctx;
  roadBase(ctx, b, { shoulders: true });
  const portalZ = Math.min(L * 0.3, 22);
  const hw = W / 2 + 1.8;
  const H = 5.5;
  const len = L - portalZ;
  for (const side of [-1, 1]) {
    b.parts.push({ p: [side * (hw + 0.6), H / 2 - SUB / 2, -(portalZ + len / 2)], s: [1.2, H + SUB, len], mat: 'concreteDark', receive: true });
  }
  b.parts.push({ p: [0, H + 0.6, -(portalZ + len / 2)], s: [2 * hw + 2.4, 1.2, len], mat: 'concreteDark' });
  // massive brutalist portal face
  b.parts.push({ p: [0, H + 4, -portalZ], s: [2 * hw + 24, 7, 2.4], mat: 'concrete', cast: true });
  for (const side of [-1, 1]) b.parts.push({ p: [side * (hw + 6.5), (H + 7.5) / 2 - SUB / 2, -portalZ], s: [11, H + 7.5 + SUB, 2.4], mat: 'concrete' });
  // black end wall: nothing beyond
  b.parts.push({ p: [0, H / 2, -L + 0.5], s: [2 * hw + 2, H + 2, 1], mat: 'void' });
  // a single lamp over the portal mouth
  b.parts.push({ p: [0, H + 0.3, -portalZ + 1.4], s: [0.9, 0.12, 0.35], mat: 'lamp' });
  b.lamps.push([0, H - 0.2, -portalZ + 2.2]);
  void cfg;
  return b;
}
