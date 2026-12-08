// Rariman core rules. Pure logic: no DOM, no three.js. Runs in the browser and in Node tests.
// Grid: x = column (0..W-1, wraps through the tunnel row), y = row (0..H-1).

// Legend: # wall · . data bit · o volt core · - house gate · B bot house · x void · _ open floor (no bit)
const HALF = [
  "#############",
  "#o...##......",
  "#.##.##.####.",
  "#.##.##.####.",
  "#............",
  "#.##.#.###.##",
  "#....#...#...",
  "####.###.#.##",
  "xxx#.#.......",
  "####.#.#####-",
  "____...#BBBBB",
  "####.#.#BBBBB",
  "xxx#.#.######",
  "####.#.......",
  "#......###.##",
  "#.##.#...#...",
  "#o.#.###.#.##",
  "##.#........_",
  "##.#.#.#####.",
  "#....#...#...",
  "#.######.#.##",
  "#............",
  "#############",
];
export const MAZE = HALF.map((row) => row + [...row.slice(0, 12)].reverse().join(""));
export const W = MAZE[0].length;
export const H = MAZE.length;

export const T = { FLOOR: 0, WALL: 1, GATE: 2, HOUSE: 3, VOID: 4 };
export const DX = [0, -1, 0, 1];
export const DY = [-1, 0, 1, 0];
export const UP = 0, LEFT = 1, DOWN = 2, RIGHT = 3;
export const rev = (d) => (d + 2) & 3;

export const GATE = { x: 12, y: 9 };
export const DOOR = { x: 12, y: 8 }; // tile just outside the gate
export const START = { x: 12, y: 17 };
export const BONUS_TILE = { x: 12, y: 13 };
export const TUNNEL_ROW = 10;

export const BOTS = [
  { id: "rugpull", name: "Rugpull", color: 0xff2d55, corner: { x: W - 2, y: -3 }, home: { x: 12, y: 10.5 }, delay: 0, blurb: "Hunts you directly." },
  { id: "frontrunner", name: "Frontrunner", color: 0xa66bff, corner: { x: 1, y: -3 }, home: { x: 12, y: 10.5 }, delay: 1.5, blurb: "Aims where you are going." },
  { id: "sandwich", name: "Sandwich", color: 0x2bffa6, corner: { x: W - 1, y: H + 1 }, home: { x: 10, y: 10.5 }, delay: 5, blurb: "Traps you between itself and Rugpull." },
  { id: "paperhands", name: "Paperhands", color: 0xe9eef7, corner: { x: 0, y: H + 1 }, home: { x: 14, y: 10.5 }, delay: 9, blurb: "Rushes in, then panics up close." },
];

export const BONUSES = [
  { id: "gas", name: "Gas Token", value: 100 },
  { id: "pass", name: "Mint Pass", value: 300 },
  { id: "gem", name: "Floor Gem", value: 500 },
  { id: "card", name: "Rare Card", value: 700 },
  { id: "diamond", name: "Diamond Hands", value: 1000 },
  { id: "crown", name: "Golden R", value: 2000 },
  { id: "genesis", name: "Genesis Drop", value: 3000 },
  { id: "legend", name: "Legendary", value: 5000 },
];

export const SCORE = { dot: 10, core: 50, bot: 200, extraLifeAt: 10000 };
export const HOP = { time: 0.62, cooldown: 4.5 };

export function tileAt(x, y) {
  if (y < 0 || y >= H) return T.VOID;
  const c = MAZE[y][((x % W) + W) % W];
  if (c === "#") return T.WALL;
  if (c === "-") return T.GATE;
  if (c === "B") return T.HOUSE;
  if (c === "x") return T.VOID;
  return T.FLOOR;
}
export const wrapX = (x) => ((x % W) + W) % W;
export const isWall = (x, y) => {
  const t = tileAt(x, y);
  return t === T.WALL || t === T.VOID;
};

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function levelTuning(level) {
  const i = Math.min(level - 1, 12);
  return {
    player: 7.4 + i * 0.16,
    bot: 6.8 + i * 0.22,
    fright: Math.max(1.6, 7.5 - i * 0.6),
    frightSpeed: 4.1 + i * 0.08,
    tunnel: 3.6 + i * 0.1,
    eyes: 15,
    release: Math.max(0.35, 1 - i * 0.07),
    schedule: level === 1
      ? [7, 20, 7, 20, 5, 20, 5, Infinity]
      : level < 5
        ? [7, 20, 7, 20, 5, 1033, 1 / 60, Infinity]
        : [5, 20, 5, 20, 5, 1037, 1 / 60, Infinity],
  };
}

