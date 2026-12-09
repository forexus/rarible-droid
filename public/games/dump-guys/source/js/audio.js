// Fully synthesized audio: SFX + procedural adaptive music. No files needed.
export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.musicOn = true;
    this.musicVol = 0.32;
    this.sfxVol = 0.8;
    this.music = null;
    this.lastPlay = {};
    try {
      const s = JSON.parse(localStorage.getItem('dumpguys.audio') || '{}');
      if (typeof s.muted === 'boolean') this.muted = s.muted;
      if (typeof s.musicOn === 'boolean') this.musicOn = s.musicOn;
    } catch (e) {}
  }
  save() {
    try { localStorage.setItem('dumpguys.audio', JSON.stringify({ muted: this.muted, musicOn: this.musicOn })); } catch (e) {}
  }
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.gain.value = this.sfxVol; this.sfx.connect(this.master);
    this.mus = c.createGain(); this.mus.gain.value = this.musicOn ? this.musicVol : 0; this.mus.connect(this.master);
    // shared noise buffer
    const len = c.sampleRate * 2;
    this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // simple reverb
    this.verb = c.createConvolver();
    const ir = c.createBuffer(2, c.sampleRate * 1.4, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const dd = ir.getChannelData(ch);
      for (let i = 0; i < dd.length; i++) dd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / dd.length, 3);
    }
    this.verb.buffer = ir;
    const vg = c.createGain(); vg.gain.value = 0.18;
    this.verb.connect(vg); vg.connect(this.master);
    if (this.pendingMusic) this.startMusic(this.pendingMusic);
  }
  setMuted(m) {
    this.muted = m; this.save();
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.05);
  }
  setMusic(on) {
    this.musicOn = on; this.save();
    if (this.mus) this.mus.gain.setTargetAtTime(on ? this.musicVol : 0, this.ctx.currentTime, 0.1);
  }
  get t() { return this.ctx ? this.ctx.currentTime : 0; }

  // --- primitives ---
  tone({ f = 440, f2 = null, dur = 0.15, type = 'sine', vol = 0.3, at = 0, attack = 0.005, out = null, verb = false, detune = 0 }) {
    if (!this.ctx || !(vol > 0.0002)) return;
    const c = this.ctx, t0 = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t0); o.detune.value = detune;
    if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(out || this.sfx);
    if (verb) g.connect(this.verb);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  noise({ dur = 0.2, vol = 0.3, f = 1000, f2 = null, q = 1, type = 'bandpass', at = 0, out = null, attack = 0.005, verb = false }) {
    if (!this.ctx || !(vol > 0.0002)) return;
    const c = this.ctx, t0 = c.currentTime + at;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf;
    s.playbackRate.value = 1;
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t0); fl.Q.value = q;
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(fl); fl.connect(g); g.connect(out || this.sfx);
    if (verb) g.connect(this.verb);
    s.start(t0, Math.random() * 1.5); s.stop(t0 + dur + 0.05);
  }
  // rate limiting so 20 bots don't blast the mix; vol scales by distance
  play(name, vol = 1) {
    if (!this.ctx || this.muted || !(vol > 0.01)) return;
    const now = performance.now();
    const gap = { land: 60, bonk: 50, jump: 40, step: 70 }[name] || 25;
    if (this.lastPlay[name] && now - this.lastPlay[name] < gap) return;
    this.lastPlay[name] = now;
    const fn = this['s_' + name];
    if (fn) fn.call(this, Math.min(1, vol));
  }
  s_jump(v) { this.tone({ f: 260, f2: 620, dur: 0.16, type: 'square', vol: 0.07 * v }); this.tone({ f: 520, f2: 1100, dur: 0.12, type: 'sine', vol: 0.12 * v }); }
  s_dive(v) { this.noise({ dur: 0.28, vol: 0.25 * v, f: 600, f2: 2400, q: 2 }); this.tone({ f: 400, f2: 200, dur: 0.2, type: 'triangle', vol: 0.1 * v }); }
  s_land(v) { this.tone({ f: 140, f2: 60, dur: 0.12, type: 'sine', vol: 0.3 * v }); this.noise({ dur: 0.07, vol: 0.08 * v, f: 400, type: 'lowpass' }); }
  s_step(v) { this.noise({ dur: 0.04, vol: 0.05 * v, f: 900, q: 3 }); }
  s_bonk(v) { this.tone({ f: 320, f2: 90, dur: 0.22, type: 'triangle', vol: 0.32 * v }); this.noise({ dur: 0.1, vol: 0.2 * v, f: 1800, q: 1 }); this.tone({ f: 1200, f2: 900, dur: 0.3, type: 'sine', vol: 0.05 * v, at: 0.05 }); }
  s_boing(v) { this.tone({ f: 180, f2: 900, dur: 0.35, type: 'sine', vol: 0.3 * v }); this.tone({ f: 190, f2: 920, dur: 0.35, type: 'triangle', vol: 0.12 * v, detune: 20 }); }
  s_grab(v) { this.tone({ f: 900, f2: 600, dur: 0.06, type: 'square', vol: 0.06 * v }); this.noise({ dur: 0.05, vol: 0.1 * v, f: 3000, q: 4 }); }
  s_steal(v) { [660, 880, 1320].forEach((f, i) => this.tone({ f, dur: 0.12, type: 'square', vol: 0.07 * v, at: i * 0.05 })); }
  s_power(v) { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone({ f, dur: 0.18, type: 'triangle', vol: 0.16 * v, at: i * 0.045, verb: true })); }
  s_turbo(v) { this.tone({ f: 200, f2: 1600, dur: 0.5, type: 'sawtooth', vol: 0.06 * v }); this.noise({ dur: 0.5, vol: 0.15 * v, f: 500, f2: 4000, q: 1.5 }); }
  s_shield(v) { this.tone({ f: 300, f2: 600, dur: 0.6, type: 'sine', vol: 0.18 * v, verb: true }); this.tone({ f: 450, f2: 900, dur: 0.6, type: 'sine', vol: 0.1 * v, verb: true }); }
  s_zap(v) {
    this.noise({ dur: 0.6, vol: 0.5 * v, f: 3000, f2: 200, q: 0.7, verb: true });
    for (let i = 0; i < 8; i++) this.tone({ f: 80 + Math.random() * 1200, dur: 0.05, type: 'sawtooth', vol: 0.12 * v, at: i * 0.03 });
    this.tone({ f: 60, f2: 30, dur: 0.8, type: 'sine', vol: 0.5 * v, at: 0.05 });
  }
  s_slam(v) { this.tone({ f: 95, f2: 26, dur: 0.7, type: 'sine', vol: 0.7 * v }); this.tone({ f: 190, f2: 50, dur: 0.35, type: 'triangle', vol: 0.25 * v }); this.noise({ dur: 0.5, vol: 0.4 * v, f: 500, f2: 90, type: 'lowpass', verb: true }); this.noise({ dur: 0.1, vol: 0.3 * v, f: 4000, q: 0.8 }); [523, 392, 262].forEach((f, i) => this.tone({ f, dur: 0.5, type: 'sine', vol: 0.05 * v, at: 0.03 + i * 0.03, verb: true })); if (v > 0.6) this.duck(0.35, 0.5); }
  s_splash(v) { this.noise({ dur: 0.45, vol: 0.3 * v, f: 700, f2: 200, q: 1, type: 'lowpass' }); this.tone({ f: 300, f2: 80, dur: 0.3, type: 'sine', vol: 0.15 * v }); }
  s_crack(v) { this.noise({ dur: 0.12, vol: 0.18 * v, f: 2500, q: 5 }); this.tone({ f: 600, f2: 300, dur: 0.08, type: 'square', vol: 0.04 * v }); }
  s_break(v) { this.noise({ dur: 0.4, vol: 0.4 * v, f: 1500, f2: 300, q: 0.8 }); this.tone({ f: 160, f2: 50, dur: 0.3, type: 'square', vol: 0.12 * v }); }
  s_tick(v) { this.tone({ f: 1400, dur: 0.05, type: 'square', vol: 0.06 * v }); }
  s_count(v) { this.tone({ f: 660, dur: 0.22, type: 'square', vol: 0.14 * v, verb: true }); this.tone({ f: 1320, dur: 0.22, type: 'sine', vol: 0.08 * v }); }
  s_go(v) { [784, 988, 1175, 1568].forEach((f) => this.tone({ f, dur: 0.6, type: 'square', vol: 0.08 * v, verb: true })); this.cheer(0.5); }
  s_qualify(v) { [523, 659, 784, 1046].forEach((f, i) => this.tone({ f, dur: 0.35, type: 'square', vol: 0.09 * v, at: i * 0.09, verb: true })); this.cheer(0.6); }
  s_otherq(v) { this.tone({ f: 1046, dur: 0.1, type: 'sine', vol: 0.06 * v }); this.tone({ f: 1568, dur: 0.12, type: 'sine', vol: 0.05 * v, at: 0.06 }); }
  s_elim(v) { [392, 370, 349, 262].forEach((f, i) => this.tone({ f, f2: i === 3 ? 200 : null, dur: i === 3 ? 0.8 : 0.3, type: 'sawtooth', vol: 0.08 * v, at: i * 0.3, verb: true })); }
  s_whistle(v) { this.tone({ f: 2200, dur: 0.6, type: 'sine', vol: 0.12 * v }); this.tone({ f: 2260, dur: 0.6, type: 'sine', vol: 0.08 * v }); }
  s_win(v) {
    const n = [523, 659, 784, 1046, 784, 1046, 1318, 1568];
    n.forEach((f, i) => this.tone({ f, dur: 0.3, type: 'square', vol: 0.08 * v, at: i * 0.11, verb: true }));
    this.cheer(1.2);
  }
  s_goal(v) { this.s_whistle(v); this.cheer(0.9); [392, 523, 659].forEach((f, i) => this.tone({ f, dur: 0.4, type: 'square', vol: 0.08 * v, at: 0.1 + i * 0.1 })); }
  s_ui(v) { this.tone({ f: 880, f2: 1200, dur: 0.07, type: 'sine', vol: 0.12 * v }); }
  s_reveal(v) { [440, 554, 659].forEach((f, i) => this.tone({ f, dur: 0.25, type: 'triangle', vol: 0.12 * v, at: i * 0.06 })); }
  s_rumble(v) { this.noise({ dur: 0.8, vol: 0.3 * v, f: 120, type: 'lowpass' }); }
  s_firework(v) { this.noise({ dur: 0.5, vol: 0.25 * v, f: 2000, f2: 400, q: 0.6, verb: true }); this.tone({ f: 120, f2: 40, dur: 0.3, type: 'sine', vol: 0.2 * v }); }
  // --- special moves, new rounds ---
  s_charge(v) { this.tone({ f: 180, f2: 1400, dur: 0.32, type: 'sawtooth', vol: 0.07 * v }); this.tone({ f: 360, f2: 2200, dur: 0.3, type: 'sine', vol: 0.1 * v, verb: true }); this.noise({ dur: 0.3, vol: 0.12 * v, f: 800, f2: 5000, q: 2 }); }
  s_dash(v) { this.noise({ dur: 0.38, vol: 0.4 * v, f: 5000, f2: 500, q: 1.2, verb: true }); this.tone({ f: 1400, f2: 220, dur: 0.34, type: 'sawtooth', vol: 0.09 * v }); this.tone({ f: 90, f2: 45, dur: 0.25, type: 'sine', vol: 0.35 * v }); this.duck(0.5, 0.35); }
  s_vortex(v) {
    this.tone({ f: 70, f2: 240, dur: 1.3, type: 'sawtooth', vol: 0.09 * v, verb: true });
    this.tone({ f: 140, f2: 480, dur: 1.3, type: 'sine', vol: 0.14 * v, verb: true });
    this.noise({ dur: 1.3, vol: 0.2 * v, f: 300, f2: 3600, q: 3, attack: 0.3, verb: true });
    for (let i = 0; i < 7; i++) this.tone({ f: 500 + i * 160, dur: 0.07, type: 'triangle', vol: 0.05 * v, at: 0.15 + i * 0.16 });
    this.duck(0.45, 1.3);
  }
  s_key(v) { [1318, 1760, 2093].forEach((f, i) => this.tone({ f, dur: 0.16, type: 'triangle', vol: 0.14 * v, at: i * 0.05, verb: true })); this.tone({ f: 2637, dur: 0.3, type: 'sine', vol: 0.06 * v, at: 0.15, verb: true }); }
  s_meteor(v) { this.tone({ f: 110, f2: 28, dur: 0.6, type: 'sine', vol: 0.6 * v }); this.noise({ dur: 0.5, vol: 0.4 * v, f: 900, f2: 120, q: 0.7, type: 'lowpass', verb: true }); this.noise({ dur: 0.12, vol: 0.25 * v, f: 3200, q: 1 }); }
  s_checkpoint(v) { [659, 988, 1318].forEach((f, i) => this.tone({ f, dur: 0.22, type: 'triangle', vol: 0.12 * v, at: i * 0.07, verb: true })); }
  s_wind(v) { this.noise({ dur: 0.9, vol: 0.12 * v, f: 500, f2: 1600, q: 0.8, attack: 0.25 }); }
  /** briefly pull the music down so a big hit lands harder */
  duck(depth = 0.4, time = 0.4) {
    if (!this.ctx || !this.mus || !this.musicOn) return;
    const t = this.ctx.currentTime, g = this.mus.gain;
    g.cancelScheduledValues(t); g.setTargetAtTime(this.musicVol * depth, t, 0.02); g.setTargetAtTime(this.musicVol, t + time, 0.25);
  }
  cheer(amt = 1) {
    if (!this.ctx) return;
    for (let i = 0; i < 6; i++) this.noise({ dur: 1.2 + Math.random(), vol: 0.06 * amt, f: 800 + Math.random() * 1600, q: 3, at: Math.random() * 0.3, attack: 0.15, verb: true });
  }

  // --- procedural music ---
  startMusic(style = 'race') {
    this.pendingMusic = style;
    if (!this.ctx) return;
    this.stopMusic();
    const presets = {
      menu: { bpm: 112, root: 60, prog: [0, 5, 9, 7], swing: 0.12, lead: 'triangle', drums: 1 },
      race: { bpm: 140, root: 62, prog: [0, 7, 9, 5], swing: 0.05, lead: 'square', drums: 2 },
      survival: { bpm: 150, root: 57, prog: [0, 3, 8, 7], swing: 0, lead: 'sawtooth', drums: 2, minor: true },
      hunt: { bpm: 128, root: 64, prog: [0, 8, 3, 10], swing: 0.1, lead: 'square', drums: 2, minor: true },
      logic: { bpm: 100, root: 65, prog: [0, 9, 5, 7], swing: 0.15, lead: 'triangle', drums: 1 },
      team: { bpm: 132, root: 60, prog: [0, 5, 7, 5], swing: 0.08, lead: 'square', drums: 2 },
      final: { bpm: 160, root: 55, prog: [0, 8, 10, 7], swing: 0, lead: 'sawtooth', drums: 3, minor: true },
      win: { bpm: 120, root: 60, prog: [0, 5, 7, 0], swing: 0.1, lead: 'triangle', drums: 1 },
      lobby: { bpm: 96, root: 62, prog: [0, 9, 5, 7], swing: 0.1, lead: 'sine', drums: 1 },
    };
    const P = presets[style] || presets.race;
    const seed = Math.floor(Math.random() * 1e6);
    let r = seed;
    const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const scale = P.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
    // generate an 8-step x 4-bar melody motif
    const motif = [];
    for (let i = 0; i < 16; i++) motif.push(rnd() < 0.72 ? Math.floor(rnd() * 8) : -1);
    const m = { P, step: 0, next: this.ctx.currentTime + 0.1, motif, alive: true, intensity: 1 };
    this.music = m;
    const mtof = (n) => 440 * Math.pow(2, (n - 69) / 12);
    const tick = () => {
      if (!m.alive) return;
      const c = this.ctx;
      const spb = 60 / P.bpm / 4; // 16th note
      while (m.next < c.currentTime + 0.15) {
        const s = m.step % 64;
        const bar = Math.floor(s / 16);
        const inBar = s % 16;
        const chordRoot = P.root + P.prog[bar];
        const at = m.next - c.currentTime + (inBar % 2 ? P.swing * spb : 0);
        const o = this.mus;
        // pad: a soft, wide chord under each bar, plus a glassy arpeggio (the "space" in the mix)
        if (inBar === 0) {
          const third = P.minor ? 3 : 4;
          [0, third, 7, 12, 14].forEach((iv, i) => this.tone({ f: mtof(chordRoot + iv), dur: spb * 16.5, type: i % 2 ? 'sine' : 'triangle', vol: 0.028, at, out: o, attack: spb * 3, verb: true, detune: (i - 2) * 6 }));
        }
        if (inBar % 4 === 2) {
          const arp = [0, 7, 12, P.minor ? 15 : 16][(s >> 2) % 4];
          this.tone({ f: mtof(chordRoot + 12 + arp), dur: spb * 3, type: 'sine', vol: 0.03, at, out: o, verb: true });
          this.tone({ f: mtof(chordRoot + 12 + arp), dur: spb * 2, type: 'sine', vol: 0.012, at: at + spb * 1.5, out: o, verb: true });
        }
        // kick
        if (P.drums >= 1 && inBar % 4 === 0) this.kick(at, o);
        if (P.drums >= 3 && inBar % 4 === 2 && rnd() < 0.3) this.kick(at, o, 0.5);
        // snare
        if (P.drums >= 1 && (inBar === 4 || inBar === 12)) this.snare(at, o);
        // hats
        if (P.drums >= 2 && inBar % 2 === 0) this.hat(at, o, inBar % 4 === 2 ? 0.07 : 0.04);
        if (P.drums >= 3 && inBar % 2 === 1) this.hat(at, o, 0.025);
        // bass
        if (inBar % 4 === 0 || (inBar % 4 === 3 && rnd() < 0.5)) {
          const n = chordRoot - 24 + (inBar === 8 ? 7 : 0);
          this.tone({ f: mtof(n), dur: spb * 2.2, type: 'triangle', vol: 0.22, at, out: o });
          this.tone({ f: mtof(n), dur: spb * 1.5, type: 'square', vol: 0.03, at, out: o });
        }
        // chord stabs
        if (inBar === 2 || inBar === 10 || (inBar === 7 && P.drums >= 2)) {
          const third = P.minor ? 3 : 4;
          [0, third, 7].forEach((iv) => this.tone({ f: mtof(chordRoot + iv), dur: spb * 1.4, type: 'triangle', vol: 0.045, at, out: o, attack: 0.01 }));
        }
        // lead
        if (inBar % 2 === 0) {
          const mi = motif[(bar % 2) * 8 + inBar / 2];
          if (mi >= 0) {
            const deg = mi % 7, oct = mi >= 7 ? 12 : 0;
            const n = P.root + 12 + scale[deg] + oct + (bar === 3 && inBar > 8 ? 2 : 0);
            this.tone({ f: mtof(n), dur: spb * 1.7, type: P.lead, vol: P.lead === 'square' || P.lead === 'sawtooth' ? 0.024 : 0.07, at, out: o, verb: true });
          }
        }
        m.step++;
        m.next += spb;
      }
      m.timer = setTimeout(tick, 40);
    };
    tick();
  }
  stopMusic() {
    if (this.music) { this.music.alive = false; clearTimeout(this.music.timer); this.music = null; }
  }
  kick(at, out, v = 1) { this.tone({ f: 150, f2: 40, dur: 0.25, type: 'sine', vol: 0.5 * v, at, out }); }
  snare(at, out) { this.noise({ dur: 0.16, vol: 0.18, f: 1800, q: 0.8, at, out }); this.tone({ f: 220, f2: 140, dur: 0.08, type: 'triangle', vol: 0.12, at, out }); }
  hat(at, out, v) { this.noise({ dur: 0.04, vol: v, f: 8000, q: 1, type: 'highpass', at, out }); }
}
