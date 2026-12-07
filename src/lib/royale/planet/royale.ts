// Primal Royale on the planet. The whole match - weapons, bullets, bots, loot, vehicles, bosses, the
// bunker - is the regular battle royale, simulated inside a flat "bubble" around the player: a local frame
// whose collision world is rebuilt from the sphere (planet/patch.ts). Every 60 m the bubble re-centres and
// everything in it is carried over with one rigid transform, so nothing jumps. Bots beyond the bubble walk
// the globe on great circles and fight each other abstractly until they come close. The storm is a
// spherical cap that starts with the whole planet safe.
import * as THREE from "three";
import { asset } from "../assets";
import { Game, type RoyaleOptions } from "../game/game";
import { Actor } from "../game/actor";
import { Hud } from "../game/hud";
import { createNet } from "../game/net";
import { bananaPlant, loadCarModels, loadWeaponModels } from "../game/models";
import { loadApes, setPlayerApe } from "../game/apes";
import { Vehicle } from "../game/vehicles";
import { def, hashSeed, randomWeapon, rng } from "../game/weapons";
import { setNight, Sky, SKY, SUN_DIR } from "../world/environment";
import { uninstallCurvature } from "../world/curve";
import { cut, greySweep, shared } from "../world/materials";
import type { VehicleType } from "../world/world";
import { CityMeshes } from "./citymesh";
import { Frame, loadPlanet, type Planet } from "./data";
import { Patch } from "./patch";
import { PlanetGrass } from "./grass";
import { TyreMarks } from "./skids";
import { atmosphere, PlanetParts, PlanetTerrain, PlanetTrees, roadsMesh, waterSphere } from "./render";
import { PlanetZone, walk } from "./zone";
import { Skyline, type Ride } from "./skyline";
import { Annihilation } from "./annihilation";

const BUBBLE_R = 380;   // collision radius of the simulation bubble
const REANCHOR = 90;    // re-centre after moving this far from the bubble centre
const FAR_OUT = 350;    // bots further than this leave the bubble (abstract simulation)
const FAR_IN = 300;     // ...and come back in here
const DEG = 180 / Math.PI;
const POD_ALT = 7000;

type Far = { goal: THREE.Vector3; landAt: number; armAt: number };

export class PlanetRoyale extends Game {
  P!: Planet;
  bubble!: Patch;
  F!: Frame;
  root = new THREE.Group();
  renderCam = new THREE.PerspectiveCamera(40, 1, 0.5, 40000);
  pterrain!: PlanetTerrain;
  parts!: PlanetParts;
  trees!: PlanetTrees;
  cityMesh: CityMeshes | null = null;
  pwater!: ReturnType<typeof waterSphere>;
  pgrass!: PlanetGrass;
  skids!: TyreMarks;
  atmo!: THREE.Mesh;
  openDoors = new Set<number>();
  farBots = new Map<string, Far>();
  pickDir: THREE.Vector3 | null = null;
  meW = new THREE.Vector3();
  up = new THREE.Vector3(0, 1, 0);
  lodT = 0;
  private greyT = 0;
  skyline!: Skyline;
  ta: Annihilation | null = null;
  private torch: THREE.PointLight | null = null;
  ride: Ride | null = null;
  /** the render camera eases out of the small jump a re-centre of the bubble leaves */
  private reanchored = false;
  private lastRcQ = new THREE.Quaternion();
  private lastRcP = new THREE.Vector3();
  private lastPivot = new THREE.Vector3();
  private rcQOff = new THREE.Quaternion();
  private rcPOff = new THREE.Vector3();
  private T = new THREE.Matrix4();
  private T3 = new THREE.Matrix3();

  constructor(opts: RoyaleOptions) {
    super(opts);
    this.root.matrixAutoUpdate = false;
    this.dynRoot = this.root;
    this.camScale = 2;
  }

