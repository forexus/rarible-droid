// Total Annihilation: conquest for five teams of fifty on the whole planet.
//  - every district is a control point. Standing on it with more fighters than any rival captures it, faster
//    the bigger the net advantage; equal numbers contest it and nothing moves.
//  - every team starts with 1,000 tickets. A death costs one (a medic who reaches a downed teammate in time
//    saves it), and every few seconds a team bleeds one ticket for each control point the leading rival holds
//    more than it does.
//  - a team at zero is out. The last team standing wins; after 45 minutes the most tickets win.
import * as THREE from "three";
import type { Actor } from "../game/actor";
import { randomWeapon } from "../game/weapons";
import type { PlanetRoyale } from "./royale";
import { walk } from "./zone";

export const TEAMS = [
  { name: "Red", color: "#ff4b3e" },
  { name: "Blue", color: "#3e9bff" },
  { name: "Green", color: "#45c95a" },
  { name: "Gold", color: "#ffc21c" },
  { name: "Violet", color: "#b06bff" },
];
const HOME = ["resort", "lighthouse", "industrial", "university", "radio"];
const TICKETS = 1000;
const MATCH = 45 * 60;
const FLAG_R = 55;
const RESPAWN = 9;
const REVIVE_R = 9;
const REVIVE_T = 6;

type Flag = { id: string; name: string; d: THREE.Vector3; owner: number; cap: number; prog: number; n: number[]; contested: boolean };

export class Annihilation {
  tickets = TEAMS.map(() => TICKETS);
  out = TEAMS.map(() => false);
  flags: Flag[] = [];
  left = MATCH;
  myTeam = 0;
  private respawn = new Map<string, { at: number; where: THREE.Vector3 }>();
  private bleedT = 0;
  private thinkT = 0;
  private capT = 0;
  private el: HTMLDivElement;
  private objective = new Map<string, number>();
  private markers = new Map<string, THREE.Sprite>();
  private over = false;
  revives = 0;

  constructor(private g: PlanetRoyale) {
    for (const p of g.P.data.pois) {
      const h = HOME.indexOf(p.id);
      this.flags.push({ id: p.id, name: p.name, d: new THREE.Vector3(p.d[0], p.d[1], p.d[2]).normalize(), owner: h, cap: h, prog: h >= 0 ? 1 : 0, n: TEAMS.map(() => 0), contested: false });
    }
    this.el = document.createElement("div");
    this.el.style.cssText = 'position:absolute;left:50%;top:62px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none;font:800 20px "Barlow Condensed",Impact,sans-serif;color:#fff;text-shadow:0 2px 0 #000;z-index:5';
    g.hud.root.appendChild(this.el);
  }

  base(team: number) {
    return this.flags.find((f) => f.id === HOME[team])!.d;
  }

  /** team vehicles at every base: a tank, a helicopter and three cars, parked on the streets round it */
  addVehicles() {
    const P = this.g.P;
    const V = (P.data.vehicles ??= []);
    if ((P.data as unknown as { taVehicles?: boolean }).taVehicles) return;
    (P.data as unknown as { taVehicles?: boolean }).taVehicles = true;
    for (let t = 0; t < TEAMS.length; t++) {
      const b = this.base(t);
      const spots: number[][] = [];
      for (const r of P.data.roads) {
        if (r.kind !== "street") continue;
        for (let k = 2; k < r.pts.length - 2; k += 3) {
          const p = r.pts[k];
          const ang = Math.acos(Math.min(1, p[0] * b.x + p[1] * b.y + p[2] * b.z)) * P.R;
          if (ang < 150 && ang > 25 && !r.bridge[k] && spots.every((s) => Math.hypot(s[0] - p[0], s[1] - p[1], s[2] - p[2]) * P.R > 22)) spots.push(p);
        }
      }
      ["tank", "heli", "jeep", "car", "truck"].forEach((type, i) => {
        const p = spots[(i * 7) % Math.max(1, spots.length)];
        if (!p) return;
        V.push({ type, d: [p[0], p[1], p[2]], y: p[3] + (type === "heli" ? 0.6 : 0.4), yaw: i * 1.3, locked: false });
      });
    }
  }

