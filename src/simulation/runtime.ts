// Runtime singleton: owns the DrivingController, the fixed-step clock and interpolation.
// Renderer components read `runtime.view` every frame through refs (no React state).

import type { ModuleId } from '../config/types';
import { useStore } from '../state/store';
import { SimulationClock } from './clock';
import { DrivingController, type Phase, type VehicleState } from './controller';
import { input } from './input';
import { angleDiff } from './math';
import { plannerParamsFromConfig, RoutePlanner, type RouteNode } from './planner';
import { PreviewRoute } from './preview';
import { geometryFromConfig, type Exit } from './segments';

const copyState = (from: VehicleState, to: VehicleState) => Object.assign(to, from);

class Runtime {
  controller: DrivingController;
  readonly clock = new SimulationClock();
  /** Interpolated state for rendering. */
  readonly view: VehicleState;
  private readonly prev: VehicleState;
  /** Wall-clock seconds the experience has been running unpaused (drives grain/shake). */
  visualTime = 0;
  stepsLastFrame = 0;

  constructor() {
    const cfg = useStore.getState().config;
    this.controller = DrivingController.fromConfig(cfg, false, this.events());
    this.view = { ...this.controller.state };
    this.prev = { ...this.controller.state };
    this.publish();
  }

  private events() {
    return {
      onActiveSetChange: (nodes: RouteNode[]) => useStore.setState({ activeNodes: nodes }),
      onWorldModeChange: (worldMode: 'road' | 'destination') => useStore.setState({ worldMode }),
      onPhaseChange: (phase: Phase) => useStore.setState({ phase }),
    };
  }

  private publish() {
    const c = this.controller;
    useStore.setState({ activeNodes: c.activeNodes, worldMode: c.worldMode, phase: c.phase });
  }

  /** Restart from the configured seed. Keeps the renderer, caches and Canvas alive. */
  restart(autoStart: boolean) {
    const s = useStore.getState();
    const cfg = s.config;
    this.controller.setConfig(cfg);
    this.controller.allowEnding = true;
    const infinite = s.mode === 'studio' && s.studio.infinite;
    this.controller.reset(new RoutePlanner(plannerParamsFromConfig(cfg, geometryFromConfig(cfg), infinite)));
    this.clock.reset();
    this.visualTime = 0;
    input.left = input.right = false;
    copyState(this.controller.state, this.prev);
    copyState(this.controller.state, this.view);
    if (autoStart) this.controller.start();
    useStore.setState((st) => ({ needsRegen: false, runId: st.runId + 1, studio: { ...st.studio, preview: null } }));
    this.publish();
  }

  startPreview(module: ModuleId, exit: Exit) {
    const cfg = useStore.getState().config;
    this.controller.setConfig(cfg);
    const src = new PreviewRoute(module, geometryFromConfig(cfg), cfg.route.seed, exit);
    this.controller.reset(src, 1);
    this.controller.allowEnding = false;
    this.controller.start();
    this.controller.state.speed = cfg.drive.cruiseSpeed * 0.6;
    this.clock.reset();
    copyState(this.controller.state, this.prev);
    copyState(this.controller.state, this.view);
    useStore.setState((st) => ({ needsRegen: false, studio: { ...st.studio, preview: module, previewExit: exit } }));
    this.publish();
  }

  jumpToEnding() {
    this.controller.setConfig(useStore.getState().config);
    this.controller.allowEnding = true;
    this.controller.jumpToEnding();
  }

  scrub(distance: number) {
    this.controller.scrubTo(distance);
    copyState(this.controller.state, this.prev);
    copyState(this.controller.state, this.view);
  }

  /** Advance by real frame time. */
  update(realDelta: number, paused: boolean) {
    const c = this.controller;
    c.setConfig(useStore.getState().config);
    if (paused) {
      this.stepsLastFrame = 0;
      this.clock.reset();
      return;
    }
    this.visualTime += Math.min(realDelta, 0.1);
    const { steps, alpha } = this.clock.advance(realDelta);
    this.stepsLastFrame = steps;
    for (let i = 0; i < steps; i++) {
      copyState(c.state, this.prev);
      c.step(this.clock.step, input);
    }
    this.interpolate(alpha);
  }

  /** Single fixed step (Studio "step" button). */
  stepOnce() {
    const c = this.controller;
    copyState(c.state, this.prev);
    c.step(this.clock.step, input);
    copyState(c.state, this.view);
  }

  private interpolate(alpha: number) {
    const a = this.prev,
      b = this.controller.state,
      v = this.view;
    copyState(b, v);
    if (Math.hypot(b.x - a.x, b.z - a.z) > 5) return; // teleport (handoff / preview loop): snap
    v.x = a.x + (b.x - a.x) * alpha;
    v.z = a.z + (b.z - a.z) * alpha;
    v.yaw = a.yaw + angleDiff(b.yaw, a.yaw) * alpha;
    v.pathYaw = a.pathYaw + angleDiff(b.pathYaw, a.pathYaw) * alpha;
    v.wheel = a.wheel + (b.wheel - a.wheel) * alpha;
    v.roll = a.roll + (b.roll - a.roll) * alpha;
    v.lookYaw = a.lookYaw + (b.lookYaw - a.lookYaw) * alpha;
    v.lateral = a.lateral + (b.lateral - a.lateral) * alpha;
    v.odometer = a.odometer + (b.odometer - a.odometer) * alpha;
  }
}

export const runtime = new Runtime();
