// Makes the music sound like it's coming out of the car's radio during the drive, then clean
// and full once we're out of the car at the ending.
//
//   element -> clean ---------------------------------------------> master -> speakers
//           -> radio: band-limit (small speaker), mid honk, soft clip,
//                     reception dropouts + static ------------------>
//
// `clarity` (0 = in the car, 1 = out) crossfades radio -> clean, removes the dropouts and static,
// and raises the level from audio.radioVolume (60%) to audio.endVolume (several times louder).
// A limiter sits in front of the speakers so the loud ending stays clean instead of clipping.
import { getAudioContext } from './context';

export interface RadioFxSettings {
  /** master volume (audio.volume x any ending fade) */
  volume: number;
  /** 0 in the car .. 1 out of it */
  clarity: number;
  /** level while in the car, as a fraction of volume */
  radioVolume: number;
  /** level once out of the car, as a multiple of volume (the limiter keeps it from distorting) */
  endVolume: number;
  /** how much of the radio sound is used in the car (0 = always clean) */
  radioAmount: number;
  /** how often the signal drops out, 0..1 */
  dropouts: number;
  /** static/hiss level, 0..1 */
  staticAmount: number;
  playing: boolean;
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

class RadioFX {
  attached = false;
  private master: GainNode | null = null;
  /** exposed for diagnostics (limiter.reduction shows how hard it is working) */
  limiter: DynamicsCompressorNode | null = null;
  private clean: GainNode | null = null;
  private radio: GainNode | null = null;
  private drop: GainNode | null = null;
  private hiss: GainNode | null = null;
  private dropLeft = 0; // seconds left in the current dropout
  private untilNext = 4;
  private flutter = 1;

  /** Route an audio element through the effect. Returns false (plain playback) if unsupported. */
  attach(el: HTMLAudioElement): boolean {
    if (this.attached) return true;
    const ac = getAudioContext();
    if (!ac) return false;
    let src: MediaElementAudioSourceNode;
    try {
      src = ac.createMediaElementSource(el);
    } catch {
      return false;
    }
    const master = ac.createGain();
    master.gain.value = 0;
    // brick-wall-ish limiter: lets the ending get much louder without crackling
    const limiter = ac.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.2;
    master.connect(limiter).connect(ac.destination);
    this.limiter = limiter;

    const clean = ac.createGain();
    clean.gain.value = 0;
    src.connect(clean).connect(master);

    const filt = (type: BiquadFilterType, f: number, q = 0.707, gain = 0) => {
      const b = ac.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      b.gain.value = gain;
      return b;
    };
    const hp1 = filt('highpass', 330),
      hp2 = filt('highpass', 330),
      honk = filt('peaking', 1600, 0.9, 6),
      lp1 = filt('lowpass', 3300, 0.9),
      lp2 = filt('lowpass', 3300, 0.7);
    const drive = ac.createGain();
    drive.gain.value = 1.6;
    const clip = ac.createWaveShaper();
    clip.curve = softClip(2.2);
    clip.oversample = '2x';
    const makeup = ac.createGain();
    makeup.gain.value = 1;
    const drop = ac.createGain();
    const radio = ac.createGain();
    radio.gain.value = 0;
    src.connect(hp1).connect(hp2).connect(honk).connect(drive).connect(clip).connect(lp1).connect(lp2).connect(makeup).connect(drop).connect(radio).connect(master);

    // static: looping noise, band-limited like the speaker, fed into the radio path
    const len = ac.sampleRate * 3;
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const noise = ac.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    const hiss = ac.createGain();
    hiss.gain.value = 0;
    noise.connect(filt('bandpass', 2200, 0.6)).connect(hiss).connect(radio);
    noise.start();

    Object.assign(this, { master, clean, radio, drop, hiss });
    el.volume = 1; // the level is set in the graph from now on
    this.attached = true;
    return true;
  }

  update(dt: number, s: RadioFxSettings) {
    if (!this.attached || !this.master || !this.clean || !this.radio || !this.drop || !this.hiss) return;
    const ac = this.master.context;
    const now = ac.currentTime;
    const amt = Math.min(1, Math.max(0, s.radioAmount)) * (1 - Math.min(1, Math.max(0, s.clarity)));
    // equal-power crossfade, level rising from radioVolume to full as we leave the car
    this.radio.gain.setTargetAtTime(Math.sin((amt * Math.PI) / 2), now, 0.05);
    this.clean.gain.setTargetAtTime(Math.cos((amt * Math.PI) / 2), now, 0.05);
    const level = s.radioVolume + (Math.max(s.radioVolume, s.endVolume) - s.radioVolume) * Math.min(1, Math.max(0, s.clarity));
    this.master.gain.setTargetAtTime(Math.max(0, s.volume) * level, now, 0.08);

    // reception: slow flutter, plus occasional dropouts where the static rises
    const step = Math.min(0.1, Math.max(0, dt));
    this.flutter += (0.88 + Math.random() * 0.12 - this.flutter) * Math.min(1, step * 3);
    let target = this.flutter;
    let crackle = 0;
    if (this.dropLeft > 0) {
      this.dropLeft -= step;
      target *= 0.12 + Math.random() * 0.3;
      crackle = 1;
    } else if (s.playing && s.dropouts > 0) {
      this.untilNext -= step;
      if (this.untilNext <= 0) {
        this.dropLeft = 0.05 + Math.random() * 0.3;
        const mean = 14 - 11.5 * Math.min(1, s.dropouts);
        this.untilNext = mean * (0.4 + Math.random() * 1.2);
      }
    }
    this.drop.gain.setTargetAtTime(target, now, 0.012);
    const hiss = s.playing ? s.staticAmount * (0.05 + crackle * 0.35 * Math.random()) : 0;
    this.hiss.gain.setTargetAtTime(hiss, now, 0.02);
  }
}

export const radioFx = new RadioFX();
