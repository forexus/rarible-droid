// R-Stack rules: falling blocks on a drum. The field is a ring of 24 columns with no side walls:
// what goes off one side comes back on the other. Fill a whole ring and it shatters.
// No drawing and no clocks in here: the same code runs in the page and in the tests.

export const COLS = 24;
export const ROWS = 20;          // rows 0..15 are the visible drum; pieces appear above it
export const TOP = 16;           // a block locked at this height or above ends the run
export const LEVELS = 30;
export const RINGS_PER_LEVEL = 4;
export const ZONES = ['NEON FOUNDRY', 'CRYSTAL VAULT', 'SOLAR FORGE', 'CRYO LAB', 'VOID CORE'];
export const NAMES = ['', 'I', 'O', 'T', 'S', 'Z', 'J', 'L'];
// each piece as cells [x, y] in a box, y up
const BOX = [null,
  { size: 4, cells: [[0, 2], [1, 2], [2, 2], [3, 2]] },
  { size: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]] },
  { size: 3, cells: [[0, 1], [1, 1], [2, 1], [1, 2]] },
  { size: 3, cells: [[0, 1], [1, 1], [1, 2], [2, 2]] },
  { size: 3, cells: [[1, 1], [2, 1], [0, 2], [1, 2]] },
  { size: 3, cells: [[0, 1], [1, 1], [2, 1], [0, 2]] },
  { size: 3, cells: [[0, 1], [1, 1], [2, 1], [2, 2]] }];
/* The four turns of every piece. */
export const SHAPES = BOX.map((b) => b && [0, 1, 2, 3].map((r) => { let cells = b.cells.map((c) => c.slice()); for (let i = 0; i < r; i++) cells = cells.map(([x, y]) => [y, b.size - 1 - x]); return cells; }));
export const wrap = (x) => ((x % COLS) + COLS) % COLS;
const KICKS = [[0, 0], [-1, 0], [1, 0], [0, 1], [-1, 1], [1, 1], [0, -1], [-2, 0], [2, 0], [0, 2]];
const LINE_SCORE = [0, 100, 300, 500, 800];

