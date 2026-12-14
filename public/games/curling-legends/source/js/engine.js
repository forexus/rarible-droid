// Curling Legends: the ice, the stones and the rules. No drawing and no sound in here.
//
// The sheet: x runs across the ice, y runs down it. The button (centre of the house) is at 0, 0.
// A stone is delivered from the hack end (negative y), let go at the near hog line and must come to
// rest past the far hog line, inside the side lines and not past the back line. Distances are metres.
// The sheet is a little shorter between the hog lines than a real one so a draw takes about ten
// seconds; the house, the lines round it and the stones are real size.
export const R = 0.145;                 // stone radius
export const SIDE = 2.375;              // side line (half the sheet's width)
export const TEE = 0, BACK = 1.829, HOG = -6.4, NEAR_HOG = -20.4, START = -25.2;
export const HOUSE = 1.829;             // the 12-foot ring
export const RINGS = [0.152, 0.61, 1.219, 1.829];   // button, 4-foot, 8-foot, 12-foot
export const POWERS = ['thunder', 'ghost', 'magnet'];
export const POWER_NAMES = { thunder: 'THUNDER STONE', ghost: 'GHOST STONE', magnet: 'MAGNET STONE' };
export const LEVELS = ['ROOKIE', 'PRO', 'LEGEND'];
export const MODES = { arcade: { ends: 4, stones: 5, powers: true, name: 'ARCADE' }, pro: { ends: 8, stones: 8, powers: false, name: 'PRO RULES' } };
export const V_MIN = 3.2, V_MAX = 7.6;  // release speeds a player can throw

const H = 1 / 120;                      // one physics step
const A0 = 0.4;                         // how fast the ice slows a stone (m/s²)
const SWEEP_F = 0.85, SWEEP_C = 0.45;   // sweeping: less friction, less curl
const CURL_K = 0.125, CURL_V = 2.1;       // curl grows as the stone slows
const REST = 0.9;                       // bounce between stones
export const STAMINA = 4.5;             // seconds of hard sweeping a team has for one stone
const dist = (s) => Math.hypot(s.x, s.y - TEE);
export const fromButton = dist;
export const inHouse = (s) => s.in && dist(s) <= HOUSE + R;
// the free guard zone: between the far hog line and the tee line, not touching the house
export const inFGZ = (s) => s.in && s.y < TEE && dist(s) > HOUSE + R;

