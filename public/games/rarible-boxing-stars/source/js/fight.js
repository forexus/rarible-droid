// The fight without any picture: two boxers, a ring, a clock and three judges. Runs in fixed steps, so it can be tested and simulated without a browser.
import { MOVES } from './moves.js'; import { combos, tok, done, path, bonus } from './combos.js';
export const TICK = 1 / 60, RING = 2.62, D2 = Math.PI / 180;
export const rng = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), hyp = Math.hypot;
export const NOIN = Object.freeze({ f: 0, s: 0, block: false, punch: null, slip: null, special: false, tap: false });
/** What a fighter's numbers mean in the ring. bal is a small hidden correction, fitted by tools/balance.mjs, so every fighter is worth picking. */
export const traits = (f) => ({ power: (0.60 + f.pow / 100 * 0.72) * (f.bal || 1), rate: 0.86 + f.spd / 100 * 0.30, chin: (1.36 - f.chn / 100 * 0.62) / (f.bal || 1), st: 66 + f.sta * 0.62, regen: 10 + f.sta * 0.14, guard: 0.30 - f.dfn / 100 * 0.20, walk: 1.15 + f.spd / 100 * 0.85, reach: 0.5 + 0.5 * f.reach / 180, daze: 20 + f.chn * 0.24, k: f.h / 180 });
class Man {
  constructor(f, i, o) { this.i = i; this.f = f; this.t = traits(f); this.cb = combos(f); this.m = f.st === 'S' ? -1 : 1; this.hp = this.hpr = 100; this.stM = this.st = this.t.st; this.meter = o.meter || 0; this.daze = 0; this.boost = o.boost || 1; this.kd = 0; this.kdR = 0; this.score = [0, 0, 0]; this.stats = { thrown: 0, landed: 0, head: 0, body: 0, dmg: 0, blocks: 0, slips: 0, counters: 0, combos: 0, sig: 0, best: 0, specials: 0, kd: 0 }; this.reset(); }
  reset() { this.x = 0; this.z = this.i ? 1.15 : -1.15; this.yaw = this.i ? Math.PI : 0; this.vx = this.vz = 0; this.act = null; this.guard = false; this.gT = 9; this.buf = null; this.ctr = 0; this.rock = 0; this.idle = 0; this.combo = 0; this.comboT = 0; this.haste = 0; this.armour = 0; this.lastHit = 9; this.alt = {}; this.down = null; this.seq = []; this.seqT = 0; }
  get busy() { return this.act && this.act.k !== 'slip'; }
  get rate() { return this.t.rate * (this.haste > 0 ? 1.18 : 1) * (this.st < 12 ? 0.80 : this.st < 28 ? 0.92 : 1) * (this.rock > 0 ? 0.8 : 1); }
}
let ID = 1;
export class Fight {
  constructor(o) { this.o = o; this.r = rng(o.seed || 1); this.m = [new Man(o.a, 0, o.oa || {}), new Man(o.b, 1, o.ob || {})]; this.rounds = o.rounds || 3; this.len = o.len || 60; this.round = 1; this.clock = this.len; this.state = 'ready'; this.t = 0; this.ev = []; this.freeze = 0; this.cards = []; this.res = null; this.free = !!o.free; }
  emit(e, d) { this.ev.push({ e, ...d }); }
  start() { this.state = 'fight'; this.t = 0; this.emit('bell', { n: 1 }); }
  dist() { const [a, b] = this.m; return hyp(b.x - a.x, b.z - a.z); }
  /** One step of at most a tick; a slower or faster screen passes its own time. */
  step(ia, ib, dt = TICK) {
     this.t += dt; if (this.freeze > 0) { this.freeze -= dt; this.input(this.m[0], ia); this.input(this.m[1], ib); return; } const [a, b] = this.m;
    if (this.state === 'fight') { this.clock -= this.free ? 0 : dt; this.man(a, b, ia, dt); this.man(b, a, ib, dt); this.sep(a, b); if (this.clock <= 0 && this.state === 'fight' && !this.free) this.endRound(); }
    else if (this.state === 'down') this.counting(dt, [ia, ib]); else for (const p of this.m) this.settle(p, dt);
  }
  settle(p, dt) { const q = Math.exp(-9 * dt); p.vx *= q; p.vz *= q; p.x += p.vx * dt; p.z += p.vz * dt; if (p.act) { p.act.t += dt; if (p.act.t > (p.act.end || 0.5)) p.act = null; } p.guard = false; p.rock = Math.max(0, p.rock - dt); }
  input(p, i) { if (i.punch) p.buf = { mv: i.punch, t: 0.26 }; if (i.special) p.buf = { sp: 1, t: 0.3 }; if (i.slip) p.buf = { slip: i.slip, t: 0.16 }; }
  man(p, q, i, dt) {
    this.input(p, i); const a = p.act, dx = q.x - p.x, dz = q.z - p.z, d = hyp(dx, dz) || 1e-3, want = Math.atan2(dx, dz);
    p.lastHit += dt; p.ctr = Math.max(0, p.ctr - dt); p.haste = Math.max(0, p.haste - dt); p.armour = Math.max(0, p.armour - dt); p.daze = Math.max(0, p.daze - 13 * dt); p.comboT -= dt; if (p.comboT <= 0) p.combo = 0; if (p.seqT > 0 && (p.seqT -= dt) <= 0) p.seq.length = 0; if (p.buf && (p.buf.t -= dt) <= 0) p.buf = null;
    // turning: a punch may follow its target only in its first half
    const tr = a?.k === 'punch' ? (a.t < a.s * 0.55 || a.sp ? 9 : 0) : a?.k === 'hurt' ? 3 : 11; p.yaw = wrap(p.yaw + clamp(wrap(want - p.yaw), -tr * dt, tr * dt));
    if (p.rock > 0) { p.rock -= dt; p.guard = false; if (p.rock <= 0) this.emit('steady', { i: p.i }); }
    // breath
    if (!p.busy) { p.idle += dt; if (p.idle > 0.35) p.st = Math.min(p.stM, p.st + p.t.regen * dt * (p.guard ? 0.45 : 1) * (hyp(p.vx, p.vz) > 0.7 ? 0.7 : 1.2)); } else p.idle = 0; if (p.lastHit > 2.6 && p.hp < p.hpr) p.hp = Math.min(p.hpr, p.hp + 1.7 * dt);
    if (a) this.act(p, q, d, dt); const free = !p.act || (p.act.k === 'slip' && p.act.t > 0.24) || p.act.chain || this.flows(p);
    // new actions
    if (free && p.rock <= 0 && p.buf) { const B = p.buf; if (B.slip) { if (!p.act || p.act.k === 'punch') { p.buf = null; p.st = Math.max(0, p.st - 3); p.act = { id: ID++, k: 'slip', dir: B.slip, t: 0, end: 0.40 / Math.min(1.1, p.rate) }; this.emit('dodge', { i: p.i, dir: B.slip }); } } else if (B.sp) { if (p.meter >= 100) { p.buf = null; this.special(p, q); } } else { const mv = this.pick(p, B.mv); if (mv && (!p.act?.chain || p.act.chain !== 1 || MOVES[mv].hand !== p.act.mv.hand || this.flows(p))) { p.buf = null; this.punch(p, mv); } } } else if (p.rock > 0 && p.buf?.mv && !p.act) { const mv = this.pick(p, p.buf.mv); p.buf = null; this.punch(p, mv); }
    const g = !!i.block && p.rock <= 0 && (!p.act || p.act.chain === 2); if (g && p.act) p.act = null; if (g && !p.guard) p.gT = 0; p.guard = g; if (g) p.gT += dt;
    // feet
    const sp = p.t.walk * (p.guard ? 0.55 : 1) * (p.rock > 0 ? 0.35 : 1) * (p.st < 12 ? 0.75 : 1) * (p.haste > 0 ? 1.15 : 1) * (p.act?.k === 'punch' ? 0.42 : p.act?.k === 'slip' ? 0.7 : p.act?.k === 'hurt' ? 0.1 : 1); let f = clamp(i.f, -1, 1), s = clamp(i.s, -1, 1); const n = hyp(f, s); if (n > 1) { f /= n; s /= n; } f *= f > 0 ? 1.08 : 0.92; const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), tx = (sy * f + cy * s) * sp, tz = (cy * f - sy * s) * sp, k = 1 - Math.exp(-dt * 13); p.vx += (tx - p.vx) * k; p.vz += (tz - p.vz) * k;
    p.x += (p.vx + (p.px || 0)) * dt; p.z += (p.vz + (p.pz || 0)) * dt; const e = Math.exp(-dt * 7.5); p.px = (p.px || 0) * e; p.pz = (p.pz || 0) * e; const ox = p.x, oz = p.z; p.x = clamp(p.x, -RING, RING); p.z = clamp(p.z, -RING, RING); const ov = Math.abs(ox - p.x) + Math.abs(oz - p.z); if (ov > 0.004 && !(p.ropeT > this.t)) { p.ropeT = this.t + 0.5; this.emit('rope', { i: p.i, x: p.x, z: p.z, v: ov }); }
  }
  sep(a, b) { const dx = b.x - a.x, dz = b.z - a.z, d = hyp(dx, dz) || 1e-3, mn = 0.60 + 0.06 * (a.t.k + b.t.k) / 2; if (d < mn) { const q = (mn - d) / 2 / d; a.x -= dx * q; a.z -= dz * q; b.x += dx * q; b.z += dz * q; for (const p of [a, b]) { p.x = clamp(p.x, -RING, RING); p.z = clamp(p.z, -RING, RING); } } }
  /** Hooks and uppercuts change hands when repeated, as a trained boxer throws them. */
  pick(p, id) { if (!MOVES[id]) return null; const b = id.endsWith('b') ? 'b' : '', n = b ? id.slice(0, -1) : id; if (n !== 'H' && n !== 'U' && n !== 'hook' && n !== 'upper') { const last = p.act?.k === 'punch' ? p.act.mv.hand : p.comboT > 0 ? p.lastHand : null; if (n === 'lh' && last === 0) return 'rh' + b; if (n === 'ru' && last === 1) return 'lu' + b; } return id; }
  /** The next punch of a combination may leave as soon as the last one has landed: at once with the other hand, a little later with the same. */
  flows(p) { const a = p.act, m = p.buf?.mv && a?.k === 'punch' && a.hit && !a.sp && !a.par && this.pick(p, p.buf.mv); if (!m || !p.seq.length) return false; const u = (a.t - a.s - a.a) / a.r; return u > (MOVES[m].hand === a.mv.hand ? 0.36 : 0.05) && this.leads(p, tok(m)); }
  /** Would this punch carry on a combination of his? */
  leads(p, t) { const q = [...p.seq, t]; return !!(done(p.cb, q) || path(p.cb, q, 2)); }
  punch(p, id, o = {}) {
    let mv = MOVES[id], c = null, on = 0, k = o.rate || 1; if (!o.sp) { const t = tok(id); if (this.leads(p, t)) { k *= 1.10; on = 1; } p.seq.push(t); if (p.seq.length > 7) p.seq.shift(); c = done(p.cb, p.seq); if (c?.f) { mv = MOVES[c.f]; k *= 1.40; } } const rt = p.rate * k; if (!o.sp) p.st = Math.max(0, p.st - Math.min(mv.sta, 5) * (1.18 - p.f.sta / 420)); p.guard = false; p.act = { id: ID++, k: 'punch', mv, t: 0, s: mv.s / rt, a: mv.a / rt, r: mv.r / rt, end: (mv.s + mv.a + mv.r) / rt, hit: 0, cb: c, on, ...o }; if (!o.sp) p.seqT = p.act.end + 0.42; p.lastHand = mv.hand; p.stats.thrown++; this.emit('throw', { i: p.i, mv, sp: !!o.sp, cb: c }); if (mv.leap) { const l = mv.leap / (mv.s / rt) * 0.9; p.px = Math.sin(p.yaw) * l * 0.9; p.pz = Math.cos(p.yaw) * l * 0.9; }
  }
  /** Changes a punch that has only just left the guard: down to the body, or pulled back into a power shot. */
  swap(i, id, restart) { const p = this.m[i], a = p.act, mv = MOVES[id]; if (this.state !== 'fight' || a?.k !== 'punch' || a.hit || a.sp || a.swapped || a.cb?.f || !mv || (!restart && (a.t > 0.10 || a.mv.body))) return false; const rt = p.rate; if (restart) { a.cb = null; p.st = Math.max(0, p.st - (mv.sta - a.mv.sta)); a.id = ID++; a.t = 0; this.emit('throw', { i, mv, big: 1 }); } else { p.seq.pop(); p.seq.push(tok(id)); a.cb = done(p.cb, p.seq); } Object.assign(a, { mv, s: mv.s / rt, a: mv.a / rt, r: mv.r / rt, end: (mv.s + mv.a + mv.r) / rt, swapped: 1 }); p.seqT = a.end + 0.42; p.lastHand = mv.hand; return true; }
  act(p, q, d, dt) {
    const a = p.act; a.t += dt;
    if (a.k === 'punch') { const T = a.s; if (a.sp && a.t < a.s) { const need = a.mv.reach * p.t.reach * 0.86, go = clamp((d - need) * 9, -2.5, 5.5); p.x += Math.sin(p.yaw) * go * dt; p.z += Math.cos(p.yaw) * go * dt; } else if (a.on && a.t < a.s) { const need = a.mv.reach * p.t.reach * 0.90, go = clamp((d - need) * 11, 0, a.cb?.f ? 3.6 : 2.0); p.x += Math.sin(p.yaw) * go * dt; p.z += Math.cos(p.yaw) * go * dt; } if (!a.hit && a.t >= T) { a.hit = 1; this.land(p, q, a, this.dist()); } if (p.act !== a) return; const done = a.t - a.s - a.a; a.chain = done > a.r * 0.62 ? 2 : done > a.r * 0.18 ? 1 : 0; if (a.sp && done > (a.last ? a.r : a.r * 0.16)) { if (a.last || q.down) { p.act = null; p.spSeq = null; } else this.next(p); return; } }
    else if (a.k === 'charge') { if (a.t >= a.end) this.next(p); return; } if (a.t >= a.end) p.act = null;
  }
  special(p) { const sp = p.f.sp; p.meter = 0; p.stats.specials++; p.guard = false; p.act = { id: ID++, k: 'charge', t: 0, end: 0.55 }; p.spSeq = { q: [...sp.seq], n: 0, hits: 0 }; p.armT = 0.8; this.emit('special', { i: p.i, sp }); this.freeze = 0.10; }
  next(p) { const s = p.spSeq, id = s.q.shift(); s.n++; this.punch(p, id, { sp: 1, rate: MOVES[id].big ? 1.12 : 1.36, last: !s.q.length, n: s.n }); }
  land(p, q, a, d) {
    const mv = a.mv, sp = a.sp && p.f.sp, R = mv.reach * p.t.reach * (a.sp ? 1.12 : 1), off = Math.abs(wrap(Math.atan2(q.x - p.x, q.z - p.z) - p.yaw)); let miss = q.down || d > R + 0.10 || off > 0.42; const sl = q.act?.k === 'slip' && q.act.t > 0.02 && q.act.t < q.act.end * 0.80 ? q.act.dir : null; let slipped = false;
    if (!miss && sl && !(a.sp && a.n > 1)) { const arc = mv.kind === 'hook' || mv.kind === 'hay' || mv.kind === 'over', up = mv.kind === 'upper' || mv.kind === 'cork' || mv.kind === 'bolo'; slipped = sl === 'B' ? true : mv.body ? false : sl === 'D' ? !up : !arc; miss = slipped; } if (!miss && q.act?.k === 'charge' && q.f.sp.eff === 'counter') { miss = slipped = true; }
    if (miss) { if (slipped) { q.ctr = 0.75; q.stats.slips++; q.meter = Math.min(100, q.meter + 6); } p.seq.length = 0; p.st = Math.max(0, p.st - mv.sta * 0.45); this.emit('miss', { i: p.i, mv, slipped, near: d < R + 0.35 }); return; }
    const ctr = p.ctr > 0 && !a.sp, crit = this.r() < 0.05 + (ctr ? 0.12 : 0), stF = 0.62 + 0.38 * clamp(p.st / p.stM * 1.8, 0, 1), close = mv.kind === 'straight' && !a.cb?.f ? clamp(0.72 + (d - 0.75) * 0.7, 0.72, 1) : 1; let dmg = 0.39 * mv.dmg * p.t.power * p.boost * stF * close * (ctr ? 1.55 : 1) * (crit ? 1.35 : 1) * (0.9 + this.r() * 0.2) * (p.rock > 0 ? 0.7 : 1) * (a.sp ? 0.78 : 1) * (a.cb ? bonus(a.cb) : 1); if (q.act?.k === 'punch' && q.act.t < q.act.s && !a.sp) dmg *= 1.12;
    const front = q.guard && !(sp && sp.eff === 'breaker' && a.n > 0); q.lastHit = 0;
    if (front) {
      if (q.gT < 0.15 && !a.sp) { q.stats.blocks++; q.ctr = 0.7; q.meter = Math.min(100, q.meter + 8); p.act.r += 0.22; p.act.end += 0.22; p.act.chain = 0; p.act.par = 1; p.seq.length = 0; p.act.blocked = 1; this.freeze = 0.05; this.emit('parry', { i: q.i, mv }); return; }
      const chip = dmg * q.t.guard * (mv.body ? 1.5 : 1) * (a.sp ? 1.5 : 1); q.hp = Math.max(1, q.hp - chip); q.hpr = Math.max(q.hp, q.hpr - chip * 0.3); q.st -= dmg * 1.15; q.stats.blocks++; p.meter = Math.min(100, p.meter + chip * 2.2); p.act.blocked = 1; this.push(p, q, dmg * 0.09); this.emit('block', { i: q.i, by: p.i, mv, dmg: chip }); this.freeze = mv.big ? 0.05 : 0.02;
      if (q.st <= 0) { q.st = 14; q.guard = false; q.rock = 0.95; this.emit('break', { i: q.i }); } return;
    }
    dmg *= q.t.chin * (q.armour > 0 ? 0.6 : 1) * (q.rock > 0 ? 1.18 : 1); if (mv.body) { q.st = Math.max(0, q.st - dmg * 2.4); q.stM = Math.max(34, q.stM - dmg * 0.34); }
    q.hp -= dmg; q.hpr = Math.max(Math.min(q.hpr, 100) - dmg * 0.60, Math.max(q.hp, 0)); q.daze += dmg * (mv.body ? 1.3 : 2.5); p.stats.landed++; p.stats[mv.body ? 'body' : 'head']++; p.stats.dmg += dmg; p.combo++; p.comboT = 1.25; p.stats.best = Math.max(p.stats.best, p.combo); if (ctr) p.stats.counters++; p.meter = Math.min(100, p.meter + (a.sp ? 0 : dmg * 1.9)); q.meter = Math.min(100, q.meter + dmg * 1.5); p.ctr = 0; if (p.spSeq) p.spSeq.hits++;
    const cb = a.cb, fin = cb && cb.s.length > 2; if (cb) { p.stats.combos += fin ? 1 : 0; p.stats.sig += cb.sig; p.meter = Math.min(100, p.meter + 2 * cb.s.length + (cb.sig ? 6 : 0)); } const heavy = dmg > 4.4 || crit || ctr || (a.sp && a.last) || fin; this.freeze = a.sp ? (a.last ? 0.13 : 0.035) : cb?.sig ? 0.12 : heavy ? 0.075 : 0.03; this.push(p, q, 0.25 + dmg * 0.15 + (a.last ? 0.9 : cb?.sig ? 0.6 : fin ? 0.2 : 0)); const arm = q.act?.k === 'charge' || (q.act?.sp && !heavy); if (!arm) { q.act = { id: ID++, k: 'hurt', t: 0, end: (a.sp && !a.last ? 0.42 : 0.15 + dmg * 0.026), mv, side: mv.hand }; q.spSeq = null; q.guard = false; q.seq.length = 0; }
    this.emit('hit', { i: q.i, by: p.i, mv, dmg, heavy, crit, ctr, combo: p.combo, sp: a.sp ? p.f.sp : null, last: a.last, n: a.n, cb }); if (sp && a.last && p.act) this.effect(p, q, sp);
    if (q.hp <= 0) return this.floor(q, p, mv); if (q.daze > q.t.daze && q.rock <= 0 && !(a.sp && !a.last)) { q.daze = 0; q.rock = 1.35; this.emit('rock', { i: q.i }); }
  }
  effect(p, q, sp) { const e = sp.eff; if (e === 'stun') { q.rock = Math.max(q.rock, 1.5); } if (e === 'drain') q.st = Math.max(0, q.st - 45); if (e === 'crush') { q.stM = Math.max(34, q.stM * 0.84); q.hpr = Math.max(q.hp, 0, q.hpr - 8); } if (e === 'heal') { p.hpr = Math.min(100, p.hpr + 6); p.hp = Math.min(p.hpr, p.hp + 9); } if (e === 'haste') p.haste = 8; if (e === 'armour') p.armour = 8; if (e === 'counter') { p.meter = Math.min(100, p.meter + 25); p.ctr = 1.5; } this.emit('effect', { i: p.i, eff: e }); }
  push(p, q, v) { const a = Math.atan2(q.x - p.x, q.z - p.z); q.px = (q.px || 0) + Math.sin(a) * v; q.pz = (q.pz || 0) + Math.cos(a) * v; }
  // ---- knockdowns ----
  floor(q, p, mv) { q.hp = 0; q.kd++; q.kdR++; p.stats.kd++; q.act = null; q.guard = false; q.rock = 0; q.spSeq = null; p.act = p.act?.k === 'punch' ? { ...p.act, sp: 0 } : null; p.spSeq = null; const stop = q.kdR >= 3 || q.kd >= 4; this.state = 'down'; q.down = { t: 0, n: 0, up: 0, need: 13 + q.kd * 7 - q.f.chn * 0.05, ai: 0, stop }; this.fall = q.i; this.emit('down', { i: q.i, by: p.i, mv, stop }); this.freeze = 0.16; const c = this.r(); q.down.plan = c < clamp(1.30 - q.kd * 0.25 + (q.f.chn - 75) * 0.006 - (60 - q.hpr) * 0.004, 0.05, 0.97) ? 4.2 + this.r() * 4.6 : 99; if (this.free) q.down.plan = 2.5; }
  counting(dt, I) {
    const q = this.m[this.fall], p = this.m[1 - this.fall], D = q.down; D.t += dt; if (p.act) { p.act.t += dt; if (p.act.t > p.act.end) p.act = null; } q.x += (q.px || 0) * dt; q.z += (q.pz || 0) * dt; const e = Math.exp(-dt * 4); q.px = (q.px || 0) * e; q.pz = (q.pz || 0) * e; q.x = clamp(q.x, -RING + 0.2, RING - 0.2); q.z = clamp(q.z, -RING + 0.2, RING - 0.2);
    // the other man goes to a neutral corner
    if (D.t > 1.1 && !D.rise) { const cx = Math.sign(-q.x || 1) * 2.1, cz = Math.sign(-q.z || 1) * 2.1, dx = cx - p.x, dz = cz - p.z, l = hyp(dx, dz), v = Math.min(1.2, l * 2); p.x += dx / (l || 1) * v * dt; p.z += dz / (l || 1) * v * dt; p.vx = dx / (l || 1) * v; p.vz = dz / (l || 1) * v; } const w = Math.atan2(q.x - p.x, q.z - p.z); p.yaw = wrap(p.yaw + clamp(wrap(w - p.yaw), -5 * dt, 5 * dt));
    if (D.stop) { if (D.t > 2.0) this.finish(p.i, 'TKO'); return; }
    if (D.rise) { D.rise += dt; if (D.rise > 2.6) { q.down = null; q.hpr = Math.max(24, Math.min(q.hpr, [0, 62, 46, 32][q.kd] ?? 30)); q.hp = q.hpr * 0.92; q.st = Math.max(q.st, q.stM * 0.6); q.daze = 0; q.act = null; for (const m of this.m) { m.vx = m.vz = m.px = m.pz = 0; m.buf = null; } this.state = 'fight'; this.emit('resume', {}); } return; }
    if (I[q.i].tap) D.up += 1; D.up = Math.max(0, D.up - dt * 2.2); const c = Math.floor(Math.max(0, D.t - 1.5) / 0.92); if (c > D.n && c <= 10) { D.n = c; this.emit('count', { n: c, i: q.i }); } const ok = I[q.i].human ? D.up >= D.need : D.t - 1.5 > D.plan * 0.92; if (ok && D.n >= 2 && D.n < 10) { D.rise = 0.01; this.emit('rise', { i: q.i, n: D.n }); return; } if (D.n >= 10) this.finish(p.i, 'KO');
  }
  // ---- the cards ----
  endRound() {
    const [a, b] = this.m; this.clock = 0; this.emit('bell', { n: 3 }); const pts = (m) => m.stats.dmg + m.stats.landed * 0.6 + m.stats.slips * 0.5 + m.stats.blocks * 0.25, d = this.last || [0, 0], pa = pts(a) - d[0], pb = pts(b) - d[1]; this.last = [pts(a), pts(b)]; const card = []; for (let j = 0; j < 3; j++) { const x = (pa - pb) / Math.max(12, pa + pb) + (this.r() - 0.5) * 0.10; let s = x >= 0 ? [10, 9] : [9, 10]; s[0] -= a.kdR; s[1] -= b.kdR; if (a.kdR && !b.kdR && s[0] >= s[1]) s = [9, 9 + 1]; if (b.kdR && !a.kdR && s[1] >= s[0]) s = [10, 9]; if (Math.max(...s) < 10) { const u = 10 - Math.max(...s); s = s.map((v) => v + u); } if (Math.abs(x) > 0.55 && !a.kdR && !b.kdR) s[x > 0 ? 1 : 0] = 8; card.push(s); } this.cards.push(card); this.state = 'between'; for (const m of this.m) { m.act = null; m.guard = false; m.spSeq = null; } this.emit('round', { n: this.round, card }); if (this.round >= this.rounds) this.decide();
  }
  decide() { const t = [0, 1, 2].map((j) => this.cards.reduce((q, c) => [q[0] + c[j][0], q[1] + c[j][1]], [0, 0])), w = t.map(([x, y]) => (x > y ? 0 : y > x ? 1 : -1)), n = [0, 1].map((i) => w.filter((v) => v === i).length); let by, win = n[0] > n[1] ? 0 : n[1] > n[0] ? 1 : -1; if (win < 0) { const s = this.last; win = s[0] >= s[1] ? 0 : 1; by = 'Split decision'; } else by = n[win] === 3 ? 'Unanimous decision' : n[1 - win] ? 'Split decision' : 'Majority decision'; this.finish(win, by, t); }
  nextRound() { this.round++; this.clock = this.len; for (const m of this.m) { const k = m.kdR; m.reset(); m.kdR = 0; m.hpr = Math.min(100, m.hpr + 16 - k * 3); m.hp = Math.min(m.hpr, m.hp + 26); m.stM = Math.min(m.t.st, m.stM + 12); m.st = m.stM; } this.state = 'ready'; }
  finish(win, by, totals) { this.state = 'over'; this.res = { win, by, round: this.round, time: this.len - Math.max(0, this.clock), totals }; this.emit('over', this.res); }
}
