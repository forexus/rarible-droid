// Volt Dodge rules. Pure logic (no DOM, no three.js): runs in the browser and in Node tests.
// Court: x runs along the court (team 0 on the left, x < 0), z toward the camera, y up. Metres.
import { TEAMS } from "./teams.js";

export const L = 13; // half length of the court
export const D = 6.5; // half depth
export const WALL_X = L + 3.2;
export const WALL_Z = D + 2.6;
export const MATCH_TIME = 90;
export const G_PLAYER = 21;
export const G_BALL = 14;
export const SCORE = { hitPerDmg: 10, ko: 500, catch: 100, perfect: 250, superHit: 300, win: 3000, perSecond: 20, perHp: 10, champion: 10000 };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const len2 = (x, z) => Math.hypot(x, z);

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/** Difficulty per opponent rung (0 = first match). */
export function aiLevel(rung) {
  const k = Math.min(rung, 5) / 5;
  return { catch: 0.55 + k * 0.4, dodge: 0.5 + k * 0.4, react: 0.42 - k * 0.2, aggro: 0.5 + k * 0.4, superUse: 0.6 + k * 0.4, accuracy: 0.7 + k * 0.3 };
}

export class Match {
  /**
   * @param {object} o  teams: [teamIdLeft, teamIdRight]; human: 0 | 1 | null; rung: ladder rung for AI strength; seed
   */
  constructor({ teams = ["volts", "prism"], human = 0, rung = 0, seed = 1 } = {}) {
    this.rand = rng(seed);
    this.teams = teams.map((id, side) => {
      const def = TEAMS.find((t) => t.id === id) || TEAMS[side];
      return { side, def, meter: 0, superArmed: false };
    });
    this.human = human;
    this.ai = [aiLevel(human === 0 ? 3 : rung), aiLevel(human === 1 ? 3 : rung)];
    if (human === 0) this.ai[1] = aiLevel(rung);
    if (human === 1) this.ai[0] = aiLevel(rung);
    this.events = [];
    this.time = 0;
    this.clock = MATCH_TIME;
    this.phase = "intro";
    this.phaseTimer = 3.2;
    this.paused = false;
    this.slow = 0;
    this.score = [0, 0];
    this.stats = { hits: 0, catches: 0, perfects: 0, kos: 0, supers: 0, superHits: 0 };
    this.move = { x: 0, z: 0, dash: false };
    this.players = [];
    for (const side of [0, 1]) {
      const def = this.teams[side].def;
      def.players.forEach((pd, i) => {
        const out = i === 3;
        const dir = side === 0 ? 1 : -1;
        const home = out ? { x: dir * (L + 1.4), z: 0 } : { x: -dir * (L * [0.32, 0.58, 0.58][i]), z: [0, -3.4, 3.4][i] };
        this.players.push({
          id: this.players.length, side, idx: i, def: pd, out, dir,
          x: home.x, z: home.z, y: 0, vx: 0, vz: 0, vy: 0, home,
          hp: pd.hp, maxHp: pd.hp, face: out ? -dir : dir, heading: (out ? -dir : dir) > 0 ? Math.PI / 2 : -Math.PI / 2, state: "idle", t: 0, air: false, holding: false,
          catchT: -1, dodgeT: -1, dodgeCd: 0, stun: 0, invuln: 0, ko: false, gone: false,
          ai: { think: 0, plan: null, decided: -1, target: null, wander: 0 },
          anim: 0,
        });
      });
    }
    this.ball = { state: "free", x: 0, y: 0.35, z: 0, vx: 0, vy: 0, vz: 0, owner: -1, team: -1, kind: "normal", superId: null, target: -1, t: 0, dead: false, id: 0, decoys: [], phaseHops: 0 };
    this.controlled = this.human != null ? this.infield(this.human)[0].id : -1;
    this.lastHolder = -1;
    this.emit("intro");
  }

  // ------------------------------------------------------------------ helpers
  emit(type, data = {}) {
    this.events.push({ ...data, type });
  }
  drain() {
    const e = this.events;
    this.events = [];
    return e;
  }
  infield(side) {
    return this.players.filter((p) => p.side === side && !p.out);
  }
  alive(side) {
    return this.players.filter((p) => p.side === side && !p.out && !p.ko);
  }
  outfielder(side) {
    return this.players.find((p) => p.side === side && p.out);
  }
  holder() {
    return this.ball.state === "held" ? this.players[this.ball.owner] : null;
  }
  playing() {
    return this.phase === "play" && !this.paused;
  }

  /** Where a player may stand. */
  bounds(p) {
    const zr = WALL_Z - 0.25;
    if (p.out) return p.dir > 0 ? { x0: L + 0.45, x1: WALL_X - 0.25, z0: -zr, z1: zr } : { x0: -WALL_X + 0.25, x1: -L - 0.45, z0: -zr, z1: zr };
    // infielders may chase a loose ball out to the side walls, never over the centre or back line
    const chasing = this.ball.state === "free" && this.canReach(p, this.ball.x, this.ball.z);
    const zi = chasing || p.holding ? zr : D - 0.3;
    return p.side === 0 ? { x0: -L + 0.35, x1: -0.45, z0: -zi, z1: zi } : { x0: 0.45, x1: L - 0.35, z0: -zi, z1: zi };
  }

