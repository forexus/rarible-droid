// R-Ari rules: a chain of balls rolls along a track toward the core. Shoot balls into the chain,
// join three or more of one colour and they shatter. Empty the track before the chain reaches the
// core or the clock runs out. Every sixth stage is a boss fight. No drawing and no clocks in here.

export const FIELD = { left: -6.5, right: 6.5, bottom: -1, top: 18 };
export const SHOT_SPEED = 26;        // ball widths a second
export const PULL = 15;              // how fast a front part rolls back to a matching colour
export const POWERS = ['bomb', 'slow', 'reverse'];
export const ZONES = ['NEON FOUNDRY', 'CRYSTAL VAULT', 'SOLAR FORGE', 'CRYO LAB', 'VOID CORE'];
export const BOSSES = [
  { kind: 'sentry', name: 'THE SENTRY', hp: 8, note: 'Break a gap in the chain and shoot through it. It sends the chain surging.' },
  { kind: 'shield', name: 'SHIELD DRONE', hp: 10, note: 'Its shield turns. Hit it where the shield is not.' },
  { kind: 'titan', name: 'FORGE TITAN', hp: 11, note: 'It paces the wall and turns your balls to stone.' },
  { kind: 'warden', name: 'CRYO WARDEN', hp: 12, note: 'It jumps between three posts and freezes your cannon.' },
  { kind: 'void', name: 'THE VOID CORE', hp: 14, note: 'Shield, surge, stone and frost. Everything at once.' },
];
const NAMES = [
  ['FIRST COIL', 'LONG WAY ROUND', 'SLIDE RULE', 'THE LOOP', 'BACKSPIN'],
  ['PRISM RUN', 'GLASS SPIRAL', 'VAULT RAIL', 'MIRROR RING', 'REFRACTION'],
  ['EMBER TRAIL', 'FURNACE COIL', 'HOT RAIL', 'SOLAR RING', 'FLASHPOINT'],
  ['COLD SNAP', 'ICE COIL', 'FROST RAIL', 'HALO', 'WHITEOUT'],
  ['DARK MATTER', 'EVENT COIL', 'NULL RAIL', 'GRAVITY RING', 'LAST LIGHT'],
];
const SHAPES = ['serpentine', 'spiral', 'slide', 'ring', 'spiral'];

/* Thirty stages: five zones of five rounds and a boss. Every stage has less time than the one
   before; rounds get more balls, more colours and a faster chain. */
export const LEVELS = [];
for (let i = 0; i < 30; i++) {
  const zone = Math.floor(i / 6), slot = i % 6, boss = slot === 5, round = zone * 5 + Math.min(slot, 4);   // 0..24
  LEVELS.push({
    index: i, zone, slot, boss: boss ? BOSSES[zone] : null,
    name: boss ? BOSSES[zone].name : NAMES[zone][slot],
    shape: boss ? 'boss' : SHAPES[slot], mirror: !boss && (zone + (slot === 4 ? 1 : 0)) % 2 === 1,
    colors: boss ? [3, 4, 4, 5, 5][zone] : round < 3 ? 3 : round < 10 ? 4 : round < 18 ? 5 : 6,
    total: boss ? Infinity : 30 + round * 2,
    speed: boss ? 0.8 + zone * 0.07 : 1.0 + round * 0.028,
    cluster: Math.max(0.3, 0.5 - round * 0.008),
    time: 160 - i * 3,                                   // 160 seconds in stage 1 down to 73 in stage 30
  });
}

