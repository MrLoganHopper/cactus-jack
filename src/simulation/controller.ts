// DrivingController: pure, renderer-agnostic simulation of the car along the route.
// Stepped at a fixed rate by SimulationClock; React never re-renders per frame.
//
// State machine: ready -> driving -> approachingJunction -> turning/driving
//                -> terminalApproach -> ending -> stopped
// Pause is orthogonal (the clock simply does not step).

import type { Config } from '../config/types';
import { clamp, damp, localToWorld, rightX, rightZ, smoothstep } from './math';
import { makeSample } from './paths';
import { RoutePlanner, nodeFootprint, plannerParamsFromConfig, type RouteNode, type RouteSource } from './planner';
import { footprintsOverlap } from './math';
import { geometryFromConfig, localPath, moduleLength, type Exit } from './segments';

export type Phase = 'ready' | 'driving' | 'approachingJunction' | 'turning' | 'terminalApproach' | 'ending' | 'stopped';
export type EndingStage = 'none' | 'fadeOut' | 'black' | 'fadeIn' | 'drive' | 'hold';
export type WorldMode = 'road' | 'destination';

export interface InputSnapshot {
  left: boolean;
  right: boolean;
}

export interface VehicleState {
  x: number;
  z: number;
  /** Vehicle visual yaw (path yaw + small steering yaw). */
  yaw: number;
  pathYaw: number;
  curvature: number;
  speed: number;
  /** Smoothed steering input, -1 (left) .. 1 (right). */
  steer: number;
  /** Lateral offset from lane center, + = right (m). */
  lateral: number;
  /** Steering wheel angle, + = counter-clockwise (turning left), radians. */
  wheel: number;
  /** Camera roll (radians), camera yaw look-into-turn offset (radians). */
  roll: number;
  lookYaw: number;
  /** Total distance driven in this run (m). Used for deterministic shake/grain phase. */
  odometer: number;
}

export interface ControllerEvents {
  onActiveSetChange?: (nodes: RouteNode[]) => void;
  onWorldModeChange?: (mode: WorldMode) => void;
  onPhaseChange?: (phase: Phase) => void;
  onCommit?: (junctionIndex: number, exit: Exit) => void;
}

const BLACK_HOLD = 0.15;

export class DrivingController {
  source!: RouteSource;
  cfg: Config;
  phase: Phase = 'ready';
  worldMode: WorldMode = 'road';
  nodeIndex = 0;
  distance = 0;
  latch: Exit | null = null;
  simTime = 0;
  endingStage: EndingStage = 'none';
  endingT = 0;
  /** 0 = clear, 1 = black. */
  fade = 0;
  destDistance = 0;
  readonly state: VehicleState = {
    x: 0,
    z: 0,
    yaw: 0,
    pathYaw: 0,
    curvature: 0,
    speed: 0,
    steer: 0,
    lateral: 0,
    wheel: 0,
    roll: 0,
    lookYaw: 0,
    odometer: 0,
  };
  activeNodes: RouteNode[] = [];
  activeKey = '';
  /** When true (Studio preview) reaching a connector never triggers the ending. */
  allowEnding = true;
  private lateralVel = 0;
  private visualYaw = 0;
  private activeStamp = '';
  private readonly sample = makeSample();
  private readonly tmp = { x: 0, z: 0 };

  constructor(
    cfg: Config,
    source?: RouteSource,
    public events: ControllerEvents = {},
  ) {
    this.cfg = cfg;
    this.reset(source);
  }

  static fromConfig(cfg: Config, infinite = false, events: ControllerEvents = {}) {
    const g = geometryFromConfig(cfg);
    return new DrivingController(cfg, new RoutePlanner(plannerParamsFromConfig(cfg, g, infinite)), events);
  }

  setConfig(cfg: Config) {
    this.cfg = cfg;
  }