  // ----------------------------------------------------------------------------------------------
  async init() {
    uninstallCurvature();
    const { container } = this.opts;
    const prog = this.opts.onProgress ?? (() => {});
    prog(0.02, "Connecting");
    this.net = await createNet({ online: this.opts.online, name: this.opts.name, maxPlayers: 16, gameId: this.opts.gameId });
    prog(0.08, "Downloading the planet");
    this.P = await loadPlanet((p) => prog(0.08 + p * 0.3, "Downloading the planet"));
    const P = this.P;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap; // filtered with the light's radius: a soft penumbra instead of a hard edge
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
    container.appendChild(r.domElement);
    this.scene.background = SKY.fog;
    prog(0.45, "Shaping the globe");
    await tick();
    setNight(!!this.opts.night);
    this.pterrain = new PlanetTerrain(P);
    this.pterrain.prebuild();
    this.pwater = waterSphere(P);
    this.atmo = atmosphere(P);
    this.scene.add(this.pterrain.group, this.pwater.mesh, this.atmo, this.root);
    prog(0.55, "Raising the cities");
    await tick();
    if (CityMeshes.has(P)) {
      this.cityMesh = new CityMeshes(P, r.capabilities.getMaxAnisotropy());
      await this.cityMesh.load((p) => prog(0.55 + p * 0.2, "Raising the cities"));
      this.scene.add(this.cityMesh.group);
    }
    // anything whose model did not load is drawn the simple way, so nothing is ever an invisible wall
    this.scene.add(roadsMesh(P, !!this.cityMesh?.streetsOk, !!this.cityMesh?.roadsOk));
    this.parts = new PlanetParts(P, this.cityMesh?.modelled);
    this.scene.add(this.parts.group);
    prog(0.78, "Planting trees");
    await loadWeaponModels();
    this.trees = new PlanetTrees(P, bananaPlant());
    this.scene.add(this.trees.group);
    this.skyline = new Skyline(P);
    this.scene.add(this.skyline.group);
    this.pgrass = new PlanetGrass(P);
    this.skids = new TyreMarks(P);
    this.scene.add(this.pgrass.group, this.skids.group);
    this.sky = new Sky(this.scene, r, [], { clouds: false });
    this.scene.add(this.sky.group);
    // distance haze, warmed toward the horizon colour so far hills sink into the sky
    this.scene.fog = new THREE.Fog(SKY.fog.clone().lerp(SKY.horizon, 0.4), 90, 3000);
    this.sky.sun.shadow.radius = 3.4;
    const start = P.data.pois.find((p) => p.id === "city") ?? P.data.pois[0];
    this.setBubble(new THREE.Vector3(start.d[0], start.d[1], start.d[2]).normalize());
    this.setupPost();
    this.root.add(this.effects.group, this.vehicleGroup, this.actorGroup);
    prog(0.86, "Fuelling vehicles");
    await Promise.all([loadCarModels(), loadApes(), loadWeaponModels()]);
    this.spawnVehicles();
    this.effects.ground = (x, z, y) => this.col.ground(x, z, y, 1.0, 0.1);
    // the HUD map is the whole globe, unrolled (x = longitude, z = -latitude, in degrees)
    const mapPois = P.data.pois.filter((p) => p.id !== "carrier").map((p) => ({ id: p.id, name: p.name, x: p.lon, z: -p.lat * 2, r: p.r, tier: p.tier, desc: p.desc }));
    this.hud = new Hud(container, 360, mapPois);
    (this.hud as unknown as { mapImg: HTMLImageElement }).mapImg.src = asset("planet/planet_map.jpg");
    this.hud.setMapAspect(0.5);
    this.hud.onDropPick = (x, z) => {
      this.pickDir = dirLL(x, -z / 2);
      this.dropPoint = { x, z };
    };
    this.hud.onPlayAgain = () => this.playAgain();
    this.hud.onExit = () => this.opts.onExit?.();
    this.wrapHudMaps();
    this.bossBar = document.createElement("div");
    this.bossBar.style.cssText = "position:absolute;left:50%;top:74px;transform:translateX(-50%);width:min(520px,50vw);display:none;text-align:center;font:800 24px \"Barlow Condensed\",Impact,sans-serif;text-transform:uppercase;color:#fff;text-shadow:0 2px 0 #000;pointer-events:none";
    this.hud.root.appendChild(this.bossBar);
    this.me = new Actor(this.net.myId, this.opts.name, "local", this.net.myColor === "#fbf000" ? "#f5f5f5" : this.net.myColor, undefined, this.opts.ape);
    setPlayerApe(this.me.ape);
    this.actors.set(this.me.id, this.me);
    this.actorGroup.add(this.me.rig.root);
    this.setupNet();
    this.bindInput();
    this.onResize();
    prog(1, "Ready");
    // compile every shader now instead of stuttering the first time each one is seen
    try {
      this.renderer.compile(this.scene, this.renderCam);
    } catch {
      /* ignore */
    }
    this.startSelect();
    let last = performance.now();
    const loop = () => {
      if (this.disposed) return;
      this.raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      this.frame(dt);
    };
    loop();
  }

  setupPost() {
    const c = this.camera;
    this.camera = this.renderCam;
    super.setupPost();
    this.camera = c;
  }

  onResize() {
    super.onResize();
    const cv = this.renderer.domElement;
    this.renderCam.aspect = (cv.clientWidth || window.innerWidth) / (cv.clientHeight || window.innerHeight);
    this.renderCam.updateProjectionMatrix();
  }

  // ----------------------------------------------------------------------------------------------
  // the bubble
  setBubble(dir: THREE.Vector3) {
    this.bubble = new Patch(this.P, dir, this.openDoors, BUBBLE_R);
    this.F = this.bubble.frame;
    this.world = this.bubble.world;
    this.col = this.bubble.col;
    if (this.world.bunker.door < 0) {
      // the bunker is outside the bubble: still mark it on the map
      const bp = this.P.data.parts.find((q) => q.kind === "bunker");
      if (bp) {
        const l = this.F.toLocal(new THREE.Vector3(bp.d[0], bp.d[1], bp.d[2]).multiplyScalar(this.P.R + (bp.base ?? 0)));
        this.world.bunker = { x: l.x, y: l.y, z: l.z, door: -1 };
      }
    }
    this.F.matrix(this.root.matrix);
    this.root.matrixWorldNeedsUpdate = true;
    (this.zone as PlanetZone | undefined)?.setFrame?.(this.F);
  }