  /** Can this player pick up a ball lying at (x, z)? */
  canReach(p, x, z) {
    if (p.ko) return false;
    if (p.out) return Math.sign(x) === p.dir && Math.abs(x) > L - 0.1;
    return (p.side === 0 ? x < 0.3 && x > -L + 0.1 : x > -0.3 && x < L - 0.1) && Math.abs(z) < WALL_Z;
  }

  // ------------------------------------------------------------------ human input
  setMove(x, z, dash) {
    this.move.x = x;
    this.move.z = z;
    this.move.dash = dash;
  }

  /** a: "throw" | "pass" | "jump" — "throw" also catches and "pass" also dodges when not holding the ball. */
  act(a) {
    if (!this.playing() || this.human == null) return;
    const p = this.players[this.controlled];
    if (!p || p.ko || p.stun > 0 || ["hit", "down", "ko"].includes(p.state)) return;
    if (a === "jump") return this.jump(p);
    if (p.holding) {
      if (a === "throw") return this.startThrow(p, this.pickTarget(p));
      if (a === "pass") return this.startPass(p, this.passTarget(p));
    } else {
      if (a === "throw") return this.startCatch(p);
      if (a === "pass") return this.startDodge(p);
    }
  }

  // ------------------------------------------------------------------ actions
  jump(p) {
    if (p.air || p.ko || p.stun > 0 || ["throw", "super", "hit", "down"].includes(p.state)) return false;
    p.vy = 7.6;
    p.air = true;
    this.emit("jump", { id: p.id });
    return true;
  }

  startCatch(p) {
    if (p.holding || p.catchT >= 0 || p.air && p.state === "throw") return;
    p.catchT = 0;
    p.state = "catch";
    p.t = 0;
  }

  startDodge(p) {
    if (p.holding || p.dodgeCd > 0) return;
    p.dodgeT = 0;
    p.dodgeCd = 0.75;
    p.state = "dodge";
    p.t = 0;
    this.emit("dodgeMove", { id: p.id });
  }

  pickTarget(p) {
    const foes = this.alive(1 - p.side);
    if (!foes.length) return -1;
    // aim at the foe closest to the line of the throw, preferring the weakest
    let best = foes[0], bs = Infinity;
    for (const f of foes) {
      const d = len2(f.x - p.x, f.z - p.z);
      const s = d + (f.hp / f.maxHp) * 4 - (p.face === Math.sign(f.x - p.x) ? 3 : 0);
      if (s < bs) {
        bs = s;
        best = f;
      }
    }
    return best.id;
  }

  passTarget(p) {
    const mates = this.players.filter((m) => m.side === p.side && m.id !== p.id && !m.ko);
    if (!mates.length) return -1;
    if (p.out) return mates.filter((m) => !m.out).sort((a, b) => len2(a.x - p.x, a.z - p.z) - len2(b.x - p.x, b.z - p.z))[0]?.id ?? -1;
    // infield: pass to the outfielder if the move stick points forward, else the nearest teammate
    const out = this.outfielder(p.side);
    const forward = this.move.x * p.dir > 0.3 || this.human !== p.side;
    if (out && forward) return out.id;
    const ins = mates.filter((m) => !m.out);
    return (ins.length ? ins : mates).sort((a, b) => len2(a.x - p.x, a.z - p.z) - len2(b.x - p.x, b.z - p.z))[0].id;
  }

  /** Begin a throw. Kind is decided at release: dash, jump or standing; super when the meter is full. */
  startThrow(p, target) {
    if (!p.holding || ["throw", "super"].includes(p.state) || target < 0) return false;
    const dashing = (this.isDashing(p) || p.ai.dashing) && !p.air;
    const team = this.teams[p.side];
    const wantSuper = team.meter >= 100 && (dashing || p.air) && (p.side !== this.human || this.superOk !== false);
    p.state = wantSuper ? "super" : "throw";
    p.t = 0;
    p.throwInfo = { target, dashing, air: p.air, super: wantSuper };
    if (wantSuper) {
      team.meter = 0;
      this.slow = 0.55;
      this.emit("superStart", { id: p.id, side: p.side, superId: team.def.super.id, name: team.def.super.name });
    }
    p.windup = wantSuper ? 0.42 : p.air ? 0.08 : 0.14;
    if (p.air && wantSuper) p.vy = Math.max(p.vy, 1.5); // hang at the apex for the super
    return true;
  }

  startPass(p, target) {
    if (!p.holding || target < 0 || ["throw", "super"].includes(p.state)) return false;
    const r = this.players[target];
    this.release(p);
    const b = this.ball;
    const T = clamp(len2(r.x - p.x, r.z - p.z) / 16, 0.35, 0.9);
    Object.assign(b, { state: "pass", owner: -1, team: p.side, target: r.id, t: 0, kind: "pass", dead: false, flightT: T });
    b.vx = (r.x - b.x) / T;
    b.vz = (r.z - b.z) / T;
    b.vy = (1.3 - b.y) / T + 0.5 * G_BALL * T;
    p.state = "throw";
    p.t = 0;
    p.windup = -1;
    this.addMeter(p.side, 4);
    this.emit("pass", { from: p.id, to: r.id });
    return true;
  }

