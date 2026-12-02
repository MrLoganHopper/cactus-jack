import { hashSeed, mulberry32, randRange } from '../../simulation/prng';
import { SUB, rotY, type BuildCtx, type ModuleBuild } from '../parts';
import { straightSpan } from './structures';

export interface RoadOptions {
  shoulders?: boolean;
  embankment?: boolean;
  centerDashes?: boolean;
}

/** Asphalt, edge lines, dashed center line, shoulders and an embankment skirt. Seam-exact. */
export function roadBase(ctx: BuildCtx, b: ModuleBuild, o: RoadOptions = {}) {
  const { L, W, cfg } = ctx;
  const w = cfg.world;
  const sw = o.shoulders === false ? 0 : w.shoulderWidth;
  b.parts.push({ p: [0, -0.1, -L / 2], s: [W, 0.2, L], mat: 'asphalt', receive: true, asset: 'roadStraight' });
  if (sw > 0) {
    for (const side of [-1, 1]) {
      b.parts.push({ p: [side * (W / 2 + sw / 2), -0.115, -L / 2], s: [sw, 0.17, L], mat: 'shoulder', receive: true });
    }
  }
  if (o.embankment !== false) {
    b.parts.push({ p: [0, -0.2 - SUB / 2, -L / 2], s: [W + 2 * sw, SUB, L], mat: 'concreteDark' });
  }
  // Lane lines are painted by the asphalt shader (see materials.ts, ROAD).
  void o.centerDashes;
}

/** A distant elevated highway (used by the ending's horizon): girder deck on hammerhead piers. */
export function distantSpan(b: ModuleBuild, ox: number, oz: number, angle: number, length: number, height: number, width = 12) {
  const [x0, z0] = rotY(ox, oz, 0, -length / 2, angle);
  const [x1, z1] = rotY(ox, oz, 0, length / 2, angle);
  straightSpan(b, mulberry32(hashSeed(ox, oz, height)), x0, z0, x1, z1, height, width, 34);
}

/** A street lamp: pole, arm and emissive head; registers a practical light. */
export function streetLamp(b: ModuleBuild, x: number, z: number, facing: 1 | -1, height = 8.5, arm = 2.2) {
  // GLB lamp: base at the pole foot, arm reaching toward +X (rotated to face the road)
  b.parts.push({ p: [x, height / 2 - SUB / 2, z], s: [0.22, height + SUB, 0.22], ry: facing > 0 ? 0 : Math.PI, mat: 'concreteDark', asset: 'streetLamp' });
  b.parts.push({ p: [x + (facing * arm) / 2, height, z], s: [arm, 0.16, 0.16], mat: 'concreteDark', hideWith: 'streetLamp' });
  b.parts.push({ p: [x + facing * arm, height - 0.12, z], s: [0.7, 0.12, 0.32], mat: 'lamp', hideWith: 'streetLamp' });
  b.lamps.push([x + facing * arm, height - 0.4, z]);
}


/**
 * Dried verge grass: individual thin blades, mostly in sparse patches right where the gravel
 * meets the soil, thinning out into the field. One instanced draw call per chunk.
 */
export function roadsideGrass(ctx: BuildCtx, b: ModuleBuild, density: number) {
  const { L, W, cfg } = ctx;
  if (!cfg.world.grass) return;
  const rng = mulberry32(hashSeed(ctx.node.seed, 'blades'));
  const edge = W / 2 + cfg.world.shoulderWidth;
  const patches = Math.round(120 * density);
  for (let i = 0; i < patches; i++) {
    const side = rng() < 0.5 ? -1 : 1;
    const cx = edge + Math.pow(rng(), 2.4) * 12 - 0.7;
    const cz = -randRange(rng, 0, L);
    const r = randRange(rng, 0.15, 0.9);
    const n = 8 + Math.floor(rng() * 34);
    for (let k = 0; k < n; k++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * r;
      const h = randRange(rng, 0.08, 0.42) * (rng() < 0.15 ? 1.5 : 1);
      const w = randRange(rng, 0.008, 0.022);
      b.parts.push({
        p: [side * (cx + Math.cos(a) * d), h / 2 - 0.07, cz + Math.sin(a) * d],
        s: [w, h, h * randRange(rng, 0.15, 0.6)],
        ry: rng() * 6.28,
        rx: randRange(rng, -0.15, 0.5),
        shape: 'blade',
        mat: 'straw',
        asset: 'grass',
      });
    }
  }
}
