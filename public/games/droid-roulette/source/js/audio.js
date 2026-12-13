// Every sound is synthesised here with Web Audio: no audio files to download.
let ctx = null, master, sfx, music, musicTimer = 0, rev;
export const audio = { on: true, musicOn: true };
try { audio.on = localStorage.getItem('dh-sfx') !== '0'; audio.musicOn = localStorage.getItem('dh-music') !== '0'; } catch (e) {}

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC();
    master = ctx.createDynamicsCompressor(); master.connect(ctx.destination);
    sfx = ctx.createGain(); sfx.gain.value = audio.on ? 0.9 : 0; sfx.connect(master);
    music = ctx.createGain(); music.gain.value = audio.musicOn ? 0.16 : 0; music.connect(master);
    // a small synthetic room so chips and cards do not sound dry
    const len = ctx.sampleRate * 1.4, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    rev = ctx.createConvolver(); rev.buffer = buf; const rg = ctx.createGain(); rg.gain.value = 0.22; rev.connect(rg); rg.connect(master);
    startMusic();
  }
  if (ctx.state === 'suspended') ctx.resume();
}
export function setSfx(on) { audio.on = on; try { localStorage.setItem('dh-sfx', on ? '1' : '0'); } catch (e) {} if (sfx) sfx.gain.value = on ? 0.9 : 0; }
export function setMusic(on) { audio.musicOn = on; try { localStorage.setItem('dh-music', on ? '1' : '0'); } catch (e) {} if (music) music.gain.setTargetAtTime(on ? 0.16 : 0, ctx.currentTime, 0.3); }

function env(g, t, a, d, peak) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
function tone(freq, t, dur, peak = 0.2, type = 'sine', dest = sfx, wet = 0.5, slide = 0) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  env(g, t, 0.004, dur, peak); o.connect(g); g.connect(dest); if (wet) { const w = ctx.createGain(); w.gain.value = wet; g.connect(w); w.connect(rev); }
  o.start(t); o.stop(t + dur + 0.05);
}
function noise(t, dur, peak, f0, f1, q = 1.2, type = 'bandpass') {
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur)), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource(); s.buffer = buf; const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); env(g, t, 0.006, dur, peak); s.connect(f); f.connect(g); g.connect(sfx); const w = ctx.createGain(); w.gain.value = 0.3; g.connect(w); w.connect(rev);
  s.start(t);
}
const clink = (t, v = 1) => { const f = 2300 + Math.random() * 900; tone(f, t, 0.07, 0.09 * v, 'sine'); tone(f * 1.52, t, 0.05, 0.05 * v, 'sine'); tone(f * 2.31, t, 0.03, 0.03 * v, 'triangle'); noise(t, 0.02, 0.05 * v, 5000, 3000, 2); };

const SOUNDS = {
  card: (t) => noise(t, 0.11, 0.16, 5200, 1400, 0.9),
  flip: (t) => { noise(t, 0.05, 0.14, 2600, 5200, 1.5); noise(t + 0.05, 0.05, 0.1, 1400, 700, 2); },
  chip: (t) => { clink(t); clink(t + 0.045, 0.7); },
  chips: (t) => { for (let i = 0; i < 6; i++) clink(t + i * 0.035 + Math.random() * 0.02, 0.5 + Math.random() * 0.5); },
  pot: (t) => { noise(t, 0.3, 0.07, 900, 2600, 0.7); for (let i = 0; i < 9; i++) clink(t + 0.05 + i * 0.03 + Math.random() * 0.02, 0.4 + Math.random() * 0.5); },
  check: (t) => { tone(150, t, 0.07, 0.3, 'sine', sfx, 0.3, 0.6); tone(150, t + 0.11, 0.07, 0.24, 'sine', sfx, 0.3, 0.6); noise(t, 0.03, 0.08, 800, 300, 1); noise(t + 0.11, 0.03, 0.07, 800, 300, 1); },
  fold: (t) => noise(t, 0.22, 0.1, 2400, 500, 0.7),
  turn: (t) => { tone(880, t, 0.16, 0.12, 'sine'); tone(1318.5, t + 0.09, 0.3, 0.12, 'sine'); },
  tick: (t) => tone(1050, t, 0.04, 0.09, 'square', sfx, 0.1),
  raise: (t) => { tone(392, t, 0.12, 0.1, 'triangle'); tone(587.3, t + 0.07, 0.18, 0.1, 'triangle'); SOUNDS.chips(t + 0.05); },
  allin: (t) => { tone(110, t, 0.9, 0.3, 'sawtooth', sfx, 0.6, 4); noise(t, 0.9, 0.12, 300, 6000, 0.8); tone(55, t + 0.9, 0.7, 0.5, 'sine', sfx, 0.5, 0.5); noise(t + 0.9, 0.5, 0.3, 4000, 200, 0.5, 'lowpass'); SOUNDS.pot(t + 0.95); },
  street: (t) => { tone(523.25, t, 0.5, 0.05, 'sine', sfx, 0.9); tone(783.99, t, 0.5, 0.04, 'sine', sfx, 0.9); },
  win: (t) => { [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => { tone(f, t + i * 0.09, 0.5, 0.13, 'triangle', sfx, 0.8); tone(f * 2, t + i * 0.09, 0.3, 0.04, 'sine', sfx, 0.8); }); SOUNDS.pot(t + 0.1); },
  bigwin: (t) => { SOUNDS.win(t); [1046.5, 1318.5, 1568, 2093].forEach((f, i) => tone(f, t + 0.55 + i * 0.08, 0.8, 0.1, 'sine', sfx, 1)); tone(65.4, t, 1.2, 0.35, 'sine', sfx, 0.4); },
  lose: (t) => { tone(330, t, 0.25, 0.08, 'triangle', sfx, 0.6, 0.8); tone(247, t + 0.2, 0.45, 0.08, 'triangle', sfx, 0.6, 0.8); },
  ui: (t) => tone(1400, t, 0.05, 0.07, 'sine', sfx, 0.2),
  whoosh: (t) => noise(t, 0.6, 0.1, 300, 3000, 0.6),
};
// roulette: the ball clicking over a fret, the bell that closes betting, and the number call
SOUNDS.fret = (t, v = 1) => { const f = 2600 + Math.random() * 700; tone(f, t, 0.035, 0.11 * v, 'sine', sfx, 0.25); tone(f * 0.5, t, 0.03, 0.06 * v, 'triangle', sfx, 0.2); noise(t, 0.015, 0.05 * v, 6000, 3500, 2); };
SOUNDS.bell = (t) => { for (const [f, p] of [[1568, 0.14], [2093, 0.1], [3136, 0.05]]) tone(f, t, 1.3, p, 'sine', sfx, 1.1); noise(t, 0.02, 0.06, 5000, 3000, 2); };
SOUNDS.drop = (t) => { tone(1900, t, 0.05, 0.12, 'sine', sfx, 0.3); tone(900, t + 0.01, 0.06, 0.1, 'triangle', sfx, 0.3); noise(t, 0.03, 0.08, 4500, 1800, 1.5); };
SOUNDS.land = (t) => { tone(196, t, 0.5, 0.22, 'sine', sfx, 0.7); tone(784, t, 0.7, 0.1, 'triangle', sfx, 1); tone(1174.7, t + 0.08, 0.8, 0.08, 'sine', sfx, 1); };
SOUNDS.sweep = (t) => { noise(t, 0.45, 0.09, 1800, 500, 0.7); for (let i = 0; i < 5; i++) clink(t + 0.06 + i * 0.05, 0.35); };

