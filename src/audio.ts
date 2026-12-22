import { createAudio, type AudioManager } from '@pillowfort/web-kit/audio';

export type SfxKey =
  | 'snap'
  | 'click'
  | 'correct'
  | 'wrong'
  | 'hint_ping'
  | 'key_fanfare'
  | 'rush_alert'
  | 'firework_pop'
  | 'crowd_cheer';

class CarnivalAudio {
  private mgr: AudioManager;
  private loaded = false;
  private bgmStarted = false;
  private noiseBuffer: AudioBuffer | null = null;

  constructor() {
    this.mgr = createAudio({
      bgmVolume: 0.34,
      sfxVolume: 0.72,
      muteStorageKey: 'polygon_quest_muted',
      defaultSfxMinGapMs: 45,
    });
  }

  async init(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      await this.mgr.load({
        bgm: 'assets/audio/carnival_bgm.mp3',
        snap: 'assets/audio/snap.wav',
        click: 'assets/audio/click.wav',
        correct: 'assets/audio/correct.wav',
        wrong: 'assets/audio/wrong.wav',
        hint_ping: 'assets/audio/hint_ping.wav',
        key_fanfare: 'assets/audio/key_fanfare.wav',
        rush_alert: 'assets/audio/rush_alert.wav',
        firework_pop: 'assets/audio/firework_pop.wav',
        crowd_cheer: 'assets/audio/crowd_cheer.wav',
      });
    } catch {
      // Non-fatal in headless environments without audio codec
    }
  }

  unlockAndStartBgm(): void {
    this.mgr.unlock();
    if (!this.bgmStarted) {
      this.bgmStarted = true;
      this.mgr.playBgm('bgm', { loop: true, volume: 0.32, fadeMs: 600 });
    }
  }

  play(key: SfxKey, opts?: { volume?: number; rate?: number; jitter?: number }): void {
    this.mgr.playSfx(key, opts);
    if (key === 'correct') {
      this.playCorrectJingle();
    }
  }

  /**
   * Upbeat, super-rewarding musical chime/arpeggio jingle for correct answers.
   */
  playCorrectJingle(): void {
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    // Bright rising major-9th sparkle arpeggio: C5 -> E5 -> G5 -> B5 -> C6
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.048;
      const osc = ctx.createOscillator();
      osc.type = idx === notes.length - 1 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      // Subtle bright harmonic shimmer on top note
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(idx === notes.length - 1 ? 0.16 : 0.12, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + (idx === notes.length - 1 ? 0.42 : 0.22));

      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.45);
    });
  }

  /**
   * Snappy, energetic rising pitch-pop + airy whoosh for Polygon Dash Race jumps.
   */
  playDashJump(lane: 1 | 2): void {
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    const base = lane === 1 ? 260 : 310;

    // 1. Snappy spring-boing upward pitch sweep
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 2.65, now + 0.13);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.16);

    // 2. Crisp bright sparkle click at takeoff
    const hi = ctx.createOscillator();
    hi.type = 'sine';
    hi.frequency.setValueAtTime(base * 3.0, now + 0.02);
    hi.frequency.exponentialRampToValueAtTime(base * 4.2, now + 0.09);

    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0.001, now + 0.02);
    hg.gain.linearRampToValueAtTime(0.08, now + 0.03);
    hg.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    hi.connect(hg);
    hg.connect(bus);
    hi.start(now + 0.02);
    hi.stop(now + 0.11);

    // 3. Quick airy jump whoosh
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1100, now);
    bp.frequency.exponentialRampToValueAtTime(3400, now + 0.11);
    bp.Q.value = 1.8;

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.065, now + 0.015);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    noise.connect(bp);
    bp.connect(ng);
    ng.connect(bus);
    noise.start(now, Math.random(), 0.13);
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 2.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  private lastCrackleTime = 0;

  /**
   * Celebratory Grand Opening crowd cheers, applause swell & festive brass/bell fanfare.
   */
  playGrandOpeningCheer(): void {
    this.mgr.unlock();
    this.mgr.playSfx('crowd_cheer', { volume: 0.92 });
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    const noiseBuf = this.getNoiseBuffer(ctx);

    // 1. Swelling crowd chorus (four formant-filtered noise bands simulating cheering voices)
    const formants = [
      { freq: 580, q: 1.8, gain: 0.28 },
      { freq: 1180, q: 2.2, gain: 0.24 },
      { freq: 1950, q: 2.8, gain: 0.15 },
      { freq: 2900, q: 3.4, gain: 0.08 },
    ];
    for (const f of formants) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(f.freq * 0.8, now);
      filter.frequency.exponentialRampToValueAtTime(f.freq * 1.28, now + 0.48);
      filter.frequency.exponentialRampToValueAtTime(f.freq * 1.08, now + 1.55);
      filter.frequency.exponentialRampToValueAtTime(f.freq * 0.9, now + 2.95);
      filter.Q.value = f.q;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(f.gain, now + 0.26);
      g.gain.setValueAtTime(f.gain * 0.96, now + 1.65);
      g.gain.exponentialRampToValueAtTime(0.001, now + 3.0);

      src.connect(filter);
      filter.connect(g);
      g.connect(bus);
      src.start(now);
      src.stop(now + 3.05);
    }

    // 2. Crisp staggered applause clap bursts
    for (let i = 0; i < 30; i++) {
      const t = now + 0.04 + i * 0.085 + Math.random() * 0.045;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 1650 + Math.random() * 1850;
      hp.Q.value = 1.6;

      const g = ctx.createGain();
      const peak = 0.11 + Math.random() * 0.08;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.064);

      src.connect(hp);
      hp.connect(g);
      g.connect(bus);
      src.start(t, Math.random() * 1.2, 0.075);
    }

    // 3. Bright celebratory carnival brass/bell fanfare arpeggio + final chord (C5 - E5 - G5 - C6 - E6 - G6)
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.072;
      const osc = ctx.createOscillator();
      osc.type = idx >= 3 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.15, t + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.72);

      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.76);
    });
  }

  /**
   * Rising firework rocket launch whistle/whoosh.
   */
  playFireworkLaunch(): void {
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    // Soft whistling sine glide
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420 + Math.random() * 180, now);
    osc.frequency.exponentialRampToValueAtTime(1750 + Math.random() * 480, now + 0.36);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.075, now + 0.045);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.4);

    // Airy whoosh tail
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900 + Math.random() * 250, now);
    bp.frequency.exponentialRampToValueAtTime(3200, now + 0.34);
    bp.Q.value = 1.7;

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.08, now + 0.04);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    noise.connect(bp);
    bp.connect(ng);
    ng.connect(bus);
    noise.start(now, Math.random(), 0.38);
  }

  /**
   * Layered firework burst boom + sparkling high-frequency crackles.
   */
  playFireworkBoom(isBig = false): void {
    this.mgr.playSfx('firework_pop', { volume: isBig ? 0.72 : 0.58, jitter: 0.18 });
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    const noiseBuf = this.getNoiseBuffer(ctx);

    // 1. Punchy low-end pop/boom
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime((isBig ? 145 : 165) + Math.random() * 32, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + (isBig ? 0.32 : 0.24));

    const g = ctx.createGain();
    g.gain.setValueAtTime(isBig ? 0.34 : 0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isBig ? 0.35 : 0.27));

    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.37);

    // 2. Crisp burst noise shell pop
    const pop = ctx.createBufferSource();
    pop.buffer = noiseBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3000, now);
    lp.frequency.exponentialRampToValueAtTime(310, now + 0.34);

    const pg = ctx.createGain();
    pg.gain.setValueAtTime(isBig ? 0.3 : 0.24, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    pop.connect(lp);
    lp.connect(pg);
    pg.connect(bus);
    pop.start(now, Math.random(), 0.38);

    // 3. Sparkling crackle grains
    const grainCount = isBig ? 12 : 8;
    for (let i = 0; i < grainCount; i++) {
      const t = now + 0.06 + i * 0.04 + Math.random() * 0.035;
      const crackle = ctx.createBufferSource();
      crackle.buffer = noiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3200 + Math.random() * 2400;

      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.11, t);
      cg.gain.exponentialRampToValueAtTime(0.001, t + 0.038);

      crackle.connect(hp);
      hp.connect(cg);
      cg.connect(bus);
      crackle.start(t, Math.random() * 1.4, 0.048);
    }
  }

  /**
   * Subtle crisp secondary glitter/crackle snap for multi-stage firework bursts.
   */
  playFireworkCrackle(): void {
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    if (now - this.lastCrackleTime < 0.055) return;
    this.lastCrackleTime = now;

    const noiseBuf = this.getNoiseBuffer(ctx);
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.022 + Math.random() * 0.014;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3800 + Math.random() * 2200;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.075, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.028);

      src.connect(hp);
      hp.connect(g);
      g.connect(bus);
      src.start(t, Math.random() * 1.4, 0.035);
    }
  }

  /**
   * Bright chime when purchasing a Carnival Extra from the shop.
   */
  playPurchase(): void {
    this.mgr.playSfx('correct', { volume: 0.55, rate: 1.15 });
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    const freqs = [880, 1174.66, 1567.98];
    freqs.forEach((freq, idx) => {
      const t = now + idx * 0.055;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  /**
   * Exciting, punchy brass & glockenspiel carnival fanfare jingle when Ticket Rush Hour triggers.
   */
  playRushHourBell(): void {
    this.mgr.playSfx('rush_alert', { volume: 0.82 });
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    // Punchy syncopated carnival fanfare: D5 - D5 - F#5 - A5 - D6! (+ shimmering fifth chord)
    const melody: { freq: number; t: number; dur: number; type: OscillatorType; gain: number }[] = [
      { freq: 587.33, t: 0.0, dur: 0.12, type: 'sawtooth', gain: 0.11 },
      { freq: 587.33, t: 0.11, dur: 0.12, type: 'sawtooth', gain: 0.11 },
      { freq: 739.99, t: 0.22, dur: 0.14, type: 'triangle', gain: 0.15 },
      { freq: 880.0, t: 0.34, dur: 0.16, type: 'triangle', gain: 0.16 },
      { freq: 1174.66, t: 0.46, dur: 0.48, type: 'triangle', gain: 0.18 },
      { freq: 1479.98, t: 0.48, dur: 0.48, type: 'sine', gain: 0.12 },
      { freq: 1760.0, t: 0.51, dur: 0.46, type: 'sine', gain: 0.09 },
    ];

    for (const n of melody) {
      const start = now + n.t;
      const osc = ctx.createOscillator();
      osc.type = n.type;
      osc.frequency.setValueAtTime(n.freq, start);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = n.type === 'sawtooth' ? 2200 : 5200;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(n.gain, start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, start + n.dur);

      osc.connect(lp);
      lp.connect(g);
      g.connect(bus);
      osc.start(start);
      osc.stop(start + n.dur + 0.03);
    }
  }

  /**
   * Sparkling golden chime when earning 2x bonus tickets during Ticket Rush Hour.
   */
  playRushTicketChime(): void {
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    const notes = [1046.5, 1318.51];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.045;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  /**
   * Snappy carnival ball-toss whoosh + soft leather pop when throwing a ball in Polygon Pop!.
   */
  playBallThrow(player: 1 | 2): void {
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    const baseFreq = player === 1 ? 230 : 275;

    // 1. Short upward toss pop
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.9, now + 0.085);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.105);

    // 2. Crisp airy ball whoosh
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(player === 1 ? 950 : 1150, now);
    bp.frequency.exponentialRampToValueAtTime(player === 1 ? 2600 : 3000, now + 0.11);
    bp.Q.value = 1.6;

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.085, now + 0.015);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    noise.connect(bp);
    bp.connect(ng);
    ng.connect(bus);
    noise.start(now, Math.random(), 0.13);
  }

  /**
   * Crisp balloon/target pop + rising combo chime for Polygon Pop! Reflex Booth.
   */
  playPopHit(combo: number, isGoldenStar: boolean): void {
    this.mgr.playSfx('snap', { volume: 0.45, rate: Math.min(1.5, 1.0 + combo * 0.04) });
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    // 1. Snappy carnival balloon pop (fast pitch-drop sine thump)
    const popOsc = ctx.createOscillator();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(isGoldenStar ? 560 : 420, now);
    popOsc.frequency.exponentialRampToValueAtTime(110, now + 0.065);

    const popGain = ctx.createGain();
    popGain.gain.setValueAtTime(0.24, now);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    popOsc.connect(popGain);
    popGain.connect(bus);
    popOsc.start(now);
    popOsc.stop(now + 0.08);

    // 2. Rising musical chime scaled by co-op combo
    const semitone = Math.min(14, Math.max(0, combo - 1));
    const baseFreq = 523.25 * Math.pow(2, semitone / 12);
    const notes = isGoldenStar ? [baseFreq, baseFreq * 1.25, baseFreq * 1.5] : [baseFreq, baseFreq * 1.25];
    notes.forEach((freq, idx) => {
      const t = now + 0.02 + idx * 0.045;
      const osc = ctx.createOscillator();
      osc.type = isGoldenStar ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(isGoldenStar ? 0.16 : 0.12, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + (isGoldenStar ? 0.26 : 0.17));

      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.28);
    });
  }

  /**
   * Short playful carnival buzzer when hitting a non-matching decoy shape.
   */
  playDecoyBuzz(): void {
    this.mgr.playSfx('wrong', { volume: 0.45, rate: 0.92 });
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.linearRampToValueAtTime(118, now + 0.18);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 720;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(lp);
    lp.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  /**
   * Bright two-tone carnival whistle/chime when the Target Rule shifts mid-round.
   */
  playRuleShift(): void {
    this.mgr.playSfx('hint_ping', { volume: 0.65, rate: 1.15 });
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    const freqs = [659.25, 880, 1174.66];
    freqs.forEach((freq, idx) => {
      const t = now + idx * 0.065;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.15, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  /**
   * Playful water splash (filtered noise burst + bubbly droplet blips) for Duck Pond.
   */
  playWaterSplash(big = false): void {
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(big ? 1400 : 1100, now);
    bp.frequency.exponentialRampToValueAtTime(420, now + (big ? 0.24 : 0.16));
    bp.Q.value = 1.4;

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(big ? 0.19 : 0.13, now + 0.014);
    ng.gain.exponentialRampToValueAtTime(0.001, now + (big ? 0.25 : 0.17));

    noise.connect(bp);
    bp.connect(ng);
    ng.connect(bus);
    noise.start(now, Math.random(), big ? 0.27 : 0.19);

    // Cute water-droplet upward bubble blips
    const blips = big ? 3 : 2;
    for (let i = 0; i < blips; i++) {
      const t = now + 0.02 + i * 0.042;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const startF = 340 + i * 110 + Math.random() * 60;
      osc.frequency.setValueAtTime(startF, t);
      osc.frequency.exponentialRampToValueAtTime(startF * 2.1, t + 0.065);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);

      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.085);
    }
  }

  /**
   * Cheerful cartoon rubber-duck quack when flipping a non-matching duck back into the pond.
   */
  playDuckQuack(): void {
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    const quacks = [0, 0.115];
    quacks.forEach((offset, idx) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const base = idx === 0 ? 410 : 375;
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 0.66, t + 0.085);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1250, t);
      bp.frequency.exponentialRampToValueAtTime(760, t + 0.085);
      bp.Q.value = 3.2;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.014);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.095);

      osc.connect(bp);
      bp.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.105);
    });
  }

  /**
   * Sparkling carnival chime + splash celebration when finding the matching Duck Pond shape.
   */
  playDuckMatchChime(streak: number): void {
    this.playWaterSplash(true);
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    const shift = Math.min(12, Math.max(0, streak - 1));
    const root = 523.25 * Math.pow(2, shift / 12);
    const notes = [root, root * 1.25, root * 1.5, root * 2];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.048;
      const osc = ctx.createOscillator();
      osc.type = idx === notes.length - 1 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);

      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  /**
   * Breezy spinning ring-toss whoosh when launching a carnival ring.
   */
  playRingWhoosh(player: 1 | 2): void {
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(player === 1 ? 820 : 980, now);
    bp.frequency.exponentialRampToValueAtTime(player === 1 ? 2600 : 3000, now + 0.15);
    bp.Q.value = 2.0;

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.11, now + 0.025);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    noise.connect(bp);
    bp.connect(ng);
    ng.connect(bus);
    noise.start(now, Math.random(), 0.19);

    // Subtle plastic ring flick
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(player === 1 ? 320 : 380, now);
    osc.frequency.exponentialRampToValueAtTime(player === 1 ? 640 : 740, now + 0.09);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.1, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /**
   * Bright carnival ringer clink + harmonic bell chime when ringing the target geometric stake!
   */
  playStakeClink(streak: number): void {
    this.mgr.playSfx('snap', { volume: 0.48, rate: 1.25 });
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    // Metallic/brass ringer clink overtones
    const clinkFreqs = [1396.91, 2093.0, 2793.83];
    clinkFreqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.13 / (idx + 1), now + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

      osc.connect(g);
      g.connect(bus);
      osc.start(now);
      osc.stop(now + 0.26);
    });

    // Ascending victory chime scaled by streak
    const shift = Math.min(12, Math.max(0, streak - 1));
    const root = 587.33 * Math.pow(2, shift / 12);
    [root, root * 1.25, root * 1.5].forEach((freq, idx) => {
      const t = now + 0.045 + idx * 0.048;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.13, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  /**
   * Short wooden board clack when a tossed ring misses the target stake.
   */
  playRingBounce(): void {
    const ctx = this.mgr.context;
    const bus = this.mgr.sfxGain;
    if (!ctx || !bus || this.mgr.isMuted()) return;

    const now = ctx.currentTime;
    [0, 0.075].forEach((off, idx) => {
      const t = now + off;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(idx === 0 ? 220 : 175, t);
      osc.frequency.exponentialRampToValueAtTime(95, t + 0.06);

      const g = ctx.createGain();
      g.gain.setValueAtTime(idx === 0 ? 0.16 : 0.09, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.068);

      osc.connect(g);
      g.connect(bus);
      osc.start(t);
      osc.stop(t + 0.075);
    });
  }

  toggleMute(): boolean {
    const next = !this.mgr.isMuted();
    this.mgr.setMuted(next);
    return next;
  }

  isMuted(): boolean {
    return this.mgr.isMuted();
  }
}

export const audio = new CarnivalAudio();