export function seeded(seed) {
  let s = seed >>> 0;
  return () => { s += 0x6D2B79F5; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/* Seconds a piece takes to fall one row: 0.85 at level 1 down to 0.07 at level 30. */
export const fallTime = (level) => Math.max(0.07, 0.85 * Math.pow(0.918, level - 1));

export class Game {
  constructor(options = {}) {
    this.random = seeded(options.seed == null ? Date.now() : options.seed);
    this.grid = Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
    this.score = 0; this.rings = 0; this.level = Math.max(1, Math.min(LEVELS, options.level || 1)); this.startLevel = this.level;
    this.combo = -1; this.streak = false;       // streak: the last clear was four rings at once
    this.bag = []; this.queue = []; this.held = 0; this.canHold = true;
    this.status = 'ready'; this.events = []; this.pieces = 0; this.time = 0;
    this.fall = 0; this.lock = 0; this.resets = 0; this.soft = false; this.piece = null;
    while (this.queue.length < 4) this.queue.push(this.draw());
    this.spawn();
  }
  get zone() { return Math.min(ZONES.length - 1, Math.floor((this.level - 1) / 6)); }
  draw() { if (!this.bag.length) { this.bag = [1, 2, 3, 4, 5, 6, 7]; for (let i = 6; i > 0; i--) { const j = Math.floor(this.random() * (i + 1)); [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]]; } } return this.bag.pop(); }
  cells(p = this.piece) { return SHAPES[p.id][p.rot].map(([x, y]) => [wrap(p.x + x), p.y + y]); }
  fits(p) { for (const [x, y] of this.cells(p)) if (y < 0 || (y < ROWS && this.grid[y][x])) return false; return true; }
  spawn(id) {
    const kind = id || this.queue.shift(); if (!id) this.queue.push(this.draw());
    const keep = this.piece ? this.piece.x : 0;
    this.piece = { id: kind, rot: 0, x: keep, y: TOP - 1 }; this.fall = 0; this.lock = 0; this.resets = 0; this.pieces++;
    if (!this.fits(this.piece)) { this.piece.y++; if (!this.fits(this.piece)) return this.lose(); }
    this.events.push({ type: 'spawn', id: kind });
  }
  ghost() { const g = { ...this.piece }; while (this.fits({ ...g, y: g.y - 1 })) g.y--; return g; }
  grounded() { return !this.fits({ ...this.piece, y: this.piece.y - 1 }); }
  touch() { if (this.grounded() && this.resets < 14) { this.lock = 0; this.resets++; } }

  /* ---------- the player's moves ---------- */
  start() { if (this.status === 'ready' || this.status === 'paused') this.status = 'playing'; }
  pause() { if (this.status === 'playing') this.status = 'paused'; }
  move(dx) {
    if (this.status !== 'playing') return false;
    const next = { ...this.piece, x: wrap(this.piece.x + dx) }; if (!this.fits(next)) return false;
    this.piece = next; this.touch(); this.events.push({ type: 'move', dx }); return true;
  }
  rotate(dir = 1) {
    if (this.status !== 'playing') return false;
    const rot = (this.piece.rot + dir + 4) % 4;
    for (const [kx, ky] of KICKS) { const next = { ...this.piece, rot, x: wrap(this.piece.x + kx), y: this.piece.y + ky }; if (this.fits(next)) { this.piece = next; this.touch(); this.events.push({ type: 'rotate' }); return true; } }
    return false;
  }
  hardDrop() {
    if (this.status !== 'playing') return false;
    const g = this.ghost(), rows = this.piece.y - g.y; this.piece = g; this.score += rows * 2;
    this.events.push({ type: 'drop', rows }); this.settle(); return true;
  }
  hold() {
    if (this.status !== 'playing' || !this.canHold) return false;
    const was = this.held; this.held = this.piece.id; this.canHold = false; this.events.push({ type: 'hold' });
    this.spawn(was || undefined); return true;
  }

  update(dt) {
    if (this.status !== 'playing') return;
    this.time += dt;
    if (this.grounded()) { this.fall = 0; this.lock += dt; if (this.lock >= 0.5) this.settle(); return; }
    this.fall += dt; const step = this.soft ? Math.min(0.045, fallTime(this.level)) : fallTime(this.level);
    while (this.fall >= step && this.status === 'playing' && !this.grounded()) { this.fall -= step; this.piece.y--; if (this.soft) this.score++; }
  }
  /* The piece locks into the drum. Full rings go, everything above comes down, the next piece appears. */
  settle() {
    const cells = this.cells(); let over = false;
    for (const [x, y] of cells) { if (y >= TOP) over = true; if (y < ROWS) this.grid[y][x] = this.piece.id; }
    this.events.push({ type: 'lock', cells, id: this.piece.id });
    const full = []; for (let y = 0; y < ROWS; y++) if (this.grid[y].every((c) => c)) full.push(y);
    if (full.length) {
      const gone = full.map((y) => ({ y, cells: this.grid[y].slice() }));
      for (const y of full.slice().reverse()) { this.grid.splice(y, 1); this.grid.push(new Array(COLS).fill(0)); }
      this.combo++; const four = full.length >= 4, bonus = four && this.streak ? 1.5 : 1;
      const gain = Math.round(LINE_SCORE[Math.min(4, full.length)] * this.level * bonus) + Math.max(0, this.combo) * 50 * this.level;
      this.score += gain; this.rings += full.length; over = over && this.grid.slice(TOP).some((row) => row.some((c) => c));
      this.events.push({ type: 'clear', rows: gone, count: full.length, gain, combo: this.combo, backToBack: four && this.streak });
      this.streak = four;
      const level = Math.min(LEVELS, this.startLevel + Math.floor(this.rings / RINGS_PER_LEVEL));
      if (this.rings >= (LEVELS - this.startLevel + 1) * RINGS_PER_LEVEL) { this.status = 'won'; const prize = 20000; this.score += prize; this.events.push({ type: 'won', bonus: prize }); return; }
      if (level !== this.level) { const zone = this.zone; this.level = level; this.events.push({ type: 'level', level, zone: this.zone, newZone: this.zone !== zone }); }
    } else this.combo = -1;
    if (over) return this.lose();
    this.canHold = true; this.spawn();
  }
  lose() { if (this.status === 'lost') return; this.status = 'lost'; this.events.push({ type: 'lost' }); }
  /* How high the stack stands (0 when the drum is empty). */
  height() { for (let y = ROWS - 1; y >= 0; y--) if (this.grid[y].some((c) => c)) return y + 1; return 0; }
}

/* A simple player for the tests and the promo: tries every turn and column for the piece (and for
   the held or next one), and takes the landing that leaves the flattest, most solid drum.
   Returns { rot, x, hold }. */
export function botPlan(game) {
  const score = (id, baseX) => {
    let best = null;
    for (let rot = 0; rot < 4; rot++) for (let x = 0; x < COLS; x++) {
      const p = { id, rot, x, y: TOP - 1 }; if (!game.fits(p) && !game.fits({ ...p, y: TOP })) continue;
      if (!game.fits(p)) p.y = TOP;
      while (game.fits({ ...p, y: p.y - 1 })) p.y--;
      const cells = game.cells(p), grid = game.grid.map((r) => r.slice());
      for (const [cx, cy] of cells) if (cy < ROWS) grid[cy][cx] = id;
      let lines = 0; for (let y = ROWS - 1; y >= 0; y--) if (grid[y].every((c) => c)) { grid.splice(y, 1); grid.push(new Array(COLS).fill(0)); lines++; }
      const heights = []; let holes = 0;
      for (let c = 0; c < COLS; c++) { let h = 0; for (let y = ROWS - 1; y >= 0; y--) if (grid[y][c]) { h = y + 1; break; } heights.push(h); for (let y = 0; y < h; y++) if (!grid[y][c]) holes++; }
      let bumps = 0; for (let c = 0; c < COLS; c++) bumps += Math.abs(heights[c] - heights[(c + 1) % COLS]);
      const total = heights.reduce((a, b) => a + b, 0), top = Math.max(...heights), turn = Math.min(wrap(x - baseX), wrap(baseX - x));
      const value = lines * lines * 8 - total * 0.5 - holes * 7.5 - bumps * 1.8 - Math.max(0, top - 12) * 6 - turn * 0.02;
      if (!best || value > best.value) best = { rot, x, value };
    }
    return best;
  };
  const now = score(game.piece.id, game.piece.x), other = game.canHold ? score(game.held || game.queue[0], game.piece.x) : null;
  if (other && now && other.value > now.value + 2) return { ...other, hold: true };
  return { ...(now || { rot: 0, x: game.piece.x }), hold: false };
}
