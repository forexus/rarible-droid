// All sound is made here from oscillators and noise: glass chimes, shatters, the cannon,
// the press, and a quiet synth track that speeds up when the clock runs low. No sound files.
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];   // major pentatonic steps, in semitones
const ROOTS = [220, 196, 233.08, 174.61, 207.65];        // one key per zone

export class Sound {
  constructor() { this.enabled = true; this.music = true; this.ctx = null; this.zone = 0; this.step = 0; this.next = 0; this.hurry = false; this.playing = false; }
  /* Browsers only allow sound after a tap or key press, so this is called from one. */
  wake() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const c = this.ctx = new AC();
      this.master = c.createGain(); this.master.gain.value = .8;
      const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5;
      this.master.connect(comp); comp.connect(c.destination);
      // a short echo gives the chimes their space
      this.echo = c.createDelay(.5); this.echo.delayTime.value = .19; const fb = c.createGain(); fb.gain.value = .32; const wet = c.createGain(); wet.gain.value = .3;
      this.echo.connect(fb); fb.connect(this.echo); this.echo.connect(wet); wet.connect(this.master);
      this.musicGain = c.createGain(); this.musicGain.gain.value = 0; this.musicGain.connect(this.master); this.musicGain.connect(this.echo);
      const len = c.sampleRate, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; this.noiseBuf = buf;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  tone(freq, { type = 'sine', at = 0, dur = .2, vol = .2, to = 0, attack = .004, echo = false, out = null } = {}) {
    const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
    o.connect(g); g.connect(out || this.master); if (echo) g.connect(this.echo); o.start(t); o.stop(t + dur + .03);
  }
  noise({ at = 0, dur = .2, vol = .2, freq = 3000, q = 1, type = 'bandpass', to = 0, echo = false } = {}) {
    const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf; s.loop = true; f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q; if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); if (echo) g.connect(this.echo); s.start(t, Math.random() * .8); s.stop(t + dur + .03);
  }
  /* A glass chime: a bell tone with two bright partials. */
  chime(freq, vol = .16, at = 0, dur = .5) { this.tone(freq, { at, dur, vol, echo: true }); this.tone(freq * 2.76, { at, dur: dur * .5, vol: vol * .35 }); this.tone(freq * 5.4, { at, dur: dur * .25, vol: vol * .16 }); }
  note(i) { return ROOTS[this.zone] * 2 * Math.pow(2, SCALE[Math.min(SCALE.length - 1, i)] / 12); }

  play(name, n = 0) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    switch (name) {
      case 'ui': this.tone(660, { dur: .07, vol: .1, type: 'triangle' }); this.tone(990, { at: .04, dur: .08, vol: .08, type: 'triangle' }); break;
      case 'aim': this.tone(1400, { dur: .025, vol: .025, type: 'square' }); break;
      case 'swap': this.chime(this.note(3), .1, 0, .2); this.chime(this.note(5), .1, .07, .25); break;
      case 'fire': this.tone(190, { to: 55, dur: .2, vol: .34 }); this.noise({ dur: .14, vol: .2, freq: 900, to: 5000, q: .7 }); this.tone(1200, { to: 300, dur: .12, vol: .06, type: 'sawtooth' }); break;
      case 'bounce': this.chime(1900, .09, 0, .16); this.tone(240, { to: 120, dur: .07, vol: .12 }); break;
      case 'stick': this.chime(1250, .1, 0, .16); this.tone(160, { to: 90, dur: .09, vol: .2 }); break;
      case 'pop': this.chime(this.note(n), .15, 0, .45); this.noise({ dur: .16, vol: .11, freq: 6500, q: 1.4, echo: true }); this.noise({ dur: .05, vol: .12, freq: 2600, q: .8 }); break;
      case 'crash': this.noise({ dur: .3, vol: .2, freq: 5200, q: .9, echo: true }); this.noise({ dur: .12, vol: .16, freq: 1700, q: .7 }); this.chime(2400 + Math.random() * 900, .07, 0, .25); this.tone(110, { to: 50, dur: .16, vol: .2 }); break;
      case 'bomb': this.tone(120, { to: 32, dur: .55, vol: .5 }); this.noise({ dur: .5, vol: .32, freq: 500, to: 80, type: 'lowpass' }); this.noise({ dur: .25, vol: .16, freq: 4000, echo: true }); break;
      case 'power': this.tone(140, { to: 1500, dur: .35, vol: .16, type: 'sawtooth', echo: true }); this.tone(70, { to: 30, dur: .7, vol: .5, at: .3 }); this.noise({ at: .3, dur: .6, vol: .3, freq: 7000, to: 300, type: 'lowpass', echo: true }); for (let i = 0; i < 5; i++) this.chime(this.note(i * 2), .08, .3 + i * .05, .5); break;
      case 'select': this.tone(330, { to: 880, dur: .16, vol: .12, type: 'triangle', echo: true }); break;
      case 'charge': for (let i = 0; i < 4; i++) this.chime(this.note(2 + i * 2), .11, i * .07, .4); break;
      case 'press': this.tone(62, { to: 38, dur: .6, vol: .5, type: 'sawtooth' }); this.noise({ dur: .5, vol: .22, freq: 300, to: 90, type: 'lowpass' }); this.tone(520, { to: 260, at: .32, dur: .2, vol: .14, type: 'square' }); this.noise({ at: .32, dur: .12, vol: .2, freq: 2400 }); break;
      case 'hurry': this.tone(880, { dur: .1, vol: .14, type: 'square' }); this.tone(880, { at: .16, dur: .1, vol: .14, type: 'square' }); break;
      case 'tick': this.tone(1100, { dur: .05, vol: .09, type: 'square' }); break;
      case 'count': this.chime(this.note(2), .14, 0, .3); break;
      case 'go': this.chime(this.note(5), .18, 0, .6); this.chime(this.note(7), .14, .05, .6); break;
      case 'win': [0, 2, 4, 5, 7, 9].forEach((s, i) => this.chime(this.note(s), .16, i * .09, .8)); this.noise({ at: .5, dur: .9, vol: .08, freq: 8000, q: .5, echo: true }); this.tone(ROOTS[this.zone] / 2, { dur: 1.2, vol: .22, type: 'triangle' }); break;
      case 'lose': [7, 5, 3, 1, 0].forEach((s, i) => this.tone(this.note(s) / 2, { at: i * .13, dur: .4, vol: .16, type: 'sawtooth', to: this.note(s) / 2.2 })); this.noise({ dur: .9, vol: .25, freq: 1800, to: 120, type: 'lowpass' }); break;
      case 'miss': this.tone(300, { to: 140, dur: .12, vol: .06, type: 'triangle' }); break;
      case 'slow': this.tone(900, { to: 200, dur: .7, vol: .14, type: 'triangle', echo: true }); this.chime(this.note(1), .1, .1, .8); break;
      case 'reverse': for (let i = 0; i < 5; i++) this.chime(this.note(8 - i * 2), .1, i * .06, .35); break;
      case 'freeze': this.noise({ dur: .5, vol: .18, freq: 9000, to: 2500, q: 2, echo: true }); this.tone(1800, { to: 300, dur: .5, vol: .12, type: 'square' }); break;
      case 'boss-charge': this.tone(110, { to: 880, dur: 1.1, vol: .13, type: 'sawtooth', echo: true }); break;
      case 'boss-hit': this.tone(180, { to: 60, dur: .25, vol: .4 }); this.noise({ dur: .2, vol: .25, freq: 1400, q: .7 }); this.chime(520, .12, 0, .3); break;
      case 'boss-block': this.chime(2600, .12, 0, .2); this.tone(700, { to: 500, dur: .08, vol: .12, type: 'square' }); break;
      case 'boss-attack': this.tone(90, { to: 45, dur: .5, vol: .4, type: 'sawtooth' }); this.noise({ dur: .4, vol: .2, freq: 600, to: 150, type: 'lowpass' }); break;
      case 'boss-berserk': for (let i = 0; i < 3; i++) this.tone(220 * Math.pow(2, i / 3), { at: i * .12, dur: .3, vol: .2, type: 'sawtooth', echo: true }); break;
      case 'boss-dead': this.tone(140, { to: 28, dur: 1.2, vol: .55 }); this.noise({ dur: 1.1, vol: .35, freq: 900, to: 60, type: 'lowpass', echo: true }); [0, 2, 4, 7, 9].forEach((n, i) => this.chime(this.note(n), .14, .3 + i * .08, .9)); break;
      case 'life': this.chime(this.note(4), .14, 0, .5); this.chime(this.note(7), .14, .1, .5); this.chime(this.note(9), .14, .2, .7); break;
    }
  }

  /* ---------- the track: a soft pad chord and a plucked line, scheduled a little ahead ---------- */
  setScene(zone, playing, hurry) { this.zone = zone % ROOTS.length; this.playing = playing; this.hurry = hurry; }
  update() {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const want = this.enabled && this.music && this.playing ? .5 : 0;
    this.musicGain.gain.setTargetAtTime(want, c.currentTime, .4);
    if (!want) { this.next = 0; return; }
    const beat = this.hurry ? .16 : .24;
    if (!this.next || this.next < c.currentTime - .5) this.next = c.currentTime + .05;
    while (this.next < c.currentTime + .2) {
      const s = this.step++, at = this.next - c.currentTime, root = ROOTS[this.zone], line = [0, 4, 2, 5, 3, 7, 4, 2, 0, 5, 3, 7, 5, 9, 7, 4];
      if (s % 16 === 0) for (const semis of [0, 7, 16]) { this.tone(root / 2 * Math.pow(2, semis / 12), { at, dur: beat * 16, vol: .05, type: 'sawtooth', attack: beat * 4, out: this.musicGain }); }
      if (s % 2 === 0 || this.hurry) this.tone(this.note(line[(s >> 1) % 16]) / (s % 8 === 0 ? 2 : 1), { at, dur: beat * 1.7, vol: .06, type: 'triangle', out: this.musicGain });
      if (s % 4 === 0) this.tone(root / 4, { at, dur: beat * 1.5, vol: .16, to: root / 4.2, out: this.musicGain });
      if (this.hurry && s % 2 === 1) this.noise({ at, dur: .03, vol: .04, freq: 9000, q: 2 });
      this.next += beat;
    }
  }
  pause() { this.playing = false; }
  destroy() { if (this.ctx) this.ctx.close().catch(() => {}); this.ctx = null; }
}
