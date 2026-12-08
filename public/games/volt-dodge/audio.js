// Volt Dodge sound: every effect and the music are synthesised live with Web Audio. No audio files.
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.playing = false;
    this.step = 0;
    this.nextNote = 0;
    this.tempo = 132;
    this.style = 0;
  }
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = 0.26;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.34;
    const fb = ctx.createGain();
    fb.gain.value = 0.25;
    this.music.connect(this.master);
    this.music.connect(delay);
    delay.connect(fb).connect(delay);
    delay.connect(this.master);
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.timer = setInterval(() => this.schedule(), 40);
    return ctx;
  }
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }
  suspend() {
    if (this.ctx && this.ctx.state === "running") this.ctx.suspend().catch(() => {});
  }
  tone({ type = "sine", f = 440, f2 = null, t = 0.15, v = 0.3, at = 0, attack = 0.005, out = null, filter = null, q = 1 }) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, now);
    if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), now + t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(v, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, now + t);
    let node = o;
    if (filter) {
      const bq = ctx.createBiquadFilter();
      bq.type = filter.type || "lowpass";
      bq.frequency.setValueAtTime(filter.f, now);
      if (filter.f2) bq.frequency.exponentialRampToValueAtTime(filter.f2, now + t);
      bq.Q.value = q;
      node.connect(bq);
      node = bq;
    }
    node.connect(g).connect(out || this.sfx);
    o.start(now);
    o.stop(now + t + 0.05);
  }
  noise({ t = 0.3, v = 0.3, f = 1200, f2 = null, type = "bandpass", q = 1, at = 0, out = null, attack = 0.005 }) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime + at;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    const bq = ctx.createBiquadFilter();
    bq.type = type;
    bq.frequency.setValueAtTime(f, now);
    if (f2) bq.frequency.exponentialRampToValueAtTime(f2, now + t);
    bq.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(v, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, now + t);
    s.connect(bq).connect(g).connect(out || this.sfx);
    s.start(now, Math.random());
    s.stop(now + t + 0.05);
  }

  // ---------------- effects
  throw(kind) {
    const k = { normal: 0, dash: 1, jump: 0.6, super: 2 }[kind] ?? 0;
    this.noise({ t: 0.18 + k * 0.08, v: 0.2 + k * 0.05, f: 800, f2: 3000 + k * 2500, q: 2 });
    this.tone({ type: "triangle", f: 300 + k * 120, f2: 140, t: 0.14, v: 0.08 });
  }
  hit(big) {
    this.noise({ t: big ? 0.35 : 0.16, v: big ? 0.55 : 0.4, f: 900, f2: 200, q: 0.7 });
    this.tone({ type: "square", f: big ? 160 : 220, f2: 50, t: big ? 0.35 : 0.18, v: 0.2, filter: { f: 1200 } });
    this.tone({ type: "sine", f: 90, f2: 40, t: 0.25, v: 0.35 });
  }
  catch(perfect) {
    this.noise({ t: 0.08, v: 0.35, f: 1800, q: 1.2 });
    this.tone({ type: "sine", f: 160, f2: 90, t: 0.12, v: 0.25 });
    if (perfect) [1318, 1760, 2637].forEach((f, i) => this.tone({ type: "triangle", f, t: 0.25, v: 0.07, at: 0.04 + i * 0.05 }));
  }
  dodge() {
    this.noise({ t: 0.22, v: 0.14, f: 400, f2: 2400, q: 2 });
  }
  jump() {
    this.tone({ type: "sine", f: 260, f2: 560, t: 0.16, v: 0.08 });
  }
  land() {
    this.noise({ t: 0.08, v: 0.12, f: 300, q: 0.8 });
  }
  pickup() {
    this.tone({ type: "triangle", f: 660, t: 0.07, v: 0.07 });
    this.tone({ type: "triangle", f: 990, t: 0.09, v: 0.06, at: 0.05 });
  }
  pass() {
    this.noise({ t: 0.12, v: 0.1, f: 1500, f2: 2500, q: 2 });
  }
  bounce() {
    this.tone({ type: "sine", f: 130, f2: 70, t: 0.1, v: 0.18 });
  }
  wall() {
    this.noise({ t: 0.1, v: 0.18, f: 600, q: 1 });
  }
  ko() {
    // derez: a falling glitchy chord
    for (let i = 0; i < 6; i++) this.tone({ type: "square", f: 880 / (1 + i * 0.3), f2: 110, t: 0.18, v: 0.07, at: i * 0.06, filter: { f: 3000 } });
    this.noise({ t: 0.9, v: 0.2, f: 3000, f2: 200, q: 0.5 });
    this.crowd(1.2);
  }
  crowd(level = 0.6) {
    this.noise({ t: 1.6, v: 0.12 * level, f: 900, q: 0.4, attack: 0.15 });
    this.noise({ t: 1.4, v: 0.08 * level, f: 2400, q: 0.6, attack: 0.2 });
  }
  whistle() {
    this.tone({ type: "sine", f: 2800, t: 0.5, v: 0.12 });
    this.tone({ type: "sine", f: 2830, t: 0.5, v: 0.1 });
  }
  superReady() {
    [523, 784, 1046].forEach((f, i) => this.tone({ type: "square", f, t: 0.14, v: 0.06, at: i * 0.06, filter: { f: 3000 } }));
  }
  superCharge() {
    this.tone({ type: "sawtooth", f: 90, f2: 900, t: 0.6, v: 0.16, filter: { f: 300, f2: 5000 }, q: 6 });
    this.noise({ t: 0.6, v: 0.15, f: 400, f2: 6000, q: 3 });
  }
  superRelease(id) {
    switch (id) {
      case "lance":
        for (let i = 0; i < 5; i++) this.noise({ t: 0.12, v: 0.3, f: 2000 + Math.random() * 4000, q: 4, at: i * 0.05 });
        this.tone({ type: "sawtooth", f: 1200, f2: 300, t: 0.4, v: 0.12, filter: { f: 4000 } });
        break;
      case "split":
        [1568, 1976, 2349].forEach((f, i) => this.tone({ type: "triangle", f, f2: f * 1.5, t: 0.3, v: 0.09, at: i * 0.04 }));
        break;
      case "crusher":
        this.tone({ type: "sawtooth", f: 120, f2: 600, t: 0.5, v: 0.14, filter: { f: 1500 } });
        this.tone({ type: "sine", f: 60, t: 0.6, v: 0.3, at: 0.3 });
        break;
      case "comet":
        this.tone({ type: "sine", f: 2400, f2: 600, t: 0.6, v: 0.1 });
        this.noise({ t: 0.6, v: 0.18, f: 6000, f2: 1500, q: 2 });
        break;
      case "phase":
        for (let i = 0; i < 3; i++) this.tone({ type: "square", f: 300 + i * 200, f2: 1200 + i * 300, t: 0.12, v: 0.08, at: i * 0.14, filter: { f: 3000 } });
        break;
      default:
        this.noise({ t: 0.7, v: 0.3, f: 500, f2: 120, q: 0.6 });
        this.tone({ type: "sawtooth", f: 200, f2: 80, t: 0.6, v: 0.14, filter: { f: 1000 } });
    }
  }
  blast() {
    this.noise({ t: 0.9, v: 0.5, f: 600, f2: 60, type: "lowpass", q: 0.6 });
    this.tone({ type: "sine", f: 70, f2: 30, t: 0.8, v: 0.4 });
  }
  freeze() {
    for (let i = 0; i < 6; i++) this.tone({ type: "sine", f: 2000 + i * 600, t: 0.3, v: 0.04, at: i * 0.03 });
  }
  phaseHop() {
    this.tone({ type: "square", f: 800, f2: 200, t: 0.1, v: 0.06, filter: { f: 2500 } });
  }
  win() {
    [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => this.tone({ type: "square", f, t: 0.22, v: 0.08, at: i * 0.1, filter: { f: 4000 } }));
    this.crowd(1.5);
  }
  lose() {
    [392, 370, 349, 330, 262].forEach((f, i) => this.tone({ type: "triangle", f, t: 0.4, v: 0.12, at: i * 0.18 }));
  }
  ui() {
    this.tone({ type: "triangle", f: 1200, t: 0.04, v: 0.06 });
  }
  intro() {
    [262, 330, 392, 523].forEach((f, i) => this.tone({ type: "sawtooth", f, t: 0.25, v: 0.06, at: i * 0.12, filter: { f: 2200 } }));
  }

  // ---------------- music: an original driving synthwave theme
  startMusic(style = 0) {
    this.ensure();
    this.style = style;
    this.playing = true;
    if (this.ctx) this.nextNote = this.ctx.currentTime + 0.1;
  }
  stopMusic() {
    this.playing = false;
  }
  schedule() {
    if (!this.ctx || !this.playing || this.muted) return;
    const ctx = this.ctx;
    const st = 60 / this.tempo / 4;
    const progs = [
      [[110, 164.8, 220], [87.3, 130.8, 174.6], [98, 146.8, 196], [82.4, 123.5, 164.8]],
      [[123.5, 185, 246.9], [98, 146.8, 196], [110, 164.8, 220], [92.5, 138.6, 185]],
    ];
    const prog = progs[this.style % 2];
    const lead = [0, 2, 1, 2, 0, 2, 1, 0];
    while (this.nextNote < ctx.currentTime + 0.15) {
      const at = this.nextNote - ctx.currentTime;
      const bar = Math.floor(this.step / 16) % 4, s = this.step % 16, ch = prog[bar];
      if (s % 4 === 0) this.tone({ type: "sine", f: 150, f2: 42, t: 0.22, v: 0.4, at, out: this.music });
      if (s % 8 === 4) this.noise({ t: 0.18, v: 0.16, f: 1900, q: 0.7, at, out: this.music });
      if (s % 2 === 1) this.noise({ t: 0.04, v: 0.05, f: 9000, type: "highpass", at, out: this.music });
      this.tone({ type: "sawtooth", f: ch[0] / 2, t: st * 0.9, v: s % 4 === 0 ? 0.16 : 0.1, at, filter: { f: 700, f2: 250 }, q: 5, out: this.music });
      if (s % 4 === 2) this.tone({ type: "square", f: ch[lead[(s / 2) | 0 % 8] % 3] * 2, t: st * 1.6, v: 0.035, at, filter: { f: 2800 }, out: this.music });
      if (s === 0) for (const f of ch) this.tone({ type: "sawtooth", f: f * 2, t: st * 14, v: 0.016, at, attack: 0.2, filter: { f: 1600 }, out: this.music });
      this.step++;
      this.nextNote += st;
    }
  }
}
