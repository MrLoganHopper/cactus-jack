// Highway interchange generator: flyovers crossing overhead at stacked levels, parallel
// viaducts running beside the road, and distant spans. Everything is built from shared
// unit shapes (round/chamfered columns, hammerhead caps, box girders, Jersey parapets)
// so it stays instanced, and the weathered concrete shader adds the surface detail.
//
// Rules that keep it believable:
// - No pier ever stands inside the road clearance (|x| < clear in chunk-local space).
// - Viaducts take their parameters from the block (all straights between two junctions),
//   so they continue seamlessly across chunk seams, and peel away before a junction/tunnel.
// - Flyovers stay inside the chunk's own length so they never land in a junction's cross road.

import type { ModuleId } from '../../config/types';
import { hashSeed, mulberry32, randInt, randRange, type Rng } from '../../simulation/prng';
import type { BoxPart, BuildCtx, ModuleBuild } from '../parts';
import type { ShapeKey } from '../shapes';

/** Column foot, far below grade so the elevated module's terrain drop never exposes it. */
const BOTTOM = -40;

export type StructureKind = 'open' | 'interchange' | 'corridor' | 'desolate' | 'elevated';

/** Modules whose chunks carry the block's viaduct (it peels away next to any other module). */
const VIADUCT_KINDS = new Set<ModuleId>(['open', 'underpass', 'corridor', 'elevated']);

interface Pt {
  x: number;
  y: number;
  z: number;
}

/** A path sampled densely, addressable by arc length (horizontal + vertical). */
class Path {
  readonly pts: Pt[] = [];
  readonly s: number[] = [];
  constructor(fn: (u: number) => Pt, samples = 160) {
    let acc = 0;
    for (let i = 0; i <= samples; i++) {
      const p = fn(i / samples);
      if (i > 0) {
        const q = this.pts[i - 1];
        acc += Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
      }
      this.pts.push(p);
      this.s.push(acc);
    }
  }
  get length() {
    return this.s[this.s.length - 1];
  }
  at(d: number): Pt {
    const s = this.s;
    if (d <= 0) return this.pts[0];
    if (d >= this.length) return this.pts[this.pts.length - 1];
    let lo = 0,
      hi = s.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (s[m] < d) lo = m;
      else hi = m;
    }
    const f = (d - s[lo]) / (s[hi] - s[lo] || 1);
    const a = this.pts[lo],
      b = this.pts[hi];
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
  }
  /** Horizontal heading (ry for a Z-long part) at distance d. */
  yaw(d: number) {
    const a = this.at(Math.max(0, d - 0.5)),
      b = this.at(Math.min(this.length, d + 0.5));
    return Math.atan2(b.x - a.x, b.z - a.z);
  }
}

export interface DeckStyle {
  width: number;
  depth: number;
  parapets: boolean;
  cast: boolean;
  /** Leave both ends exactly flush (no overlap) so a neighboring chunk continues the deck. */
  flushEnds: boolean;
}

/** Box-girder deck along a path, in ~8 m segments (expansion joints read as realism). */
function deck(b: ModuleBuild, path: Path, st: DeckStyle, layer: number) {
  const n = Math.max(1, Math.round(path.length / 8));
  const seg = path.length / n;
  for (let i = 0; i < n; i++) {
    const p0 = path.at(i * seg);
    const p1 = path.at((i + 1) * seg);
    const dx = p1.x - p0.x,
      dy = p1.y - p0.y,
      dz = p1.z - p0.z;
    const horiz = Math.hypot(dx, dz);
    const ry = Math.atan2(dx, dz);
    const rx = Math.atan2(dy, horiz); // local +Z pointing "forward" along (dx,dz); pitch up for rising decks
    const atEnd = i === 0 || i === n - 1;
    const len = Math.hypot(horiz, dy) + (st.flushEnds && atEnd ? 0.15 : 0.3);
    // alternate a hair of height so overlapping joints never z-fight; separate layers too
    const yo = (i % 2) * 0.02 + layer * 0.004;
    const mx = (p0.x + p1.x) / 2,
      my = (p0.y + p1.y) / 2 + yo,
      mz = (p0.z + p1.z) / 2;
    b.parts.push({ p: [mx, my - st.depth / 2, mz], s: [st.width, st.depth, len], ry, rx: -rx, shape: 'girder', mat: 'concrete', cast: st.cast, receive: true, asset: 'bridgeDeck' });
    if (st.parapets) {
      const rxv = Math.cos(ry),
        rzv = -Math.sin(ry);
      for (const side of [-1, 1]) {
        const off = side * (st.width / 2 - 0.3);
        b.parts.push({ p: [mx + rxv * off, my + 0.52, mz + rzv * off], s: [0.6, 1.05, len], ry, rx: -rx, shape: 'jersey', mat: 'concreteDark' });
      }
    }
  }
}

