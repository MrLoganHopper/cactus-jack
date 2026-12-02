// Engine start, played on the first click. Uses a recording at audio.engineStartUrl when one
// exists (e.g. public/audio/engine-start.mp3); otherwise synthesizes one with Web Audio:
// starter motor cranking (pulsing whine + rattle), the engine catching with a rev flare,
// settling to a lumpy idle, then fading out as the radio takes over.
import { ENGINE_CATCH } from '../vehicle/ignition';
import { getAudioContext } from './context';

let recording: AudioBuffer | null = null;

/** Fetch and decode the optional recording ahead of time (no sound, no gesture needed). */
export async function preloadEngineStart(url: string) {
  recording = null;
  if (!url || typeof window === 'undefined' || typeof OfflineAudioContext === 'undefined') return;
  try {
    const res = await fetch(url);
    if (!res.ok || (res.headers.get('content-type') ?? '').includes('text/html')) return; // not there yet
    const data = await res.arrayBuffer();
    recording = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(data);
  } catch {
    recording = null;
  }
}

/** Call from the click handler (a user gesture), so the browser lets it make sound. */
export function playEngineStart(volume: number) {
  if (typeof window === 'undefined' || volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  void ctx.resume();
  const t0 = ctx.currentTime + 0.03;
  const out = ctx.createGain();
  out.gain.value = volume;
  out.connect(ctx.destination);
  if (recording) {
    const src = ctx.createBufferSource();
    src.buffer = recording;
    src.connect(out);
    src.start(t0);
    return;
  }
  synth(ctx, out, t0);
}

function noiseBuffer(ac: AudioContext, seconds: number) {
  const b = ac.createBuffer(1, Math.ceil(ac.sampleRate * seconds), ac.sampleRate);
  const d = b.getChannelData(0);
  let seed = 1234567;
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    d[i] = (seed / 0x3fffffff - 1) * 0.9;
  }
  return b;
}

function softClip(amount: number) {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

function synth(ac: AudioContext, out: AudioNode, t0: number) {
  const catchT = t0 + ENGINE_CATCH;
  const end = t0 + 5.2;
  const bus = ac.createDynamicsCompressor();
  bus.threshold.value = -14;
  bus.ratio.value = 4;
  const tone = ac.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 2400;
  bus.connect(tone).connect(out);
  const noise = noiseBuffer(ac, 6);

  // ---- starter motor: whine + rattle, pulsing with each compression stroke (~8 Hz)
  const crank = ac.createGain();
  crank.gain.setValueAtTime(0, t0);
  crank.gain.linearRampToValueAtTime(1, t0 + 0.08);
  crank.gain.setValueAtTime(1, catchT - 0.05);
  crank.gain.linearRampToValueAtTime(0, catchT + 0.12);
  crank.connect(bus);
  const pulse = ac.createGain(); // AM by the compression strokes
  pulse.gain.value = 0.55;
  const lfo = ac.createOscillator();
  lfo.frequency.setValueAtTime(6.5, t0);
  lfo.frequency.linearRampToValueAtTime(8.5, catchT);
  const lfoAmt = ac.createGain();
  lfoAmt.gain.value = 0.45;
  lfo.connect(lfoAmt).connect(pulse.gain);
  pulse.connect(crank);

  const whine = ac.createOscillator();
  whine.type = 'sawtooth';
  whine.frequency.setValueAtTime(150, t0);
  whine.frequency.linearRampToValueAtTime(205, catchT);
  const whineBand = ac.createBiquadFilter();
  whineBand.type = 'bandpass';
  whineBand.frequency.value = 850;
  whineBand.Q.value = 1.4;
  const whineGain = ac.createGain();
  whineGain.gain.value = 0.16;
  whine.connect(whineBand).connect(whineGain).connect(pulse);

  const thump = ac.createOscillator();
  thump.type = 'sawtooth';
  thump.frequency.setValueAtTime(42, t0);
  thump.frequency.linearRampToValueAtTime(55, catchT);
  const thumpLp = ac.createBiquadFilter();
  thumpLp.type = 'lowpass';
  thumpLp.frequency.value = 240;
  const thumpGain = ac.createGain();
  thumpGain.gain.value = 0.5;
  thump.connect(thumpLp).connect(thumpGain).connect(pulse);

  const rattle = ac.createBufferSource();
  rattle.buffer = noise;
  const rattleBand = ac.createBiquadFilter();
  rattleBand.type = 'bandpass';
  rattleBand.frequency.value = 1500;
  rattleBand.Q.value = 0.9;
  const rattleGain = ac.createGain();
  rattleGain.gain.value = 0.07;
  rattle.connect(rattleBand).connect(rattleGain).connect(pulse);

  // ---- engine: firing pulses through a soft clipper, a rev flare when it catches, then idle
  const fund = ac.createConstantSource(); // firing frequency (Hz), shared by the oscillators
  fund.offset.setValueAtTime(20, t0);
  fund.offset.setValueAtTime(20, catchT);
  fund.offset.linearRampToValueAtTime(64, catchT + 0.3);
  fund.offset.setTargetAtTime(33, catchT + 0.42, 0.28);
  const lope = ac.createOscillator(); // lumpy idle
  lope.frequency.value = 2.7;
  const lopeAmt = ac.createGain();
  lopeAmt.gain.value = 1.2;
  lope.connect(lopeAmt);

  const engine = ac.createGain();
  engine.gain.setValueAtTime(0, t0);
  engine.gain.setValueAtTime(0, catchT - 0.02);
  engine.gain.linearRampToValueAtTime(0.95, catchT + 0.1);
  engine.gain.linearRampToValueAtTime(0.75, catchT + 0.45);
  engine.gain.setTargetAtTime(0.42, catchT + 0.5, 0.35);
  engine.gain.setValueAtTime(0.42, end - 2.2);
  engine.gain.linearRampToValueAtTime(0, end);
  const clip = ac.createWaveShaper();
  clip.curve = softClip(2.6);
  clip.oversample = '2x';
  const body = ac.createBiquadFilter();
  body.type = 'lowpass';
  body.Q.value = 0.8;
  body.frequency.setValueAtTime(380, catchT);
  body.frequency.linearRampToValueAtTime(1300, catchT + 0.28);
  body.frequency.setTargetAtTime(520, catchT + 0.45, 0.3);
  clip.connect(body).connect(engine).connect(bus);

  const parts: [OscillatorType, number, number][] = [
    ['sawtooth', 1, 0.5],
    ['square', 0.5, 0.35],
    ['sawtooth', 2.01, 0.22],
    ['triangle', 3, 0.12],
  ];
  const oscs: OscillatorNode[] = [];
  for (const [type, mult, g] of parts) {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.value = 0;
    const m = ac.createGain();
    m.gain.value = mult;
    fund.connect(m).connect(o.frequency);
    lopeAmt.connect(o.frequency);
    const og = ac.createGain();
    og.gain.value = g;
    o.connect(og).connect(clip);
    oscs.push(o);
  }
  // exhaust chuff
  const chuff = ac.createBufferSource();
  chuff.buffer = noise;
  const chuffLp = ac.createBiquadFilter();
  chuffLp.type = 'lowpass';
  chuffLp.frequency.value = 320;
  const chuffGain = ac.createGain();
  chuffGain.gain.value = 0.35;
  chuff.connect(chuffLp).connect(chuffGain).connect(engine);

  for (const n of [lfo, whine, thump, fund, lope, chuff, ...oscs]) {
    n.start(t0);
    n.stop(end + 0.1);
  }
  rattle.start(t0);
  rattle.stop(catchT + 0.2);
}
