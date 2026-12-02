// Registry of overhead deck footprints (world space) contributed by mounted chunks, and the
// eased "canopy" value: how much the camera is in a deck's shade. The atmosphere pass darkens
// the near fog by it and the fill lights dim with it, so driving under a slab feels heavy.

/** Per deck segment: center x, center z, cos(yaw), sin(yaw), half width, half length, soffit height. */
const STRIDE = 7;
const registry = new Map<string, Float32Array>();

export function registerDecks(id: string, data: Float32Array) {
  registry.set(id, data);
}

export function unregisterDecks(id: string) {
  registry.delete(id);
}

export function deckCount() {
  let n = 0;
  for (const a of registry.values()) n += a.length / STRIDE;
  return n;
}

/** Pack one deck segment (world-space center, yaw about Y, sizes and soffit height above grade). */
export function packDeck(out: Float32Array, i: number, x: number, z: number, yaw: number, width: number, length: number, soffit: number) {
  const o = i * STRIDE;
  out[o] = x;
  out[o + 1] = z;
  out[o + 2] = Math.cos(yaw);
  out[o + 3] = Math.sin(yaw);
  out[o + 4] = width / 2;
  out[o + 5] = length / 2;
  out[o + 6] = soffit;
}

export const DECK_STRIDE = STRIDE;

/** Soft edge around a deck footprint (m): shade fades in over this distance. */
const EDGE = 6;

/**
 * Raw shade (0..1) at a world x/z: strongest under low decks, weaker under high ones
 * (more skylight reaches under them).
 */
export function canopyAt(x: number, z: number): number {
  let best = 0;
  for (const arr of registry.values()) {
    for (let o = 0; o < arr.length; o += STRIDE) {
      const dx = x - arr[o],
        dz = z - arr[o + 1];
      const c = arr[o + 2],
        s = arr[o + 3];
      // three.js Y rotation: local +X -> (c, 0, -s), local +Z -> (s, 0, c)
      const u = dx * c - dz * s;
      const v = dx * s + dz * c;
      const ox = Math.max(Math.abs(u) - arr[o + 4], 0);
      const oz = Math.max(Math.abs(v) - arr[o + 5], 0);
      const d = Math.hypot(ox, oz);
      if (d >= EDGE) continue;
      const t = d / EDGE;
      const cover = 1 - t * t * (3 - 2 * t);
      const weight = Math.min(1, Math.max(0.4, 1.4 - arr[o + 6] / 30));
      best = Math.max(best, cover * weight);
    }
  }
  return best;
}

/** Eased canopy value shared by the atmosphere pass and the fill lights. */
export const canopy = { value: 0 };

export function updateCanopy(x: number, z: number, dt: number, enabled: boolean) {
  const target = enabled ? canopyAt(x, z) : 0;
  const k = 1 - Math.exp(-3 * Math.max(0, Math.min(dt, 0.25)));
  canopy.value += (target - canopy.value) * k;
}