export type PierStyle = 'hammer' | 'bent' | 'tall' | 'wall';

/** One pier under a deck: column(s) from far below grade to a cap that meets the girder soffit. */
function pier(b: ModuleBuild, rng: Rng, x: number, z: number, deckTop: number, yaw: number, width: number, depth: number, style: PierStyle) {
  // caps stop short of the girder; bearings carry the deck (the gap reads as real structure)
  const soffit = deckTop - depth * 0.96;
  const capTop = soffit - 0.32;
  {
    const rxv = Math.cos(yaw),
      rzv = -Math.sin(yaw);
    for (const off of [-0.17, 0.17]) {
      const o = off * width;
      b.parts.push({ p: [x + rxv * o, capTop + 0.16, z + rzv * o], s: [0.9, 0.34, 0.9], ry: yaw, shape: 'box', mat: 'concreteDark' });
    }
  }
  const col: ShapeKey = rng() < 0.55 ? 'cyl' : rng() < 0.5 ? 'chamfer' : 'taper';
  const castPier = true;
  if (style === 'wall') {
    // massive blade pier, as wide as most of the deck, flaring slightly into the soffit
    const top = capTop + 0.05;
    const t = randRange(rng, 2.2, 3.0);
    b.parts.push({ p: [x, (top + BOTTOM) / 2, z], s: [width * randRange(rng, 0.5, 0.68), top - BOTTOM, t], ry: yaw, shape: 'chamfer', mat: 'concrete', cast: castPier, receive: true, asset: 'pillar' });
    b.parts.push({ p: [x, capTop - 0.9, z], s: [width * 0.86, 1.8, t + 0.3], ry: yaw, shape: 'hammer', mat: 'concrete', cast: castPier, receive: true });
    return;
  }
  if (style === 'bent') {
    const capH = 1.5;
    b.parts.push({ p: [x, capTop - capH / 2, z], s: [width * 0.92, capH, 1.9], ry: yaw, shape: 'box', mat: 'concrete', cast: castPier, receive: true });
    const rxv = Math.cos(yaw),
      rzv = -Math.sin(yaw);
    for (const side of [-1, 1]) {
      const off = side * width * 0.31;
      const top = capTop - capH + 0.05;
      const d = randRange(rng, 1.2, 1.5);
      b.parts.push({ p: [x + rxv * off, (top + BOTTOM) / 2, z + rzv * off], s: [d, top - BOTTOM, d], ry: yaw, shape: col, mat: 'concrete', cast: castPier, receive: true, asset: 'pillar' });
    }
    return;
  }
  const capH = style === 'tall' ? 2.4 : randRange(rng, 1.7, 2.2);
  b.parts.push({ p: [x, capTop - capH / 2, z], s: [width * (style === 'tall' ? 0.72 : 0.8), capH, style === 'tall' ? 2.8 : 2.3], ry: yaw, shape: 'hammer', mat: 'concrete', cast: castPier, receive: true });
  const top = capTop - capH + 0.05;
  const d = style === 'tall' ? randRange(rng, 2.2, 2.7) : randRange(rng, 1.6, 2.1);
  b.parts.push({ p: [x, (top + BOTTOM) / 2, z], s: [d, top - BOTTOM, col === 'chamfer' ? d * 1.25 : d], ry: yaw, shape: col, mat: 'concrete', cast: castPier, receive: true, asset: 'pillar' });
}

function lampUnder(b: ModuleBuild, p: Pt, yaw: number, depth: number) {
  const y = p.y - depth - 0.12;
  b.parts.push({ p: [p.x, y, p.z], s: [0.45, 0.12, 1.1], ry: yaw, mat: 'lamp' });
  b.lamps.push([p.x, y - 0.6, p.z]);
}

export interface FlyoverOpts {
  zc: number;
  angle: number;
  height: number;
  curve: number;
  grade: number;
  width: number;
  halfLen: number;
  spacing: number;
  clear: number;
  lamps: boolean;
  style: PierStyle;
  /** Lateral bands (x center ± half width) where piers must not stand (e.g. under a viaduct deck). */
  avoid: { x: number; half: number }[];
  layer: number;
}

