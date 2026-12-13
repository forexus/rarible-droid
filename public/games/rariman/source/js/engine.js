// Rariman rules: a droid in a maze, data bits to collect, rogue bots to dodge or knock offline.
// Thirty mazes in five zones, every one of them generated from its own number, so they never change.
// No drawing and no clocks in here: the same code runs in the page and in the tests.

export const LEVELS = 30;
export const ZONES = ['VOLT GRID', 'ULTRAVIOLET', 'HALLOW NIGHT', 'GLACIER', 'TOXIC CORE'];
export const SIZES = [[15, 17], [19, 17], [19, 21], [23, 21], [23, 25]];        // maze width and height per zone, in cells
export const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];                          // right, down, left, up
export const BOT_KINDS = ['chaser', 'ambusher', 'flanker', 'shy', 'hunter', 'patrol'];
export const PICKUPS = ['bolt', 'freeze', 'magnet', 'turbo', 'shield', 'bonus'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function seeded(seed) {
  let s = seed >>> 0;
  return () => { s += 0x6D2B79F5; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const zoneOf = (level) => Math.min(4, Math.floor((level - 1) / 6));

/* The maze of a level. Corridors run between the odd rows and columns; the left half is carved at random
   and mirrored, dead ends are opened up so there is always a way round, and one or two tunnels lead
   off one side and back in on the other. cells: 1 wall, 0 floor. */
export function makeMaze(level) {
  const [w, h] = SIZES[zoneOf(level)], rnd = seeded(level * 7919 + 13), cx = (w - 1) / 2, cells = new Uint8Array(w * h).fill(1);
  const at = (x, y) => y * w + x, pick = (list) => list[Math.floor(rnd() * list.length)];
  const openBoth = (x, y) => { cells[at(x, y)] = 0; cells[at(w - 1 - x, y)] = 0; };
  // a random tree over the left half
  const seen = new Set(), stack = [[cx, 1 + 2 * Math.floor(rnd() * ((h - 1) / 2))]]; seen.add(stack[0].join()); openBoth(...stack[0]);
  while (stack.length) {
    const [x, y] = stack[stack.length - 1], next = DIRS.map(([dx, dy]) => [x + dx * 2, y + dy * 2, x + dx, y + dy]).filter(([nx, ny]) => nx >= 1 && nx <= cx && ny >= 1 && ny <= h - 2 && !seen.has(nx + ',' + ny));
    if (!next.length) { stack.pop(); continue; }
    const [nx, ny, ex, ey] = pick(next); seen.add(nx + ',' + ny); openBoth(ex, ey); openBoth(nx, ny); stack.push([nx, ny]);
  }
  // tunnels: a row that is open at both sides
  const rows = []; for (let y = 3; y <= h - 4; y += 2) rows.push(y);
  const tunnels = [pick(rows)]; if (level % 3 === 0) { const far = rows.filter((y) => Math.abs(y - tunnels[0]) >= 6); if (far.length) tunnels.push(pick(far)); }
  for (const y of tunnels) { cells[at(0, y)] = 0; cells[at(w - 1, y)] = 0; }
  const free = (x, y) => (tunnels.includes(y) && (x < 0 || x >= w)) || (x >= 0 && x < w && y >= 0 && y < h && !cells[at(x, y)]);
  const ways = (x, y) => DIRS.filter(([dx, dy]) => free(x + dx, y + dy)).length;
  // no dead ends: a corridor that stops is knocked through to a neighbour
  for (let pass = 0; pass < 40; pass++) {
    const dead = []; for (let y = 1; y <= h - 2; y += 2) for (let x = 1; x <= cx; x += 2) if (ways(x, y) < 2) dead.push([x, y]);
    if (!dead.length) break;
    for (const [x, y] of dead) { if (ways(x, y) >= 2) continue; const walls = DIRS.filter(([dx, dy]) => { const nx = x + dx * 2, ny = y + dy * 2; return nx >= 1 && nx <= w - 2 && ny >= 1 && ny <= h - 2 && cells[at(x + dx, y + dy)]; }); if (walls.length) { const [dx, dy] = pick(walls); openBoth(x + dx, y + dy); } }
  }
  // a few more ways through, so the bots can be led a dance
  for (let i = 0, n = 2 + (level % 4) + zoneOf(level); i < n; i++) { const x = 1 + 2 * Math.floor(rnd() * ((cx + 1) / 2)), y = 1 + 2 * Math.floor(rnd() * ((h - 1) / 2)), [dx, dy] = pick(DIRS), nx = x + dx * 2, ny = y + dy * 2; if (nx >= 1 && nx <= w - 2 && ny >= 1 && ny <= h - 2) openBoth(x + dx, y + dy); }
  let py = Math.round(h / 2) - 2; if (py % 2 === 0) py += 1;
  return { level, w, h, cells, tunnels, pad: { x: cx, y: py }, start: { x: cx, y: h - 4 }, cores: [{ x: 1, y: 3 }, { x: w - 2, y: 3 }, { x: 1, y: h - 4 }, { x: w - 2, y: h - 4 }] };
}
/* How fast everything is on a level. */
export function tuning(level) {
  const i = level - 1, z = zoneOf(level);
  return { player: 6.2 + i * .07, bot: 5.3 + i * .1, fright: Math.max(1.8, 7 - i * .19), frightSpeed: 3.5 + i * .04, bots: z < 2 ? 4 : z < 4 ? 5 : 6, storm: z < 1 ? 0 : 9.5 - z * 1.1, strikes: z < 3 ? 1 : z < 4 ? 2 : 3, scatter: i < 12 ? 5 : 2.5 };
}

export class Game {
  constructor(options = {}) {
    this.random = seeded(options.seed == null ? Date.now() : options.seed);
    this.score = 0; this.lives = 3; this.level = 0; this.status = 'ready'; this.events = []; this.god = false; this.nextLife = 15000; this.time = 0; this.eaten = 0; this.knocked = 0;
    this.input = { dx: 0, dy: 0 };
    this.loadLevel(clamp(options.level || 1, 1, LEVELS), true);
  }
  emit(type, data) { this.events.push({ type, ...data }); }
  rnd(a = 1, b) { return b === undefined ? this.random() * a : a + this.random() * (b - a); }
  start() { if (this.status === 'ready' || this.status === 'paused') this.status = 'playing'; }
  pause() { if (this.status === 'playing') this.status = 'paused'; }
  get zone() { return zoneOf(this.level); }

  loadLevel(n, quiet) {
    const m = this.maze = makeMaze(n); this.level = n; this.tune = tuning(n);
    this.dots = new Uint8Array(m.w * m.h); this.dotsLeft = 0;
    for (let y = 1; y < m.h - 1; y++) for (let x = 1; x < m.w - 1; x++) if (!m.cells[y * m.w + x] && !(x === m.start.x && y === m.start.y) && !(x === m.pad.x && y === m.pad.y)) { this.dots[y * m.w + x] = 1; this.dotsLeft++; }
    for (const c of m.cores) { if (this.dots[c.y * m.w + c.x] === 1) this.dotsLeft--; this.dots[c.y * m.w + c.x] = 2; }
    this.dotsAll = this.dotsLeft;
    // how far every cell is from the pad, for the cores of knocked-out bots finding their way home
    this.padDist = this.flood(m.pad.x, m.pad.y);
    this.pick = null; this.pickT = this.rnd(7, 11); this.strikes = []; this.stormT = this.tune.storm ? this.tune.storm * .8 : 0;
    this.resetActors(); this.phase = 'intro'; this.phaseT = 2.2; this.levelTime = 0;
    if (!quiet) this.emit('level', { level: n, zone: this.zone, newZone: (n - 1) % 6 === 0 });
  }
  resetActors() {
    const m = this.maze, t = this.tune;
    this.player = { x: m.start.x, y: m.start.y, dx: 0, dy: 0, p: 0, face: 3, alive: true, hop: 0, hopCd: 0, shield: 0, turbo: 0, magnet: 0, over: new Set() };
    this.input.dx = this.input.dy = 0;
    this.bots = []; for (let i = 0; i < t.bots; i++) this.bots.push({ id: i, kind: BOT_KINDS[i % BOT_KINDS.length], x: m.pad.x, y: m.pad.y, dx: 0, dy: 0, p: 0, face: 3, state: 'pen', t: 1.2 + i * 2.4 });
    this.fright = 0; this.streak = 0; this.modeT = 0;
  }
  /* ---------- the maze ---------- */
  wrapX(x) { const w = this.maze.w; return x < 0 ? w - 1 : x >= w ? 0 : x; }
  free(x, y) { const m = this.maze; if (y < 0 || y >= m.h) return false; if (x < 0 || x >= m.w) return m.tunnels.includes(y); return !m.cells[y * m.w + x]; }
  /* Steps from one cell to every other cell. */
  flood(sx, sy) {
    const m = this.maze, dist = new Int16Array(m.w * m.h).fill(-1), queue = [sx, sy]; dist[sy * m.w + sx] = 0;
    for (let i = 0; i < queue.length; i += 2) { const x = queue[i], y = queue[i + 1], d = dist[y * m.w + x]; for (const [dx, dy] of DIRS) { if (!this.free(x + dx, y + dy)) continue; const nx = this.wrapX(x + dx), ny = y + dy, k = ny * m.w + nx; if (dist[k] < 0) { dist[k] = d + 1; queue.push(nx, ny); } } }
    return dist;
  }
  pos(e) { return [e.x + e.dx * e.p, e.y + e.dy * e.p]; }
  /* Moves someone along the corridors. At the middle of a cell, choose() may turn them. */
  advance(e, dist, choose, arrive) {
    let guard = 0;
    while (dist > 1e-6 && guard++ < 8) {
      if (e.p === 0) { choose(e); if (!e.dx && !e.dy) return; if (!this.free(e.x + e.dx, e.y + e.dy)) { e.dx = e.dy = 0; return; } e.face = DIRS.findIndex(([dx, dy]) => dx === e.dx && dy === e.dy); }
      const step = Math.min(dist, 1 - e.p); e.p += step; dist -= step;
      if (e.p >= 1 - 1e-9) { e.x = this.wrapX(e.x + e.dx); e.y += e.dy; e.p = 0; if (arrive) arrive(e); }
    }
  }
  turnBack(e) { if (e.p > 0) { e.x = this.wrapX(e.x + e.dx); e.y += e.dy; e.p = 1 - e.p; } e.dx = -e.dx; e.dy = -e.dy; if (e.dx || e.dy) e.face = DIRS.findIndex(([dx, dy]) => dx === e.dx && dy === e.dy); }

  /* ---------- the player ---------- */
  setDir(dx, dy) { this.input.dx = dx; this.input.dy = dy; const p = this.player; if (this.phase === 'play' && p.alive && (p.dx || p.dy) && dx === -p.dx && dy === -p.dy) this.turnBack(p); }
  hop() { const p = this.player; if (this.status !== 'playing' || this.phase !== 'play' || !p.alive || p.hopCd > 0) return false; p.hop = .62; p.hopCd = 3.2; p.over.clear(); this.emit('hop', {}); return true; }
  gain(points, x, y, label) { this.score += points; if (label) this.emit('points', { x, y, gain: points, label }); while (this.score >= this.nextLife) { this.nextLife += 60000; if (this.lives < 5) { this.lives++; this.emit('life', {}); } } }
  eat(x, y) {
    const k = y * this.maze.w + x, d = this.dots[k]; if (!d) return; this.dots[k] = 0;
    if (d === 1) { this.dotsLeft--; this.eaten++; this.gain(10); this.emit('dot', { x, y, left: this.dotsLeft }); }
    else { this.gain(50); this.fright = this.tune.fright; this.streak = 0; for (const b of this.bots) if (b.state === 'out' || b.state === 'fright') { if (b.state === 'out') this.turnBack(b); b.state = 'fright'; } this.emit('core', { x, y }); }
    if (!this.dotsLeft && this.phase === 'play') { const bonus = 500 + this.level * 100; this.score += bonus; this.phase = 'clear'; this.phaseT = 2.6; this.emit('clear', { level: this.level, bonus, score: this.score }); }
  }
  knock(b, points) { b.state = 'eyes'; b.t = 0; this.knocked++; const [x, y] = this.pos(b); this.gain(points, x, y, true); this.emit('knock', { x, y, id: b.id, gain: points }); }
  die(why) {
    const p = this.player; if (!p.alive || this.god || this.phase !== 'play') return;
    if (p.shield > 0) { p.shield = 0; this.emit('shield', { x: p.x, y: p.y }); return false; }
    p.alive = false; this.phase = 'dying'; this.phaseT = 1.7; this.lives--; const [x, y] = this.pos(p); this.emit('died', { x, y, why }); return true;
  }
  take(kind, x, y) {
    const p = this.player; this.gain(100);
    if (kind === 'bolt') { const [px, py] = this.pos(p), hits = []; for (const b of this.bots) { const [bx, by] = this.pos(b); if ((b.state === 'out' || b.state === 'fright' || b.state === 'stun') && Math.hypot(bx - px, by - py) < 8) { hits.push([bx, by]); this.knock(b, 200); } } this.emit('bolt', { x: px, y: py, hits }); }
    else if (kind === 'freeze') { for (const b of this.bots) if (b.state === 'out' || b.state === 'fright' || b.state === 'stun') { b.state = 'stun'; b.t = 5; } this.emit('freeze', {}); }
    else if (kind === 'magnet') p.magnet = 8; else if (kind === 'turbo') p.turbo = 6; else if (kind === 'shield') p.shield = 1;
    else this.gain(300 + this.zone * 100, x, y, true);
    this.emit('pickup', { kind, x, y });
  }

  /* ---------- time ---------- */
  update(dt) {
    if (this.status !== 'playing') return;
    const n = Math.max(1, Math.ceil(dt / .02)); for (let i = 0; i < n && this.status === 'playing'; i++) this.step(dt / n);
  }
  step(dt) {
    this.time += dt; const m = this.maze, p = this.player, t = this.tune;
    if (this.phase !== 'play') {
      this.phaseT -= dt; if (this.phaseT > 0) return;
      if (this.phase === 'intro') { this.phase = 'play'; this.emit('go', {}); }
      else if (this.phase === 'dying') { if (this.lives <= 0) { this.status = 'lost'; this.emit('lost', {}); } else { this.resetActors(); this.strikes.length = 0; this.phase = 'intro'; this.phaseT = 1.4; this.emit('again', {}); } }
      else if (this.phase === 'clear') { if (this.level >= LEVELS) { this.status = 'won'; this.score += 10000; this.emit('won', { bonus: 10000 }); } else this.loadLevel(this.level + 1); }
      return;
    }
    this.levelTime += dt;
    // the player
    p.hop = Math.max(0, p.hop - dt); p.hopCd = Math.max(0, p.hopCd - dt); p.turbo = Math.max(0, p.turbo - dt); p.magnet = Math.max(0, p.magnet - dt);
    const I = this.input;
    this.advance(p, t.player * (p.turbo > 0 ? 1.4 : 1) * dt, (e) => { if ((I.dx || I.dy) && this.free(e.x + I.dx, e.y + I.dy)) { e.dx = I.dx; e.dy = I.dy; } else if (!this.free(e.x + e.dx, e.y + e.dy)) { e.dx = e.dy = 0; } }, (e) => { this.eat(e.x, e.y); if (this.pick && this.pick.x === e.x && this.pick.y === e.y) { const k = this.pick; this.pick = null; this.pickT = this.rnd(9, 14); this.take(k.kind, k.x, k.y); } });
    const [px, py] = this.pos(p);
    if (p.magnet > 0) { const cx = Math.round(px), cy = Math.round(py); for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) if (x > 0 && y > 0 && x < m.w - 1 && y < m.h - 1 && this.dots[y * m.w + x] === 1 && Math.hypot(x - px, y - py) < 2.4) this.eat(x, y); }
    if (this.phase !== 'play') return;
    // the bots
    if (this.fright > 0) { this.fright -= dt; if (this.fright <= 0) for (const b of this.bots) if (b.state === 'fright') b.state = 'out'; } else this.modeT += dt;
    const chase = this.modeT > t.scatter && !(this.modeT > t.scatter + 20 && this.modeT < t.scatter + 24);
    const pcx = this.wrapX(p.x + (p.p > .5 ? p.dx : 0)), pcy = p.y + (p.p > .5 ? p.dy : 0), ahead = (n) => [clamp(pcx + p.dx * n, 0, m.w - 1), clamp(pcy + p.dy * n, 0, m.h - 1)];
    let playerDist = null;
    for (const b of this.bots) {
      if (b.state === 'pen') { b.t -= dt; if (b.t <= 0) { b.state = this.fright > 0 ? 'fright' : 'out'; this.emit('release', { id: b.id }); } continue; }
      if (b.state === 'stun') { b.t -= dt; if (b.t <= 0) b.state = this.fright > 0 ? 'fright' : 'out'; }
      else {
        const inTunnel = m.tunnels.includes(b.y) && (b.x < 2 || b.x > m.w - 3);
        const speed = b.state === 'eyes' ? 13 : b.state === 'fright' ? t.frightSpeed : t.bot * (inTunnel ? .6 : 1) * (b.kind === 'hunter' ? .88 : 1);
        this.advance(b, speed * dt, (e) => {
          const ways = DIRS.filter(([dx, dy]) => this.free(e.x + dx, e.y + dy) && !(dx === -e.dx && dy === -e.dy && (e.dx || e.dy)));
          if (!ways.length) { e.dx = -e.dx; e.dy = -e.dy; return; }
          let best = ways[0];
          if (e.state === 'eyes') { let bd = 1e9; for (const d of ways) { const v = this.padDist[(e.y + d[1]) * m.w + this.wrapX(e.x + d[0])]; if (v >= 0 && v < bd) { bd = v; best = d; } } }
          else if (e.state === 'fright' || (e.kind === 'patrol' && this.rnd() < .5)) best = ways[Math.floor(this.rnd(ways.length))];
          else if (e.kind === 'hunter' && chase) { playerDist = playerDist || this.flood(pcx, pcy); let bd = 1e9; for (const d of ways) { const v = playerDist[(e.y + d[1]) * m.w + this.wrapX(e.x + d[0])]; if (v >= 0 && v < bd) { bd = v; best = d; } } }
          else {
            let tx, ty; const corner = [[m.w - 2, 1], [1, 1], [m.w - 2, m.h - 2], [1, m.h - 2], [m.w - 2, 1], [1, m.h - 2]][e.id % 6];
            if (!chase) [tx, ty] = corner;
            else if (e.kind === 'ambusher') [tx, ty] = ahead(4);
            else if (e.kind === 'flanker') { const [ax, ay] = ahead(2), lead = this.bots[0]; tx = ax * 2 - lead.x; ty = ay * 2 - lead.y; }
            else if (e.kind === 'shy' && Math.hypot(e.x - pcx, e.y - pcy) < 5) [tx, ty] = corner;
            else { tx = pcx; ty = pcy; }
            let bd = 1e9; for (const d of ways) { const v = (e.x + d[0] - tx) ** 2 + (e.y + d[1] - ty) ** 2; if (v < bd) { bd = v; best = d; } }
          }
          e.dx = best[0]; e.dy = best[1];
        }, (e) => { if (e.state === 'eyes' && e.x === m.pad.x && e.y === m.pad.y) { e.state = 'pen'; e.t = 2.2; e.dx = e.dy = 0; this.emit('home', { id: e.id }); } });
      }
      // meeting the player
      if (b.state === 'eyes' || b.state === 'pen' || !p.alive) continue;
      const [bx, by] = this.pos(b); if (Math.hypot(bx - px, by - py) > .62) continue;
      if (b.state === 'fright') { this.knock(b, 200 * 2 ** Math.min(3, this.streak)); this.streak++; }
      else if (b.state === 'stun') continue;
      else if (p.hop > 0) { if (!p.over.has(b.id)) { p.over.add(b.id); this.gain(50, px, py, true); this.emit('over', { x: px, y: py }); } }
      else if (this.die('bot') === false) { b.state = 'stun'; b.t = 3; }
      if (this.phase !== 'play') return;
    }
    // something to pick up appears now and then
    if (this.pick) { this.pick.t -= dt; if (this.pick.t <= 0) { this.pick = null; this.pickT = this.rnd(7, 11); } }
    else { this.pickT -= dt; if (this.pickT <= 0) { const far = this.flood(pcx, pcy), spots = []; for (let y = 1; y < m.h - 1; y++) for (let x = 1; x < m.w - 1; x++) if (far[y * m.w + x] >= 5 && !(x === m.pad.x && y === m.pad.y)) spots.push([x, y]); if (spots.length) { const [x, y] = spots[Math.floor(this.rnd(spots.length))], q = this.rnd(), kind = q < .2 ? 'bolt' : q < .36 ? 'freeze' : q < .52 ? 'magnet' : q < .68 ? 'turbo' : q < .84 ? 'shield' : 'bonus'; this.pick = { kind, x, y, t: 10 }; this.emit('appear', { kind, x, y }); } else this.pickT = 3; } }
    // the storm: a mark on the floor, then lightning
    if (t.storm) {
      this.stormT -= dt;
      if (this.stormT <= 0) { this.stormT = t.storm * this.rnd(.8, 1.2); const near = this.flood(pcx, pcy), spots = []; for (let y = 1; y < m.h - 1; y++) for (let x = 1; x < m.w - 1; x++) { const d = near[y * m.w + x]; if (d >= 2 && d <= 7) spots.push([x, y]); } for (let i = 0; i < t.strikes && spots.length; i++) { const [x, y] = spots.splice(Math.floor(this.rnd(spots.length)), 1)[0]; this.strikes.push({ x, y, t: 1.25 }); this.emit('warn', { x, y }); } }
    }
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i]; s.t -= dt; if (s.t > 0) continue; this.strikes.splice(i, 1); this.emit('strike', { x: s.x, y: s.y });
      for (const b of this.bots) { const [bx, by] = this.pos(b); if ((b.state === 'out' || b.state === 'fright') && Math.hypot(bx - s.x, by - s.y) < 1.2) { b.state = 'stun'; b.t = 3; this.emit('stunned', { id: b.id }); } }
      if (p.alive && Math.hypot(px - s.x, py - s.y) < .8) this.die('storm');
    }
  }
}

