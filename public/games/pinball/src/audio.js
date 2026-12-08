// ============================================================================
// Audio: everything is synthesised with WebAudio (no sample files)
// ============================================================================
const AU = { ctx: null, master: null, sfxOn: true, musicOn: true, mg: null, next: 0, step: 0, fast: false, timer: null };
function audioInit() {
  if (AU.ctx) { if (AU.ctx.state === 'suspended') AU.ctx.resume(); return; }
  try {
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    AU.ctx = new C();
    AU.master = AU.ctx.createGain(); AU.master.gain.value = 0.55;
    const comp = AU.ctx.createDynamicsCompressor(); AU.master.connect(comp); comp.connect(AU.ctx.destination);
    AU.mg = AU.ctx.createGain(); AU.mg.gain.value = 0.5; AU.mg.connect(AU.master);
    const len = AU.ctx.sampleRate; AU.noise = AU.ctx.createBuffer(1, len, len);
    const d = AU.noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    AU.timer = setInterval(musicTick, 60);
  } catch (e) { AU.ctx = null; }
}
function tone(f, dur, type, vol, f2, t0, dest) {
  const c = AU.ctx; if (!c) return; const t = (t0 || c.currentTime);
  const o = c.createOscillator(), g = c.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(dest || AU.master); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol, freq, q, t0, dest, type) {
  const c = AU.ctx; if (!c) return; const t = (t0 || c.currentTime);
  const s = c.createBufferSource(); s.buffer = AU.noise; s.loop = true;
  const f = c.createBiquadFilter(); f.type = type || 'bandpass'; f.frequency.value = freq || 1200; f.Q.value = q || 1;
  const g = c.createGain(); g.gain.setValueAtTime(vol || 0.2, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(dest || AU.master); s.start(t, Math.random()); s.stop(t + dur + 0.02);
}
const SFX = {
  flip() { noise(0.05, 0.22, 900, 0.8); tone(140, 0.05, 'square', 0.06, 70); },
  flipDown() { noise(0.03, 0.08, 500, 0.8); },
  bump(i) { tone([150, 185, 122][i % 3], 0.22, 'sine', 0.5, 55); noise(0.05, 0.25, 2200, 0.7); },
  sling() { noise(0.07, 0.3, 1600, 0.9); tone(320, 0.08, 'triangle', 0.18, 120); },
  target() { tone(880, 0.12, 'triangle', 0.22, 660); noise(0.03, 0.12, 3000, 1); },
  bone() { tone(520, 0.07, 'square', 0.1, 300); noise(0.05, 0.2, 2600, 3); },
  totem() { tone(196, 0.25, 'sawtooth', 0.16, 98); tone(98, 0.3, 'sine', 0.3, 60); },
  spin() { tone(1300 + Math.random() * 300, 0.035, 'square', 0.05); },
  wall() { noise(0.025, 0.05, 700, 0.8); },
  ramp() { noise(0.5, 0.14, 500, 2, 0, null, 'bandpass'); tone(300, 0.45, 'sine', 0.1, 900); },
  lane() { tone(1046, 0.09, 'sine', 0.18); },
  letter() { tone(660, 0.09, 'triangle', 0.2); tone(990, 0.14, 'triangle', 0.2, 0, AU.ctx && AU.ctx.currentTime + 0.08); },
  launch() { noise(0.25, 0.25, 400, 0.6, 0, null, 'lowpass'); tone(90, 0.3, 'sawtooth', 0.12, 240); },
  drain() { tone(330, 0.9, 'sawtooth', 0.14, 50); tone(165, 0.9, 'sine', 0.25, 40); },
  save() { [523, 659, 784].forEach((f, i) => tone(f, 0.12, 'square', 0.1, 0, AU.ctx.currentTime + i * 0.07)); },
  jackpot() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.16, 'square', 0.12, 0, AU.ctx.currentTime + i * 0.06)); noise(0.4, 0.12, 5000, 0.5); },
  super() { [392, 523, 659, 784, 1046, 1318, 1568].forEach((f, i) => { tone(f, 0.22, 'sawtooth', 0.1, 0, AU.ctx.currentTime + i * 0.07); tone(f / 2, 0.22, 'square', 0.08, 0, AU.ctx.currentTime + i * 0.07); }); },
  mode() { [196, 262, 330, 392, 523].forEach((f, i) => tone(f, 0.2, 'sawtooth', 0.11, 0, AU.ctx.currentTime + i * 0.09)); },
  recruit() { [262, 330, 392, 523, 392, 523, 659, 784].forEach((f, i) => tone(f, 0.2, 'square', 0.11, 0, AU.ctx.currentTime + i * 0.085)); tone(70, 0.9, 'sine', 0.4, 45); },
  roar() { noise(0.9, 0.4, 260, 1.4, 0, null, 'lowpass'); tone(110, 0.9, 'sawtooth', 0.22, 48); },
  tilt() { tone(120, 0.7, 'square', 0.2, 60); },
  warn() { tone(240, 0.18, 'square', 0.16, 180); },
  tick() { tone(1500, 0.03, 'square', 0.06); },
  bonus() { tone(880, 0.06, 'square', 0.08); },
  clack() { noise(0.02, 0.2, 4200, 2); },
};
function sfx(name, a) { if (!AU.ctx || !AU.sfxOn) return; try { SFX[name](a); } catch (e) { /* ignore */ } }
// tribal drum loop, scheduled a little ahead of the audio clock
const PAT = {
  kick: [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0],
  lo: [0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 1],
  hi: [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0],
  shk: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
};
function musicTick() {
  const c = AU.ctx; if (!c || c.state !== 'running') return;
  if (!AU.musicOn || !AU.playing) { AU.next = 0; return; }
  const spb = 60 / (AU.fast ? 128 : 98) / 4;
  if (AU.next < c.currentTime) AU.next = c.currentTime + 0.05;
  while (AU.next < c.currentTime + 0.2) {
    const i = AU.step % 16, t = AU.next, bar = Math.floor(AU.step / 16) % 4;
    const root = [49, 49, 58.27, 43.65][bar];
    if (i % 4 === 0) tone(110, 0.24, 'sine', 0.55, 38, t, AU.mg);
    if (i % 8 === 4) { noise(0.12, 0.2, 1500, 0.7, t, AU.mg); tone(190, 0.08, 'triangle', 0.12, 120, t, AU.mg); }
    if (i % 2 === 1) noise(0.03, AU.fast ? 0.09 : 0.05, 8000, 1.5, t, AU.mg);
    if ([0, 3, 6, 10, 12][Math.floor(i / 3.2)] === i || i === 14) tone(root * (i === 14 ? 1.5 : 1), 0.16, 'square', 0.14, 0, t, AU.mg);
    if (AU.fast && i % 2 === 0) tone(root * 4 * [1, 1.2, 1.5, 2][(i / 2) % 4], 0.07, 'sawtooth', 0.05, 0, t, AU.mg);
    AU.next += spb; AU.step++;
  }
}
