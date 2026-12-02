// "tunnel": a cast-concrete tube built bay by bay, like a real cut-and-cover tunnel or an
// avalanche gallery. Formwork walls on plinths, chamfered pilasters at every bay, deep
// ceiling beams with haunches, a cornice, curbs with a drain channel, strip lights.
// Some tunnels are galleries: one side opens onto square columns with pipe railings, so the
// fog light pours in between them.
import { SUB, emptyBuild, type BuildCtx } from '../parts';
import { roadBase } from './common';

/** Bay length (m): pilasters, beams and gallery columns repeat at this spacing. */
const BAY = 6;

export function buildTunnel(ctx: BuildCtx) {
  const b = emptyBuild();
  const { L, W, cfg, rng } = ctx;
  const m = cfg.world.modules.tunnel;
  roadBase(ctx, b, { shoulders: false });
  const hw = m.halfWidth;
  const H = m.ceilingHeight;
  const beamD = 0.75; // beam depth below the slab
  const haunch = 0.55;
  // which side (if any) opens onto columns
  const gallery = rng() < m.galleryChance ? (rng() < 0.5 ? -1 : 1) : 0;

  for (const side of [-1, 1]) {
    const open = side === gallery;
    const walk = hw - W / 2;
    // raised walkway, its curb face, and a dark drain slot at the road edge
    b.parts.push({ p: [side * (W / 2 + walk / 2), 0.09, -L / 2], s: [walk, 0.18, L], mat: 'concreteDark', receive: true });
    b.parts.push({ p: [side * (W / 2 + 0.11), 0.12, -L / 2], s: [0.22, 0.24, L], mat: 'concrete', receive: true });
    b.parts.push({ p: [side * (W / 2 - 0.08), 0.004, -L / 2], s: [0.1, 0.02, L], mat: 'void' });
    // cornice along the wall / gallery top, just under the ceiling
    b.parts.push({ p: [side * (hw - 0.14), H - 0.2, -L / 2], s: [0.28, 0.4, L], mat: 'wallDark' });

    if (!open) {
      // formwork wall on a plinth
      b.parts.push({ p: [side * (hw + 0.6), H / 2 - SUB / 2, -L / 2], s: [1.2, H + SUB, L], mat: 'wall', receive: true, asset: 'tunnelShell' });
      b.parts.push({ p: [side * (hw - 0.07), 0.18 + 0.25, -L / 2], s: [0.14, 0.5, L], mat: 'wallDark', receive: true });
    } else {
      // gallery: low curb wall, two pipe rails, and the ground falling away outside
      b.parts.push({ p: [side * (hw + 0.2), 0.18 + 0.2, -L / 2], s: [0.4, 0.4, L], mat: 'wallDark', receive: true });
      for (const y of [0.85, 1.25]) {
        // cylinder's length axis is Y: scale it to L, then tip it along Z
        b.parts.push({ p: [side * (hw + 0.2), 0.18 + y, -L / 2], s: [0.05, L, 0.05], rx: Math.PI / 2, shape: 'cyl', mat: 'concreteDark' });
      }
      // edge beam carrying the roof over the columns
      b.parts.push({ p: [side * (hw + 0.2), H - beamD / 2, -L / 2], s: [0.8, beamD, L], mat: 'wall', cast: true });
    }

    for (let z = BAY / 2; z < L; z += BAY) {
      if (open) {
        // square gallery column, chamfered edges
        b.parts.push({ p: [side * (hw + 0.2), (H - beamD) / 2 - SUB / 2, -z], s: [0.7, H - beamD + SUB, 0.7], shape: 'chamfer', mat: 'wall', cast: true, receive: true });
      } else {
        // pilaster standing proud of the wall
        b.parts.push({ p: [side * (hw - 0.15), (H - beamD) / 2 - SUB / 2, -z], s: [0.3, H - beamD + SUB, 0.62], shape: 'chamfer', mat: 'wall', receive: true });
      }
      // haunch where the ceiling beam meets the wall / column (right angle in the corner)
      b.parts.push({
        // inner face of the column (hw - 0.15) or pilaster (hw - 0.3), then half the haunch inward
        p: [side * ((open ? hw - 0.15 : hw - 0.3) - haunch / 2), H - beamD - haunch / 2, -z],
        s: [haunch, haunch, 0.5],
        ry: side < 0 ? 0 : Math.PI,
        shape: 'wedge',
        mat: 'wall',
      });
    }
  }
  // roof slab and its deep cross beams
  b.parts.push({ p: [0, H + 0.6, -L / 2], s: [2 * hw + 2.4, 1.2, L], mat: 'wall', receive: true });
  for (let z = BAY / 2; z < L; z += BAY) {
    b.parts.push({ p: [0, H - beamD / 2, -z], s: [2 * hw, beamD, 0.5], mat: 'wall', cast: true });
  }
  // portals: header and wing walls with a cap
  for (const z of [0, -L]) {
    b.parts.push({ p: [0, H + 2.2, z], s: [2 * hw + 6, 2.8, 1.0], mat: 'wall', cast: true });
    b.parts.push({ p: [0, H + 3.75, z], s: [2 * hw + 6.6, 0.3, 1.4], mat: 'wallDark' });
    for (const side of [-1, 1]) b.parts.push({ p: [side * (hw + 2.2), (H + 3.6) / 2 - SUB / 2, z], s: [2.2, H + 3.6 + SUB, 1.0], mat: 'wall' });
  }
  // ceiling strip lights in shallow troughs between the beams
  const mat = m.lampBrightness > 0.5 ? 'lamp' : 'lampDim';
  for (let z = m.lampInterval / 2; z < L; z += m.lampInterval) {
    for (const side of [-1, 1]) {
      b.parts.push({ p: [side * (hw - 1.4), H - 0.04, -z], s: [0.5, 0.08, 2.6], mat: 'concreteDark' });
      b.parts.push({ p: [side * (hw - 1.4), H - 0.09, -z], s: [0.35, 0.06, 2.4], mat });
      if (m.lampBrightness > 0) b.lamps.push([side * (hw - 1.4), H - 0.6, -z]);
    }
  }
  return b;
}
