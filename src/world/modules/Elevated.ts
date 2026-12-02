// "elevated": road deck with parapets, central pillars, light masts and distant bridges.
// Height is faked in P0: the global terrain drops while the car is on this module.
import { SUB, emptyBuild, type BuildCtx } from '../parts';
import { roadBase, streetLamp } from './common';
import { addStructures, distantStructures } from './structures';

export function buildElevated(ctx: BuildCtx) {
  const b = emptyBuild();
  const { L, W, cfg } = ctx;
  const m = cfg.world.modules.elevated;
  roadBase(ctx, b, { shoulders: false, embankment: false });
  const deckW = W + 2.4;
  // deck girder below road surface
  b.parts.push({ p: [0, -1.3, -L / 2], s: [deckW, 2.2, L], mat: 'concrete', receive: true, asset: 'bridgeDeck' });
  b.parts.push({ p: [0, -0.1, -L / 2], s: [deckW, 0.18, L], mat: 'concreteDark', receive: true });
  for (const side of [-1, 1]) {
    b.parts.push({ p: [side * (deckW / 2 - 0.2), m.barrierHeight / 2, -L / 2], s: [0.4, m.barrierHeight, L], mat: 'concrete', receive: true });
  }
  const depth = m.terrainDrop + SUB;
  for (let z = 15; z < L; z += 30) {
    // GLB pillars stand on the lowered terrain and reach up to the deck girder
    b.parts.push({ p: [0, -2.4 - depth / 2, -z], s: [3.2, depth, 2.4], mat: 'concrete', asset: 'pillar', anchorY: -m.terrainDrop - 0.08 });
    b.parts.push({ p: [0, -2.8, -z], s: [deckW - 1, 0.8, 2.6], mat: 'concreteDark' });
  }
  for (let z = 22; z < L; z += 45) {
    streetLamp(b, -(deckW / 2 - 0.2), -z, 1, 9, 2.6);
  }
  addStructures(ctx, b, 'elevated');
  distantStructures(ctx, b, m.distantSpans);
  return b;
}
