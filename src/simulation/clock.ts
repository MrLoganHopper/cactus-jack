// Fixed-step simulation clock with bounded catch-up. A resumed background tab never
// advances the car by a large distance: real time per frame is clamped first.

export class SimulationClock {
  accumulator = 0;
  constructor(
    public step = 1 / 60,
    public maxFrameDelta = 0.1,
    public maxStepsPerFrame = 6,
  ) {}

  /** Returns how many fixed steps to run this frame and the interpolation alpha. */
  advance(realDelta: number): { steps: number; alpha: number } {
    const dt = Math.min(Math.max(realDelta, 0), this.maxFrameDelta);
    this.accumulator += dt;
    let steps = Math.floor(this.accumulator / this.step);
    if (steps > this.maxStepsPerFrame) {
      steps = this.maxStepsPerFrame;
      this.accumulator = 0; // drop the backlog instead of spiraling
    } else {
      this.accumulator -= steps * this.step;
    }
    return { steps, alpha: this.accumulator / this.step };
  }

  reset() {
    this.accumulator = 0;
  }
}
