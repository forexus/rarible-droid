/* R-Snakes: original deterministic surface-grid simulation.
   Thirty sectors in five worlds. World 1 is the original six sectors; every later world repeats
   their shapes (deck, maze, cube, loop, cube maze, final core) faster and with its own hazard:
   portals in the Crystal Caverns, timed vents in the Magma Forge, patrol drones in the Frozen
   Orbit, and all three in the Void. */
(function (root, factory) { const api = factory(); if (typeof module === 'object') module.exports = api; else root.RSnake = api; })(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  'use strict';
  const add = (a, b) => a.map((v, i) => v + b[i]), mul = (a, s) => a.map((v) => v * s), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0),
    cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = (a) => mul(a, 1 / (Math.hypot(...a) || 1));
  const FACES = [{ name: 'DECK', n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] }, { name: 'EAST WALL', n: [1, 0, 0], u: [0, 0, 1], v: [0, -1, 0] }, { name: 'UNDERSIDE', n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] }, { name: 'WEST WALL', n: [-1, 0, 0], u: [0, 0, -1], v: [0, -1, 0] }, { name: 'NORTH WALL', n: [0, 0, -1], u: [1, 0, 0], v: [0, -1, 0] }, { name: 'SOUTH WALL', n: [0, 0, 1], u: [-1, 0, 0], v: [0, -1, 0] }];
  const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]], WORD = 'RARIBLE';
  const WORLDS = [
    { name: 'REACTOR DECK', hazard: 'Barriers and bare edges.' },
    { name: 'CRYSTAL CAVERNS', hazard: 'Portals: ride into one ring and come out of its twin.' },
    { name: 'MAGMA FORGE', hazard: 'Vents: they glow, then fire. Cross while they are dark.' },
    { name: 'FROZEN ORBIT', hazard: 'Drones patrol in straight lines. Never meet one head-on.' },
    { name: 'THE VOID', hazard: 'Portals, vents and drones, all at once.' },
  ];
  // The six sector shapes of a world (these are the original six sectors).
  const SHAPES = [
    { type: 'flat', n: 16, quota: 8, time: 100, speed: 3.5, obstacles: 0, description: 'Collect the energy nodes. Keep moving. Stay on the deck.' },
    { type: 'flat', n: 18, quota: 11, time: 105, speed: 3.8, obstacles: 1, description: 'A divided grid. Slip between the barriers.' },
    { type: 'cube', n: 12, quota: 12, time: 115, speed: 3.7, obstacles: 0, description: 'Six connected faces. Cross an edge to climb onto a wall.' },
    { type: 'loop', n: 14, quota: 13, time: 115, speed: 4, obstacles: 0, description: 'Four faces form a continuous loop. The side edges are guarded.' },
    { type: 'cube', n: 12, quota: 15, time: 120, speed: 4.1, obstacles: 1, description: 'A multi-surface maze. Your body follows you around the core.' },
    { type: 'cube', n: 14, quota: 18, time: 130, speed: 4.3, obstacles: 2, description: 'The core of this world. Collect the energy and get out.' },
  ];
  const NAMES = [
    ['BOOT SEQUENCE', 'CIRCUIT BREAKER', 'EDGE OF REALITY', 'ORBITAL LOOP', 'DUALITY CORE', 'LAST TRANSMISSION'],
    ['FIRST FACET', 'SHARD MAZE', 'GEODE', 'PRISM LOOP', 'TWIN GATES', 'HEART OF GLASS'],
    ['WARM UP', 'VENT FIELD', 'FURNACE CUBE', 'RING OF FIRE', 'SLAG MAZE', 'THE CRUCIBLE'],
    ['COLD START', 'PATROL LANE', 'GLACIER CUBE', 'ICE HALO', 'WHITEOUT', 'ABSOLUTE ZERO'],
    ['EVENT HORIZON', 'DARK CIRCUIT', 'TESSERACT', 'MOBIUS RUN', 'SINGULARITY', 'FINAL SIGNAL'],
  ];
  const STEP = [1, 2, 2, 3, 3, 4];   // how much of a world's hazard each of its six sectors gets
  const STAGES = [];
  for (let w = 0; w < 5; w++) for (let s = 0; s < 6; s++) {
    const b = SHAPES[s], many = b.type === 'flat' ? 1 : 2;
    STAGES.push({
      ...b, world: w, slot: s, name: NAMES[w][s], quota: b.quota + w, time: b.time + w * 5, speed: +(b.speed + w * 0.12).toFixed(2),
      portals: w === 1 || w === 4 ? (s < 3 ? 1 : 2) : 0,
      vents: w === 2 ? STEP[s] * 2 * many : w === 4 ? (STEP[s] + 1) * many : 0,
      drones: w === 3 ? STEP[s] * many : w === 4 ? Math.max(1, STEP[s] - 1) * many : 0,
      description: w === 0 ? b.description : b.description + ' ' + WORLDS[w].hazard,
    });
  }
  const VENT = { cycle: 4.2, warn: 2.2, on: 3.0 }, DRONE_STEP = 0.42;
  const key = (c) => `${c.f}:${c.x}:${c.y}`;
  function seeded(seed) { return () => { let t = seed += 0x6D2B79F5; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function same(a, b) { return a.f === b.f && a.x === b.x && a.y === b.y; }
  function direction(face, d) { return add(mul(face.u, DIRS[d][0]), mul(face.v, DIRS[d][1])); }
  function world(cell, n, lift = 0) { const f = FACES[cell.f]; return add(add(mul(f.n, n / 2 + lift), mul(f.u, cell.x + .5 - n / 2)), mul(f.v, cell.y + .5 - n / 2)); }
  function advance(cell, d, n, type) {
    let [dx, dy] = DIRS[d], x = cell.x + dx, y = cell.y + dy;
    if (x >= 0 && x < n && y >= 0 && y < n) return { cell: { f: cell.f, x, y }, dir: d, crossed: false };
    if (type === 'flat') return null;
    const old = FACES[cell.f], travel = direction(old, d), nf = FACES.findIndex((f) => dot(f.n, travel) > .99);
    if (type === 'loop' && (nf === 4 || nf === 5)) return null;
    const next = FACES[nf], p = add(add(world(cell, n), mul(travel, .5)), mul(old.n, -.5)), nd = DIRS.findIndex((_, i) => dot(direction(next, i), mul(old.n, -1)) > .99);
    return { cell: { f: nf, x: Math.max(0, Math.min(n - 1, Math.floor(dot(p, next.u) + n / 2))), y: Math.max(0, Math.min(n - 1, Math.floor(dot(p, next.v) + n / 2))) }, dir: nd, crossed: true };
  }
  /* Barrier layouts. Every world has its own; `amount` is 1 or 2 (0 = none). */
  function barrier(pattern, amount, n, x, y) {
    const mid = n >> 1, gap = (a) => a === mid || a === mid + 1 || a === mid - 1;
    const bars = (a, b) => b >= 3 && b < n - 3 && !(b === mid || b === mid + 1) && (a === 3 || (amount > 1 && a === n - 4 && b % 3 !== 0));
    const pillars = () => x > 1 && y > 1 && x < n - 2 && y < n - 2 && ((x % 4 === 2 && y % 4 === 2) || (amount > 1 && x % 4 === 0 && y % 4 === 0));
    if (pattern === 0) return bars(x, y);                                   // reactor: the original walls
    if (pattern === 1) return pillars();                                    // crystals: a field of single pillars
    if (pattern === 2) return bars(y, x);                                   // forge: the walls lie across the lane
    if (pattern === 3) {                                                    // frost: a broken ring
      const inside = x >= 3 && x <= n - 4 && y >= 3 && y <= n - 4, sides = x === 3 || x === n - 4, ends = y === 3 || y === n - 4;
      return inside && ((sides && !gap(y)) || (amount > 1 && ends && !gap(x)));
    }
    return bars(x, y) || (x > 5 && x < n - 6 && x % 4 === 2 && y % 4 === 2);  // void: walls and pillars
  }
  class Game {
    constructor(options = {}) {
      this.level = Math.max(0, Math.min(STAGES.length - 1, options.level || 0)); this.config = { ...STAGES[this.level] };
      this.random = seeded(options.seed || Date.now()); this.score = options.score || 0; this.status = 'ready'; this.events = [];
      this.items = new Map(); this.obstacles = new Set(); this.body = []; this.turns = []; this.dir = 0; this.progress = 0; this.energy = 100; this.shield = 0; this.phase = 0;
      this.collected = 0; this.letters = Math.max(0, Math.min(6, options.letters || 0)); this.wordBonus = false; this.elapsed = 0; this.moves = 0; this.edges = 0; this.time = this.config.time;
      this.driveLocked = false; this.lastMode = 'cruise'; this.boost = false; this.brake = false;
      this.portals = []; this.vents = []; this.drones = []; this.special = new Map();   // special: cell key -> {kind, ...} for portals and vents
      this.build();
    }
    get n() { return this.config.n; } get head() { return this.body[0]; }
    get faces() { return this.config.type === 'flat' ? [0] : this.config.type === 'loop' ? [0, 1, 2, 3] : [0, 1, 2, 3, 4, 5]; }
    /* The lane the snake starts in is kept clear of everything. */
    lane(c) { return c.f === 0 && Math.abs(c.x - (this.n >> 1)) <= 1 && c.y <= 10; }
    build() {
      const n = this.n, x = n >> 1;
      for (let i = 0; i < 5; i++) this.body.push({ f: 0, x, y: 5 - i });
      if (this.config.obstacles) for (const f of this.faces) for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { const c = { f, x: a, y: b }; if (barrier(this.config.world, this.config.obstacles, n, a, b) && !this.lane(c)) this.obstacles.add(key(c)); }
      // Everything is placed only where the snake can actually get to.
      this.reach = new Set([key(this.head)]);
      for (const queue = [this.head]; queue.length;) { const c = queue.pop(); for (let d = 0; d < 4; d++) { const next = advance(c, d, n, this.config.type); if (!next) continue; const k = key(next.cell); if (!this.reach.has(k) && !this.obstacles.has(k)) { this.reach.add(k); queue.push(next.cell); } } }
      this.placePortals(); this.placeVents(); this.placeDrones();
      // A visible trail makes the first objective obvious; later nodes distribute over every face.
      for (const dy of [2, 4, 6]) this.place('pellet', { f: 0, x, y: Math.min(n - 2, 5 + dy) });
      for (let i = 0; i < 7; i++) this.spawn('pellet');
      this.spawnLetter(); this.spawn('shield'); this.spawn('booster');
    }
    /* A random cell that passes `ok`, or null. */
    pick(ok) { for (let i = 0; i < 3000; i++) { const f = this.faces[Math.floor(this.random() * this.faces.length)], c = { f, x: Math.floor(this.random() * this.n), y: Math.floor(this.random() * this.n) }; if (ok(c)) return c; } return null; }
    open(c) { const k = key(c); return this.reach.has(k) && !this.obstacles.has(k) && !this.special.has(k) && !this.lane(c) && !this.drones.some((d) => d.cells.some((x) => same(x, c))); }
    /* Open, away from the face's border, and with nothing built on the four cells around it. */
    roomy(c) { const n = this.n; return c.x > 0 && c.y > 0 && c.x < n - 1 && c.y < n - 1 && this.open(c) && DIRS.every(([dx, dy]) => this.open({ f: c.f, x: c.x + dx, y: c.y + dy })); }
    placePortals() {
      for (let i = 0; i < this.config.portals; i++) {
        const a = this.pick((c) => this.roomy(c)); if (!a) return;
        this.special.set(key(a), { kind: 'portal' });   // reserve it while the twin is chosen
        const b = this.pick((c) => this.roomy(c) && (c.f !== a.f || Math.abs(c.x - a.x) + Math.abs(c.y - a.y) >= this.n / 2));
        if (!b) { this.special.delete(key(a)); return; }
        this.special.set(key(a), { kind: 'portal', to: b, pair: i }); this.special.set(key(b), { kind: 'portal', to: a, pair: i }); this.portals.push([a, b]);
      }
    }
    placeVents() { for (let i = 0; i < this.config.vents; i++) { const c = this.pick((x) => this.open(x)); if (!c) return; const vent = { ...c, offset: this.random() * VENT.cycle }; this.vents.push(vent); this.special.set(key(c), { kind: 'vent', vent }); } }
    placeDrones() {
      let tries = 0;
      for (let i = 0; i < this.config.drones; i++) {
        const start = this.pick((c) => this.open(c)); if (!start) return;
        const [dx, dy] = DIRS[Math.floor(this.random() * 4)], cells = [start];
        for (let k = 1; k < 6; k++) { const c = { f: start.f, x: start.x + dx * k, y: start.y + dy * k }; if (c.x < 0 || c.y < 0 || c.x >= this.n || c.y >= this.n || !this.open(c)) break; cells.push(c); }
        if (cells.length < 3) { i--; if (++tries > 60) return; continue; }
        this.drones.push({ cells, i: 0, from: 0, step: 1, t: this.random() * DRONE_STEP });
      }
    }
    /* 0 = dark and safe, 1 = glowing (about to fire), 2 = firing. */
    ventState(vent) { const t = (this.elapsed + vent.offset) % VENT.cycle; return t >= VENT.on ? 2 : t >= VENT.warn ? 1 : 0; }
    droneAt(c) { return this.drones.find((d) => same(d.cells[d.i], c)); }
    free(c) { return c && this.faces.includes(c.f) && c.x >= 0 && c.y >= 0 && c.x < this.n && c.y < this.n && this.reach.has(key(c)) && !this.obstacles.has(key(c)) && !this.special.has(key(c)) && !this.body.some((b) => same(b, c)) && !this.items.has(key(c)); }
    place(type, c) { if (this.free(c)) { this.items.set(key(c), { ...c, type, letter: type === 'letter' ? WORD[this.letters] : undefined }); return true; } return false; }
    spawn(type, face) { for (let i = 0; i < 2000; i++) { const f = face === undefined ? this.faces[Math.floor(this.random() * this.faces.length)] : face, c = { f, x: Math.floor(this.random() * this.n), y: Math.floor(this.random() * this.n) }; if (this.place(type, c)) return true; } return false; }
    spawnLetter() { if (this.letters >= WORD.length) return; const h = this.head, preferred = [{ f: h.f, x: h.x + 2, y: h.y + 2 }, { f: h.f, x: h.x - 2, y: h.y + 3 }, { f: h.f, x: h.x + 3, y: h.y - 2 }].find((c) => this.free(c)); if (preferred) this.place('letter', preferred); else this.spawn('letter', h.f); }
    start() { if (this.status === 'ready' || this.status === 'paused') this.status = 'playing'; }
    pause() { if (this.status === 'playing') this.status = 'paused'; }
    turn(delta) { if (this.status !== 'playing' || this.turns.length >= 2) return false; if (delta !== 1 && delta !== -1) return false; this.turns.push(delta); return true; }
    speed() { return this.config.speed * (this.boost && this.energy > 0 ? 1.85 : this.brake && this.energy > 0 ? .5 : 1) * (this.phase > 0 ? 1.15 : 1); }
    update(dt) {
      if (this.status !== 'playing') return; dt = Math.min(dt, .1); this.elapsed += dt; this.time = Math.max(0, this.time - dt);
      if (this.time <= 0) { this.lose('REACTOR TIMEOUT'); return; }
      this.shield = Math.max(0, this.shield - dt); this.phase = Math.max(0, this.phase - dt);
      if (this.driveLocked) { if (this.energy >= 15) this.driveLocked = false; else { this.boost = false; this.brake = false; } }
      const using = (this.boost || this.brake) && this.energy > 0; this.energy = Math.max(0, Math.min(100, this.energy + (using ? (this.boost ? -27 : -19) : 15) * dt));
      if (this.energy <= 0) { this.driveLocked = true; this.boost = false; this.brake = false; }
      const mode = this.boost ? 'turbo' : this.brake ? 'brake' : 'cruise'; if (mode !== this.lastMode) { this.lastMode = mode; this.events.push({ type: mode }); }
      for (const d of [...this.drones]) {
        d.t += dt;
        while (d.t >= DRONE_STEP) { d.t -= DRONE_STEP; if (d.i + d.step < 0 || d.i + d.step >= d.cells.length) d.step = -d.step; d.from = d.i; d.i += d.step; if (same(d.cells[d.i], this.head) && !this.danger('DRONE COLLISION', d)) return; }
      }
      this.progress += dt * this.speed(); while (this.progress >= 1 && this.status === 'playing') { this.progress--; this.step(); }
    }
    /* A hazard touched the head. The shield (or a booster's phase) absorbs it; otherwise the run is over. True if the snake lives. */
    danger(reason, drone) {
      if (this.shield > 0 || this.phase > 0) { this.shield = Math.max(0, this.shield - 2); if (drone) this.drones.splice(this.drones.indexOf(drone), 1); this.events.push({ type: 'shield-hit', cell: this.head }); return true; }
      this.lose(reason); return false;
    }
    step() {
      if (this.turns.length) this.dir = (this.dir + this.turns.shift() + 4) % 4;
      const previous = this.head, next = advance(previous, this.dir, this.n, this.config.type); if (!next) { this.hit('EDGE COLLISION'); return; }
      let c = next.cell; const gate = this.special.get(key(c)), jump = gate && gate.kind === 'portal';
      if (jump) { this.events.push({ type: 'portal', from: c, cell: gate.to }); c = gate.to; }
      const k = key(c), item = this.items.get(k), growing = item?.type === 'pellet', occupied = this.body.slice(0, growing ? this.body.length : -1).some((b) => same(b, c)), obstacle = this.obstacles.has(k);
      if (obstacle || occupied) {
        if (this.shield > 0 || this.phase > 0) { if (obstacle) this.obstacles.delete(k); if (occupied) { const idx = this.body.findIndex((b) => same(b, c)); this.body = this.body.slice(0, Math.max(1, idx)); } this.shield = Math.max(0, this.shield - 2); this.events.push({ type: 'shield-hit', cell: c, rebuilt: obstacle }); }
        else { this.lose(obstacle ? 'BARRIER COLLISION' : 'TAIL COLLISION'); return; }
      }
      this.tail = this.body[this.body.length - 1];
      this.body.unshift(c); if (!growing) this.body.pop(); this.dir = next.dir; this.moves++; this.jumped = jump;
      if (next.crossed) { this.edges++; this.events.push({ type: 'edge', face: c.f }); }
      const here = this.special.get(k);
      if (here && here.kind === 'vent' && this.ventState(here.vent) === 2 && !this.danger('VENT BLAST')) return;
      const drone = this.droneAt(c); if (drone && !this.danger('DRONE COLLISION', drone)) return;
      if (item) {
        this.items.delete(k);
        switch (item.type) {
          case 'pellet': this.score += 5; this.collected++; this.time += .7; this.spawn('pellet'); this.events.push({ type: 'pellet', cell: c, value: 5 }); break;
          case 'letter': this.letters++; this.score += 25; this.time += 3; this.events.push({ type: 'letter', cell: c, letter: item.letter, value: 25 });
            if (this.letters === 7) { this.wordBonus = true; this.score += 250; this.time += 15; this.energy = 100; this.events.push({ type: 'word', value: 250 }); } else this.spawnLetter(); break;
          case 'shield': this.shield = 12; this.score += 10; this.events.push({ type: 'shield', cell: c, value: 10 }); this.spawn('shield'); break;
          case 'booster': this.phase = 7; this.energy = 100; this.time += 8; this.score += 15; this.events.push({ type: 'booster', cell: c, value: 15 }); this.spawn('booster'); break;
        }
      }
      if (this.collected >= this.config.quota) { this.status = 'won'; const bonus = Math.ceil(this.time) * 2; this.score += bonus; this.events.push({ type: 'won', bonus }); }
    }
    hit(reason) { if (this.shield > 0 || this.phase > 0) { this.shield = Math.max(0, this.shield - 2); this.dir = (this.dir + 2) % 4; this.turns = []; this.events.push({ type: 'shield-hit', cell: this.head }); return; } this.lose(reason); }
    lose(reason) { if (this.status === 'lost') return; this.status = 'lost'; this.reason = reason; this.events.push({ type: 'lost', reason }); }
    nearestItem() { let best = null, d = Infinity; for (const item of this.items.values()) { if (item.type !== 'pellet') continue; const distance = Math.hypot(...add(world(item, this.n), mul(world(this.head, this.n), -1))); if (distance < d) { best = item; d = distance; } } return best; }
  }
  return { Game, FACES, DIRS, STAGES, WORLDS, WORD, VENT, DRONE_STEP, key, same, advance, world, direction, seeded, V: { add, mul, dot, cross, norm } };
});