  /** re-centre the bubble on a world direction and carry every simulated thing over */
  // --- network space: planet-centred world coordinates and north-referenced headings, so every
  // client agrees no matter where its own bubble frame is anchored
  override toNet(p: THREE.Vector3) {
    const w = this.F.toWorld(p.x, p.y, p.z, _nw);
    return [Math.round(w.x * 100) / 100, Math.round(w.y * 100) / 100, Math.round(w.z * 100) / 100];
  }
  override fromNet(a: number[], out = new THREE.Vector3()) {
    return this.F.toLocal(_nw.set(a[0], a[1], a[2]), out);
  }
  override dirToNet(v: THREE.Vector3) {
    const w = this.F.dirToWorld(v.x, v.y, v.z, _nw);
    return [Math.round(w.x * 100) / 100, Math.round(w.y * 100) / 100, Math.round(w.z * 100) / 100];
  }
  override dirFromNet(a: number[], out = new THREE.Vector3()) {
    return this.F.dirToLocal(_nw.set(a[0], a[1], a[2]), out);
  }
  override yawToNet(yaw: number, at: THREE.Vector3) {
    const fw = this.F.dirToWorld(-Math.sin(yaw), 0, -Math.cos(yaw), _nd);
    _nf.set(this.F.toWorld(at.x, at.y, at.z, _nw), 1);
    const l = _nf.dirToLocal(fw, _nd);
    return Math.atan2(-l.x, -l.z);
  }
  override yawFromNet(yaw: number, at: THREE.Vector3) {
    _nf.set(this.F.toWorld(at.x, at.y, at.z, _nw), 1);
    const fw = _nf.dirToWorld(-Math.sin(yaw), 0, -Math.cos(yaw), _nd);
    const l = this.F.dirToLocal(fw, _nd);
    return Math.atan2(-l.x, -l.z);
  }

  reanchor(dir: THREE.Vector3) {
    const old = this.F.matrix(new THREE.Matrix4());
    this.setBubble(dir);
    const T = this.T.copy(this.F.matrix(new THREE.Matrix4()).invert()).multiply(old);
    const R3 = this.T3.setFromMatrix4(T);
    const yawOf = (yaw: number) => {
      const f = _f.set(-Math.sin(yaw), 0, -Math.cos(yaw)).applyMatrix3(R3);
      return Math.atan2(-f.x, -f.z);
    };
    for (const a of this.actors.values()) {
      a.pos.applyMatrix4(T);
      a.target.applyMatrix4(T);
      a.vel.applyMatrix3(R3);
      a.yaw = yawOf(a.yaw);
      a.targetYaw = yawOf(a.targetYaw);
    }
    for (const b of this.bots.values()) {
      b.goal.y = b.a.pos.y;
      b.goal.applyMatrix4(T);
      b.goal.y = 0;
    }
    for (const b of this.bosses.values()) b.home.applyMatrix4(T);
    for (const v of this.vehicles.values()) {
      v.pos.applyMatrix4(T);
      v.vel.applyMatrix3(R3);
      v.yaw = yawOf(v.yaw);
    }
    for (const p of this.projectiles) {
      p.pos.applyMatrix4(T);
      p.vel.applyMatrix3(R3);
    }
    for (const p of this.fallingPods) p.vel.applyMatrix3(R3);
    // first-person look direction lives in the frame too
    this.fpYaw = yawOf(this.fpYaw);
    this.reanchored = true;
    for (const c of [...this.effects.group.children]) c.applyMatrix4(T);
    this.camTarget.applyMatrix4(T);
    this.aimPoint.applyMatrix4(T);
    this.camera.position.applyMatrix4(T);
    this.loot?.remap(T);
  }

  // ----------------------------------------------------------------------------------------------
  spawnVehicles() {
    const P = this.P, F = this.F, R = P.R;
    const pf = new Frame();
    let i = 0;
    for (const s of P.data.vehicles ?? []) {
      let w: THREE.Vector3, fw: THREE.Vector3;
      if (s.part != null) {
        const p = P.data.parts[s.part];
        pf.set(new THREE.Vector3(p.d[0], p.d[1], p.d[2]), R, p.yaw ?? 0);
        w = pf.toWorld(s.p![0], s.p![1], s.p![2]);
        fw = pf.dirToWorld(-Math.sin(s.yaw), 0, -Math.cos(s.yaw));
      } else {
        const d = new THREE.Vector3(s.d![0], s.d![1], s.d![2]).normalize();
        pf.set(d, R);
        w = d.clone().multiplyScalar(R + s.y!);
        fw = pf.dirToWorld(-Math.sin(s.yaw), 0, -Math.cos(s.yaw));
      }
      const l = F.toLocal(w);
      const fl = F.dirToLocal(fw);
      // the Primaltador takes every sports-car spot and every other supercar spot
      const type = (s.type === "sports" || (s.type === "maserati" && i % 2 === 1) ? "primaltador" : s.type) as VehicleType;
      const v = new Vehicle("v" + i, { type, x: l.x, y: l.y, z: l.z, rot: Math.atan2(-fl.x, -fl.z), locked: s.locked }, i);
      this.vehicles.set(v.id, v);
      i++;
    }
  }

