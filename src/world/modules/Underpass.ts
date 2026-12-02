// "underpass": a stacked interchange. Several overpasses cross at different levels and
// angles (some bowed, some ramping), on hammerhead piers and two-column bents, with lamps
// hung under the decks. Tunables: world.modules.underpass.bridgeCount (max decks),
// skewDeg (max crossing angle) and the shared world.structures group.
import { emptyBuild, type BuildCtx } from '../parts';
import { roadBase, roadsideGrass } from './common';
import { addStructures, distantStructures } from './structures';

export function buildUnderpass(ctx: BuildCtx) {
  const b = emptyBuild();
  roadBase(ctx, b);
  roadsideGrass(ctx, b, 0.6);
  addStructures(ctx, b, 'interchange');
  distantStructures(ctx, b, 1);
  return b;
}
