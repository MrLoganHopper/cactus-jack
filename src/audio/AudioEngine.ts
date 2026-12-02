// Audio entry point used by the app. P0 audio = the in-dash radio (MusicPlayer).
// Engine/road ambience can be added here later behind the same interface.
import type { Config } from '../config/types';
import { endingView } from '../world/destination/endingView';
import { resumeAudio } from './context';
import { player } from './MusicPlayer';
import { radioFx } from './RadioFX';

export interface AudioEngine {
  /** Call from a user gesture (Drive button, first click). Starts the radio if autoplay is on. */
  unlock(cfg: Config['audio']): void;
  /** Every frame: follows volume settings and the optional fade at the final hold. */
  update(cfg: Config['audio'], holding: boolean, dt: number): void;
  stop(): void;
}

class RadioAudio implements AudioEngine {
  private unlocked = false;
  private endGain = 1;
  unlock(cfg: Config['audio']) {
    if (!cfg.enabled) return;
    resumeAudio();
    void player.load(cfg.playlistUrl);
    if (!this.unlocked || player.status === 'blocked') {
      this.unlocked = true;
      if (cfg.autoplay) void player.play();
    }
  }
  update(cfg: Config['audio'], holding: boolean, dt: number) {
    const target = cfg.fadeAtEnding && holding ? 0 : 1;
    this.endGain += (target - this.endGain) * Math.min(1, dt * 0.4);
    const volume = cfg.enabled ? cfg.volume : 0;
    player.setVolume(volume, this.endGain);
    // in the car the music comes out of the radio; leaving the car at the ending it opens up
    radioFx.update(dt, {
      volume: volume * this.endGain,
      clarity: endingView.p,
      radioVolume: cfg.radioVolume,
      endVolume: cfg.endVolume,
      radioAmount: cfg.radioAmount,
      dropouts: cfg.radioDropouts,
      staticAmount: cfg.radioStatic,
      playing: player.isPlaying,
    });
    if (!cfg.enabled && player.isPlaying) player.pause();
  }
  stop() {
    player.pause();
  }
}

export const audio: AudioEngine = new RadioAudio();
