import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../config/defaults';
import { mergeConfig } from '../config/validate';
import { planFullRoute, plannerParamsFromConfig, RoutePlanner } from '../simulation/planner';
import { geometryFromConfig, type Exit } from '../simulation/segments';

const params = (over: object = {}) => {
  const c = mergeConfig(over).config!;
  return plannerParamsFromConfig(c, geometryFromConfig(c));
};
const seq = (p: RoutePlanner) => p.nodes.map((n) => n.module).join(' ');

describe('route planner', () => {
  it('seed + choice history replays identically', () => {
    const choose = (k: number): Exit => (['left', 'right', 'straight'] as const)[k % 3];
    const a = planFullRoute(params(), choose);
    const b = planFullRoute(params(), choose);
    expect(seq(a)).toBe(seq(b));
    expect(a.nodes.map((n) => n.seed)).toEqual(b.nodes.map((n) => n.seed));
  });
  it('different choices can change the route', () => {
    const seqs = new Set<string>();
    for (const e of ['left', 'straight', 'right'] as const) seqs.add(seq(planFullRoute(params(), () => e)));
    expect(seqs.size).toBeGreaterThan(1);
  });
  it('every route terminates with the configured decision budget', () => {
    for (let seed = 0; seed < 60; seed++) {
      for (const e of ['left', 'straight', 'right'] as const) {
        const p = planFullRoute(params({ route: { seed } }), () => e);
        const last = p.nodes[p.nodes.length - 1];
        expect(last.module).toBe('connector');
        expect(p.nodes.filter((n) => n.module === 'junction').length).toBe(3);
        expect(p.nodes.filter((n) => n.leadIn && n.module === 'desolate').length).toBe(DEFAULT_CONFIG.route.terminalLeadInCount);
        expect(p.choices.length).toBe(3);
      }
    }
  });
  it('respects pacing, repeats and desolate reservation', () => {
    for (let seed = 0; seed < 40; seed++) {
      const p = planFullRoute(params({ route: { seed } }), () => 'straight');
      let run = 0;
      for (let i = 0; i < p.nodes.length; i++) {
        const n = p.nodes[i];
        if (n.module === 'junction' || n.leadIn) {
          if (n.module === 'junction') {
            expect(run).toBeGreaterThanOrEqual(DEFAULT_CONFIG.route.minSegmentsBetweenJunctions);
            expect(run).toBeLessThanOrEqual(DEFAULT_CONFIG.route.maxSegmentsBetweenJunctions);
          }
          run = 0;
          continue;
        }
        run++;
        expect(n.module).not.toBe('desolate');
        const prev = p.nodes[i - 1];
        if (prev && !prev.leadIn && prev.module !== 'junction') expect(prev.module).not.toBe(n.module);
      }
    }
  });
  it('candidate stubs are the same nodes the committed route uses', () => {
    const p = new RoutePlanner(params());
    const j = p.pendingJunctionIndex()!;
    const cands = p.candidates(j);
    p.commit(j, 'right');
    const next = p.nodes[j + 1];
    expect(next.id).toBe(cands.right!.id);
    expect(next.module).toBe(cands.right!.module);
    expect(next.pose.x).toBeCloseTo(cands.right!.pose.x);
    expect(next.pose.yaw).toBeCloseTo(cands.right!.pose.yaw);
  });
  it('long-drive preset still terminates', () => {
    const p = planFullRoute(params({ route: { junctionCount: 12 } }), (k) => (k % 2 ? 'left' : 'right'));
    expect(p.nodes[p.nodes.length - 1].module).toBe('connector');
  });
  it('infinite preview mode never ends but always yields a junction', () => {
    const c = DEFAULT_CONFIG;
    const p = new RoutePlanner(plannerParamsFromConfig(c, geometryFromConfig(c), true));
    for (let k = 0; k < 30; k++) p.commit(p.pendingJunctionIndex()!, 'left');
    expect(p.pendingJunctionIndex()).not.toBeNull();
  });
});