  release(p) {
    p.holding = false;
    const b = this.ball;
    b.x = p.x + p.face * 0.45;
    b.y = p.y + 1.45;
    b.z = p.z;
    b.owner = -1;
    this.lastHolder = p.id;
  }

  isDashing(p) {
    if (p.side === this.human && p.id === this.controlled) return this.move.dash && (Math.abs(this.move.x) > 0.2 || Math.abs(this.move.z) > 0.2);
    return !!p.ai.dashing;
  }

  /** The ball leaves the hand. */
  launch(p) {
    const info = p.throwInfo;
    const tgt = this.players[info.target];
    if (!tgt || tgt.ko) {
      info.target = this.pickTarget(p);
    }
    const t = this.players[info.target] || tgt;
    this.release(p);
    const b = this.ball;
    const kind = info.super ? "super" : info.air ? "jump" : info.dashing ? "dash" : "normal";
    const speed = { normal: 17, dash: 24, jump: 21, super: 27 }[kind] * (0.9 + p.def.pow * 0.1);
    const superId = info.super ? this.teams[p.side].def.super.id : null;
    Object.assign(b, { state: "flight", team: p.side, target: t ? t.id : -1, t: 0, kind, superId, dead: false, thrower: p.id, speed, power: p.def.pow, decoys: [], phaseHops: 0, id: b.id + 1, hitIds: [] });
    const tx = t ? t.x : p.x + p.dir * 10, tz = t ? t.z : p.z;
    const ty = t ? t.y + 1.15 : 1.1;
    const dist = len2(tx - b.x, tz - b.z);
    let T = dist / speed;
    if (superId === "comet") T = dist / speed + 0.45;
    b.vx = ((tx - b.x) / dist) * speed;
    b.vz = ((tz - b.z) / dist) * speed;
    b.vy = (ty - b.y) / T + 0.5 * G_BALL * 0.35 * T;
    if (superId === "crusher") {
      b.vy = 13;
      b.vx *= 0.45;
      b.vz *= 0.45;
    }
    if (superId === "comet") {
      b.cometHold = 0.42;
      b.vx *= 0.08;
      b.vz *= 0.08;
      b.vy = 0.6;
    }
    if (superId === "split") {
      // two light shards toward other foes (or the same one from another angle)
      const foes = this.alive(1 - p.side).filter((f) => f.id !== b.target);
      for (let k = 0; k < 2; k++) {
        const f = foes[k] || t;
        if (!f) continue;
        const dx = f.x - b.x, dz = f.z - b.z + (k ? 2 : -2) * (foes[k] ? 0 : 1), d2 = len2(dx, dz);
        b.decoys.push({ x: b.x, y: b.y, z: b.z, vx: (dx / d2) * speed * 0.95, vz: (dz / d2) * speed * 0.95, vy: (f.y + 1.1 - b.y) / (d2 / speed), target: f.id, alive: true, t: 0 });
      }
    }
    if (superId === "phase") b.phaseNext = 0.12;
    p.state = "throw";
    p.t = 0.14;
    p.windup = -1;
    if (kind === "super") this.stats.supers += p.side === this.human ? 1 : 0;
    this.emit("throw", { id: p.id, kind, superId, side: p.side, target: b.target });
  }

  addMeter(side, n) {
    const t = this.teams[side];
    const before = t.meter;
    t.meter = clamp(t.meter + n, 0, 100);
    if (before < 100 && t.meter >= 100) this.emit("superReady", { side });
  }

  addScore(side, n) {
    this.score[side] += n;
  }

  // ------------------------------------------------------------------ tick
  update(dt) {
    dt = Math.max(0, Math.min(dt, 1 / 20));
    if (this.paused) return;
    this.time += dt;
    if (this.slow > 0) {
      this.slow -= dt;
      dt *= 0.3;
    }
    switch (this.phase) {
      case "intro":
        if ((this.phaseTimer -= dt) <= 0) this.kickoff();
        this.animate(dt);
        return;
      case "play":
        this.clock = Math.max(0, this.clock - dt);
        this.step(dt);
        if (this.clock <= 0 && this.phase === "play") this.timeUp();
        return;
      case "end":
        this.animate(dt);
        this.stepBall(dt);
        return;
      default:
        return;
    }
  }

  kickoff() {
    this.phase = "play";
    // jump ball: tossed up at the centre line, slightly toward a random side
    const b = this.ball;
    Object.assign(b, { state: "free", owner: -1, x: (this.rand() - 0.5) * 0.6, y: 2.5, z: 0, vx: (this.rand() < 0.5 ? -1 : 1) * 1.4, vy: 6.5, vz: (this.rand() - 0.5) * 2, dead: true, team: -1 });
    this.emit("whistle");
    this.emit("phase", { phase: "play" });
  }

