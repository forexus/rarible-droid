// Bot and world-boss AI. Bots are competent but beatable: human-like reaction time, aim that
// settles while tracking, preferred fighting ranges per weapon, healing, looting and storm awareness.
import * as THREE from "three";
import type { Collision } from "../world/collision";
import type { Poi } from "../world/world";
import { Actor, moveActor, type MoveInput } from "./actor";
import type { Loot } from "./loot";
import { def, randomWeapon, rng, type WeaponItem } from "./weapons";
import type { Zone } from "./zone";

export interface AiApi {
  col: Collision;
  loot: Loot;
  zone: Zone;
  pois: Poi[];
  now: number;
  live: boolean;
  /** all living combatants (players, remote players, bots) */
  combatants(): Actor[];
  humanNear(x: number, z: number, r: number): boolean;
  shoot(a: Actor, w: WeaponItem, origin: THREE.Vector3, dir: THREE.Vector3, extraSpread: number): void;
  bossAttack(b: Actor, kind: "lava" | "slam" | "blunderbuss" | "cannon" | "minigun" | "rockets", target: Actor): void;
  takeItem(a: Actor, id: string): void;
  openChest(a: Actor, idx: number): void;
  summon(b: Actor, n: number): void;
  /** red warning ring on the ground (boss attack telegraph) */
  telegraph(x: number, y: number, z: number, r: number, t: number): void;
}

type State = "drop" | "loot" | "roam" | "fight" | "heal" | "storm";

const PREF_RANGE: Record<string, [number, number]> = {
  pistol: [8, 25], smg: [6, 20], ar: [15, 55], shotgun: [3, 9], dmr: [40, 140], sniper: [70, 260], lmg: [12, 50], launcher: [25, 90],
};

export class BotBrain {
  state: State = "drop";
  goal = new THREE.Vector3();
  target: Actor | null = null;
  attacker: Actor | null = null;
  attackedAt = -99;
  skill: number;
  private r: () => number;
  private reactUntil = 0;
  private trackT = 0;
  private nextThink = 0;
  private stuckT = 0;
  private lastPos = new THREE.Vector3();
  /** wall following: which way this bot is going round the obstacle in front of it (0 = none), and for how long */
  private side = 0;
  private sideT = 0;
  private probeT = 0;
  private steerX = 0;
  private steerZ = 0;
  private stuckN = 0;
  private hitDist = 0;
  private flips = 0;
  private strafe = 1;
  private strafeT = 0;
  private cooldown = 0;
  private burst = 0;
  private reloadT = 0;
  private healT = 0;
  heals = 2;
  /** team modes: the place this bot is ordered to (it still fights and loots on the way) */
  objective: THREE.Vector3 | null = null;
  private lootId: string | null = null;
  private chestIdx = -1;
  private giveUp = 0;
  private armT: number;
  inp: MoveInput = { x: 0, z: 0, jump: false, sprint: false, crouch: false, deploy: false };
  far = false;

  constructor(public a: Actor, seed: number) {
    this.r = rng(seed);
    this.skill = 0.25 + this.r() * 0.55;
    this.armT = 3 + this.r() * 8;
  }

  /** free distance from the bot at waist height along (dx, dz), walls only (slopes are walked, not avoided) */
  private feel(api: AiApi, dx: number, dz: number, max: number) {
    const a = this.a;
    let best = max;
    for (const h of [0.45, 1.25]) {
      const hit = api.col.raycast(a.pos.x, a.pos.y + h, a.pos.z, dx, 0, dz, max);
      if (hit.kind === "box" && hit.dist < best) best = hit.dist;
      // terrain only counts when it is a real wall of rock, not a hill
      else if (hit.kind === "terrain" && hit.ny < 0.45 && hit.dist < best) best = hit.dist;
    }
    return best;
  }