/** A deck crossing over the road (straight or bowed, level or ramping) with piers outside the clearance. */
export function flyover(b: ModuleBuild, rng: Rng, o: FlyoverOpts) {
  const dx = Math.cos(o.angle),
    dz = -Math.sin(o.angle);
  const nx = Math.sin(o.angle),
    nz = Math.cos(o.angle);
  const path = new Path((u) => {
    const t = (u * 2 - 1) * o.halfLen;
    const bow = o.curve * o.halfLen * (u * 2 - 1) ** 2;
    return { x: dx * t + nx * bow, y: o.height + o.grade * t, z: o.zc + dz * t + nz * bow };
  });
  const depth = randRange(rng, 1.9, 2.6);
  deck(b, path, { width: o.width, depth, parapets: true, cast: true, flushEnds: false }, o.layer);

  // where the deck passes over the road centerline
  let sCross = path.length / 2;
  for (let i = 1; i < path.pts.length; i++) {
    const a = path.pts[i - 1].x,
      c = path.pts[i].x;
    if ((a <= 0 && c > 0) || (a >= 0 && c < 0)) {
      sCross = path.s[i - 1] + (path.s[i] - path.s[i - 1]) * (a / (a - c));
      break;
    }
  }
  // a pier's own footprint counts: bents spread two columns across the deck width
  const need = o.clear + (o.style === 'bent' ? o.width * 0.33 + 0.9 : o.style === 'wall' ? o.width * 0.36 + 0.9 : 1.4);
  const okAt = (p: Pt) => Math.abs(p.x) >= need && !o.avoid.some((v) => Math.abs(p.x - v.x) < v.half);
  // piers march outward from the first clear spot on each side of the road
  for (const dir of [-1, 1]) {
    let d = sCross;
    while (d > 0 && d < path.length && !okAt(path.at(d))) d += dir * 0.5;
    d += dir * 1.0;
    let guard = 0;
    while (d > 6 && d < path.length - 6 && guard++ < 40) {
      const p = path.at(d);
      if (okAt(p)) pier(b, rng, p.x, p.z, p.y, path.yaw(d), o.width, depth, o.style);
      d += dir * o.spacing * randRange(rng, 0.9, 1.1);
    }
  }
  if (o.lamps) {
    for (const off of [-3.5, 3.5]) {
      const d = sCross + off;
      lampUnder(b, path.at(d), path.yaw(d), depth);
    }
  }
}

export interface ViaductOpts {
  side: -1 | 1;
  offset: number;
  height: number;
  width: number;
  spacing: number;
  L: number;
  peelIn: boolean;
  peelOut: boolean;
  style: PierStyle;
  lamps: boolean;
  layer: number;
}

const PEEL = 120;

/** An elevated highway running beside the road; continuous across chunks of the same block. */
export function viaduct(b: ModuleBuild, rng: Rng, o: ViaductOpts) {
  const xAt = (z: number) => {
    const d = -z; // distance along the chunk
    let extra = 0,
      rise = 0;
    if (o.peelOut) {
      const u = Math.min(1, Math.max(0, (d - (o.L - PEEL)) / PEEL));
      extra += u * u * 90;
      rise += u * u * 5;
    }
    if (o.peelIn) {
      const u = Math.min(1, Math.max(0, (PEEL - d) / PEEL));
      extra += u * u * 90;
      rise += u * u * 5;
    }
    return { x: o.side * (o.offset + extra), y: o.height + rise };
  };
  const path = new Path((u) => {
    const z = -u * o.L;
    const q = xAt(z);
    return { x: q.x, y: q.y, z };
  });
  const depth = 2.1;
  deck(b, path, { width: o.width, depth, parapets: true, cast: false, flushEnds: true }, o.layer);
  // piers on a fixed z rhythm so neighboring chunks keep the beat
  for (let z = -o.spacing / 2; z > -o.L; z -= o.spacing) {
    const q = xAt(z);
    const yaw = Math.atan2(xAt(z - 1).x - q.x, -1);
    pier(b, rng, q.x, z, q.y, yaw, o.width, depth, o.style);
    if (o.lamps && rng() < 0.35) lampUnder(b, { x: q.x - o.side * o.width * 0.25, y: q.y, z: z - o.spacing / 2 }, yaw, depth);
  }
}

/** Straight span between two points, used for distant structures and the ending's horizon. */
export function straightSpan(b: ModuleBuild, rng: Rng, x0: number, z0: number, x1: number, z1: number, height: number, width: number, spacing: number) {
  const path = new Path((u) => ({ x: x0 + (x1 - x0) * u, y: height, z: z0 + (z1 - z0) * u }), 8);
  const depth = 2.2;
  deck(b, path, { width, depth, parapets: true, cast: false, flushEnds: true }, 3);
  const yaw = Math.atan2(x1 - x0, z1 - z0);
  for (let d = spacing / 2; d < path.length; d += spacing) {
    const p = path.at(d);
    pier(b, rng, p.x, p.z, height, yaw, width, depth, height > 20 ? 'tall' : 'hammer');
  }
}

/** Road clearance for piers in a given module (chunk-local |x|). */
export function clearanceFor(ctx: BuildCtx, kind: StructureKind) {
  const w = ctx.cfg.world;
  if (kind === 'corridor') return ctx.W / 2 + w.modules.corridor.wallOffset + 0.8 + 1.6;
  return ctx.W / 2 + w.shoulderWidth + 1.6;
}

