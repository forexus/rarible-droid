// Bust-A-Bot rules. No drawing and no clocks in here: the same code runs in the page and in the tests.
//
// The field is 9 balls wide. Rows are packed like a honeycomb: odd rows sit half a ball to the
// right and hold one ball fewer. Row 0 hangs from the ceiling press, which comes down a row every
// few shots. A ball that reaches row LIMIT ends the sector.

export const COLS = 9;
export const ROW_H = 0.866;      // distance between two rows (ball diameter is 1)
export const R = 0.5;
export const LIMIT = 13;         // a ball in this row (counted from the top of the field) is over the line
export const TOP = 12.6;         // height of the ceiling before it has come down; the cannon turns around (0, 0)
export const WALL = COLS / 2;    // the side walls are at x = ±WALL
export const SPEED = 24;         // ball speed, in ball widths a second
export const MIN_ANGLE = 0.2, MAX_ANGLE = Math.PI - 0.2;   // how far the cannon can lean
export const POWERS = ['bolt', 'nova', 'color'];
export const MAX_CHARGES = 5;
export const COLORS = 6;

export const ZONES = ['NEON FOUNDRY', 'CRYSTAL VAULT', 'SOLAR FORGE', 'CRYO LAB', 'VOID CORE'];
const NAMES = [
  'FIRST CONTACT', 'PRISM DRIFT', 'GLASS GARDEN', 'OPEN CIRCUIT', 'TWIN PILLARS', 'FOUNDRY GATE',
  'ORBITAL FIELD', 'NEON CURRENT', 'DEEP REFRACTION', 'SHATTER POINT', 'MIRROR HALL', 'VAULT DOOR',
  'VIOLET HOUR', 'SOLAR ECHO', 'EMBER RAIN', 'HEAT SHIELD', 'FLARE COLUMNS', 'FORGE HEART',
  'DROID NEBULA', 'COSMIC TIDE', 'COLD FRONT', 'ICE LATTICE', 'FROZEN SPINE', 'CRYO SEAL',
  'LAST LIGHT', 'DARK MATTER', 'SINGULARITY', 'GRAVITY WELL', 'EVENT HORIZON', 'THE CORE',
];
const PATTERNS = ['full', 'stripes', 'pyramid', 'gaps', 'pillars', 'fortress'];

/* Thirty sectors, each harder than the one before: more rows, more colours, a faster press,
   stone balls that only fall, and less time on the clock. */
export const LEVELS = NAMES.map((name, i) => {
  const n = i + 1;
  return {
    index: i, name, zone: Math.floor(i / 6), slot: i % 6, pattern: PATTERNS[i % 6],
    rows: Math.min(9, 4 + Math.floor(n / 5)),
    colors: n <= 3 ? 3 : n <= 9 ? 4 : n <= 18 ? 5 : 6,
    cluster: Math.max(0.4, 0.52 - i * 0.005),           // how often a ball copies its neighbour's colour
    press: Math.max(5, 10 - Math.floor(n / 6)),          // shots between two steps of the ceiling
    stones: n < 8 ? 0 : Math.min(7, Math.floor((n - 5) / 3)),
    bombs: n < 4 ? 0 : 1 + Math.floor(n / 12),
    time: 180 - i * 3,                                   // 180 seconds in sector 1 down to 93 in sector 30
  };
});