  /** Clear route state, inputs, clocks and ending state (renderer is untouched). */
  reset(source?: RouteSource, startIndex = 0) {
    this.source = source ?? new RoutePlanner(plannerParamsFromConfig(this.cfg, geometryFromConfig(this.cfg)));
    this.nodeIndex = startIndex;
    this.distance = 0;
    this.latch = null;
    this.simTime = 0;
    this.endingStage = 'none';
    this.endingT = 0;
    this.fade = 0;
    this.destDistance = 0;
    this.lateralVel = 0;
    this.visualYaw = 0;
    Object.assign(this.state, { speed: 0, steer: 0, lateral: 0, wheel: 0, roll: 0, lookYaw: 0, curvature: 0, odometer: 0 });
    this.setWorldMode('road');
    this.setPhase('ready');
    this.activeStamp = '';
    this.computePose(0);
    this.updateActive(true);
  }

  start() {
    if (this.phase === 'ready') this.setPhase('driving');
  }

  get started() {
    return this.phase !== 'ready';
  }

  get geometry() {
    return this.source.geometry;
  }

  currentNode() {
    return this.source.getNode(this.nodeIndex);
  }

  nodeLength(n: RouteNode | undefined) {
    if (!n) return 0;
    if (n.module === 'junction') return localPath('junction', n.exit ?? 'straight', this.geometry).length;
    return moduleLength(n.module, this.geometry);
  }

  /** Distance from the car to the entry of the next junction (Infinity if none in the next node). */
  distanceToNextJunction(): { index: number; distance: number } | null {
    const node = this.currentNode();
    const next = this.source.getNode(this.nodeIndex + 1);
    if (node?.module === 'junction') return { index: this.nodeIndex, distance: 0 };
    if (next?.module === 'junction') return { index: next.index, distance: this.nodeLength(node) - this.distance };
    // a pending junction is always the last committed node
    if (!next && this.source instanceof RoutePlanner) {
      const p = this.source.pendingJunctionIndex();
      if (p === this.nodeIndex + 1) return { index: p, distance: this.nodeLength(node) - this.distance };
    }
    return null;
  }

  private setPhase(p: Phase) {
    if (this.phase !== p) {
      this.phase = p;
      this.events.onPhaseChange?.(p);
    }
  }

  private setWorldMode(m: WorldMode) {
    if (this.worldMode !== m) {
      this.worldMode = m;
      this.events.onWorldModeChange?.(m);
      this.activeStamp = '';
    }
  }

  private commit(junctionIndex: number) {
    const j = this.source.getNode(junctionIndex);
    if (!j || j.module !== 'junction' || j.exit) return;
    const exit = this.latch ?? 'straight';
    this.source.commit(junctionIndex, exit);
    this.latch = null;
    this.events.onCommit?.(junctionIndex, exit);
    this.activeStamp = '';
  }

  /** Studio scrub: set distance along the current node. */
  scrubTo(distance: number) {
    const len = this.nodeLength(this.currentNode());
    this.distance = clamp(distance, 0, Math.max(0, len - 0.001));
    this.computePose(0);
    this.updateActive(true);
  }

  /** Begin the canonical ending (fade -> handoff -> destination). */
  beginEnding() {
    if (this.endingStage !== 'none') return;
    this.endingStage = 'fadeOut';
    this.endingT = 0;
    this.setPhase('ending');
  }

  /** Unmount road world, reset the vehicle and start the canonical destination drive. */
  private handoff() {
    this.setWorldMode('destination');
    this.distance = 0;
    this.destDistance = 0;
    this.latch = null;
    this.lateralVel = 0;
    this.visualYaw = 0;
    Object.assign(this.state, {
      speed: this.cfg.ending.entrySpeed,
      steer: 0,
      lateral: 0,
      wheel: 0,
      roll: 0,
      lookYaw: 0,
      curvature: 0,
    });
    this.endingStage = 'black';
    this.endingT = 0;
    this.fade = 1;
    this.computePose(0);
    this.updateActive(true);
  }

  /** Destination speed is a pure function of position -> identical stop on every route. */
  destinationSpeed(d: number) {
    const e = this.cfg.ending;
    const stop = -e.stopZ;
    const rem = stop - d;
    if (rem <= 0) return 0;
    if (rem >= e.brakeDistance) return e.entrySpeed;
    return e.entrySpeed * Math.sqrt(rem / e.brakeDistance);
  }

