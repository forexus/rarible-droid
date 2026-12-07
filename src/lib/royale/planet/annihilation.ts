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

type Flag = { id: string; name: string; letter: string; d: THREE.Vector3; owner: number; cap: number; prog: number; n: number[]; contested: boolean };
type Squad = { team: number; members: string[]; target: number; mode: "attack" | "defend" };
type Order = "follow" | "attack" | "hold";
const SQUAD = 10;
const SEATS: Record<string, number> = { truck: 9, jeep: 3, car: 3, maserati: 1, sports: 1, heli: 5, apache: 1, tank: 2 };
const AA_RANGE = 280;

/** what marks a control point in the world: a beam, a wall of light round the capture area, its letter and a flak gun */
class FlagFx {
  beam: THREE.Mesh;
  ring: THREE.Mesh;
  tag: THREE.Sprite;
  gun: THREE.Group;
  top = new THREE.Vector3();
  constructor(group: THREE.Group, P: PlanetRoyale["P"], f: Flag) {
    const R = P.R, u = f.d;
    const h = Math.max(0, P.height(u));
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), u);
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 2.2, 320, 14, 1, true), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.beam.position.copy(u).multiplyScalar(R + h + 28 + 160);   // starts above the roofs: on the point you stand under it, not in it
    this.beam.quaternion.copy(q);
    // the ring: a ribbon standing on the ground all the way round the capture area
    const N = 160, pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const e = new THREE.Vector3(0, 1, 0).cross(u).normalize(), so = new THREE.Vector3().crossVectors(u, e);
    const d = new THREE.Vector3();
    for (let k = 0; k <= N; k++) {
      const a = (k / N) * Math.PI * 2;
      d.copy(u).multiplyScalar(Math.cos(FLAG_R / R)).addScaledVector(e, Math.cos(a) * Math.sin(FLAG_R / R)).addScaledVector(so, Math.sin(a) * Math.sin(FLAG_R / R)).normalize();
      const y = Math.max(0, P.height(d)) + 0.12;
      pos.push(d.x * (R + y), d.y * (R + y), d.z * (R + y), d.x * (R + y + 4.5), d.y * (R + y + 4.5), d.z * (R + y + 4.5));
      uv.push(k / N, 0, k / N, 1);
      if (k < N) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    rg.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    rg.setIndex(idx);
    this.ring = new THREE.Mesh(rg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uC: { value: new THREE.Color("#ffffff") }, uT: { value: 0 }, uHot: { value: 0 } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform vec3 uC; uniform float uT; uniform float uHot; varying vec2 vUv;
        void main(){ float f = pow(1.0 - vUv.y, 2.2); float dash = 0.75 + 0.25 * sin(vUv.x * 250.0 - uT * 3.0);
        float pulse = 0.8 + 0.2 * sin(uT * (2.0 + 6.0 * uHot));
        gl_FragColor = vec4(uC * (0.55 + 1.6 * f) * dash * pulse, (0.18 + 0.82 * f) * (0.75 + 0.25 * uHot)); }`,
    }));
    this.ring.frustumCulled = false;
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const x = c.getContext("2d")!;
    x.fillStyle = "rgba(8,10,12,.82)";
    x.beginPath(); x.arc(64, 64, 56, 0, 7); x.fill();
    x.strokeStyle = "#fff"; x.lineWidth = 9; x.stroke();
    x.fillStyle = "#fff"; x.textAlign = "center"; x.textBaseline = "middle";
    x.font = '800 78px "Barlow Condensed", Impact, sans-serif';
    x.fillText(f.letter, 64, 70);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.tag.scale.setScalar(0.06);
    this.tag.renderOrder = 20;
    this.tag.position.copy(u).multiplyScalar(R + h + 70);
    // air defence: a twin flak gun on a pedestal in the middle of the point
    const steel = new THREE.MeshStandardMaterial({ color: "#8d9094", roughness: 0.6, metalness: 0.5 });
    this.gun = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 1.2, 10), steel);
    base.position.y = 0.6;
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 1.7), steel);
    body.position.y = 1.7;
    this.gun.add(base, body);
    for (const sx of [-0.4, 0.4]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 3.4, 8), steel);
      b.rotation.x = -0.9;
      b.position.set(sx, 2.9, -1.0);
      this.gun.add(b);
    }
    this.gun.position.copy(u).multiplyScalar(R + h);
    this.gun.quaternion.copy(q);
    this.top.copy(u).multiplyScalar(R + h + 3.6);
    group.add(this.beam, this.ring, this.tag, this.gun);
  }
  set(color: string, hot: boolean, t: number) {
    (this.beam.material as THREE.MeshBasicMaterial).color.set(color);
    (this.tag.material as THREE.SpriteMaterial).color.set(color);
    const m = this.ring.material as THREE.ShaderMaterial;
    m.uniforms.uC.value.set(color);
    m.uniforms.uT.value = t;
    m.uniforms.uHot.value = hot ? 1 : 0;
  }
}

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
  private markers = new Map<string, THREE.Sprite>();
  private over = false;
  revives = 0;
  squads: Squad[] = [];
  private squadOf = new Map<string, number>();
  private slot = new Map<string, number>();
  private cmdT = 3;
  order: Order = "follow";
  private holdAt = new THREE.Vector3();
  private riders = new Set<string>();
  private rideV: string | null = null;
  private fx: FlagFx[] = [];
  private fxGroup = new THREE.Group();
  private aaT = 0;
  private aaLock = 0;
  private onKey = (e: KeyboardEvent) => {
    if (e.code !== "KeyT" || this.over || !this.g.me.alive) return;
    this.order = this.order === "follow" ? "attack" : this.order === "attack" ? "hold" : "follow";
    this.g.worldDir(this.g.me.pos, this.holdAt);
    this.command();
    const sq = this.squads[0];
    const tgt = sq ? this.flags[sq.target] : null;
    this.g.hud.toast(`<div>Squad order: ${this.order === "follow" ? "Follow me" : this.order === "attack" ? `Attack ${tgt ? tgt.letter + " · " + tgt.name : "the objective"}` : "Hold this position"}</div><div style="font-size:16px">T changes the order</div>`, 2.5);
  };

  constructor(private g: PlanetRoyale) {
    for (const p of g.P.data.pois) {
      const h = HOME.indexOf(p.id);
      this.flags.push({ id: p.id, name: p.name, letter: String.fromCharCode(65 + this.flags.length), d: new THREE.Vector3(p.d[0], p.d[1], p.d[2]).normalize(), owner: h, cap: h, prog: h >= 0 ? 1 : 0, n: TEAMS.map(() => 0), contested: false });
    }
    this.el = document.createElement("div");
    this.el.style.cssText = 'position:absolute;left:50%;top:62px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none;font:800 20px "Barlow Condensed",Impact,sans-serif;color:#fff;text-shadow:0 2px 0 #000;z-index:5';
    g.hud.root.appendChild(this.el);
    for (const f of this.flags) this.fx.push(new FlagFx(this.fxGroup, g.P, f));
    g.scene.add(this.fxGroup);
    window.addEventListener("keydown", this.onKey);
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
      ["tank", "heli", "truck", "truck", "jeep", "car"].forEach((type, i) => {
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
    // squads of ten: the player leads the first squad of their team
    this.squads = [];
    this.squadOf.clear();
    const byTeam: Actor[][] = TEAMS.map(() => []);
    byTeam[this.myTeam].push(g.me);
    for (const b of g.bots.values()) byTeam[b.a.team].push(b.a);
    byTeam.forEach((list, t) => {
      for (let k = 0; k < list.length; k += SQUAD) {
        const members = list.slice(k, k + SQUAD);
        const si = this.squads.length;
        this.squads.push({ team: t, members: members.map((m) => m.id), target: this.flags.findIndex((f) => f.id === HOME[t]), mode: "attack" });
        members.forEach((m, j) => { this.squadOf.set(m.id, si); this.slot.set(m.id, j); });
      }
    });
    this.command(true);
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
    const si = this.squadOf.get(a.id);
    const sq = si !== undefined ? this.squads[si] : null;
    // the player's squad comes back in beside its leader; every other squad at the point nearest its objective
    if (si === 0 && a !== g.me && g.me.alive && this.order !== "attack") return walk(g.worldDir(g.me.pos, new THREE.Vector3()), Math.random() * 6.3, (25 + Math.random() * 20) / g.P.R);
    const at = sq && a !== g.me ? this.flags[sq.target].d : g.worldDir(a.pos, new THREE.Vector3());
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
    // never on the very middle of a point (the flak gun stands there)
    for (const f of this.flags) if (f.d.angleTo(d) * g.P.R < 14) d = walk(f.d, Math.random() * 6.3, (22 + Math.random() * 20) / g.P.R);
    g.reanchor(d);
    me.sky = me.glide = me.inPlane = false;
    me.vehicle = null;
    me.pos.set(0, 0, 0);
    me.pos.y = g.col.ground(0, 0, g.col.terrain(0, 0) + 60, 0.4, 0.3);
    me.vel.set(0, 0, 0);
    me.alive = true;
    g.camTarget.copy(me.pos);
  }

  /** the squad leader: its first member still standing */
  private leader(sq: Squad) {
    for (const id of sq.members) {
      const a = this.g.actors.get(id);
      if (a?.alive) return a;
    }
    return null;
  }

  private enemiesAt(f: Flag, team: number) {
    let n = 0;
    for (let t = 0; t < TEAMS.length; t++) if (t !== team) n += f.n[t];
    return n;
  }

  /** team command: one squad answers a threatened point, the others go out in pairs and hit the same objective together */
  private command(first = false) {
    const g = this.g, R = g.P.R;
    const w = new THREE.Vector3();
    for (let t = 0; t < TEAMS.length; t++) {
      if (this.out[t]) continue;
      const mine = this.squads.map((sq, i) => ({ sq, i })).filter((x) => x.sq.team === t && (x.i !== 0 || this.order === "attack"));
      const where = new Map<number, THREE.Vector3>();
      for (const x of mine) {
        const l = this.leader(x.sq);
        where.set(x.i, l ? g.worldDir(l.pos, new THREE.Vector3()) : this.base(t).clone());
      }
      const free = [...mine];
      // defend: the point with the most enemies on it, by the squad that is closest
      const threat = this.flags.map((f, i) => ({ f, i, e: this.enemiesAt(f, t) })).filter((x) => x.f.owner === t && (x.e > 0 || x.f.contested || x.f.cap !== t)).sort((p, q) => q.e - p.e)[0];
      if (threat && free.length > 1) {
        free.sort((p, q) => where.get(p.i)!.angleTo(threat.f.d) - where.get(q.i)!.angleTo(threat.f.d));
        const d = free.shift()!;
        d.sq.target = threat.i;
        d.sq.mode = "defend";
      }
      // attack in pairs
      const taken = new Set<number>();
      while (free.length) {
        const a = free.shift()!;
        const from = where.get(a.i)!;
        let best = -1, bs = Infinity;
        this.flags.forEach((f, i) => {
          if (f.owner === t && f.cap === t && !f.contested) return;
          const sc = f.d.angleTo(from) * R + 20 * this.enemiesAt(f, t) - (f.owner < 0 ? 140 : 0) - (f.cap === t ? 180 : 0) + (taken.has(i) ? 500 : 0) + (first ? Math.random() * 200 : 0);
          if (sc < bs) { bs = sc; best = i; }
        });
        if (best < 0) best = a.sq.target;
        a.sq.target = best;
        a.sq.mode = "attack";
        taken.add(best);
        // the nearest free squad joins: two squads on one point win it against one
        if (free.length) {
          free.sort((p, q) => where.get(p.i)!.angleTo(this.flags[best].d) - where.get(q.i)!.angleTo(this.flags[best].d));
          const b = free.shift()!;
          b.sq.target = best;
          b.sq.mode = "attack";
        }
      }
      void w;
    }
    // everybody gets the new orders
    for (const b of g.bots.values()) {
      const far = g.farBots.get(b.a.id);
      if (far && b.a.alive) far.goal = this.goalDir(b.a);
    }
  }

  /** where a fighter is ordered to: a place on the ring round their squad's objective (each on their own bearing, so a
   *  squad comes at a point from all sides), or beside the player for the player's squad */
  goalDir(a: Actor) {
    const g = this.g, R = g.P.R;
    const si = this.squadOf.get(a.id) ?? -1;
    const sq = this.squads[si];
    const k = this.slot.get(a.id) ?? 0;
    if (si === 0 && this.order !== "attack") {
      const c = this.order === "follow" ? g.worldDir(g.me.pos, new THREE.Vector3()) : this.holdAt.clone();
      return walk(c, k * 0.7 + 0.4, (5 + (k % 3) * 3.5) / R);
    }
    const f = this.flags[sq ? sq.target : 0];
    return walk(f.d, k * 0.628 + si * 0.9, (sq?.mode === "defend" ? 8 + (k % 4) * 9 : 12 + (k % 3) * 14) / R);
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
    // command re-plans every few seconds; every fighter walks to their place in the plan
    this.cmdT -= dt;
    if (this.cmdT <= 0) {
      this.cmdT = 10;
      this.command();
    }
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = 0.5;
      const l = new THREE.Vector3();
      for (const b of g.bots.values()) {
        const a = b.a;
        if (!a.alive) continue;
        const far = g.farBots.get(a.id);
        const d = this.goalDir(a);
        if (far) {
          if (this.squadOf.get(a.id) === 0 && this.order !== "attack") far.goal = d;
          continue;
        }
        g.F.toLocal(l.copy(d).multiplyScalar(P.R), l);
        const o = ((b as unknown as { objective: THREE.Vector3 | null }).objective ??= new THREE.Vector3());
        o.set(l.x, 0, l.z);
      }
      for (const [id, s] of this.markers) {
        const a = g.actors.get(id);
        if (a) s.visible = a.alive && a !== g.me;
      }
    }
    this.updateRiders();
    this.updateAA(dt);
    const meUp = g.worldDir(g.me.pos, new THREE.Vector3());
    for (let i = 0; i < this.flags.length; i++) {
      const f = this.flags[i];
      this.fx[i].set(f.owner >= 0 ? TEAMS[f.owner].color : "#e8e8e8", f.contested || (f.cap >= 0 && f.cap !== f.owner), g.t);
      // letters only for points this side of the horizon: the far side of the planet must not shine through the ground
      this.fx[i].tag.visible = f.d.dot(meUp) > 0.52;
    }
    const alive = TEAMS.map((_, t) => t).filter((t) => !this.out[t]);
    if (alive.length <= 1 || this.left <= 0) this.end();
    this.draw();
  }

  /** the player's squad rides with them: mates close to the truck (or jeep, or helicopter) climb in and get out where it stops */
  private updateRiders() {
    const g = this.g, me = g.me;
    const v = me.vehicle ? g.vehicles.get(me.vehicle) : null;
    if (v && !v.destroyed) {
      this.rideV = v.id;
      const seats = SEATS[v.type] ?? 1;
      if (this.order === "follow")
        for (const id of this.squads[0]?.members ?? []) {
          if (this.riders.size >= seats) break;
          const a = g.actors.get(id);
          if (!a || a === me || !a.alive || this.riders.has(id) || g.farBots.has(id)) continue;
          if (a.pos.distanceToSquared(v.pos) < 11 * 11 && Math.abs(v.speed) < 4) {
            this.riders.add(id);
            g.hud.toast(`<div style="font-size:18px">${this.riders.size} of your squad aboard</div>`, 1.2);
          }
        }
      for (const id of this.riders) {
        const a = g.actors.get(id);
        if (!a || !a.alive) { this.riders.delete(id); continue; }
        a.pos.set(v.pos.x, v.pos.y + 0.8, v.pos.z);
        a.vel.set(0, 0, 0);
        a.rig.root.visible = false;
      }
    } else if (this.riders.size) {
      const v0 = this.rideV ? g.vehicles.get(this.rideV) : null;
      const c = v0 ? v0.pos : me.pos;
      let k = 0;
      for (const id of this.riders) {
        const a = g.actors.get(id);
        if (!a) continue;
        const ang = (k++ / this.riders.size) * 6.283;
        a.pos.set(c.x + Math.cos(ang) * 4.5, c.y + 1, c.z + Math.sin(ang) * 4.5);
        a.pos.y = g.col.ground(a.pos.x, a.pos.z, a.pos.y + 3, 0.4, 0.3);
        a.rig.root.visible = true;
      }
      this.riders.clear();
      this.rideV = null;
    }
  }

  /** air defence: the flak gun on every enemy-held point engages aircraft that come within range */
  private updateAA(dt: number) {
    const g = this.g, me = g.me, P = g.P;
    const v = me.vehicle ? g.vehicles.get(me.vehicle) : null;
    if (!v || v.destroyed || v.cfg.kind !== "air") { this.aaLock = 0; return; }
    if (v.pos.y - g.col.terrain(v.pos.x, v.pos.z) < 7) { this.aaLock = Math.max(0, this.aaLock - dt); return; }
    const w = g.worldDir(v.pos, new THREE.Vector3());
    let gun = -1, gd = AA_RANGE / P.R;
    this.flags.forEach((f, i) => {
      if (f.owner < 0 || f.owner === this.myTeam) return;
      const d = f.d.angleTo(w);
      if (d < gd) { gd = d; gun = i; }
    });
    if (gun < 0) { this.aaLock = Math.max(0, this.aaLock - dt); return; }
    if (this.aaLock === 0) g.hud.toast(`<div style="color:#ff5a4a">Air defence · ${this.flags[gun].letter}</div><div style="font-size:16px">Flak is locking on: get low or get out</div>`, 2.2);
    this.aaLock += dt;
    if (this.aaLock < 1.6) return;
    this.aaT -= dt;
    if (this.aaT > 0) return;
    this.aaT = 0.22;
    const from = g.F.toLocal(this.fx[gun].top, new THREE.Vector3());
    const miss = new THREE.Vector3((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 5);
    const hit = Math.random() < 0.55;
    const to = v.pos.clone().add(hit ? miss.multiplyScalar(0.2) : miss);
    g.effects.tracer(from, to, "#ffd27a");
    if (hit) {
      g.damageVehicle(v, 26);
      g.effects.impact(to, "metal", 1.4);
    } else if (Math.random() < 0.3) g.effects.explosion(to, 2.2);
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
      return `<span title="${f.name}" style="width:19px;height:19px;border-radius:4px;background:${c};color:#0b0c0e;text-shadow:none;font-size:14px;line-height:19px;text-align:center;outline:${f.contested || (f.cap >= 0 && f.cap !== f.owner) ? "2px solid #fff" : "1px solid #000"};display:inline-block">${f.letter}</span>`;
    }).join("");
    const at = g.worldDir(g.me.pos, new THREE.Vector3());
    const here = this.flags.find((f) => f.d.angleTo(at) * g.P.R < FLAG_R);
    let line = "";
    if (here) {
      const c = here.cap >= 0 ? TEAMS[here.cap].color : "#8a8f96";
      const st = here.contested ? "CONTESTED" : here.owner === this.myTeam && here.prog >= 1 ? "HELD" : here.cap === this.myTeam ? "CAPTURING" : here.owner === this.myTeam ? "LOSING" : here.n[this.myTeam] > 0 ? "NEUTRALISING" : "ENEMY POINT";
      line = `<div style="min-width:300px;padding:5px 12px 7px;border-radius:8px;background:rgba(10,12,14,.72);text-align:center"><div style="font-size:17px">${here.letter} · ${here.name.toUpperCase()} · ${st}</div>` +
        `<div style="height:7px;margin-top:4px;background:#2a2d31;border-radius:4px"><div style="height:100%;width:${here.prog * 100}%;background:${c};border-radius:4px"></div></div>` +
        `<div style="font-size:13px;opacity:.85;margin-top:3px">${TEAMS.map((T, t) => (here.n[t] ? `<span style="color:${T.color}">${here.n[t]}</span>` : "")).filter(Boolean).join(" vs ") || "nobody here"}</div></div>`;
    } else {
      const tgt = this.flags.filter((f) => f.owner !== this.myTeam).sort((p, q) => p.d.angleTo(at) - q.d.angleTo(at))[0];
      const sq = this.squads[0];
      const mates = sq ? sq.members.filter((id) => g.actors.get(id)?.alive).length : 0;
      const cmd = sq ? this.flags[sq.target] : null;
      if (tgt) line = `<div style="padding:3px 12px;border-radius:8px;background:rgba(10,12,14,.6);font-size:16px;text-align:center">Nearest objective: ${tgt.letter} · ${tgt.name} · ${Math.round(tgt.d.angleTo(at) * g.P.R)} m<br><span style="font-size:14px;opacity:.9">Squad ${mates}/${SQUAD} · order: ${this.order === "follow" ? "follow me" : this.order === "attack" ? "attack " + (cmd ? cmd.letter : "") : "hold"} (T)</span></div>`;
    }
    this.el.innerHTML = `<div style="display:flex;gap:6px;align-items:stretch">${teams}<div style="padding:3px 10px;border-radius:8px;background:rgba(10,12,14,.72);display:flex;align-items:center;font-size:26px">${mm}:${String(ss).padStart(2, "0")}</div></div><div style="display:flex;gap:4px">${pips}</div>${line}`;
  }

  dispose() {
    window.removeEventListener("keydown", this.onKey);
    this.fxGroup.removeFromParent();
    this.el.remove();
  }
}