export function seeded(seed) {
  let s = seed >>> 0;
  return () => { s += 0x6D2B79F5; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const key = (r, c) => r + ',' + c;
export const rowSize = (r) => (r % 2 ? COLS - 1 : COLS);
const NEAR = [[[0, -1], [0, 1], [-1, -1], [-1, 0], [1, -1], [1, 0]], [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, 0], [1, 1]]];   // even row, odd row
export function neighbours(r, c) {
  const out = [];
  for (const [dr, dc] of NEAR[r % 2]) { const rr = r + dr, cc = c + dc; if (rr >= 0 && cc >= 0 && cc < rowSize(rr)) out.push([rr, cc]); }
  return out;
}

export class Game {
  constructor(options = {}) {
    this.level = Math.max(0, Math.min(LEVELS.length - 1, options.level | 0));
    this.cfg = LEVELS[this.level];
    this.random = seeded(options.seed == null ? Date.now() : options.seed);
    this.score = options.score || 0;
    this.charges = Math.min(MAX_CHARGES, options.charges == null ? 2 : options.charges);
    this.cells = new Map();
    this.drop = 0;            // rows the ceiling has come down
    this.sincePress = 0;
    this.shots = 0;
    this.combo = 0;           // shots in a row that popped something
    this.time = this.cfg.time;
    this.status = 'ready';    // ready, playing, paused, won, lost
    this.reason = '';
    this.events = [];
    this.ball = null;         // the ball in flight
    this.power = 'none';
    this.warned = false;
    this.build();
    this.total = this.cells.size;
    this.current = this.pick(); this.next = this.pick();
  }

  /* ---------- the starting layout ---------- */
  build() {
    const { rows, colors, cluster, pattern } = this.cfg, rnd = this.random;
    const keep = (r, c) => {
      const mid = (rowSize(r) - 1) / 2, off = Math.abs(c - mid);
      if (pattern === 'pyramid') return off <= mid - r * 0.45 + 0.01;
      if (pattern === 'gaps') return r === 0 || rnd() > 0.16;
      if (pattern === 'pillars') return r < 2 || ((c + (r % 2 ? 1 : 0)) % 3 !== 2);
      if (pattern === 'fortress') return r < rows - 1 || c % 2 === 0;
      return true;
    };
    for (let r = 0; r < rows; r++) for (let c = 0; c < rowSize(r); c++) {
      if (!keep(r, c)) continue;
      let color;
      if (pattern === 'stripes') color = (Math.floor((c + (r % 2 ? 0.5 : 0)) / 2) + (r > rows / 2 ? 1 : 0)) % colors;
      else {
        const near = neighbours(r, c).map(([rr, cc]) => this.cells.get(key(rr, cc))).filter(Boolean);
        color = near.length && rnd() < cluster ? near[Math.floor(rnd() * near.length)].color : Math.floor(rnd() * colors);
      }
      this.cells.set(key(r, c), { r, c, color, kind: 'n' });
    }
    this.prune();
    // stones never hang from the ceiling itself: they only come down when what holds them is cleared
    const lower = [...this.cells.values()].filter((b) => b.r >= 1);
    const take = () => lower.splice(Math.floor(rnd() * lower.length), 1)[0];
    for (let i = 0; i < this.cfg.stones && lower.length; i++) { const b = take(); b.kind = 'stone'; b.color = -1; }
    for (let i = 0; i < this.cfg.bombs && lower.length; i++) take().kind = 'bomb';
  }
  /* Remove anything that is not held up by the ceiling. Returns what came loose. */
  prune() {
    const held = new Set(), stack = [];
    for (const b of this.cells.values()) if (b.r === 0) { held.add(key(b.r, b.c)); stack.push(b); }
    while (stack.length) { const b = stack.pop(); for (const [r, c] of neighbours(b.r, b.c)) { const k = key(r, c); if (this.cells.has(k) && !held.has(k)) { held.add(k); stack.push(this.cells.get(k)); } } }
    const loose = [...this.cells.values()].filter((b) => !held.has(key(b.r, b.c)));
    for (const b of loose) this.cells.delete(key(b.r, b.c));
    return loose;
  }

  /* ---------- places ---------- */
  ceiling() { return TOP - this.drop * ROW_H; }
  pos(r, c) { return [-WALL + R + c + (r % 2 ? R : 0), this.ceiling() - R - r * ROW_H]; }
  line() { return TOP - R - (LIMIT - 1) * ROW_H - R; }       // height of the red line
  colorsLeft() { const set = new Set(); for (const b of this.cells.values()) if (b.color >= 0) set.add(b.color); return [...set].sort(); }
  pick() { const left = this.colorsLeft(); return left.length ? left[Math.floor(this.random() * left.length)] : 0; }
  /* The balls you hold must be colours that are still on the field. */
  refresh() { const left = this.colorsLeft(); if (!left.length) return; if (!left.includes(this.current)) this.current = this.pick(); if (!left.includes(this.next)) this.next = this.pick(); }

  /* ---------- flight ---------- */
  /* Follow a shot until it lands. Returns the points it passes (start, each wall hit, the end),
     the cell it will take and the ball it touched first. Used for the real shot, the aim line and the tests. */
  trace(angle, from = [0, 0]) {
    let x = from[0], y = from[1], dx = Math.cos(angle), dy = Math.sin(angle);
    const points = [[x, y]], step = 0.12, top = this.ceiling() - R, reach = (2 * R) * 0.9;
    for (let i = 0; i < 1500; i++) {
      x += dx * step; y += dy * step;
      if (x < -WALL + R) { x = -WALL + R + (-WALL + R - x); dx = -dx; points.push([x, y]); }
      else if (x > WALL - R) { x = WALL - R - (x - (WALL - R)); dx = -dx; points.push([x, y]); }
      let touched = null;
      const row = Math.round((this.ceiling() - R - y) / ROW_H);
      for (let r = Math.max(0, row - 1); r <= row + 1 && !touched; r++) for (let c = 0; c < rowSize(r); c++) {
        const b = this.cells.get(key(r, c)); if (!b) continue;
        const p = this.pos(r, c); if ((p[0] - x) ** 2 + (p[1] - y) ** 2 < reach * reach) { touched = b; break; }
      }
      if (touched || y >= top) { points.push([x, y]); return { points, cell: this.slot(x, Math.min(y, top)), touched }; }
    }
    points.push([x, y]); return { points, cell: null, touched: null };
  }
  /* The free cell nearest to a point. */
  slot(x, y) {
    const row = Math.max(0, Math.round((this.ceiling() - R - y) / ROW_H));
    let best = null, bestD = Infinity;
    for (let wide = 1; wide <= 3 && !best; wide++) for (let r = Math.max(0, row - wide); r <= row + wide; r++) for (let c = 0; c < rowSize(r); c++) {
      if (this.cells.has(key(r, c))) continue;
      if (r > 0 && !neighbours(r, c).some(([rr, cc]) => this.cells.has(key(rr, cc)))) continue;
      const p = this.pos(r, c), d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
      if (d < bestD) { bestD = d; best = { r, c }; }
    }
    return best;
  }

  /* ---------- the player's moves ---------- */
  start() { if (this.status === 'ready' || this.status === 'paused') this.status = 'playing'; }
  pause() { if (this.status === 'playing') this.status = 'paused'; }
  swap() { if (this.status !== 'playing' || this.ball) return false; [this.current, this.next] = [this.next, this.current]; this.events.push({ type: 'swap' }); return true; }
  setPower(name) {
    if (this.ball) return false;
    if (name !== 'none' && (!POWERS.includes(name) || this.charges <= 0)) return false;
    this.power = name; this.events.push({ type: 'power-select', power: name }); return true;
  }
  fire(angle) {
    if (this.status !== 'playing' || this.ball) return false;
    const a = Math.max(MIN_ANGLE, Math.min(MAX_ANGLE, angle)), path = this.trace(a);
    if (!path.cell) return false;
    let length = 0; const marks = [0];
    for (let i = 1; i < path.points.length; i++) { length += Math.hypot(path.points[i][0] - path.points[i - 1][0], path.points[i][1] - path.points[i - 1][1]); marks.push(length); }
    this.ball = { path, marks, length, travelled: 0, x: 0, y: 0, color: this.current, power: this.power, leg: 1 };
    if (this.power !== 'none') this.charges--;
    this.events.push({ type: 'fire', color: this.current, power: this.power, angle: a });
    this.current = this.next; this.next = this.pick(); this.power = 'none'; this.shots++;
    return true;
  }

  update(dt) {
    if (this.status !== 'playing') return;
    this.time -= dt;
    if (!this.warned && this.time <= 10) { this.warned = true; this.events.push({ type: 'hurry' }); }
    if (this.time <= 0) { this.time = 0; return this.lose('TIME UP'); }
    const b = this.ball; if (!b) return;
    b.travelled = Math.min(b.length, b.travelled + SPEED * dt);
    while (b.leg < b.marks.length - 1 && b.travelled >= b.marks[b.leg]) { this.events.push({ type: 'bounce', x: b.path.points[b.leg][0], y: b.path.points[b.leg][1] }); b.leg++; }
    const a = b.path.points[b.leg - 1], z = b.path.points[b.leg], span = b.marks[b.leg] - b.marks[b.leg - 1] || 1, t = (b.travelled - b.marks[b.leg - 1]) / span;
    b.x = a[0] + (z[0] - a[0]) * t; b.y = a[1] + (z[1] - a[1]) * t;
    if (b.travelled >= b.length) this.land();
  }

  /* ---------- a ball has landed ---------- */
  land() {
    const b = this.ball, cell = b.path.cell; this.ball = null;
    const at = this.pos(cell.r, cell.c);
    let gone = [], kind = 'pop';
    if (b.power === 'none') {
      const placed = { r: cell.r, c: cell.c, color: b.color, kind: 'n' };
      this.cells.set(key(cell.r, cell.c), placed);
      this.events.push({ type: 'stick', r: cell.r, c: cell.c, color: b.color });
      const group = this.group(placed);
      if (group.length >= 3) gone = this.blast(group);
    } else {
      kind = b.power;
      if (b.power === 'bolt') { const row = b.path.touched ? b.path.touched.r : cell.r; gone = [...this.cells.values()].filter((x) => x.r === row); }
      else if (b.power === 'nova') gone = [...this.cells.values()].filter((x) => { const p = this.pos(x.r, x.c); return Math.hypot(p[0] - at[0], p[1] - at[1]) < 2.2; });
      else { const hit = b.path.touched && b.path.touched.color >= 0 ? b.path.touched.color : b.color; gone = [...this.cells.values()].filter((x) => x.color === hit); }
      gone = this.blast(gone);
      this.events.push({ type: 'power', power: b.power, x: at[0], y: at[1], r: cell.r });
    }
    const out = (x) => { const p = this.pos(x.r, x.c); return { r: x.r, c: x.c, color: x.color, kind: x.kind, x: p[0], y: p[1] }; };
    const popped = gone.map(out);
    for (const x of gone) this.cells.delete(key(x.r, x.c));
    const fell = popped.length ? this.prune().map((x) => { const p = this.pos(x.r, x.c); return { r: x.r, c: x.c, color: x.color, kind: x.kind, x: p[0], y: p[1] }; }) : [];
    if (popped.length) {
      this.combo = Math.min(8, this.combo + 1);
      const gain = (popped.length * 10 + fell.length * 30) * this.combo;
      this.score += gain;
      this.events.push({ type: 'pop', kind, cells: popped, combo: this.combo, gain, x: at[0], y: at[1] });
      if (fell.length) this.events.push({ type: 'fall', cells: fell });
      if (fell.length >= 6 && this.charges < MAX_CHARGES) { this.charges++; this.events.push({ type: 'charge' }); }
    } else this.combo = 0;

    if (this.cells.size === 0) {
      const bonus = Math.ceil(this.time) * 10 + (this.level + 1) * 100;
      this.score += bonus; this.status = 'won';
      this.events.push({ type: 'won', bonus, time: this.time });
      return;
    }
    if (++this.sincePress >= this.cfg.press) { this.sincePress = 0; this.drop++; this.events.push({ type: 'press' }); }
    this.refresh();
    for (const x of this.cells.values()) if (x.r + this.drop >= LIMIT) return this.lose('OVERRUN');
  }
  /* Every ball of one colour joined to this one. */
  group(start) {
    const seen = new Set([key(start.r, start.c)]), out = [start], stack = [start];
    while (stack.length) { const b = stack.pop(); for (const [r, c] of neighbours(b.r, b.c)) { const k = key(r, c), n = this.cells.get(k); if (n && !seen.has(k) && n.color === start.color) { seen.add(k); out.push(n); stack.push(n); } } }
    return out;
  }
  /* A bomb in the blast takes the balls around it too (and sets off the next bomb). */
  blast(list, quiet = false) {
    const all = new Map(list.map((b) => [key(b.r, b.c), b])), queue = list.filter((b) => b.kind === 'bomb');
    while (queue.length) {
      const b = queue.pop(); if (!quiet) this.events.push({ type: 'bomb', r: b.r, c: b.c });
      for (const [r, c] of neighbours(b.r, b.c)) { const k = key(r, c), n = this.cells.get(k); if (n && !all.has(k)) { all.set(k, n); if (n.kind === 'bomb') queue.push(n); } }
    }
    return [...all.values()];
  }
  lose(reason) { if (this.status === 'lost') return; this.status = 'lost'; this.reason = reason; this.ball = null; this.events.push({ type: 'lost', reason }); }

  /* What a plain shot of this colour landing in this cell would clear. Nothing is changed. */
  preview(cell, color) {
    const k0 = key(cell.r, cell.c), placed = { r: cell.r, c: cell.c, color, kind: 'n' };
    this.cells.set(k0, placed);
    const group = this.group(placed); let pop = 0, drop = 0;
    if (group.length >= 3) {
      const gone = this.blast(group, true);
      const saved = gone.map((b) => [key(b.r, b.c), b]); for (const [k] of saved) this.cells.delete(k);
      const loose = this.prune(); pop = gone.length; drop = loose.length;
      for (const b of loose) this.cells.set(key(b.r, b.c), b); for (const [k, b] of saved) this.cells.set(k, b);
    }
    this.cells.delete(k0);
    return { pop, drop, group: group.length };
  }
}

/* A simple player, used by the tests and to film the game: tries every angle and takes the shot that
   clears the most; with nothing to clear it builds next to its own colour, high up. */
export function botAngle(game) {
  let best = null, bestScore = -Infinity;
  for (let a = MIN_ANGLE; a <= MAX_ANGLE; a += 0.02) {
    const path = game.trace(a); if (!path.cell) continue;
    const p = game.preview(path.cell, game.current);
    const score = p.pop * 10 + p.drop * 30 + (p.pop ? 0 : p.group * 4 - (path.cell.r + game.drop) * 1.5) - (path.points.length - 2) * 0.5;
    if (score > bestScore) { bestScore = score; best = a; }
  }
  return best == null ? Math.PI / 2 : best;
}
