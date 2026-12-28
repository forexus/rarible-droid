// What floats on the water, and what happens when: ramps, rings, letters, turbo cans, the yacht, rogue waves and the weather.
const cl = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), TAU = Math.PI * 2;
export const WORD = 'TRICK', RL = 3.5, RW = 2.5, ry = (z) => -0.25 + 2.35 * Math.pow(cl((z + RL) / 7), 1.7), rs = (z) => 2.35 * 1.7 / 7 * Math.pow(cl((z + RL) / 7), 0.7);
export const STAGES = [{ t: 0, wx: 'day', sea: 1.0 }, { t: 32, wx: 'gold', sea: 1.55 }, { t: 64, wx: 'storm', sea: 2.5 }, { t: 98, wx: 'night', sea: 1.8 }, { t: 132, wx: 'storm', sea: 2.8 }];
class Thing { constructor(c, kind, x, z, yaw = 0) { this.c = c; this.kind = kind; this.x = x; this.z = z; this.yaw = yaw; this.y = c.sea.at(x, z) * 0.7; this.t = 0; this.id = ++c.ids; } loc(x, z) { const s = Math.sin(this.yaw), k = Math.cos(this.yaw), dx = x - this.x, dz = z - this.z; return [dx * k - dz * s, dx * s + dz * k]; } step(dt) { this.t += dt; } }
class Ramp extends Thing {
  step(dt) { this.t += dt; const s = this.c.sea, a = Math.sin(this.yaw) * 2.4, b = Math.cos(this.yaw) * 2.4, w = (s.at(this.x + a, this.z + b) + s.at(this.x - a, this.z - b) + s.at(this.x, this.z)) / 3; this.y += (w - this.y) * (1 - Math.exp(-dt * 9)); }
  deck(x, z) { const [lx, lz] = this.loc(x, z); return Math.abs(lx) < RW && Math.abs(lz) < RL ? this.y + ry(lz) : null; }
  nrm() { return [0, 1, 0]; }
  hit(r) { if (r.air || r.safe) return; const [lx, lz] = this.loc(r.x, r.z); if (Math.abs(lx) < RW + 0.4 && Math.abs(lz) < RL + 0.6 && !r.onRamp && r.y < this.y + ry(lz) - 0.9) { const s = Math.sign(lx) || 1, k = Math.cos(this.yaw), q = Math.sin(this.yaw); if (Math.abs(lx) > RW - 0.6) { r.x += k * s * 0.12; r.z -= q * s * 0.12; } else { r.vx *= 0.9; r.vz *= 0.9; r.x += q * 0.12; r.z += k * 0.12; } if (r.speed > 6 && this.t - (this.b || -9) > 1) { this.b = this.t; r.on('bump', { x: r.x, z: r.z }); } } }
}
class Ring extends Thing {
  constructor(c, x, y, z, yaw, letter = -1) { super(c, 'ring', x, z, yaw); this.y = y; this.letter = letter; this.r = 3.2; }
  hit(r) { if (this.got) return; const [lx, lz] = this.loc(r.x, r.z), was = this.lz; this.lz = lz; if (was === undefined || was * lz > 0 && Math.abs(lz) > 0.9 || Math.abs(lz) > 2) return; if (Math.hypot(lx, r.y + 0.8 - this.y) < this.r + 1.3) { this.got = 0.001; r.stat.rings++; r.turbo = Math.min(100, r.turbo + 22); r.gain(0.05); this.c.on('ring', this); } }
  step(dt) { this.t += dt; if (this.got) this.got += dt; if (this.got > 0.8) this.dead = 1; }
}
class Can extends Thing { step(dt) { this.t += dt; this.y = this.c.sea.at(this.x, this.z) + 0.75; if (this.got) this.dead = 1; } hit(r) { if (!this.got && Math.hypot(r.x - this.x, r.z - this.z) < 2.5 && Math.abs(r.y - this.y) < 3) { this.got = 1; r.turbo = Math.min(100, r.turbo + 30); r.stat.cans++; this.c.on('can', this); } } }
class Buoy extends Thing { step(dt) { this.t += dt; this.y = this.c.sea.at(this.x, this.z); this.k = (this.k || 0) * Math.exp(-dt * 1.5); } hit(r) { const dx = r.x - this.x, dz = r.z - this.z, d = Math.hypot(dx, dz); if (d < 1.4 && r.y - this.y < 1.8 && !r.down) { const p = 1.4 - d; r.x += dx / (d || 1) * p; r.z += dz / (d || 1) * p; r.vx *= 0.86; r.vz *= 0.86; if (!(this.k > 0.4)) this.c.on('bump', this); this.k = 1; } } }
class Yacht extends Thing {
  constructor(c, x, z, yaw) { super(c, 'yacht', x, z, yaw); this.v = 0; }
  step(dt) { this.t += dt; const s = this.c.sea, a = Math.sin(this.yaw) * 8, b = Math.cos(this.yaw) * 8, f = s.at(this.x + a, this.z + b), g = s.at(this.x - a, this.z - b); this.y += ((f + g) / 2 * 0.8 - this.y) * (1 - Math.exp(-dt * 2.5)); this.p = (this.p || 0) + (-Math.atan((f - g) / 16) * 0.7 - (this.p || 0)) * (1 - Math.exp(-dt * 2)); }
  above(r) { const [x, z] = this.loc(r.x, r.z); return Math.abs(x) < 3 && Math.abs(z) < 12.4 && r.y > this.y + 2; }
  hit(r) { if (r.down) return; const [x, z] = this.loc(r.x, r.z), top = z > 6 ? 3.0 : z > -8 && z < 5 && Math.abs(x) < 2.3 ? 4.1 : 2.2; if (Math.abs(x) < 3.1 && z > -12.6 && z < 12.6 && r.y < this.y + top) { const s = Math.sign(x) || 1, k = Math.cos(this.yaw), q = Math.sin(this.yaw), p = 3.3 - Math.abs(x); r.x += k * s * p; r.z -= q * s * p; const vn = (r.vx * k - r.vz * q) * s; this.c.on('bump', this); if (vn < -9 || r.air) { r.wipe('yacht'); r.downV.x += k * s * 7; r.downV.z -= q * s * 7; } else { r.vx -= k * s * vn * 1.4; r.vz += q * s * vn * 1.4; } } }
}
export class Course {
  constructor(ride, on = () => {}) { this.r = ride; this.sea = ride.sea; this.on = (e, d) => { on(e, d); }; this.ids = 0; this.things = ride.world = []; this.clear(); }
  clear(seed = Math.random() * 1e9 | 0) { this.things.length = 0; this.sd = seed || 1; this.t = 0; this.nx = 1.2; this.k = 0; this.letters = 0; this.rogueAt = 26; this.stage = 0; this.seaT = null; this.off = 0; this.need = null; }
  rnd() { this.sd = (Math.imul(this.sd, 1103515245) + 12345) & 0x7fffffff; return this.sd / 0x7fffffff; }
  add(o) { this.things.push(o); this.on('add', o); return o; }
  letter() { const L = [0, 1, 2, 3, 4].filter((i) => !(this.letters >> i & 1) && !this.things.some((o) => o.letter === i && !o.got)); return L.length ? L[0] : -1; }
  /** Puts the next set piece in front of the rider. */
  piece(kind, dist = 150) {
    const r = this.r, dir = Math.atan2(r.vx, r.vz) || r.yaw, a = (r.speed > 4 ? dir : r.yaw) + (this.rnd() - 0.5) * 0.44, X = r.x + Math.sin(a) * dist, Z = r.z + Math.cos(a) * dist, fx = Math.sin(a), fz = Math.cos(a), at = (f, s) => [X + fx * f + fz * s, Z + fz * f - fx * s]; const L = this.rnd() < 0.9 ? this.letter() : -1;
    if (kind === 'ramp') { this.add(new Ramp(this, 'ramp', X, Z, a)); let p = at(27, 0); this.add(new Ring(this, p[0], 8.4, p[1], a, L)); p = at(-26, 0); this.add(new Can(this, 'can', ...p)); }
    if (kind === 'twin') { for (const s of [-1, 1]) { this.add(new Ramp(this, 'ramp', ...at(s * 6, s * 5.5), a)); const p = at(30 + s * 6, s * 5.5); this.add(new Ring(this, p[0], s > 0 ? 8.2 : 6.6, p[1], a, s > 0 ? L : -1)); } }
    if (kind === 'yacht') { this.add(new Ramp(this, 'ramp', X, Z, a)); this.add(new Yacht(this, ...at(21, 0), a + Math.PI / 2 * (this.rnd() < 0.5 ? 1 : -1))); const p = at(22, 0); this.add(new Ring(this, p[0], 9.6, p[1], a, L)); for (const s of [-1, 1]) this.add(new Buoy(this, 'buoy', ...at(-14, s * 5))); }
    if (kind === 'wave') { for (let i = 0; i < 3; i++) this.add(new Can(this, 'can', ...at(-40 + i * 13, Math.sin(i * 1.3) * 4))); const p = at(12, 0); this.add(new Ring(this, p[0], 6.2, p[1], a, L)); }
    if (kind === 'gates') { for (let i = 0; i < 3; i++) { const p = at(i * 42 - 20, (i % 2 ? 1 : -1) * 7); this.add(new Ring(this, p[0], 5 + i * 0.8, p[1], a, i === 2 ? L : -1)); } for (const s of [-1, 1]) this.add(new Buoy(this, 'buoy', ...at(-34, s * 6))); }
  }
  take(o) { if (o.letter < 0) return 0; this.letters |= 1 << o.letter; if (this.letters === 31) { this.letters = 0; return 2; } return 1; }
  /** opt: pieces (list of kinds or null), rogue (seconds between big waves, 0 none), stages (weather over time) */
  step(dt, opt = {}) {
    this.t += dt; const r = this.r, T = this.things; for (let i = T.length - 1; i >= 0; i--) { const o = T[i]; o.step(dt); const dx = o.x - r.x, dz = o.z - r.z, d = Math.hypot(dx, dz); if (o.dead || d > 330 || d > 70 && (dx * r.vx + dz * r.vz) < 0 && r.speed > 6 && o.t > 6) { T.splice(i, 1); this.on('gone', o); } }
    if (opt.pieces) { const ahead = T.filter((o) => (o.x - r.x) * r.vx + (o.z - r.z) * r.vz > 0 && o.kind !== 'can').length; this.nx -= dt * (ahead > 1 ? 0.6 : 2); if (this.nx <= 0 && !r.down && ahead < 7) { const P = opt.pieces; this.piece(P[this.k++ % P.length], this.k === 1 ? 105 : 165); this.nx = 5.2; } }
    if (opt.rogue) { this.rogueAt -= dt; if (this.rogueAt < 3 && !this.warn) { this.warn = 1; this.on('rogue'); } if (this.rogueAt <= 0) { this.warn = 0; this.rogueAt = opt.rogue; this.sea.callRogue(r.x + r.vx * 4, r.z + r.vz * 4, Math.atan2(r.vx, r.vz) || r.yaw, 6 + this.sea.state * 0.8, 120); } }
    if (opt.stages) { const n = opt.stages.findLastIndex((s) => this.t >= s.t); if (n !== this.stage) { this.stage = n; this.on('stage', opt.stages[n]); } this.seaT = opt.stages[Math.max(0, n)].sea; }
    if (this.seaT !== null && Math.abs(this.sea.state - this.seaT) > 0.002) this.sea.set(this.sea.state + Math.sign(this.seaT - this.sea.state) * Math.min(dt * 0.12, Math.abs(this.seaT - this.sea.state)));
  }
}
export const RUN = ['ramp', 'wave', 'yacht', 'gates', 'twin', 'wave', 'ramp', 'yacht'];
void TAU;
