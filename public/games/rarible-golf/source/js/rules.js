// The round: whose shot it is, what the lie does to it, penalties and drops, and the score. No drawing in here.
import { Ball, CLUBS, PUTTER, SURF, R, YD, flatShot, launchState, rng } from './physics.js';
import { Hole, HOLES } from './course.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, t) => a + (b - a) * t;
export const LABEL = (d, strokes) => strokes === 1 ? 'HOLE IN ONE' : d <= -3 ? 'ALBATROSS' : d === -2 ? 'EAGLE' : d === -1 ? 'BIRDIE' : d === 0 ? 'PAR' : d === 1 ? 'BOGEY' : d === 2 ? 'DOUBLE BOGEY' : d === 3 ? 'TRIPLE BOGEY' : `+${d}`;
export const toPar = (d) => d === 0 ? 'E' : d > 0 ? `+${d}` : `−${-d}`;
export const PICKUP = 5;                       // a hole is picked up at par + 5, so a bad hole never ruins the evening

/** Full, flat, windless carry of a club, and the ball speed that carries a share p of it. */
const _full = CLUBS.map((c) => c.v ? flatShot(c.v, c.deg, c.rpm).carry : 0), _tab = CLUBS.map(() => null);
export const fullCarry = (i) => _full[i];
export function speedFor(i, p) {
  const c = CLUBS[i]; if (!c.v) return 0;
  if (!_tab[i]) { const t = _tab[i] = []; for (let k = 0; k <= 24; k++) { const s = 0.1 + k * 0.045; t.push([flatShot(c.v * s, c.deg, c.rpm * Math.pow(s, 0.9)).carry / _full[i], s]); } }
  const t = _tab[i]; if (p <= t[0][0]) return c.v * t[0][1] * Math.sqrt(Math.max(p, 0.004) / t[0][0]);
  for (let k = 1; k < t.length; k++) if (p <= t[k][0]) return c.v * mix(t[k - 1][1], t[k][1], (p - t[k - 1][0]) / (t[k][0] - t[k - 1][0])); return c.v * t[t.length - 1][1];
}
/** Clubs that can be used from a lie. The driver only leaves the bag on the tee; from sand and thick grass the woods stay in it. */
export function usable(surfId) {
  return CLUBS.map((c, i) => i).filter((i) => { const c = CLUBS[i]; if (c.putter) return surfId === 6 || surfId === 5 || surfId === 1 || surfId === 2; if (c.teeOnly) return surfId === 0; if (c.wood) return surfId <= 2 || surfId === 5 || surfId === 3; if (c.hybrid) return surfId !== 7 && surfId !== 10; return true; });
}

/** What the ground under the ball does to a shot: shares of speed and spin that are kept, and how the slope bends it. */
export function readLie(hole, x, z, aim) {
  const S = hole.surf(x, z), s = [0, 0]; hole.slopeAt(x, z, s); const fx = Math.sin(aim), fz = -Math.cos(aim), rx = Math.cos(aim), rz = Math.sin(aim), n = hole.at(hole.bD, x, z);
  const up = S.id === 0 ? 0 : s[0] * fx + s[1] * fz, side = S.id === 0 ? 0 : s[0] * rx + s[1] * rz;
  let v = S.v.slice(); if (S.id === 7 && n > -1.2) v = [v[0] * 0.86, v[1] * 0.92];       // under the lip
  return { surf: S, up, side, upDeg: Math.atan(up) * 57.3, sideDeg: Math.atan(side) * 57.3, v, spin: S.spin, spread: S.spread };
}

/**
 * The strike. shot: { club, power 0..1.1, aim (radians, 0 = -z), shape -1 draw..1 fade, height -1..1, spin -1..1,
 * face -1..1 (how far off square the club met the ball), luck 0..1, luck2 0..1 }.
 */