  makeLoot() {
    // every loot spot on the planet, placed in the current bubble
    const P = this.P, F = this.F, R = P.R;
    const pf = new Frame();
    const L = new Float32Array(P.data.loot.length * 5);
    const w = new THREE.Vector3(), l = new THREE.Vector3();
    P.data.loot.forEach((it, k) => {
      const p = P.data.parts[it.part];
      pf.set(new THREE.Vector3(p.d[0], p.d[1], p.d[2]), R, p.yaw ?? 0);
      pf.toWorld(it.p[0], it.p[1], it.p[2], w);
      F.toLocal(w, l);
      L.set([l.x, l.y, l.z, it.tier, it.kind], k * 5);
    });
    const world = { ...this.world, loot: L };
    const saved = this.world;
    this.world = world;
    const loot = super.makeLoot();
    this.world = saved;
    return loot;
  }

  makeZone() {
    const starts = this.P.data.pois.filter((p) => !["carrier", "smuggler", "lighthouse", "frost"].includes(p.id)).map((p) => new THREE.Vector3(p.d[0], p.d[1], p.d[2]));
    const z = new PlanetZone(this.seed, this.P, starts);
    z.setFrame(this.F);
    return z;
  }

  get pzone() {
    return this.zone as unknown as PlanetZone;
  }

  override extraInteract() {
    if (this.ride || !this.me.alive || this.me.sky) return null;
    const n = this.skyline.near(this.F.toWorld(this.me.pos.x, this.me.pos.y, this.me.pos.z, new THREE.Vector3()));
    if (!n) return null;
    return { prompt: n.prompt, use: () => { this.ride = n.ride; this.audio.keycard(); } };
  }

  /** on a hoist or a zipline the player is carried along the line; they can still look and shoot */
  private updateRide(dt: number) {
    const me = this.me;
    const w = this.F.toWorld(me.pos.x, me.pos.y, me.pos.z, new THREE.Vector3());
    const r = this.ride;
    if (r && (!me.alive || me.vehicle)) this.ride = null;
    else if (r) {
      r.t += dt;
      const done = r.t >= r.dur;
      this.F.toLocal(done ? r.end : this.skyline.at(r, w), me.pos);
      me.vel.set(0, 0, 0);
      me.onGround = r.kind === "lift" || done;
      if (done) this.ride = null;
    }
    this.skyline.update(w, !!this.ride);
  }

  /** one boss a match, somewhere new every time: the mech stands guard at a random point of interest */
  pickBoss() {
    const P = this.P;
    const r = rng(hashSeed(this.seed, 4077));
    const land = P.data.pois.filter((p) => !["carrier", "smuggler"].includes(p.id));
    if (!land.length) return;
    let d = new THREE.Vector3(), poi = land[0];
    for (let i = 0; i < 40; i++) {
      poi = land[Math.floor(r() * land.length)];
      d = walk(new THREE.Vector3(poi.d[0], poi.d[1], poi.d[2]).normalize(), r() * 6.3, ((0.15 + r() * 0.45) * poi.r) / P.R);
      if (P.height(d) > 1.5) break;
    }
    P.data.bosses = [{ id: "mech", name: "Warhead", poi: poi.id, hp: 3200, style: "mech", d: [d.x, d.y, d.z], y: Math.max(0, P.height(d)) + 0.6 }];
  }

  override onActorDeath(a: Actor) {
    this.ta?.onDeath(a);
  }

  override stormDamage(dt: number) {
    if (!this.ta) super.stormDamage(dt);
  }

  goLive() {
    const P = this.P;
    this.ta?.dispose();
    this.ta = null;
    this.teamMode = this.opts.mode === "annihilation";
    if (this.teamMode) {
      P.data.bosses = [];
      this.ta = new Annihilation(this);
      this.ta.addVehicles();
      this.pickDir = this.ta.base(this.ta.myTeam).clone();
    } else this.pickBoss();
    let dir = this.pickDir;
    if (!dir) {
      const land = P.data.pois.filter((p) => !["carrier", "smuggler"].includes(p.id));
      const p = land[Math.floor(Math.random() * land.length)];
      dir = walk(new THREE.Vector3(p.d[0], p.d[1], p.d[2]).normalize(), Math.random() * 6.3, (Math.random() * p.r * 0.5) / P.R);
    }
    this.setBubble(dir);
    this.loot?.group.removeFromParent();
    this.loot = this.makeLoot();
    this.root.add(this.loot.group);
    for (const id of (this.net.getGlobal("taken") as string[]) ?? []) this.loot.take(id);
    this.respawnVehicles();
    this.dropPoint = { x: 0, z: 0 };
    super.goLive();
    // the pod starts high above this little planet, not in the island's orbit
    this.me.pos.y = POD_ALT + Math.random() * 300;
    this.camTarget.copy(this.me.pos);
    this.pickDir = null;
    if (this.ta) {
      this.ta.placePlayer(this.ta.base(this.ta.myTeam));
      this.ta.setup();
      if (this.zone) this.zone.mesh.visible = false;
      this.hud.toast(`<div>Total Annihilation</div><div style="font-size:16px">Take the districts. 1,000 tickets. 45 minutes.</div>`, 5);
    }
  }

