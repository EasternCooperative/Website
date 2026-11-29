/**
 * Soft, synthesized clicks for the marble funnel. No audio files: each collision is a short sine
 * note from a pentatonic scale, so the cascade sounds like a wind chime and never clashes. It is always on and quiet by design.
 */

/** C major pentatonic across two octaves, from C5. */
export const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];

/** Slower than this is resting contact, not an impact. */
export const MIN_SPEED = 1.2;
/** At or above this speed a hit is as loud as it gets. */
export const MAX_SPEED = 9;
/** Loudest single note. The funnel is background texture, not a feature. */
export const PEAK_GAIN = 0.05;
/** Never more than this many notes at once, and never closer together than this many ms. */
export const MAX_VOICES = 8;
export const MIN_GAP_MS = 35;

export const noteFor = (seed: number) => NOTES[Math.abs(Math.trunc(seed)) % NOTES.length];

/** 0 for a resting touch, up to 1 for a hard hit; eased so soft taps stay audible but gentle. */
export const loudness = (speed: number) => {
  if (!(speed >= MIN_SPEED)) return 0;
  return Math.sqrt(Math.min(1, (speed - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)));
};

export const soundSupported = () =>
  typeof window !== 'undefined' &&
  !!(window.AudioContext ?? (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext);

export class MarbleSound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private voices = 0;
  private last = 0;
  private unlock = () => {
    void this.ctx?.resume().catch(() => {});
  };

  /**
   * Browsers keep audio suspended until the visitor has interacted with the page. If they already
   * have (they usually clicked to get here) it starts at once; otherwise the first tap, click or
   * key press starts it, and marbles are silent until then.
   */
  start() {
    if (this.ctx || !soundSupported()) return;
    const Ctor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.unlock();
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, this.unlock);
  }

  play(speed: number, seed: number) {
    const ctx = this.ctx;
    const level = loudness(speed);
    // A suspended context would queue notes and release them all at once, so skip them instead.
    if (!ctx || ctx.state !== 'running' || !this.master || !level || this.voices >= MAX_VOICES) return;
    const now = ctx.currentTime;
    if ((now - this.last) * 1000 < MIN_GAP_MS) return;
    this.last = now;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = noteFor(seed);
    // A 4 ms attack avoids a click, then a quick exponential fade.
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(PEAK_GAIN * level, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(gain).connect(this.master);
    this.voices++;
    osc.onended = () => {
      this.voices--;
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.18);
  }

  close() {
    for (const type of ['pointerdown', 'keydown']) window.removeEventListener(type, this.unlock);
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.master = null;
  }
}