export function strike(hole, ball, shot) {
  const c = CLUBS[shot.club], lie = readLie(hole, ball.x, ball.z, shot.aim), wedge = c.wedge ? 1 : 0;
  const keep = mix(lie.v[0], lie.v[1], shot.luck ?? 0.5) * (1 - 0.07 * Math.abs(shot.face || 0) ** 1.4), h = shot.height || 0, sp = shot.spin || 0, face = shot.face || 0;
  const v = speedFor(shot.club, clamp(shot.power, 0.01, 1.12)) * keep, r = Math.pow(v / c.v, 0.9);
  let deg = c.deg + h * (3.2 + c.deg * 0.16) + clamp(lie.upDeg, -18, 18) * 0.6 + (lie.surf.id === 7 ? 4 : 0) + wedge * (1 - shot.power) * 7;
  let rpm = c.rpm * r * lie.spin * (1 + 0.16 * h) * (1 + sp * (wedge ? 0.32 : 0.24));
  const curve = c.wood ? 1 : wedge ? 0.45 : 0.8, tee = shot.club === 0 ? 1.1 : 1;
  const shape = shot.shape || 0, wild = ((shot.luck2 ?? 0.5) - 0.5) * 2 * lie.spread;
  const tilt = clamp(shape * 13 * curve + face * 17 * curve * tee - clamp(lie.sideDeg, -14, 14) * 0.75 + wild * 2.2, -42, 42);
  const start = (-shape * 3.1 * curve + face * (wedge ? 4.2 : 3.4) - clamp(lie.sideDeg, -14, 14) * 0.12 + wild * 1.3) * Math.PI / 180;
  return launchState(ball.x, ball.y + (lie.surf.id === 0 ? (c.wood && shot.club === 0 ? 0.045 : 0.012) : 0.003), ball.z, v, clamp(deg, 3, 62), Math.min(rpm, 12500), shot.aim + start, tilt);
}
/** Putting: the pace that rolls a ball `d` metres on a flat green. */
export const puttSpeed = (hole, d) => Math.sqrt(2 * SURF.green.roll * hole.speedFactor(6) * d * 1.025);
export function puttStroke(hole, ball, shot) { const v = puttSpeed(hole, Math.max(0.05, shot.dist)); const rough = hole.surf(ball.x, ball.z).id === 6 ? 1 : 1.12; return { speed: Math.min(v * rough, 9), dir: shot.aim + (shot.face || 0) * 0.030 }; }

/** Where a shot would go with these settings. Used for the aim preview, the caddie and the Droid. */
export function preview(hole, from, shot, wind, path) {
  const b = new Ball(hole, from.x, from.z); if (shot.club === PUTTER) { const p = puttStroke(hole, b, shot); b.putt(p.speed, p.dir, shot.seed || 7); } else b.hit(strike(hole, b, shot), wind, shot.seed || 7);
  let k = 0; const dt = shot.club === PUTTER ? 1 / 120 : 1 / 60; while (b.mode !== 'rest' && b.mode !== 'done' && b.t < 30) { b.step(b.mode === 'air' ? dt : 1 / 120); if (path && k++ % (shot.club === PUTTER ? 6 : 4) === 0) path.push([b.x, b.y, b.z, b.mode]); if (path && path.stopAtLand && b.carry !== null && shot.club !== PUTTER) break; }
  if (path) path.push([b.x, b.y, b.z, b.mode]); return b;
}

/** A place to drop: the nearest playable spot to (x, z) that is not nearer the hole. */
export function findDrop(hole, x, z, maxR = 60) {
  const d0 = hole.toPin(x, z), ok = (px, pz) => { if (!hole.inside(px, pz) || hole.isOB(px, pz)) return false; const s = hole.surf(px, pz).id; if (s === 11 || s === 7 || s === 10 || s === 6 || s === 8 || s === 0) return false; if (hole.toPin(px, pz) < d0 - 1) return false; const n = [0, 0, 0]; hole.normal(px, pz, n); if (n[1] < 0.93) return false; const T = hole.treesNear(px, pz); return !(T && T.some((t) => Math.hypot(t.x - px, t.z - pz) < t.tr + 1.2)); };
  for (let r = 0; r <= maxR; r += 1.2) { let best = null, bd = 1e9; const n = Math.max(1, Math.round(r * 4)); for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (!ok(px, pz)) continue; const q = hole.at(hole.fD, px, pz); if (q < bd) { bd = q; best = [px, pz]; } } if (best) return { x: best[0], z: best[1] }; }
  return null;
}

/** Wind for a hole: metres per second, blowing towards (x, z). */
export function windFor(rand, strength = 1) { const a = rand() * Math.PI * 2, mph = (2 + rand() * rand() * 17) * strength; return { x: Math.sin(a) * mph * 0.447, z: -Math.cos(a) * mph * 0.447, mph: Math.round(mph), dir: a }; }