export class Engine {
  constructor(seed = Date.now()) {
    this.rand = rng(seed);
    this.phase = "ready";
    this.paused = false;
    this.score = 0;
    this.level = 1;
    this.lives = 3;
    this.nextLife = SCORE.extraLifeAt;
    this.events = [];
    this.auto = false;
    this.time = 0;
    this.newLevel(true);
  }

  // ---------- setup ----------
  newGame() {
    this.score = 0;
    this.level = 1;
    this.lives = 3;
    this.nextLife = SCORE.extraLifeAt;
    this.newLevel(true);
    this.setPhase("intro", 2.4);
  }

  newLevel(fresh = false) {
    this.dots = new Uint8Array(W * H);
    this.dotsLeft = 0;
    this.dotsTotal = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const c = MAZE[y][x];
        if (c === "." || c === "o") {
          this.dots[y * W + x] = c === "o" ? 2 : 1;
          this.dotsLeft++;
        }
      }
    this.dotsTotal = this.dotsLeft;
    this.eatenThisLevel = 0;
    this.bonus = null;
    this.bonusSpawns = 0;
    this.tune = levelTuning(this.level);
    this.resetActors();
    if (!fresh) this.emit("level", { level: this.level });
  }

  resetActors() {
    this.player = { x: START.x, y: START.y, d: LEFT, want: LEFT, t: 0.5, moving: true, hop: 0, hopCd: 0, alive: true, face: LEFT };
    // start halfway between two tiles, like a fresh arcade cab
    this.player.x = START.x;
    this.player.t = 0;
    this.player.moving = false;
    this.bots = BOTS.map((b, i) => ({
      ...b,
      index: i,
      state: i === 0 ? "active" : "house",
      x: i === 0 ? DOOR.x : Math.round(b.home.x),
      y: i === 0 ? DOOR.y : 11,
      px: i === 0 ? DOOR.x : b.home.x,
      py: i === 0 ? DOOR.y : b.home.y,
      d: LEFT,
      t: 0,
      fright: false,
      flash: false,
      reverse: false,
      wait: b.delay * this.tune.release,
      path: null,
      bob: i * 1.3,
      target: { x: 0, y: 0 },
    }));
    this.modeIndex = 0;
    this.modeTime = this.tune.schedule[0];
    this.mode = "scatter";
    this.frightTime = 0;
    this.chain = 0;
  }

  setPhase(phase, timer = 0) {
    this.phase = phase;
    this.phaseTimer = timer;
    this.emit("phase", { phase });
  }

  emit(type, data = {}) {
    this.events.push({ type, ...data });
  }

  drain() {
    const out = this.events;
    this.events = [];
    return out;
  }

  // ---------- input ----------
  steer(d) {
    if (d < 0 || d > 3) return;
    this.player.want = d;
  }

  hop() {
    const p = this.player;
    if (this.phase !== "play" || this.paused || p.hop > 0 || p.hopCd > 0) return false;
    p.hop = HOP.time;
    p.hopCd = HOP.cooldown;
    this.emit("hop");
    return true;
  }

  playable() {
    return this.phase === "play" && !this.paused;
  }

  // ---------- geometry helpers ----------
  open(x, y, d, who = "player") {
    const nx = wrapX(x + DX[d]);
    const ny = y + DY[d];
    const t = tileAt(nx, ny);
    if (t === T.WALL || t === T.VOID) return false;
    if (t === T.GATE || t === T.HOUSE) return who === "house";
    return true;
  }

  pos(a) {
    // world position in tile units (x may sit between W-1 and W while crossing the tunnel)
    return { x: a.x + DX[a.d] * a.t, y: a.y + DY[a.d] * a.t };
  }

  // ---------- main tick ----------
  update(dt) {
    dt = Math.max(0, Math.min(dt, 1 / 20));
    this.time += dt;
    if (this.paused) return;
    switch (this.phase) {
      case "intro":
        this.animateHouse(dt);
        if ((this.phaseTimer -= dt) <= 0) this.setPhase("play");
        return;
      case "play":
        this.step(dt);
        return;
      case "dying":
        if ((this.phaseTimer -= dt) <= 0) {
          if (this.lives <= 0) {
            this.setPhase("over");
            this.emit("gameover", { score: this.score, level: this.level });
          } else {
            this.resetActors();
            this.setPhase("intro", 1.6);
          }
        }
        return;
      case "clear":
        if ((this.phaseTimer -= dt) <= 0) {
          this.level++;
          this.newLevel();
          this.setPhase("intro", 1.8);
        }
        return;
      default:
        return;
    }
  }

  step(dt) {
    const p = this.player;
    if (p.hop > 0) p.hop = Math.max(0, p.hop - dt);
    if (p.hopCd > 0) p.hopCd = Math.max(0, p.hopCd - dt);

    // global mode clock (frozen while bots are frightened)
    if (this.frightTime > 0) {
      this.frightTime -= dt;
      const flash = this.frightTime < 2;
      for (const b of this.bots) b.flash = b.fright && flash;
      if (this.frightTime <= 0) {
        this.frightTime = 0;
        for (const b of this.bots) b.fright = b.flash = false;
        this.emit("frightEnd");
      }
    } else if ((this.modeTime -= dt) <= 0) {
      this.modeIndex = Math.min(this.modeIndex + 1, this.tune.schedule.length - 1);
      this.modeTime = this.tune.schedule[this.modeIndex];
      this.mode = this.modeIndex % 2 === 0 ? "scatter" : "chase";
      for (const b of this.bots) if (b.state === "active") b.reverse = true;
      this.emit("mode", { mode: this.mode });
    }

    if (this.auto) this.autopilot();
    this.movePlayer(dt);
    if (this.phase !== "play") return;
    for (const b of this.bots) this.moveBot(b, dt);
    this.collide();

    if (this.bonus && (this.bonus.time -= dt) <= 0) {
      this.bonus = null;
      this.emit("bonusGone");
    }
  }

  // ---------- player ----------
  movePlayer(dt) {
    const p = this.player;
    const inTunnel = p.y === TUNNEL_ROW && (p.x <= 3 || p.x >= W - 4);
    let dist = this.tune.player * (this.frightTime > 0 ? 1.08 : 1) * (inTunnel ? 0.92 : 1) * dt;
    let guard = 0;
    while (dist > 1e-6 && guard++ < 8) {
      if (!p.moving) {
        if (this.open(p.x, p.y, p.want)) p.d = p.want;
        else if (!this.open(p.x, p.y, p.d)) break;
        p.moving = true;
      }
      if (p.want === rev(p.d) && p.t > 0) {
        // instant reversal mid-corridor
        p.x = wrapX(p.x + DX[p.d]);
        p.y += DY[p.d];
        p.d = p.want;
        p.t = 1 - p.t;
      }
      const stepLen = Math.min(dist, 1 - p.t);
      p.t += stepLen;
      dist -= stepLen;
      if (p.t >= 1 - 1e-6) {
        p.x = wrapX(p.x + DX[p.d]);
        p.y += DY[p.d];
        p.t = 0;
        if (p.x === 0 && p.d === LEFT) this.emit("warp", { side: "left" });
        if (p.x === W - 1 && p.d === RIGHT) this.emit("warp", { side: "right" });
        this.eat(p.x, p.y);
        if (this.phase !== "play") return;
        if (p.want !== p.d && this.open(p.x, p.y, p.want)) p.d = p.want;
        else if (!this.open(p.x, p.y, p.d)) {
          p.moving = false;
          break;
        }
      }
    }
    p.face = p.d;
  }

  eat(x, y) {
    const i = y * W + x;
    const kind = this.dots[i];
    if (kind) {
      this.dots[i] = 0;
      this.dotsLeft--;
      this.eatenThisLevel++;
      if (kind === 2) {
        this.addScore(SCORE.core);
        this.emit("core", { x, y });
        this.frighten();
      } else {
        this.addScore(SCORE.dot);
        this.emit("dot", { x, y });
      }
      if ((this.eatenThisLevel === 70 || this.eatenThisLevel === 170) && !this.bonus) this.spawnBonus();
      if (this.dotsLeft <= 0) {
        this.bonus = null;
        this.setPhase("clear", 2.8);
        this.emit("clear", { level: this.level });
        return;
      }
    }
    if (this.bonus && x === this.bonus.x && y === this.bonus.y) {
      const value = this.bonus.value;
      this.addScore(value);
      this.emit("bonusEat", { x, y, value, name: this.bonus.name, id: this.bonus.id });
      this.bonus = null;
    }
  }

  spawnBonus() {
    const def = BONUSES[Math.min(this.level - 1 + this.bonusSpawns, BONUSES.length - 1)];
    this.bonusSpawns++;
    this.bonus = { ...def, x: BONUS_TILE.x, y: BONUS_TILE.y, time: 9.5 + this.rand() };
    this.emit("bonusSpawn", { ...this.bonus });
  }

  addScore(n) {
    this.score += n;
    if (this.score >= this.nextLife) {
      this.nextLife += SCORE.extraLifeAt * 2;
      if (this.lives < 6) {
        this.lives++;
        this.emit("extraLife", { lives: this.lives });
      }
    }
  }

  frighten() {
    this.chain = 0;
    this.frightTime = this.tune.fright;
    let any = false;
    for (const b of this.bots) {
      if (b.state === "eaten") continue;
      b.fright = true;
      b.flash = false;
      if (b.state === "active") b.reverse = true;
      any = true;
    }
    if (any) this.emit("fright", { time: this.frightTime });
  }

  // ---------- bots ----------
  botTarget(b) {
    const p = this.player;
    if (b.state === "eaten") return DOOR;
    if (this.mode === "scatter") return b.corner;
    const pd = p.moving ? p.d : p.face;
    switch (b.id) {
      case "rugpull":
        return { x: p.x, y: p.y };
      case "frontrunner":
        return { x: p.x + DX[pd] * 4, y: p.y + DY[pd] * 4 };
      case "sandwich": {
        const r = this.bots[0];
        const ax = p.x + DX[pd] * 2, ay = p.y + DY[pd] * 2;
        return { x: ax * 2 - r.x, y: ay * 2 - r.y };
      }
      case "paperhands": {
        const dx = p.x - b.x, dy = p.y - b.y;
        return dx * dx + dy * dy > 64 ? { x: p.x, y: p.y } : b.corner;
      }
      default:
        return { x: p.x, y: p.y };
    }
  }

  botSpeed(b) {
    if (b.state === "eaten") return this.tune.eyes;
    if (b.y === TUNNEL_ROW && (b.x <= 4 || b.x >= W - 5)) return this.tune.tunnel;
    if (b.fright) return this.tune.frightSpeed;
    let s = this.tune.bot;
    // Rugpull speeds up as the board empties.
    if (b.id === "rugpull") {
      if (this.dotsLeft < 20) s *= 1.1;
      else if (this.dotsLeft < 50) s *= 1.05;
    }
    return s;
  }

  chooseDir(b) {
    const options = [];
    for (let d = 0; d < 4; d++) {
      if (d === rev(b.d)) continue;
      if (this.open(b.x, b.y, d, "bot")) options.push(d);
    }
    if (!options.length) return rev(b.d);
    if (b.fright && b.state === "active") return options[Math.floor(this.rand() * options.length)];
    const tgt = this.botTarget(b);
    b.target = tgt;
    let best = options[0], bestD = Infinity;
    for (const d of options) {
      const nx = b.x + DX[d], ny = b.y + DY[d];
      const dd = (nx - tgt.x) ** 2 + (ny - tgt.y) ** 2;
      if (dd < bestD - 1e-9) {
        bestD = dd;
        best = d;
      }
    }
    return best;
  }

  animateHouse(dt) {
    for (const b of this.bots) if (b.state === "house") b.bob += dt * 3;
  }

  moveBot(b, dt) {
    b.bob += dt * 3;
    if (b.state === "house") {
      if ((b.wait -= dt) <= 0) {
        b.state = "leaving";
        b.path = [{ x: GATE.x, y: b.py }, { x: GATE.x, y: DOOR.y }];
      }
      b.target = { x: b.px, y: b.py };
      return;
    }
    if (b.state === "leaving" || b.state === "entering") {
      const sp = (b.state === "entering" ? 7 : 3.6) * dt;
      let left = sp;
      while (left > 0 && b.path.length) {
        const wp = b.path[0];
        const dx = wp.x - b.px, dy = wp.y - b.py;
        const len = Math.hypot(dx, dy);
        if (len <= left) {
          b.px = wp.x;
          b.py = wp.y;
          left -= len;
          b.path.shift();
        } else {
          b.px += (dx / len) * left;
          b.py += (dy / len) * left;
          left = 0;
        }
        if (Math.abs(dx) > Math.abs(dy)) b.d = dx < 0 ? LEFT : RIGHT;
        else if (len > 0) b.d = dy < 0 ? UP : DOWN;
      }
      if (!b.path.length) {
        if (b.state === "leaving") {
          b.state = "active";
          b.x = DOOR.x;
          b.y = DOOR.y;
          b.t = 0;
          b.d = this.rand() < 0.5 ? LEFT : RIGHT;
          b.reverse = false;
        } else {
          b.state = "leaving";
          b.fright = b.flash = false;
          b.path = [{ x: GATE.x, y: DOOR.y }];
        }
      }
      return;
    }
    // grid movement: active or eaten
    let dist = this.botSpeed(b) * dt;
    let guard = 0;
    while (dist > 1e-6 && guard++ < 8) {
      const stepLen = Math.min(dist, 1 - b.t);
      b.t += stepLen;
      dist -= stepLen;
      if (b.t >= 1 - 1e-6) {
        b.x = wrapX(b.x + DX[b.d]);
        b.y += DY[b.d];
        b.t = 0;
        if (b.state === "eaten" && b.x === DOOR.x && b.y === DOOR.y) {
          b.state = "entering";
          b.px = b.x;
          b.py = b.y;
          b.path = [{ x: GATE.x, y: 10.5 }];
          return;
        }
        if (b.reverse) {
          b.reverse = false;
          b.d = rev(b.d);
          if (!this.open(b.x, b.y, b.d, "bot")) b.d = this.chooseDir(b);
        } else b.d = this.chooseDir(b);
      }
    }
    const pp = this.pos(b);
    b.px = pp.x;
    b.py = pp.y;
  }

  collide() {
    const p = this.player;
    const pp = this.pos(p);
    for (const b of this.bots) {
      if (b.state === "eaten" || b.state === "entering") continue;
      if (b.state === "house") continue;
      let dx = Math.abs(pp.x - b.px);
      if (dx > W / 2) dx = W - dx;
      const dy = pp.y - b.py;
      if (dx * dx + dy * dy > 0.42) continue;
      if (b.fright) {
        const value = SCORE.bot * 2 ** this.chain;
        this.chain = Math.min(this.chain + 1, 3);
        this.addScore(value);
        b.fright = b.flash = false;
        b.state = "eaten";
        b.reverse = false;
        this.emit("botEaten", { id: b.id, x: b.px, y: b.py, value, color: b.color });
      } else if (p.hop > 0) {
        if (!b.hopped) {
          b.hopped = true;
          this.addScore(20);
          this.emit("vault", { id: b.id, x: b.px, y: b.py });
        }
      } else {
        this.lives--;
        p.alive = false;
        this.frightTime = 0;
        for (const o of this.bots) o.fright = o.flash = false;
        this.setPhase("dying", 2.1);
        this.emit("death", { x: pp.x, y: pp.y, by: b.id, lives: this.lives });
        return;
      }
    }
    for (const b of this.bots) if (b.hopped && p.hop <= 0) b.hopped = false;
  }

  // ---------- autopilot (attract mode / promo capture) ----------
  threatMap() {
    // multi-source BFS: how many steps each hunting bot needs to reach every tile
    const dist = new Int16Array(W * H).fill(999);
    const q = [];
    for (const b of this.bots) {
      if (b.state !== "active" || b.fright) continue;
      const bx = wrapX(Math.round(b.px)), by = Math.round(b.py);
      if (isWall(bx, by)) continue;
      dist[by * W + bx] = 0;
      q.push(bx, by);
      // the tile it is heading into is threatened immediately as well
      const nx = wrapX(b.x + DX[b.d]), ny = b.y + DY[b.d];
      if (!isWall(nx, ny) && dist[ny * W + nx] > 0) {
        dist[ny * W + nx] = 0;
        q.push(nx, ny);
      }
    }
    for (let i = 0; i < q.length; i += 2) {
      const x = q[i], y = q[i + 1], d0 = dist[y * W + x];
      for (let d = 0; d < 4; d++) {
        if (!this.open(x, y, d, "bot")) continue;
        const nx = wrapX(x + DX[d]), ny = y + DY[d], k = ny * W + nx;
        if (dist[k] <= d0 + 1) continue;
        dist[k] = d0 + 1;
        q.push(nx, ny);
      }
    }
    return dist;
  }

  autopilot() {
    const p = this.player;
    const threat = this.threatMap();
    const ratio = this.tune.bot / this.tune.player;
    // the decision is always made for the tile the droid is about to stand on
    const moving = p.moving && p.t > 0;
    const sx = moving ? wrapX(p.x + DX[p.d]) : p.x;
    const sy = moving ? p.y + DY[p.d] : p.y;
    const lead = moving ? 1 - p.t : 0;
    const safe = (k, steps) => threat[k] > (steps + lead) * ratio + 1.1;

    // emergency: the tile ahead is about to be taken — turn around if behind is roomier
    if (moving && threat[sy * W + sx] <= 1) {
      const behind = threat[p.y * W + p.x];
      if (behind > threat[sy * W + sx]) {
        p.want = rev(p.d);
        if (behind <= 2) this.hop();
        return;
      }
      this.hop();
    }

    const hunting = this.frightTime > 1.2;
    const seen = new Int16Array(W * H).fill(-1);
    const queue = [];
    for (let d = 0; d < 4; d++) {
      if (!this.open(sx, sy, d)) continue;
      if (moving && d === rev(p.d)) continue;
      const nx = wrapX(sx + DX[d]), ny = sy + DY[d], k = ny * W + nx;
      if (!safe(k, 1)) continue;
      seen[k] = d;
      queue.push(nx, ny, 1);
    }
    let pick = -1;
    for (let qi = 0; qi < queue.length; qi += 3) {
      const x = queue[qi], y = queue[qi + 1], steps = queue[qi + 2];
      const k = y * W + x;
      const first = seen[k];
      const prey = hunting && this.bots.some((b) => b.fright && b.state === "active" && wrapX(Math.round(b.px)) === x && Math.round(b.py) === y);
      const bonus = this.bonus && this.bonus.x === x && this.bonus.y === y;
      const core = this.dots[k] === 2;
      const coreOk = core && (threat[k] < 10 || this.dotsLeft < 16);
      if (prey || bonus || this.dots[k] === 1 || coreOk) {
        pick = first;
        break;
      }
      if (steps > 90) break;
      for (let d = 0; d < 4; d++) {
        if (!this.open(x, y, d)) continue;
        const nx = wrapX(x + DX[d]), ny = y + DY[d], nk = ny * W + nx;
        if (seen[nk] !== -1 || !safe(nk, steps + 1)) continue;
        seen[nk] = first;
        queue.push(nx, ny, steps + 1);
      }
    }
    if (pick < 0) {
      // nothing safely reachable: take the exit with the most breathing room
      let best = -1;
      for (let d = 0; d < 4; d++) {
        if (!this.open(sx, sy, d)) continue;
        const room = threat[(sy + DY[d]) * W + wrapX(sx + DX[d])] - (moving && d === rev(p.d) ? 0.5 : 0);
        if (room > best) {
          best = room;
          pick = d;
        }
      }
    }
    if (pick >= 0) p.want = pick;
  }

  dangerAt(x, y, r) {
    for (const b of this.bots) {
      if (b.state !== "active" || b.fright) continue;
      let dx = Math.abs(b.px - x);
      if (dx > W / 2) dx = W - dx;
      if (dx * dx + (b.py - y) ** 2 < r * r) return true;
    }
    return false;
  }
}