export function seeded(seed) {
  let s = seed >>> 0;
  return () => { s += 0x6D2B79F5; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ---------- tracks ---------- */
function corners(shape) {
  if (shape === 'serpentine') return { shooter: [0, 1.3], pts: [[-9, 16.5], [5.2, 16.5], [5.2, 13.6], [-5.2, 13.6], [-5.2, 10.7], [5.2, 10.7], [5.2, 7.8], [-5.2, 7.8], [-5.2, 5], [0.5, 5]] };
  if (shape === 'slide') return { shooter: [0, 0.6], slide: true, pts: [[-9, 16.6], [5.3, 16.6], [5.3, 13.4], [-5.3, 13.4], [-5.3, 10.2], [5.3, 10.2], [5.3, 7], [0, 7]] };
  if (shape === 'spiral') return { shooter: [0, 8.2], pts: [[-9, 16.8], [5.5, 16.8], [5.5, 0], [-5.5, 0], [-5.5, 14.2], [3.1, 14.2], [3.1, 2.6], [-3.1, 2.6], [-3.1, 11.8], [0.4, 11.8]] };
  if (shape === 'boss') return { shooter: [0, 1.6], pts: [[-9, 10.4], [5.2, 10.4], [5.2, 7.4], [-5.2, 7.4], [-5.2, 4.6], [1.5, 4.6]] };
  const pts = [];   // ring: an oval that winds inward around the cannon
  for (let k = 0; k <= 64; k++) { const t = k / 64 * Math.PI * 2 * 1.7, a = Math.PI * 0.75 - t, f = t / (Math.PI * 2); pts.push([Math.cos(a) * (5.6 - 1.25 * f), 8.4 + Math.sin(a) * (8.2 - 1.75 * f)]); }
  pts.unshift([-9, 15.6]);
  return { shooter: [0, 8.4], pts, smooth: true };
}
/* A track as points 0.1 apart. Square corners are rounded so the chain turns smoothly. */
export function buildPath(shape, mirror) {
  const def = corners(shape); let raw = def.pts;
  if (!def.smooth) {
    const out = [raw[0]], rad = 1.15;
    for (let i = 1; i < raw.length - 1; i++) {
      const p = raw[i], a = raw[i - 1], b = raw[i + 1], da = Math.hypot(a[0] - p[0], a[1] - p[1]), db = Math.hypot(b[0] - p[0], b[1] - p[1]), r = Math.min(rad, da / 2, db / 2);
      const pa = [p[0] + (a[0] - p[0]) / da * r, p[1] + (a[1] - p[1]) / da * r], pb = [p[0] + (b[0] - p[0]) / db * r, p[1] + (b[1] - p[1]) / db * r];
      for (let k = 0; k <= 6; k++) { const t = k / 6, u = 1 - t; out.push([u * u * pa[0] + 2 * u * t * p[0] + t * t * pb[0], u * u * pa[1] + 2 * u * t * p[1] + t * t * pb[1]]); }
    }
    out.push(raw[raw.length - 1]); raw = out;
  }
  if (mirror) raw = raw.map(([x, y]) => [-x, y]);
  // walk the line and drop a point every 0.1; the part before x = ±7.2 (outside the frame) counts as negative
  const pts = []; let carry = 0;
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1], b = raw[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let d = carry;
    for (; d < len; d += 0.1) pts.push([a[0] + (b[0] - a[0]) * d / len, a[1] + (b[1] - a[1]) * d / len]);
    carry = d - len;
  }
  let start = pts.findIndex((p) => Math.abs(p[0]) < 6.9); if (start < 0) start = 0;
  const at = (s) => { const f = Math.max(0, Math.min(pts.length - 1.001, start + s * 10)), i = Math.floor(f), t = f - i; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]; };
  const shooter = mirror ? [-def.shooter[0], def.shooter[1]] : def.shooter;
  return { pts: pts.slice(start), len: (pts.length - 1 - start) / 10, at, lead: start / 10, shooter, slide: !!def.slide };
}