export class Round {
  /** opts: { mode: 'stroke'|'match'|'practice', holes: [indexes], seed, players: [{name, ai}], wind } */
  constructor(opts) {
    this.mode = opts.mode; this.list = opts.holes; this.rand = rng(opts.seed || 1); this.at = -1; this.windScale = opts.wind ?? 1; this.fast = opts.fast || 1;
    this.players = opts.players.map((p) => ({ ...p, card: [], strokes: 0, penalties: 0, ball: null, done: false, last: null }));
    this.match = 0; this.over = false; this.fairways = 0; this.gir = 0; this.putts = 0; this.longest = 0;
  }
  get left() { return this.list.length - this.at - 1; }
  nextHole(make) {
    this.at++; const idx = this.list[this.at], back = this.at >= 9 && this.list.length > 9; this.pinNo = Math.floor(this.rand() * 4);
    this.hole = make ? make(idx, { pin: this.pinNo, back, fast: this.fast }) : new Hole(idx, { pin: this.pinNo, back, fast: this.fast }); this.wind = windFor(this.rand, this.windScale);
    for (const p of this.players) { p.strokes = 0; p.penalties = 0; p.done = false; p.putts = 0; p.picked = false; p.ball = new Ball(this.hole, this.hole.tee.x, this.hole.tee.z); p.onTee = true; p.last = null; p.flat = null; }
    this.honour ??= 0; this.turn = this.players[this.honour] ? this.honour : 0; return this.hole;
  }
  get me() { return this.players[this.turn]; }
  /** Takes a stroke; the caller runs the ball and then calls settle(). */
  play(shot) {
    const p = this.me, b = p.ball, h = this.hole, s0 = h.surf(b.x, b.z); p.last = { x: b.x, z: b.z, tee: p.onTee, surf: s0.id }; p.strokes++; b.events.length = 0;
    if (shot.club === PUTTER) { const q = puttStroke(h, b, shot); if (s0.id === 6) { p.putts++; if (!p.ai) this.putts++; } b.putt(q.speed, q.dir, shot.seed || 1); }
    else b.hit(strike(h, b, shot), [this.wind.x, this.wind.z], shot.seed || 1);
    p.onTee = false; return b;
  }
  /** After the ball has stopped: what happened, and what the rules say about it. Returns { result, options }. */
  settle() {
    const p = this.me, b = p.ball, h = this.hole, ev = b.events, holed = ev.some((e) => e.type === 'cup');
    const out = { holed, result: 'rest', surf: null, dist: b.dist, toPin: h.toPin(b.x, b.z) };
    if (!p.ai && p.strokes === 1 && h.par > 3 && !holed && b.mode === 'rest') { const s = h.surf(b.x, b.z).id; if (s === 1 || s === 6) this.fairways++; this.longest = Math.max(this.longest, b.dist); }
    if (holed) { this.finish(p); out.result = 'holed'; }
    else if (ev.some((e) => e.type === 'water')) { p.strokes++; p.penalties++; out.result = 'water'; const c = b.crossed || b.lastDry, d = findDrop(h, c[0], c[1]) || { x: p.last.x, z: p.last.z }; out.drop = d; }
    else if (ev.some((e) => e.type === 'out') || h.isOB(b.x, b.z)) { p.strokes++; p.penalties++; out.result = 'ob'; b.place(p.last.x, p.last.z); p.onTee = p.last.tee; }
    else {
      const s = h.surf(b.x, b.z); out.surf = s; if (!p.ai && s.id === 6 && p.strokes <= h.par - 2 && !p.gir) { p.gir = true; this.gir++; }
      if (s.id === 8) { const d = findDrop(h, b.x, b.z, 12); if (d) { out.result = 'path'; out.drop = d; } }
      if (s.id === 10) { out.result = 'rock'; const d = findDrop(h, b.x, b.z); if (d) { p.strokes++; p.penalties++; out.drop = d; } else out.result = 'rest'; }
    }
    if (!holed && this.mode !== 'practice' && p.strokes >= h.par + PICKUP) { p.strokes = h.par + PICKUP; p.picked = true; this.finish(p); out.result = 'pickup'; }
    return out;
  }
  dropAt(d) { const p = this.me; p.ball.place(d.x, d.z); p.onTee = false; }
  rehit() { const p = this.me; p.ball.place(p.last.x, p.last.z); p.onTee = p.last.tee; }
  unplayable() { const p = this.me, b = p.ball, d = findDrop(this.hole, b.x, b.z, 40); if (!d) return null; p.strokes++; p.penalties++; b.place(d.x, d.z); if (this.mode !== 'practice' && p.strokes >= this.hole.par + PICKUP) { p.strokes = this.hole.par + PICKUP; p.picked = true; this.finish(p); return { pickup: true }; } return d; }
  finish(p) { p.done = true; p.gir = false; p.card[this.at] = p.strokes; }
  /** Whoever is farther from the hole plays. Returns false when the hole is over. */
  nextTurn() {
    const open = this.players.map((p, i) => i).filter((i) => !this.players[i].done); if (!open.length) return false;
    if (this.mode === 'match') { const other = this.players.length > 1 ? this.players : []; // a hole already lost is conceded
      if (open.length === 1 && other.length) { const o = this.players[open[0]], d = this.players[1 - open[0]]; if (d.done && o.strokes >= d.strokes) { o.strokes = Math.max(o.strokes + 1, d.strokes + 1); o.conceded = true; this.finish(o); return false; } } }
    let best = open[0], bd = -1; for (const i of open) { const p = this.players[i], q = p.onTee ? 1e6 - (i === this.honour ? 0 : 1) : this.hole.toPin(p.ball.x, p.ball.z); if (q > bd) { bd = q; best = i; } } this.turn = best; return true;
  }
  /** Closes the hole. In match play returns who won it: 1, -1 or 0. */
  endHole() {
    let won = 0; if (this.mode === 'match') { const [a, b] = this.players.map((p) => p.card[this.at]); won = a < b ? 1 : a > b ? -1 : 0; this.match += won; if (won) this.honour = won > 0 ? 0 : 1; for (const p of this.players) p.conceded = false; }
    if (this.left === 0 || (this.mode === 'match' && Math.abs(this.match) > this.left)) this.over = true; return won;
  }
  total(p = this.players[0]) { return p.card.reduce((s, v) => s + (v || 0), 0); }
  parSoFar() { let s = 0; for (let i = 0; i < this.players[0].card.length; i++) s += HOLES[this.list[i]].par; return s; }
  vsPar(p = this.players[0]) { let s = 0; for (let i = 0; i < p.card.length; i++) if (p.card[i]) s += p.card[i] - HOLES[this.list[i]].par; return s; }
  matchText() { const m = this.match, l = this.left; if (!m) return 'ALL SQUARE'; const up = `${Math.abs(m)} UP`; return this.over && l > 0 ? `${Math.abs(m)} & ${l}` : up + (Math.abs(m) === l && l ? ' · DORMIE' : ''); }
}