  timeUp() {
    const hp = [0, 1].map((s) => this.alive(s).reduce((a, p) => a + p.hp, 0));
    if (hp[0] === hp[1]) {
      this.clock = 15;
      this.emit("suddenDeath");
      return;
    }
    this.finish(hp[0] > hp[1] ? 0 : 1, "time");
  }

  finish(winner, how) {
    this.phase = "end";
    this.winner = winner;
    const s = this.human;
    if (s != null && winner === s) {
      const hpLeft = this.alive(s).reduce((a, p) => a + p.hp, 0);
      this.addScore(s, SCORE.win + Math.round(this.clock) * SCORE.perSecond + hpLeft * SCORE.perHp);
    }
    for (const p of this.players) if (p.side === winner && !p.ko) p.state = "win";
    this.emit("end", { winner, how });
  }

  step(dt) {
    for (const p of this.players) this.stepPlayer(p, dt);
    this.chooseControl();
    for (const p of this.players) if (!(p.side === this.human && p.id === this.controlled)) this.think(p, dt);
    this.stepBall(dt);
  }

  animate(dt) {
    for (const p of this.players) {
      p.anim += dt;
      if (p.air) this.physics(p, dt);
    }
  }

  physics(p, dt) {
    if (p.air) {
      p.y += p.vy * dt;
      p.vy -= G_PLAYER * dt;
      if (p.y <= 0) {
        p.y = 0;
        p.vy = 0;
        p.air = false;
        this.emit("land", { id: p.id });
      }
    }
  }

  stepPlayer(p, dt) {
    p.anim += dt;
    p.t += dt;
    if (p.gone) return;
    if (p.invuln > 0) p.invuln -= dt;
    if (p.dodgeCd > 0) p.dodgeCd -= dt;
    if (p.stun > 0) {
      p.stun -= dt;
      if (p.stun <= 0 && !p.ko) p.state = "idle";
    }
    // knockback slide
    if (Math.abs(p.vx) > 0.01 || Math.abs(p.vz) > 0.01) {
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      const f = Math.max(0, 1 - dt * 6);
      p.vx *= f;
      p.vz *= f;
    }
    this.physics(p, dt);
    if (p.ko) {
      if (p.t > 2.2) p.gone = true;
      return;
    }
    // timed states
    if (p.catchT >= 0) {
      p.catchT += dt;
      if (p.catchT > 0.34) {
        p.catchT = -1;
        if (p.state === "catch") p.state = "idle";
      }
    }
    if (p.dodgeT >= 0) {
      p.dodgeT += dt;
      if (p.dodgeT > 0.42) {
        p.dodgeT = -1;
        if (p.state === "dodge") p.state = "idle";
      }
    }
    if ((p.state === "throw" || p.state === "super") && p.windup >= 0 && p.t >= p.windup) {
      p.windup = -1;
      this.launch(p);
    } else if (p.state === "throw" && p.windup < 0 && p.t > 0.42) p.state = "idle";
    if (["hit", "down"].includes(p.state) && p.stun <= 0) p.state = "idle";
    if (p.state === "catchHold" && p.t > 0.3) p.state = "idle";

    // movement (human or AI target)
    let mx = 0, mz = 0, dash = false;
    const busy = p.stun > 0 || ["throw", "super", "hit", "down", "catchHold"].includes(p.state) || (p.state === "dodge" && p.dodgeT < 0.3);
    if (!busy) {
      if (p.side === this.human && p.id === this.controlled) {
        mx = this.move.x;
        mz = this.move.z;
        dash = this.move.dash;
      } else if (p.ai.goal) {
        const dx = p.ai.goal.x - p.x, dz = p.ai.goal.z - p.z, d = len2(dx, dz);
        if (d > 0.15) {
          mx = dx / Math.max(d, 1);
          mz = dz / Math.max(d, 1);
          const m = len2(mx, mz);
          if (m > 1) {
            mx /= m;
            mz /= m;
          }
        }
        dash = !!p.ai.dashing;
      }
    }
    const speed = p.def.spd * (dash ? 1.55 : 1) * (p.state === "catch" ? 0.4 : 1) * (p.air ? 0.6 : 1);
    if (!p.air) {
      p.mvx = mx * speed;
      p.mvz = mz * speed * 0.85;
    }
    if (busy && !p.air) {
      p.mvx = 0;
      p.mvz = 0;
    }
    p.x += (p.mvx || 0) * dt;
    p.z += (p.mvz || 0) * dt;
    const bd = this.bounds(p);
    p.x = clamp(p.x, bd.x0, bd.x1);
    p.z = clamp(p.z, bd.z0, bd.z1);
    p.moving = len2(p.mvx || 0, p.mvz || 0) > 0.3;
    p.dashing = dash && p.moving;
    if (!["throw", "super", "hit", "down", "ko"].includes(p.state)) {
      // Face the way you're walking, including a full turn when you head to the far side.
      if (p.moving) {
        p.heading = Math.atan2(p.mvx, p.mvz || (p.mvx >= 0 ? 0.0001 : -0.0001));
        if (Math.abs(p.mvx) >= Math.abs(p.mvz) * 0.55) p.face = p.mvx >= 0 ? 1 : -1;
      } else if (p.out) {
        p.face = -p.dir;
        p.heading = p.face > 0 ? Math.PI / 2 : -Math.PI / 2;
      } else if (p.holding) {
        p.face = p.dir;
        p.heading = p.face > 0 ? Math.PI / 2 : -Math.PI / 2;
      } else {
        p.face = this.ball.x >= p.x ? 1 : -1;
        p.heading = p.face > 0 ? Math.PI / 2 : -Math.PI / 2;
      }
      if (["idle", "run"].includes(p.state) || p.state === undefined) p.state = p.moving ? "run" : "idle";
    }
    // pick up a free ball
    const b = this.ball;
    if (b.state === "free" && !p.holding && !p.air && b.y < 1.2 && this.canReach(p, b.x, b.z) && len2(b.x - p.x, b.z - p.z) < 0.9 && p.stun <= 0 && !["hit", "down"].includes(p.state)) {
      this.grab(p, false);
    }
  }

