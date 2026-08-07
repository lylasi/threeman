// 简易音效 — 用 Web Audio 合成，无需外部资源

export class AudioFX {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private lastShot = 0;

  /** 必须在用户点击后调用（浏览器自动播放策略） */
  init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
      const len = this.ctx.sampleRate * 0.2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    } catch {
      this.ctx = null;
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur);
  }

  private noise(dur: number, vol: number, filterFreq: number): void {
    if (!this.ctx || !this.noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, t);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(gain).connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur);
  }

  shot(): void {
    if (!this.ctx) return;
    // 限流：最多 25 发/秒
    const now = performance.now();
    if (now - this.lastShot < 40) return;
    this.lastShot = now;
    this.noise(0.09, 0.25, 2200);
    this.tone(160, 0.07, 'square', 0.06);
  }

  melee(): void {
    this.tone(120, 0.1, 'square', 0.12);
    this.noise(0.08, 0.15, 900);
  }

  hit(): void {
    this.tone(340, 0.06, 'triangle', 0.16);
    this.noise(0.05, 0.1, 1600);
  }

  hurt(): void {
    this.tone(220, 0.12, 'sawtooth', 0.14);
  }

  pickup(): void {
    this.tone(660, 0.07, 'sine', 0.14);
    setTimeout(() => this.tone(880, 0.09, 'sine', 0.12), 60);
  }

  reload(): void {
    this.tone(520, 0.05, 'triangle', 0.1);
    setTimeout(() => this.tone(480, 0.06, 'triangle', 0.1), 90);
  }

  empty(): void {
    this.tone(300, 0.05, 'square', 0.1);
  }

  death(): void {
    this.tone(300, 0.4, 'sawtooth', 0.16);
    this.tone(150, 0.6, 'sawtooth', 0.14);
  }

  boom(): void {
    if (!this.ctx) return;
    this.noise(0.5, 0.4, 500);
    this.tone(90, 0.5, 'sawtooth', 0.22);
  }
}