  /** teams, home spawns and starting kit for everybody (called once the bots exist) */
  setup() {
    const g = this.g;
    let i = 1;
    g.me.team = this.myTeam;
    for (const b of g.bots.values()) {
      b.a.team = i % TEAMS.length;
      i++;
    }
    for (const a of g.actors.values()) {
      if (a.kind === "boss") continue;
      this.mark(a);
      if (a !== g.me) this.place(a, this.spawnFor(a), true);
    }
    this.kit();
  }

  private mark(a: Actor) {
    if (this.markers.has(a.id) || a.team < 0) return;
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const x = c.getContext("2d")!;
    x.fillStyle = TEAMS[a.team].color;
    x.strokeStyle = "#000";
    x.lineWidth = 3;
    x.beginPath();
    x.moveTo(16, 3); x.lineTo(29, 16); x.lineTo(16, 29); x.lineTo(3, 16); x.closePath();
    x.fill(); x.stroke();
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false }));
    s.scale.setScalar(0.34);
    s.position.y = 2.3;
    a.rig.root.add(s);
    this.markers.set(a.id, s);
  }

  /** the player's starting weapons: nobody has time to loot in a war */
  kit() {
    const g = this.g;
    g.slots[0] = g.makeItem("ranger", 2);
    g.slots[1] = g.makeItem("viper", 1);
    g.slot = 0;
    g.ammo.medium = Math.max(g.ammo.medium, 180);
    g.ammo.light = Math.max(g.ammo.light, 150);
    g.me.hp = 100;
    g.me.shield = 50;
    g.me.setWeaponVisual("ranger", 2);
  }

  /** nearest control point the team holds, else its base */
  spawnFor(a: Actor) {
    const g = this.g;
    const at = g.worldDir(a.pos, new THREE.Vector3());
    let best = this.base(a.team), bd = Infinity;
    for (const f of this.flags) {
      if (f.owner !== a.team || f.contested) continue;
      const d = f.d.angleTo(at);
      if (d < bd) { bd = d; best = f.d; }
    }
    return walk(best, Math.random() * 6.3, (20 + Math.random() * 70) / g.P.R);
  }

  /** put an actor on the ground at a planet direction: in the bubble if it is near, else as a far walker */
  place(a: Actor, d: THREE.Vector3, fresh = false) {
    const g = this.g, P = g.P;
    const h = Math.max(0, P.height(d));
    g.F.toLocal(d.clone().multiplyScalar(P.R + h + 0.2), a.pos);
    a.vel.set(0, 0, 0);
    a.sky = a.glide = a.inPlane = false;
    a.alive = true;
    a.hp = 100;
    a.shield = fresh ? 25 : 0;
    if (a === g.me) return;
    if (!a.weapon) a.weapon = randomWeapon(Math.random, 1 + Math.floor(Math.random() * 3));
    const near = g.geo(d) < 300;
    if (near) {
      g.farBots.delete(a.id);
      a.pos.y = g.col.ground(a.pos.x, a.pos.z, a.pos.y + 40, 0.4, 0.3);
      a.rig.root.visible = true;
    } else g.farBots.set(a.id, { goal: this.goalDir(a), landAt: 0, armAt: 0 });
    const b = g.bots.get(a.id);
    if (b) {
      b.state = "roam";
      b.target = null;
      b.goal.set(a.pos.x, 0, a.pos.z);
    }
  }

  placePlayer(d: THREE.Vector3) {
    const g = this.g, me = g.me;
    g.ride = null;
    g.reanchor(d);
    me.sky = me.glide = me.inPlane = false;
    me.vehicle = null;
    me.pos.set(0, 0, 0);
    me.pos.y = g.col.ground(0, 0, g.col.terrain(0, 0) + 60, 0.4, 0.3);
    me.vel.set(0, 0, 0);
    me.alive = true;
    g.camTarget.copy(me.pos);
  }

  /** which control point a bot goes for: mostly the nearest it does not hold, sometimes one of its own under attack */
  private pick(a: Actor) {
    const at = this.g.worldDir(a.pos, new THREE.Vector3());
    const cand = this.flags
      .map((f, i) => ({ i, f, d: f.d.angleTo(at) }))
      .filter((x) => x.f.owner !== a.team || x.f.contested || x.f.cap !== a.team)
      .sort((p, q) => p.d - q.d);
    if (!cand.length) return Math.floor(Math.random() * this.flags.length);
    const k = Math.min(cand.length - 1, Math.floor(Math.random() * Math.random() * 3));
    return cand[k].i;
  }

  goalDir(a: Actor) {
    let i = this.objective.get(a.id);
    if (i === undefined) {
      i = this.pick(a);
      this.objective.set(a.id, i);
    }
    return walk(this.flags[i].d, Math.random() * 6.3, (Math.random() * 30) / this.g.P.R);
  }

  /** a death: the ticket goes unless a teammate is close enough to pick the fighter up again */
  onDeath(a: Actor) {
    if (a.team < 0 || this.over) return;
    const g = this.g;
    let medic = false;
    if (!g.farBots.has(a.id))
      for (const o of g.actors.values())
        if (o !== a && o.alive && o.team === a.team && !g.farBots.has(o.id) && o.pos.distanceToSquared(a.pos) < REVIVE_R * REVIVE_R) { medic = true; break; }
    if (medic && Math.random() < 0.6) {
      // revived on the spot after a few seconds: no ticket lost
      this.respawn.set(a.id, { at: g.t + REVIVE_T, where: g.worldDir(a.pos, new THREE.Vector3()) });
      this.revives++;
      if (a === g.me) g.hud.toast(`<div style="color:${TEAMS[a.team].color}">A teammate is reviving you</div>`, REVIVE_T);
      return;
    }
    this.tickets[a.team] = Math.max(0, this.tickets[a.team] - 1);
    if (this.tickets[a.team] <= 0) return this.eliminate(a.team);
    this.respawn.set(a.id, { at: g.t + RESPAWN, where: this.spawnFor(a) });
    if (a === g.me) g.hud.toast(`<div>Redeploying in ${RESPAWN} s</div><div style="font-size:16px">One ticket lost</div>`, RESPAWN);
  }

  private eliminate(team: number) {
    if (this.out[team]) return;
    this.out[team] = true;
    this.tickets[team] = 0;
    const g = this.g;
    for (const f of this.flags) if (f.owner === team) { f.owner = -1; f.prog = 0; f.cap = -1; }
    for (const a of g.actors.values()) {
      if (a.team !== team) continue;
      this.respawn.delete(a.id);
      if (a.alive && a !== g.me) { a.alive = false; a.hp = 0; }
    }
    g.hud.feed(`<b style="color:${TEAMS[team].color}">${TEAMS[team].name} team</b> is annihilated`);
    if (team === this.myTeam) this.end();
  }

  private end() {
    if (this.over) return;
    this.over = true;
    const g = this.g;
    const order = TEAMS.map((_, i) => i).sort((a, b) => this.tickets[b] - this.tickets[a]);
    const rank = order.indexOf(this.myTeam) + 1;
    g.place = rank;
    g.totalPlayers = TEAMS.length;
    const won = rank === 1 && !this.out[this.myTeam];
    g.finish(won, won ? `${TEAMS[this.myTeam].name} team wins the war` : `${TEAMS[order[0]].name} team wins · your team placed ${rank} of ${TEAMS.length}`);
  }

  update(dt: number) {
    const g = this.g, P = g.P;
    if (this.over || g.phase !== "live") return;
    this.left -= dt;
    // respawns and revives
    for (const [id, r] of this.respawn) {
      if (g.t < r.at) continue;
      this.respawn.delete(id);
      const a = g.actors.get(id);
      if (!a || this.out[a.team]) continue;
      if (a === g.me) {
        this.placePlayer(r.where);
        this.kit();
      } else {
        a.weapon = null;
        this.objective.delete(id);
        this.place(a, r.where);
      }
    }
    // who stands on which control point
    this.capT -= dt;
    if (this.capT <= 0) {
      const step = 0.5;
      this.capT = step;
      for (const f of this.flags) f.n.fill(0);
      const w = new THREE.Vector3();
      const reach = FLAG_R / P.R;
      for (const a of g.actors.values()) {
        if (!a.alive || a.team < 0 || a.sky) continue;
        g.worldDir(a.pos, w);
        for (const f of this.flags) if (f.d.dot(w) > Math.cos(reach)) { f.n[a.team]++; break; }
      }
      for (const f of this.flags) {
        let top = -1, second = 0;
        for (let t = 0; t < TEAMS.length; t++) {
          if (top < 0 || f.n[t] > f.n[top]) { if (top >= 0) second = Math.max(second, f.n[top]); top = t; }
          else second = Math.max(second, f.n[t]);
        }
        const net = f.n[top] - second;
        f.contested = f.n[top] > 0 && net === 0;
        if (net <= 0) continue;
        // net advantage sets the pace: one fighter takes a point in 24 s, four or more in 6 s
        const rate = (Math.min(4, net) / 24) * step;
        if (f.cap === top) {
          f.prog = Math.min(1, f.prog + rate);
          if (f.prog >= 1 && f.owner !== top) {
            f.owner = top;
            g.hud.feed(`<b style="color:${TEAMS[top].color}">${TEAMS[top].name}</b> captured ${f.name}`);
            if (top === this.myTeam && f.n[top] > 0 && this.near(f)) g.gainXp(60);
          }
        } else {
          f.prog -= rate;
          if (f.prog <= 0) {
            if (f.owner >= 0 && f.owner !== top) g.hud.feed(`<b style="color:${TEAMS[f.owner].color}">${TEAMS[f.owner].name}</b> lost ${f.name}`);
            f.owner = -1;
            f.cap = top;
            f.prog = 0;
          }
        }
      }
    }
    // ticket bleed: one ticket for every control point the leading rival is ahead by
    this.bleedT -= dt;
    if (this.bleedT <= 0) {
      this.bleedT = 5;
      const held = TEAMS.map((_, t) => this.flags.filter((f) => f.owner === t).length);
      for (let t = 0; t < TEAMS.length; t++) {
        if (this.out[t]) continue;
        let lead = 0;
        for (let o = 0; o < TEAMS.length; o++) if (o !== t && !this.out[o]) lead = Math.max(lead, held[o]);
        const loss = Math.max(0, lead - held[t]);
        if (loss > 0) {
          this.tickets[t] = Math.max(0, this.tickets[t] - loss);
          if (this.tickets[t] <= 0) this.eliminate(t);
        }
      }
    }
    // bots re-think their objective now and then
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = 1;
      const l = new THREE.Vector3();
      for (const b of g.bots.values()) {
        const a = b.a;
        if (!a.alive) continue;
        let i = this.objective.get(a.id);
        const f = i !== undefined ? this.flags[i] : null;
        if (!f || (f.owner === a.team && !f.contested && f.prog >= 1 && Math.random() < 0.25) || Math.random() < 0.01) {
          i = this.pick(a);
          this.objective.set(a.id, i);
          const far = g.farBots.get(a.id);
          if (far) far.goal = this.goalDir(a);
        }
        if (!g.farBots.has(a.id)) {
          g.F.toLocal(l.copy(this.flags[i!].d).multiplyScalar(P.R), l);
          (b as unknown as { objective: THREE.Vector3 | null }).objective = (b as unknown as { objective: THREE.Vector3 | null }).objective ?? new THREE.Vector3();
          (b as unknown as { objective: THREE.Vector3 }).objective.set(l.x, 0, l.z);
        }
      }
      for (const [id, s] of this.markers) {
        const a = g.actors.get(id);
        if (a) s.visible = a.alive && a !== g.me;
      }
    }
    const alive = TEAMS.map((_, t) => t).filter((t) => !this.out[t]);
    if (alive.length <= 1 || this.left <= 0) this.end();
    this.draw();
  }

  private near(f: Flag) {
    const g = this.g;
    return f.d.angleTo(g.worldDir(g.me.pos, new THREE.Vector3())) * g.P.R < FLAG_R;
  }

  private drawT = 0;
  private draw() {
    this.drawT -= 1;
    if (this.drawT > 0) return;
    this.drawT = 12;
    const g = this.g;
    const mm = Math.max(0, Math.floor(this.left / 60)), ss = Math.max(0, Math.floor(this.left % 60));
    const held = TEAMS.map((_, t) => this.flags.filter((f) => f.owner === t).length);
    const teams = TEAMS.map((T, t) =>
      `<div style="min-width:86px;padding:3px 9px 4px;border-radius:8px;background:rgba(10,12,14,.72);border:2px solid ${t === this.myTeam ? "#fff" : "transparent"};opacity:${this.out[t] ? 0.35 : 1}">` +
      `<div style="font-size:13px;letter-spacing:.06em;color:${T.color}">${T.name.toUpperCase()}${t === this.myTeam ? " · YOU" : ""}</div>` +
      `<div style="display:flex;align-items:baseline;gap:6px"><span style="font-size:24px;line-height:1">${this.tickets[t]}</span><span style="font-size:13px;opacity:.8">${held[t]} pts</span></div>` +
      `<div style="height:4px;margin-top:3px;background:#2a2d31;border-radius:2px"><div style="height:100%;width:${(this.tickets[t] / TICKETS) * 100}%;background:${T.color};border-radius:2px"></div></div></div>`).join("");
    const pips = this.flags.map((f) => {
      const c = f.owner >= 0 ? TEAMS[f.owner].color : "#8a8f96";
      return `<span title="${f.name}" style="width:13px;height:13px;border-radius:3px;background:${c};outline:${f.contested || (f.cap >= 0 && f.cap !== f.owner) ? "2px solid #fff" : "1px solid #000"};display:inline-block"></span>`;
    }).join("");
    const at = g.worldDir(g.me.pos, new THREE.Vector3());
    const here = this.flags.find((f) => f.d.angleTo(at) * g.P.R < FLAG_R);
    let line = "";
    if (here) {
      const c = here.cap >= 0 ? TEAMS[here.cap].color : "#8a8f96";
      const st = here.contested ? "CONTESTED" : here.owner === this.myTeam && here.prog >= 1 ? "HELD" : here.cap === this.myTeam ? "CAPTURING" : here.owner === this.myTeam ? "LOSING" : here.n[this.myTeam] > 0 ? "NEUTRALISING" : "ENEMY POINT";
      line = `<div style="min-width:300px;padding:5px 12px 7px;border-radius:8px;background:rgba(10,12,14,.72);text-align:center"><div style="font-size:17px">${here.name.toUpperCase()} · ${st}</div>` +
        `<div style="height:7px;margin-top:4px;background:#2a2d31;border-radius:4px"><div style="height:100%;width:${here.prog * 100}%;background:${c};border-radius:4px"></div></div>` +
        `<div style="font-size:13px;opacity:.85;margin-top:3px">${TEAMS.map((T, t) => (here.n[t] ? `<span style="color:${T.color}">${here.n[t]}</span>` : "")).filter(Boolean).join(" vs ") || "nobody here"}</div></div>`;
    } else {
      const tgt = this.flags.filter((f) => f.owner !== this.myTeam).sort((p, q) => p.d.angleTo(at) - q.d.angleTo(at))[0];
      if (tgt) line = `<div style="padding:3px 12px;border-radius:8px;background:rgba(10,12,14,.6);font-size:16px">Nearest objective: ${tgt.name} · ${Math.round(tgt.d.angleTo(at) * g.P.R)} m</div>`;
    }
    this.el.innerHTML = `<div style="display:flex;gap:6px;align-items:stretch">${teams}<div style="padding:3px 10px;border-radius:8px;background:rgba(10,12,14,.72);display:flex;align-items:center;font-size:26px">${mm}:${String(ss).padStart(2, "0")}</div></div><div style="display:flex;gap:4px">${pips}</div>${line}`;
  }

  dispose() {
    this.el.remove();
  }
}
