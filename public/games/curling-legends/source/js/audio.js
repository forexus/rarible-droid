// Curling Legends sound, all made from oscillators and noise on top of the shared sound code: the
// rumble of granite on ice, the energy brushes, the knock of stone on stone, a shimmer of stars for a
// good shot, and a synth track that picks up while a stone is running. No sound files.
import { Sound } from '../../../bust-a-bot/source/js/audio.js';

const KEY = 110;                                                      // A
const CHORDS = [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]];        // Am, F, C, G
const TUNE = [12, 0, 15, 0, 19, 0, 17, 15, 12, 0, 0, 10, 12, 0, 0, 0, 8, 0, 12, 0, 15, 0, 12, 10, 8, 0, 0, 7, 8, 0, 0, 0,
  15, 0, 19, 0, 22, 0, 19, 17, 15, 0, 0, 12, 15, 0, 0, 0, 14, 0, 17, 0, 22, 0, 19, 17, 14, 0, 17, 0, 19, 0, 0, 0];

export class CurlingSound extends Sound {
  constructor() { super(); this.loops = null; }
  beat(at, dur, vol, freq, q = 1) {
    const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur); s.connect(f); f.connect(g); g.connect(this.musicGain); s.start(t, Math.random() * .5, dur + .02);
  }
  // two sounds that run for as long as a stone does: granite gliding, and the brushes
  ensureLoops() {
    if (this.loops || !this.ctx) return;
    const c = this.ctx, mk = (type, freq, q) => { const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noiseBuf; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0; s.connect(f); f.connect(g); g.connect(this.master); s.start(); return { s, f, g }; };
    this.loops = { glide: mk('lowpass', 220, 0.7), hiss: mk('bandpass', 2600, 0.6), sweep: mk('bandpass', 5200, 1.1) };
  }
  /* speed: how fast the stone runs (0 = none); sweeping: the brushes are working */
  run(speed, sweeping) {
    if (!this.ctx || this.ctx.state !== 'running') return; this.ensureLoops();
    const t = this.ctx.currentTime, on = this.enabled ? 1 : 0, k = Math.min(1, speed / 6), L = this.loops;
    L.glide.g.gain.setTargetAtTime(on * k * .55, t, .08); L.glide.f.frequency.setTargetAtTime(120 + k * 320, t, .1);
    L.hiss.g.gain.setTargetAtTime(on * k * .05, t, .08);
    L.sweep.g.gain.setTargetAtTime(on * (sweeping ? .16 + .1 * Math.sin(t * 34) : 0), t, .02); L.sweep.f.frequency.setTargetAtTime(4200 + 1600 * Math.sin(t * 34), t, .02);
  }
  play(name, n = 0) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const T = (f, o) => this.tone(f, o), N = (o) => this.noise(o), hz = (s, oct = 4) => KEY * oct * Math.pow(2, s / 12);
    switch (name) {
      case 'hit': { const v = Math.min(1, .25 + n * .35); T(520, { to: 180, dur: .09, vol: .5 * v, type: 'triangle' }); T(1400, { to: 700, dur: .05, vol: .22 * v, type: 'square' }); N({ dur: .07, vol: .4 * v, freq: 2400, q: .8 }); N({ dur: .25, vol: .16 * v, freq: 600, to: 150, type: 'lowpass', echo: true }); break; }
      case 'thunder': N({ dur: .5, vol: .4, freq: 5200, q: 2, echo: true }); T(90, { to: 28, dur: 1, vol: .55 }); N({ dur: 1, vol: .3, freq: 480, to: 60, type: 'lowpass', echo: true }); T(2400, { to: 300, dur: .4, vol: .1, type: 'sawtooth', echo: true }); break;
      case 'push': T(140, { to: 60, dur: .35, vol: .3 }); N({ dur: .5, vol: .14, freq: 900, to: 300, q: .7 }); break;
      case 'release': T(700, { to: 1400, dur: .14, vol: .1, type: 'triangle', echo: true }); N({ dur: .22, vol: .1, freq: 5000, q: 1.2 }); break;
      case 'perfect': [0, 7, 12, 19].forEach((s, i) => this.chime(hz(s, 8), .13, i * .05, .5)); break;
      case 'tick': T(1250, { dur: .03, vol: .05, type: 'square' }); break;
      case 'lock': T(880, { dur: .06, vol: .1, type: 'triangle' }); T(1320, { at: .05, dur: .08, vol: .08, type: 'triangle' }); break;
      case 'out': T(300, { to: 90, dur: .3, vol: .2, type: 'sawtooth' }); N({ dur: .3, vol: .14, freq: 700, to: 200, type: 'lowpass' }); break;
      case 'foul': T(220, { dur: .16, vol: .2, type: 'square' }); T(165, { at: .18, dur: .3, vol: .2, type: 'square' }); break;
      case 'good': [0, 4, 7].forEach((s, i) => this.chime(hz(s + 3, 4), .12, i * .06, .5)); break;
      case 'great': [0, 4, 7, 12, 16].forEach((s, i) => this.chime(hz(s + 3, 4), .14, i * .055, .7)); this.cheer(.5); break;
      case 'power': T(110, { to: 880, dur: .5, vol: .16, type: 'sawtooth', echo: true }); [0, 7, 12, 19, 24].forEach((s, i) => this.chime(hz(s, 4), .12, i * .05, .5)); break;
      case 'ready': [0, 7, 12].forEach((s, i) => this.chime(hz(s, 4), .12, i * .11, .6)); break;
      case 'turn': T(520, { dur: .08, vol: .07, type: 'triangle' }); break;
      case 'end': this.horn(); this.cheer(n > 1 ? 1 : .6); [0, 4, 7, 12, 16, 19].forEach((s, i) => this.chime(hz(s + 3, 4), .14, .5 + i * .08, .8)); break;
      case 'blank': T(330, { dur: .25, vol: .1, type: 'triangle' }); T(294, { at: .25, dur: .4, vol: .1, type: 'triangle' }); break;
      case 'crowd': this.cheer(n || .5); break;
      default: super.play(name, n);
    }
  }
  // the end of an end: a deep swell that opens upward
  horn() { for (const [f, v] of [[110, .16], [165, .1], [220, .09], [277, .06]]) this.tone(f, { to: f * 1.5, dur: 1.5, vol: v, type: 'triangle', attack: .12, echo: true }); }
  // a good shot: no crowd out here, so the stars answer: a rising breath of air and a scatter of high bells
  cheer(v = .6) {
    this.noise({ dur: 1.8, vol: .07 * v, freq: 1800, to: 7200, q: 1.4, echo: true });
    const bells = [0, 7, 12, 16, 19, 24, 28, 31]; for (let i = 0; i < 9; i++) this.chime(KEY * 8 * Math.pow(2, bells[(i * 5 + 3) % bells.length] / 12), .05 * v + .02, .12 + i * .11 + Math.random() * .05, .9);
  }
  /* The track: bass, a plucked arpeggio and a tune over four chords; the drums come in while a stone runs. */
  update() {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const want = this.enabled && this.music && this.playing ? .46 : 0;
    this.musicGain.gain.setTargetAtTime(want, c.currentTime, .4);
    if (!want) { this.next = 0; return; }
    const step = .15;
    if (!this.next || this.next < c.currentTime - .5) this.next = c.currentTime + .05;
    while (this.next < c.currentTime + .2) {
      const s = this.step++, at = this.next - c.currentTime, bar = Math.floor(s / 16) % 4, chord = CHORDS[bar], hz = (semi, oct = 1) => KEY * oct * Math.pow(2, semi / 12), out = this.musicGain, run = this.hurry;
      if (s % 16 === 0) for (const semi of chord) this.tone(hz(semi, 2), { at, dur: step * 17, vol: .026, type: 'sawtooth', attack: step * 3, out });
      if (s % 2 === 0 || run) this.tone(hz(chord[0] + (s % 4 === 2 ? 12 : 0), .5), { at, dur: step * 1.4, vol: run ? .13 : .15, type: 'triangle', out });
      this.tone(hz(chord[[0, 1, 2, 1][s % 4]] + 12, 2), { at, dur: step * 1.1, vol: .035, type: 'square', out });
      const note = TUNE[s % 64]; if (note && !run) this.tone(hz(note, 2), { at, dur: step * 1.9, vol: .05, type: 'triangle', out, echo: true });
      if (s % 4 === 0) this.tone(100, { at, dur: .13, vol: run ? .24 : .16, to: 42, out });
      if (run) { this.beat(at, .03, .05, 9500, 3); if (s % 8 === 4) this.beat(at, .13, .1, 1900, .8); } else if (s % 2 === 1) this.beat(at, .03, .035, 9000, 3);
      this.next += step;
    }
  }
  pause() { if (this.loops) for (const k in this.loops) this.loops[k].g.gain.value = 0; if (super.pause) super.pause(); }
}