export class Game {
  constructor(options = {}) {
    this.level = Math.max(0, Math.min(LEVELS.length - 1, options.level | 0));
    this.cfg = LEVELS[this.level];
    this.random = seeded(options.seed == null ? Date.now() : options.seed);
    this.score = options.score || 0;
    this.path = buildPath(this.cfg.shape, this.cfg.mirror);
    this.shooter = { x: this.path.shooter[0], y: this.path.shooter[1], slide: this.path.slide };
    const fit = this.cfg.boss ? 1 : Math.max(0.7, Math.min(1, this.path.len / 85));   // short tracks get a slower, shorter chain, so every shape is fair
    this.speed = this.cfg.speed * fit; this.total = this.cfg.boss ? Infinity : Math.round(this.cfg.total * fit);
    this.balls = [];          // the chain, front (nearest the core) first: { id, s, color, kind, until }
    this.nextId = 1; this.spawned = 0; this.popped = 0;
    this.time = this.cfg.time; this.status = 'ready'; this.reason = ''; this.events = [];
    this.shot = null; this.streak = 0; this.chain = 0; this.rush = true; this.warned = false;
    this.slowT = 0; this.reverseT = 0; this.surgeT = 0; this.freezeT = 0; this.powerIn = 7;
    this.boss = this.cfg.boss ? { ...this.cfg.boss, max: this.cfg.boss.hp, x: 0, y: 14.6, r: 1.55, t: 0, attackIn: 7, shield: 0, post: 1, moveIn: 6, charge: 0, berserk: false, turn: 0 } : null;
    this.current = this.pick(); this.next = this.pick();
    this.feed();
  }
  colorsLeft() { const set = new Set(); for (const b of this.balls) if (b.color >= 0) set.add(b.color); return [...set]; }
  pick() {
    const left = this.spawned >= this.total ? this.colorsLeft() : [];
    return left.length ? left[Math.floor(this.random() * left.length)] : Math.floor(this.random() * this.cfg.colors);
  }
  /* Keep the tunnel stocked: there is always a ball waiting just before the track. */
  feed() {
    while (this.spawned < this.total) {
      const tail = this.balls[this.balls.length - 1];
      if (tail && tail.s < -0.999) break;
      const color = tail && tail.color >= 0 && this.random() < this.cfg.cluster ? tail.color : Math.floor(this.random() * this.cfg.colors);
      this.balls.push({ id: this.nextId++, s: tail ? tail.s - 1 : -1, color, kind: 'n', until: 0 }); this.spawned++;
    }
  }
  pos(b) { return this.path.at(b.s); }
  left() { return this.total === Infinity ? Infinity : this.total - this.spawned + this.balls.length; }

  /* ---------- the player's moves ---------- */
  start() { if (this.status === 'ready' || this.status === 'paused') this.status = 'playing'; }
  pause() { if (this.status === 'playing') this.status = 'paused'; }
  swap() { if (this.status !== 'playing') return false; [this.current, this.next] = [this.next, this.current]; this.events.push({ type: 'swap' }); return true; }
  move(x) { if (this.shooter.slide && this.freezeT <= 0) this.shooter.x = Math.max(-5.6, Math.min(5.6, x)); }
  fire(angle) {
    if (this.status !== 'playing' || this.shot || this.freezeT > 0) return false;
    const a = this.shooter.slide ? Math.PI / 2 : angle;
    this.shot = { x: this.shooter.x + Math.cos(a) * 1.9, y: this.shooter.y + Math.sin(a) * 1.9, vx: Math.cos(a), vy: Math.sin(a), color: this.current };
    this.events.push({ type: 'fire', color: this.current, angle: a });
    this.current = this.next; this.next = this.pick();
    return true;
  }
  /* Follow a shot from the cannon: what it would hit first. Used for the aim line and the bot. */
  trace(angle, fromX = this.shooter.x) {
    const a = this.shooter.slide ? Math.PI / 2 : angle, dx = Math.cos(a), dy = Math.sin(a);
    let x = fromX + dx * 1.9, y = this.shooter.y + dy * 1.9; const spots = this.spots();
    for (let i = 0; i < 400; i++) {
      x += dx * 0.2; y += dy * 0.2;
      const hit = this.touch(x, y, spots); if (hit) return { x, y, ...hit };
      if (x < FIELD.left - 0.6 || x > FIELD.right + 0.6 || y < FIELD.bottom - 1 || y > FIELD.top + 0.6) break;
    }
    return { x, y, what: 'none' };
  }
  /* Where each ball is, for the balls a shot can reach (the ones inside the frame). */
  spots() { return this.balls.map((b) => (b.s > 0.6 ? this.pos(b) : null)); }
  touch(x, y, spots) {
    const k = this.boss;
    if (k && k.hp > 0 && Math.hypot(x - k.x, y - k.y) < k.r + 0.45) return { what: 'boss' };
    for (let i = 0; i < spots.length; i++) { const p = spots[i]; if (p && (p[0] - x) ** 2 + (p[1] - y) ** 2 < 0.9) return { what: 'ball', index: i }; }
    return null;
  }