// The ball rolling round the track: one looping hiss whose loudness and pitch follow the ball's speed.
let roll = null;
export function rolling(speed) {
  if (!ctx) return;
  if (!roll) {
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0; for (let i = 0; i < len; i++) { last = last * 0.82 + (Math.random() * 2 - 1) * 0.18; d[i] = last * (0.75 + 0.25 * Math.sin(i / ctx.sampleRate * Math.PI * 2 * 31)); }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.8; const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(sfx); const w = ctx.createGain(); w.gain.value = 0.25; g.connect(w); w.connect(rev); src.start();
    roll = { src, f, g };
  }
  const k = Math.max(0, Math.min(1, speed / 11)), t = ctx.currentTime;
  roll.g.gain.setTargetAtTime(audio.on ? k * 0.5 : 0, t, 0.08); roll.f.frequency.setTargetAtTime(500 + k * 2600, t, 0.08); roll.src.playbackRate.setTargetAtTime(0.5 + k * 1.1, t, 0.08);
}
export function play(name, delay = 0, v) { if (!ctx || !audio.on || !SOUNDS[name]) return; try { SOUNDS[name](ctx.currentTime + delay, v); } catch (e) {} }

// Lounge music: a slow four-chord pad with a soft bass and sparse bell notes, generated forever.
const CHORDS = [[57, 60, 64, 67], [53, 57, 60, 64], [50, 53, 57, 60], [55, 59, 62, 65]];
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
function startMusic() {
  let bar = 0, next = ctx.currentTime + 0.3;
  const BAR = 4.8;
  const schedule = () => {
    while (next < ctx.currentTime + 1.5) {
      const ch = CHORDS[bar % 4];
      for (const m of ch) for (const det of [-4, 4]) {
        const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = hz(m); o.detune.value = det;
        f.type = 'lowpass'; f.frequency.setValueAtTime(350, next); f.frequency.linearRampToValueAtTime(900, next + BAR / 2); f.frequency.linearRampToValueAtTime(350, next + BAR);
        g.gain.setValueAtTime(0.0001, next); g.gain.linearRampToValueAtTime(0.11, next + 1.2); g.gain.linearRampToValueAtTime(0.0001, next + BAR + 0.6);
        o.connect(f); f.connect(g); g.connect(music); g.connect(rev); o.start(next); o.stop(next + BAR + 0.7);
      }
      for (let b = 0; b < 4; b++) tone(hz(ch[0] - 24), next + b * BAR / 4, 0.5, b === 0 ? 0.5 : 0.25, 'sine', music, 0);
      for (let b = 0; b < 8; b++) if (Math.random() < 0.35) tone(hz(ch[Math.floor(Math.random() * 4)] + 24), next + b * BAR / 8, 0.9, 0.12, 'sine', music, 1.2);
      next += BAR; bar++;
    }
  };
  schedule(); musicTimer = setInterval(schedule, 400);
}