export function mulberry(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* One physics step for every stone of a world: { stones, cur (the stone being delivered), sweep, stamina, ev }.
   The live match and every look-ahead (aim preview, the Droid's planning) run this same code, so a
   planned shot plays out exactly as planned. Returns true while anything moves. */
function advance(w) {
  const S = w.stones, ev = w.ev; let moving = false;
  for (const s of S) {
    if (!s.in) continue;
    const v = Math.hypot(s.vx, s.vy);
    if (v === 0) continue;
    moving = true;
    if (s.held) {                                     // still in the thrower's hand: sliding out of the hack
      s.x += s.vx * H; s.y += s.vy * H; s.a += s.w * H;
      if (s.y >= NEAR_HOG) { s.held = false; if (ev) ev.push({ type: 'release', id: s.id }); }
      continue;
    }
    const swept = s === w.cur && w.sweep && w.stamina > 0 && s.y < TEE;
    if (swept) w.stamina -= H;
    s.swept = swept;
    const nv = v - A0 * (swept ? SWEEP_F : 1) * H;
    if (nv <= 0.012) { s.vx = s.vy = 0; s.w = 0; continue; }
    // curl: the path bends towards the side the handle turns, more as the stone slows
    const th = s.turn * CURL_K / (1 + (v / CURL_V) ** 2) * (swept ? SWEEP_C : 1) / Math.max(v, 0.4) * H;
    const c = Math.cos(th), sn = Math.sin(th);
    let vx = (s.vx * c + s.vy * sn) * nv / v, vy = (-s.vx * sn + s.vy * c) * nv / v;
    if (s.power === 'magnet') {                       // pulled gently to the button once inside the rings
      const d = dist(s);
      if (d < HOUSE && d > 0.04) { vx -= s.x / d * 0.42 * H; vy -= (s.y - TEE) / d * 0.42 * H; vx *= 1 - 0.5 * H; vy *= 1 - 0.5 * H; }
    }
    s.vx = vx; s.vy = vy; s.x += vx * H; s.y += vy * H; s.a += s.w * H;
  }
  if (!moving) return false;
  // stone against stone
  for (let i = 0; i < S.length; i++) {
    const a = S[i]; if (!a.in) continue;
    for (let j = i + 1; j < S.length; j++) {
      const b = S[j]; if (!b.in) continue;
      if (a.vx === 0 && a.vy === 0 && b.vx === 0 && b.vy === 0) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
      if (d2 >= 4 * R * R || d2 === 0) continue;
      if (a.held || b.held) continue;
      // a ghost stone slides through anything that is not in the house
      if ((a.power === 'ghost' && dist(b) > HOUSE + R) || (b.power === 'ghost' && dist(a) > HOUSE + R)) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, ma = a.power === 'thunder' ? 2.4 : 1, mb = b.power === 'thunder' ? 2.4 : 1;
      const over = 2 * R - d; a.x -= nx * over * mb / (ma + mb); a.y -= ny * over * mb / (ma + mb); b.x += nx * over * ma / (ma + mb); b.y += ny * over * ma / (ma + mb);
      const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (vn <= 0) continue;
      const J = (1 + REST) * vn / (1 / ma + 1 / mb);
      a.vx -= J / ma * nx; a.vy -= J / ma * ny; b.vx += J / mb * nx; b.vy += J / mb * ny;
      a.touched = b.touched = true;
      if (a !== w.cur) a.turn = 0; if (b !== w.cur) b.turn = 0;      // a struck stone runs straight
      if (ev) ev.push({ type: 'hit', x: a.x + nx * R, y: a.y + ny * R, speed: vn, a: a.id, b: b.id, thunder: a.power === 'thunder' || b.power === 'thunder' });
    }
  }
  // off the sheet: touching a side line, or all the way past the back line
  for (const s of S) {
    if (!s.in || s.held) continue;
    if (Math.abs(s.x) > SIDE - R || s.y - R > BACK) { s.in = false; if (ev) ev.push({ type: 'out', id: s.id, team: s.team, x: s.x, y: s.y, vx: s.vx, vy: s.vy }); s.vx = s.vy = 0; }
  }
  return true;
}

const copyStone = (s) => ({ ...s });
function newStone(id, team, shot) {
  const len = Math.hypot(shot.aimX, TEE - START), ux = shot.aimX / len, uy = (TEE - START) / len;
  return { id, team, x: 0, y: START, vx: ux * shot.v0, vy: uy * shot.v0, a: 0, w: -shot.turn * 1.7, turn: shot.turn, in: true, held: true, touched: false, swept: false, power: shot.power || '' };
}
// which stones count right now: the team with the stone nearest the button, one point for each of
// its stones nearer than the other team's best
export function counting(stones) {
  const list = stones.filter(inHouse).sort((a, b) => dist(a) - dist(b));
  if (!list.length) return { team: -1, points: 0, list: [] };
  const team = list[0].team; let n = 0; while (n < list.length && list[n].team === team) n++;
  return { team, points: n, list: list.slice(0, n) };
}

/* Plays a shot out on a copy of the sheet and says how it ends. sweep: null, or [fromY, toY] (the
   sweepers work while the stone is between those lines and they have breath left). */
export function simulate(stones, shot, opt = {}) {
  const S = stones.map(copyStone), cur = newStone(-1, shot.team, shot); S.push(cur);
  const w = { stones: S, cur, sweep: false, stamina: STAMINA, ev: null }, path = opt.path ? [] : null, sw = shot.sweep || null;
  let hitAt = null, n = 0;
  const before = cur.touched;
  for (; n < 4200; n++) {
    w.sweep = !!sw && cur.y >= sw[0] && cur.y <= sw[1];
    if (!advance(w)) break;
    if (path && n % 6 === 0 && cur.in) path.push(cur.x, cur.y);
    if (!hitAt && cur.touched !== before) hitAt = { x: cur.x, y: cur.y };
    if (opt.untilY != null && cur.y >= opt.untilY) break;
  }
  if (path && cur.in) path.push(cur.x, cur.y);
  return { stones: S, cur, path, hitAt, time: n * H };
}
/* Finds the line and weight that take a stone, alone on the ice, to a point: stopping there
   (speedAt 0) or passing through it at speedAt m/s. */
export function solve(target, { speedAt = 0, turn = 1, power = '', sweep = null } = {}) {
  const ratio = (target.y - START) / (TEE - START), D = Math.hypot(target.x, target.y - NEAR_HOG);
  let aimX = target.x / ratio, v0 = Math.sqrt(speedAt * speedAt + 2 * A0 * D);
  for (let i = 0; i < 6; i++) {
    const r = simulate([], { team: 0, aimX, v0, turn, power, sweep }, speedAt > 0 ? { untilY: target.y } : {});
    aimX -= (r.cur.x - target.x) / ratio;
    if (!(speedAt > 0)) v0 = Math.sqrt(Math.max(4, v0 * v0 - 2 * A0 * (r.cur.y - target.y)));
  }
  return { aimX: Math.max(-2.6, Math.min(2.6, aimX)), v0: Math.max(V_MIN, Math.min(V_MAX, v0)) };
}

export class Match {
  constructor({ mode = 'arcade', level = 1, seed = Date.now() % 2147483647, hammer = null, humans = [true, false] } = {}) {
    const m = MODES[mode] || MODES.arcade;
    this.mode = mode; this.ends = m.ends; this.perEnd = m.stones; this.powers = m.powers; this.level = level; this.humans = humans;
    this.rand = mulberry(seed); this.events = []; this.acc = 0; this.wait = 0; this.fast = false;
    this.score = [[], []]; this.total = [0, 0]; this.arcade = [0, 0]; this.meter = [0, 0];
    this.end = 0; this.extra = 0; this.hammer = hammer == null ? (this.rand() < 0.5 ? 0 : 1) : hammer;
    this.stones = []; this.cur = null; this.phase = 'idle'; this.winner = -1; this.sweep = false; this.stamina = STAMINA; this.nextId = 1;
    this.stats = { takeouts: 0, button: 0, perfect: 0, steals: 0, bigEnd: 0 };
  }
  start() { this.newEnd(); }
  newEnd() {
    this.end++; this.stones = []; this.thrown = [0, 0]; this.cur = null;
    this.turn = 1 - this.hammer;                        // the team without the hammer throws first
    this.phase = 'plan'; this.events.push({ type: 'newend', end: this.end, hammer: this.hammer, extra: this.end > this.ends }); this.events.push({ type: 'turn', team: this.turn });
  }
  get stoneNo() { return this.thrown[0] + this.thrown[1]; }           // stones thrown so far this end
  get left() { return [this.perEnd - this.thrown[0], this.perEnd - this.thrown[1]]; }
  get lastStone() { return this.stoneNo === this.perEnd * 2 - 1; }
  canPower(team) { return this.powers && this.meter[team] >= 100; }
  /* shot: { aimX, v0, turn, power?, sweep? (for a Droid: its sweeping plan), perfect? } */
  throw(shot) {
    if (this.phase !== 'plan') return false;
    const team = this.turn, power = shot.power && this.canPower(team) ? shot.power : '';
    if (power) this.meter[team] = 0;
    this.snap = this.stones.map((s) => ({ s, x: s.x, y: s.y, a: s.a, in: s.in, fgz: inFGZ(s) }));
    this.before = counting(this.stones);
    const st = newStone(this.nextId++, team, { ...shot, power, v0: Math.max(V_MIN * 0.9, Math.min(V_MAX * 1.05, shot.v0)) });
    this.stones.push(st); this.cur = st; this.shot = { ...shot, power, team }; this.thrown[team]++;
    this.stamina = STAMINA; this.sweep = false; this.phase = 'travel';
    this.events.push({ type: 'throw', team, id: st.id, power, v0: shot.v0 });
    return true;
  }
  update(dt) {
    if (this.phase === 'travel') {
      this.acc += Math.min(dt, 0.1);
      const w = this, plan = this.shot.sweep;
      while (this.acc >= H && this.phase === 'travel') {
        this.acc -= H;
        const c = this.cur;
        const sweeping = this.humans[c.team] ? this.sweep : !!plan && c.y >= plan[0] && c.y <= plan[1];
        const world = { stones: this.stones, cur: c, sweep: sweeping && !c.held, stamina: this.stamina, ev: this.events };
        const moving = advance(world); this.stamina = world.stamina; this.sweeping = world.sweep && this.stamina > 0 && c.in && c.y < TEE && (c.vx !== 0 || c.vy !== 0);
        if (!moving) this.settle();
      }
    } else if (this.wait > 0) {
      this.wait -= dt;
      if (this.wait <= 0) { this.wait = 0; this.after(); }
    }
  }
  pause(seconds, then) { this.then = then; this.wait = this.fast ? 1e-6 : seconds; }
  after() { const f = this.then; this.then = null; if (f) f(); }
  /* Everything has stopped: apply the rules to the stone just thrown, score the shot, move on. */
  settle() {
    const c = this.cur, team = c.team, other = 1 - team, labels = []; let pts = 0, foul = '';
    this.sweeping = false;
    if (c.in && !c.touched && c.y - R <= HOG) { c.in = false; foul = 'hog'; this.events.push({ type: 'removed', id: c.id, why: 'hog' }); }
    // five-rock rule: during the first five stones of an end, a guard in the free guard zone may not be knocked out of play
    if (!foul && this.stoneNo <= 5 && this.snap.some((p) => p.fgz && p.s.team === other && !p.s.in)) {
      foul = 'fgz';
      for (const p of this.snap) { p.s.x = p.x; p.s.y = p.y; p.s.a = p.a; p.s.in = p.in; p.s.vx = p.s.vy = 0; }
      if (c.in) c.in = false;
      this.events.push({ type: 'restored' }); this.events.push({ type: 'removed', id: c.id, why: 'fgz' });
    }
    if (!foul) {
      const out = this.snap.filter((p) => p.in && !p.s.in), took = out.filter((p) => p.s.team === other).length, lost = out.length - took;
      if (took) { pts += 250 * took + (took > 1 ? 300 : 0); labels.push(took > 2 ? 'TRIPLE TAKEOUT' : took > 1 ? 'DOUBLE TAKEOUT' : 'TAKEOUT'); if (this.humans[team]) this.stats.takeouts += took; }
      pts -= 100 * lost;
      if (c.in) {
        const d = dist(c);
        if (d < RINGS[0]) { pts += 500; labels.push('ON THE BUTTON'); if (this.humans[team]) this.stats.button++; }
        else if (d < RINGS[1]) { pts += 300; labels.push('FOUR-FOOT'); }
        else if (d < RINGS[2]) { pts += 200; labels.push('EIGHT-FOOT'); }
        else if (d <= HOUSE + R) { pts += 100; labels.push('IN THE HOUSE'); }
        else if (inFGZ(c) && Math.abs(c.x) < 1) { pts += 80; labels.push('GUARD'); }
        if (d <= HOUSE + R && this.stones.some((s) => s !== c && s.in && Math.hypot(s.x - c.x, s.y - c.y) < 2 * R + 0.05)) { pts += 120; labels.push('FREEZE'); }
      }
      const now = counting(this.stones);
      if (now.team === team && this.before.team !== team) { pts += 150; labels.push('SHOT ROCK'); }
      if (this.shot.perfect) { pts += 100; labels.push('PERFECT RELEASE'); if (this.humans[team]) this.stats.perfect++; }
      pts = Math.max(0, pts);
    }
    this.gain(team, pts);
    this.events.push({ type: 'shot', team, points: pts, labels, foul, id: c.id });
    this.phase = 'between';
    this.pause(foul ? 2.2 : 1.5, () => { if (this.stoneNo >= this.perEnd * 2) this.scoreEnd(); else { this.turn = other; this.phase = 'plan'; this.events.push({ type: 'turn', team: this.turn }); } });
  }
  gain(team, pts) { this.arcade[team] += pts; if (this.powers) this.meter[team] = Math.min(100, this.meter[team] + pts / 11); }
  scoreEnd() {
    const c = counting(this.stones), had = this.hammer;
    for (const t of [0, 1]) this.score[t].push(c.team === t ? c.points : 0);
    let bonus = 0, steal = false;
    if (c.team >= 0) {
      this.total[c.team] += c.points; steal = c.team !== had; bonus = 400 * c.points + (steal ? 300 : 0); this.gain(c.team, bonus);
      if (this.humans[c.team]) { if (steal) this.stats.steals++; this.stats.bigEnd = Math.max(this.stats.bigEnd, c.points); }
      this.hammer = 1 - c.team;                       // scoring hands the hammer over; a blank end keeps it
    }
    this.phase = 'endscore';
    this.events.push({ type: 'end', end: this.end, team: c.team, points: c.points, steal, blank: c.team < 0, bonus, list: c.list.map((s) => s.id) });
    this.pause(4.6, () => {
      const done = this.end >= this.ends;
      if (done && this.total[0] !== this.total[1]) return this.finish(this.total[0] > this.total[1] ? 0 : 1);
      if (done && this.end >= this.ends + 3) return this.finish(-1);          // three extra ends and still level: a draw
      this.newEnd();
    });
  }
  finish(winner) {
    this.winner = winner; this.phase = 'over';
    if (winner >= 0) { const bonus = 1500 + 150 * Math.abs(this.total[0] - this.total[1]); this.arcade[winner] += bonus; }
    this.events.push({ type: 'over', winner, total: this.total.slice(), arcade: this.arcade.slice() });
  }
}

/* ---------- the Droid skip ---------- */
// How good a sheet looks to a team. Near the end of an end only the count matters; before that,
// stones in the rings and guards in front are worth something too.
function value(stones, team, last) {
  const c = counting(stones); let v = c.team === team ? 10 * c.points : c.team >= 0 ? -10 * c.points : 0;
  if (last) return v;
  for (const s of stones) {
    if (!s.in) continue; const d = dist(s), sign = s.team === team ? 1 : -1;
    if (d <= HOUSE + R) v += sign * (1.2 + 1.6 * (1 - d / HOUSE));
    else if (s.y < TEE && Math.abs(s.x) < 1.2) v += sign * 0.5;
  }
  if (c.team === team) { const top = c.list[0]; if (stones.some((g) => g.in && g !== top && g.y < top.y - 0.6 && Math.abs(g.x - top.x) < 0.32)) v += 2; }
  return v;
}
/* Picks a shot for the team to throw: tries draws, guards, come-arounds, freezes and takeouts with
   both turns, plays each out, and keeps the best. level 0 Rookie, 1 Pro, 2 Legend: how well it
   chooses and how straight it throws. noise false gives the shot exactly as planned. */
export function planShot(m, team = m.turn, level = m.level, noise = true) {
  const S = m.stones, other = 1 - team, last = m.lastStone, cands = [], LATE = [HOG - 3, TEE];
  const draw = (x, y, tag) => cands.push({ x, y, speedAt: 0, tag, sweep: LATE });
  for (const [x, y] of [[0, 0], [0.32, -0.3], [-0.32, -0.3], [0.75, 0.15], [-0.75, 0.15], [0, -0.95], [0.95, -0.6], [-0.95, -0.6], [0, 0.55], [1.2, 0.3], [-1.2, 0.3]]) draw(x, y, 'draw');
  if (m.stoneNo < m.perEnd * 2 - 3) for (const [x, y] of [[0, -3.1], [0.9, -3.5], [-0.9, -3.5], [0, -4.3]]) draw(x, y, 'guard');
  for (const s of S) {
    if (!s.in) continue;
    if (s.y < -HOUSE - 0.3 && Math.abs(s.x) < 1.6) draw(s.x, -0.45, 'come-around');
    if (inHouse(s) && s.y > -HOUSE + 0.5) draw(s.x, s.y - 2 * R - 0.015, 'freeze');
    if (s.team === other) for (const k of [-0.85, 0, 0.85]) for (const sp of [1.7, 3.1]) cands.push({ x: s.x + k * R, y: s.y, speedAt: sp, tag: 'takeout' });
  }
  const powers = m.canPower(team) ? ['', ...POWERS] : [''];
  let best = [];
  for (const c of cands) for (const turn of [1, -1]) for (const power of powers) {
    if (power === 'thunder' && c.tag !== 'takeout') continue;
    if (power === 'magnet' && c.tag !== 'draw') continue;
    if (power === 'ghost' && (c.tag === 'guard' || c.tag === 'freeze')) continue;
    const sweep = c.sweep || null, sol = solve(c, { speedAt: c.speedAt, turn, power, sweep });
    const shot = { team, aimX: sol.aimX, v0: sol.v0, turn, power, sweep };
    const r = simulate(S, shot);
    let v = value(r.stones.filter((s) => s !== r.cur || true), team, last);
    if (r.cur.in && !r.cur.touched && r.cur.y - R <= HOG) v -= 4;                                        // would be hogged
    if (m.stoneNo < 5 && S.some((s, i) => s.team === other && inFGZ(s) && !r.stones[i].in)) v -= 30;       // five-rock rule
    if (power) v -= 1.2;                                                                                  // a power is worth keeping for a good moment
    best.push({ v, shot, tag: c.tag });
  }
  best.sort((a, b) => b.v - a.v);
  const pick = best[level >= 2 ? 0 : Math.floor(m.rand() * Math.min(best.length, level === 1 ? 2 : 6))] || best[0];
  const shot = { ...pick.shot, tag: pick.tag };
  if (noise) {
    const g = () => (m.rand() + m.rand() + m.rand() - 1.5) / 0.5, sv = [0.17, 0.075, 0.028][level] ?? 0.075, sx = [0.17, 0.075, 0.03][level] ?? 0.075;
    shot.v0 += g() * sv; shot.aimX += g() * sx;
  }
  return shot;
}