/**
 * Add the interchange layer to a straight module. Returns lateral bands occupied by a
 * viaduct (for tests/debug).
 */
export function addStructures(ctx: BuildCtx, b: ModuleBuild, kind: StructureKind) {
  const { L, cfg, node } = ctx;
  const st = cfg.world.structures;
  const rng = mulberry32(hashSeed(node.seed, 'structures'));
  const clear = clearanceFor(ctx, kind);
  const avoid: { x: number; half: number }[] = [];
  let minLevel = kind === 'corridor' ? cfg.world.modules.corridor.wallHeight + 4 : st.minHeight;

  // --- viaduct (block-consistent) ---
  if (kind !== 'desolate' && !node.leadIn) {
    const br = mulberry32(hashSeed(ctx.blockKey, 'viaduct'));
    if (br() < st.viaductChance) {
      const side = br() < 0.5 ? -1 : 1;
      const width = randRange(br, 11, 15);
      const offset = clear + width / 2 + randRange(br, 2, 12);
      const height = randRange(br, st.minHeight, st.minHeight + 5);
      const pick = br();
      const style: PierStyle = pick < 0.45 ? 'hammer' : pick < 0.75 ? 'wall' : 'bent';
      viaduct(b, rng, {
        side,
        offset,
        height,
        width,
        spacing: st.pierSpacing,
        L,
        peelIn: !ctx.prev || !VIADUCT_KINDS.has(ctx.prev),
        peelOut: !!ctx.next && !VIADUCT_KINDS.has(ctx.next),
        style,
        lamps: st.underDeckLamps,
        layer: 0,
      });
      avoid.push({ x: side * offset, half: width / 2 + 2.5 });
      minLevel = Math.max(minLevel, height + 7);
    }
  }

  // --- flyovers crossing overhead ---
  let count = 0;
  if (kind === 'interchange') count = randInt(rng, 2, Math.max(2, cfg.world.modules.underpass.bridgeCount));
  else if (kind !== 'desolate' || !node.leadIn) {
    const chance = kind === 'desolate' ? st.flyoverChance * 0.35 : st.flyoverChance;
    if (rng() < chance) count = randInt(rng, 1, Math.max(1, st.flyoversPerModule));
  }
  const levels = Array.from({ length: 5 }, (_, i) => minLevel + i * 6.5).filter((h) => h <= st.maxHeight);
  for (let i = levels.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [levels[i], levels[j]] = [levels[j], levels[i]];
  }
  const skewMax = Math.max(0.05, (cfg.world.modules.underpass.skewDeg * Math.PI) / 180);
  for (let i = 0; i < count && i < levels.length; i++) {
    // stacked interchange: decks cluster in the middle third with different angles
    const zc = kind === 'interchange' ? -L / 2 + randRange(rng, -L * 0.22, L * 0.22) : -((i + 0.5) * L) / count + randRange(rng, -12, 12);
    const angle = randRange(rng, -skewMax, skewMax);
    const curve = rng() < 0.45 ? randRange(rng, -1, 1) * 0.22 * st.curveAmount : 0;
    const margin = Math.min(-zc, zc + L) - 4;
    if (margin < 12) continue;
    const halfLen = Math.min(140, margin / Math.max(0.12, Math.abs(Math.sin(angle)) + Math.abs(curve) * 0.9));
    flyover(b, rng, {
      zc,
      angle,
      height: levels[i],
      curve,
      grade: rng() < 0.35 ? randRange(rng, -0.03, 0.03) : 0,
      width: randRange(rng, 11, 17),
      halfLen,
      spacing: st.pierSpacing,
      clear,
      lamps: st.underDeckLamps && levels[i] < 24,
      style: levels[i] > 22 ? (rng() < 0.6 ? 'tall' : 'wall') : rng() < 0.55 ? 'hammer' : rng() < 0.5 ? 'wall' : 'bent',
      avoid,
      layer: i + 1,
    });
  }
  return { clear, avoid };
}

/** Distant elevated highways (block-consistent so they continue across seams). */
export function distantStructures(ctx: BuildCtx, b: ModuleBuild, count: number) {
  for (let i = 0; i < count; i++) {
    const r = mulberry32(hashSeed(ctx.blockKey, 'distant', i));
    const side = r() < 0.5 ? -1 : 1;
    const x = side * randRange(r, 60, 150);
    const h = randRange(r, 12, 26);
    straightSpan(b, mulberry32(hashSeed(ctx.node.seed, 'dist', i)), x, 0, x, -ctx.L, h, randRange(r, 12, 16), randRange(r, 28, 38));
  }
}

export type { BoxPart };
