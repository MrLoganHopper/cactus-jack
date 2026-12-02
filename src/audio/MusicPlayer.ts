// Car-radio music player. Tracks come from a playlist JSON (default /audio/playlist.json):
//   { "tracks": [ { "title": "OVERPASS", "artist": "you", "url": "/audio/overpass.mp3" } ] }
// Drop your files in public/audio and edit that JSON; no code changes needed.

import { radioFx } from './RadioFX';

export interface Track {
  title: string;
  artist?: string;
  url: string;
}

export type RadioStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'blocked' | 'empty' | 'error';

class MusicPlayer {
  tracks: Track[] = [];
  index = 0;
  status: RadioStatus = 'idle';
  message = '';
  private el: HTMLAudioElement | null = null;
  private loading: Promise<void> | null = null;
  private loadedUrl = '';
  private volume = 0.7;
  private gain = 1;
  private errorsInARow = 0;
  private suspendedWhilePlaying = false;

  private ensureEl() {
    if (this.el) return this.el;
    const el = new Audio();
    el.preload = 'auto';
    // played through the car-radio effect (Web Audio); plain playback if that isn't available
    radioFx.attach(el);
    el.addEventListener('ended', () => this.next(true));
    el.addEventListener('playing', () => {
      this.status = 'playing';
      this.errorsInARow = 0;
    });
    el.addEventListener('pause', () => {
      if (this.status === 'playing') this.status = 'paused';
    });
    el.addEventListener('error', () => {
      const t = this.tracks[this.index];
      this.message = `missing ${t?.url ?? 'track'}`;
      this.status = 'error';
      console.warn('[radio] could not play', t?.url);
      if (++this.errorsInARow < this.tracks.length) setTimeout(() => this.next(true), 1200);
    });
    this.el = el;
    return el;
  }

  load(url: string) {
    if (this.loading && this.loadedUrl === url) return this.loading;
    this.loadedUrl = url;
    this.status = 'loading';
    this.loading = fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
      .then((json: unknown) => {
        const list = Array.isArray(json) ? json : (json as { tracks?: unknown }).tracks;
        this.tracks = (Array.isArray(list) ? list : []).filter(
          (t): t is Track => !!t && typeof (t as Track).url === 'string' && typeof (t as Track).title === 'string',
        );
        this.status = this.tracks.length ? 'paused' : 'empty';
        if (!this.tracks.length) this.message = 'no tracks in playlist';
      })
      .catch((e) => {
        this.tracks = [];
        this.status = 'empty';
        this.message = `playlist not found (${url}): ${(e as Error).message}`;
        console.warn('[radio]', this.message);
      });
    return this.loading;
  }

  get current(): Track | undefined {
    return this.tracks[this.index];
  }
  get currentTime() {
    return this.el?.currentTime ?? 0;
  }
  get duration() {
    const d = this.el?.duration ?? 0;
    return Number.isFinite(d) ? d : 0;
  }
  get isPlaying() {
    return this.status === 'playing';
  }

  private select(i: number) {
    if (!this.tracks.length) return;
    this.index = ((i % this.tracks.length) + this.tracks.length) % this.tracks.length;
    const el = this.ensureEl();
    el.src = this.tracks[this.index].url;
  }

  async play() {
    if (this.loading) await this.loading;
    if (!this.tracks.length) return;
    const el = this.ensureEl();
    if (!el.src) this.select(this.index);
    this.applyVolume();
    try {
      await el.play();
      this.status = 'playing';
    } catch (e) {
      // Browsers block audio until the first click/key; the next interaction retries.
      this.status = (e as DOMException).name === 'NotAllowedError' ? 'blocked' : 'error';
    }
  }

  pause() {
    this.el?.pause();
    if (this.tracks.length) this.status = 'paused';
  }

  toggle() {
    if (this.isPlaying) this.pause();
    else void this.play();
  }

  next(autoplay = this.isPlaying) {
    this.select(this.index + 1);
    if (autoplay) void this.play();
    else this.status = 'paused';
  }

  prev() {
    // Like a real radio: restart the track unless we're near its start.
    if (this.currentTime > 3 && this.el) {
      this.el.currentTime = 0;
      return;
    }
    const wasPlaying = this.isPlaying;
    this.select(this.index - 1);
    if (wasPlaying) void this.play();
  }

  /** Experience pause: stop, and remember whether to resume. */
  suspend() {
    this.suspendedWhilePlaying = this.isPlaying;
    if (this.isPlaying) this.pause();
  }
  resume() {
    if (this.suspendedWhilePlaying) void this.play();
    this.suspendedWhilePlaying = false;
  }

  setVolume(v: number, gain = 1) {
    this.volume = v;
    this.gain = gain;
    this.applyVolume();
  }
  private applyVolume() {
    if (!this.el) return;
    // routed through the radio effect: the level is set there (see AudioEngine.update)
    this.el.volume = radioFx.attached ? 1 : Math.min(1, Math.max(0, this.volume * this.gain));
  }
}

export const player = new MusicPlayer();
