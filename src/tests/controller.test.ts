import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../config/defaults';
import { mergeConfig } from '../config/validate';
import { SimulationClock } from '../simulation/clock';
import { DrivingController, type InputSnapshot } from '../simulation/controller';
import { normalizeAngle } from '../simulation/math';
import { PreviewRoute } from '../simulation/preview';
import { geometryFromConfig, type Exit } from '../simulation/segments';

const DT = 1 / 60;
const cfg = (over: object = {}) => mergeConfig(over).config!;

function runToEnd(c = DEFAULT_CONFIG, policy: Exit = 'straight', maxSteps = 60 * 600) {
  const ctl = DrivingController.fromConfig(c);
  ctl.start();
  const input: InputSnapshot = { left: false, right: false };
  let prev = { x: ctl.state.x, z: ctl.state.z, yaw: ctl.state.yaw, mode: ctl.worldMode };
  let maxJump = 0, maxYawJump = 0, steps = 0;
  for (; steps < maxSteps && ctl.phase !== 'stopped'; steps++) {
    input.left = policy === 'left' && ctl.phase === 'approachingJunction';
    input.right = policy === 'right' && ctl.phase === 'approachingJunction';
    ctl.step(DT, input);
    const s = ctl.state;
    if (ctl.worldMode === prev.mode) {
      maxJump = Math.max(maxJump, Math.hypot(s.x - prev.x, s.z - prev.z) - s.speed * DT);
      maxYawJump = Math.max(maxYawJump, Math.abs(normalizeAngle(s.yaw - prev.yaw)));
    }
    prev = { x: s.x, z: s.z, yaw: s.yaw, mode: ctl.worldMode };
  }
  return { ctl, steps, maxJump, maxYawJump };
}

