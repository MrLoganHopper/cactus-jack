// Shared state for the final shot, updated once per frame by CarRig (before anything reads it):
//  p     0..1 transition over the last `ending.exitDistance` meters before the stop: the
//        windshield opens up and the cabin slides back past the camera ("driving out of the
//        windshield"), revealing the black end frame that has been there all along.
//  hold  seconds since the car stopped (text, button and logo fade in on this).
//  mx/my smoothed mouse position (-1..1, + = right / up), only live once the frame has settled:
//        it orbits the camera, so the frame, slab and text move against each other in depth.
import type { Config } from '../../config/types';

/** hole: scale of the windshield opening (1 = normal). In the final segment it starts small enough
 *  that the end frame stays hidden behind the cabin's black, then opens up to reveal it. */
/** lx/ly: smoothed mouse for head-look while driving (-1..1); hands over to mx/my at the ending. */
export const endingView = { p: 0, hold: 0, mx: 0, my: 0, hole: 1, lx: 0, ly: 0 };

const pointer = { x: 0, y: 0 };
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointermove',
    (e) => {
      pointer.x = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      pointer.y = -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
    },
    { passive: true },
  );
  // mouse left the window: drift back to looking straight ahead
  document.addEventListener('mouseleave', () => {
    pointer.x = 0;
    pointer.y = 0;
  });
  window.addEventListener('blur', () => {
    pointer.x = 0;
    pointer.y = 0;
  });
}

/** Eased transition progress for a distance traveled in the destination. */
export function exitProgress(destDistance: number, stop: number, exitDistance: number) {
  const a = stop - Math.max(1, exitDistance);
  const b = stop - 0.5;
  const t = Math.min(1, Math.max(0, (destDistance - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function updateEndingView(dt: number, inDestination: boolean, destDistance: number, holding: boolean, e: Config['ending']) {
  const v = endingView;
  v.p = inDestination ? (holding ? 1 : exitProgress(destDistance, -e.stopZ, e.exitDistance)) : 0;
  v.hold = holding ? v.hold + dt : 0;
  // the mouse takes over only as the frame settles
  const w = Math.min(1, Math.max(0, (v.p - 0.85) / 0.15));
  const k = 1 - Math.exp(-4 * Math.max(0, dt));
  v.mx += (pointer.x * w - v.mx) * k;
  v.my += (pointer.y * w - v.my) * k;
  // while driving, the mouse turns your head a little (handed over to the orbit above at the end)
  const kd = 1 - Math.exp(-3 * Math.max(0, dt));
  v.lx += (pointer.x * (1 - w) - v.lx) * kd;
  v.ly += (pointer.y * (1 - w) - v.ly) * kd;
}

/** Smooth 0..1 between edges a and b. */
export function smooth01(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
