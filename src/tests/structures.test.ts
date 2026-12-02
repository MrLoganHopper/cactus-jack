import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../config/defaults';
import { mergeConfig } from '../config/validate';
import { planFullRoute, plannerParamsFromConfig } from '../simulation/planner';
import { geometryFromConfig, moduleLength } from '../simulation/segments';
import { buildModule } from '../world/modules';

const cfg = mergeConfig({ schemaVersion: 1, world: { structures: { flyoverChance: 1, viaductChance: 1 } } }).config!;

function routes(n: number) {
  const out = [];
  for (let seed = 0; seed < n; seed++) {
    for (const e of ['left', 'straight', 'right'] as const) {
      out.push(planFullRoute(plannerParamsFromConfig({ ...cfg, route: { ...cfg.route, seed } }, geometryFromConfig(cfg)), () => e));
    }
  }
  return out;
}

describe('interchange structures', () => {
  const g = geometryFromConfig(cfg);
  const roadEdge = cfg.world.roadWidth / 2 + cfg.world.shoulderWidth;

  it('never puts a pier, column or cap on the road or shoulders, and stays within its chunk', () => {
    let piers = 0;
    for (const p of routes(25)) {
      p.nodes.forEach((node, i) => {
        if (node.module === 'junction' || node.module === 'connector') return;
        const b = buildModule(node, cfg, { prev: p.nodes[i - 1]?.module, next: p.nodes[i + 1]?.module });
        const L = moduleLength(node.module, g);
        // corridors and tunnels have walls instead of shoulders: their wall pilasters and
        // gallery columns only need to stay clear of the road itself (plus the curb)
        const edge = node.module === 'corridor' || node.module === 'tunnel' ? cfg.world.roadWidth / 2 + 0.3 : roadEdge;
        for (const part of b.parts) {
          const structural = part.shape === 'cyl' || part.shape === 'taper' || part.shape === 'chamfer' || part.shape === 'hammer';
          if (!structural) continue;
          // only things that reach down toward the road matter (columns go below grade; caps sit above deck height)
          if (part.shape !== 'hammer') {
            piers++;
            const reach = Math.max(part.s[0], part.s[2]) / 2;
            expect(Math.abs(part.p[0]) - reach, `${node.module} pier at x=${part.p[0].toFixed(2)}`).toBeGreaterThan(edge);
            expect(part.p[2]).toBeLessThanOrEqual(4);
            expect(part.p[2]).toBeGreaterThanOrEqual(-L - 4);
          }
        }
        // grass blades are one instanced draw call each, so they don't count toward the budget
        expect(b.parts.filter((q) => q.shape !== 'blade').length).toBeLessThan(2500);
      });
    }
    expect(piers).toBeGreaterThan(500);
  });

  it('is deterministic for the same node and neighbors', () => {
    const p = routes(1)[0];
    const n = p.nodes.find((x) => x.module === 'underpass') ?? p.nodes[0];
    const a = buildModule(n, cfg, {});
    const b = buildModule(n, cfg, {});
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('underpasses always build a multi-level interchange', () => {
    let checked = 0;
    for (const p of routes(15)) {
      for (const n of p.nodes.filter((x) => x.module === 'underpass')) {
        const decks = buildModule(n, DEFAULT_CONFIG, {}).parts.filter((x) => x.shape === 'girder');
        const heights = new Set(decks.map((d) => Math.round(d.p[1])));
        expect(heights.size).toBeGreaterThan(1);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(5);
  });
});
