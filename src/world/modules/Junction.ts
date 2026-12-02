// Four-way intersection with three forward-relative exits. The paved square is large
// enough for the 12–18 m turn radii; branch roads are real segments mounted at the exits.
import { SUB, emptyBuild, type BuildCtx } from '../parts';
import { streetLamp } from './common';

export function buildJunction(ctx: BuildCtx) {
  const b = emptyBuild();
  const { W, cfg } = ctx;
  const J = cfg.world.junctionSize;
  const m = cfg.world.modules.junction;
  const mw = cfg.world.markingWidth;
  b.parts.push({ p: [0, -0.1, -J / 2], s: [J, 0.2, J], mat: 'asphalt', receive: true, asset: 'junction' });
  b.parts.push({ p: [0, -0.2 - SUB / 2, -J / 2], s: [J, SUB, J], mat: 'concreteDark' });
  // curbs along the square edges, leaving the four mouths open
  const seg = (J - W) / 2;
  const curb = (x: number, z: number, sx: number, sz: number) => b.parts.push({ p: [x, 0.09, z], s: [sx, 0.18, sz], mat: 'concrete', receive: true });
  for (const sgn of [-1, 1]) {
    const mid = sgn * (W / 2 + seg / 2);
    curb(mid, -0.15, seg, 0.3); // entry side
    curb(mid, -J + 0.15, seg, 0.3); // far side
    curb(-J / 2 + 0.15, -J / 2 + mid, 0.3, seg); // left side
    curb(J / 2 - 0.15, -J / 2 + mid, 0.3, seg); // right side
  }
  // stop line on the entry lane (separate stripe objects; off by default)
  if (m.crosswalks) b.parts.push({ p: [W / 4, 0.006, -1.2], s: [W / 2 - 0.4, 0.012, 0.4], mat: 'marking', asset: 'roadMarking' });
  if (m.crosswalks) {
    // zebra stripes across each mouth, oriented with the crossing road
    const stripes = (cx: number, cz: number, alongX: boolean) => {
      for (let k = -W / 2 + 0.6; k <= W / 2 - 0.6; k += 1.1) {
        if (alongX) b.parts.push({ p: [cx + k, 0.006, cz], s: [0.55, 0.012, 2.6], mat: 'marking', asset: 'roadMarking' });
        else b.parts.push({ p: [cx, 0.006, cz + k], s: [2.6, 0.012, 0.55], mat: 'marking', asset: 'roadMarking' });
      }
    };
    stripes(0, -3.2, true);
    stripes(0, -J + 3.2, true);
    stripes(-J / 2 + 3.2, -J / 2, false);
    stripes(J / 2 - 3.2, -J / 2, false);
  }
  void mw;
  if (m.cornerProps) {
    const c = J / 2 + 1.6;
    streetLamp(b, -c, 1.6, 1, 9, 2.6);
    streetLamp(b, c, -J - 1.6, -1, 9, 2.6);
    for (const [x, z] of [
      [c, 1.6],
      [-c, -J - 1.6],
    ]) {
      for (let k = 0; k < 3; k++) b.parts.push({ p: [x + (x > 0 ? 1 : -1) * k * 1.4, 0.45, z], s: [0.35, 0.9, 0.35], mat: 'concrete', asset: 'barrier' });
    }
  }
  return b;
}
