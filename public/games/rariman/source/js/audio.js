// Rariman sound, all made from oscillators and noise on top of the shared sound code: the blips of
// the data bits, cores, lightning, the hop, and a bouncy synth track that turns tense while the
// bots are turned. No sound files.
import { Sound } from '../../../bust-a-bot/source/js/audio.js';

const KEYS = [130.81, 146.83, 110, 164.81, 123.47];                 // one key per zone (C, D, A, E, B)
const CHORDS = [[0, 4, 7], [-3, 0, 4], [5, 9, 12], [7, 11, 14]];     // I, vi, IV, V
const TUNE = [16, 0, 12, 14, 16, 0, 19, 0, 16, 0, 14, 12, 14, 0, 0, 0, 12, 0, 9, 12, 14, 0, 16, 0, 19, 16, 14, 12, 14, 0, 0, 0,
  21, 0, 17, 19, 21, 0, 24, 0, 21, 0, 19, 17, 19, 0, 0, 0, 19, 0, 16, 19, 23, 0, 19, 0, 21, 19, 17, 14, 12, 0, 0, 0];

export class RarimanSound extends Sound {
  constructor() { super(); this.flip = false; }
  /* A drum or a hat for the track: noise that goes through the music volume. */
  beat(at, dur, vol, freq, q = 1) {
    const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur); s.connect(f); f.connect(g); g.connect(this.musicGain); s.start(t, Math.random() * .5, dur + .02);
  }
  play(name, n = 0) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const T = (f, o) => this.tone(f, o), N = (o) => this.noise(o), key = KEYS[this.zone];
    switch (name) {
      case 'dot': this.flip = !this.flip; T(key * (this.flip ? 4 : 5.04), { dur: .06, vol: .09, type: 'triangle', to: key * (this.flip ? 5.04 : 4) }); break;
      case 'core': T(110, { to: 880, dur: .5, vol: .16, type: 'sawtooth', echo: true }); [0, 4, 7, 12, 16].forEach((s, i) => this.chime(key * 4 * Math.pow(2, s / 12), .12, i * .05, .5)); N({ dur: .5, vol: .12, freq: 6000, to: 1200, q: 1.2, echo: true }); break;
      case 'knock': T(300 + n * 120, { to: 1400 + n * 200, dur: .16, vol: .2, type: 'square' }); T(160, { to: 40, dur: .4, vol: .34, at: .08 }); N({ at: .08, dur: .35, vol: .2, freq: 1200, to: 150, type: 'lowpass' }); this.chime(key * 8 * Math.pow(2, Math.min(4, n) * 3 / 12), .12, .12, .5); break;
      case 'hop': T(260, { to: 780, dur: .18, vol: .14, type: 'triangle' }); N({ dur: .1, vol: .05, freq: 2400 }); break;
      case 'over': this.chime(key * 8, .1, 0, .3); this.chime(key * 10.08, .1, .06, .3); break;
      case 'pickup': [0, 4, 7, 12].forEach((s, i) => this.chime(key * 4 * Math.pow(2, s / 12), .12, i * .045, .4)); break;
      case 'appear': T(880, { to: 1320, dur: .2, vol: .06, type: 'sine', echo: true }); break;
      case 'bolt': N({ dur: .5, vol: .34, freq: 5200, q: 2.2, echo: true }); T(90, { to: 30, dur: .9, vol: .5 }); T(2600, { to: 300, dur: .4, vol: .1, type: 'sawtooth', echo: true }); N({ dur: .9, vol: .25, freq: 500, to: 70, type: 'lowpass' }); break;
      case 'freeze': N({ dur: .7, vol: .2, freq: 9000, to: 2000, q: 2, echo: true }); T(1800, { to: 240, dur: .7, vol: .12, type: 'triangle', echo: true }); break;
      case 'warn': T(1320, { dur: .07, vol: .08, type: 'square' }); T(1320, { at: .12, dur: .07, vol: .08, type: 'square' }); break;
      case 'strike': N({ dur: .35, vol: .36, freq: 4200, q: 1.4, echo: true }); T(120, { to: 26, dur: .8, vol: .5 }); N({ at: .05, dur: .9, vol: .26, freq: 380, to: 60, type: 'lowpass', echo: true }); break;
      case 'shield': T(980, { to: 140, dur: .35, vol: .2, type: 'square', echo: true }); N({ dur: .25, vol: .16, freq: 3000, q: 2 }); break;
      case 'died': [12, 9, 7, 4, 0, -5].forEach((s, i) => T(key * 2 * Math.pow(2, s / 12), { at: i * .11, dur: .22, vol: .16, type: 'sawtooth', to: key * 2 * Math.pow(2, (s - 1) / 12) })); N({ at: .6, dur: .7, vol: .25, freq: 800, to: 60, type: 'lowpass', echo: true }); T(200, { at: .6, to: 30, dur: .8, vol: .4 }); break;
      case 'ready': [0, 7, 12].forEach((s, i) => this.chime(key * 4 * Math.pow(2, s / 12), .13, i * .12, .6)); break;
      case 'clear': [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => this.chime(key * 4 * Math.pow(2, s / 12), .15, i * .08, .8)); N({ at: .5, dur: .9, vol: .08, freq: 8000, q: .5, echo: true }); T(key, { dur: 1.2, vol: .2, attack: .1, type: 'triangle' }); break;
      case 'release': T(180, { to: 360, dur: .2, vol: .07, type: 'square' }); break;
      case 'home': T(720, { to: 360, dur: .15, vol: .06, type: 'triangle' }); break;
      default: super.play(name, n);
    }
  }
  /* The track: a bouncing bass, a plucked arpeggio, a tune on top, hats and a soft kick. While the bots are
     turned it drops to a fast pulse with a siren. */
  update() {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const want = this.enabled && this.music && this.playing ? .5 : 0;
    this.musicGain.gain.setTargetAtTime(want, c.currentTime, .4);
    if (!want) { this.next = 0; return; }
    const step = this.hurry ? .105 : .142;
    if (!this.next || this.next < c.currentTime - .5) this.next = c.currentTime + .05;
    while (this.next < c.currentTime + .2) {
      const s = this.step++, at = this.next - c.currentTime, key = KEYS[this.zone], bar = Math.floor(s / 16) % 4, chord = CHORDS[bar], hz = (semi, oct = 1) => key * oct * Math.pow(2, semi / 12), out = this.musicGain;
      if (this.hurry) {
        if (s % 2 === 0) this.tone(hz(s % 4 ? 12 : 0, .5), { at, dur: step * 1.5, vol: .16, type: 'square', out });
        if (s % 8 === 0) this.tone(hz(0, 4), { at, dur: step * 8, vol: .05, type: 'sawtooth', to: hz(7, 4), out });
        this.tone(hz([0, 3, 7, 3][s % 4], 4), { at, dur: step, vol: .035, type: 'triangle', out }); this.beat(at, .03, .05, 9000, 3); if (s % 4 === 0) this.tone(110, { at, dur: .12, vol: .22, to: 45, out });
      } else {
        if (s % 16 === 0) for (const semi of chord) this.tone(hz(semi, 2), { at, dur: step * 17, vol: .028, type: 'sawtooth', attack: step * 3, out });
        if (s % 2 === 0) this.tone(hz(chord[0] + (s % 4 ? 12 : 0), .5), { at, dur: step * 1.5, vol: .15, type: 'triangle', out });
        this.tone(hz(chord[[0, 1, 2, 1][s % 4]] + 12, 2), { at, dur: step * 1.2, vol: .04, type: 'square', out });
        const note = TUNE[s % 64]; if (note) this.tone(hz(note, 4), { at, dur: step * 1.9, vol: .055, type: 'triangle', out, echo: true });
        if (s % 2 === 1) this.beat(at, .035, .045, 9000, 3); if (s % 4 === 0) this.tone(105, { at, dur: .13, vol: .2, to: 44, out }); if (s % 8 === 4) this.beat(at, .12, .09, 1900, .8);
      }
      this.next += step;
    }
  }
}
