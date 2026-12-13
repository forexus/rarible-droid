// Orbit Rush sound, all made from oscillators and noise on top of the shared sound code:
// a gun sound per weapon, lightning, rocks breaking, the engine, and a synth track that
// gains a beat and a lead line when a boss is on the field. No sound files.
import { Sound } from '../../../bust-a-bot/source/js/audio.js';

const KEYS = [110, 98, 123.47, 92.5, 103.83];                  // one minor key per zone (A, G, B, F#, G#)
const CHORDS = [[0, 3, 7], [-4, 0, 3], [-9, -5, 0], [-2, 2, 5]];   // i, VI, III, VII
const TUNE = [12, 0, 15, 14, 12, 0, 10, 12, 7, 0, 10, 12, 15, 0, 14, 10, 19, 0, 17, 15, 14, 0, 12, 14, 15, 14, 12, 10, 12, 0, 0, 0];

export class OrbitSound extends Sound {
  wake() {
    const first = !this.ctx; super.wake(); const c = this.ctx; if (!c || !first) return;
    // the engine: filtered noise that is always running, turned up while the ship thrusts
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420; this.engine = c.createGain(); this.engine.gain.value = 0;
    src.connect(f); f.connect(this.engine); this.engine.connect(this.master); src.start();
  }
  thrust(on) { if (this.engine) this.engine.gain.setTargetAtTime(on && this.enabled ? .16 : 0, this.ctx.currentTime, .06); }
  /* A drum or a hat for the track: noise that goes through the music volume. */
  beat(at, dur, vol, freq, q = 1) {
    const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur); s.connect(f); f.connect(g); g.connect(this.musicGain); s.start(t, Math.random() * .5, dur + .02);
  }
  play(name, n = 0) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const T = (f, o) => this.tone(f, o), N = (o) => this.noise(o);
    switch (name) {
      case 'w-bolt': T(1250, { to: 300, dur: .09, vol: .11, type: 'square' }); N({ dur: .05, vol: .05, freq: 5000 }); break;
      case 'w-twin': T(1700, { to: 520, dur: .06, vol: .08, type: 'sawtooth' }); T(1500, { to: 480, dur: .06, vol: .06, type: 'square', at: .015 }); break;
      case 'w-spread': N({ dur: .1, vol: .14, freq: 3200, to: 900, q: .8 }); T(900, { to: 240, dur: .1, vol: .09, type: 'square' }); break;
      case 'w-lance': T(2400, { to: 180, dur: .26, vol: .12, type: 'sawtooth', echo: true }); T(300, { to: 90, dur: .2, vol: .16 }); break;
      case 'w-burst': T(210, { to: 70, dur: .18, vol: .3 }); N({ dur: .1, vol: .12, freq: 700 }); break;
      case 'w-seeker': N({ dur: .28, vol: .1, freq: 900, to: 3600, q: .9 }); T(420, { to: 760, dur: .22, vol: .07, type: 'triangle' }); break;
      case 'w-arc': N({ dur: .14, vol: .15, freq: 6800, q: 3 }); T(140 + Math.random() * 60, { dur: .12, vol: .1, type: 'sawtooth' }); T(3000 + Math.random() * 1500, { to: 800, dur: .08, vol: .05, type: 'square', echo: true }); break;
      case 'w-nova': T(520, { to: 60, dur: .4, vol: .26, echo: true }); N({ dur: .35, vol: .16, freq: 2400, to: 300, q: .6 }); break;
      case 'hit': T(700 + Math.random() * 300, { to: 260, dur: .05, vol: .06, type: 'triangle' }); break;
      case 'rock': { const s = Math.max(1, Math.min(3, n)); T(260 / s, { to: 50, dur: .14 + s * .09, vol: .16 + s * .08 }); N({ dur: .12 + s * .1, vol: .1 + s * .05, freq: 1500 / s, to: 200, type: 'lowpass' }); N({ dur: .08, vol: .06, freq: 5200, q: 1.2, echo: s > 2 }); break; }
      case 'crystal': [9, 12, 16, 21].forEach((s, i) => this.chime(880 * Math.pow(2, s / 12), .08, i * .04, .5)); N({ dur: .3, vol: .1, freq: 7500, q: 1.5, echo: true }); break;
      case 'foe': T(190, { to: 36, dur: .5, vol: .4 }); N({ dur: .45, vol: .26, freq: 800, to: 90, type: 'lowpass' }); N({ dur: .2, vol: .12, freq: 4200, echo: true }); break;
      case 'explode': T(130, { to: 30, dur: .6, vol: .46 }); N({ dur: .55, vol: .3, freq: 520, to: 70, type: 'lowpass', echo: true }); break;
      case 'eshot': T(520, { to: 210, dur: .12, vol: .06, type: 'sawtooth' }); break;
      case 'saucer': for (let i = 0; i < 6; i++) T(i % 2 ? 620 : 470, { at: i * .09, dur: .08, vol: .05, type: 'square' }); break;
      case 'comet': T(1900, { to: 420, dur: .5, vol: .05, type: 'sine', echo: true }); break;
      case 'pickup': [0, 4, 7, 12].forEach((s, i) => this.chime(660 * Math.pow(2, s / 12), .12, i * .05, .4)); break;
      case 'levelup': [0, 4, 7, 12, 16, 19].forEach((s, i) => this.chime(660 * Math.pow(2, s / 12), .12, i * .045, .5)); T(110, { to: 880, dur: .3, vol: .08, type: 'sawtooth', echo: true }); break;
      case 'weapon-end': T(520, { to: 200, dur: .22, vol: .08, type: 'triangle' }); break;
      case 'shield-hit': T(980, { to: 140, dur: .35, vol: .2, type: 'square', echo: true }); N({ dur: .25, vol: .16, freq: 3000, q: 2 }); break;
      case 'died': T(300, { to: 28, dur: 1, vol: .5, type: 'sawtooth' }); N({ dur: 1, vol: .34, freq: 900, to: 60, type: 'lowpass', echo: true }); [7, 3, 0].forEach((s, i) => T(220 * Math.pow(2, s / 12), { at: .2 + i * .16, dur: .4, vol: .1, type: 'triangle', echo: true })); break;
      case 'respawn': T(180, { to: 720, dur: .4, vol: .12, type: 'triangle', echo: true }); break;
      case 'megabomb': T(90, { to: 22, dur: 1.3, vol: .6 }); N({ dur: 1.2, vol: .4, freq: 1200, to: 50, type: 'lowpass', echo: true }); N({ dur: .5, vol: .2, freq: 7000, q: 2, echo: true }); T(1800, { to: 120, dur: .7, vol: .1, type: 'sawtooth', echo: true }); break;
      case 'combo': this.chime(880 * Math.pow(2, Math.min(12, n * 2) / 12), .1, 0, .3); break;
      case 'alarm': for (let i = 0; i < 3; i++) { T(330, { at: i * .34, dur: .26, vol: .16, type: 'sawtooth', to: 440 }); T(165, { at: i * .34, dur: .26, vol: .14, type: 'square', to: 220 }); } break;
      case 'beam-charge': T(90, { to: 1400, dur: 1, vol: .14, type: 'sawtooth', echo: true }); N({ dur: 1, vol: .06, freq: 5000, q: 4 }); break;
      case 'beam': N({ dur: .6, vol: .34, freq: 5200, q: 2.4, echo: true }); T(70, { to: 40, dur: .6, vol: .5, type: 'sawtooth' }); T(2600, { to: 400, dur: .5, vol: .1, type: 'square' }); break;
      case 'wave': [0, 7, 12].forEach((s, i) => this.chime(KEYS[this.zone] * 4 * Math.pow(2, s / 12), .13, i * .09, .7)); break;
      case 'mine': for (let i = 0; i < 5; i++) T(1400, { at: i * .14, dur: .05, vol: .09, type: 'square' }); break;
      default: super.play(name, n);
    }
  }
  /* The track: a pad, a bass that pulses, an arpeggio and, when a boss is out, drums and a lead line. */
  update() {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const want = this.enabled && this.music && this.playing ? .5 : 0;
    this.musicGain.gain.setTargetAtTime(want, c.currentTime, .4);
    if (!want) { this.next = 0; return; }
    const step = this.hurry ? .118 : .136;      // sixteenth notes; faster for a boss
    if (!this.next || this.next < c.currentTime - .5) this.next = c.currentTime + .05;
    while (this.next < c.currentTime + .2) {
      const s = this.step++, at = this.next - c.currentTime, key = KEYS[this.zone], bar = Math.floor(s / 16) % 4, chord = CHORDS[bar], hz = (semi, oct = 1) => key * oct * Math.pow(2, semi / 12), out = this.musicGain;
      if (s % 16 === 0) for (const semi of chord) { this.tone(hz(semi, 2), { at, dur: step * 17, vol: .034, type: 'sawtooth', attack: step * 3, out }); this.tone(hz(semi, 2) * 1.006, { at, dur: step * 17, vol: .026, type: 'sawtooth', attack: step * 4, out }); }
      if (s % 2 === 0) this.tone(hz(chord[0], .5), { at, dur: step * 1.6, vol: s % 8 === 0 ? .19 : .11, type: 'triangle', to: hz(chord[0], .5) * .98, out });
      const arp = [0, 1, 2, 1, 0, 2, 1, 2][s % 8]; this.tone(hz(chord[arp] + (s % 16 > 7 ? 12 : 0), 4), { at, dur: step * 1.3, vol: .04, type: 'triangle', out, echo: s % 4 === 0 });
      if (s % 4 === 2) this.beat(at, .04, .05, 9000, 3);
      if (this.hurry) {
        if (s % 4 === 0) this.tone(120, { at, dur: .16, vol: .32, to: 42, out }); if (s % 8 === 4) this.beat(at, .14, .14, 1900, .8);
        const note = TUNE[s % 32]; if (note) this.tone(hz(note + chord[0] - (bar === 2 ? 12 : 0), 4), { at, dur: step * 2.2, vol: .05, type: 'square', out, echo: true });
      } else if (s % 32 === 24) this.tone(hz(chord[2] + 12, 4), { at, dur: step * 8, vol: .045, type: 'sine', out, echo: true });
      this.next += step;
    }
  }
  pause() { super.pause(); this.thrust(false); }
}