  update(dt) {
    if (this.status !== 'playing') return;
    this.time -= dt;
    if (!this.warned && this.time <= 10) { this.warned = true; this.events.push({ type: 'hurry' }); }
    if (this.time <= 0) { this.time = 0; return this.lose('TIME UP'); }
    for (const k of ['slowT', 'reverseT', 'surgeT', 'freezeT']) this[k] = Math.max(0, this[k] - dt);
    this.roll(dt); this.magnets(dt); this.fly(dt); this.powers(dt);
    if (this.boss) this.bossTurn(dt);
    if (this.status !== 'playing') return;
    const head = this.balls[0];
    if (head && head.s >= this.path.len - 0.4) return this.lose('CORE BREACH');
    if (!this.boss && this.spawned >= this.total && this.balls.length === 0) {
      const bonus = Math.ceil(this.time) * 100 + (this.level + 1) * 500; this.score += bonus; this.status = 'won'; this.events.push({ type: 'won', bonus });
    }
  }
  /* The part of the chain that is joined to the tunnel moves; it pushes whatever it meets. */
  roll(dt) {
    const n = this.balls.length; if (!n) { this.feed(); return; }
    const head = this.balls[0];
    if (this.rush && (head.s > this.path.len * 0.2 || this.popped > 0)) this.rush = false;
    let v = this.speed * (this.rush ? 7 : 1) * (this.slowT > 0 ? 0.35 : 1) * (this.surgeT > 0 ? 2.3 : 1);
    if (head.s > this.path.len - 9) v *= 0.75;                      // a last breath before the core
    else if (!this.rush && !this.boss && this.spawned < this.total && head.s < this.path.len * 0.15) v *= 3.5;   // a nearly empty track fills up fast
    if (this.reverseT > 0) v = -3.2;
    let first = n - 1; while (first > 0 && this.balls[first - 1].s - this.balls[first].s < 1.02) first--;
    for (let i = first; i < n; i++) this.balls[i].s += v * dt;
    for (let i = n - 2; i >= 0; i--) if (this.balls[i].s < this.balls[i + 1].s + 1) this.balls[i].s = this.balls[i + 1].s + 1;
    this.feed();
  }
  /* Across a gap, two balls of one colour pull the front part back. When they meet, three or more go. */
  magnets(dt) {
    for (let i = 0; i < this.balls.length - 1; i++) {
      const a = this.balls[i], b = this.balls[i + 1], gap = a.s - b.s - 1;
      if (gap < 0.02 || a.color < 0 || a.color !== b.color) continue;
      const shift = Math.min(gap, PULL * dt); let j = i;
      while (j > 0 && this.balls[j - 1].s - this.balls[j].s < 1.02) j--;
      for (let k = j; k <= i; k++) this.balls[k].s -= shift;
      if (gap - shift < 0.02) { const run = this.run(i); if (run[1] - run[0] >= 2) { this.chain++; this.pop(run[0], run[1], true); return; } }
    }
  }
  /* The stretch of touching balls of one colour around a ball. */
  run(i) {
    const c = this.balls[i].color; let lo = i, hi = i; if (c < 0) return [i, i];
    while (lo > 0 && this.balls[lo - 1].color === c && this.balls[lo - 1].s - this.balls[lo].s < 1.05) lo--;
    while (hi < this.balls.length - 1 && this.balls[hi + 1].color === c && this.balls[hi].s - this.balls[hi + 1].s < 1.05) hi++;
    return [lo, hi];
  }
  fly(dt) {
    const sh = this.shot; if (!sh) return;
    const spots = this.spots(); let left = SHOT_SPEED * dt;
    while (left > 0) {
      const step = Math.min(0.2, left); left -= step; sh.x += sh.vx * step; sh.y += sh.vy * step;
      const hit = this.touch(sh.x, sh.y, spots);
      if (hit && hit.what === 'boss') { this.shot = null; return this.strike(sh); }
      if (hit) { this.shot = null; return this.insert(hit.index, sh, spots[hit.index]); }
      if (sh.x < FIELD.left - 0.6 || sh.x > FIELD.right + 0.6 || sh.y < FIELD.bottom - 1 || sh.y > FIELD.top + 0.6) { this.shot = null; this.streak = 0; this.events.push({ type: 'miss' }); return; }
    }
  }
  /* A shot lands in the chain: ahead of the ball it hit or behind it, whichever side it came in on. */
  insert(i, sh, at) {
    const b = this.balls[i], ahead = this.path.at(b.s + 0.4), dir = [ahead[0] - at[0], ahead[1] - at[1]];
    const front = (sh.x - at[0]) * dir[0] + (sh.y - at[1]) * dir[1] > 0, idx = front ? i : i + 1;
    const nb = { id: this.nextId++, s: front ? b.s + 1 : b.s, color: sh.color, kind: 'n', until: 0 };
    if (!front) b.s += 1;
    this.balls.splice(idx, 0, nb);
    for (let j = idx - 1; j >= 0; j--) if (this.balls[j].s < this.balls[j + 1].s + 1) this.balls[j].s = this.balls[j + 1].s + 1;
    this.events.push({ type: 'stick', id: nb.id, color: nb.color, x: sh.x, y: sh.y });
    const run = this.run(idx); this.chain = 0;
    if (run[1] - run[0] >= 2) { this.streak = Math.min(8, this.streak + 1); this.pop(run[0], run[1], false); } else this.streak = 0;
  }
  pop(lo, hi, pulled) {
    // stones touching the group break with it; a bomb in it takes everything close by
    if (lo > 0 && this.balls[lo - 1].kind === 'stone' && this.balls[lo - 1].s - this.balls[lo].s < 1.05) lo--;
    if (hi < this.balls.length - 1 && this.balls[hi + 1].kind === 'stone' && this.balls[hi].s - this.balls[hi + 1].s < 1.05) hi++;
    const gone = new Set(); for (let i = lo; i <= hi; i++) gone.add(this.balls[i]);
    for (const b of [...gone]) {
      if (b.kind === 'bomb') { const p = this.pos(b); for (const o of this.balls) if (o.s > -0.4) { const q = this.pos(o); if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 2.7) gone.add(o); } this.events.push({ type: 'bomb', x: p[0], y: p[1] }); }
      else if (b.kind === 'slow') { this.slowT = 7; this.events.push({ type: 'slow' }); }
      else if (b.kind === 'reverse') { this.reverseT = 2.6; this.events.push({ type: 'reverse' }); }
    }
    const cells = [...gone].map((b) => { const p = this.pos(b); return { id: b.id, color: b.color, kind: b.kind, x: p[0], y: p[1] }; });
    this.balls = this.balls.filter((b) => !gone.has(b));
    const gain = cells.length * 100 * Math.max(1, this.streak) * (1 + this.chain);
    this.score += gain; this.popped += cells.length;
    const mid = cells[Math.floor(cells.length / 2)];
    this.events.push({ type: 'pop', cells, gain, streak: this.streak, chain: this.chain, pulled, x: mid.x, y: mid.y });
  }
  /* Now and then a ball in the chain lights up as a power. Pop it within twelve seconds to use it. */
  powers(dt) {
    for (const b of this.balls) if (b.until && (b.until -= dt) <= 0) { b.until = 0; if (b.kind !== 'stone') b.kind = 'n'; }
    if ((this.powerIn -= dt) > 0) return;
    this.powerIn = 9 + this.random() * 6;
    const seen = this.balls.filter((b) => b.s > 1 && b.kind === 'n');
    if (seen.length < 6) return;
    const b = seen[Math.floor(this.random() * seen.length)]; b.kind = POWERS[Math.floor(this.random() * POWERS.length)]; b.until = 12;
    this.events.push({ type: 'power-up', id: b.id, kind: b.kind });
  }

  /* ---------- bosses ---------- */
  shieldCovers(x, y) {
    const k = this.boss; if (k.kind !== 'shield' && k.kind !== 'void') return false;
    let d = Math.atan2(y - k.y, x - k.x) - k.shield; d = Math.atan2(Math.sin(d), Math.cos(d));
    return Math.abs(d) < (k.kind === 'void' ? 0.8 : 0.95);
  }
  strike(sh) {
    const k = this.boss;
    if (this.shieldCovers(sh.x, sh.y)) { this.streak = 0; this.events.push({ type: 'boss-block', x: sh.x, y: sh.y }); return; }
    k.hp--; this.score += 500 * (this.cfg.zone + 1); this.streak = Math.min(8, this.streak + 1);
    this.events.push({ type: 'boss-hit', hp: k.hp, x: sh.x, y: sh.y, color: sh.color });
    if (!k.berserk && k.hp > 0 && k.hp <= k.max * 0.4) { k.berserk = true; this.events.push({ type: 'boss-berserk' }); }
    if (k.hp <= 0) {
      const cells = this.balls.filter((b) => b.s > -0.4).map((b) => { const p = this.pos(b); return { id: b.id, color: b.color, kind: b.kind, x: p[0], y: p[1] }; });
      this.balls = []; const bonus = 5000 * (this.cfg.zone + 1) + Math.ceil(this.time) * 100;
      this.score += bonus + cells.length * 100; this.status = 'won';
      this.events.push({ type: 'boss-dead', x: k.x, y: k.y }); if (cells.length) this.events.push({ type: 'pop', cells, gain: cells.length * 100, streak: 0, chain: 0, pulled: false, x: k.x, y: k.y - 4 });
      this.events.push({ type: 'won', bonus, boss: true });
    }
  }
  bossTurn(dt) {
    const k = this.boss; if (k.hp <= 0) return;
    k.t += dt; const pace = k.berserk ? 0.6 : 1;
    if (k.kind === 'titan') k.x = Math.sin(k.t * (k.berserk ? 0.95 : 0.6)) * 4.2;
    if (k.kind === 'void') { k.x = Math.sin(k.t * 0.7) * 4; k.y = 14.6 + Math.sin(k.t * 1.4) * 1.1; }
    if (k.kind === 'shield' || k.kind === 'void') k.shield += dt * (k.kind === 'void' ? 1.5 : 1.0) * (k.berserk ? 1.5 : 1);
    if (k.kind === 'warden' && (k.moveIn -= dt) <= 0) { k.moveIn = 6 * pace; k.post = (k.post + 1 + Math.floor(this.random() * 2)) % 3; k.x = [-4, 0, 4][k.post]; k.y = k.post === 1 ? 15.4 : 14.4; this.events.push({ type: 'boss-move', x: k.x, y: k.y }); }
    if (k.charge > 0) { k.charge -= dt; if (k.charge <= 0) { this.freezeT = 1.7; this.events.push({ type: 'freeze' }); } return; }
    if ((k.attackIn -= dt) > 0) return;
    k.attackIn = ({ sentry: 9, shield: 11, titan: 8, warden: 9, void: 7 })[k.kind] * pace;
    const attack = k.kind === 'void' ? ['surge', 'stone', 'freeze'][k.turn++ % 3] : ({ sentry: 'surge', shield: 'surge', titan: 'stone', warden: 'freeze' })[k.kind];
    if (attack === 'surge') { this.surgeT = 2.6; this.events.push({ type: 'boss-attack', attack }); }
    else if (attack === 'stone') {
      const seen = this.balls.filter((b) => b.s > 1 && b.kind === 'n'); let made = 0;
      for (let i = 0; i < 2 && seen.length; i++) { const b = seen.splice(Math.floor(this.random() * seen.length), 1)[0]; b.kind = 'stone'; b.color = -1; made++; }
      if (made) this.events.push({ type: 'boss-attack', attack });
    } else { k.charge = 1.2; this.events.push({ type: 'boss-charge' }); }
  }
  lose(reason) { if (this.status === 'lost') return; this.status = 'lost'; this.reason = reason; this.shot = null; this.events.push({ type: 'lost', reason }); }
}

