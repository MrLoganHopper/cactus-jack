// The car's electrics. Before the first click everything on the car is dark (headlights, gauges,
// radio, cabin glow). turnKey() starts the sequence; level(group) gives each group's brightness
// 0..1 at the current moment, including the flicker as it comes on:
//   dash    key on at 0.15 s, flickers up, dims while the starter cranks, full once the engine catches
//   head    flickers on at ~1.1 s, just after the engine catches
//   radio   flickers on at ~1.45 s
// (all relative to the click). Studio boots with everything already on.

export type LightGroup = 'dash' | 'head' | 'radio';

const ON_AT: Record<LightGroup, number> = { dash: 0.15, head: 1.1, radio: 1.45 };
/** Engine catches here; the starter cranks before it. */
export const ENGINE_CATCH = 0.95;

/** Step flicker: [seconds after ON_AT, level] keyframes, held until the next one. */
const FLICKER: Record<LightGroup, [number, number][]> = {
  dash: [
    [0, 0.4],
    [0.04, 0],
    [0.09, 0.85],
    [0.13, 0.3],
    [0.17, 1],
  ],
  head: [
    [0, 0.55],
    [0.05, 0],
    [0.11, 0.9],
    [0.14, 0.1],
    [0.2, 1],
    [0.25, 0.45],
    [0.3, 1],
  ],
  radio: [
    [0, 0.5],
    [0.04, 0],
    [0.1, 0.95],
    [0.15, 0.25],
    [0.21, 1],
  ],
};

const state = { on: false, at: 0 };

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;

/** Start the ignition sequence (from the first click). */
export function turnKey() {
  if (state.on) return;
  state.on = true;
  state.at = now();
}

/** Everything on immediately (Studio, restarts). */
export function ignitionOn() {
  state.on = true;
  state.at = -1e6;
}

export function ignitionStarted() {
  return state.on;
}

/** Seconds since the key turned (Infinity if it was switched on instantly, -1 if off). */
export function ignitionTime() {
  return state.on ? now() - state.at : -1;
}

export function level(group: LightGroup): number {
  if (!state.on) return 0;
  const t = now() - state.at;
  return levelAt(group, t);
}

/** Pure version for tests: brightness of `group` t seconds after the key turned. */
export function levelAt(group: LightGroup, t: number): number {
  const x = t - ON_AT[group];
  if (x < 0) return 0;
  const keys = FLICKER[group];
  let v = 1;
  if (x < keys[keys.length - 1][0]) {
    v = keys[0][1];
    for (const [k, l] of keys) if (x >= k) v = l;
  }
  // the dash sags while the starter motor draws current, with a little flutter
  if (group === 'dash' && t > 0.4 && t < ENGINE_CATCH) v *= 0.55 + 0.08 * Math.sin(t * 57);
  return v;
}