  /** the direction (radians) with the most room around the bot */
  private openAngle(api: AiApi) {
    let best = 0, bd = -1;
    const o = this.r() * Math.PI * 2;
    for (let i = 0; i < 12; i++) {
      const ang = o + (i / 12) * Math.PI * 2;
      const d = this.feel(api, Math.cos(ang), Math.sin(ang), 14);
      if (d > bd) {
        bd = d;
        best = ang;
      }
    }
    return best;
  }

  /**
   * Local steering. Feel ahead with whiskers; when a wall is in the way, turn along it and keep going
   * the same way round until the goal direction is clear again. That takes a bot along a facade to its
   * corner or its doorway, through a doorway without clipping the frame, and round furniture and cars.
   */
  private steer(api: AiApi, dt: number, goalDist: number) {
    const inp = this.inp;
    this.sideT -= dt;
    this.probeT -= dt;
    if (this.probeT > 0) {
      // between probes keep the last steered heading (probing every frame for 250 bots is too much)
      if (this.side) {
        inp.x = this.steerX;
        inp.z = this.steerZ;
        inp.sprint = false;
      }
      return;
    }
    this.probeT = 0.09 + this.r() * 0.04;
    const look = inp.sprint ? 3.6 : 2.4;
    const gx = inp.x, gz = inp.z;
    const rot = (ang: number) => {
      const c = Math.cos(ang), s = Math.sin(ang);
      return [gx * c - gz * s, gx * s + gz * c] as const;
    };
    const ahead = this.feel(api, gx, gz, look);
    if (!this.side) {
      if (ahead >= look) {
        // shoulders: don't scrape along a wall or clip a door frame
        const [lx, lz] = rot(0.5), [rx, rz] = rot(-0.5);
        const dl = this.feel(api, lx, lz, 1.5), dr = this.feel(api, rx, rz, 1.5);
        if (dl < 1.1 || dr < 1.1) {
          const [nx, nz] = rot(dl < dr ? -0.35 : 0.35);
          inp.x = nx;
          inp.z = nz;
        }
        return;
      }
      // something is in the way: go round it on the side with more room, and stay on that side
      const [ax, az] = rot(1.2), [bx, bz] = rot(-1.2);
      this.side = this.feel(api, ax, az, 8) >= this.feel(api, bx, bz, 8) ? 1 : -1;
      this.sideT = goalDist < 0 ? 1.4 : 12;
      this.hitDist = goalDist;
      this.flips = 0;
    } else if (goalDist < 0) {
      // strafing in a fight: no goal to measure progress against, just a short memory
      if (ahead >= look && this.sideT <= 0) {
        this.side = 0;
        return;
      }
    } else if (ahead >= look && goalDist < this.hitDist - 3) {
      // past the obstacle and closer than where we met it: done
      this.side = 0;
      return;
    } else if (this.sideT <= 0) {
      // a long way round and no closer: try the other way once, then let the goal go
      this.flips++;
      if (this.flips >= 2) {
        this.side = 0;
        this.stuckN = 2;
        this.stuckT = 9;
        this.lastPos.copy(this.a.pos);
        return;
      }
      this.side = -this.side;
      this.sideT = 16;
      this.hitDist = goalDist;
    }
    // straight at the goal when that is free, else sweep away from it on the chosen side until there is room
    let found = false;
    for (const ang of [0, 0.45, 0.9, 1.3, 1.7, 2.2, 2.7]) {
      const [nx, nz] = rot(ang * this.side);
      const need = ang === 0 ? look : look * 0.75;
      if ((ang === 0 ? ahead : this.feel(api, nx, nz, need)) >= need) {
        inp.x = nx;
        inp.z = nz;
        found = true;
        break;
      }
    }
    if (!found) {
      // a dead end: turn round, still keeping the wall on the same hand
      const [nx, nz] = rot(Math.PI * 0.92 * this.side);
      inp.x = nx;
      inp.z = nz;
    }
    this.steerX = inp.x;
    this.steerZ = inp.z;
    inp.sprint = false;
  }

  hurtBy(by: Actor | null, now: number) {
    if (by && by !== this.a) {
      this.attacker = by;
      this.attackedAt = now;
    }
  }