  step(dt: number, input: InputSnapshot) {
    if (this.phase === 'ready' || this.phase === 'stopped') {
      this.computePose(dt);
      return;
    }
    this.simTime += dt;
    const c = this.cfg;
    const d = c.drive;

    // --- ending timeline -------------------------------------------------
    if (this.endingStage !== 'none') this.stepEnding(dt);
    if (this.worldMode === 'destination') {
      this.stepDestination(dt);
      return;
    }

    // --- steering input --------------------------------------------------
    const steeringEnabled = this.endingStage === 'none';
    const target = !steeringEnabled || input.left === input.right ? 0 : input.right ? 1 : -1;
    this.state.steer = damp(this.state.steer, target, d.steeringDamping, dt);

    // --- junction decision window ----------------------------------------
    let node = this.currentNode();
    if (!node) return;
    if (node.module === 'junction' && !node.exit) this.commit(node.index);
    const nj = this.distanceToNextJunction();
    if (nj && nj.index !== this.nodeIndex) {
      const jn = this.source.getNode(nj.index);
      if (jn && !jn.exit && nj.distance <= d.decisionWindow) {
        if (input.left && input.right) this.latch = 'straight';
        else if (input.left) this.latch = 'left';
        else if (input.right) this.latch = 'right';
        if (nj.distance <= d.decisionDistance) this.commit(nj.index);
      }
    }

    // --- speed -------------------------------------------------------------
    let targetSpeed = d.cruiseSpeed;
    const next = this.source.getNode(this.nodeIndex + 1);
    if (node.module === 'junction' && node.exit && node.exit !== 'straight') {
      targetSpeed = Math.min(targetSpeed, d.turnSpeed);
    } else if (next?.module === 'junction') {
      const planned = next.exit ?? this.latch ?? 'straight';
      if (planned !== 'straight') {
        const D = Math.max(0, this.nodeLength(node) - this.distance);
        targetSpeed = Math.min(targetSpeed, Math.sqrt(d.turnSpeed * d.turnSpeed + 2 * d.braking * D));
      }
    }
    const s = this.state;
    if (s.speed > targetSpeed) s.speed = Math.max(targetSpeed, s.speed - d.braking * 2 * dt);
    else s.speed = Math.min(targetSpeed, s.speed + d.acceleration * dt);

    // --- advance along path with leftover carryover ------------------------
    const ds = s.speed * dt;
    this.distance += ds;
    s.odometer += ds;
    let guard = 0;
    while (guard++ < 16) {
      const len = this.nodeLength(node);
      if (this.distance < len) break;
      let nextIndex = this.nodeIndex + 1;
      const loop = this.source.loopTarget?.(nextIndex);
      if (loop !== undefined) nextIndex = loop;
      const nn = this.source.getNode(nextIndex);
      if (!nn) {
        // Route end (should only happen if a connector is the final node and ending is disabled).
        this.distance = len - 0.001;
        s.speed = 0;
        break;
      }
      this.distance -= len;
      this.nodeIndex = nextIndex;
      node = nn;
      if (node.module === 'junction' && !node.exit) this.commit(node.index);
    }

    // --- ending trigger ----------------------------------------------------
    if (
      this.allowEnding &&
      this.source.endsWithDestination &&
      node.module === 'connector' &&
      this.distance >= c.world.connectorFadeAt &&
      this.endingStage === 'none'
    ) {
      this.beginEnding();
    }

    // --- lateral -----------------------------------------------------------
    const scale = this.lateralScale();
    const maxLat = d.maxLateralOffset * scale;
    let lat = damp(s.lateral, s.steer * d.maxLateralOffset * scale, d.lateralReturnDamping, dt);
    lat = clamp(lat, -maxLat, maxLat);
    this.lateralVel = dt > 0 ? (lat - s.lateral) / dt : 0;
    s.lateral = lat;

    this.computePose(dt);
    this.updatePhase();
    this.updateActive(false);
  }

