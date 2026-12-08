// The Abyss match engine. Pure logic: no DOM, no three.js. Runs headless for tests.
// Two 8-man crews, four quarters, 1/3/5-point scoring zones, weapons, 20 unarmed moves,
// injuries, vomiting, fatalities, sudden death and an inmate crowd that throws junk.
import { WEAPONS, WEAPON_IDS, MOVES, ROLES, rng, effStats, maxHp } from "./data.js";

export const FL = 30; // half length (goal planes at x = ±FL)
export const FW = 17; // half width
export const GOAL = { gate: 4, gateH: 3, ringZ: 7.5, ringY: 4.4, ringR: 1.3, eyeY: 7.2, eyeR: 0.9 };
export const QUARTERS = 4;
export const QUARTER_TIME = 75;
export const SCORE = { goal: 400, ko: 150, fatality: 400, hit: 2, steal: 60, save: 120, win: 3000, title: 10000 };
const G = 24;
const BG = 15;
const BALL_R = 0.3;
const DMG = 0.78; // global damage scale
const FORMATION = [
  [-FL + 2.2, 0],
  [-17, -6],
  [-17, 6],
  [-7, -10],
  [-8.5, 0],
  [-7, 10],
  [3, -5],
  [3, 5],
];
const CROWD_KINDS = [
  ["bottle", 0.27],
  ["brick", 0.19],
  ["battery", 0.12],
  ["can", 0.12],
  ["tire", 0.08],
  ["slop", 0.1],
  ["weapon", 0.12],
];
const CROWD_HIT = {
  bottle: { dmg: 5, stun: 1.1, name: "Bottle" },
  brick: { dmg: 9, stun: 1.4, name: "Brick" },
  battery: { dmg: 6, stun: 1.8, shock: true, name: "Power Cell" },
  can: { dmg: 4, stun: 1.0, name: "Trash Can" },
  tire: { dmg: 7, down: 1.3, name: "Burning Tyre" },
  slop: { dmg: 2, vomit: true, name: "Cell Slop" },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hyp = Math.hypot;
export const dirOf = (team) => (team === 0 ? 1 : -1);

/** AI tuning from a 0..5 level. */
export function aiLevel(lv, aggression = 0.6) {
  const k = clamp(lv / 5, 0, 1);
  return { react: 0.3 - k * 0.18, aim: 1.25 - k * 0.45, aggro: clamp(aggression * (0.55 + k * 0.6), 0.15, 1), pass: 0.35 + k * 0.4, weapon: 0.35 + k * 0.5, shoot: 0.5 + k * 0.4 };
}

export class Match {
  /**
   * @param {object} o
   * o.home / o.away: { def: crew/opponent definition, roster: player records (starters first), level }
   * o.human: 0 to control the home crew, null for AI vs AI. o.arena: arena id. o.seed.
   * o.perks: { crate, stims, bribe } for the home crew.
   */
  constructor(o) {
    this.rand = rng(o.seed || 1);
    this.arena = o.arena || "abyss";
    this.human = o.human ?? null;
    this.quarterTime = o.quarterTime || QUARTER_TIME;
    this.perks = o.perks || {};
    this.teams = [o.home, o.away].map((t, i) => ({
      i,
      def: t.def,
      ai: aiLevel(t.level ?? 2.5, t.def.aggression ?? 0.6),
      bench: [],
      fallen: 0,
    }));
    this.players = [];
    this.gone = [];
    [o.home, o.away].forEach((t, ti) => {
      const alive = t.roster.filter((r) => r.status !== "dead");
      const starters = alive.slice(0, 8);
      this.teams[ti].bench = alive.slice(8);
      starters.forEach((rec, slot) => this.players.push(this.makePlayer(rec, ti, slot)));
    });
    this.goals = [0, 0];
    this.score = [0, 0];
    this.quarter = 1;
    this.clock = this.quarterTime;
    this.sudden = false;
    this.suddenT = 0;
    this.phase = "intro";
    this.phaseTimer = 2.4;
    this.paused = false;
    this.slow = 0;
    this.time = 0;
    this.hype = 0.25;
    this.riot = 0;
    this.crowdTimer = 4;
    this.chuteTimer = 6;
    this.events = [];
    this.ball = { x: 0, y: 0.3, z: 0, vx: 0, vy: 0, vz: 0, holder: null, kind: "loose", team: -1, t: 0, shooter: null, target: null, relay: false, saveRolled: false, zone: null, out: false };
    this.projectiles = [];
    this.throwables = [];
    this.mines = [];
    this.clouds = [];
    this.pickups = [];
    this.crowd = [];
    this.ctrl = null;
    this.input = { mx: 0, mz: 0, sprint: false };
    this.chasers = [[], []];
    this.winner = null;
    this.how = "";
    this.log = [];
    this.kickoff(true);
    if (this.perks.crate) {
      const fw = this.players.filter((p) => p.team === 0 && p.role === "FW");
      const pool = ["pistol", "hammer", "baton", "chainsaw", "scatter", "frag"];
      fw.forEach((p) => this.arm(p, pool[Math.floor(this.rand() * pool.length)]));
    }
    this.emit("intro", {});
  }

  makePlayer(rec, team, slot) {
    const st = effStats(rec);
    const mhp = maxHp(rec);
    const role = ROLES[slot] || rec.role;
    return {
      id: team * 100 + slot,
      team,
      slot,
      role,
      rec,
      name: rec.name,
      nick: rec.nick,
      num: rec.num,
      look: rec.look,
      st,
      maxHp: mhp,
      hp: clamp(rec.hp ?? mhp, 1, mhp),
      noVomit: (rec.cyb || []).includes("inhibitor"),
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      face: team === 0 ? Math.PI / 2 : -Math.PI / 2,
      state: "ok",
      t: 0,
      act: null,
      weapon: null,
      wcd: 0,
      stamina: 1,
      sprint: false,
      charge: -1,
      combo: 0,
      comboT: 0,
      grabbedBy: null,
      catchCd: 0,
      home: { u: FORMATION[slot][0], v: FORMATION[slot][1] },
      ai: { tx: 0, tz: 0, next: this.rand() * 0.3, sprint: false, plan: null, holdT: 0 },
      mx: 0,
      mz: 0,
      hitFlash: 0,
      injuredSaid: rec.hp != null && rec.hp < mhp * 0.8,
      stats: { goals: 0, kos: 0, kills: 0, dmg: 0 },
    };
  }

  // ------------------------------------------------------------ helpers
  emit(type, data = {}) {
    this.events.push({ ...data, type });
  }
  drain() {
    const e = this.events;
    this.events = [];
    return e;
  }
  roll(p) {
    return this.rand() < p;
  }
  addScore(team, pts) {
    this.score[team] += pts;
  }
  alive(p) {
    return p.state !== "ko" && p.state !== "dead";
  }
  able(p) {
    return p.state === "ok" || (p.state === "act" && p.act?.kind === "pass");
  }
  standing(p) {
    return p.state === "ok" || p.state === "act" || p.state === "stun" || p.state === "vomit" || p.state === "cele";
  }
  possession() {
    const b = this.ball;
    if (b.holder) return b.holder.team;
    if (b.kind === "pass") return b.team;
    return -1;
  }
  keeper(team) {
    return this.players.find((p) => p.team === team && p.role === "GK" && this.alive(p));
  }
  enemies(p) {
    return this.players.filter((q) => q.team !== p.team && this.alive(q));
  }
  mates(p) {
    return this.players.filter((q) => q.team === p.team && q !== p && this.alive(q));
  }
  fwd(p) {
    return [Math.sin(p.face), Math.cos(p.face)];
  }
  speedOf(p) {
    const limp = p.hp < p.maxHp * 0.8 ? 1 - clamp((p.maxHp * 0.8 - p.hp) / (p.maxHp * 0.8), 0, 1) * (p.noVomit ? 0.18 : 0.36) : 1;
    let s = (5.5 + p.st.spd * 0.27) * limp;
    if (p.sprint && p.stamina > 0.02) s *= 1.42;
    if (p.charge >= 0) s *= 0.45;
    if (this.ball.holder === p) s *= 0.94;
    if (p.weapon?.id === "hammer" || p.weapon?.id === "shield") s *= 0.92;
    return s;
  }
  arm(p, id) {
    const w = WEAPONS[id];
    p.weapon = { id, uses: w.uses };
    p.wcd = 0.2;
    this.emit("pickup", { p, weapon: id });
  }

  // ------------------------------------------------------------ flow
  kickoff(first = false) {
    for (const p of this.players) {
      if (!this.alive(p)) continue;
      const d = dirOf(p.team);
      const u = Math.min(p.home.u + (p.role === "FW" ? -5 : 0), -3);
      p.x = u * d;
      p.z = p.home.v;
      p.y = p.vx = p.vy = p.vz = 0;
      p.face = p.team === 0 ? Math.PI / 2 : -Math.PI / 2;
      if (p.state !== "dead" && p.state !== "ko") p.state = "ok";
      p.act = null;
      p.grabbedBy = null;
      p.charge = -1;
      p.ai.plan = null;
    }
    const b = this.ball;
    Object.assign(b, { x: 0, y: 0.2, z: 0, vx: 0, vy: 0, vz: 0, holder: null, kind: "hidden", team: -1, t: 0, shooter: null, target: null, relay: false, saveRolled: false, out: false });
    this.projectiles.length = 0;
    this.throwables.length = 0;
    this.crowd.length = 0;
    if (!first) {
      this.phase = "ready";
      this.phaseTimer = 1.6;
    }
    this.ctrl = this.human != null ? this.players.find((p) => p.team === this.human && p.role === "MF" && this.alive(p)) || this.players.find((p) => p.team === this.human && this.alive(p)) : null;
  }
  launchBall() {
    const b = this.ball;
    Object.assign(b, { x: 0, y: 0.4, z: 0, vx: (this.rand() - 0.5) * 1.2, vy: 13.5, vz: (this.rand() - 0.5) * 3, kind: "drop", t: 0 });
    this.emit("launch", {});
    this.emit("whistle", { quarter: this.quarter, sudden: this.sudden });
  }

  update(dt) {
    if (this.paused || this.phase === "done") return;
    let sdt = dt;
    if (this.slow > 0) {
      this.slow -= dt;
      sdt = dt * 0.32;
    }
    this.time += sdt;
    switch (this.phase) {
      case "intro":
        this.phaseTimer -= dt;
        this.idle(sdt);
        if (this.phaseTimer <= 0) {
          this.phase = "ready";
          this.phaseTimer = 1.4;
          this.emit("quarter", { quarter: this.quarter });
        }
        break;
      case "ready":
        this.phaseTimer -= dt;
        this.idle(sdt);
        if (this.phaseTimer <= 0) {
          this.phase = "play";
          this.launchBall();
        }
        break;
      case "play":
        if (this.sudden) {
          this.suddenT += sdt;
          if (this.suddenT > 120) this.finish(this.hpTotal(0) >= this.hpTotal(1) ? 0 : 1, "health");
        } else {
          this.clock -= sdt;
          if (this.clock <= 0) {
            this.clock = 0;
            this.endQuarter();
            break;
          }
        }
        this.sim(sdt);
        break;
      case "goal":
        this.phaseTimer -= dt;
        this.sim(sdt, true);
        if (this.phaseTimer <= 0) this.kickoff();
        break;
      case "break":
        this.phaseTimer -= dt;
        this.idle(sdt);
        if (this.phaseTimer <= 0) this.startQuarter();
        break;
      case "end":
        this.phaseTimer -= dt;
        this.sim(sdt, true);
        if (this.phaseTimer <= 0) this.phase = "done";
        break;
    }
  }

  hpTotal(t) {
    return this.players.filter((p) => p.team === t && this.alive(p)).reduce((a, p) => a + p.hp, 0);
  }

  endQuarter() {
    if (this.quarter < QUARTERS) {
      this.phase = "break";
      this.phaseTimer = 3.2;
      this.emit("quarterEnd", { quarter: this.quarter });
      return;
    }
    if (this.goals[0] !== this.goals[1]) return this.finish(this.goals[0] > this.goals[1] ? 0 : 1, "time");
    this.sudden = true;
    this.suddenT = 0;
    this.phase = "break";
    this.phaseTimer = 3.2;
    this.emit("quarterEnd", { quarter: this.quarter, sudden: true });
  }
  startQuarter() {
    if (!this.sudden) this.quarter++;
    this.clock = this.quarterTime;
    // knocked-out players get back up, the dead are replaced from the bench
    for (const p of this.players) {
      if (p.state === "ko") {
        p.state = "ok";
        p.hp = Math.max(p.hp, Math.round(p.maxHp * 0.25));
        this.emit("revive", { p });
      }
      if (p.team === 0 && this.perks.stims && p.state !== "dead") p.hp = Math.min(p.maxHp, p.hp + 30);
    }
    for (const t of this.teams) {
      for (const p of this.players.filter((q) => q.team === t.i && q.state === "dead")) {
        const rec = t.bench.find((r) => r.status !== "dead" && (r.hp ?? 100) > 20);
        if (!rec) continue;
        t.bench = t.bench.filter((r) => r !== rec);
        const np = this.makePlayer(rec, t.i, p.slot);
        np.subFor = p.rec;
        this.players[this.players.indexOf(p)] = np;
        p.replaced = true;
        this.gone.push(p);
        this.emit("sub", { p: np, out: p });
      }
    }
    this.kickoff();
    this.phase = "ready";
    this.phaseTimer = 1.8;
    this.emit(this.sudden ? "suddenDeath" : "quarter", { quarter: this.quarter });
  }
  finish(winner, how) {
    if (this.phase === "end" || this.phase === "done") return;
    this.winner = winner;
    this.how = how;
    this.phase = "end";
    this.phaseTimer = 3.5;
    this.addScore(winner, SCORE.win);
    for (const p of this.players) if (p.team === winner && this.standing(p)) p.state = "cele";
    this.emit("end", { winner, how });
  }

  /** players drift to formation; nothing is resolved (intro, ready, break). */
  idle(dt) {
    for (const p of this.players) {
      p.vx *= 0.8;
      p.vz *= 0.8;
      p.hitFlash = Math.max(0, p.hitFlash - dt);
    }
    this.updateCrowd(dt);
  }

  // ------------------------------------------------------------ input
  press(action, down = true) {
    if (this.phase !== "play") return;
    const p = this.ctrl;
    if (!p) return;
    const b = this.ball;
    if (action === "shoot") {
      if (!down) {
        if (p.charge >= 0 && b.holder === p) this.shoot(p, p.charge, false);
        p.charge = -1;
        return;
      }
      if (b.holder === p) {
        if (p.y > 0.45) return this.shoot(p, 1, true);
        if (this.able(p)) p.charge = 0;
        return;
      }
      if (p.state === "ok") this.strike(p, "x");
      return;
    }
    if (!down) return;
    if (action === "pass") {
      if (b.holder === p) return this.pass(p, this.input.mx, this.input.mz);
      if (b.kind === "pass" && b.team === p.team && b.t < 0.6) {
        b.relay = true;
        this.emit("relay", {});
        return;
      }
      return this.switchCtrl(true);
    }
    if (action === "jump") return this.jump(p);
    if (action === "brawl") {
      if (p.state !== "ok") return;
      if (p.weapon) return this.useWeapon(p);
      return this.strike(p, "c");
    }
  }
  switchCtrl(manual = false) {
    if (this.human == null) return;
    const b = this.ball;
    let best = null;
    let bd = 1e9;
    for (const q of this.players) {
      if (q.team !== this.human || !this.alive(q) || q.role === "GK" || q === this.ctrl) continue;
      const d = hyp(q.x - b.x, q.z - b.z) + (this.standing(q) ? 0 : 20);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    if (best) {
      if (this.ctrl) this.ctrl.charge = -1;
      this.ctrl = best;
      if (manual) this.emit("switch", { p: best });
    }
  }
  autoCtrl() {
    if (this.human == null) return;
    const b = this.ball;
    const c = this.ctrl;
    if (b.holder && b.holder.team === this.human) {
      if (c !== b.holder) this.ctrl = b.holder;
      return;
    }
    if (b.kind === "pass" && b.team === this.human && b.target && this.alive(b.target)) {
      if (c !== b.target && b.target.role !== "GK") this.ctrl = b.target;
      return;
    }
    if (!c || !this.alive(c) || c.role === "GK" || c.state === "down") return this.switchCtrl();
    // hand over to a much closer team-mate when the ball moves away
    if (c.state === "ok" && this.time - (this.lastAuto || 0) > 0.9) {
      this.lastAuto = this.time;
      const dc = hyp(c.x - b.x, c.z - b.z);
      if (dc > 7) {
        const q = this.players.filter((q) => q.team === this.human && q.role !== "GK" && q.state === "ok").sort((a, b2) => hyp(a.x - b.x, a.z - b.z) - hyp(b2.x - b.x, b2.z - b.z))[0];
        if (q && hyp(q.x - b.x, q.z - b.z) < dc - 4) this.ctrl = q;
      }
    }
  }

  // ------------------------------------------------------------ simulation
  sim(dt, celebrating = false) {
    if (!celebrating) this.autoCtrl();
    this.computeChasers();
    for (const p of this.players) this.updatePlayer(p, dt, celebrating);
    this.separate();
    this.updateBall(dt);
    this.updateProjectiles(dt);
    this.updateHazards(dt);
    this.updateCrowd(dt);
    if (!celebrating) this.updatePickups(dt);
    if (!celebrating && this.phase === "play") {
      for (const t of [0, 1]) {
        if (!this.players.some((p) => p.team === t && this.alive(p))) {
          this.emit("incap", { team: t });
          this.finish(1 - t, "incap");
          break;
        }
      }
    }
  }

  computeChasers() {
    const b = this.ball;
    for (const t of [0, 1]) {
      const c = this.players
        .filter((p) => p.team === t && p.role !== "GK" && (p.state === "ok" || p.state === "act"))
        .map((p) => [p, hyp(p.x - b.x, p.z - b.z)])
        .sort((a, c2) => a[1] - c2[1]);
      this.chasers[t] = c.slice(0, 2).map((e) => e[0]);
    }
  }

  updatePlayer(p, dt, celebrating) {
    p.hitFlash = Math.max(0, p.hitFlash - dt);
    p.catchCd = Math.max(0, p.catchCd - dt);
    p.wcd = Math.max(0, p.wcd - dt);
    p.comboT = Math.max(0, p.comboT - dt);
    if (p.state === "dead" || p.state === "ko") {
      if (p.y > 0 || p.vy > 0) {
        p.vy -= G * dt;
        p.y = Math.max(0, p.y + p.vy * dt);
        if (p.y === 0) p.vy = 0;
      }
      p.vx *= 0.9;
      p.vz *= 0.9;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      this.bound(p, dt);
      return;
    }
    if (p.state === "held") return;
    // timers
    if (p.state === "stun" || p.state === "down" || p.state === "vomit") {
      p.t -= dt;
      if (p.t <= 0) {
        p.state = "ok";
        if (p.y < 0) p.y = 0;
      }
    }
    if (p.state === "act") this.updateAct(p, dt);
    // stamina
    if (p.sprint && p.state === "ok" && hyp(p.vx, p.vz) > 3) p.stamina = Math.max(0, p.stamina - dt * 0.3);
    else p.stamina = Math.min(1, p.stamina + dt * 0.17);
    // injury effects: vomiting under 80 %
    if (p.hp < p.maxHp * 0.8 && !p.noVomit && p.state === "ok" && !celebrating) {
      const sick = (p.maxHp * 0.8 - p.hp) / (p.maxHp * 0.8);
      if (this.roll(dt * (0.002 + sick * 0.012))) this.vomit(p);
    }
    // steering
    let mx = 0;
    let mz = 0;
    if (p.state === "ok" && !celebrating) {
      if (p === this.ctrl && this.human != null) {
        mx = this.input.mx;
        mz = this.input.mz;
        p.sprint = this.input.sprint;
        if (p.charge >= 0) {
          p.charge = Math.min(1, p.charge + dt / 0.85);
          if (this.ball.holder !== p) p.charge = -1;
        }
      } else {
        p.ai.next -= dt;
        if (p.ai.next <= 0) {
          p.ai.next = this.teams[p.team].ai.react + this.rand() * 0.12;
          this.think(p);
        }
        const dx = p.ai.tx - p.x;
        const dz = p.ai.tz - p.z;
        const d = hyp(dx, dz);
        if (d > 0.35) {
          const k = Math.min(1, d / 1.5);
          mx = (dx / d) * k;
          mz = (dz / d) * k;
        }
        p.sprint = p.ai.sprint && p.stamina > 0.15;
        // aerial slam: shoot at the top of the jump
        if (p.ai.plan === "slam" && this.ball.holder === p && p.y > 0.6 && p.vy < 2) {
          p.ai.plan = null;
          this.shoot(p, 1, true);
        }
      }
    }
    if (celebrating && p.state === "cele") {
      p.t += dt;
      if (p.y === 0 && this.roll(dt * 1.6)) p.vy = 6;
    }
    p.mx = mx;
    p.mz = mz;
    // movement
    const air = p.y > 0 || p.vy > 0;
    if (air) {
      p.vy -= G * dt;
      p.y += p.vy * dt;
      if (p.y <= 0) {
        p.y = 0;
        p.vy = 0;
        if (p.state === "act" && MOVES[p.act?.id]?.air) p.act.landed = true;
      }
    }
    if (p.state === "ok") {
      const m = hyp(mx, mz);
      const sp = this.speedOf(p);
      const tvx = m > 0.05 ? (mx / Math.max(1, m)) * sp : 0;
      const tvz = m > 0.05 ? (mz / Math.max(1, m)) * sp : 0;
      const acc = Math.min(1, dt * (air ? 1.8 : 10));
      p.vx += (tvx - p.vx) * acc;
      p.vz += (tvz - p.vz) * acc;
      if (m > 0.12) this.turn(p, Math.atan2(mx, mz), dt * 14);
      if (p.charge >= 0) this.turn(p, Math.atan2(FL * dirOf(p.team) - p.x, -p.z * 0.4), dt * 10);
    } else {
      const f = p.state === "act" ? (p.act?.mv?.lunge ? 2.2 : 7) : 6;
      p.vx *= Math.max(0, 1 - f * dt);
      p.vz *= Math.max(0, 1 - f * dt);
    }
    const sx = p.vx;
    const sz = p.vz;
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    this.bound(p, dt, hyp(sx, sz));
  }
  turn(p, ang, k) {
    let d = ang - p.face;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    p.face += d * Math.min(1, k);
  }
  bound(p, dt, speed = 0) {
    const holding = this.ball.holder === p;
    const inGate = Math.abs(p.z) < GOAL.gate - 0.4;
    const xr = FL - 0.5 + (holding && inGate ? 1.2 : 0);
    const zr = FW - 0.5;
    let slam = false;
    if (p.x > xr) {
      p.x = xr;
      slam = p.vx > 7;
      p.vx = -p.vx * 0.3;
    } else if (p.x < -xr) {
      p.x = -xr;
      slam = p.vx < -7;
      p.vx = -p.vx * 0.3;
    }
    if (p.z > zr) {
      p.z = zr;
      slam = slam || p.vz > 7;
      p.vz = -p.vz * 0.3;
    } else if (p.z < -zr) {
      p.z = -zr;
      slam = slam || p.vz < -7;
      p.vz = -p.vz * 0.3;
    }
    if (slam && speed > 7 && (p.state === "down" || p.state === "stun" || p.state === "ko")) {
      this.emit("wallSlam", { p, x: p.x, z: p.z });
      if (p.state !== "ko") this.damage(p, 6, null, { name: "Cage", stun: 0.4 });
    }
  }
  separate() {
    const ps = this.players;
    for (let i = 0; i < ps.length; i++) {
      const a = ps[i];
      if (a.state === "held" || a.state === "dead") continue;
      for (let j = i + 1; j < ps.length; j++) {
        const b = ps[j];
        if (b.state === "held" || b.state === "dead") continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = dx * dx + dz * dz;
        const r = a.state === "down" || b.state === "down" || a.state === "ko" || b.state === "ko" ? 0.5 : 0.82;
        if (d < r * r && d > 1e-6) {
          const dd = Math.sqrt(d);
          const push = (r - dd) * 0.5;
          a.x -= (dx / dd) * push;
          a.z -= (dz / dd) * push;
          b.x += (dx / dd) * push;
          b.z += (dz / dd) * push;
        }
      }
    }
  }

  // ------------------------------------------------------------ actions
  jump(p) {
    if (p.state !== "ok" || p.y > 0.01) return;
    p.vy = 8.6 + p.st.spd * 0.12;
    this.emit("jump", { p });
  }
  vomit(p, force = false) {
    if (p.noVomit && !force) return;
    if (!this.standing(p) || p.state === "act") return;
    p.state = "vomit";
    p.t = 1.5;
    p.charge = -1;
    if (this.ball.holder === p) this.dropBall(p, 2);
    this.emit("vomit", { p });
  }

  startAct(p, kind, id, opts = {}) {
    const mv = kind === "move" ? MOVES[id] : null;
    const w = kind === "weapon" ? WEAPONS[id] : null;
    p.state = "act";
    p.charge = -1;
    p.act = { kind, id, t: 0, dur: mv ? mv.dur : opts.dur || 0.4, hit: mv ? mv.hit : opts.hit || 0.15, done: false, target: opts.target || null, mv, w, hits: 0, next: 0 };
    if (opts.target) this.turn(p, Math.atan2(opts.target.x - p.x, opts.target.z - p.z), 1);
    if (mv?.lunge) {
      const [fx, fz] = this.fwd(p);
      p.vx = fx * mv.lunge;
      p.vz = fz * mv.lunge;
    }
    if (mv?.grab && opts.target) {
      const t = opts.target;
      t.state = "held";
      t.grabbedBy = p;
      t.act = null;
      t.charge = -1;
      if (this.ball.holder === t) {
        this.ball.holder = null;
        this.giveBall(p);
      }
    }
    this.emit("act", { p, kind, id });
  }
  updateAct(p, dt) {
    const a = p.act;
    a.t += dt;
    if (a.mv?.grab && a.target) {
      const t = a.target;
      if (t.state === "held") {
        const [fx, fz] = this.fwd(p);
        t.x = p.x + fx * 0.75;
        t.z = p.z + fz * 0.75;
        t.face = p.face + Math.PI;
      }
    }
    if (a.kind === "weapon" && a.w?.saw) {
      if (a.t >= a.next) {
        a.next += a.w.cd;
        this.meleeHit(p, a.w, true);
      }
    } else if (!a.done && a.t >= a.hit) {
      a.done = true;
      if (a.kind === "move") this.resolveMove(p, a);
      else if (a.kind === "weapon") this.meleeHit(p, a.w, false);
    }
    if (a.t >= a.dur || (a.mv?.air && a.landed && a.done)) {
      if (a.mv?.grab && a.target?.state === "held") {
        a.target.state = "ok";
        a.target.grabbedBy = null;
      }
      p.act = null;
      p.state = "ok";
    }
  }

  /** X button without the ball: context-sensitive unarmed attack. C button without a weapon: grapples. */
  strike(p, button, forced) {
    if (p.state !== "ok") return;
    const tgt = forced || this.pickTarget(p, 3.6);
    const d = tgt ? hyp(tgt.x - p.x, tgt.z - p.z) : 99;
    const air = p.y > 0.45;
    let id;
    if (air) id = p.sprint || hyp(p.vx, p.vz) > 7 ? "dropkick" : "flyknee";
    else if (tgt && tgt.state === "down" && d < 1.8) id = button === "c" ? "elbowdrop" : "stomp";
    else if (button === "c") {
      if (!tgt || d > 1.45) id = d < 1.9 ? "shove" : p.sprint ? "clothesline" : "headbutt";
      else {
        const nearWall = Math.abs(tgt.z) > FW - 3.2 || Math.abs(tgt.x) > FL - 3.2;
        const r = this.rand();
        if (nearWall && r < 0.6) id = "cageslam";
        else if (r < 0.22 + p.st.str * 0.02) id = "piledriver";
        else if (r < 0.55) id = "suplex";
        else if (r < 0.75) id = "headbutt";
        else id = "knee";
      }
    } else {
      if (!tgt || d > 1.7) {
        const carrier = tgt && this.ball.holder === tgt;
        if (p.sprint || hyp(p.vx, p.vz) > 7.5) id = carrier && this.roll(0.5) ? "slide" : "charge";
        else id = "tackle";
      } else {
        const front = Math.cos(tgt.face - Math.atan2(p.x - tgt.x, p.z - tgt.z)) > 0.3;
        if (p.comboT > 0) {
          id = ["jab", "cross", "uppercut", "haymaker"][Math.min(3, p.combo)];
          p.combo++;
        } else {
          const r = this.rand();
          if (front && r < 0.16) id = "crotch";
          else if (!front && r < 0.35) id = "backfist";
          else if (r < 0.45) id = "knee";
          else {
            id = "jab";
            p.combo = 1;
          }
        }
        if (id === "haymaker") p.combo = 0;
        p.comboT = 0.75;
      }
    }
    const mv = MOVES[id];
    if (mv.grab && (!tgt || d > mv.reach + 0.2 || !this.standing(tgt) || tgt.state === "act" && tgt.act?.mv?.grab)) id = "headbutt";
    this.startAct(p, "move", id, { target: tgt && d < 4 ? tgt : null });
  }
  pickTarget(p, range) {
    const [fx, fz] = this.fwd(p);
    let best = null;
    let bs = -1e9;
    for (const q of this.players) {
      if (q.team === p.team || !this.alive(q) || q.state === "held") continue;
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const d = hyp(dx, dz);
      if (d > range) continue;
      const dot = d > 0.01 ? (dx * fx + dz * fz) / d : 1;
      if (dot < -0.1 && d > 1.2) continue;
      const s = dot * 2 - d + (this.ball.holder === q ? 2 : 0) - (q.state === "down" ? 1 : 0);
      if (s > bs) {
        bs = s;
        best = q;
      }
    }
    return best;
  }
  resolveMove(p, a) {
    const mv = a.mv;
    const mult = 0.75 + p.st.str * 0.05;
    const fist = ["jab", "cross", "uppercut", "haymaker", "backfist"].includes(a.id) && p.weapon?.id === "knuckles" ? WEAPONS.knuckles.fist : 1;
    if (fist > 1) this.useUp(p);
    if (mv.grab) {
      const t = a.target;
      if (!t || t.state !== "held" || t.grabbedBy !== p) return;
      t.state = "ok";
      t.grabbedBy = null;
      if (a.id === "cageslam") this.emit("wallSlam", { p: t, x: t.x, z: t.z, big: true });
      this.emit("slam", { p, t, id: a.id });
      this.damage(t, mv.dmg * mult, p, { name: mv.name, down: mv.down, lethal: mv.lethal, knock: 2, move: a.id });
      return;
    }
    const [fx, fz] = this.fwd(p);
    const spin = a.id === "backfist";
    let hit = null;
    let hd = 1e9;
    for (const q of this.players) {
      if (q.team === p.team || !this.alive(q) || q.state === "held") continue;
      if (!!mv.onDown !== (q.state === "down")) continue;
      if (mv.low && q.y > 0.5) continue;
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const dy = Math.abs(q.y - p.y);
      const d = hyp(dx, dz);
      if (d > mv.reach + 0.2 || dy > 1.4) continue;
      const dot = d > 0.01 ? (dx * fx + dz * fz) / d : 1;
      if (!spin && dot < 0.2) continue;
      if (d < hd) {
        hd = d;
        hit = q;
      }
    }
    if (!hit) {
      this.emit("whiff", { p, id: a.id });
      return;
    }
    const dx = hit.x - p.x;
    const dz = hit.z - p.z;
    const d = Math.max(0.01, hyp(dx, dz));
    if (mv.self) this.damage(p, mv.self, null, { name: "Recoil", quiet: true });
    if (mv.lift) hit.vy = mv.lift;
    this.damage(hit, mv.dmg * mult * fist, p, { name: mv.name, stun: mv.stun, down: mv.down, knock: mv.knock, kx: dx / d, kz: dz / d, lethal: mv.lethal, strip: mv.strip, move: a.id, front: true });
  }

  useWeapon(p, target) {
    if (!p.weapon || p.wcd > 0 || p.state !== "ok") return;
    const w = WEAPONS[p.weapon.id];
    const tgt = target || this.pickTarget(p, w.kind === "melee" ? 4 : w.range || 16);
    if (tgt && w.kind !== "mine") this.turn(p, Math.atan2(tgt.x - p.x, tgt.z - p.z), 1);
    p.wcd = w.cd;
    const [fx, fz] = this.fwd(p);
    switch (w.kind) {
      case "melee":
        this.startAct(p, "weapon", w.id, { dur: w.saw ? 0.55 : Math.max(0.35, w.cd * 0.8), hit: w.cd * 0.35 + 0.08, target: tgt });
        if (!w.saw) this.useUp(p);
        break;
      case "gun": {
        this.startAct(p, "weapon", w.id, { dur: 0.22, hit: 0.05 });
        p.act.done = true;
        const err = (w.spread + (11 - p.st.skl) * 0.012) * this.teamAim(p);
        let ang = p.face;
        if (tgt) {
          const lead = hyp(tgt.x - p.x, tgt.z - p.z) / w.speed;
          ang = Math.atan2(tgt.x + tgt.vx * lead - p.x, tgt.z + tgt.vz * lead - p.z);
        }
        for (let k = 0; k < w.pellets; k++) {
          const a = ang + (this.rand() - 0.5) * 2 * err;
          this.projectiles.push({ x: p.x + Math.sin(a) * 0.6, y: 1.25 + p.y, z: p.z + Math.cos(a) * 0.6, vx: Math.sin(a) * w.speed, vz: Math.cos(a) * w.speed, team: p.team, owner: p, w, life: w.range / w.speed });
        }
        this.emit("fire", { p, weapon: w.id });
        this.useUp(p);
        break;
      }
      case "rail": {
        this.startAct(p, "weapon", w.id, { dur: 0.5, hit: 0.05 });
        p.act.done = true;
        let ang = p.face;
        if (tgt) ang = Math.atan2(tgt.x - p.x, tgt.z - p.z);
        const ex = p.x + Math.sin(ang) * w.range;
        const ez = p.z + Math.cos(ang) * w.range;
        for (const q of this.players) {
          if (q.team === p.team || !this.alive(q)) continue;
          const t = clamp(((q.x - p.x) * Math.sin(ang) + (q.z - p.z) * Math.cos(ang)) / w.range, 0, 1);
          const px = p.x + (ex - p.x) * t;
          const pz = p.z + (ez - p.z) * t;
          if (hyp(q.x - px, q.z - pz) < 0.75 && t > 0) this.damage(q, w.dmg * (0.85 + p.st.str * 0.03), p, { name: w.name, down: w.down, knock: w.knock, kx: Math.sin(ang), kz: Math.cos(ang), lethal: w.lethal, strip: 1, weapon: w.id });
        }
        this.emit("rail", { p, x1: p.x + Math.sin(ang) * 0.6, z1: p.z + Math.cos(ang) * 0.6, x2: ex, z2: ez });
        this.useUp(p);
        break;
      }
      case "bomb":
      case "gas": {
        this.startAct(p, "weapon", w.id, { dur: 0.45, hit: 0.2 });
        p.act.done = true;
        let tx = p.x + fx * 10;
        let tz = p.z + fz * 10;
        if (tgt) {
          tx = tgt.x + tgt.vx * 0.9;
          tz = tgt.z + tgt.vz * 0.9;
        }
        const d = clamp(hyp(tx - p.x, tz - p.z), 3, 16);
        const ang = Math.atan2(tx - p.x, tz - p.z);
        const T = 0.75 + d * 0.035;
        this.throwables.push({ kind: w.kind, w, x: p.x, y: 1.6, z: p.z, vx: (Math.sin(ang) * d) / T, vz: (Math.cos(ang) * d) / T, vy: (0 - 1.6 + 0.5 * G * T * T) / T, t: 0, fuse: T + (w.kind === "bomb" ? 0.35 : 0.05), owner: p, team: p.team });
        this.emit("toss", { p, weapon: w.id });
        this.useUp(p);
        break;
      }
      case "mine":
        this.startAct(p, "weapon", w.id, { dur: 0.4, hit: 0.15 });
        p.act.done = true;
        this.mines.push({ x: p.x - fx * 0.6, z: p.z - fz * 0.6, team: p.team, owner: p, arm: 0.7, w });
        this.emit("mine", { p });
        this.useUp(p);
        break;
    }
  }
  useUp(p) {
    if (!p.weapon) return;
    p.weapon.uses--;
    if (p.weapon.uses <= 0) {
      this.emit("weaponGone", { p, weapon: p.weapon.id });
      p.weapon = null;
    }
  }
  teamAim(p) {
    return this.human === p.team && p === this.ctrl ? 1 : this.teams[p.team].ai.aim;
  }
  meleeHit(p, w, saw) {
    const [fx, fz] = this.fwd(p);
    const mult = 0.75 + p.st.str * 0.05;
    let any = false;
    for (const q of this.players) {
      if (q.team === p.team || !this.alive(q) || q.state === "held") continue;
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const d = hyp(dx, dz);
      if (d > w.reach + 0.25 || Math.abs(q.y - p.y) > 1.5) continue;
      const dot = d > 0.01 ? (dx * fx + dz * fz) / d : 1;
      if (dot < Math.cos(w.arc)) continue;
      any = true;
      this.damage(q, w.dmg * mult, p, { name: w.name, stun: w.stun, down: w.down, knock: w.knock, kx: dx / Math.max(0.01, d), kz: dz / Math.max(0.01, d), lethal: w.lethal, strip: w.down ? 1 : 0.5, weapon: w.id, shock: w.shock, front: true });
      if (!w.chain && w.id !== "chain") break;
    }
    if (saw) this.emit("saw", { p, hit: any });
    else if (!any) this.emit("whiff", { p, id: w.id });
    if (w.shock) this.emit("shock", { p, hit: any, x: p.x + fx * 1.2, z: p.z + fz * 1.2 });
    if (saw && p.weapon) {
      p.weapon.uses--;
      if (p.weapon.uses <= 0) {
        this.emit("weaponGone", { p, weapon: "chainsaw" });
        p.weapon = null;
      }
    }
  }

  /** Damage with armour, shield guard, knockdown, fumbles, injuries, knock-outs and fatalities. */
  damage(p, amount, src, o = {}) {
    if (!this.alive(p)) return;
    if (p.state === "held" && src && p.grabbedBy !== src) return;
    let dmg = amount * DMG;
    if (p.weapon?.id === "shield" && src && o.front) {
      const ang = Math.atan2(src.x - p.x, src.z - p.z);
      if (Math.cos(ang - p.face) > 0.35) {
        dmg *= WEAPONS.shield.guard;
        this.emit("block", { p });
      }
    }
    dmg *= 1 - p.st.arm * 0.032;
    dmg = Math.max(1, Math.round(dmg));
    const before = p.hp;
    p.hp -= dmg;
    p.hitFlash = 0.25;
    if (src) {
      src.stats.dmg += dmg;
      this.addScore(src.team, Math.round(dmg * SCORE.hit));
    }
    this.hype = Math.min(1.2, this.hype + dmg * 0.0016);
    const kx = o.kx ?? 0;
    const kz = o.kz ?? 0;
    this.emit("hit", { p, src, dmg, name: o.name, move: o.move, weapon: o.weapon, x: p.x, y: p.y + 1.2, z: p.z, shock: o.shock, crowd: o.crowd, big: dmg >= 15 });
    if (before >= p.maxHp * 0.8 && p.hp < p.maxHp * 0.8 && p.hp > 0 && !p.injuredSaid) {
      p.injuredSaid = true;
      this.emit("injury", { p });
    }
    if (p.hp <= 0) {
      p.hp = 0;
      const over = dmg - before;
      const base = o.crowd ? 0.02 : 0.02 + (o.lethal || 0) * 0.45 + Math.max(0, over) / 90;
      const fatal = this.roll(clamp(base * ((p.rec.cyb || []).includes("reactor") ? 0.6 : 1), 0, 0.85));
      this.knockOut(p, src, fatal, o);
      if (kx || kz) {
        p.vx = kx * (o.knock || 3) * 1.2;
        p.vz = kz * (o.knock || 3) * 1.2;
      }
      return;
    }
    // reactions
    const strip = this.ball.holder === p && (o.down || this.roll((o.strip ?? 0.3) * 0.7 + dmg / 60));
    if (o.down) {
      p.state = "down";
      p.t = o.down;
      if (p.act?.mv?.grab && p.act.target?.state === "held") {
        p.act.target.state = "ok";
        p.act.target.grabbedBy = null;
      }
      p.act = null;
      p.charge = -1;
    } else if (o.stun) {
      if (p.state !== "down") {
        if (p.act?.mv?.grab && p.act.target?.state === "held") {
          p.act.target.state = "ok";
          p.act.target.grabbedBy = null;
        }
        p.state = "stun";
        p.t = Math.max(p.t || 0, o.stun);
        p.act = null;
        p.charge = -1;
      }
    }
    if (o.vomit) this.vomit(p, true);
    if (kx || kz) {
      const k = (o.knock || 2) * (1 - p.st.arm * 0.025);
      p.vx += kx * k;
      p.vz += kz * k;
    }
    if (strip) {
      this.dropBall(p, 4);
      if (src) this.emit("fumble", { p, by: src });
    }
  }
  knockOut(p, src, fatal, o) {
    if (this.ball.holder === p) this.dropBall(p, 3);
    if (p.act?.mv?.grab && p.act.target?.state === "held") {
      p.act.target.state = "ok";
      p.act.target.grabbedBy = null;
    }
    p.state = fatal ? "dead" : "ko";
    p.act = null;
    p.charge = -1;
    p.t = 0;
    if (p.weapon) {
      this.pickups.push({ id: p.weapon.id, uses: p.weapon.uses, x: p.x, z: p.z, life: 20, drop: 0 });
      p.weapon = null;
    }
    if (src) {
      if (fatal) src.stats.kills++;
      else src.stats.kos++;
      this.addScore(src.team, fatal ? SCORE.fatality : SCORE.ko);
    }
    this.teams[p.team].fallen++;
    this.hype = Math.min(1.25, this.hype + (fatal ? 0.22 : 0.08));
    this.emit(fatal ? "fatality" : "ko", { p, src, name: o.name, move: o.move, weapon: o.weapon, x: p.x, z: p.z, crowd: o.crowd });
    if (fatal) {
      this.slow = 1.1;
      if (this.sudden && this.phase === "play") this.finish(src ? src.team : 1 - p.team, "fatality");
    }
    if (this.ctrl === p) this.switchCtrl();
  }

  // ------------------------------------------------------------ ball
  handPos(p) {
    const [fx, fz] = this.fwd(p);
    return [p.x + fx * 0.42, p.y + 1.0, p.z + fz * 0.42];
  }
  giveBall(p) {
    const b = this.ball;
    const prev = b.team;
    b.holder = p;
    b.kind = "held";
    b.team = p.team;
    b.target = null;
    b.shooter = null;
    p.ai.holdT = 0;
    p.ai.plan = null;
    if (prev !== -1 && prev !== p.team) {
      this.addScore(p.team, SCORE.steal);
      this.emit("steal", { p });
    }
    this.emit("catch", { p });
    if (b.relay) {
      b.relay = false;
      this.relayPending = { p, t: 0.1 };
    }
  }
  dropBall(p, pop = 3) {
    const b = this.ball;
    if (b.holder !== p) return;
    b.holder = null;
    b.kind = "loose";
    b.t = 0;
    const a = this.rand() * Math.PI * 2;
    b.vx = Math.sin(a) * pop + p.vx * 0.4;
    b.vz = Math.cos(a) * pop + p.vz * 0.4;
    b.vy = 4;
    p.catchCd = 0.7;
    p.charge = -1;
    this.emit("drop", { p });
  }

  pass(p, mx = 0, mz = 0) {
    const b = this.ball;
    if (b.holder !== p || !(p.state === "ok" || p.state === "act")) return false;
    const [fx, fz] = this.fwd(p);
    const im = hyp(mx, mz);
    const ax = im > 0.2 ? mx / im : fx;
    const az = im > 0.2 ? mz / im : fz;
    const d = dirOf(p.team);
    let best = null;
    let bs = -1e9;
    for (const q of this.players) {
      if (q.team !== p.team || q === p || !this.able(q)) continue;
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const dist = hyp(dx, dz);
      if (dist < 2.5 || dist > 30) continue;
      const align = (dx * ax + dz * az) / dist;
      let open = 9;
      for (const e of this.players) if (e.team !== p.team && this.alive(e)) open = Math.min(open, hyp(e.x - q.x, e.z - q.z));
      const s = align * 6 + Math.min(open, 6) * 0.8 + ((dx * d) / 30) * 2 - dist * 0.08 - (q.role === "GK" ? 6 : 0) + (q === this.relayFrom ? -8 : 0);
      if (s > bs) {
        bs = s;
        best = q;
      }
    }
    if (!best) return false;
    this.throwTo(p, best);
    return true;
  }
  throwTo(p, q) {
    const b = this.ball;
    const dist = hyp(q.x - p.x, q.z - p.z);
    const speed = 19 + p.st.skl * 0.6;
    const T = Math.max(0.25, dist / speed);
    const lx = q.x + q.vx * T * 0.9;
    const lz = q.z + q.vz * T * 0.9;
    let lane = false;
    for (const e of this.players) {
      if (e.team === p.team || !this.alive(e)) continue;
      const t = clamp(((e.x - p.x) * (lx - p.x) + (e.z - p.z) * (lz - p.z)) / Math.max(0.1, dist * dist), 0, 1);
      if (hyp(e.x - (p.x + (lx - p.x) * t), e.z - (p.z + (lz - p.z) * t)) < 1.3) lane = true;
    }
    const TT = lane ? T * 1.6 : T;
    const err = (11 - p.st.skl) * 0.05 * this.teamAim(p);
    const [hx, hy, hz] = this.handPos(p);
    b.holder = null;
    b.kind = "pass";
    b.team = p.team;
    b.target = q;
    b.shooter = p;
    b.t = 0;
    b.x = hx;
    b.y = hy;
    b.z = hz;
    const tx = lx + (this.rand() - 0.5) * err;
    const tz = lz + (this.rand() - 0.5) * err;
    const ty = 1.2;
    b.vx = (tx - hx) / TT;
    b.vz = (tz - hz) / TT;
    b.vy = (ty - hy + 0.5 * BG * TT * TT) / TT;
    p.catchCd = 0.35;
    q.ai.tx = tx;
    q.ai.tz = tz;
    this.turn(p, Math.atan2(q.x - p.x, q.z - p.z), 1);
    this.relayFrom = p;
    this.emit("pass", { p, q, lob: lane });
    if (p.state === "ok") this.startAct(p, "pass", "pass", { dur: 0.22, hit: 0.05 });
  }

  /** Shot at one of the three zones. charge 0..1 picks the zone from the ground; aerial slams go for the Eye. */
  shoot(p, charge, aerial) {
    const b = this.ball;
    if (b.holder !== p) return;
    const d = dirOf(p.team);
    const gx = FL * d;
    const dist = Math.abs(gx - p.x);
    let zone;
    if (aerial) zone = dist < 24 ? "eye" : "ring";
    else if (charge < 0.34) zone = "gate";
    else if (charge < 0.78) zone = "ring";
    else zone = "eye";
    let ty;
    let tz;
    const k = this.keeper(1 - p.team);
    if (zone === "gate") {
      const kz = k ? k.z : 0;
      tz = kz > 0 ? -2.4 : 2.4;
      if (Math.abs(p.z) > 3 && Math.sign(p.z) !== Math.sign(tz) && this.rand() < 0.4) tz = -tz;
      ty = 0.7 + this.rand() * 1.1;
    } else if (zone === "ring") {
      const side = Math.abs(this.input.mz) > 0.3 && p === this.ctrl ? Math.sign(this.input.mz) : p.z >= 0 ? 1 : -1;
      tz = GOAL.ringZ * side;
      ty = GOAL.ringY;
    } else {
      tz = 0;
      ty = GOAL.eyeY;
    }
    const pressure = this.players.some((e) => e.team !== p.team && this.alive(e) && hyp(e.x - p.x, e.z - p.z) < 2) ? 1.35 : 1;
    const injured = p.hp < p.maxHp * 0.5 ? 1.2 : 1;
    const timing = aerial ? 0.9 + Math.min(1.2, Math.abs(p.vy) * 0.18) : 1; // best at the top of the jump
    const err = (0.45 + dist * 0.07) * (1.45 - p.st.skl * 0.07) * (aerial ? 1.15 * timing : zone === "eye" ? 1.6 : zone === "gate" ? 0.7 : 1.15) * pressure * injured * this.teamAim(p);
    const gauss = () => (this.rand() + this.rand() + this.rand() - 1.5) * 1.15;
    ty += gauss() * err;
    tz += gauss() * err;
    const [hx, hy, hz] = this.handPos(p);
    const speed = (25 + p.st.str * 1.1 + charge * 5) * (aerial ? 1.15 : 1);
    const T = Math.max(0.2, Math.abs(gx - hx) / speed);
    b.holder = null;
    b.kind = "shot";
    b.team = p.team;
    b.shooter = p;
    b.slam = aerial;
    b.zone = zone;
    b.t = 0;
    b.saveRolled = false;
    b.x = hx;
    b.y = hy;
    b.z = hz;
    b.vx = (gx - hx) / T;
    b.vz = (tz - hz) / T;
    b.vy = (ty - hy + 0.5 * BG * T * T) / T;
    p.catchCd = 0.6;
    p.charge = -1;
    this.turn(p, Math.atan2(gx - p.x, tz - p.z), 1);
    this.emit("shot", { p, zone, aerial, power: speed });
    if (p.state === "ok") this.startAct(p, "pass", aerial ? "slamshot" : "shot", { dur: 0.3, hit: 0.05 });
  }

  updateBall(dt) {
    const b = this.ball;
    if (this.relayPending) {
      this.relayPending.t -= dt;
      if (this.relayPending.t <= 0) {
        const p = this.relayPending.p;
        this.relayPending = null;
        if (b.holder === p) this.pass(p);
      }
    }
    if (b.kind === "hidden") return;
    if (b.holder) {
      const p = b.holder;
      if (!this.alive(p) || p.state === "down" || p.state === "held") {
        this.dropBall(p, 3);
        return;
      }
      const [hx, hy, hz] = this.handPos(p);
      b.x = hx;
      b.y = hy;
      b.z = hz;
      b.vx = p.vx;
      b.vz = p.vz;
      b.vy = 0;
      p.ai.holdT += dt;
      // carry it through the gate
      const d = dirOf(p.team);
      if (p.x * d > FL - 0.2 && Math.abs(p.z) < GOAL.gate && this.phase === "play") this.score_(p.team, 1, "carry", p);
      // keepers clear the ball
      if (p.role === "GK" && p.ai.holdT > 1.2 && (p !== this.ctrl || p.ai.holdT > 3)) this.pass(p) || this.shoot(p, 0.2, false);
      return;
    }
    b.t += dt;
    const px = b.x;
    const py = b.y;
    const pz = b.z;
    b.vy -= BG * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    if (b.y < BALL_R) {
      b.y = BALL_R;
      if (b.vy < -2.5) {
        b.vy = -b.vy * 0.52;
        this.emit("bounce", { x: b.x, z: b.z, v: -b.vy });
      } else b.vy = 0;
      b.vx *= 0.86;
      b.vz *= 0.86;
      if (b.kind === "shot" || b.kind === "drop" || (b.kind === "pass" && b.t > 0.2)) b.kind = "loose";
    }
    if (b.y <= BALL_R + 0.01) {
      b.vx *= Math.max(0, 1 - dt * 1.4);
      b.vz *= Math.max(0, 1 - dt * 1.4);
    }
    if (Math.abs(b.z) > FW - BALL_R) {
      b.z = Math.sign(b.z) * (FW - BALL_R);
      b.vz = -b.vz * 0.6;
      this.emit("cageHit", { x: b.x, y: b.y, z: b.z });
    }
    if (b.y > 14) {
      b.y = 14;
      b.vy = -Math.abs(b.vy) * 0.5;
    }
    // keeper save
    if (b.kind === "shot" && !b.saveRolled) {
      const k = this.keeper(1 - b.team);
      if (k && this.standing(k) && k.state !== "vomit") {
        const r = 1.15 + k.st.skl * 0.035 + (k.y > 0.2 ? 0.25 : 0);
        if (hyp(b.x - k.x, b.y - (k.y + 1.2), b.z - k.z) < r) {
          b.saveRolled = true;
          const sp = hyp(b.vx, b.vy, b.vz);
          const chance = clamp(0.5 + k.st.skl * 0.04 - (sp - 28) * 0.018 - (b.slam ? 0.18 : 0) - (k.hp < k.maxHp * 0.5 ? 0.1 : 0), 0.12, 0.9);
          if (this.roll(chance)) {
            this.addScore(k.team, SCORE.save);
            if (this.roll(0.55)) {
              this.giveBall(k);
              this.emit("save", { p: k, held: true });
            } else {
              b.vx = -b.vx * 0.35;
              b.vz = (this.rand() - 0.5) * 12;
              b.vy = 5;
              b.kind = "loose";
              this.emit("save", { p: k, held: false });
            }
            return;
          }
        }
      }
    }
    // goal plane
    if (Math.abs(b.x) >= FL - BALL_R && Math.abs(px) < FL - BALL_R) {
      const s = Math.sign(b.x);
      const plane = s * (FL - BALL_R);
      const f = (plane - px) / (b.x - px || 1e-6);
      const cy = py + (b.y - py) * f;
      const cz = pz + (b.z - pz) * f;
      const team = s > 0 ? 0 : 1; // the team that attacks this end
      let pts = 0;
      let zone = "";
      if (hyp(cy - GOAL.eyeY, cz) < GOAL.eyeR) {
        pts = 5;
        zone = "eye";
      } else if (hyp(cy - GOAL.ringY, Math.abs(cz) - GOAL.ringZ) < GOAL.ringR) {
        pts = 3;
        zone = "ring";
      } else if (Math.abs(cz) < GOAL.gate && cy < GOAL.gateH) {
        pts = 1;
        zone = "gate";
      }
      if (pts && this.phase === "play") {
        b.x = plane + s * 0.6;
        b.y = cy;
        b.z = cz;
        this.score_(team, pts, zone, b.shooter && b.shooter.team === team ? b.shooter : null);
        return;
      }
      b.x = plane;
      b.vx = -b.vx * 0.55;
      this.emit("wallHit", { x: b.x, y: b.y, z: b.z, near: zone });
    }
    // catches, interceptions, pick-ups
    for (const p of this.players) {
      if (p.catchCd > 0 || !(p.state === "ok" || (p.state === "act" && p.act.kind !== "move"))) continue;
      const reachY = p.y + (p.y > 0.2 ? 2.4 : 2.1);
      if (b.y > reachY + 0.4) continue;
      const d = hyp(b.x - p.x, b.z - p.z);
      if (b.kind === "loose" || b.kind === "drop") {
        if (d < 0.95 && b.y < reachY) {
          this.giveBall(p);
          return;
        }
        continue;
      }
      if (b.kind === "pass") {
        if (d > 1.2) continue;
        if (p.team === b.team) {
          if (b.t > 0.08) {
            this.giveBall(p);
            return;
          }
        } else if (this.roll(Math.min(0.85, (0.45 + p.st.skl * 0.04) * dt * 18))) {
          this.giveBall(p);
          this.emit("intercept", { p });
          return;
        }
      }
      if (b.kind === "shot" && p.team !== b.team && p.role !== "GK" && d < 0.9 && !p.blockRolled) {
        p.blockRolled = true;
        if (this.roll(0.22)) {
          b.vx *= -0.3;
          b.vz += (this.rand() - 0.5) * 10;
          b.vy = 4;
          b.kind = "loose";
          this.emit("block", { p, ball: true });
          return;
        }
      }
    }
    if (b.kind !== "shot") for (const p of this.players) p.blockRolled = false;
  }

  score_(team, pts, zone, by) {
    if (this.phase !== "play") return;
    this.goals[team] += pts;
    this.addScore(team, pts * SCORE.goal);
    if (by) by.stats.goals += pts;
    this.hype = Math.min(1.3, this.hype + 0.08 + pts * 0.02);
    const b = this.ball;
    if (b.holder) b.holder = null;
    b.kind = "scored";
    b.vx = b.vz = b.vy = 0;
    this.emit("goal", { team, pts, zone, by, x: b.x, y: b.y, z: b.z });
    for (const p of this.players) {
      if (p.team === team && p.state === "ok") {
        p.state = "cele";
        p.t = 0;
      }
      p.charge = -1;
    }
    if (this.sudden) {
      this.finish(team, "sudden");
      return;
    }
    this.phase = "goal";
    this.phaseTimer = 2.8;
  }

  // ------------------------------------------------------------ projectiles and hazards
  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const s = this.projectiles[i];
      s.life -= dt;
      const steps = 2;
      let dead = s.life <= 0;
      for (let k = 0; k < steps && !dead; k++) {
        s.x += (s.vx * dt) / steps;
        s.z += (s.vz * dt) / steps;
        if (Math.abs(s.x) > FL || Math.abs(s.z) > FW) {
          this.emit("spark", { x: clamp(s.x, -FL, FL), y: s.y, z: clamp(s.z, -FW, FW) });
          dead = true;
          break;
        }
        for (const q of this.players) {
          if (q.team === s.team || !this.alive(q) || q.state === "held") continue;
          if (hyp(q.x - s.x, q.z - s.z) < 0.55 && s.y > q.y && s.y < q.y + 2.1 && q.state !== "down") {
            const sp = hyp(s.vx, s.vz);
            this.damage(q, s.w.dmg * (0.9 + s.owner.st.str * 0.02), s.owner, { name: s.w.name, stun: s.w.stun, down: s.w.down && this.roll(0.5) ? s.w.down : 0, knock: s.w.knock, kx: s.vx / sp, kz: s.vz / sp, lethal: s.w.lethal, strip: 0.5, weapon: s.w.id, front: true });
            dead = true;
            break;
          }
        }
      }
      if (dead) this.projectiles.splice(i, 1);
    }
    for (let i = this.throwables.length - 1; i >= 0; i--) {
      const t = this.throwables[i];
      t.t += dt;
      if (t.y > 0.2 || t.vy > 0) {
        t.vy -= G * dt;
        t.x += t.vx * dt;
        t.y += t.vy * dt;
        t.z += t.vz * dt;
        if (t.y < 0.2) {
          t.y = 0.2;
          t.vx *= 0.3;
          t.vz *= 0.3;
          t.vy = 0;
        }
        t.x = clamp(t.x, -FL + 0.3, FL - 0.3);
        t.z = clamp(t.z, -FW + 0.3, FW - 0.3);
      }
      if (t.t >= t.fuse) {
        this.throwables.splice(i, 1);
        if (t.kind === "bomb") this.explode(t.x, t.z, t.w, t.owner);
        else {
          this.clouds.push({ x: t.x, z: t.z, r: t.w.radius, life: t.w.life, max: t.w.life, owner: t.owner, team: t.team, tick: 0 });
          this.emit("gas", { x: t.x, z: t.z, r: t.w.radius });
        }
      }
    }
  }
  explode(x, z, w, owner) {
    this.emit("explode", { x, z, r: w.radius });
    this.hype = Math.min(1.3, this.hype + 0.05);
    for (const q of this.players) {
      if (!this.alive(q)) continue;
      const d = hyp(q.x - x, q.z - z);
      if (d > w.radius) continue;
      const f = 1 - d / w.radius;
      const kx = (q.x - x) / Math.max(0.3, d);
      const kz = (q.z - z) / Math.max(0.3, d);
      q.vy = 5 * f;
      this.damage(q, w.dmg * (0.35 + f * 0.65), q.team === owner?.team ? null : owner, { name: w.name, down: w.down, knock: w.knock * f, kx, kz, lethal: w.lethal, strip: 1, weapon: w.id });
    }
    const b = this.ball;
    if (!b.holder && b.kind !== "hidden" && b.kind !== "scored" && hyp(b.x - x, b.z - z) < w.radius) {
      b.vx += (b.x - x) * 3;
      b.vz += (b.z - z) * 3;
      b.vy += 8;
      b.kind = "loose";
    }
  }
  updateHazards(dt) {
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      m.arm -= dt;
      if (m.arm > 0) continue;
      const trig = this.players.find((q) => q.team !== m.team && this.alive(q) && q.y < 0.4 && hyp(q.x - m.x, q.z - m.z) < 1.0);
      if (!trig) continue;
      this.mines.splice(i, 1);
      this.emit("emp", { x: m.x, z: m.z, r: m.w.radius });
      for (const q of this.players) {
        if (!this.alive(q)) continue;
        const d = hyp(q.x - m.x, q.z - m.z);
        if (d > m.w.radius) continue;
        this.damage(q, m.w.dmg * (1 - d / m.w.radius / 2), q.team === m.team ? null : m.owner, { name: m.w.name, stun: m.w.stun, knock: m.w.knock, kx: (q.x - m.x) / Math.max(0.3, d), kz: (q.z - m.z) / Math.max(0.3, d), lethal: m.w.lethal, strip: 1, weapon: "emp", shock: true });
      }
    }
    for (let i = this.clouds.length - 1; i >= 0; i--) {
      const c = this.clouds[i];
      c.life -= dt;
      c.tick -= dt;
      if (c.tick <= 0) {
        c.tick = 0.6;
        for (const q of this.players) {
          if (!this.alive(q) || q.state === "held") continue;
          if (hyp(q.x - c.x, q.z - c.z) > c.r) continue;
          this.damage(q, c.owner && q.team !== c.team ? 3.5 : 2, q.team !== c.team ? c.owner : null, { name: "Toxic Gas", lethal: 0.05, strip: 0.15, weapon: "gas" });
          if (this.roll(0.3)) this.vomit(q, true);
        }
      }
      if (c.life <= 0) this.clouds.splice(i, 1);
    }
  }
  updatePickups(dt) {
    this.chuteTimer -= dt;
    if (this.chuteTimer <= 0 && this.phase === "play") {
      this.chuteTimer = 8 + this.rand() * 7;
      if (this.pickups.length < 4) {
        const x = (this.rand() - 0.5) * (FL * 1.4);
        const z = (this.rand() - 0.5) * (FW * 1.4);
        this.spawnWeapon(x, z, true);
      }
    }
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const w = this.pickups[i];
      w.life -= dt;
      w.drop = Math.max(0, w.drop - dt);
      if (w.life <= 0) {
        this.pickups.splice(i, 1);
        continue;
      }
      if (w.drop > 0) continue;
      for (const p of this.players) {
        if (p.weapon || p.state !== "ok" || p.y > 0.6) continue;
        if (hyp(p.x - w.x, p.z - w.z) < 1.0) {
          this.pickups.splice(i, 1);
          p.weapon = { id: w.id, uses: w.uses ?? WEAPONS[w.id].uses };
          p.wcd = 0.25;
          this.emit("pickup", { p, weapon: w.id });
          break;
        }
      }
    }
  }
  spawnWeapon(x, z, chute) {
    let tot = 0;
    for (const id of WEAPON_IDS) tot += WEAPONS[id].w;
    let r = this.rand() * tot;
    let id = WEAPON_IDS[0];
    for (const k of WEAPON_IDS) {
      r -= WEAPONS[k].w;
      if (r <= 0) {
        id = k;
        break;
      }
    }
    const w = { id, x: clamp(x, -FL + 2, FL - 2), z: clamp(z, -FW + 1.5, FW - 1.5), life: 24, drop: chute ? 1.1 : 0, uses: WEAPONS[id].uses };
    this.pickups.push(w);
    this.emit("weaponDrop", { id, x: w.x, z: w.z, chute });
  }

  // ------------------------------------------------------------ the crowd
  updateCrowd(dt) {
    this.hype = Math.max(0.12, this.hype - dt * 0.012);
    if (this.phase === "play") {
      this.crowdTimer -= dt;
      if (this.riot > 0) {
        this.riot -= dt;
        if (this.crowdTimer <= 0) {
          this.crowdThrow();
          this.crowdTimer = 0.35 + this.rand() * 0.3;
        }
      } else if (this.crowdTimer <= 0) {
        this.crowdThrow();
        this.crowdTimer = Math.max(2.8, 9.5 - this.hype * 6) * (0.7 + this.rand() * 0.6);
      }
      if (this.hype >= 1 && this.riot <= 0) {
        this.riot = 3.2;
        this.hype = 0.3;
        this.emit("riot", {});
      }
    }
    for (let i = this.crowd.length - 1; i >= 0; i--) {
      const o = this.crowd[i];
      o.t += dt;
      if (o.t < o.T) continue;
      this.crowd.splice(i, 1);
      if (o.kind === "weapon") {
        this.spawnWeapon(o.tx, o.tz, false);
        continue;
      }
      const h = CROWD_HIT[o.kind];
      this.emit("crowdLand", { kind: o.kind, x: o.tx, z: o.tz });
      for (const q of this.players) {
        if (!this.alive(q) || q.state === "held" || q.y > 1.2) continue;
        if (hyp(q.x - o.tx, q.z - o.tz) > 1.15) continue;
        this.damage(q, h.dmg, null, { name: h.name, stun: h.stun, down: h.down, vomit: h.vomit, strip: 1, crowd: true, shock: h.shock });
        this.emit("crowdHit", { p: q, kind: o.kind });
      }
    }
  }
  crowdThrow() {
    const tgts = this.players.filter((p) => this.alive(p) && p.state !== "held");
    if (!tgts.length) return;
    let pool = tgts;
    if (this.perks.bribe && this.roll(0.75)) pool = tgts.filter((p) => p.team === 1);
    const b = this.ball;
    pool = pool.length ? pool : tgts;
    // inmates love hitting whoever has the ball
    let t = b.holder && pool.includes(b.holder) && this.roll(0.45) ? b.holder : pool[Math.floor(this.rand() * pool.length)];
    let r = this.rand();
    let kind = "bottle";
    for (const [k, w] of CROWD_KINDS) {
      r -= w;
      if (r <= 0) {
        kind = k;
        break;
      }
    }
    const T = 1.35 + this.rand() * 0.45;
    const tx = clamp(t.x + t.vx * T * 0.55 + (this.rand() - 0.5) * 2.2, -FL + 0.8, FL - 0.8);
    const tz = clamp(t.z + t.vz * T * 0.55 + (this.rand() - 0.5) * 2.2, -FW + 0.8, FW - 0.8);
    const side = this.rand();
    let fx;
    let fz;
    if (side < 0.7) {
      fz = (tz > 0 ? 1 : -1) * (FW + 4 + this.rand() * 6);
      fx = clamp(tx + (this.rand() - 0.5) * 16, -FL - 4, FL + 4);
    } else {
      fx = (tx > 0 ? 1 : -1) * (FL + 4 + this.rand() * 6);
      fz = clamp(tz + (this.rand() - 0.5) * 12, -FW, FW);
    }
    const fy = 5 + this.rand() * 9;
    this.crowd.push({ kind, fx, fy, fz, tx, tz, t: 0, T, peak: fy + 3 + this.rand() * 4, spin: this.rand() * 10 });
    this.emit("crowdThrow", { kind, fx, fy, fz, tx, tz });
  }

  // ------------------------------------------------------------ AI
  think(p) {
    const b = this.ball;
    const team = this.teams[p.team];
    const L = team.ai;
    const d = dirOf(p.team);
    p.ai.sprint = false;
    if (p.role === "GK") return this.keeperThink(p);
    if (b.holder === p) return this.carrierThink(p);
    const poss = this.possession();
    const chaser = this.chasers[p.team].includes(p);
    // pick up a nearby weapon
    if (!p.weapon && !chaser && this.pickups.length) {
      const w = this.pickups.find((w) => w.drop <= 0 && hyp(w.x - p.x, w.z - p.z) < 7);
      if (w && poss !== p.team) {
        p.ai.tx = w.x;
        p.ai.tz = w.z;
        p.ai.sprint = true;
        return;
      }
    }
    // ranged weapons fire at the carrier or anyone close
    if (p.weapon && WEAPONS[p.weapon.id].kind !== "melee" && this.roll(L.weapon * 0.5)) {
      const w = WEAPONS[p.weapon.id];
      const range = w.kind === "gun" || w.kind === "rail" ? w.range * 0.8 : w.kind === "mine" ? 3 : 14;
      const target = b.holder && b.holder.team !== p.team && hyp(b.holder.x - p.x, b.holder.z - p.z) < range ? b.holder : this.enemies(p).find((e) => hyp(e.x - p.x, e.z - p.z) < range * 0.6 && e.state !== "down");
      if (target && (w.kind !== "bomb" && w.kind !== "gas" ? true : hyp(target.x - p.x, target.z - p.z) > 4)) {
        this.useWeapon(p, target);
        return;
      }
    }
    if (poss !== p.team && chaser) {
      p.ai.sprint = true;
      if (b.holder) {
        const h = b.holder;
        p.ai.tx = h.x + h.vx * 0.3;
        p.ai.tz = h.z + h.vz * 0.3;
        const dd = hyp(h.x - p.x, h.z - p.z);
        if (dd < (p.weapon && WEAPONS[p.weapon.id].kind === "melee" ? WEAPONS[p.weapon.id].reach + 0.3 : 2.4) && this.roll(0.35 + L.aggro * 0.6)) {
          if (p.weapon && WEAPONS[p.weapon.id].kind === "melee") this.useWeapon(p, h);
          else this.strike(p, dd < 1.3 && this.roll(0.25) ? "c" : "x", h);
        }
      } else {
        // run to where the ball will come down
        let tx = b.x;
        let tz = b.z;
        if (b.y > 1.2 || hyp(b.vx, b.vz) > 2) {
          const tFall = (b.vy + Math.sqrt(Math.max(0, b.vy * b.vy + 2 * BG * Math.max(0, b.y - 1)))) / BG;
          const t = Math.min(tFall, 1.2);
          tx = b.x + b.vx * t;
          tz = b.z + b.vz * t;
        }
        p.ai.tx = clamp(tx, -FL + 0.5, FL - 0.5);
        p.ai.tz = clamp(tz, -FW + 0.5, FW - 0.5);
        if (b.y > 1.8 && b.y < 4 && hyp(b.x - p.x, b.z - p.z) < 1.5) this.jump(p);
      }
      return;
    }
    const bu = b.x * d;
    let tu;
    let tv;
    if (poss === p.team) {
      const shift = clamp(bu * 0.7 + 6, -4, 22);
      tu = p.home.u + shift;
      if (p.role === "FW") tu = Math.max(tu, Math.min(FL - 5, bu + 7));
      tv = p.home.v * 0.95 + (b.z - p.home.v) * 0.15;
      if (b.kind === "pass" && b.target === p) {
        p.ai.sprint = true;
        return;
      }
    } else {
      const shift = clamp(bu * 0.7 - 4, -10, 12);
      tu = p.home.u + shift;
      tv = p.home.v * 0.75 + b.z * 0.3;
    }
    p.ai.tx = clamp(tu * d, -FL + 1, FL - 1);
    p.ai.tz = clamp(tv, -FW + 1, FW - 1);
    p.ai.sprint = hyp(p.ai.tx - p.x, p.ai.tz - p.z) > 8;
    // brawl with anyone in arm's reach
    const near = this.enemies(p).find((e) => this.standing(e) && hyp(e.x - p.x, e.z - p.z) < 1.6);
    if (near && this.roll(L.aggro * 0.3)) {
      if (p.weapon && WEAPONS[p.weapon.id].kind === "melee") this.useWeapon(p, near);
      else this.strike(p, this.roll(0.4) ? "c" : "x", near);
      return;
    }
    const down = this.enemies(p).find((e) => e.state === "down" && hyp(e.x - p.x, e.z - p.z) < 1.5);
    if (down && this.roll(L.aggro * 0.25)) this.strike(p, this.roll(0.5) ? "c" : "x", down);
  }

  carrierThink(p) {
    const L = this.teams[p.team].ai;
    const d = dirOf(p.team);
    const gx = FL * d;
    const dg = Math.abs(gx - p.x);
    const foes = this.enemies(p).filter((e) => this.standing(e));
    let press = 99;
    for (const e of foes) press = Math.min(press, hyp(e.x - p.x, e.z - p.z));
    if (p.ai.plan === "slam") return;
    if (p.ai.holdT > 0.3 && p.y === 0) {
      const sk = p.st.skl;
      if (dg < 13 && this.roll(L.shoot * (0.06 + sk * 0.012))) {
        p.ai.plan = "slam";
        this.jump(p);
        return;
      }
      if (dg < 19 && this.roll(L.shoot * 0.05)) {
        const r = this.rand();
        return this.shoot(p, r < 0.5 + sk * 0.02 ? 0.6 : r < 0.82 ? 0.15 : 0.9, false);
      }
      if (dg < 9 && this.roll(L.shoot * 0.3)) return this.shoot(p, 0.15, false);
    }
    if (press < 2.4 && p.ai.holdT > 0.25 && this.roll(L.pass * 0.7)) {
      if (this.pass(p)) return;
    }
    if (p.weapon && press < 2.2 && this.roll(L.weapon * 0.6)) {
      const e = foes.sort((a, b) => hyp(a.x - p.x, a.z - p.z) - hyp(b.x - p.x, b.z - p.z))[0];
      if (e) return this.useWeapon(p, e);
    }
    // run at goal, swerving away from defenders ahead
    let steer = 0;
    for (const e of foes) {
      const ahead = (e.x - p.x) * d;
      if (ahead < -1 || ahead > 8) continue;
      const lat = e.z - p.z;
      if (Math.abs(lat) < 4) steer -= Math.sign(lat || 1) * (4 - Math.abs(lat)) * (1 - ahead / 10);
    }
    const tz = clamp(p.z + steer * 1.4 + (0 - p.z) * (dg < 14 ? 0.35 : 0.05), -FW + 1.5, FW - 1.5);
    p.ai.tx = gx - d * (dg < 5 ? -2 : 3);
    p.ai.tz = dg < 6 ? clamp(tz, -GOAL.gate + 1, GOAL.gate - 1) : tz;
    p.ai.sprint = p.stamina > 0.3;
  }

  keeperThink(p) {
    const b = this.ball;
    const d = dirOf(p.team);
    const lineX = -d * (FL - 1.4);
    if (b.holder === p) {
      p.ai.tx = lineX + d * 2;
      p.ai.tz = 0;
      return;
    }
    let tz = clamp(b.z * 0.35, -GOAL.gate + 0.8, GOAL.gate - 0.8);
    let tx = lineX;
    if (b.kind === "shot" && b.team !== p.team && b.vx * d < 0) {
      const t = (lineX - b.x) / (b.vx || -1e-3);
      if (t > 0 && t < 2) {
        const cy = b.y + b.vy * t - 0.5 * BG * t * t;
        const cz = b.z + b.vz * t;
        tz = clamp(cz, -GOAL.gate - 0.4, GOAL.gate + 0.4);
        if (cy > 2.1 && cy < 4.4 && p.y === 0 && t < 0.42 && this.roll(0.8)) {
          p.vy = Math.min(10, Math.sqrt(2 * G * Math.max(0.3, cy - 1.7)));
        }
        p.ai.sprint = true;
      }
    } else if (!b.holder && b.kind === "loose" && Math.abs(b.x - lineX) < 6 && Math.abs(b.z) < 7) {
      tx = b.x;
      tz = b.z;
      p.ai.sprint = true;
    }
    p.ai.tx = tx;
    p.ai.tz = tz;
    p.ai.next = 0.05;
  }
}

/** Result summary for the manager screens. */
export function summarize(m) {
  return {
    winner: m.winner,
    how: m.how,
    goals: [...m.goals],
    players: [...m.players, ...m.gone].map((p) => ({ rec: p.rec, team: p.team, hp: p.hp, state: p.state, stats: { ...p.stats }, subFor: p.subFor })),
    fallen: [...m.players, ...m.gone].filter((p) => p.state === "dead"),
  };
}
