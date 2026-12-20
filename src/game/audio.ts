/**
 * Pure Web Audio retro chiptune SFX + subordinate BGM synthesizer.
 *
 * Strictly obeys YouTube Playables audio subordination:
 * - When `hostAudioEnabled === false`, all audio is immediately silenced and
 *   no in-game SFX/BGM toggle can override host mute.
 */

export class RetroAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private hostAudioEnabled = true;
  private bgmPreferred = false;
  private paused = false;
  private bgmTimer: number | null = null;
  private bgmStep = 0;

  private lastShootAt = 0;
  private lastHitAt = 0;
  private lastGemAt = 0;
  private gemStreak = 0;

  public setHostAudioEnabled(enabled: boolean): void {
    this.hostAudioEnabled = Boolean(enabled);
    this.syncOutputState();
  }

  public isHostAudioEnabled(): boolean {
    return this.hostAudioEnabled;
  }

  public isBgmPreferred(): boolean {
    return this.bgmPreferred;
  }

  public isBgmEffectivelyPlaying(): boolean {
    return this.hostAudioEnabled && this.bgmPreferred && !this.paused;
  }

  public toggleBgm(): boolean {
    // Subordinate toggle: cannot override YouTube host mute!
    if (!this.hostAudioEnabled) {
      this.syncOutputState();
      return false;
    }
    this.bgmPreferred = !this.bgmPreferred;
    if (this.bgmPreferred) {
      this.unlock();
    }
    this.syncOutputState();
    return this.bgmPreferred;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.syncOutputState();
  }

  public unlock(): void {
    if (!this.hostAudioEnabled || this.paused) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    this.syncOutputState();
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      const sfx = ctx.createGain();
      const bgm = ctx.createGain();

      master.gain.value = this.hostAudioEnabled && !this.paused ? 0.85 : 0;
      sfx.gain.value = 0.58;
      bgm.gain.value = 0.22;

      sfx.connect(master);
      bgm.connect(master);
      master.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = master;
      this.sfxGain = sfx;
      this.bgmGain = bgm;
      this.noiseBuffer = this.createNoiseBuffer(ctx);
      return ctx;
    } catch {
      return null;
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.45);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Retro LFSR-like stepped noise for authentic 8-bit percussion & explosions
    let reg = 0x7fff;
    for (let i = 0; i < length; i++) {
      const bit = ((reg >> 0) ^ (reg >> 1)) & 1;
      reg = (reg >> 1) | (bit << 14);
      data[i] = (reg & 1 ? 1 : -1) * 0.85;
    }
    return buffer;
  }

  private syncOutputState(): void {
    const shouldBeAudible = this.hostAudioEnabled && !this.paused;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(shouldBeAudible ? 0.85 : 0, now);
      if (!shouldBeAudible && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      } else if (shouldBeAudible && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    }

    if (shouldBeAudible && this.bgmPreferred) {
      this.startBgmLoop();
    } else {
      this.stopBgmLoop();
    }
  }

  private canPlay(): boolean {
    if (!this.hostAudioEnabled || this.paused) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return ctx.state === 'running';
  }

  private playTone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    volume: number,
    delay = 0,
    dest?: GainNode | null,
  ): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, freqStart), now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.012, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(dest ?? this.sfxGain);
    osc.start(now);
    osc.stop(now + duration + 0.015);
  }

  private playNoise(duration: number, volume: number, filterFreq: number, delay = 0): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(120, filterFreq * 0.25), now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + duration + 0.015);
  }

  public playShoot(): void {
    if (!this.canPlay()) return;
    const nowMs = performance.now();
    if (nowMs - this.lastShootAt < 55) return;
    this.lastShootAt = nowMs;
    const pitchJitter = 0.94 + Math.random() * 0.14;
    this.playTone('square', 820 * pitchJitter, 260 * pitchJitter, 0.065, 0.13);
  }

  public playHit(): void {
    if (!this.canPlay()) return;
    const nowMs = performance.now();
    if (nowMs - this.lastHitAt < 40) return;
    this.lastHitAt = nowMs;
    this.playTone('triangle', 260, 110, 0.045, 0.14);
  }

  public playKill(big = false): void {
    if (!this.canPlay()) return;
    if (big) {
      this.playNoise(0.28, 0.34, 1800);
      this.playTone('sawtooth', 240, 48, 0.3, 0.24);
      this.playTone('square', 460, 92, 0.18, 0.16, 0.04);
    } else {
      this.playNoise(0.11, 0.19, 2200);
      this.playTone('square', 360, 95, 0.1, 0.14);
    }
  }

  public playNova(): void {
    if (!this.canPlay()) return;
    this.playTone('sawtooth', 160, 640, 0.09, 0.2);
    this.playTone('triangle', 520, 72, 0.32, 0.26, 0.04);
    this.playNoise(0.22, 0.22, 3200, 0.02);
  }

  public playChain(): void {
    if (!this.canPlay()) return;
    this.playTone('square', 1320, 480, 0.06, 0.14);
    this.playTone('sawtooth', 980, 1760, 0.07, 0.11, 0.03);
  }

  public playGem(): void {
    if (!this.canPlay()) return;
    const nowMs = performance.now();
    if (nowMs - this.lastGemAt < 380) {
      this.gemStreak = Math.min(10, this.gemStreak + 1);
    } else {
      this.gemStreak = 0;
    }
    this.lastGemAt = nowMs;
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5, 1567.98, 1760, 2093];
    const freq = pentatonic[this.gemStreak % pentatonic.length];
    this.playTone('triangle', freq, freq * 1.25, 0.075, 0.16);
  }

  public playHeal(): void {
    if (!this.canPlay()) return;
    this.playTone('triangle', 523.25, 659.25, 0.11, 0.2, 0);
    this.playTone('triangle', 659.25, 1046.5, 0.16, 0.2, 0.08);
  }

  public playLevelUp(): void {
    if (!this.canPlay()) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this.playTone('square', freq, freq, 0.12, 0.18, i * 0.065);
    });
  }

  public playUpgradePick(): void {
    if (!this.canPlay()) return;
    this.playTone('square', 659.25, 880, 0.08, 0.16, 0);
    this.playTone('triangle', 880, 1318.5, 0.14, 0.18, 0.06);
  }

  public playHurt(): void {
    if (!this.canPlay()) return;
    this.playTone('sawtooth', 190, 62, 0.18, 0.26);
    this.playNoise(0.12, 0.22, 950);
  }

  public playBossAlert(): void {
    if (!this.canPlay()) return;
    this.playTone('sawtooth', 220, 330, 0.15, 0.22, 0);
    this.playTone('sawtooth', 220, 330, 0.15, 0.22, 0.18);
    this.playTone('square', 146.83, 110, 0.26, 0.24, 0.36);
  }

  public playGameOver(): void {
    if (!this.canPlay()) return;
    const notes = [440, 392, 349.23, 261.63];
    notes.forEach((freq, i) => {
      this.playTone('sawtooth', freq, freq * 0.92, 0.18, 0.2, i * 0.11);
    });
  }

  public playUiClick(): void {
    if (!this.canPlay()) return;
    this.playTone('square', 660, 880, 0.045, 0.12);
  }

  public resetStreak(): void {
    this.gemStreak = 0;
  }

  private startBgmLoop(): void {
    if (this.bgmTimer !== null) return;
    // 136 BPM sixteenth-note chiptune pulse (~110 ms per step)
    const bassSeq = [
      110, 110, 220, 110, 130.81, 130.81, 261.63, 130.81,
      146.83, 146.83, 293.66, 146.83, 164.81, 146.83, 130.81, 98,
    ];
    const arpSeq = [
      440, 523.25, 659.25, 880, 523.25, 659.25, 783.99, 1046.5,
      587.33, 659.25, 880, 1174.66, 659.25, 783.99, 987.77, 880,
    ];

    this.bgmTimer = window.setInterval(() => {
      if (!this.hostAudioEnabled || !this.bgmPreferred || this.paused) {
        this.stopBgmLoop();
        return;
      }
      if (!this.ctx || !this.bgmGain || this.ctx.state !== 'running') return;
      const step = this.bgmStep % 16;
      const bass = bassSeq[step];
      const arp = arpSeq[step];
      this.playTone('triangle', bass, bass, 0.095, 0.32, 0, this.bgmGain);
      if (step % 2 === 0 || step % 4 === 3) {
        this.playTone('square', arp, arp, 0.06, 0.12, 0, this.bgmGain);
      }
      this.bgmStep = (this.bgmStep + 1) % 64;
    }, 115);
  }

  private stopBgmLoop(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }
}