  grab(p, caught, perfect = false) {
    const b = this.ball;
    b.state = "held";
    b.owner = p.id;
    b.team = p.side;
    b.dead = false;
    b.decoys = [];
    p.holding = true;
    p.holdT = 0;
    p.ai.plan = null;
    if (caught) {
      p.state = "catchHold";
      p.t = 0;
      p.catchT = -1;
      this.addMeter(p.side, perfect ? 22 : 12);
      if (p.side === this.human) {
        this.addScore(p.side, perfect ? SCORE.perfect : SCORE.catch);
        this.stats.catches++;
        if (perfect) this.stats.perfects++;
      }
      this.emit("catch", { id: p.id, perfect, x: p.x, z: p.z, side: p.side });
    } else this.emit("pickup", { id: p.id });
  }

  // ------------------------------------------------------------------ ball
  stepBall(dt) {
    const b = this.ball;
    b.t += dt;
    if (b.state === "held") {
      const p = this.players[b.owner];
      p.holdT = (p.holdT || 0) + dt;
      const raise = p.state === "throw" || p.state === "super" ? 0.35 : 0;
      b.x = p.x + p.face * 0.42;
      b.y = p.y + 1.15 + raise;
      b.z = p.z + 0.2;
      return;
    }
    if (b.state === "pass") {
      const r = this.players[b.target];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      b.vy -= G_BALL * dt;
      // gently follow the receiver
      const T = Math.max(0.05, b.flightT - b.t);
      b.vx += ((r.x - b.x) / T - b.vx) * Math.min(1, dt * 4);
      b.vz += ((r.z - b.z) / T - b.vz) * Math.min(1, dt * 4);
      if (len2(r.x - b.x, r.z - b.z) < 0.8 && Math.abs(b.y - (r.y + 1.2)) < 1.2 && !r.ko) {
        this.grab(r, false);
        this.emit("receive", { id: r.id });
      } else if (b.y < 0.2 || b.t > b.flightT + 0.6) this.loose(b, 0.3);
      return;
    }
    if (b.state === "flight") return this.stepFlight(b, dt);
    // free: bounce and roll
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.vy -= G_BALL * 1.4 * dt;
    if (b.y < 0.33) {
      b.y = 0.33;
      if (Math.abs(b.vy) > 1.8) this.emit("bounce", { x: b.x, z: b.z, v: Math.abs(b.vy) });
      b.vy = Math.abs(b.vy) > 1.8 ? -b.vy * 0.5 : 0;
      const f = Math.max(0, 1 - dt * 1.6);
      b.vx *= f;
      b.vz *= f;
    }
    this.walls(b);
    // nudge a ball that stopped in no-man's land back into play
    if (Math.abs(b.vx) + Math.abs(b.vz) < 0.2 && b.y <= 0.34 && !this.players.some((p) => this.canReach(p, b.x, b.z))) {
      b.vx = -Math.sign(b.x) * 2;
      b.vz = -Math.sign(b.z) * 1;
    }
  }

  walls(b) {
    if (Math.abs(b.x) > WALL_X) {
      b.x = Math.sign(b.x) * WALL_X;
      b.vx *= -0.6;
      this.emit("wall", { x: b.x, z: b.z });
    }
    if (Math.abs(b.z) > WALL_Z) {
      b.z = Math.sign(b.z) * WALL_Z;
      b.vz *= -0.6;
      this.emit("wall", { x: b.x, z: b.z });
    }
  }

  loose(b, up = 4) {
    b.state = "free";
    b.owner = -1;
    b.dead = true;
    b.vy = up;
    b.decoys = [];
  }