  respawnVehicles() {
    for (const v of this.vehicles.values()) v.dropModel(this.vehicleGroup);
    this.vehicles.clear();
    this.spawnVehicles();
  }

  spawnAi() {
    super.spawnAi();
    const P = this.P, F = this.F, R = P.R;
    const r = rng(hashSeed(this.seed, 913));
    const land = P.data.pois.filter((p) => !["carrier"].includes(p.id));
    this.farBots.clear();
    for (const b of this.bots.values()) {
      const a = b.a;
      const p = land[Math.floor(r() * land.length)];
      const dir = walk(new THREE.Vector3(p.d[0], p.d[1], p.d[2]).normalize(), r() * Math.PI * 2, (r() * p.r * 0.7) / R);
      const dist = this.geo(dir);
      const surf = dir.clone().multiplyScalar(R + Math.max(0, P.height(dir)));
      const l = F.toLocal(surf);
      if (dist < FAR_IN) {
        // close by: a real pod straight above its landing spot in the bubble
        a.pos.set(l.x, l.y + 2500 + r() * 3500, l.z);
        a.vel.set(0, -300, 0);
        b.goal.set(l.x, 0, l.z);
      } else {
        a.pos.copy(l);
        a.vel.set(0, 0, 0);
        this.farBots.set(a.id, { goal: dir.clone(), landAt: this.t + 12 + r() * 20, armAt: this.t + 30 + r() * 60 });
      }
    }
    this.ta?.setup();
  }

  /** geodesic distance (m) from the bubble centre */
  geo(dir: THREE.Vector3) {
    return Math.acos(Math.max(-1, Math.min(1, dir.dot(this.F.u)))) * this.P.R;
  }

  worldDir(p: THREE.Vector3, out = new THREE.Vector3()) {
    return this.F.toWorld(p.x, p.y, p.z, out).normalize();
  }

  // ----------------------------------------------------------------------------------------------
  updateAi(dt: number) {
    const P = this.P, F = this.F, R = P.R;
    const api = this.aiApi();
    const zone = this.pzone;
    const live = this.phase === "live";
    const d = new THREE.Vector3(), w = new THREE.Vector3();
    for (const b of this.bots.values()) {
      const a = b.a;
      this.worldDir(a.pos, d);
      const dist = this.geo(d);
      let far = this.farBots.get(a.id);
      if (a.alive) {
        if (far && dist < FAR_IN && this.t >= far.landAt) {
          // walk back into the bubble
          F.toLocal(w.copy(d).multiplyScalar(R + Math.max(0, P.height(d)) + 0.05), a.pos);
          a.vel.set(0, 0, 0);
          a.sky = a.glide = false;
          F.toLocal(w.copy(far.goal).multiplyScalar(R), b.goal);
          b.goal.y = 0;
          this.farBots.delete(a.id);
          far = undefined;
        } else if (!far && dist > FAR_OUT && !a.sky) {
          far = { goal: this.farGoal(d), landAt: 0, armAt: this.t + 20 };
          this.farBots.set(a.id, far);
        }
      }
      if (far) {
        if (a.alive) this.farStep(a, far, d, dt);
        continue;
      }
      if (a.sky && !a.glide && !b.far) {
        const agl = a.pos.y - this.col.terrain(a.pos.x, a.pos.z);
        if (agl < (this.chuteAt.get(a.id) ?? 800)) a.glide = true;
      }
      b.update(api, dt);
      a.podCrash = false;
      if (a.alive && live && !this.ta && zone.outside(a.pos.x, a.pos.z) && !a.sky) this.stormTick(a, dt);
    }
    for (const b of this.bosses.values()) {
      if (this.geo(this.worldDir(b.a.pos, d)) < FAR_OUT) b.update(api, dt);
    }
    // bots out on the globe skirmish when they meet; in a full 250 lobby each one meets far more rivals,
    // so the exchanges are gentler and the field thins at the usual pace instead of collapsing in the first minute
    const farK = 0.2 * Math.min(1, 60 / Math.max(1, this.opts.bots));
    const fars = [...this.farBots.entries()].map(([id, f]) => ({ a: this.actors.get(id)!, f })).filter((x) => x.a?.alive && x.a.weapon && this.t >= x.f.landAt);
    const wp = fars.map((x) => this.F.toWorld(x.a.pos.x, x.a.pos.y, x.a.pos.z, new THREE.Vector3()));
    for (let i = 0; i < fars.length; i++)
      for (let j = i + 1; j < fars.length; j++) {
        if (wp[i].distanceToSquared(wp[j]) > 50 * 50) continue;
        const A = fars[i].a, B = fars[j].a;
        if (A.team >= 0 && A.team === B.team) continue;
        const dpsA = (A.weapon!.damage * def(A.weapon!.def).pellets * A.weapon!.rpm) / 60;
        const dpsB = (B.weapon!.damage * def(B.weapon!.def).pellets * B.weapon!.rpm) / 60;
        if (Math.random() < 0.5) this.applyDamage(B, dpsA * dt * farK, false, A.id, A.weapon!.def);
        else this.applyDamage(A, dpsB * dt * farK, false, B.id, B.weapon!.def);
      }
    this.totalPlayers = Math.max(this.totalPlayers, this.countAlive());
  }

