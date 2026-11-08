// Synthesised sound (no audio files needed): gunshots per weapon class, explosions, pickups, UI.
import type { WeaponClass } from "./weapons";

export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  volume = 0.5;

  unlock() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch {
      this.ctx = null;
    }
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  private burst(dur: number, freq: number, q: number, gain: number, type: BiquadFilterType = "lowpass", pitchDrop = 0) {
    const c = this.ctx, m = this.master;
    if (!c || !m || !this.noise || gain < 0.005) return;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    if (pitchDrop) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * pitchDrop), c.currentTime + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0008, c.currentTime + dur);
    src.connect(f).connect(g).connect(m);
    src.start();
    src.stop(c.currentTime + dur + 0.05);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = "sine", to?: number, delay = 0) {
    const c = this.ctx, m = this.master;
    if (!c || !m) return;
    const o = c.createOscillator();
    o.type = type;
    const t0 = c.currentTime + delay;
    o.frequency.setValueAtTime(freq, t0);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(m);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  /** dist in metres for attenuation */
  shot(cls: WeaponClass, dist = 0) {
    const a = 1 / (1 + dist / 25);
    switch (cls) {
      case "pistol": this.burst(0.12, 2600, 0.8, 0.5 * a, "lowpass", 0.3); break;
      case "smg": this.burst(0.08, 3200, 0.7, 0.35 * a, "lowpass", 0.4); break;
      case "ar": this.burst(0.14, 2200, 0.8, 0.5 * a, "lowpass", 0.25); this.tone(140, 0.08, 0.15 * a, "square", 60); break;
      case "lmg": this.burst(0.12, 1900, 0.8, 0.45 * a, "lowpass", 0.3); break;
      case "shotgun": this.burst(0.3, 1500, 0.6, 0.8 * a, "lowpass", 0.2); this.tone(90, 0.18, 0.3 * a, "square", 40); break;
      case "dmr": this.burst(0.25, 2400, 0.7, 0.6 * a, "lowpass", 0.2); break;
      case "sniper": this.burst(0.5, 1800, 0.6, 0.9 * a, "lowpass", 0.12); this.tone(70, 0.3, 0.35 * a, "sawtooth", 35); break;
      case "launcher": this.burst(0.4, 800, 0.5, 0.6 * a, "bandpass", 0.5); break;
    }
  }
  explosion(dist = 0) {
    const a = 1 / (1 + dist / 60);
    this.burst(1.2, 900, 0.4, 1.0 * a, "lowpass", 0.08);
    this.tone(60, 0.8, 0.5 * a, "sine", 25);
  }
  hit(head: boolean) {
    this.tone(head ? 1500 : 900, 0.06, 0.18, "square", head ? 2200 : 700);
  }
  hurt() {
    this.tone(220, 0.15, 0.2, "sawtooth", 120);
  }
  pickup() {
    this.tone(660, 0.07, 0.18, "triangle", 990);
  }
  chest() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.18, 0.15, "triangle", undefined, i * 0.07));
  }
  reload() {
    this.tone(300, 0.05, 0.12, "square", 200);
    this.tone(500, 0.05, 0.12, "square", 350, 0.25);
  }
  levelUp() {
    [392, 523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.25, 0.16, "triangle", undefined, i * 0.08));
  }
  step() {
    this.burst(0.05, 500, 0.6, 0.06, "lowpass");
  }
  engine(rpm: number) {
    void rpm;
  }
  keycard() {
    [880, 1175, 1568].forEach((f, i) => this.tone(f, 0.2, 0.16, "sine", undefined, i * 0.1));
  }
}