describe('driving controller', () => {
  it('moves automatically and continues straight without input', () => {
    const ctl = DrivingController.fromConfig(DEFAULT_CONFIG);
    ctl.start();
    for (let i = 0; i < 60 * 12; i++) ctl.step(DT, { left: false, right: false });
    expect(ctl.state.speed).toBeCloseTo(DEFAULT_CONFIG.drive.cruiseSpeed, 1);
    expect(ctl.state.z).toBeLessThan(-100);
    expect(Math.abs(ctl.state.lateral)).toBeLessThan(1e-6);
  });

  it('steering stays within lane bounds and returns to center with the wheel', () => {
    const ctl = DrivingController.fromConfig(DEFAULT_CONFIG);
    ctl.start();
    for (let i = 0; i < 60 * 4; i++) ctl.step(DT, { left: false, right: false });
    let maxLat = 0;
    for (let i = 0; i < 60 * 3; i++) {
      ctl.step(DT, { left: false, right: true });
      maxLat = Math.max(maxLat, ctl.state.lateral);
    }
    expect(maxLat).toBeGreaterThan(0.5);
    expect(maxLat).toBeLessThanOrEqual(DEFAULT_CONFIG.drive.maxLateralOffset + 1e-9);
    expect(ctl.state.wheel).toBeLessThan(-0.5);
    for (let i = 0; i < 60 * 4; i++) ctl.step(DT, { left: false, right: false });
    expect(Math.abs(ctl.state.lateral)).toBeLessThan(0.02);
    expect(Math.abs(ctl.state.wheel)).toBeLessThan(0.02);
  });

  it('simultaneous keys are neutral', () => {
    const ctl = DrivingController.fromConfig(DEFAULT_CONFIG);
    ctl.start();
    for (let i = 0; i < 60 * 3; i++) ctl.step(DT, { left: true, right: true });
    expect(Math.abs(ctl.state.lateral)).toBeLessThan(1e-6);
  });

  it('carries leftover distance across segment boundaries', () => {
    const c = cfg();
    const ctl = DrivingController.fromConfig(c);
    ctl.start();
    ctl.state.speed = c.drive.cruiseSpeed;
    const firstLen = ctl.nodeLength(ctl.currentNode());
    let total = 0;
    while (ctl.nodeIndex === 0) {
      ctl.step(DT, { left: false, right: false });
      total += ctl.state.speed * DT;
    }
    expect(ctl.distance).toBeCloseTo(total - firstLen, 6);
    expect(ctl.distance).toBeLessThan(c.drive.cruiseSpeed * DT + 1e-9);
  });

  it('decision window: latest press inside the window wins, outside is ignored', () => {
    const c = cfg();
    const ctl = DrivingController.fromConfig(c);
    ctl.start();
    // press right early (outside window) -> ignored
    for (let i = 0; i < 30; i++) ctl.step(DT, { left: false, right: true });
    let committed: Exit | undefined;
    ctl.events.onCommit = (_j, e) => (committed = e);
    let pressedLeft = false, pressedRight = false;
    for (let i = 0; i < 60 * 120 && !committed; i++) {
      const nj = ctl.distanceToNextJunction();
      const inWindow = !!nj && nj.distance < c.drive.decisionWindow - 5;
      let inp = { left: false, right: false };
      if (inWindow && !pressedLeft) { inp = { left: true, right: false }; pressedLeft = true; }
      else if (inWindow && nj!.distance < 60 && !pressedRight) { inp = { left: false, right: true }; pressedRight = true; }
      ctl.step(DT, inp);
    }
    expect(committed).toBe('right');
  });

  it('no input at a junction goes straight', () => {
    const ctl = DrivingController.fromConfig(DEFAULT_CONFIG);
    ctl.start();
    let committed: Exit | undefined;
    ctl.events.onCommit = (_j, e) => (committed = e);
    for (let i = 0; i < 60 * 120 && !committed; i++) ctl.step(DT, { left: false, right: false });
    expect(committed).toBe('straight');
  });

  it('all-left, all-right and all-straight runs end at the identical canonical pose', () => {
    const results = (['left', 'right', 'straight'] as const).map((p) => runToEnd(DEFAULT_CONFIG, p));
    const choices = results.map((r) => r.ctl.source.choices.join(''));
    expect(new Set(choices).size).toBe(3);
    for (const r of results) {
      expect(r.ctl.phase).toBe('stopped');
      expect(r.ctl.worldMode).toBe('destination');
      expect(r.ctl.endingStage).toBe('hold');
      expect(r.ctl.state.speed).toBe(0);
    }
    const [a, ...rest] = results.map((r) => r.ctl.state);
    for (const s of rest) {
      expect(s.x).toBe(a.x);
      expect(s.z).toBe(a.z);
      expect(s.yaw).toBe(a.yaw);
      expect(s.lateral).toBe(0);
    }
    expect(a.z).toBeCloseTo(DEFAULT_CONFIG.ending.stopZ, 6);
  });

  it('has no teleports or heading snaps anywhere on a route, and duration is about a minute', () => {
    for (const p of ['left', 'right', 'straight'] as const) {
      const r = runToEnd(DEFAULT_CONFIG, p);
      expect(r.maxJump).toBeLessThan(0.02);
      expect(r.maxYawJump).toBeLessThan(0.05);
      const minutes = r.steps * DT / 60;
      expect(minutes).toBeGreaterThan(0.8);
      expect(minutes).toBeLessThan(1.4);
    }
  });

  it('turns slow down to roughly turn speed', () => {
    const ctl = DrivingController.fromConfig(DEFAULT_CONFIG);
    ctl.start();
    let minInTurn = Infinity, maxInTurn = 0;
    for (let i = 0; i < 60 * 200 && ctl.source.choices.length < 2; i++) {
      ctl.step(DT, { left: ctl.phase === 'approachingJunction', right: false });
      if (ctl.currentNode()?.module === 'junction') {
        minInTurn = Math.min(minInTurn, ctl.state.speed);
        maxInTurn = Math.max(maxInTurn, ctl.state.speed);
      }
    }
    expect(maxInTurn).toBeLessThan(DEFAULT_CONFIG.drive.turnSpeed + 1.5);
    expect(minInTurn).toBeGreaterThan(DEFAULT_CONFIG.drive.turnSpeed - 0.5);
  });

  it('restart clears route, inputs and ending state', () => {
    const r = runToEnd(DEFAULT_CONFIG, 'left');
    r.ctl.reset();
    expect(r.ctl.phase).toBe('ready');
    expect(r.ctl.worldMode).toBe('road');
    expect(r.ctl.endingStage).toBe('none');
    expect(r.ctl.source.choices.length).toBe(0);
    expect(r.ctl.state.speed).toBe(0);
    expect(r.ctl.state.lateral).toBe(0);
    expect(r.ctl.fade).toBe(0);
    expect(r.ctl.nodeIndex).toBe(0);
  });

  it('jump to ending converges to the same pose', () => {
    const ctl = DrivingController.fromConfig(DEFAULT_CONFIG);
    ctl.start();
    for (let i = 0; i < 200; i++) ctl.step(DT, { left: false, right: true });
    ctl.jumpToEnding();
    for (let i = 0; i < 60 * 60 && ctl.phase !== 'stopped'; i++) ctl.step(DT, { left: false, right: true });
    expect(ctl.state.z).toBeCloseTo(DEFAULT_CONFIG.ending.stopZ, 6);
    expect(ctl.state.x).toBe(0);
  });

  it('streaming window stays bounded over a long drive', () => {
    const c = cfg({ route: { junctionCount: 12 } });
    const ctl = DrivingController.fromConfig(c);
    let maxActive = 0;
    ctl.events.onActiveSetChange = (n) => (maxActive = Math.max(maxActive, n.length));
    ctl.start();
    for (let i = 0; i < 60 * 900 && ctl.phase !== 'stopped'; i++) ctl.step(DT, { left: i % 900 < 300, right: i % 900 > 600 });
    expect(ctl.phase).toBe('stopped');
    expect(maxActive).toBeLessThanOrEqual(10);
  });

  it('preview route loops forever without ending', () => {
    const c = DEFAULT_CONFIG;
    const ctl = new DrivingController(c, new PreviewRoute('junction', geometryFromConfig(c), 3, 'left'));
    ctl.reset(new PreviewRoute('junction', geometryFromConfig(c), 3, 'left'), 1);
    ctl.start();
    for (let i = 0; i < 60 * 120; i++) ctl.step(DT, { left: false, right: false });
    expect(ctl.worldMode).toBe('road');
    expect(ctl.nodeIndex).toBeGreaterThanOrEqual(1);
  });
});

describe('simulation clock', () => {
  it('bounds catch-up after a long pause', () => {
    const clk = new SimulationClock();
    expect(clk.advance(5).steps).toBeLessThanOrEqual(6);
    expect(clk.advance(1 / 60).steps).toBeLessThanOrEqual(2);
  });
  it('accumulates fractional frames', () => {
    const clk = new SimulationClock();
    let steps = 0;
    for (let i = 0; i < 120; i++) steps += clk.advance(1 / 120).steps;
    expect(steps).toBeGreaterThanOrEqual(59);
    expect(steps).toBeLessThanOrEqual(60);
  });
});