  private bstorm = new Map<string, number>();
  private stormTick(a: Actor, dt: number) {
    const t = (this.bstorm.get(a.id) ?? 0) + dt;
    this.bstorm.set(a.id, t >= 1 ? 0 : t);
    if (t >= 1) {
      a.hp -= this.zone.dps;
      if (a.hp <= 0) this.applyDamage(a, 1, false, "", "");
    }
  }

  /** a new destination on the globe: into the next safe circle, else toward a town */
  farGoal(from: THREE.Vector3) {
    const z = this.pzone;
    const R = this.P.R;
    if (this.phase === "live" && z.distW(from, z.nextD) > z.nextR * 0.8) return walk(z.nextD, Math.random() * 6.3, (Math.random() * z.nextR * 0.6) / R);
    const towns = this.P.data.pois.filter((p) => !["carrier", "smuggler"].includes(p.id));
    const p = towns[Math.floor(Math.random() * towns.length)];
    const pd = new THREE.Vector3(p.d[0], p.d[1], p.d[2]).normalize();
    if (pd.angleTo(from) * R > 1400) return walk(from, Math.random() * 6.3, 300 / R);
    return walk(pd, Math.random() * 6.3, (Math.random() * p.r * 0.6) / R);
  }

  /** one step of a bot walking the globe outside the bubble */
  farStep(a: Actor, far: Far, d: THREE.Vector3, dt: number) {
    const P = this.P, R = P.R;
    a.rig.root.visible = false;
    if (this.t < far.landAt) {
      a.sky = true;
      return;
    }
    if (a.sky) a.sky = a.glide = false;
    if (!a.weapon && this.t >= far.armAt) a.weapon = randomWeapon(Math.random, 1 + Math.floor(Math.random() * 3));
    const ang = d.angleTo(far.goal);
    // in the war the far squads move at a run (and by truck): the front has to keep shifting
    const step = ((this.ta ? 8.5 : 5) * dt) / R;
    const arrived = ang < step * 2;
    if (this.ta ? arrived : arrived || (this.phase === "live" && Math.random() < dt * 0.01)) far.goal = this.ta ? this.ta.goalDir(a) : this.farGoal(d);
    else {
      const axis = _f.copy(d).cross(far.goal).normalize();
      d.applyAxisAngle(axis, step);
    }
    const h = Math.max(0, P.height(d));
    this.F.toLocal(_g.copy(d).multiplyScalar(R + h + 0.05), a.pos);
    if (this.phase === "live" && !this.ta && this.pzone.outsideW(d)) this.stormTick(a, dt);
  }

  // ----------------------------------------------------------------------------------------------
  frame(dt: number) {
    this.t += dt;
    shared.time.value = this.t;
    this.pullNet();
    const now = Date.now();
    const P = this.P;
    if (this.phase === "select") {
      const left = Math.max(0, (this.dropAt - now) / 1000);
      this.hud.showDrop(true, `Drop pods launch in ${Math.ceil(left)}s`);
      if (this.zone) this.hud.drawDrop(null, (P.data.bosses ?? []).map((b) => ({ ...ll(b.d), c: "#ff3b3b", r: 6 })));
      if (this.matchId && now >= this.dropAt) this.goLive();
    }
    this.fpsAcc += dt;
    this.fpsN++;
    if (this.fpsAcc >= 1) {
      this.fps = Math.round(this.fpsN / this.fpsAcc);
      this.fpsAcc = this.fpsN = 0;
    }
    const live = this.phase === "live";
    if (live && this.zone && !this.ta) this.zone.update((now - this.liveAt) / 1000);
    if (live) this.ta?.update(dt);
    if (live) {
      this.updatePlayer(dt);
      if (this.net.isHost()) this.updateAi(dt);
      // re-centre the bubble when the player (or their vehicle) wanders off
      const v = this.me.vehicle ? this.vehicles.get(this.me.vehicle) : null;
      const p = v ? v.pos : this.me.pos;
      if (Math.hypot(p.x, p.z) > REANCHOR && !(this.me.sky && !this.me.glide)) this.reanchor(this.worldDir(p));
    }
    this.updateActors(dt);
    for (const id of this.farBots.keys()) {
      const a = this.actors.get(id);
      if (a) a.rig.root.visible = false;
    }
    this.updateVehicles(dt);
    if (live) this.gasRepair(dt);
    this.updateProjectiles(dt);
    this.updateCamera(dt);
    this.updatePods(dt);
    if (live) this.updateAim();
    this.updateCut();
    this.pushNet(dt);
    // streaming
    this.F.toWorld(this.me.pos.x, this.me.pos.y, this.me.pos.z, this.meW);
    this.up.copy(this.meW).normalize();
    const camW = this.renderCam.position;
    const alt = camW.length() - P.R;
    this.pgrass.update(dt, this.meW, this.phase === "select" || this.me.sky ? 1e6 : camW.distanceTo(this.meW) > 400 ? 1e6 : 0);
    this.visT -= dt;
    if (this.visT <= 0) {
      this.visT = 0.25;
      this.pterrain.update(camW, this.phase === "select" ? camW.clone().normalize().multiplyScalar(P.R) : this.meW);
      this.parts.update(this.meW, Math.min(2200, 700 + alt * 2));
      this.cityMesh?.update(camW, Math.min(2600, 900 + alt * 2));
      this.trees.update(this.meW, Math.min(1600, 450 + alt * 2));
      this.skids.update(this.meW);
      for (const v of this.vehicles.values())
        if (!v.rested && !v.driver && (v.pos.x - this.me.pos.x) ** 2 + (v.pos.z - this.me.pos.z) ** 2 < 170 * 170) v.rest(this.col);
      if (this.loot) this.loot.update(this.me.pos, this.t);
      this.streamVehicles();
      if (this.takenQueue.length && this.net.isHost()) {
        this.takenT -= 0.25;
        if (this.takenT <= 0) {
          this.takenT = 2;
          const cur = (this.net.getGlobal("taken") as string[]) ?? [];
          this.net.setGlobal("taken", [...cur, ...this.takenQueue], true);
          this.takenQueue = [];
        }
      }
    }
    this.envFor(this.phase === "select" ? camW.clone().normalize() : this.up, alt);
    this.effects.camPos.copy(this.camera.position);
    this.effects.update(dt);
    this.updateHud(dt);
    this.composer.render(dt);
  }