  stepFlight(b, dt) {
    const tgt = this.players[b.target];
    // super shot behaviours
    if (b.superId === "comet" && b.cometHold > 0) {
      b.cometHold -= dt;
      if (b.cometHold <= 0 && tgt) {
        const d = len2(tgt.x - b.x, tgt.z - b.z);
        const sp = b.speed * 1.55;
        b.vx = ((tgt.x - b.x) / d) * sp;
        b.vz = ((tgt.z - b.z) / d) * sp;
        b.vy = (tgt.y + 1.15 - b.y) / (d / sp);
        this.emit("cometGo", { x: b.x, y: b.y, z: b.z });
      }
    }
    if (b.superId === "crusher" && tgt && b.vy < 0 && !b.dive) {
      // at the top of the orbit: dive straight at the target
      b.dive = true;
      const T = 0.32;
      b.vx = (tgt.x - b.x) / T;
      b.vz = (tgt.z - b.z) / T;
      b.vy = (tgt.y + 0.6 - b.y) / T;
      this.emit("crusherDive", { x: b.x, y: b.y, z: b.z });
    }
    if (b.superId === "phase") {
      b.phaseNext -= dt;
      if (b.phaseNext <= 0 && b.phaseHops < 3 && tgt) {
        b.phaseHops++;
        b.phaseNext = 0.14;
        const k = b.phaseHops === 3 ? 0.55 : 0.32;
        const from = { x: b.x, y: b.y, z: b.z };
        b.x += (tgt.x - b.x) * k + (this.rand() - 0.5) * 2;
        b.z += (tgt.z - b.z) * k + (this.rand() - 0.5) * 2;
        this.emit("phaseHop", { from, to: { x: b.x, y: b.y, z: b.z } });
      }
    }
    // homing: normal throws curve a little, supers more
    if (tgt && !tgt.ko && b.superId !== "crusher" && !(b.superId === "comet" && b.cometHold > 0)) {
      const turn = { normal: 1.2, dash: 1.6, jump: 1.4, super: 3.2 }[b.kind];
      const d = len2(tgt.x - b.x, tgt.z - b.z);
      if (d > 0.5 && Math.sign(tgt.x - b.x) === Math.sign(b.vx)) {
        const sp = len2(b.vx, b.vz);
        const wx = ((tgt.x - b.x) / d) * sp, wz = ((tgt.z - b.z) / d) * sp;
        b.vx += (wx - b.vx) * Math.min(1, dt * turn);
        b.vz += (wz - b.vz) * Math.min(1, dt * turn);
      }
    }
    if (b.superId === "lance") b.wob = Math.sin(b.t * 28) * 7;
    const px = b.x;
    b.x += b.vx * dt;
    b.z += (b.vz + (b.wob || 0)) * dt;
    b.y += b.vy * dt;
    if (!(b.superId === "comet" && b.cometHold > 0) && b.superId !== "crusher") b.vy -= G_BALL * 0.35 * dt;
    else if (b.superId === "crusher" && !b.dive) b.vy -= G_BALL * dt;
    // decoy shards (prism split)
    for (const s of b.decoys) {
      if (!s.alive) continue;
      s.t += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const f = this.players[s.target];
      if (f && !f.ko && this.touches(f, s.x, s.y, s.z)) {
        s.alive = false;
        if (f.dodgeT >= 0 && f.dodgeT < 0.32) this.emit("dodged", { id: f.id });
        else this.damage(f, b, 0.55, s);
      }
      if (s.t > 2 || Math.abs(s.x) > WALL_X) s.alive = false;
    }
    // collisions with the defending team
    for (const p of this.players) {
      if (p.side === b.team || p.ko || p.out || b.hitIds.includes(p.id)) continue;
      if (!this.touches(p, b.x, b.y, b.z, px)) continue;
      // catch?
      const facing = Math.sign(b.vx) === -p.face || Math.abs(b.vx) < 2;
      const window = b.kind === "super" ? 0.18 : 0.3;
      if (p.catchT >= 0 && p.catchT <= window && facing && b.superId !== "phase") {
        const perfect = p.catchT <= 0.12;
        if (b.kind === "super" && !perfect && this.rand() < 0.5) {
          // a sloppy catch of a super still knocks you back
          this.damage(p, b, 0.35);
          return;
        }
        this.grab(p, true, perfect);
        return;
      }
      if (p.dodgeT >= 0 && p.dodgeT < 0.32) {
        b.hitIds.push(p.id);
        this.emit("dodged", { id: p.id });
        continue;
      }
      if (p.invuln > 0) continue;
      this.damage(p, b, 1);
      return;
    }
    // missed: hits the floor or a wall
    if (b.y <= 0.33) {
      b.y = 0.33;
      this.loose(b, Math.min(6, Math.abs(b.vy) * 0.45 + 1.5));
      b.vx *= 0.55;
      b.vz *= 0.55;
      this.emit("bounce", { x: b.x, z: b.z, v: 6 });
      if (b.superId === "crusher" || b.superId === "nova") this.blast(b, b.x, b.z);
    } else if (Math.abs(b.x) > WALL_X || Math.abs(b.z) > WALL_Z) {
      this.walls(b);
      this.loose(b, 2);
    }
  }

