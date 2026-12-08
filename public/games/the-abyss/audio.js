// The Abyss sound: every effect, the live crowd and the industrial soundtrack are synthesised with Web Audio.
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.playing = false;
    this.step = 0;
    this.nextNote = 0;
    this.tempo = 124;
    this.hype = 0.3;
    this.chantT = 0;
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
    this.master.gain.value = this.muted ? 0 : 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    // a big concrete room for the hits
    this.verb = ctx.createConvolver();
    const len = ctx.sampleRate * 1.6;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    this.verb.buffer = ir;
    const vg = ctx.createGain();
    vg.gain.value = 0.22;
    this.sfx.connect(this.verb).connect(vg).connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = 0.22;
    this.music.connect(this.master);
    const nlen = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, nlen, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < nlen; i++) d[i] = Math.random() * 2 - 1;
    this.timer = setInterval(() => this.schedule(), 40);
    return ctx;
  }
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }
  suspend() {
    if (this.ctx && this.ctx.state === "running") this.ctx.suspend().catch(() => {});
  }
  tone({ type = "sine", f = 440, f2 = null, t = 0.15, v = 0.3, at = 0, attack = 0.004, out = null, filter = null, q = 1 }) {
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
  noise({ t = 0.3, v = 0.3, f = 1200, f2 = null, type = "bandpass", q = 1, at = 0, out = null, attack = 0.004, rate = 1 }) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime + at;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.playbackRate.value = rate;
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
    s.start(now, Math.random() * 1.5);
    s.stop(now + t + 0.05);
  }

  // ------------------------------------------------------------ effects
  ui() {
    this.tone({ type: "square", f: 880, f2: 1320, t: 0.06, v: 0.06 });
  }
  thud(big = false) {
    this.tone({ type: "sine", f: big ? 120 : 160, f2: 45, t: big ? 0.3 : 0.16, v: big ? 0.7 : 0.45 });
    this.noise({ t: big ? 0.2 : 0.09, v: big ? 0.45 : 0.3, f: big ? 900 : 1600, type: "lowpass" });
  }
  punch() {
    this.thud(false);
    this.noise({ t: 0.05, v: 0.2, f: 3000, type: "highpass" });
  }
  crunch() {
    this.thud(true);
    for (let k = 0; k < 4; k++) this.noise({ t: 0.04, v: 0.25, f: 2000 + k * 800, q: 4, at: k * 0.025 });
    this.tone({ type: "sawtooth", f: 90, f2: 40, t: 0.25, v: 0.15, filter: { f: 400 } });
  }
  whoosh() {
    this.noise({ t: 0.18, v: 0.16, f: 600, f2: 2400, q: 1.5 });
  }
  slash() {
    this.noise({ t: 0.12, v: 0.25, f: 5000, f2: 1800, q: 2 });
  }
  clang() {
    for (const f of [520, 780, 1240]) this.tone({ type: "triangle", f, f2: f * 0.98, t: 0.6, v: 0.12 });
    this.noise({ t: 0.08, v: 0.3, f: 3000 });
  }
  zap(long = false) {
    for (let k = 0; k < (long ? 8 : 4); k++) this.tone({ type: "sawtooth", f: 1800 + Math.random() * 1600, f2: 300, t: 0.06, v: 0.12, at: k * 0.03 });
    this.noise({ t: long ? 0.5 : 0.2, v: 0.2, f: 4000, type: "highpass" });
  }
  gun(kind) {
    if (kind === "scatter") {
      this.noise({ t: 0.35, v: 0.7, f: 900, type: "lowpass" });
      this.tone({ type: "sine", f: 90, f2: 35, t: 0.3, v: 0.6 });
    } else if (kind === "nailgun") {
      this.noise({ t: 0.05, v: 0.3, f: 2500, q: 3 });
      this.tone({ type: "square", f: 260, f2: 120, t: 0.05, v: 0.1 });
    } else {
      this.tone({ type: "square", f: 1400, f2: 180, t: 0.14, v: 0.22 });
      this.noise({ t: 0.12, v: 0.3, f: 2000 });
    }
  }
  rail() {
    this.tone({ type: "sawtooth", f: 200, f2: 2400, t: 0.25, v: 0.25, filter: { f: 3000 } });
    this.tone({ type: "sine", f: 60, f2: 30, t: 0.6, v: 0.6, at: 0.2 });
    this.noise({ t: 0.6, v: 0.4, f: 6000, f2: 400, at: 0.2 });
  }
  saw() {
    this.tone({ type: "sawtooth", f: 110 + Math.random() * 20, f2: 140, t: 0.12, v: 0.18, filter: { f: 1800 } });
    this.noise({ t: 0.1, v: 0.12, f: 3000, q: 2 });
  }
  explode() {
    this.tone({ type: "sine", f: 70, f2: 22, t: 1.2, v: 0.95 });
    this.noise({ t: 1.6, v: 0.8, f: 1800, f2: 120, type: "lowpass" });
    this.noise({ t: 0.3, v: 0.5, f: 5000, type: "highpass" });
  }
  hiss() {
    this.noise({ t: 1.2, v: 0.25, f: 6000, type: "highpass", attack: 0.1 });
  }
  glass() {
    for (let k = 0; k < 7; k++) this.tone({ type: "triangle", f: 2400 + Math.random() * 3000, t: 0.15 + Math.random() * 0.2, v: 0.08, at: Math.random() * 0.08 });
    this.noise({ t: 0.25, v: 0.25, f: 6000, type: "highpass" });
  }
  vomit() {
    this.noise({ t: 0.7, v: 0.3, f: 380, f2: 200, q: 6, rate: 0.6 });
    this.tone({ type: "sawtooth", f: 90, f2: 70, t: 0.7, v: 0.12, filter: { f: 500 } });
  }
  whistle() {
    // prison klaxon
    for (let k = 0; k < 2; k++) this.tone({ type: "sawtooth", f: 520, f2: 760, t: 0.42, v: 0.16, at: k * 0.45, filter: { f: 2200 } });
  }
  launch() {
    this.tone({ type: "sawtooth", f: 80, f2: 900, t: 0.45, v: 0.22, filter: { f: 2000 } });
    this.noise({ t: 0.5, v: 0.3, f: 400, f2: 3000 });
  }
  shot(zone) {
    this.tone({ type: "sine", f: 140, f2: 50, t: 0.25, v: 0.7 });
    this.noise({ t: 0.25, v: 0.4, f: 1500, f2: 500 });
    if (zone === "eye") this.tone({ type: "sawtooth", f: 300, f2: 1200, t: 0.4, v: 0.12, filter: { f: 3000 } });
  }
  catchBall() {
    this.tone({ type: "sine", f: 200, f2: 120, t: 0.08, v: 0.35 });
  }
  goal(pts) {
    // horn + rising synth stab
    const base = pts === 5 ? 196 : pts === 3 ? 165 : 147;
    for (const m of [1, 1.26, 1.5, 2]) this.tone({ type: "sawtooth", f: base * m, t: 1.4, v: 0.1, attack: 0.02, filter: { f: 2500 } });
    this.tone({ type: "square", f: base / 2, t: 1.4, v: 0.15, filter: { f: 600 } });
    this.roar(1.6, 0.6);
  }
  save() {
    this.thud(true);
    this.roar(0.8, 0.2);
  }
  ko() {
    this.crunch();
    this.tone({ type: "sine", f: 300, f2: 60, t: 0.6, v: 0.25, at: 0.05 });
    this.roar(1, 0.3);
  }
  fatality() {
    this.tone({ type: "sine", f: 55, f2: 30, t: 2, v: 0.9 });
    this.tone({ type: "sawtooth", f: 110, f2: 55, t: 1.6, v: 0.18, filter: { f: 800 } });
    this.tone({ type: "sine", f: 1000, t: 1.6, v: 0.08, at: 0.4 }); // flatline
    this.roar(2.5, 0.9);
  }
  crowdThrow() {
    this.noise({ t: 0.25, v: 0.1, f: 800, f2: 2500 });
  }
  riot() {
    for (let k = 0; k < 4; k++) this.tone({ type: "sawtooth", f: 440, f2: 880, t: 0.35, v: 0.14, at: k * 0.4, filter: { f: 2500 } });
    this.roar(3, 1);
  }
  heartbeat() {
    this.tone({ type: "sine", f: 60, f2: 40, t: 0.15, v: 0.5 });
    this.tone({ type: "sine", f: 55, f2: 38, t: 0.15, v: 0.4, at: 0.2 });
  }
  win() {
    [0, 4, 7, 12, 16].forEach((n, i) => this.tone({ type: "sawtooth", f: 220 * Math.pow(2, n / 12), t: 0.5, v: 0.1, at: i * 0.12, filter: { f: 3000 } }));
    this.roar(3, 1);
  }
  lose() {
    [0, -3, -7, -12].forEach((n, i) => this.tone({ type: "square", f: 220 * Math.pow(2, n / 12), t: 0.5, v: 0.08, at: i * 0.2, filter: { f: 1200 } }));
  }
  /** the whole cell block shouting */
  roar(t = 1.5, v = 0.5) {
    this.noise({ t, v: v * 0.5, f: 700, q: 0.6, attack: 0.15 });
    this.noise({ t: t * 0.9, v: v * 0.3, f: 1600, q: 0.8, attack: 0.2 });
  }
  /** stomp-stomp-clap chant when the crowd is hot */
  chant() {
    for (let bar = 0; bar < 2; bar++) {
      const at = bar * 1.0;
      this.noise({ t: 0.18, v: 0.35, f: 120, type: "lowpass", at });
      this.noise({ t: 0.18, v: 0.35, f: 120, type: "lowpass", at: at + 0.25 });
      this.noise({ t: 0.1, v: 0.3, f: 2200, q: 0.8, at: at + 0.5 });
    }
  }
  setHype(h) {
    this.hype = h;
  }

  // ------------------------------------------------------------ crowd bed and music
  startMusic() {
    if (!this.ensure()) return;
    this.playing = true;
    this.nextNote = this.ctx.currentTime + 0.1;
    if (!this.bed) {
      const ctx = this.ctx;
      const s = ctx.createBufferSource();
      s.buffer = this.noiseBuf;
      s.loop = true;
      const bq = ctx.createBiquadFilter();
      bq.type = "bandpass";
      bq.frequency.value = 650;
      bq.Q.value = 0.5;
      const g = ctx.createGain();
      g.gain.value = 0;
      s.connect(bq).connect(g).connect(this.master);
      s.start();
      this.bed = { g, bq };
    }
  }
  stopMusic() {
    this.playing = false;
    if (this.bed) this.bed.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
  }
  schedule() {
    const ctx = this.ctx;
    if (!ctx || !this.playing) return;
    if (this.bed) {
      this.bed.g.gain.setTargetAtTime(this.muted ? 0 : 0.05 + this.hype * 0.12, ctx.currentTime, 0.4);
      this.bed.bq.frequency.setTargetAtTime(500 + this.hype * 600, ctx.currentTime, 0.5);
    }
    if (this.hype > 0.6 && ctx.currentTime - this.chantT > 9 && Math.random() < 0.02) {
      this.chantT = ctx.currentTime;
      this.chant();
    }
    const spb = 60 / this.tempo / 4;
    while (this.nextNote < ctx.currentTime + 0.12) {
      this.note(this.step, this.nextNote - ctx.currentTime);
      this.nextNote += spb;
      this.step = (this.step + 1) % 64;
    }
  }
  note(s, at) {
    const out = this.music;
    const bar = Math.floor(s / 16);
    const i = s % 16;
    // industrial kick, metal snare, hats
    if (i % 4 === 0 || (i === 10 && bar % 2)) {
      this.tone({ type: "sine", f: 150, f2: 40, t: 0.22, v: 0.8, at, out });
      this.noise({ t: 0.04, v: 0.25, f: 2500, at, out });
    }
    if (i === 4 || i === 12) {
      this.noise({ t: 0.2, v: 0.4, f: 1800, q: 1.2, at, out });
      this.tone({ type: "triangle", f: 340, f2: 300, t: 0.12, v: 0.15, at, out });
    }
    if (i % 2 === 1) this.noise({ t: 0.03, v: 0.08 + (i % 4 === 3 ? 0.05 : 0), f: 9000, type: "highpass", at, out });
    // distorted bass ostinato (E minor, phrygian flavour)
    const roots = [41.2, 41.2, 43.65, 36.71];
    const pat = [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1];
    if (pat[i]) {
      const f = roots[bar] * (i === 14 ? 2 : 1);
      this.tone({ type: "sawtooth", f, t: 0.14, v: 0.32, at, out, filter: { f: 260 + this.hype * 500, f2: 120 }, q: 6 });
    }
    // lead stab every other bar
    if (bar % 2 === 1 && (i === 0 || i === 3 || i === 6)) {
      const n = [329.6, 349.2, 392][i / 3];
      this.tone({ type: "square", f: n, t: 0.18, v: 0.05, at, out, filter: { f: 2200 } });
    }
  }
}