/* A simple player for the tests and the promo. It looks along every direction (and, on a slide
   stage, from every spot on the rail), with the loaded ball and with the spare, and takes the shot
   that joins the most balls. With a clear line it shoots the boss. Returns { angle, x, swap }. */
export function botShot(game) {
  const danger = game.balls.length ? game.balls[0].s / game.path.len : 0;
  let best = { angle: Math.PI / 2, x: game.shooter.x, swap: false, score: -Infinity };
  let moving = game.balls.length - 1; while (moving > 0 && game.balls[moving - 1].s - game.balls[moving].s < 1.02) moving--;
  const speed = game.speed * (game.slowT > 0 ? 0.35 : 1) * (game.surgeT > 0 ? 2.3 : 1);
  const consider = (angle, x) => {
    const hit = game.trace(angle, x);
    for (const swap of [false, true]) {
      const color = swap ? game.next : game.current; let score = -30;   // a shot into nothing is the last resort
      if (hit.what === 'boss') score = game.shieldCovers(hit.x, hit.y) ? -20 : danger > 0.62 ? 20 : 70;
      else if (hit.what === 'ball') {
        const b = game.balls[hit.index], prev = game.balls[hit.index - 1], next = game.balls[hit.index + 1];
        let same = 0;
        if (b.color === color) { const run = game.run(hit.index); same = run[1] - run[0] + 1; }
        else { for (const o of [prev, next]) if (o && o.color === color && Math.abs(o.s - b.s) < 1.05) { const run = game.run(game.balls.indexOf(o)); same = Math.max(same, run[1] - run[0] + 1); } }
        score = same >= 2 ? 100 + same * 10 + (b.s / game.path.len) * 40 + (b.kind !== 'n' && b.kind !== 'stone' ? 25 : 0) : same === 1 ? 8 - (b.s / game.path.len) * 6 : -2 - (b.s / game.path.len) * 10;
        // a shot that lands beside its colour but not on it would split the pair: only count clean joins
        if (same >= 2 && b.color !== color) score -= 30;
        // a grazing shot misses once the chain has rolled on: only trust shots that pass near the middle of the ball
        // the chain keeps rolling while the shot is in the air: aim where the ball will be, and at its middle
        const lead = hit.index >= moving ? speed * Math.hypot(hit.x - x, hit.y - game.shooter.y) / SHOT_SPEED : 0;
        const c = game.path.at(b.s + lead), off = Math.abs((c[0] - x) * Math.sin(angle) - (c[1] - game.shooter.y) * Math.cos(angle));
        score -= off * 40 + (off > 0.45 ? 40 : 0);
      }
      if (swap) score -= 1;
      if (score > best.score) best = { angle, x, swap, score };
    }
  };
  if (game.shooter.slide) for (let x = -5.6; x <= 5.6; x += 0.4) consider(Math.PI / 2, x);
  else for (let a = 0; a < Math.PI * 2; a += 0.035) consider(a, game.shooter.x);
  return best;
}
