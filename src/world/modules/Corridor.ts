// "corridor": road between tall cast-concrete retaining walls. Formwork panels with tie holes,
// a plinth, chamfered counterfort pilasters, vertical expansion joints between pours, a row of
// weep holes, a coping with a shadow gap under it, and wall lamps.
import { SUB, emptyBuild, type BuildCtx } from '../parts';
import { roadBase } from './common';
import { addStructures } from './structures';

export function buildCorridor(ctx: BuildCtx) {
  const b = emptyBuild();
  const { L, W, cfg } = ctx;
  const m = cfg.world.modules.corridor;
  roadBase(ctx, b, { shoulders: false });
  const t = 0.8;
  const xIn = W / 2 + m.wallOffset;
  const Hw = m.wallHeight;
  for (const side of [-1, 1]) {
    const x = side * (xIn + t / 2);
    const h = Hw + SUB;
    // gutter strip between road and wall, with a dark drain slot along the road edge
    b.parts.push({ p: [side * (W / 2 + m.wallOffset / 2), -0.08, -L / 2], s: [m.wallOffset, 0.16, L], mat: 'concreteDark', receive: true });
    b.parts.push({ p: [side * (W / 2 + 0.08), 0.004, -L / 2], s: [0.1, 0.02, L], mat: 'void' });
    // the wall itself (formwork concrete) on a plinth
    b.parts.push({ p: [x, Hw - h / 2, -L / 2], s: [t, h, L], mat: 'wall', receive: true, cast: true, asset: 'retainingWall' });
    b.parts.push({ p: [side * (xIn - 0.08), 0.3 - SUB / 2, -L / 2], s: [0.16, 0.6 + SUB, L], mat: 'wallDark', receive: true });
    // coping, with a thin shadow gap underneath
    b.parts.push({ p: [side * (xIn + t / 2 - 0.15), Hw + 0.2, -L / 2], s: [t + 0.5, 0.4, L], mat: 'wallDark' });
    b.parts.push({ p: [side * (xIn - 0.02), Hw - 0.03, -L / 2], s: [0.04, 0.04, L], mat: 'void' });
    for (let z = m.panelSpacing / 2; z < L; z += m.panelSpacing) {
      // counterfort pilaster (chamfered), every panel
      b.parts.push({ p: [side * (xIn - 0.15), Hw / 2 - SUB / 2, -z], s: [0.3, Hw + SUB, 0.5], shape: 'chamfer', mat: 'wall', receive: true });
      // expansion joint between pours, halfway between pilasters
      const zj = z + m.panelSpacing / 2;
      if (zj < L) b.parts.push({ p: [side * (xIn - 0.004), Hw / 2, -zj], s: [0.01, Hw, 0.025], mat: 'void' });
    }
    // weep holes near the base
    for (let z = 1.5; z < L; z += 3) {
      if (Math.abs(((z - m.panelSpacing / 2) % m.panelSpacing) - 0) < 0.4) continue; // not behind a pilaster
      b.parts.push({ p: [side * (xIn - 0.005), 0.95, -z], s: [0.01, 0.09, 0.09], mat: 'void' });
    }
    // wall-mounted lamps, staggered per side
    for (let z = side < 0 ? 18 : 36; z < L; z += 36) {
      b.parts.push({ p: [side * (xIn - 0.35), Hw - 2.2, -z], s: [0.5, 0.14, 1.1], mat: 'lamp' });
      b.lamps.push([side * (xIn - 0.9), Hw - 2.6, -z]);
    }
  }
  addStructures(ctx, b, 'corridor');
  return b;
}