// ---- The caddie and the Droid ----
/** Strokes a good player still needs from here. */
export function expected(d, id) {
  if (id === 6) return d < 0.4 ? 1.0 : 1 + clamp(0.34 * Math.log(d / 0.4) , 0, 1.35) + Math.max(0, d - 12) * 0.018;
  const y = d / YD, base = y < 30 ? 2.12 + y * 0.012 : y < 100 ? 2.48 + (y - 30) * 0.0046 : y < 200 ? 2.8 + (y - 100) * 0.0042 : 3.22 + (y - 200) * 0.0068;
  return base + [0, 0, 0.08, 0.22, 0.45, -0.1, 0, 0.42, 0.1, 0.5, 1.5, 1.8][id];
}
export function rate(hole, b) {
  if (b.events.some((e) => e.type === 'cup')) return 0; if (b.events.some((e) => e.type === 'water')) { const c = b.crossed || b.lastDry; return 1.1 + expected(hole.toPin(c[0], c[1]), 3); }
  if (b.events.some((e) => e.type === 'out') || hole.isOB(b.x, b.z)) return 2 + expected(hole.toPin(b.x0, b.z0), 1); const s = hole.surf(b.x, b.z).id; return expected(hole.toPin(b.x, b.z), s === 10 ? 11 : s);
}
/** The club and line to start from: what the caddie hands the player. */
export function caddie(hole, ball, onTee) {
  const id = hole.surf(ball.x, ball.z).id, d = hole.toPin(ball.x, ball.z), dh = hole.h(hole.pin.x, hole.pin.z) - hole.h(ball.x, ball.z), aimPin = Math.atan2(hole.pin.x - ball.x, -(hole.pin.z - ball.z));
  if (id === 6 || (id === 5 && d < 18)) return { club: PUTTER, aim: aimPin, dist: Math.max(0.35, d + dh * 13 + 0.3), power: 1 };
  const lie = readLie(hole, ball.x, ball.z, aimPin), keep = (lie.v[0] + lie.v[1]) / 2, list = usable(id).filter((i) => i !== PUTTER), play = d + dh * 0.95;
  const reach = (i) => fullCarry(i) * (0.35 + 0.65 * keep); const roll = (i) => [26, 22, 18, 16, 13, 9, 6, 4, 3, 1, 0, 0, 0][i] || 0;
  let club = list[0]; for (const i of list) if (reach(i) + roll(i) * 0.7 >= play) club = i; if (onTee && hole.par > 3 && hole.n !== 5) club = 0;
  if (hole.n === 5 && onTee) club = 0;
  const full = reach(club) + roll(club) * 0.7; if (play <= full + 4 && !(onTee && hole.par > 3)) return { club, aim: aimPin, power: clamp((play - roll(club) * 0.7) / reach(club), 0.12, 1) };
  const s = hole.along(ball.x, ball.z), t = hole.lineAt(s + Math.min(full, 260)); return { club, aim: Math.atan2(t[0] - ball.x, -(t[1] - ball.z)), power: 1 };
}
/** The Droid thinks: tries clubs, lines and strengths, judges where they end up, and picks the safest good one. */
export function* think(hole, ball, wind, level, rand, onTee) {
  const start = caddie(hole, ball, onTee), W2 = [wind.x, wind.z];
  if (start.club === PUTTER) {
    const d = hole.toPin(ball.x, ball.z); let best = null, bs = 1e9, aim0 = start.aim, dist0 = start.dist;
    for (let pass = 0; pass < 3; pass++) { const sa = [0.16, 0.05, 0.016][pass], sd = [0.22, 0.09, 0.035][pass], a0 = best ? best.aim : aim0, p0 = best ? best.dist : dist0; for (let i = -3; i <= 3; i++) { for (let j = -2; j <= 2; j++) { const s = { club: PUTTER, aim: a0 + i * sa / Math.max(1, d / 5), dist: Math.max(0.3, p0 * (1 + j * sd)) }, b = preview(hole, ball, s, W2), m = b.events.some((e) => e.type === 'cup') ? -1 + Math.abs(j) * 0.01 : hole.toPin(b.x, b.z) + (hole.surf(b.x, b.z).id !== 6 ? 2 : 0); if (m < bs) { bs = m; best = s; } } yield; } }
    const e = [0.055, 0.03, 0.014][level]; best.aim += (rand() + rand() - 1) * e * 0.55; best.dist *= 1 + (rand() + rand() - 1) * e * 3.4; best.dist = Math.max(best.dist, d < 0.6 ? d + 0.5 : 0); return best;
  }
  const id = hole.surf(ball.x, ball.z).id, clubs = usable(id).filter((i) => i !== PUTTER), k0 = Math.max(0, clubs.indexOf(start.club)); let best = null, bs = 1e9; const err = [1.0, 0.62, 0.34][level];
  const spread = [0, err * 0.55, -err * 0.55];
  for (const ci of new Set([k0, k0 - 1, k0 + 1, k0 + 2])) { const club = clubs[ci]; if (club === undefined) continue;
    for (const da of [0, 0.05, -0.05, 0.1, -0.1, 0.17, -0.17]) for (const pw of start.power < 0.97 || club !== start.club ? [1, 0.93, 0.86, 0.76] : [1, 0.9]) {
      const power = club === start.club ? clamp(start.power * (pw + 0.04), 0.1, 1) : clamp(pw * Math.min(1, start.power * fullCarry(start.club) / fullCarry(club) + 0.05), 0.1, 1); let s = 0;
      for (const f of spread) s += rate(hole, preview(hole, ball, { club, power, aim: start.aim + da, face: f, luck: 0.5 }, W2)) * (f ? 0.27 : 0.46); if (s < bs) { bs = s; best = { club, power, aim: start.aim + da }; } yield;
    } }
  // sharpen the pick
  for (const [sa, sp] of [[0.02, 0.05], [0.008, 0.02]]) for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const q = { club: best.club, power: clamp(best.power + j * sp, 0.08, 1), aim: best.aim + i * sa }; const s = rate(hole, preview(hole, ball, { ...q, face: 0, luck: 0.5 }, W2)) * 0.46 + rate(hole, preview(hole, ball, { ...q, face: spread[1], luck: 0.5 }, W2)) * 0.27 + rate(hole, preview(hole, ball, { ...q, face: spread[2], luck: 0.5 }, W2)) * 0.27; if (s < bs) { bs = s; best = q; } yield; }
  const g = () => rand() + rand() - 1; best.face = g() * err; best.power = clamp(best.power * (1 + g() * [0.09, 0.055, 0.028][level]), 0.05, 1.03); best.luck = rand(); best.luck2 = rand(); return best;
}