  updateCamera(dt: number) {
    const P = this.P;
    const rc = this.renderCam;
    if (this.phase === "select" || this.phase === "loading") {
      const a = this.t * 0.06;
      rc.position.set(Math.sin(a) * P.R * 3.4, P.R * 1.1, Math.cos(a) * P.R * 3.4);
      rc.up.set(0, 1, 0);
      rc.lookAt(0, 0, 0);
      rc.near = 10;
      rc.far = 40000;
      rc.updateProjectionMatrix();
      return;
    }
    // true up where the player stands, in bubble coordinates: keeps the horizon level all the way to the bubble's rim
    const v = this.me.vehicle ? this.vehicles.get(this.me.vehicle) : null;
    const piv = v ? v.pos : this.me.pos;
    const pivW = this.F.toWorld(piv.x, piv.y, piv.z, _o);
    this.F.dirToLocal(_s.copy(pivW).normalize(), this.upLocal);
    this.updateRide(dt);
    super.updateCamera(dt);
    if (this.opts.night) {
      // a torch on the fighter: enough to see the street they stand in
      if (!this.torch) {
        this.torch = new THREE.PointLight("#dfe8ff", 60, 46, 1.7);
        this.root.add(this.torch);
      }
      this.torch.position.set(this.me.pos.x, this.me.pos.y + 2.4, this.me.pos.z);
    }
    // greyscale city: everything of the world but the streets, the water and the sky (new chunks stream in, so sweep again)
    this.greyT -= dt;
    if (this.greyT <= 0) {
      this.greyT = 1.2;
      greySweep([this.pterrain?.group, this.cityMesh?.group, this.parts?.group, this.trees?.group, this.pgrass?.group, this.vehicleGroup]);
    }
    const c = this.camera;
    c.updateMatrixWorld();
    rc.position.copy(c.position).applyMatrix4(this.root.matrix);
    rc.quaternion.copy(this.F.q).multiply(c.quaternion);
    if (this.reanchored) {
      // whatever is left of the jump (camera offsets are defined in the old frame) fades out over ~0.3 s
      this.reanchored = false;
      this.rcQOff.copy(this.lastRcQ).multiply(_q.copy(rc.quaternion).invert());
      this.rcPOff.copy(this.lastRcP).sub(this.lastPivot).sub(_g.copy(rc.position).sub(pivW));
      if (this.rcPOff.length() > 6) this.rcPOff.set(0, 0, 0);
    }
    const fade = 1 - Math.exp(-dt * 7);
    this.rcQOff.slerp(_IQ, fade);
    this.rcPOff.multiplyScalar(1 - fade);
    rc.quaternion.premultiply(this.rcQOff);
    rc.position.add(this.rcPOff);
    this.lastRcQ.copy(rc.quaternion);
    this.lastRcP.copy(rc.position);
    this.lastPivot.copy(pivW);
    rc.fov = c.fov;
    rc.near = c.near;
    const alt = rc.position.length() - P.R;
    rc.far = Math.max(8000, alt * 3 + P.R * 2);
    rc.updateProjectionMatrix();
    rc.updateMatrixWorld();
  }

  /** sky, sun, fog and water follow the local up: golden hour wherever you stand */
  envFor(up: THREE.Vector3, alt: number) {
    const cam = this.renderCam.position;
    this.sky.update(cam, 0.016);
    const q = _q.setFromUnitVectors(_Y, up);
    this.sky.dome.quaternion.copy(q);
    (this.sky.dome.material as THREE.ShaderMaterial).uniforms.uSpace.value = THREE.MathUtils.smoothstep(alt, 1500, 5000);
    const sunW = _s.copy(SUN_DIR).applyQuaternion(q);
    const tgt = this.phase === "live" ? this.meW : _o.set(0, 0, 0);
    this.sky.sun.position.copy(tgt).addScaledVector(sunW, 600);
    this.sky.sun.target.position.copy(tgt);
    this.sky.sun.target.updateMatrixWorld();
    this.sky.hemi.position.copy(up);
    this.pwater.mat.uniforms.uSun.value.copy(sunW);
    (this.atmo.material as THREE.ShaderMaterial).uniforms.uFade.value = THREE.MathUtils.smoothstep(alt, 800, 4000);
    const fog = this.scene.fog as THREE.Fog;
    fog.near = 90 + alt * 2.5;
    fog.far = 2600 + alt * 6;
  }

