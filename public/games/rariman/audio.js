// Rariman sound: every effect and the music loop are synthesised live with Web Audio. No audio files.
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.musicOn = true;
    this.bitFlip = 0;
    this.frightNode = null;
    this.step = 0;
    this.nextNote = 0;
    this.tempo = 112;
    this.theme = 0;
    this.playing = false;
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
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.9;
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = 0.32;
    // a touch of echo on the music bus
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.27;
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.music.connect(this.master);
    this.music.connect(delay);
    delay.connect(fb).connect(delay);
    delay.connect(wet).connect(this.master);
    // white noise buffer
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.timer = setInterval(() => this.schedule(), 40);
    return ctx;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  suspend() {
    if (this.ctx && this.ctx.state === "running") this.ctx.suspend().catch(() => {});
  }

  // ---------- primitives ----------
  tone({ type = "sine", f = 440, f2 = null, t = 0.15, v = 0.3, at = 0, attack = 0.005, out = null, q = null, filter = null, detune = 0 }) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, now);
    o.detune.value = detune;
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
      bq.Q.value = q ?? 1;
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

  // ---------- effects ----------
  bit() {
    // soft crystalline pickup, alternating between two notes of the current key
    this.bitFlip ^= 1;
    const base = [1046.5, 1318.5][this.bitFlip];
    this.tone({ type: "triangle", f: base, f2: base * 1.02, t: 0.07, v: 0.11 });
    this.tone({ type: "sine", f: base * 2, t: 0.04, v: 0.04 });
  }
  core() {
    this.tone({ type: "sawtooth", f: 120, f2: 960, t: 0.45, v: 0.18, filter: { f: 400, f2: 6000 }, q: 6 });
    this.tone({ type: "square", f: 660, t: 0.12, v: 0.08, at: 0.05 });
    this.tone({ type: "square", f: 990, t: 0.18, v: 0.08, at: 0.12 });
    this.noise({ t: 0.5, v: 0.12, f: 3000, f2: 9000, q: 2 });
  }
  frightStart(seconds) {
    const ctx = this.ensure();
    if (!ctx) return;
    this.frightStop();
    if (this.muted) return;
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = 55;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 6;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 18;
    lfo.connect(lfoGain).connect(o.frequency);
    const bq = ctx.createBiquadFilter();
    bq.type = "lowpass";
    bq.frequency.value = 420;
    bq.Q.value = 8;
    const wobble = ctx.createOscillator();
    wobble.frequency.value = 3;
    const wg = ctx.createGain();
    wg.gain.value = 260;
    wobble.connect(wg).connect(bq.frequency);
    const g = ctx.createGain();
    const now = ctx.currentTime;
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(0.09, now + 0.1);
    o.connect(bq).connect(g).connect(this.sfx);
    o.start();
    lfo.start();
    wobble.start();
    this.frightNode = { o, lfo, wobble, g, lfoNode: lfo };
    this.frightUntil = now + seconds;
  }
  frightFlash() {
    if (this.frightNode) this.frightNode.lfo.frequency.value = 13;
  }
  frightStop() {
    const n = this.frightNode;
    if (!n || !this.ctx) return;
    const now = this.ctx.currentTime;
    n.g.gain.setTargetAtTime(0, now, 0.05);
    for (const o of [n.o, n.lfo, n.wobble]) o.stop(now + 0.3);
    this.frightNode = null;
  }
  botDown(chain = 0) {
    const f = 300 * 2 ** (chain * 0.333);
    this.tone({ type: "square", f: f * 4, f2: f, t: 0.28, v: 0.14, filter: { f: 5000, f2: 800 } });
    this.tone({ type: "sine", f: f * 2, f2: f * 6, t: 0.2, v: 0.12, at: 0.08 });
    this.noise({ t: 0.25, v: 0.22, f: 2000, f2: 300, q: 0.7 });
  }
  death() {
    for (let i = 0; i < 6; i++) this.tone({ type: "triangle", f: 880 / (1 + i * 0.35), f2: 440 / (1 + i * 0.35), t: 0.22, v: 0.14, at: i * 0.16 });
    this.tone({ type: "sawtooth", f: 220, f2: 30, t: 1.4, v: 0.12, filter: { f: 1800, f2: 100 }, at: 0.1 });
    this.noise({ t: 1.2, v: 0.18, f: 900, f2: 80, q: 0.6, at: 0.1 });
  }
  hop() {
    this.noise({ t: 0.3, v: 0.12, f: 500, f2: 4000, q: 3 });
    this.tone({ type: "sine", f: 220, f2: 660, t: 0.22, v: 0.15 });
  }
  vault() {
    this.tone({ type: "triangle", f: 1568, t: 0.1, v: 0.08 });
    this.tone({ type: "triangle", f: 2093, t: 0.12, v: 0.08, at: 0.06 });
  }
  bonusSpawn() {
    [1568, 2093, 2637].forEach((f, i) => this.tone({ type: "sine", f, t: 0.25, v: 0.07, at: i * 0.07 }));
  }
  bonusEat() {
    [784, 988, 1175, 1568, 1976].forEach((f, i) => this.tone({ type: "square", f, t: 0.14, v: 0.07, at: i * 0.05, filter: { f: 4000 } }));
    this.noise({ t: 0.4, v: 0.08, f: 8000, q: 1, type: "highpass" });
  }
  extraLife() {
    [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone({ type: "square", f, t: 0.16, v: 0.09, at: i * 0.09, filter: { f: 3500 } }));
  }
  warp() {
    this.tone({ type: "sine", f: 200, f2: 1600, t: 0.35, v: 0.12 });
    this.noise({ t: 0.35, v: 0.1, f: 300, f2: 5000, q: 4 });
  }
  thunder(near = false) {
    this.noise({ t: near ? 2.4 : 3.2, v: near ? 0.5 : 0.3, f: near ? 400 : 180, f2: 40, type: "lowpass", q: 0.5, attack: near ? 0.01 : 0.12 });
    if (near) this.noise({ t: 0.25, v: 0.3, f: 3000, f2: 600, q: 0.5 });
  }
  click() {
    this.tone({ type: "triangle", f: 1400, t: 0.04, v: 0.06 });
  }
  intro() {
    // original 8-bar fanfare in D minor
    const notes = [[293.7, 0], [349.2, 0.14], [440, 0.28], [587.3, 0.42], [523.3, 0.7], [440, 0.84], [466.2, 0.98], [587.3, 1.26], [698.5, 1.54], [587.3, 1.82]];
    notes.forEach(([f, at], i) => {
      this.tone({ type: "square", f, t: 0.22, v: 0.08, at, filter: { f: 2600 } });
      if (i % 2 === 0) this.tone({ type: "triangle", f: f / 2, t: 0.3, v: 0.12, at });
    });
  }
  clear() {
    const arp = [587.3, 698.5, 880, 1174.7, 1396.9, 1760];
    arp.forEach((f, i) => this.tone({ type: "square", f, t: 0.18, v: 0.08, at: i * 0.08, filter: { f: 4000 } }));
    this.tone({ type: "sawtooth", f: 110, f2: 880, t: 1.2, v: 0.1, filter: { f: 300, f2: 6000 }, q: 4, at: 0.4 });
  }
  gameOver() {
    [440, 415.3, 392, 349.2, 293.7].forEach((f, i) => this.tone({ type: "triangle", f, t: 0.4, v: 0.12, at: i * 0.22 }));
  }

  // ---------- music ----------
  startMusic(theme = 0) {
    this.ensure();
    this.theme = theme;
    this.playing = true;
    if (this.ctx) this.nextNote = this.ctx.currentTime + 0.1;
  }
  stopMusic() {
    this.playing = false;
  }
  setTempo(bpm) {
    this.tempo = bpm;
  }
  schedule() {
    if (!this.ctx || !this.playing || this.muted || !this.musicOn) return;
    const ctx = this.ctx;
    const stepDur = 60 / this.tempo / 4;
    // four original progressions, one per maze theme
    const progs = [
      [[146.8, 174.6, 220], [116.5, 146.8, 174.6], [130.8, 164.8, 196], [110, 138.6, 164.8]],
      [[110, 130.8, 164.8], [87.3, 110, 130.8], [98, 116.5, 146.8], [82.4, 103.8, 123.5]],
      [[155.6, 196, 233.1], [130.8, 155.6, 196], [116.5, 146.8, 174.6], [103.8, 130.8, 155.6]],
      [[164.8, 207.7, 246.9], [138.6, 164.8, 207.7], [123.5, 155.6, 185], [146.8, 185, 220]],
    ];
    const prog = progs[this.theme % progs.length];
    while (this.nextNote < ctx.currentTime + 0.15) {
      const at = this.nextNote - ctx.currentTime;
      const bar = Math.floor(this.step / 16) % 4;
      const s = this.step % 16;
      const chord = prog[bar];
      // bass pulse on eighths
      if (s % 2 === 0) this.tone({ type: "sawtooth", f: chord[0] / 2, t: stepDur * 1.6, v: s % 8 === 0 ? 0.16 : 0.1, at, filter: { f: 520, f2: 220 }, q: 4, out: this.music });
      // arpeggio
      const pat = [0, 1, 2, 1, 2, 0, 1, 2];
      if (s % 2 === 1 || bar % 2 === 1) this.tone({ type: "square", f: chord[pat[s % 8]] * 2, t: stepDur * 0.9, v: 0.035, at, filter: { f: 2400 }, out: this.music });
      // kick and hats
      if (s % 4 === 0) this.tone({ type: "sine", f: 140, f2: 45, t: 0.18, v: 0.3, at, out: this.music });
      if (s % 4 === 2) this.noise({ t: 0.05, v: 0.06, f: 9000, type: "highpass", at, out: this.music });
      if (s === 12) this.noise({ t: 0.16, v: 0.1, f: 1800, q: 0.8, at, out: this.music });
      this.step++;
      this.nextNote += stepDur;
    }
  }
}