  pickDrop(pois: Poi[]) {
    const p = pois[Math.floor(this.r() * pois.length)];
    const a = this.r() * Math.PI * 2, d = this.r() * p.r * 0.8;
    this.goal.set(p.x + Math.cos(a) * d, 0, p.z + Math.sin(a) * d);
  }

  update(api: AiApi, dt: number) {
    const a = this.a;
    if (!a.alive) return;
    const now = api.now;
    this.far = !api.humanNear(a.pos.x, a.pos.z, 650);
    if (now >= this.nextThink) {
      this.think(api);
      this.nextThink = now + (this.far ? 1 : 0.22 + this.r() * 0.1);
    }
    if (this.armT > 0 && !a.sky) {
      this.armT -= dt;
      if (this.armT <= 0 && !a.weapon) a.weapon = randomWeapon(this.r, this.r() < 0.5 ? 0 : 1);
    }
    // --- movement intent ---
    const inp = this.inp;
    inp.jump = inp.crouch = inp.deploy = false;
    inp.sprint = false;
    let dx = this.goal.x - a.pos.x, dz = this.goal.z - a.pos.z;
    let dist = Math.hypot(dx, dz);
    const t = this.target;
    if (this.state === "fight" && t) {
      const tx = t.pos.x - a.pos.x, tz = t.pos.z - a.pos.z;
      const td = Math.hypot(tx, tz);
      const cls = a.weapon ? def(a.weapon.def).cls : "pistol";
      const [lo, hi] = PREF_RANGE[cls];
      this.strafeT -= dt;
      if (this.strafeT <= 0) {
        this.strafe = this.r() < 0.5 ? -1 : 1;
        this.strafeT = 0.6 + this.r() * 1.4;
      }
      const toward = td > hi ? 1 : td < lo ? -0.8 : 0;
      if (!this.far && this.strafeT > 0.15 && this.feel(api, (-tz / td) * this.strafe, (tx / td) * this.strafe, 1.3) < 1.3) {
        this.strafe = -this.strafe;
        this.strafeT = 0.8;
      }
      dx = (tx / td) * toward + (-tz / td) * this.strafe * 0.8;
      dz = (tz / td) * toward + (tx / td) * this.strafe * 0.8;
      dist = Math.hypot(dx, dz) || 1;
      if (this.r() < dt * 0.25) inp.jump = true;
      inp.crouch = cls === "sniper" || cls === "dmr" ? this.r() < 0.6 : false;
    } else if (this.state === "heal") {
      dx = dz = 0;
      dist = 0;
    }
    // (in a fight dx, dz are a blend of closing in and strafing, not a distance to cover)
    if (dist > 1.5 || (this.state === "fight" && t && dist > 0.05)) {
      inp.x = dx / dist;
      inp.z = dz / dist;
      inp.sprint = this.state !== "fight" && this.state !== "loot";
      if (!this.far && !a.sky && !a.swim) this.steer(api, dt, this.state === "fight" ? -1 : dist);
    } else {
      inp.x = inp.z = 0;
      this.side = 0;
    }
    // --- aim ---
    if (t && this.state === "fight") {
      const aimP = t.pos.clone();
      aimP.y += 1.25 * t.scale;
      const dirx = aimP.x - a.pos.x, diry = aimP.y - a.eyeY, dirz = aimP.z - a.pos.z;
      const wantYaw = Math.atan2(-dirx, -dirz);
      const wantPitch = Math.atan2(diry, Math.hypot(dirx, dirz));
      a.yaw = approachAngle(a.yaw, wantYaw, dt * (3 + this.skill * 5));
      a.pitch += (wantPitch - a.pitch) * Math.min(1, dt * 6);
      this.trackT += dt;
    } else if (dist > 1.5) {
      a.yaw = approachAngle(a.yaw, Math.atan2(-inp.x, -inp.z), dt * 6);
      a.pitch *= 0.9;
    }
    if (a.sky) {
      inp.deploy = false;
    }
    if (this.far) {
      // cheap travel when nobody can see this bot
      if (a.sky) {
        a.sky = a.glide = false;
        a.pos.set(this.goal.x, api.col.terrain(this.goal.x, this.goal.z), this.goal.z);
      }
      const sp = 5.5;
      a.pos.x += inp.x * sp * dt;
      a.pos.z += inp.z * sp * dt;
      a.vel.set(inp.x * sp, 0, inp.z * sp);
      const g = api.col.terrain(a.pos.x, a.pos.z);
      a.pos.y = Math.max(g, -1.05);
      a.swim = g < -1.1;
      a.onGround = true;
    } else {
      moveActor(api.col, a, inp, dt);
    }
    // stuck detection: first go round the other way, then hop, and only then give the goal up
    this.stuckT += dt;
    if (this.stuckT > 0.9) {
      if (a.pos.distanceTo(this.lastPos) < 0.45 && dist > 3 && !a.sky && this.state !== "heal") {
        this.stuckN++;
        if (this.stuckN === 1) {
          this.side = this.side ? -this.side : this.r() < 0.5 ? -1 : 1;
          this.sideT = 2.5;
        } else if (this.stuckN === 2) {
          this.inp.jump = true;
          this.side = -this.side || 1;
          this.sideT = 2.5;
        } else {
          // boxed in: back out the way the nearest opening is, and pick the goal again from there
          const ang = this.openAngle(api);
          this.goal.set(a.pos.x + Math.cos(ang) * 14, 0, a.pos.z + Math.sin(ang) * 14);
          this.lootId = null;
          this.chestIdx = -1;
          this.giveUp = 0;
          this.side = 0;
          this.stuckN = 0;
        }
      } else this.stuckN = 0;
      this.lastPos.copy(a.pos);
      this.stuckT = 0;
    }
    // --- combat ---
    a.firing = false;
    this.cooldown -= dt;
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0 && a.weapon) a.weapon.ammoIn = a.weapon.mag;
    }
    a.reload = this.reloadT > 0 && a.weapon ? Math.min(1, 1 - this.reloadT / (a.weapon.reload * 1.15)) : 0;
    if (this.state === "heal") {
      this.healT -= dt;
      if (this.healT <= 0) {
        a.hp = Math.min(a.maxHp, a.hp + 50);
        a.shield = Math.min(a.maxShield, a.shield + 25);
        this.heals--;
        this.state = "roam";
      }
    }
    if (t && this.state === "fight" && a.weapon && now > this.reactUntil && this.reloadT <= 0 && this.cooldown <= 0) {
      const w = a.weapon;
      const d = def(w.def);
      const dist3 = a.pos.distanceTo(t.pos);
      if (dist3 < Math.max(w.range * 2.5, 60)) {
        const origin = new THREE.Vector3(a.pos.x, a.eyeY - 0.1, a.pos.z);
        const aimP = t.pos.clone();
        aimP.y += (this.r() < 0.15 + this.skill * 0.15 ? 1.6 : 1.1) * t.scale;
        const dir = aimP.sub(origin).normalize();
        // aim settles from ~7 degrees to ~(2.6 - skill) degrees while tracking
        const settle = Math.max(0, 1 - this.trackT / (1.8 - this.skill));
        const err = 2.6 - this.skill * 1.4 + settle * 5 + (t.vel.length() > 6 ? 1.2 : 0) + (a.vel.length() > 4 ? 0.8 : 0);
        api.shoot(a, w, origin, dir, err);
        a.firing = true;
        w.ammoIn--;
        const rate = 60 / w.rpm;
        if (d.burst) {
          this.burst++;
          this.cooldown = this.burst % d.burst === 0 ? rate * 4 : rate;
        } else this.cooldown = d.auto ? rate * (1 + this.r() * 0.6) : Math.max(rate, 0.35 + this.r() * 0.4);
        if (d.auto && this.r() < 0.08) this.cooldown += 0.5 + this.r() * 0.6; // burst pauses
        if (w.ammoIn <= 0) this.reloadT = w.reload * 1.15;
      }
    }
  }

  private think(api: AiApi) {
    const a = this.a;
    const now = api.now;
    if (a.sky) {
      this.state = "drop";
      return;
    }
    // targets
    const sight = 70 + this.skill * 80;
    let best: Actor | null = null;
    let bestScore = Infinity;
    for (const o of api.combatants()) {
      if (o === a || !o.alive || o.sky || o.inPlane || (a.team >= 0 && o.team === a.team)) continue;
      const d = o.pos.distanceTo(a.pos);
      if (d > sight && o !== this.attacker) continue;
      if (d > 400) continue;
      const toYaw = Math.atan2(-(o.pos.x - a.pos.x), -(o.pos.z - a.pos.z));
      const inFov = Math.abs(angleDiff(toYaw, a.yaw)) < 1.1 || d < 18 || o === this.attacker;
      if (!inFov) continue;
      if (this.far) {
        if (d < 45) { best = o; bestScore = d; }
        continue;
      }
      if (!api.col.los(a.pos.x, a.eyeY, a.pos.z, o.pos.x, o.pos.y + 1.2 * o.scale, o.pos.z)) continue;
      const score = d - (o === this.attacker ? 60 : 0);
      if (score < bestScore) {
        best = o;
        bestScore = score;
      }
    }
    if (best && a.weapon) {
      if (this.target !== best) {
        this.reactUntil = now + 0.75 - this.skill * 0.4 + this.r() * 0.25;
        this.trackT = 0;
      }
      this.target = best;
      if ((a.hp + a.shield) < 45 && this.heals > 0 && best.pos.distanceTo(a.pos) > 60) {
        this.state = "heal";
        this.healT = 3;
        this.target = null;
        return;
      }
      this.state = "fight";
      return;
    }
    this.target = null;
    if (this.state === "heal") return;
    if (a.hp < 60 && this.heals > 0) {
      this.state = "heal";
      this.healT = 3;
      return;
    }
    // storm
    const z = api.zone;
    if (api.live && Math.hypot(a.pos.x - z.next.x, a.pos.z - z.next.z) > z.next.r * 0.85) {
      this.state = "storm";
      const ang = this.r() * Math.PI * 2;
      const rr = z.next.r * 0.5 * this.r();
      this.goal.set(z.next.x + Math.cos(ang) * rr, 0, z.next.z + Math.sin(ang) * rr);
      return;
    }
    // loot when weak
    if (!this.far && (!a.weapon || a.weapon.score < 55)) {
      if (this.lootId && api.loot.items.has(this.lootId)) {
        const g = api.loot.items.get(this.lootId)!;
        if (Math.hypot(g.x - a.pos.x, g.z - a.pos.z) < 2.2 && Math.abs(g.y - a.pos.y) < 2) {
          api.takeItem(a, this.lootId);
          this.lootId = null;
        } else if (now < this.giveUp) {
          this.goal.set(g.x, 0, g.z);
          this.state = "loot";
          return;
        }
      }
      if (this.chestIdx >= 0) {
        const c = api.loot.chests[this.chestIdx];
        if (!c.open && Math.hypot(c.x - a.pos.x, c.z - a.pos.z) < 2.4 && Math.abs(c.y - a.pos.y) < 2) {
          api.openChest(a, this.chestIdx);
          this.chestIdx = -1;
        } else if (!c.open && now < this.giveUp) {
          this.goal.set(c.x, 0, c.z);
          this.state = "loot";
          return;
        }
        this.chestIdx = -1;
      }
      let bestD = 45;
      this.lootId = null;
      api.loot.forEachNear(a.pos.x, a.pos.z, 45, (g) => {
        if (g.item.t !== "w" || Math.abs(g.y - a.pos.y) > 3) return;
        if (a.weapon && g.item.w.score <= a.weapon.score) return;
        const d = Math.hypot(g.x - a.pos.x, g.z - a.pos.z);
        if (d < bestD) {
          bestD = d;
          this.lootId = g.id;
        }
      });
      if (!this.lootId) {
        api.loot.chestsNear(a.pos.x, a.pos.z, 40, (c) => {
          if (Math.abs(c.y - a.pos.y) > 3) return;
          const d = Math.hypot(c.x - a.pos.x, c.z - a.pos.z);
          if (d < bestD) {
            bestD = d;
            this.chestIdx = c.i;
          }
        });
      }
      if (this.lootId || this.chestIdx >= 0) {
        this.giveUp = now + 9;
        this.state = "loot";
        return;
      }
    }
    // roam to a POI inside the next circle
    if (this.objective && Math.hypot(this.objective.x - a.pos.x, this.objective.z - a.pos.z) > 22) {
      if (this.state !== "roam" || Math.hypot(this.goal.x - this.objective.x, this.goal.z - this.objective.z) > 26) {
        const ang = this.r() * 6.28, rr = this.r() * 16;
        this.goal.set(this.objective.x + Math.cos(ang) * rr, 0, this.objective.z + Math.sin(ang) * rr);
      }
      this.state = "roam";
      return;
    }
    if (this.state !== "roam" || Math.hypot(this.goal.x - a.pos.x, this.goal.z - a.pos.z) < 8) {
      const inside = api.pois.filter((p) => Math.hypot(p.x - z.next.x, p.z - z.next.z) < z.next.r * 0.9);
      const list = inside.length ? inside : api.pois;
      const p = list[Math.floor(this.r() * list.length)];
      const ang = this.r() * Math.PI * 2, d = this.r() * p.r * 0.6;
      const tx = p.x + Math.cos(ang) * d, tz = p.z + Math.sin(ang) * d;
      // short legs so they explore instead of crossing the map in one line
      const vx = tx - a.pos.x, vz = tz - a.pos.z, l = Math.hypot(vx, vz);
      const leg = Math.min(l, 250 + this.r() * 250);
      this.goal.set(a.pos.x + (vx / (l || 1)) * leg, 0, a.pos.z + (vz / (l || 1)) * leg);
    }
    this.state = "roam";
  }
}