  touches(p, x, y, z, px = x) {
    const lo = p.y, hi = p.y + (p.state === "dodge" ? 1.1 : 1.95);
    if (y < lo - 0.2 || y > hi + 0.25) return false;
    // swept along x for fast balls
    const minX = Math.min(px, x) - 0.5, maxX = Math.max(px, x) + 0.5;
    return p.x >= minX && p.x <= maxX && Math.abs(p.z - z) < 0.75;
  }

  damage(p, b, mult, shard = null) {
    const thrower = this.players[b.thrower];
    const base = { normal: 7, dash: 10, jump: 9, super: 17, pass: 0 }[b.kind] || 7;
    const dmg = Math.round(base * 1.6 * (b.power || 1) * mult * (0.9 + this.rand() * 0.2));
    p.hp = Math.max(0, p.hp - dmg);
    b.hitIds.push(p.id);
    const dir = Math.sign(b.vx) || -p.dir;
    p.vx = dir * (b.kind === "super" ? 7 : 4);
    p.vz = (shard ? shard.vz : b.vz) * 0.05;
    p.catchT = -1;
    p.dodgeT = -1;
    p.state = b.kind === "super" ? "down" : "hit";
    p.t = 0;
    p.stun = b.kind === "super" ? 1.0 : 0.45;
    if (b.superId === "comet") p.stun = 1.4;
    if (b.superId === "lance") p.stun = 1.0;
    p.invuln = 0.5;
    if (p.holding) p.holding = false;
    const side = 1 - p.side;
    this.addMeter(side, 9);
    this.addMeter(p.side, 4);
    if (side === this.human) {
      this.addScore(side, dmg * SCORE.hitPerDmg + (b.kind === "super" ? SCORE.superHit : 0));
      this.stats.hits++;
      if (b.kind === "super") this.stats.superHits++;
    }
    this.emit("hit", { id: p.id, dmg, kind: b.kind, superId: b.superId, x: p.x, y: p.y + 1.1, z: p.z, by: thrower?.id, shard: !!shard });
    if (!shard) {
      // the ball pops off the victim
      this.loose(b, 5.5);
      b.vx = -dir * 3.5;
      b.vz = (this.rand() - 0.5) * 3;
      if (b.superId === "nova") this.blast(b, p.x, p.z, p.id);
    }
    if (p.hp <= 0) this.knockOut(p);
  }

  blast(b, x, z, skip = -1) {
    this.emit("blast", { x, z, superId: b.superId });
    for (const p of this.players) {
      if (p.side === b.team || p.ko || p.out || p.id === skip) continue;
      if (len2(p.x - x, p.z - z) < 3.2) this.damage(p, b, 0.5, { vz: (p.z - z) * 3 });
    }
  }

  knockOut(p) {
    p.ko = true;
    p.state = "ko";
    p.t = 0;
    p.stun = 99;
    p.vy = 6;
    p.air = true;
    if (p.side !== this.human && this.human != null) {
      this.addScore(this.human, SCORE.ko);
      this.stats.kos++;
    }
    this.slow = 0.6;
    this.emit("ko", { id: p.id, side: p.side, x: p.x, z: p.z });
    if (!this.alive(p.side).length) this.finish(1 - p.side, "ko");
  }

  // ------------------------------------------------------------------ control + AI
  chooseControl() {
    if (this.human == null) return;
    const s = this.human;
    const h = this.holder();
    if (h && h.side === s) {
      this.controlled = h.id;
      return;
    }
    const cur = this.players[this.controlled];
    const b = this.ball;
    const ins = this.alive(s);
    if (!ins.length) return;
    // a throw coming at us: control its target
    if (b.state === "flight" && b.team !== s && this.players[b.target]?.side === s && !this.players[b.target].out && !this.players[b.target].ko) {
      this.controlled = b.target;
      return;
    }
    const near = ins.slice().sort((a, c) => len2(a.x - b.x, a.z - b.z) - len2(c.x - b.x, c.z - b.z))[0];
    if (!cur || cur.ko || cur.out || (near.id !== cur.id && len2(cur.x - b.x, cur.z - b.z) - len2(near.x - b.x, near.z - b.z) > 1.6)) this.controlled = near.id;
  }

