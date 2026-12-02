// "open": road, grass, markings, optional shoulder posts, plus the interchange layer (overpasses,
// a viaduct alongside) and distant elevated highways.
import { randRange } from '../../simulation/prng';
import { emptyBuild, type BuildCtx } from '../parts';
import { roadBase, roadsideGrass } from './common';
import { addStructures, distantStructures } from './structures';

export function buildOpen(ctx: BuildCtx) {
  const b = emptyBuild();
  const { L, W, cfg, rng } = ctx;
  const m = cfg.world.modules.open;
  roadBase(ctx, b);
  const sw = cfg.world.shoulderWidth;
  // the first offset is always drawn so the rest of the chunk lays out the same with posts on or off
  const firstPost = randRange(rng, 0, m.postInterval);
  for (let z = firstPost; m.posts && z < L; z += m.postInterval) {
    for (const side of [-1, 1]) {
      b.parts.push({ p: [side * (W / 2 + sw + 0.5), 0.55, -z], s: [0.14, 1.1, 0.14], mat: 'concrete', asset: 'barrier' });
    }
  }
  if (rng() < 0.6) {
    // lone light mast far off the road
    const side = rng() < 0.5 ? -1 : 1;
    const x = side * randRange(rng, 18, 40);
    const z = -randRange(rng, 20, L - 20);
    b.parts.push({ p: [x, 9, z], s: [0.5, 18, 0.5], mat: 'concreteDark', asset: 'streetLamp' });
    b.parts.push({ p: [x, 18.1, z], s: [1.4, 0.25, 0.6], mat: 'lamp', hideWith: 'streetLamp' });
    b.lamps.push([x, 17.6, z]);
  }
  roadsideGrass(ctx, b, 1);
  addStructures(ctx, b, 'open');
  distantStructures(ctx, b, m.distantSpans);
  return b;
}