  private gasW: THREE.Vector3[] | null = null;
  private gasT = 0;
  /** a vehicle that stops at a gas station (within 15 m of the pumps) is repaired to full */
  gasRepair(dt: number) {
    this.gasT -= dt;
    if (this.gasT > 0) return;
    this.gasT = 0.5;
    const P = this.P;
    this.gasW ??= (P.data.gas ?? []).map((g) => new THREE.Vector3(g.d[0], g.d[1], g.d[2]).normalize().multiplyScalar(P.R + g.y));
    const w = new THREE.Vector3();
    for (const v of this.vehicles.values()) {
      if (v.destroyed || v.hp >= v.cfg.hp || Math.abs(v.speed) > 1.5) continue;
      this.F.toWorld(v.pos.x, v.pos.y, v.pos.z, w);
      if (!this.gasW.some((g) => g.distanceToSquared(w) < 15 * 15)) continue;
      v.hp = v.cfg.hp;
      if (this.me.vehicle === v.id) {
        this.hud.toast("⛽ Repaired at the gas station: hull 100%");
        this.audio.pickup?.();
      }
    }
  }

  /** look-through circle: walls between camera and player vanish, and indoors the roof opens up a little */
  updateCut() {
    const me = this.me;
    const v = me.vehicle ? this.vehicles.get(me.vehicle) : null;
    const p = v ? v.pos : me.pos;
    const inside = this.phase === "live" && !me.sky && !me.inPlane && !v && this.col.ceiling(p.x, p.z, p.y + 1.9, 0.2) < p.y + 60;
    if (this.phase !== "live" || me.sky || me.inPlane) {
      cut.uPlayer.value.set(1e7, 1e7, 1e7);
      cut.uIndoor.value = 0;
      return;
    }
    this.F.toWorld(p.x, p.y, p.z, cut.uPlayer.value);
    cut.uUp.value.copy(cut.uPlayer.value).normalize();
    cut.uCam.value.copy(this.renderCam.position);
    cut.uIndoor.value = inside ? 1 : 0;
    cut.uIndoorR.value = 4.5;
    cut.uCutK.value = 0.5;
    if (this.fp) {
      cut.uPlayer.value.set(1e7, 1e7, 1e7);
      cut.uIndoor.value = 0;
      cut.uCutK.value = 0; // no see-through tube toward the camera either: roofs and ceilings stay solid
    }
  }

  viewCamera() {
    if (!this.renderCam.parent) this.scene.add(this.renderCam);
    return this.renderCam;
  }

  openDoor(box: number) {
    const part = this.bubble.doors.get(box);
    if (part == null) return;
    this.openDoors.add(part);
    this.col.disabled.add(box);
    const m = this.parts.doors.get(part);
    if (m) m.visible = false;
  }

  // ----------------------------------------------------------------------------------------------
  /** the HUD draws maps in globe coordinates: convert positions from the bubble on the way in */
  wrapHudMaps() {
    const hud = this.hud;
    const R = this.P.R;
    const toMap = (x: number, z: number) => {
      const w = this.F.toWorld(x, 0, z, new THREE.Vector3()).normalize();
      return { x: Math.atan2(w.x, w.z) * DEG, z: -Math.asin(Math.max(-1, Math.min(1, w.y))) * DEG * 2 };
    };
    const capMap = () => {
      const z = this.pzone;
      const c = ll(z.curD.toArray()), n = ll(z.nextD.toArray());
      return { cur: { ...c, r: Math.min(400, (z.curR / R) * DEG) }, next: { ...n, r: Math.min(400, (z.nextR / R) * DEG) } };
    };
    const mm = hud.minimap.bind(hud);
    hud.minimap = (me, _zone, markers, viewM = 1400) => {
      const m = toMap(me.x, me.z);
      mm({ x: m.x, z: m.z, yaw: me.yaw }, capMap(), markers.map((k) => ({ ...k, ...toMap(k.x, k.z) })), (viewM / R) * DEG * 1.2);
    };
  }

  dispose() {
    super.dispose();
  }
}

function ll(d: number[]) {
  const v = new THREE.Vector3(d[0], d[1], d[2]).normalize();
  return { x: Math.atan2(v.x, v.z) * DEG, z: -Math.asin(Math.max(-1, Math.min(1, v.y))) * DEG * 2 };
}
function dirLL(lon: number, lat: number) {
  const lo = lon / DEG, la = Math.max(-85, Math.min(85, lat)) / DEG;
  return new THREE.Vector3(Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo));
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const _f = new THREE.Vector3(), _g = new THREE.Vector3(), _s = new THREE.Vector3(), _o = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _IQ = new THREE.Quaternion();
const _nw = new THREE.Vector3(), _nd = new THREE.Vector3();
const _nf = new Frame();
const _Y = new THREE.Vector3(0, 1, 0);
