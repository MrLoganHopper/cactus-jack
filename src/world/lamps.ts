// Registry of practical lamp positions (world space) contributed by mounted chunks.
// A fixed-size pool of point lights follows the nearest lamps, so the light count never
// changes (no shader recompiles while streaming).

const registry = new Map<string, Float32Array>();
let version = 0;

export function registerLamps(id: string, positions: Float32Array) {
  registry.set(id, positions);
  version++;
}

export function unregisterLamps(id: string) {
  if (registry.delete(id)) version++;
}

export function lampVersion() {
  return version;
}

export function forEachLamp(fn: (x: number, y: number, z: number) => void) {
  for (const arr of registry.values()) {
    for (let i = 0; i < arr.length; i += 3) fn(arr[i], arr[i + 1], arr[i + 2]);
  }
}

export function lampCount() {
  let n = 0;
  for (const a of registry.values()) n += a.length / 3;
  return n;
}
