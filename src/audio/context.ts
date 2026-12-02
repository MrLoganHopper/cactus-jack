// One shared Web Audio context for the engine start and the radio. Browsers start it suspended;
// resumeAudio() must be called from a click/key (the first click does it).
let ctx: AudioContext | null = null;

export function getAudioContext(): AudioContext | null {
  if (ctx) return ctx;
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  return ctx;
}

export function resumeAudio() {
  const c = getAudioContext();
  if (c && c.state !== 'running') void c.resume();
}