// ------------------------------------------------------------------------------------------------
type BossAttack = "lava" | "slam" | "blunderbuss" | "cannon" | "minigun" | "rockets";

/**
 * World bosses: they only wake up when you come close, never snipe from range, telegraph every attack
 * (wind-up + red ground ring) so it can be dodged, and stagger at 2/3 and 1/3 health.
 */
export class BossBrain {
  home: THREE.Vector3;
  target: Actor | null = null;
  private atkA = 1.5;
  private atkB = 4;
  private summoned = false;
  private wind: { kind: BossAttack; t: number; tgt: Actor } | null = null;
  private stunT = 0;
  private staggers = 0;
  aggro = false;
  inp: MoveInput = { x: 0, z: 0, jump: false, sprint: false, crouch: false, deploy: false };

  constructor(public a: Actor, public style: "magma" | "pirate" | "mech") {
    this.home = a.pos.clone();
  }

  private start(api: AiApi, kind: BossAttack, tgt: Actor) {
    const a = this.a;
    const wind = kind === "slam" ? 1.1 : kind === "minigun" ? 0.9 : 0.75;
    this.wind = { kind, t: wind, tgt };
    if (kind === "slam") api.telegraph(a.pos.x, a.pos.y, a.pos.z, 8, wind);
    else if (kind === "lava" || kind === "cannon" || kind === "rockets") api.telegraph(tgt.pos.x, tgt.pos.y, tgt.pos.z, kind === "rockets" ? 7 : 5.5, wind + 0.9);
  }