  private stepEnding(dt: number) {
    const e = this.cfg.ending;
    this.endingT += dt;
    switch (this.endingStage) {
      case 'fadeOut':
        this.fade = clamp(this.endingT / e.fadeOut, 0, 1);
        if (this.endingT >= e.fadeOut) this.handoff();
        break;
      case 'black':
        this.fade = 1;
        if (this.endingT >= BLACK_HOLD) {
          this.endingStage = 'fadeIn';
          this.endingT = 0;
        }
        break;
      case 'fadeIn':
        this.fade = 1 - clamp(this.endingT / e.fadeIn, 0, 1);
        if (this.endingT >= e.fadeIn) {
          this.endingStage = 'drive';
          this.fade = 0;
        }
        break;
      default:
        break;
    }
  }

  private stepDestination(dt: number) {
    const s = this.state;
    const stop = -this.cfg.ending.stopZ;
    const v = this.destinationSpeed(this.destDistance);
    let nd = this.destDistance + v * dt;
    if (nd >= stop - 0.002 || v <= 0) nd = stop;
    s.odometer += nd - this.destDistance;
    this.destDistance = nd;
    s.speed = nd >= stop ? 0 : v;
    if (nd >= stop && (this.endingStage === 'drive' || this.endingStage === 'fadeIn')) {
      this.endingStage = 'hold';
      this.fade = 0;
      this.setPhase('stopped');
    }
    s.steer = damp(s.steer, 0, this.cfg.drive.steeringDamping, dt);
    this.computePose(dt);
  }

  private lateralScale() {
    if (this.worldMode === 'destination') return 0;
    const node = this.currentNode();
    if (!node || node.module === 'junction') return 0;
    const rc = Math.max(0.5, this.cfg.drive.junctionRecenterDistance);
    let s = 1;
    const next = this.source.getNode(this.nodeIndex + 1);
    const pendingNext = this.distanceToNextJunction();
    if (next?.module === 'junction' || (pendingNext && pendingNext.index === this.nodeIndex + 1)) {
      s = Math.min(s, smoothstep(0, rc, this.nodeLength(node) - this.distance));
    }
    const prev = this.source.getNode(this.nodeIndex - 1);
    if (prev?.module === 'junction') s = Math.min(s, smoothstep(0, rc, this.distance));
    return s;
  }

  private updatePhase() {
    if (this.endingStage !== 'none') {
      this.setPhase(this.endingStage === 'hold' ? 'stopped' : 'ending');
      return;
    }
    const node = this.currentNode();
    if (!node) return;
    if (node.leadIn || node.module === 'connector') this.setPhase('terminalApproach');
    else if (node.module === 'junction') this.setPhase('turning');
    else {
      const nj = this.distanceToNextJunction();
      this.setPhase(nj && nj.distance <= this.cfg.drive.decisionWindow ? 'approachingJunction' : 'driving');
    }
  }

  computePose(dt: number) {
    const s = this.state;
    const d = this.cfg.drive;
    if (this.worldMode === 'destination') {
      s.x = 0;
      s.z = -this.destDistance;
      s.pathYaw = 0;
      s.curvature = 0;
      s.lateral = 0;
      this.visualYaw = 0;
      s.yaw = 0;
    } else {
      const node = this.currentNode();
      if (!node) return;
      const path = localPath(node.module, node.exit ?? 'straight', this.geometry);
      path.sample(this.distance, this.sample);
      const w = localToWorld(node.pose, this.sample.x, this.sample.z, this.tmp);
      s.pathYaw = node.pose.yaw + this.sample.yaw;
      s.curvature = this.sample.curvature;
      s.x = w.x + rightX(s.pathYaw) * s.lateral;
      s.z = w.z + rightZ(s.pathYaw) * s.lateral;
      const yawTarget = -Math.atan2(this.lateralVel, Math.max(s.speed, 2)) * d.visualYawGain;
      this.visualYaw = dt > 0 ? damp(this.visualYaw, yawTarget, 8, dt) : yawTarget;
      s.yaw = s.pathYaw + this.visualYaw;
    }
    if (dt > 0) {
      const wheelTarget = clamp(-s.steer * d.wheelMaxAngle + s.curvature * d.turnWheelGain, -Math.PI * 1.2, Math.PI * 1.2);
      s.wheel = damp(s.wheel, wheelTarget, d.wheelDamping, dt);
      // the head turns into curves and into lane changes (steer > 0 = right = negative yaw),
      // so the view rotates further than the windshield frame
      const steerLook = (-s.steer * this.cfg.camera.steerLookDeg * Math.PI) / 180;
      s.lookYaw = damp(s.lookYaw, s.curvature * this.cfg.camera.lookIntoTurn * 6 + steerLook, 3, dt);
      const latAcc = s.speed * s.speed * s.curvature; // + when turning left
      const rollTarget = clamp(latAcc / 9.81 * 0.6 + s.steer * 0.35, -1, 1) * (this.cfg.camera.turnRollDeg * Math.PI) / 180;
      s.roll = damp(s.roll, rollTarget, 4, dt);
    }
  }