/* A simple pilot for the tests, the menu and the promo: heads for the nearest bit by a way that is clear of bots. */
export function botMove(g, fearless = g.god) {
  const m = g.maze, p = g.player, out = { dx: g.input.dx, dy: g.input.dy, hop: false }; if (g.phase !== 'play' || !p.alive) return out;
  const moving = p.dx || p.dy, sx = moving && p.p > 0 ? g.wrapX(p.x + p.dx) : p.x, sy = moving && p.p > 0 ? p.y + p.dy : p.y, [px, py] = g.pos(p);
  const danger = new Uint8Array(m.w * m.h), mark = (x, y, r) => { for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) if (xx >= 0 && yy >= 0 && xx < m.w && yy < m.h && Math.abs(xx - x) + Math.abs(yy - y) <= r) danger[yy * m.w + xx] = 1; };
  let hunt = null, hd = 1e9, near = 9;
  for (const b of g.bots) { const [bx, by] = g.pos(b), d = Math.hypot(bx - px, by - py); if (b.state === 'out' && !fearless) { mark(Math.round(bx), Math.round(by), 2); mark(g.wrapX(b.x + b.dx), b.y + b.dy, 1); near = Math.min(near, d); } else if (b.state === 'fright' && g.fright > 1 && d < hd) { hd = d; hunt = b; } }
  if (!fearless) for (const s of g.strikes) mark(s.x, s.y, 1);
  if (near < 1.25 && p.hopCd <= 0) out.hop = true;
  // breadth-first from the next cell the player will stand on
  const from = new Int32Array(m.w * m.h).fill(-1), queue = [sx, sy]; from[sy * m.w + sx] = sy * m.w + sx; let goal = -1;
  const want = (x, y) => (hunt ? x === g.wrapX(hunt.x) && y === hunt.y : g.dots[y * m.w + x] > 0 || (g.pick && g.pick.x === x && g.pick.y === y));
  for (let i = 0; i < queue.length && goal < 0; i += 2) { const x = queue[i], y = queue[i + 1]; for (const [dx, dy] of DIRS) { if (!g.free(x + dx, y + dy)) continue; const nx = g.wrapX(x + dx), ny = y + dy, k = ny * m.w + nx; if (from[k] >= 0 || danger[k]) continue; from[k] = y * m.w + x; if (want(nx, ny)) { goal = k; break; } queue.push(nx, ny); } }
  const start = sy * m.w + sx;
  if (moving && p.p > 0 && want(sx, sy) && !danger[start]) { out.dx = p.dx; out.dy = p.dy; return out; }     // what it wants is in the cell it is entering
  if (goal >= 0) { let k = goal; while (from[k] !== start) k = from[k]; const nx = k % m.w, ny = Math.floor(k / m.w); let dx = nx - sx, dy = ny - sy; if (Math.abs(dx) > 1) dx = -Math.sign(dx); out.dx = dx; out.dy = dy; }
  else {   // nowhere safe to collect from: get away from the nearest bot
    let best = -1, pickDir = null; for (const [dx, dy] of DIRS) { if (!g.free(sx + dx, sy + dy)) continue; const nx = g.wrapX(sx + dx), ny = sy + dy; let d = 99; for (const b of g.bots) if (b.state === 'out') d = Math.min(d, Math.abs(b.x - nx) + Math.abs(b.y - ny)); if (d > best) { best = d; pickDir = [dx, dy]; } } if (pickDir) { out.dx = pickDir[0]; out.dy = pickDir[1]; }
  }
  // the cell ahead has become dangerous: turn round
  if (moving && p.p > 0 && danger[sy * m.w + sx] && !danger[p.y * m.w + p.x]) { out.dx = -p.dx; out.dy = -p.dy; }
  return out;
}
/* Lets the pilot fly the droid for one frame. Turning back takes two orders: back now, and which way to go at the corner behind. */
export function botPlay(g, fearless = g.god) {
  const p = g.player, a = botMove(g, fearless); if (a.hop) g.hop();
  const back = (p.dx || p.dy) && p.p > 0 && a.dx === -p.dx && a.dy === -p.dy;
  g.setDir(a.dx, a.dy);
  if (back) { const b = botMove(g, fearless); if (!(b.dx === -p.dx && b.dy === -p.dy)) g.setDir(b.dx, b.dy); }
}