  update(api: AiApi, dt: number) {
    const a = this.a;
    if (!a.alive) return;
    if (!api.humanNear(a.pos.x, a.pos.z, 400)) {
      a.hp = Math.min(a.maxHp, a.hp + a.maxHp * 0.02 * dt);
      return;
    }
    // stagger at 2/3 and 1/3 health: stunned and open for a few seconds
    const frac = a.hp / a.maxHp;
    if ((this.staggers === 0 && frac < 0.66) || (this.staggers === 1 && frac < 0.33)) {
      this.staggers++;
      this.stunT = 3.2;
      this.wind = null;
    }
    this.inp.x = this.inp.z = 0;
    a.firing = false;
    if (this.stunT > 0) {
      this.stunT -= dt;
      a.yaw += dt * 1.5;
      moveActor(api.col, a, this.inp, dt);
      return;
    }
    let best: Actor | null = null;
    let bd = this.aggro ? 48 : 30;
    for (const o of api.combatants()) {
      if (!o.alive || o === a || o.kind === "boss" || o.sky || o.inPlane) continue;
      const d = o.pos.distanceTo(a.pos);
      if (d < bd && api.col.los(a.pos.x, a.eyeY, a.pos.z, o.pos.x, o.pos.y + 1.2, o.pos.z)) {
        best = o;
        bd = d;
      }
    }
    this.target = best;
    const leash = a.pos.distanceTo(this.home);
    if (this.wind) {
      // winding up: stand still, then strike
      this.wind.t -= dt;
      const t = this.wind.tgt;
      a.yaw = approachAngle(a.yaw, Math.atan2(-(t.pos.x - a.pos.x), -(t.pos.z - a.pos.z)), dt * 2);
      if (this.wind.t <= 0) {
        if (t.alive) api.bossAttack(a, this.wind.kind, t);
        a.firing = true;
        this.wind = null;
      }
      moveActor(api.col, a, this.inp, dt);
      return;
    }
    if (!best || leash > 75) {
      this.aggro = false;
      const dx = this.home.x - a.pos.x, dz = this.home.z - a.pos.z, d = Math.hypot(dx, dz);
      if (d > 3) {
        this.inp.x = dx / d;
        this.inp.z = dz / d;
        a.yaw = approachAngle(a.yaw, Math.atan2(-dx, -dz), dt * 3);
      }
      if (!best) a.hp = Math.min(a.maxHp, a.hp + a.maxHp * 0.03 * dt);
    } else {
      this.aggro = true;
      const dx = best.pos.x - a.pos.x, dz = best.pos.z - a.pos.z, d = Math.hypot(dx, dz);
      a.yaw = approachAngle(a.yaw, Math.atan2(-dx, -dz), dt * 2.5);
      if (d > 10) {
        this.inp.x = (dx / d) * 0.6;
        this.inp.z = (dz / d) * 0.6;
      }
      this.atkA -= dt;
      this.atkB -= dt;
      if (this.style === "magma") {
        if (this.atkB <= 0 && d < 10) { this.start(api, "slam", best); this.atkB = 7; }
        else if (this.atkA <= 0 && d < 28) { this.start(api, "lava", best); this.atkA = 3.4; }
      } else if (this.style === "pirate") {
        if (this.atkA <= 0 && d < 13) { this.start(api, "blunderbuss", best); this.atkA = 2.4; }
        else if (this.atkB <= 0 && d < 30) { this.start(api, "cannon", best); this.atkB = 6.5; }
        if (!this.summoned && a.hp < a.maxHp * 0.5) { api.summon(a, 2); this.summoned = true; }
      } else {
        if (this.atkA <= 0 && d < 24) { this.start(api, "minigun", best); this.atkA = 3.8; }
        else if (this.atkB <= 0 && d < 32) { this.start(api, "rockets", best); this.atkB = 7.5; }
      }
    }
    moveActor(api.col, a, this.inp, dt);
  }
}

export function angleDiff(a: number, b: number) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function approachAngle(cur: number, want: number, max: number) {
  const d = angleDiff(want, cur);
  return cur + Math.max(-max, Math.min(max, d));
}