  // --- streaming window ------------------------------------------------------

  private fogRange() {
    const dens = this.cfg.atmosphere.fogDensity;
    const far = this.cfg.camera.far;
    // FogExp2 factor reaches ~98% at sqrt(-ln 0.02)/density
    return dens > 0 ? Math.min(far, 1.98 / dens) : far;
  }

  /** Recompute which route nodes should be mounted. Cheap; only rebuilds the list when inputs change. */
  updateActive(force: boolean) {
    const stamp = `${this.worldMode}|${this.nodeIndex}|${this.source.choices.length}|${Math.floor(this.distance / 25)}`;
    if (!force && stamp === this.activeStamp) return;
    this.activeStamp = stamp;
    const out: RouteNode[] = [];
    if (this.worldMode === 'road') {
      const r = this.cfg.route;
      const i = this.nodeIndex;
      const seen = new Set<string>();
      const push = (n: RouteNode | undefined) => {
        if (n && !seen.has(n.id)) {
          seen.add(n.id);
          out.push(n);
        }
      };
      for (let k = Math.max(0, i - r.behindCount); k <= i; k++) push(this.source.getNode(k));
      const range = r.autoBufferFromFog ? this.fogRange() : 0;
      let acc = this.nodeLength(this.currentNode()) - this.distance;
      let count = 0;
      let k = i + 1;
      while ((count < r.aheadCount || acc < range) && count < 12) {
        const n = this.source.getNode(k);
        if (!n || this.source.loopTarget?.(k) !== undefined) break;
        push(n);
        acc += this.nodeLength(n);
        count++;
        k++;
      }
      // Junction branch stubs: real first segments of each candidate exit.
      for (const n of [...out]) {
        if (n.module !== 'junction') continue;
        if (n.exit && i > n.index + 1) continue;
        const cands = this.source.candidates(n.index);
        for (const e of ['left', 'straight', 'right'] as const) push(cands[e]);
      }
      // Drop chunks behind the car whose core footprint collides with something ahead.
      const g = this.geometry;
      const filtered = out.filter((n) => {
        if (n.index >= i || n.candidate) return true;
        const fp = nodeFootprint(n, g);
        return !out.some((o) => o.index > i && Math.abs(o.index - n.index) > 1 && footprintsOverlap(fp, nodeFootprint(o, g)));
      });
      out.length = 0;
      out.push(...filtered);
    }
    const key = out.map((n) => n.id).join(',');
    if (key !== this.activeKey) {
      this.activeKey = key;
      this.activeNodes = out;
      this.events.onActiveSetChange?.(out);
    }
  }

  /** Studio helper: jump straight to the destination (all routes converge here). */
  jumpToEnding() {
    if (this.phase === 'ready') this.setPhase('driving');
    this.beginEnding();
  }

  /** Total route length if fully determined (for diagnostics). */
  committedLength() {
    let total = 0;
    for (let i = 0; ; i++) {
      const n = this.source.getNode(i);
      if (!n) break;
      total += this.nodeLength(n);
    }
    return total;
  }
}