  think(p, dt) {
    if (p.ko || p.stun > 0) return;
    const A = this.ai[p.side];
    const b = this.ball;
    const ai = p.ai;
    ai.dashing = false;
    // react to an incoming throw once
    if (b.state === "flight" && b.team !== p.side && !p.out && (b.target === p.id || b.kind === "super")) {
      const dist = len2(b.x - p.x, b.z - p.z);
      const eta = dist / Math.max(4, len2(b.vx, b.vz));
      if (ai.decided !== b.id && eta < A.react + 0.12) {
        ai.decided = b.id;
        const r = this.rand();
        const catchP = p.def.cat * A.catch * (b.kind === "super" ? 0.45 : b.kind === "dash" ? 0.8 : 1) * (b.superId === "phase" ? 0 : 1);
        const dodgeP = p.def.dod * A.dodge * 0.7;
        if (r < catchP) ai.reaction = { kind: "catch", at: Math.max(0, eta - 0.09) };
        else if (r < catchP + dodgeP * (1 - catchP)) ai.reaction = { kind: "dodge", at: Math.max(0, eta - 0.16) };
        else ai.reaction = null;
      }
      if (ai.reaction && ai.decided === b.id) {
        ai.reaction.at -= dt;
        if (ai.reaction.at <= 0) {
          if (ai.reaction.kind === "catch") this.startCatch(p);
          else this.startDodge(p);
          ai.reaction = null;
        }
      }
    }
    ai.think -= dt;
    // holding the ball: run the plan
    if (p.holding) return this.thinkHolder(p, dt, A);
    if (p.out) {
      // shadow the ball along the back line
      ai.goal = { x: p.home.x, z: clamp(b.z * 0.9, -D - 1, D + 1) };
      if (b.state === "free" && this.canReach(p, b.x, b.z)) ai.goal = { x: b.x, z: b.z };
      return;
    }
    // free ball on our side: the nearest teammate fetches it
    if (b.state === "free" && this.canReach(p, b.x, b.z)) {
      const mates = this.alive(p.side).filter((m) => this.canReach(m, b.x, b.z));
      const human = p.side === this.human ? this.players[this.controlled] : null;
      const fetcher = mates.filter((m) => m !== human).sort((a, c) => len2(a.x - b.x, a.z - b.z) - len2(c.x - b.x, c.z - b.z))[0];
      const humanCloser = human && !human.ko && len2(human.x - b.x, human.z - b.z) < len2(p.x - b.x, p.z - b.z) + 0.5;
      if (fetcher === p && !humanCloser) {
        ai.goal = { x: b.x, z: b.z };
        ai.dashing = len2(b.x - p.x, b.z - p.z) > 3;
        return;
      }
    }
    // spacing: back off from an enemy holder, otherwise drift around home
    if (ai.think <= 0) {
      ai.think = 0.5 + this.rand() * 0.6;
      const h = this.holder();
      const enemyHas = h && h.side !== p.side;
      const back = enemyHas ? (h.out ? 0.45 : 0.75) : 0.5;
      const zj = (this.rand() - 0.5) * (enemyHas ? 5 : 3);
      ai.goal = { x: -p.dir * L * back + (this.rand() - 0.5) * 2, z: clamp(p.home.z * 0.8 + zj, -D + 0.6, D - 0.6) };
      if (enemyHas && Math.abs(h.z - p.z) < 1.4) ai.goal.z = clamp(p.z + (p.z > h.z ? 2.5 : -2.5), -D + 0.6, D - 0.6);
    }
  }

  thinkHolder(p, dt, A) {
    const ai = p.ai;
    const team = this.teams[p.side];
    if (["throw", "super", "catchHold"].includes(p.state)) return;
    if (!ai.plan) {
      const r = this.rand();
      const superReady = team.meter >= 100 && this.rand() < A.superUse;
      ai.planT = 0;
      ai.target = this.pickTarget(p);
      if (p.out) ai.plan = r < 0.25 ? "pass" : "throw";
      else if (superReady) ai.plan = this.rand() < 0.5 ? "dashSuper" : "jumpSuper";
      else if (r < 0.18) ai.plan = "pass";
      else if (r < 0.55) ai.plan = "dash";
      else if (r < 0.8) ai.plan = "jump";
      else ai.plan = "throw";
      ai.wait = (0.35 + this.rand() * 0.6) * (1.4 - A.aggro);
    }
    ai.planT += dt;
    const tgt = this.players[ai.target];
    if (!tgt || tgt.ko) ai.target = this.pickTarget(p);
    const lineX = -p.dir * 0.8; // just behind the centre line (our side)
    switch (ai.plan) {
      case "pass": {
        if (ai.planT > ai.wait) this.startPass(p, this.passTarget(p));
        ai.goal = { x: p.x, z: p.z };
        break;
      }
      case "throw": {
        ai.goal = { x: p.out ? p.x : p.x + p.dir * 1.5, z: clamp(this.players[ai.target]?.z ?? p.z, -D, D) * (p.out ? 1 : 0.4) + p.z * (p.out ? 0 : 0.6) };
        if (ai.planT > ai.wait) this.startThrow(p, ai.target);
        break;
      }
      case "dash":
      case "dashSuper": {
        // run up from behind, release near the line
        if (ai.planT < 0.25) ai.goal = { x: -p.dir * L * 0.6, z: p.z };
        else {
          ai.goal = { x: lineX, z: p.z * 0.7 };
          ai.dashing = true;
          if (Math.abs(p.x - lineX) < 3.2 && p.moving) this.startThrow(p, ai.target);
        }
        break;
      }
      case "jump":
      case "jumpSuper": {
        ai.goal = { x: lineX - p.dir * 2.2, z: p.z };
        if (Math.abs(p.x - (lineX - p.dir * 2.2)) < 1.2 && !p.air && ai.planT > ai.wait) this.jump(p);
        if (p.air && p.vy < 1.2) this.startThrow(p, ai.target);
        break;
      }
      default:
        break;
    }
    // never hold forever
    if (ai.planT > 4.5) {
      ai.plan = "throw";
      ai.wait = 0;
    }
  }
}
