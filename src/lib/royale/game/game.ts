// Primal Royale - main game orchestrator.
import { ViewModel } from "./viewmodel";
import * as THREE from "three";
import { asset } from "../assets";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Collision } from "../world/collision";
import { loadWorld, type World } from "../world/world";
import { Terrain } from "../world/terrain";
import { Architecture } from "../world/architecture";
import { Features, Sky, SKY, Water } from "../world/environment";
import { Vegetation } from "../world/vegetation";
import { assignModels, CityModels, loadCityManifest } from "../world/citymodels";
import { Clutter } from "../world/clutter";
import { installCurvature } from "../world/curve";
import { Planet } from "../world/planet";
import { cut, shared, stylized } from "../world/materials";
import { ApeRig, loadApes, setPlayerApe } from "./apes";
import { Actor, CHUTE_MAX, makeNameTag, moveActor, POD_ALT, type MoveInput } from "./actor";
import { BossBrain, BotBrain, type AiApi } from "./ai";
import { Audio } from "./audio";
import { Effects, projectileMesh, type Projectile } from "./effects";
import { Hud, type HudState } from "./hud";
import { itemName, Loot, type GroundItem, type Item } from "./loot";
import { BOSS_KIND, bossReady } from "./apes";
import { bossRig, loadCarModels, loadWeaponModels, podModel } from "./models";

installCurvature();
import { createNet, type Net } from "./net";
import { levelFromXp, levelName, loadProfile, saveProfile, XP, type Profile } from "./progression";
import { overlap, Vehicle, vehiclesFrom, VCFG } from "./vehicles";
import {
  AMMO_MAX, CONSUMABLES, def, hashSeed, makeWeapon, RARITY, rng, weaponLabel,
  type AmmoType, type Consumable, type WeaponItem,
} from "./weapons";
import { Zone } from "./zone";

export type MatchResult = { place: number; total: number; kills: number; damage: number; xp: number; level: number; levelName: string; won: boolean; bossKills: number };
export type RoyaleOptions = {
  container: HTMLElement;
  online: boolean;
  name: string;
  bots: number;
  gameId?: string;
  onProgress?: (p: number, label: string) => void;
  onMatchEnd?: (r: MatchResult) => void;
  onExit?: () => void;
  /** play on the walk-around planet (default for solo; online lobbies still use the island) */
  planet?: boolean;
  /** which Primal Ape the player picked (0 camo, 1 frost, 2 ember); random if unset */
  ape?: number;
  /** "annihilation": five teams of fifty fight for the districts (planet only) */
  mode?: "royale" | "annihilation";
  /** play at night: moonlight, stars, lit windows and lamps */
  night?: boolean;
};
export type RoyaleHandle = { dispose(): void; roomCode(): string };

const BOT_NAMES = ["Volt", "Pixel", "Gwei", "Satoshi", "Nova", "Kite", "Rune", "Blitz", "Mint", "Echo", "Drift", "Hex", "Onyx", "Fable", "Jinx", "Raven", "Bolt", "Zed", "Koi", "Luna", "Taco", "Wren", "Cobalt", "Nyx", "Flux", "Ash", "Moss", "Juno", "Rook", "Sable", "Dash", "Ivy", "Orbit", "Quill", "Rex", "Sol", "Tide", "Umbra", "Vex", "Yuki"];
const BOT_COLORS = ["#ff4d4d", "#3fa4ff", "#5fd35a", "#ff8a1f", "#c06bff", "#ff5cc8", "#26c6da", "#f5f5f5", "#8d6e63", "#ffd23f"];

type Phase = "loading" | "select" | "live" | "over";

export async function mountRoyale(opts: RoyaleOptions): Promise<RoyaleHandle> {
  const planet = opts.planet ?? !opts.online;
  const g: Game = planet ? new (await import("../planet/royale")).PlanetRoyale(opts) : new Game(opts);
  if (import.meta.env.DEV || location.search.includes("qa=1")) {
    // dev hook for QA scripts: always points at the live (not disposed) game
    LIVE.add(g);
    if (!Object.getOwnPropertyDescriptor(window, "__royale")?.get)
      Object.defineProperty(window, "__royale", { configurable: true, get: () => [...LIVE].filter((x) => !x.disposed).pop() });
  }
  await g.init();
  return { dispose: () => g.dispose(), roomCode: () => g.net?.roomCode() ?? "" };
}

const LIVE = new Set<Game>();

const _fd = new THREE.Vector3(), _fo = new THREE.Vector3();
const inpSprint = (k: Set<string>) => k.has("ShiftLeft");

export class Game {
  opts: RoyaleOptions;
  renderer!: THREE.WebGLRenderer;
  composer!: EffectComposer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(70, 1, 0.1, 30000);
  world!: World;
  col!: Collision;
  terrain!: Terrain;
  arch!: Architecture;
  water!: Water;
  sky!: Sky;
  planet!: Planet;
  /** detached drop pods falling after the parachute opens */
  fallingPods: { obj: THREE.Object3D; vel: THREE.Vector3; owner: string }[] = [];
  podState = new Map<string, number>();
  chuteAt = new Map<string, number>();
  features!: Features;
  veg!: Vegetation;
  city: CityModels | null = null;
  clutter!: Clutter;
  loot!: Loot;
  zone!: Zone;
  effects = new Effects();
  audio = new Audio();
  hud!: Hud;
  net!: Net;
  me!: Actor;
  actors = new Map<string, Actor>();
  bots = new Map<string, BotBrain>();
  bosses = new Map<string, BossBrain>();
  vehicles = new Map<string, Vehicle>();
  projectiles: Projectile[] = [];
  vehicleGroup = new THREE.Group();
  actorGroup = new THREE.Group();
  phase: Phase = "loading";
  seed = 0;
  dropAt = 0;
  liveAt = 0;
  matchId = "";
  dropPoint: { x: number; z: number } | null = null;
  // inventory
  slots: (WeaponItem | null)[] = [null, null, null, null, null];
  slot = 0;
  ammo: Record<AmmoType, number> = { light: 0, medium: 0, heavy: 0, shells: 0, rockets: 0 };
  cons: Record<Consumable, number> = { bandage: 0, medkit: 0, shieldsmall: 0, shieldbig: 0, grenade: 0, keycard: 0 };
  // input
  keys = new Set<string>();
  mouse = { l: false, r: false };
  locked = false;
  sens = 0.0022;
  camYaw = 0;
  camPitch = 0;
  fireCd = 0;
  burstLeft = 0;
  reloadT = 0;
  heal: { c: Consumable; t: number; max: number } | null = null;
  recoil = 0;
  ads = false;
  crouchOn = false;
  mouseNdc = new THREE.Vector2();
  /** first-person view (V): mouse look with the pointer locked; third-person chase in vehicles and in the air */
  fp = false;
  /** with fp on: false = through the droid's eyes, true = third person, camera behind the shoulder */
  third = false;
  fpYaw = 0;
  fpPitch = 0;
  private fpKick = 0;
  private fpFov = 78;
  private fpLook = { x: 0, y: 0 };
  private viewModel: ViewModel | null = null;
  aimPoint = new THREE.Vector3();
  aimActor: Actor | null = null;
  ray = new THREE.Raycaster();
  camTarget = new THREE.Vector3();
  /** true "up" at the player in the simulation frame (the planet bubble tilts away from it toward its rim) */
  upLocal = new THREE.Vector3(0, 1, 0);
  private tiltQ = new THREE.Quaternion();
  /** smoothed look-ahead of the top-down camera, and smoothed heights of the camera pivots */
  private lookOff = new THREE.Vector3();
  private camPivotY = NaN;
  private eyeY = NaN;
  private camFloor = NaN;
  private bobPhase = 0;
  private bobAmp = 0;
  camDist = 40;
  fps = 60;
  fpsAcc = 0;
  fpsN = 0;
  // stats
  profile: Profile = loadProfile();
  xpGained = 0;
  damageDealt = 0;
  bossKills = 0;
  deadAt = 0;
  place = 0;
  totalPlayers = 0;
  aliveCount = 0;
  ended = false;
  // timers
  t = 0;
  visT = 0;
  netT = 0;
  snapT = 0;
  surviveT = 0;
  stormT = 0;
  remoteFxT = 0;
  raf = 0;
  disposed = false;
  bossBar!: HTMLDivElement;
  protected cleanup: (() => void)[] = [];
  /** parent of everything that lives in simulation coordinates (the planet mode moves this with its bubble) */
  dynRoot: THREE.Object3D = this.scene;
  /** camera distance multiplier (the planet plays zoomed out) */
  camScale = 1;

  constructor(opts: RoyaleOptions) {
    this.opts = opts;
  }

  // ------------------------------------------------------------------------------------------------
  async init() {
    const { container } = this.opts;
    const prog = this.opts.onProgress ?? (() => {});
    prog(0.02, "Connecting");
    this.net = await createNet({ online: this.opts.online, name: this.opts.name, maxPlayers: 16, gameId: this.opts.gameId });
    prog(0.1, "Downloading the island");
    this.world = await loadWorld(asset(""), (p) => prog(0.1 + p * 0.3, "Downloading the island"));
    prog(0.45, "Building terrain");
    await tick();
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
    container.appendChild(this.renderer.domElement);
    this.scene.background = SKY.fog;
    this.col = new Collision(this.world);
    this.terrain = new Terrain(this.world);
    prog(0.55, "Raising 1,100 buildings");
    await tick();
    const manifest = await loadCityManifest();
    const assigned = manifest ? assignModels(this.world, manifest) : new Map();
    if (manifest) {
      prog(0.58, "Building Primal City");
      this.city = await CityModels.create(this.world, assigned, (p) => prog(0.58 + p * 0.1, "Building Primal City"));
      this.scene.add(this.city.group);
    }
    this.arch = new Architecture(this.world, new Set(assigned.keys()));
    prog(0.75, "Planting 22,000 trees");
    await tick();
    this.veg = new Vegetation(this.world);
    this.clutter = new Clutter(this.world, this.col);
    this.scene.add(this.clutter.group);
    this.water = new Water(this.world);
    const vp = this.world.features.find((f) => f.type === "lava");
    const mist = [
      ...(vp && vp.type === "lava" ? [{ x: vp.x, y: 360, z: vp.z, r: 700 }, { x: vp.x, y: 220, z: vp.z + 500, r: 600 }] : []),
      ...this.world.pois.filter((p) => ["falls", "temple", "observatory"].includes(p.id)).map((p) => ({ x: p.x, y: p.id === "observatory" ? 520 : p.id === "falls" ? 120 : 160, z: p.z, r: 380 })),
    ];
    this.sky = new Sky(this.scene, this.renderer, mist);
    this.planet = new Planet();
    this.setupPost();
    this.features = new Features(this.world);
    this.scene.add(this.planet.group, this.terrain.group, this.arch.group, this.veg.group, this.water.mesh, this.water.far, this.sky.group, this.features.group, this.effects.group, this.vehicleGroup, this.actorGroup);
    prog(0.86, "Fuelling vehicles");
    await Promise.all([loadCarModels(), loadApes(), loadWeaponModels()]);
    for (const v of vehiclesFrom(this.world.vehicles)) this.vehicles.set(v.id, v);
    this.effects.ground = (x, z, y) => this.col.ground(x, z, y, 1.0, 0.1);
    this.hud = new Hud(container, this.world.size, this.world.pois);
    this.hud.onDropPick = (x, z) => (this.dropPoint = { x, z });
    this.hud.onPlayAgain = () => this.playAgain();
    this.hud.onExit = () => this.opts.onExit?.();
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

  // ------------------------------------------------------------------------------------------------
  // match flow
  startSelect() {
    if (this.net.isHost()) {
      const seed = (Math.random() * 2 ** 31) | 0;
      const wait = this.net.mode === "online" ? 25000 : 12000;
      this.net.setGlobal("match", { id: String(seed), seed, dropAt: Date.now() + wait, bots: this.opts.bots }, true);
      this.net.setGlobal("taken", [], true);
      this.net.setGlobal("chests", [], true);
      this.net.setGlobal("doors", [], true);
      this.net.setGlobal("unlocked", [], true);
    }
    this.phase = "select";
    this.hud.showDrop(true);
  }

  applyMatch(m: { id: string; seed: number; dropAt: number; bots: number }) {
    if (m.id === this.matchId) return;
    this.matchId = m.id;
    this.seed = m.seed;
    this.dropAt = m.dropAt;
    this.ended = false;
    this.hud.hideEnd();
    if (this.loot) this.loot.group.removeFromParent();
    this.loot = this.makeLoot();
    this.dynRoot.add(this.loot.group);
    for (const id of (this.net.getGlobal("taken") as string[]) ?? []) this.loot.take(id);
    for (const i of (this.net.getGlobal("chests") as number[]) ?? []) this.loot.openChest(i);
    for (const b of (this.net.getGlobal("doors") as number[]) ?? []) this.openDoor(b);
    if (this.zone) this.zone.mesh.removeFromParent();
    this.zone = this.makeZone();
    this.scene.add(this.zone.mesh);
    this.hud.flight = null;
    this.hud.dropPick = this.dropPoint = null;
    this.phase = "select";
    this.hud.showDrop(true);
  }

  makeLoot() {
    return new Loot(this.world, this.seed);
  }
  makeZone(): Zone {
    return new Zone(this.seed, this.world.pois.filter((p) => !["carrier", "smuggler", "lighthouse"].includes(p.id)));
  }

  goLive() {
    this.phase = "live";
    this.liveAt = this.dropAt;
    this.hud.showDrop(false);
    const me = this.me;
    me.alive = true;
    me.hp = 100;
    me.shield = 0;
    me.kills = 0;
    me.vehicle = null;
    me.sky = me.glide = false;
    me.inPlane = false;
    this.slots = [null, null, null, null, null];
    this.ammo = { light: 0, medium: 0, heavy: 0, shells: 0, rockets: 0 };
    this.cons = { bandage: 0, medkit: 0, shieldsmall: 0, shieldbig: 0, grenade: 0, keycard: 0 };
    this.xpGained = 0;
    this.damageDealt = 0;
    this.bossKills = 0;
    this.surviveT = 0;
    this.place = 0;
    // drop pod from orbit above the private landing pick
    const pick = this.dropPoint ?? this.randomLand(Math.random);
    me.inPlane = false;
    me.sky = true;
    me.glide = false;
    me.podCrash = false;
    me.pos.set(pick.x + (Math.random() - 0.5) * 160, POD_ALT + Math.random() * 400, pick.z + (Math.random() - 0.5) * 160);
    me.vel.set(0, -400, 0);
    this.camTarget.copy(me.pos);
    if (this.net.isHost()) this.spawnAi();
  }

  randomLand(r: () => number) {
    const land = this.world.pois.filter((p) => p.id !== "carrier" && p.id !== "smuggler");
    const p = land[Math.floor(r() * land.length)];
    return { x: p.x + (r() - 0.5) * p.r * 0.6, z: p.z + (r() - 0.5) * p.r * 0.6 };
  }

  spawnAi() {
    for (const [id, b] of this.bots) this.removeActor(b.a.id), this.bots.delete(id);
    for (const [id, b] of this.bosses) this.removeActor(b.a.id), this.bosses.delete(id);
    const humans = 1 + this.net.peers().length;
    const n = Math.max(0, this.opts.bots - (humans - 1));
    const r = rng(hashSeed(this.seed, 77));
    const names: Record<string, string> = {};
    for (let i = 0; i < n; i++) {
      const id = "b" + i;
      const name = BOT_NAMES[i % BOT_NAMES.length] + (i >= BOT_NAMES.length ? i : "");
      const a = new Actor(id, name, "bot", BOT_COLORS[i % BOT_COLORS.length]);
      const brain = new BotBrain(a, hashSeed(this.seed, i));
      brain.pickDrop(this.world.pois.filter((p) => p.id !== "carrier"));
      a.inPlane = false;
      a.sky = true;
      a.glide = false;
      a.pos.set(brain.goal.x + (r() - 0.5) * 120, POD_ALT * (0.55 + r() * 0.5), brain.goal.z + (r() - 0.5) * 120);
      a.vel.set(0, -300, 0);
      this.chuteAt.set(id, 450 + r() * 1400);
      this.bots.set(id, brain);
      this.addActor(a);
      names[id] = name;
    }
    for (const b of this.world.bosses) {
      const id = "boss_" + b.id;
      const a = new Actor(id, b.name, "boss", "#333", bossReady() ? new ApeRig(BOSS_KIND) : bossRig(b.style));
      a.maxHp = a.hp = b.hp;
      a.maxShield = a.shield = 0;
      a.pos.set(b.x, b.y, b.z);
      a.weapon = makeWeapon(b.style === "pirate" ? "pump" : b.style === "mech" ? "minigun" : "rocket", 5, rng(1));
      this.bosses.set(id, new BossBrain(a, b.style));
      this.addActor(a);
      names[id] = b.name;
    }
    this.net.setGlobal("botNames", names, true);
  }

  addActor(a: Actor) {
    this.actors.set(a.id, a);
    this.actorGroup.add(a.rig.root);
  }
  removeActor(id: string) {
    const a = this.actors.get(id);
    if (!a || a === this.me) return;
    this.actorGroup.remove(a.rig.root);
    this.actors.delete(id);
  }

  playAgain() {
    this.hud.hideEnd();
    if (this.net.isHost()) this.startSelect();
    else this.hud.toast("Waiting for the host to start the next match", 4);
  }

  // ------------------------------------------------------------------------------------------------
  // networking
  setupNet() {
    const n = this.net;
    n.on("fx", (d) => {
      const o = this.fromNet(d.o);
      const v = d.v as number[];
      for (let i = 0; i + 2 < v.length; i += 3) this.spawnBullet(o.clone(), this.dirFromNet([v[i], v[i + 1], v[i + 2]]), 0, null, null, false, false, d.c);
      const dir = this.dirFromNet([v[0], v[1], v[2]]).normalize();
      this.effects.muzzle(o, dir, d.c);
      this.audio.shot(d.c, o.distanceTo(this.camera.position));
    });
    n.on("proj", (d) => {
      this.spawnProjectile({ pos: this.fromNet(d.o), vel: this.dirFromNet(d.v), gravity: d.g, radius: d.r, damage: d.d, owner: d.by, weapon: d.w, homing: null, authority: false, kind: d.k });
    });
    n.on("boom", (d) => this.explosionFx(this.fromNet(d.p), d.r));
    n.on("hit", (d) => {
      const a = this.actors.get(d.t);
      if (!a) return;
      if (a === this.me || (n.isHost() && (a.kind === "bot" || a.kind === "boss"))) this.applyDamage(a, d.d, d.h, d.by, d.w);
    });
    n.on("kill", (d) => this.onKill(d));
    n.on("take", (d) => this.loot?.take(d.id));
    n.on("chest", (d) => {
      this.loot?.openChest(d.i);
      if (n.isHost()) n.setGlobal("chests", [...((n.getGlobal("chests") as number[]) ?? []), d.i], true);
    });
    n.on("drop", (d) => {
      for (const it of d.items as GroundItem[]) {
        const l = this.fromNet([it.x, it.y, it.z]);
        this.loot?.add({ ...it, x: l.x, y: l.y, z: l.z });
      }
    });
    n.on("door", (d) => this.openDoor(d.b));
    n.on("veh", (d) => this.onVehicleMsg(d));
    n.on("vpos", (d) => {
      const v = this.vehicles.get(d.v);
      if (!v || v.driver === this.me.id) return;
      const p = this.fromNet(d.s);
      v.pos.copy(p);
      v.yaw = this.yawFromNet(d.s[3], p);
      v.rested = false;
    });
    n.on("vdmg", (d) => {
      const v = this.vehicles.get(d.v);
      if (v) v.hp -= d.d;
    });
    n.onQuit((id) => this.removeActor(id));
  }

  pullNet() {
    const n = this.net;
    const m = n.getGlobal("match");
    if (m && m.id !== this.matchId) this.applyMatch(m);
    if (n.mode === "offline") return;
    // remote players
    const seen = new Set<string>();
    for (const p of n.peers()) {
      seen.add(p.id);
      let a = this.actors.get(p.id);
      if (!a) {
        a = new Actor(p.id, p.name, "remote", p.color);
        a.nameTag = makeNameTag(p.name);
        a.rig.root.add(a.nameTag);
        this.addActor(a);
      }
      const s = p.state;
      if (!s) continue;
      if (typeof s.t === "number") a.pushSnap(s.t, s.p, s.y);
      else {
        this.fromNet(s.p, a.target);
        a.targetYaw = this.yawFromNet(s.y, a.target);
      }
      a.pitch = s.a;
      a.hp = s.hp;
      a.shield = s.sh;
      const f = s.f as number;
      a.crouch = !!(f & 1); a.swim = !!(f & 2); a.sky = !!(f & 4); a.glide = !!(f & 8); a.firing = !!(f & 16);
      const wasAlive = a.alive;
      a.alive = !(f & 32);
      a.onGround = !!(f & 64);
      a.inPlane = !!(f & 128);
      a.ads = !!(f & 512);
      a.sprint = !!(f & 1024);
      if (f & 256) a.reload = a.reload > 0 ? a.reload : 0.001;
      else a.reload = 0;
      if (typeof s.k === "number") a.setApe(s.k);
      if (!wasAlive && a.alive) a.pos.copy(a.target);
      a.vehicle = s.v ?? null;
      if (s.w) a.setWeaponVisual(s.w[0], s.w[1]);
      else a.setWeaponVisual("", 0);
      if (s.vs) {
        const v = this.vehicles.get(s.vs[0]);
        if (v) {
          this.fromNet([s.vs[1], s.vs[2], s.vs[3]], v.pos);
          v.yaw = this.yawFromNet(s.vs[4], v.pos); v.pitch = s.vs[5]; v.roll = s.vs[6]; v.turretYaw = s.vs[7]; v.barrelPitch = s.vs[8]; v.speed = s.vs[9];
          v.driver = p.id;
        }
      }
    }
    for (const [id, a] of this.actors) if (a.kind === "remote" && !seen.has(id)) this.removeActor(id);
    // bots (non-host mirrors the host's snapshot)
    if (!n.isHost()) {
      const g = n.getGlobal("bots") as { t: number; a: any[] } | any[] | undefined;
      const snap = Array.isArray(g) ? g : g?.a;
      const st = Array.isArray(g) ? -1 : g?.t ?? -1;
      const names = (n.getGlobal("botNames") as Record<string, string>) ?? {};
      const live = new Set<string>();
      for (const s of snap ?? []) {
        const id = s[0] as string;
        live.add(id);
        let a = this.actors.get(id);
        if (!a) {
          const boss = this.world.bosses.find((b) => "boss_" + b.id === id);
          a = boss ? new Actor(id, boss.name, "boss", "#333", bossReady() ? new ApeRig(BOSS_KIND) : bossRig(boss.style)) : new Actor(id, names[id] ?? "Bot", "bot", BOT_COLORS[parseInt(id.slice(1)) % BOT_COLORS.length] ?? "#fff");
          if (boss) a.maxHp = boss.hp;
          this.fromNet([s[1], s[2], s[3]], a.pos);
          a.target.copy(a.pos);
          this.addActor(a);
        }
        if (st >= 0) a.pushSnap(st, [s[1], s[2], s[3]], s[4]);
        else {
          this.fromNet([s[1], s[2], s[3]], a.target);
          a.targetYaw = this.yawFromNet(s[4], a.target);
        }
        a.pitch = s[5];
        const f = s[6] as number;
        a.crouch = !!(f & 1); a.swim = !!(f & 2); a.sky = !!(f & 4); a.glide = !!(f & 8); a.firing = !!(f & 16); a.alive = !(f & 32); a.onGround = !!(f & 64); a.inPlane = !!(f & 128);
        if (s[7]) a.setWeaponVisual(s[7], s[8]);
        a.hp = s[9];
      }
      for (const [id, a] of this.actors) if ((a.kind === "bot" || a.kind === "boss") && !live.has(id)) this.removeActor(id);
    }
  }

  pushNet(dt: number) {
    const n = this.net;
    if (n.mode === "offline") return;
    this.netT -= dt;
    if (this.netT <= 0) {
      this.netT = 1 / 20;
      const me = this.me;
      const w = this.slots[this.slot];
      const v = me.vehicle ? this.vehicles.get(me.vehicle) : null;
      n.setMyState("s", {
        t: Math.round(performance.now()), p: this.toNet(me.pos), y: r3(this.yawToNet(me.yaw, me.pos)), a: r3(me.pitch), hp: Math.round(me.hp), sh: Math.round(me.shield),
        f: flags(me), v: me.vehicle, w: w ? [w.def, w.rarity] : null, k: me.ape,
        vs: v ? [v.id, ...this.toNet(v.pos), r3(this.yawToNet(v.yaw, v.pos)), r3(v.pitch), r3(v.roll), r3(v.turretYaw), r3(v.barrelPitch), r2(v.speed)] : null,
      });
    }
    if (n.isHost()) {
      this.snapT -= dt;
      if (this.snapT <= 0) {
        this.snapT = 1 / 10;
        const arr: any[] = [];
        for (const b of [...this.bots.values(), ...this.bosses.values()]) {
          const a = b.a;
          if (!a.alive && performance.now() - a.lastSeen > 15000) continue;
          // dead bots only need their last pose once; skip them after a few seconds
          arr.push([a.id, ...this.toNet(a.pos), r3(this.yawToNet(a.yaw, a.pos)), r2(a.pitch), flags(a), a.weapon?.def ?? "", a.weapon?.rarity ?? 0, Math.round(a.hp + a.shield)]);
        }
        n.setGlobal("bots", { t: Math.round(performance.now()), a: arr }, false);
      }
    }
  }

  // ------------------------------------------------------------------------------------------------
  // damage & deaths
  /** called by whoever detected the hit */
  dealDamage(target: Actor, amount: number, head: boolean, by: Actor | null, weapon: string) {
    if (by && by !== target && by.team >= 0 && by.team === target.team) return;
    if (!target.alive || amount <= 0) return;
    if (by === this.me) {
      const shieldHit = target.shield > 0;
      this.hud.damageNumber(new THREE.Vector3(target.pos.x, target.pos.y + 2 * target.scale, target.pos.z), amount, head, shieldHit);
      this.hud.hitMarker(head);
      this.audio.hit(head);
      this.damageDealt += amount;
      this.gainXp(amount * XP.damage, false);
      const w = this.slots[this.slot];
      if (w?.perks.includes("vampiric")) this.me.hp = Math.min(100, this.me.hp + amount * 0.1);
    }
    const local = target === this.me || (this.net.isHost() && (target.kind === "bot" || target.kind === "boss"));
    if (local) this.applyDamage(target, amount, head, by?.id ?? "", weapon);
    else this.net.send("hit", { t: target.id, d: Math.round(amount * 10) / 10, h: head, by: by?.id ?? "", w: weapon }, "all");
  }

  applyDamage(a: Actor, amount: number, head: boolean, byId: string, weapon: string) {
    if (!a.alive) return;
    const src = this.actors.get(byId);
    if (src && src !== a && src.team >= 0 && src.team === a.team) return;   // no friendly fire
    void head;
    let left = amount;
    if (a.shield > 0) {
      const s = Math.min(a.shield, left);
      a.shield -= s;
      left -= s;
    }
    a.hp -= left;
    const by = this.actors.get(byId) ?? null;
    if (a === this.me) {
      this.hud.hurt();
      this.audio.hurt();
      this.heal = null;
    } else {
      this.bots.get(a.id)?.hurtBy(by, this.t);
      const boss = this.bosses.get(a.id);
      if (boss && by) boss.aggro = true;
    }
    if (a.hp <= 0) {
      a.hp = 0;
      a.alive = false;
      a.lastSeen = performance.now();
      this.net.send("kill", { t: a.id, by: byId, w: weapon, n: a.name, bn: by?.name ?? "the storm", boss: a.kind === "boss" }, "all");
      if (!this.teamMode || a === this.me) this.dropInventory(a);
      this.onActorDeath(a);
    }
  }

  dropInventory(a: Actor) {
    const items: GroundItem[] = [];
    const at = (k: number) => ({ x: a.pos.x + Math.cos(k * 1.3) * 1.3, y: a.pos.y + 0.05, z: a.pos.z + Math.sin(k * 1.3) * 1.3 });
    let k = 0;
    if (a === this.me) {
      for (const w of this.slots) if (w) items.push({ id: this.loot.newDropId(a.id), ...at(k++), item: { t: "w", w } });
      for (const [t, n] of Object.entries(this.ammo)) if (n > 0) items.push({ id: this.loot.newDropId(a.id), ...at(k++), item: { t: "a", a: t as AmmoType, n } });
      for (const [c, n] of Object.entries(this.cons)) if (n > 0) items.push({ id: this.loot.newDropId(a.id), ...at(k++), item: { t: "c", c: c as Consumable, n } });
    } else if (a.kind === "boss") {
      items.push(...this.loot.bossDrop(a.id, a.pos.x, a.pos.y + 0.05, a.pos.z));
    } else if (a.kind === "bot") {
      if (a.weapon) {
        const w = { ...a.weapon, ammoIn: a.weapon.mag };
        items.push({ id: this.loot.newDropId(a.id), ...at(k++), item: { t: "w", w } });
        const am = def(w.def).ammo;
        items.push({ id: this.loot.newDropId(a.id), ...at(k++), item: { t: "a", a: am, n: Math.min(AMMO_MAX[am], 30) } });
      }
      items.push({ id: this.loot.newDropId(a.id), ...at(k++), item: { t: "c", c: Math.random() < 0.5 ? "shieldsmall" : "bandage", n: 2 } });
    }
    if (items.length) this.net.send("drop", { items: items.map((it) => this.itemToNet(it)) }, "all");
  }

  onKill(d: { t: string; by: string; w: string; n: string; bn: string; boss: boolean }) {
    const a = this.actors.get(d.t);
    if (a) {
      a.alive = false;
      a.hp = 0;
      a.lastSeen = performance.now();
    }
    const wname = d.w ? def(d.w).name : "";
    const killer = d.by === this.me.id ? `<b style="color:#ffb21c">You</b>` : d.bn;
    const victim = d.t === this.me.id ? `<b style="color:#ffb21c">you</b>` : d.n;
    this.hud.feed(`${killer} ${d.boss ? "slew" : "eliminated"} ${victim}${wname ? ` <span style="opacity:.7">· ${wname}</span>` : ""}`);
    if (d.by === this.me.id && d.t !== this.me.id) {
      this.me.kills++;
      if (d.boss) {
        this.bossKills++;
        this.gainXp(XP.bossKill);
        this.hud.toast(`<div style="color:#ffb21c">Boss slain</div><div style="font-size:16px">${d.n} dropped a keycard and mythic loot</div>`, 4);
      } else {
        const human = a?.kind === "remote";
        this.gainXp(human ? XP.kill : XP.botKill);
        this.hud.toast(`<div>Eliminated ${d.n}</div>`, 1.6);
      }
    }
    if (d.t === this.me.id) this.onMyDeath(d.bn);
    if (d.boss && a) this.effects.explosion(a.pos.clone().add(new THREE.Vector3(0, 3, 0)), 8);
  }

  /** hook: somebody died (the team modes count tickets and bring them back) */
  onActorDeath(_a: Actor) {}
  /** team modes: no last-one-standing win */
  teamMode = false;

  onMyDeath(by: string) {
    if (this.me.vehicle) this.exitVehicle();
    if (this.teamMode) return;
    this.deadAt = this.t;
    this.place = this.countAlive() + 1;
    this.finish(false, `Eliminated by ${by}`);
  }

  countAlive() {
    let n = 0;
    for (const a of this.actors.values()) if (a.alive && (a.kind === "local" || a.kind === "remote" || a.kind === "bot")) n++;
    return n;
  }

  finish(won: boolean, reason: string) {
    if (this.ended) return;
    this.ended = true;
    if (won) {
      this.place = 1;
      this.gainXp(XP.win);
    }
    if (this.place > 0 && this.place <= 10) this.gainXp(XP.placementTop10);
    const p = this.profile;
    p.matches++;
    if (won) p.wins++;
    p.kills += this.me.kills;
    p.bossKills += this.bossKills;
    p.damage += Math.round(this.damageDealt);
    if (!p.bestPlace || this.place < p.bestPlace) p.bestPlace = this.place;
    saveProfile(p);
    const lv = levelFromXp(p.xp);
    const total = this.totalPlayers || this.countAlive() + 1;
    this.hud.end(won ? "Victory Royale" : `#${this.place}`, [
      reason,
      `Kills ${this.me.kills} · Damage ${Math.round(this.damageDealt)} · Bosses ${this.bossKills}`,
      `+${Math.round(this.xpGained)} XP · Level ${lv.level} ${levelName(lv.level)}`,
    ], won ? "#fbf000" : "#ffffff");
    document.exitPointerLock?.();
    this.opts.onMatchEnd?.({ place: this.place, total, kills: this.me.kills, damage: Math.round(this.damageDealt), xp: Math.round(this.xpGained), level: lv.level, levelName: levelName(lv.level), won, bossKills: this.bossKills });
  }

  gainXp(n: number, toastIt = true) {
    if (n <= 0) return;
    const before = levelFromXp(this.profile.xp).level;
    this.profile.xp += n;
    this.xpGained += n;
    const after = levelFromXp(this.profile.xp).level;
    if (after > before) {
      this.audio.levelUp();
      this.hud.toast(`<div style="color:#ffb21c">Level ${after}</div><div style="font-size:18px">${levelName(after)}</div>`, 3.5);
      saveProfile(this.profile);
    } else if (toastIt && n >= 50) {
      this.hud.feed(`<span style="color:#ffb21c">+${Math.round(n)} XP</span>`);
    }
  }

  // ------------------------------------------------------------------------------------------------
  // shooting
  aiApi(): AiApi {
    const self = this;
    return {
      telegraph: (x, y, z, r, t) => this.effects.warn(new THREE.Vector3(x, this.col.ground(x, z, y + 2, 2, 0.5), z), r, t),
      col: this.col,
      loot: this.loot,
      zone: this.zone,
      pois: this.world.pois,
      now: this.t,
      live: this.phase === "live",
      combatants: () => [...this.actors.values()].filter((a) => a.alive && a.kind !== "boss" && !a.inPlane),
      humanNear: (x, z, r) => {
        for (const a of self.actors.values()) if ((a.kind === "local" || a.kind === "remote") && a.alive && Math.hypot(a.pos.x - x, a.pos.z - z) < r) return true;
        return false;
      },
      shoot: (a, w, o, d, extra) => self.shoot(a, w, o, d, extra),
      bossAttack: (b, kind, target) => self.bossAttack(b, kind, target),
      takeItem: (a, id) => {
        const g = self.loot.items.get(id);
        if (!g) return;
        if (g.item.t === "w" && (!a.weapon || g.item.w.score > a.weapon.score)) a.weapon = { ...g.item.w, ammoIn: g.item.w.mag };
        self.net.send("take", { id }, "all");
      },
      openChest: (_a, idx) => self.net.send("chest", { i: idx }, "all"),
      summon: (b, n) => {
        for (let i = 0; i < n; i++) {
          const id = "s" + b.id + i + Math.floor(Math.random() * 1000);
          const a = new Actor(id, "Deckhand", "bot", "#7a3b2a");
          a.pos.copy(b.pos).add(new THREE.Vector3((Math.random() - 0.5) * 8, 0.5, (Math.random() - 0.5) * 8));
          a.weapon = makeWeapon("tactical", 1, rng(i + 9));
          const brain = new BotBrain(a, hashSeed(this.seed, i, 3));
          brain.state = "roam";
          brain.goal.copy(a.pos);
          this.bots.set(id, brain);
          this.addActor(a);
        }
      },
    };
  }

  /** spread in degrees; performs hitscan or spawns a projectile */
  shoot(shooter: Actor, w: WeaponItem, origin: THREE.Vector3, dir: THREE.Vector3, extraSpread: number) {
    const d = def(w.def);
    const ads = shooter === this.me && this.ads;
    const base = ads ? w.adsSpread : w.spread;
    const spreadDeg = base + extraSpread;
    const isMe = shooter === this.me;
    const vsHuman = (t: Actor) => shooter.kind === "bot" && (t.kind === "local" || t.kind === "remote");
    if (d.projectile) {
      const v = jitter(dir, spreadDeg * 0.5).multiplyScalar(d.projectile.speed);
      let homing: string | null = null;
      if (d.projectile.homing) homing = this.lockTarget(shooter, origin, dir);
      const k = d.cls === "sniper" ? "bullet" : "rocket";
      this.spawnProjectile({ pos: origin.clone(), vel: v, gravity: d.projectile.gravity, radius: d.projectile.radius, damage: w.damage * (shooter.kind === "bot" ? 0.75 : 1), owner: shooter.id, weapon: w.def, homing, authority: true, kind: k, head: w.head });
      if (isMe || shooter.kind !== "remote") this.net.send("proj", { o: this.toNet(origin), v: this.dirToNet(v), g: d.projectile.gravity, r: d.projectile.radius, d: 0, by: shooter.id, w: w.def, k }, "others");
      this.audio.shot(d.cls, origin.distanceTo(this.camera.position));
      return;
    }
    // real bullets: every pellet is a projectile with travel time, drop and a glowing tracer streak
    const speed = BULLET_SPEED[d.cls] ?? 500;
    const muzzle = origin.clone().addScaledVector(dir, 1.0);
    const vels: number[] = [];
    const red = shooter.kind === "bot" || shooter.kind === "boss";
    let dmgBase = w.damage;
    if (shooter.kind === "bot") dmgBase *= 1;
    for (let p = 0; p < d.pellets; p++) {
      const v = jitter(dir, spreadDeg).multiplyScalar(speed * (0.97 + Math.random() * 0.06));
      vels.push(r2(v.x), r2(v.y), r2(v.z));
      this.spawnBullet(muzzle.clone(), v, dmgBase, shooter, w, true, red);
    }
    this.effects.muzzle(muzzle, dir, d.cls);
    this.audio.shot(d.cls, origin.distanceTo(this.camera.position));
    if (isMe) this.net.send("fx", { o: this.toNet(muzzle), v: this.dirsToNet(vels), c: d.cls }, "others");
    void vsHuman;
  }

  spawnBullet(pos: THREE.Vector3, vel: THREE.Vector3, damage: number, shooter: Actor | null, w: WeaponItem | null, authority: boolean, red: boolean, cls = "ar") {
    const mesh = this.effects.bulletMesh(red);
    this.effects.group.add(mesh);
    const range = w ? w.range : 60;
    const pr: Projectile = {
      pos, vel, gravity: 3.5, radius: 0, damage, owner: shooter?.id ?? "", weapon: w?.def ?? cls, life: 1.6, homing: null, mesh, authority,
      bullet: true, head: w?.head ?? 1, flown: 0, range, trail: w?.perks.includes("shredder") ? 1 : 0,
    };
    this.effects.orientBullet(pr, pos, vel);
    this.projectiles.push(pr);
  }

  lockTarget(shooter: Actor, o: THREE.Vector3, dir: THREE.Vector3) {
    let best: string | null = null;
    let bestA = 0.2;
    for (const a of this.actors.values()) {
      if (a === shooter || !a.alive) continue;
      const to = a.pos.clone().add(new THREE.Vector3(0, 1, 0)).sub(o);
      const ang = to.angleTo(dir);
      if (ang < bestA && to.length() < 400) {
        bestA = ang;
        best = a.id;
      }
    }
    return best;
  }

  spawnProjectile(p: { pos: THREE.Vector3; vel: THREE.Vector3; gravity: number; radius: number; damage: number; owner: string; weapon: string; homing: string | null; authority: boolean; kind: "rocket" | "bullet" | "lava" | "cannon"; head?: number }) {
    if (p.kind === "bullet") {
      const owner = this.actors.get(p.owner) ?? null;
      const w = owner === this.me ? this.slots[this.slot] : null;
      this.spawnBullet(p.pos, p.vel, p.damage, owner, w && w.def === p.weapon ? w : null, p.authority, !!owner && owner.kind !== "local" && owner.kind !== "remote", "sniper");
      const pr = this.projectiles[this.projectiles.length - 1];
      pr.gravity = p.gravity;
      pr.head = p.head ?? pr.head;
      pr.range = 600;
      pr.life = 3;
      return;
    }
    const mesh = projectileMesh(p.kind);
    mesh.position.copy(p.pos);
    this.effects.group.add(mesh);
    this.projectiles.push({ pos: p.pos, vel: p.vel, gravity: p.gravity, radius: p.radius, damage: p.damage, owner: p.owner, weapon: p.weapon, life: 8, homing: p.homing, mesh, authority: p.authority, bullet: false, head: p.head ?? 1, flown: 0, range: 0, trail: 0 });
  }

  updateProjectiles(dt: number) {
    const tmp = new THREE.Vector3();
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.homing) {
        const t = this.actors.get(p.homing);
        if (t?.alive) {
          tmp.copy(t.pos).add(new THREE.Vector3(0, 1, 0)).sub(p.pos).normalize().multiplyScalar(p.vel.length());
          p.vel.lerp(tmp, Math.min(1, dt * 2.2));
        }
      }
      p.vel.y -= p.gravity * dt;
      const step = p.vel.length() * dt;
      const dir = tmp.copy(p.vel).normalize();
      const hit = this.col.raycast(p.pos.x, p.pos.y, p.pos.z, dir.x, dir.y, dir.z, step, true);
      let actorHit: { a: Actor; t: number; head: boolean; mult: number } | null = null;
      for (const a of this.actors.values()) {
        if (a.id === p.owner || !a.alive) continue;
        if (a.pos.distanceToSquared(p.pos) > (step + 6) ** 2) continue;
        const h = a.rayHit(p.pos, dir, hit.dist);
        if (h && (!actorHit || h.t < actorHit.t)) actorHit = { a, t: h.t, head: h.head, mult: h.mult ?? 1 };
      }
      let vehHit: Vehicle | null = null;
      if (!actorHit) {
        for (const v of this.vehicles.values()) {
          if (!v.model || v.destroyed || v.id === this.actors.get(p.owner)?.vehicle) continue;
          if (v.pos.distanceToSquared(p.pos) > (step + v.cfg.radius + 2) ** 2) continue;
          const t = raySphere(p.pos, dir, _u.copy(v.pos).add(_up), v.cfg.radius);
          if (t > 0 && t < Math.min(step, hit.dist)) vehHit = v;
        }
      }
      if (actorHit || vehHit || hit.kind !== "none" || p.life <= 0) {
        const at = actorHit ? p.pos.clone().addScaledVector(dir, actorHit.t) : hit.kind !== "none" ? p.pos.clone().addScaledVector(dir, hit.dist) : p.pos.clone();
        if (p.radius > 0) {
          this.explosionFx(at, p.radius);
          if (p.authority) this.explode(at, p.radius, p.damage, p.owner, p.weapon);
        } else {
          const flown = p.flown + (actorHit ? actorHit.t : hit.dist);
          if (actorHit) this.effects.impact(at, actorHit.head ? "head" : "flesh");
          else if (vehHit) this.effects.impact(at, "metal");
          else if (p.life > 0) this.effects.impact(at, hit.kind === "water" ? "water" : hit.kind === "box" ? "metal" : "ground");
          if (p.authority && actorHit) {
            const owner = this.actors.get(p.owner) ?? null;
            const t = actorHit.a;
            const fall = p.range && flown > p.range ? Math.max(0.35, 1 - (flown - p.range) / (p.range * 3)) : 1;
            // head: the weapon's headshot multiplier; arms and legs take a little less than the body
            let dmg = p.damage * fall * (actorHit.head ? p.head : actorHit.mult);
            if (owner?.kind === "bot" && (t.kind === "local" || t.kind === "remote")) dmg *= 0.75;
            if (t.kind === "boss" && actorHit.head) dmg *= 0.8;
            if (p.trail && t.shield > 0) dmg *= 1.3;
            this.dealDamage(t, dmg, actorHit.head, owner, p.weapon);
          }
          if (p.authority && vehHit) this.damageVehicle(vehHit, p.damage * 0.8);
        }
        this.effects.group.remove(p.mesh);
        this.projectiles.splice(i, 1);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.flown += step;
      if (p.bullet) this.effects.orientBullet(p as unknown as { mesh: THREE.Mesh }, p.pos, p.vel);
      else {
        p.mesh.position.copy(p.pos);
        p.mesh.quaternion.setFromUnitVectors(_Zf, tmp.copy(p.vel).normalize());
        p.trail -= dt;
        if (p.trail <= 0) {
          p.trail = 0.035;
          this.effects.trail(p.pos, p.weapon === "rocket" && p.radius > 5 ? "#ffd2a0" : "#cfc8bd");
        }
      }
    }
  }

  explosionFx(at: THREE.Vector3, r: number) {
    this.effects.explosion(at, r);
    this.audio.explosion(at.distanceTo(this.camera.position));
  }

  explode(at: THREE.Vector3, r: number, dmg: number, owner: string, weapon: string) {
    const o = this.actors.get(owner) ?? null;
    for (const a of this.actors.values()) {
      if (!a.alive) continue;
      const d = a.pos.clone().add(new THREE.Vector3(0, 1, 0)).distanceTo(at);
      if (d > r) continue;
      const k = 1 - (d / r) * 0.6;
      let dm = dmg * k;
      if (a.id === owner) dm *= 0.5;
      if (o?.kind === "bot" && (a.kind === "local" || a.kind === "remote")) dm *= 0.75;
      this.dealDamage(a, dm, false, o, weapon);
    }
    for (const v of this.vehicles.values()) {
      if (!v.model || v.destroyed) continue;
      const d = v.pos.distanceTo(at);
      if (d < r + v.cfg.radius) this.damageVehicle(v, dmg * 1.5 * (1 - (d / (r + v.cfg.radius)) * 0.5));
    }
  }

  damageVehicle(v: Vehicle, d: number) {
    this.net.send("vdmg", { v: v.id, d: Math.round(d) }, "all");
  }

  bossAttack(b: Actor, kind: "lava" | "slam" | "blunderbuss" | "cannon" | "minigun" | "rockets", target: Actor) {
    const o = new THREE.Vector3(b.pos.x, b.pos.y + 4 * b.scale * 0.5, b.pos.z);
    const tp = target.pos.clone().add(new THREE.Vector3(0, 1, 0));
    const lob = (speed: number, grav: number, r: number, dmg: number, k: "lava" | "cannon" | "rocket") => {
      const dir = tp.clone().sub(o);
      const dist = Math.hypot(dir.x, dir.z);
      const tt = dist / speed;
      const v = new THREE.Vector3(dir.x / tt, dir.y / tt + 0.5 * grav * tt, dir.z / tt);
      v.x += (Math.random() - 0.5) * 3;
      v.z += (Math.random() - 0.5) * 3;
      this.spawnProjectile({ pos: o.clone(), vel: v, gravity: grav, radius: r, damage: dmg, owner: b.id, weapon: "rocket", homing: null, authority: true, kind: k });
      this.net.send("proj", { o: this.toNet(o), v: this.dirToNet(v), g: grav, r, d: 0, by: b.id, w: "rocket", k }, "others");
    };
    const dir = tp.clone().sub(o).normalize();
    switch (kind) {
      case "lava": lob(24, 12, 5, 22, "lava"); break;
      case "cannon": lob(30, 10, 4.5, 26, "cannon"); break;
      case "rockets": for (let i = 0; i < 3; i++) lob(30 + i * 4, 4, 5, 16, "rocket"); break;
      case "slam": {
        this.explosionFx(b.pos.clone(), 8);
        this.net.send("boom", { p: this.toNet(b.pos), r: 8 }, "others");
        this.explode(b.pos.clone(), 8, 30, b.id, "rocket");
        break;
      }
      case "blunderbuss": this.shoot(b, { ...makeWeapon("pump", 2, rng(5)), damage: 5 }, o, dir, 3); break;
      case "minigun": for (let i = 0; i < 8; i++) this.shoot(b, { ...makeWeapon("minigun", 1, rng(i)), damage: 4 }, o, dir, 5); break;
    }
  }

  // ------------------------------------------------------------------------------------------------
  // vehicles, doors, interaction
  openDoor(box: number) {
    this.col.disabled.add(box);
    this.arch.openDoor(box);
  }

  onVehicleMsg(d: { a: string; v: string; p?: string; s?: number[] }) {
    const v = this.vehicles.get(d.v);
    if (!v) return;
    if (d.a === "enter") v.driver = d.p ?? null;
    if (d.a === "exit") {
      v.driver = null;
      if (d.s) {
        this.fromNet(d.s, v.pos);
        v.yaw = this.yawFromNet(d.s[3], v.pos);
      }
      v.speed = 0;
      v.vel.set(0, 0, 0);
    }
    if (d.a === "unlock") {
      v.locked = false;
      this.hud.feed(`<span style="color:#ffb21c">A keycard unlocked the ${v.cfg.name}</span>`);
    }
    if (d.a === "boom") {
      v.destroyed = true;
      v.driver = null;
      this.explosionFx(v.pos.clone().add(new THREE.Vector3(0, 1, 0)), 9);
      if (v.model) v.model.group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = stylized({ color: "#2a2a2a" });
      });
    }
  }

  enterVehicle(v: Vehicle) {
    if (v.driver || v.destroyed) return;
    if (v.locked) {
      if (this.cons.keycard > 0) {
        this.cons.keycard--;
        this.net.send("veh", { a: "unlock", v: v.id }, "all");
        this.audio.keycard();
        this.gainXp(XP.keycardUse);
      } else {
        this.hud.toast("Needs a Primal Keycard · defeat a world boss", 2.5);
        return;
      }
    }
    this.me.vehicle = v.id;
    v.driver = this.me.id;
    this.heal = null;
    this.camYaw = v.yaw;
    this.net.send("veh", { a: "enter", v: v.id, p: this.me.id }, "all");
  }

  exitVehicle() {
    const v = this.me.vehicle ? this.vehicles.get(this.me.vehicle) : null;
    this.me.vehicle = null;
    if (!v) return;
    const side = new THREE.Vector3(Math.cos(v.yaw), 0, -Math.sin(v.yaw)).multiplyScalar(v.cfg.radius + 1.2);
    this.me.pos.copy(v.pos).add(side);
    this.me.pos.y = Math.max(this.col.ground(this.me.pos.x, this.me.pos.z, v.pos.y + 3, 3, 0.3), v.pos.y + (v.cfg.kind === "air" && !v.onGround ? 0 : 0));
    if (v.cfg.kind === "air" && !v.onGround) {
      // bail out with the glider
      this.me.sky = true;
      this.me.glide = true;
      this.me.pos.copy(v.pos).add(side);
    }
    if (v.cfg.kind === "boat") this.me.pos.y = Math.max(this.me.pos.y, -1.05);
    this.me.vel.set(0, 0, 0);
    this.net.send("veh", { a: "exit", v: v.id, s: [...this.toNet(v.pos), r3(this.yawToNet(v.yaw, v.pos))] }, "all");
  }

  /** what the player can interact with right now */
  interactable(): { kind: "item"; g: GroundItem } | { kind: "chest"; i: number } | { kind: "vehicle"; v: Vehicle } | { kind: "door"; box: number } | null {
    const me = this.me;
    if (!this.loot) return null;
    const fwd = new THREE.Vector3(-Math.sin(me.yaw), 0, -Math.cos(me.yaw));
    let best: any = null;
    let bestS = Infinity;
    const score = (x: number, y: number, z: number) => {
      const dx = x - me.pos.x, dz = z - me.pos.z;
      const d = Math.hypot(dx, dz);
      const facing = d < 0.8 ? 1 : (dx * fwd.x + dz * fwd.z) / d;
      return d - facing * 1.2 + Math.abs(y - me.pos.y) * 0.5;
    };
    this.loot.forEachNear(me.pos.x, me.pos.z, 2.6, (g) => {
      if (Math.abs(g.y - me.pos.y) > 1.8) return;
      const s = score(g.x, g.y, g.z);
      if (s < bestS) { bestS = s; best = { kind: "item", g }; }
    });
    this.loot.chestsNear(me.pos.x, me.pos.z, 2.8, (c) => {
      if (Math.abs(c.y - me.pos.y) > 1.8) return;
      const s = score(c.x, c.y, c.z) - 0.5;
      if (s < bestS) { bestS = s; best = { kind: "chest", i: c.i }; }
    });
    for (const v of this.vehicles.values()) {
      if (v.destroyed || v.driver) continue;
      const d = v.pos.distanceTo(me.pos);
      if (d < v.cfg.radius + 2.2) {
        const s = score(v.pos.x, v.pos.y, v.pos.z) + 0.5;
        if (s < bestS) { bestS = s; best = { kind: "vehicle", v }; }
      }
    }
    for (const dr of this.world.doors) {
      if (this.col.disabled.has(dr.box)) continue;
      const o = dr.box * 7;
      const b = this.world.boxes;
      if (Math.hypot(b[o] - me.pos.x, b[o + 2] - me.pos.z) < 6) best = { kind: "door", box: dr.box };
    }
    return best;
  }

  /** mode- or map-specific things to use with E (hoists, ziplines): overridden by the planet game */
  extraInteract(): { prompt: string; use: () => void } | null {
    return null;
  }

  interact(viaF = false) {
    const it = this.interactable();
    if (!it || it.kind === "door") {
      const x = !viaF && !this.me.vehicle ? this.extraInteract() : null;
      if (x) return x.use();
    }
    if (!it) return;
    if (it.kind === "vehicle") return this.enterVehicle(it.v);
    if (viaF) return;
    if (it.kind === "door") {
      if (this.cons.keycard > 0) {
        this.cons.keycard--;
        this.net.send("door", { b: it.box }, "all");
        if (this.net.isHost()) this.net.setGlobal("doors", [...((this.net.getGlobal("doors") as number[]) ?? []), it.box], true);
        this.audio.keycard();
        this.gainXp(XP.keycardUse);
        this.hud.toast(`<div style="color:#ffb21c">Bunker open</div><div style="font-size:16px">A tank waits inside</div>`, 3);
      } else this.hud.toast("The bunker needs a Primal Keycard", 2.5);
      return;
    }
    if (it.kind === "chest") {
      this.net.send("chest", { i: it.i }, "all");
      this.audio.chest();
      this.gainXp(XP.chest, false);
      return;
    }
    this.pickup(it.g, true);
  }

  /** returns true if the item was taken */
  pickup(g: GroundItem, explicit: boolean): boolean {
    const it = g.item;
    if (it.t === "a") {
      const room = AMMO_MAX[it.a] - this.ammo[it.a];
      if (room <= 0) return false;
      this.ammo[it.a] += Math.min(room, it.n);
    } else if (it.t === "c") {
      const max = CONSUMABLES[it.c].max;
      if (this.cons[it.c] >= max) return false;
      this.cons[it.c] = Math.min(max, this.cons[it.c] + it.n);
      if (it.c === "keycard") this.hud.toast(`<div style="color:#ffb21c">Primal Keycard</div><div style="font-size:16px">Unlocks the bunker, the Apache and the tanks</div>`, 4);
    } else {
      if (!explicit) return false;
      let idx = this.slots.findIndex((s) => !s);
      if (idx < 0) {
        idx = this.slot;
        const old = this.slots[idx]!;
        const drop: GroundItem = { id: this.loot.newDropId(this.me.id), x: this.me.pos.x, y: this.me.pos.y + 0.05, z: this.me.pos.z, item: { t: "w", w: old } };
        this.net.send("drop", { items: [this.itemToNet(drop)] }, "all");
      }
      this.slots[idx] = { ...it.w };
      this.slot = idx;
    }
    this.net.send("take", { id: g.id }, "all");
    if (this.net.isHost()) this.queueTaken(g.id);
    this.audio.pickup();
    this.hud.pickupFlash(it);
    return true;
  }

  protected takenQueue: string[] = [];
  protected takenT = 0;
  queueTaken(id: string) {
    this.takenQueue.push(id);
  }

  autoPickup() {
    if (!this.loot || !this.me.alive || this.me.vehicle) return;
    const me = this.me;
    const list: GroundItem[] = [];
    this.loot.forEachNear(me.pos.x, me.pos.z, 1.3, (g) => {
      if (g.item.t !== "w" && Math.abs(g.y - me.pos.y) < 1.5) list.push(g);
    });
    for (const g of list) this.pickup(g, false);
  }

  useHeal() {
    if (this.heal || this.me.vehicle) return;
    const me = this.me;
    const order: Consumable[] = me.hp < 75 ? (me.hp < 40 ? ["medkit", "bandage", "shieldbig", "shieldsmall"] : ["bandage", "medkit", "shieldsmall", "shieldbig"]) : me.shield < 50 ? ["shieldsmall", "shieldbig"] : ["shieldbig", "shieldsmall"];
    for (const c of order) {
      if (this.cons[c] <= 0) continue;
      if ((c === "bandage" && me.hp >= 75) || (c === "medkit" && me.hp >= 100)) continue;
      if ((c === "shieldsmall" && me.shield >= 50) || (c === "shieldbig" && me.shield >= 100)) continue;
      this.heal = { c, t: 0, max: CONSUMABLES[c].time };
      return;
    }
    this.hud.toast("Nothing to heal with", 1.4);
  }

  finishHeal(c: Consumable) {
    const me = this.me;
    this.cons[c]--;
    if (c === "bandage") me.hp = Math.min(75, me.hp + 15);
    if (c === "medkit") me.hp = 100;
    if (c === "shieldsmall") me.shield = Math.min(50, me.shield + 25);
    if (c === "shieldbig") me.shield = Math.min(100, me.shield + 50);
  }

  throwGrenade() {
    if (this.cons.grenade <= 0 || this.me.vehicle || this.me.inPlane) return;
    this.cons.grenade--;
    const o = new THREE.Vector3(this.me.pos.x, this.me.pos.y + 1.6, this.me.pos.z);
    const d = this.aimPoint.clone().sub(o);
    const flat = Math.hypot(d.x, d.z);
    const T = Math.max(0.5, Math.min(2.2, flat / 20));
    const g = 22;
    const v = new THREE.Vector3(d.x / T, (d.y + 0.5 * g * T * T) / T, d.z / T);
    this.spawnProjectile({ pos: o, vel: v, gravity: g, radius: 6, damage: 85, owner: this.me.id, weapon: "grenadel", homing: null, authority: true, kind: "cannon" });
    this.net.send("proj", { o: this.toNet(o), v: this.dirToNet(v), g, r: 6, d: 0, by: this.me.id, w: "grenadel", k: "cannon" }, "others");
  }

  bindInput() {
    const cv = this.renderer.domElement;
    cv.style.cursor = "none";
    this.locked = true;
    const kd = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      this.keys.add(e.code);
      if (["Space", "Tab", "KeyQ", "KeyE", "KeyF", "KeyR", "KeyG", "KeyM", "KeyH"].includes(e.code)) e.preventDefault();
      this.audio.unlock();
      if (e.code === "KeyM") return this.hud.toggleBig();
      if (e.code === "KeyH") return this.hud.toggleHelp();
      if (this.phase !== "live" || !this.me.alive) return;
      switch (e.code) {
        case "KeyE": this.interact(); break;
        case "KeyF": if (this.me.vehicle) this.exitVehicle(); else this.interact(true); break;
        case "KeyR": this.startReload(); break;
        case "KeyQ": this.useHeal(); break;
        case "KeyG": this.throwGrenade(); break;
        case "KeyC": if (!this.me.vehicle) this.crouchOn = !this.crouchOn; break;
        case "KeyV": this.toggleView(); break;
        case "Digit1": case "Digit2": case "Digit3": case "Digit4": case "Digit5": this.switchSlot(+e.code.slice(5) - 1); break;
        case "Space":
          if (this.me.sky && !this.me.glide) this.tryDeploy();
          break;
      }
    };
    const ku = (e: KeyboardEvent) => this.keys.delete(e.code);
    const mpos = (e: MouseEvent) => {
      if (this.fp && document.pointerLockElement === cv) {
        const w = this.slots[this.slot];
        const k = this.sens * (this.ads && w ? Math.max(0.25, def(w.def).zoom) : 1);
        this.fpYaw -= e.movementX * k;
        this.fpPitch = Math.max(-1.45, Math.min(1.45, this.fpPitch - e.movementY * k));
        this.fpLook.x += e.movementX * k;
        this.fpLook.y += e.movementY * k;
        return;
      }
      const b = cv.getBoundingClientRect();
      this.hud.mouse.x = e.clientX - b.left;
      this.hud.mouse.y = e.clientY - b.top;
      this.mouseNdc.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
    };
    const md = (e: MouseEvent) => {
      this.audio.unlock();
      if (this.fp && document.pointerLockElement !== cv) {
        // the pointer got released (Esc): the first click takes it back, it does not shoot
        this.lockPointer();
        return;
      }
      mpos(e);
      if (e.button === 0) this.mouse.l = true;
      if (e.button === 2) this.mouse.r = true;
    };
    const mu = (e: MouseEvent) => {
      if (e.button === 0) this.mouse.l = false;
      if (e.button === 2) this.mouse.r = false;
    };
    const wh = (e: WheelEvent) => {
      if (this.phase !== "live") return;
      this.switchSlot((this.slot + (e.deltaY > 0 ? 1 : 4)) % 5);
    };
    const ctx = (e: Event) => e.preventDefault();
    const rs = () => this.onResize();
    const blur = () => {
      this.keys.clear();
      this.mouse.l = this.mouse.r = false;
    };
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    cv.addEventListener("mousedown", md);
    window.addEventListener("mouseup", mu);
    window.addEventListener("mousemove", mpos);
    cv.addEventListener("wheel", wh, { passive: true });
    cv.addEventListener("contextmenu", ctx);
    window.addEventListener("resize", rs);
    window.addEventListener("blur", blur);
    this.cleanup.push(() => {
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
      cv.removeEventListener("mousedown", md);
      window.removeEventListener("mouseup", mu);
      window.removeEventListener("mousemove", mpos);
      cv.removeEventListener("wheel", wh);
      cv.removeEventListener("contextmenu", ctx);
      window.removeEventListener("resize", rs);
      window.removeEventListener("blur", blur);
    });
  }

  switchSlot(i: number) {
    if (i === this.slot) return;
    this.slot = i;
    this.reloadT = 0;
    this.fireCd = Math.max(this.fireCd, 0.25);
  }

  startReload() {
    const w = this.slots[this.slot];
    if (!w || this.reloadT > 0 || w.ammoIn >= w.mag) return;
    if (this.ammo[def(w.def).ammo] <= 0) return;
    this.reloadT = w.reload;
    this.audio.reload();
  }

  /** the camera the scene is rendered with */
  viewCamera(): THREE.PerspectiveCamera {
    if (!this.camera.parent) this.scene.add(this.camera);
    return this.camera;
  }

  lockPointer() {
    try {
      const p = this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {});
    } catch {
      /* not allowed right now: the next click asks again */
    }
  }

  /** V: switch between the top-down view and first person */
  toggleView() {
    // V cycles: top-down -> first person -> third person -> top-down
    if (this.fp && !this.third) {
      this.third = true;
      this.me.rig.root.visible = true;
      this.hud.toast("Third person - V for top-down", 3);
      return;
    }
    this.fp = !this.fp;
    this.third = false;
    if (this.fp) {
      this.fpYaw = this.me.yaw;
      this.fpPitch = 0;
      this.lockPointer();
      this.hud.toast("First person - move the mouse to look, V for third person", 3);
    } else {
      if (document.pointerLockElement) document.exitPointerLock();
      this.me.rig.root.visible = true;
      this.hud.toast("Top-down view", 2);
    }
  }

  /** first person through the droid's eyes: on foot only (vehicles and the drop use a chase camera) */
  fpEye() {
    const me = this.me;
    return this.fp && !this.third && this.phase === "live" && me.alive && !me.vehicle && !me.sky && !me.inPlane;
  }

  fpForward(out = new THREE.Vector3(), pitch = this.fpPitch + this.fpKick) {
    const cp = Math.cos(pitch);
    return out.set(-Math.sin(this.fpYaw) * cp, Math.sin(pitch), -Math.cos(this.fpYaw) * cp).applyQuaternion(this.tiltQ.setFromUnitVectors(_Yup, this.upLocal));
  }

  scoped() {
    const w = this.slots[this.slot];
    if (!this.ads || !w) return false;
    const d = def(w.def);
    // first person looks through any scope; the top-down view only zooms out for snipers
    return d.cls === "sniper" || (this.fpEye() && (d.cls === "dmr" || d.id === "burst" || d.id === "crossbow"));
  }

  aimDir(from?: THREE.Vector3) {
    const o = from ?? new THREE.Vector3(this.me.pos.x, this.me.pos.y + 1.3, this.me.pos.z);
    return this.aimPoint.clone().sub(o).normalize();
  }

  /** cursor -> world: hovered enemy, otherwise the ground plane at chest height */
  updateAim() {
    const me = this.me;
    if (this.fp) {
      const d = this.fpForward(_fd);
      const onFoot = this.phase === "live" && me.alive && !me.vehicle && !me.sky && !me.inPlane;
      if (this.fpEye() || (this.third && onFoot)) {
        // straight through the crosshair: the first wall, the ground or an enemy
        const o = _fo.copy(this.camera.position);
        if (this.third) {
          // the chase camera sits behind the fighter: start the aim ray level with them, so nothing between
          // the camera and their back (a wall, a branch, the ground) can pull the shot off the crosshair
          const t0 = Math.max(0, (me.pos.x - o.x) * d.x + (me.pos.y + 1.4 - o.y) * d.y + (me.pos.z - o.z) * d.z) + 0.6;
          o.addScaledVector(d, t0);
        }
        let best = Math.min(450, this.col.raycast(o.x, o.y, o.z, d.x, d.y, d.z, 450).dist);
        if (this.third && best < 2.5) best = 60;
        this.aimActor = null;
        for (const a of this.actors.values()) {
          if (a === me || !a.alive || a.inPlane) continue;
          if (a.pos.distanceToSquared(me.pos) > 450 * 450) continue;
          const h = a.rayHit(o, d, best);
          if (h && h.t < best) {
            best = h.t;
            this.aimActor = a;
          }
        }
        this.aimPoint.copy(o).addScaledVector(d, best);
      } else {
        // chase camera: steer and aim toward where you look
        const v = me.vehicle ? this.vehicles.get(me.vehicle) : null;
        const base = v ? v.pos : me.pos;
        const fl = Math.hypot(d.x, d.z) || 1;
        this.aimActor = null;
        this.aimPoint.set(base.x + (d.x / fl) * 90, base.y + 1.2 + Math.max(-0.4, Math.min(0.4, d.y)) * 90, base.z + (d.z / fl) * 90);
      }
      const b = this.renderer.domElement.getBoundingClientRect();
      this.hud.mouse.x = b.width / 2;
      this.hud.mouse.y = b.height / 2;
      this.mouseNdc.set(0, 0);
      return;
    }
    this.ray.setFromCamera(this.mouseNdc, this.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    const planeY = me.pos.y + 1.2;
    const t = Math.abs(d.y) > 1e-4 ? (planeY - o.y) / d.y : 500;
    let best = t > 0 ? t : 500;
    this.aimActor = null;
    for (const a of this.actors.values()) {
      if (a === me || !a.alive || a.inPlane) continue;
      if (a.pos.distanceToSquared(me.pos) > 300 * 300) continue;
      const h = a.rayHit(o, d, best + 4);
      if (h && h.t < best + 4) {
        best = h.t;
        this.aimActor = a;
      }
    }
    this.aimPoint.copy(o).addScaledVector(d, best);
    if (this.aimActor) this.aimPoint.y = this.aimActor.pos.y + 1.15 * this.aimActor.scale;
  }

  setupPost() {
    const r = this.renderer;
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // guard: one NaN pixel would smear across the whole frame through the bloom blur
    this.composer.addPass(new ShaderPass({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
      fragmentShader: "uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); if (!(c.r == c.r) || !(c.g == c.g) || !(c.b == c.b)) c = vec4(0.0, 0.0, 0.0, 1.0); gl_FragColor = vec4(min(c.rgb, vec3(64.0)), c.a); }",
    }));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(512, 512), 0.32, 0.6, 0.86));
    // cinematic grade: teal shadows, warm highlights, gentle saturation lift, vignette
    this.composer.addPass(new ShaderPass({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
      fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
        void main(){
          vec4 t = texture2D(tDiffuse, vUv);
          vec3 c = t.rgb;
          float l = dot(c, vec3(0.299, 0.587, 0.114));
          c = mix(vec3(l), c, 1.12);
          vec3 shadowTint = vec3(0.86, 1.0, 1.04);
          vec3 highTint = vec3(1.06, 1.0, 0.9);
          c *= mix(shadowTint, highTint, smoothstep(0.05, 0.9, l));
          vec2 d = vUv - 0.5;
          c *= 1.0 - dot(d, d) * 0.85;
          gl_FragColor = vec4(c, t.a);
        }`,
    }));
    this.composer.addPass(new OutputPass());
  }

  onResize() {
    const c = this.opts.container;
    const w = c.clientWidth || window.innerWidth, h = c.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------------------------------------
  // per-frame
  frame(dt: number) {
    this.t += dt;
    shared.time.value = this.t;
    this.pullNet();
    const now = Date.now();
    if (this.phase === "select") {
      const left = Math.max(0, (this.dropAt - now) / 1000);
      this.hud.showDrop(true, `Drop pods launch in ${Math.ceil(left)}s`);
      if (this.zone) this.hud.drawDrop(null, this.world.bosses.map((b) => ({ x: b.x, z: b.z, c: "#ff3b3b", r: 6 })));
      if (this.matchId && now >= this.dropAt) this.goLive();
    }
    this.fpsAcc += dt;
    this.fpsN++;
    if (this.fpsAcc >= 1) {
      this.fps = Math.round(this.fpsN / this.fpsAcc);
      this.fpsAcc = this.fpsN = 0;
    }
    const live = this.phase === "live";
    if (live && this.zone) this.zone.update((now - this.liveAt) / 1000);
    if (live) {
      this.updatePlayer(dt);
      if (this.net.isHost()) this.updateAi(dt);
    }
    this.updateActors(dt);
    this.updateVehicles(dt);
    this.updateProjectiles(dt);
    this.updateCamera(dt);
    this.updatePods(dt);
    if (live) this.updateAim();
    this.updateCut();
    this.pushNet(dt);
    // streaming / visibility
    this.visT -= dt;
    const cam = this.camera.position;
    if (this.visT <= 0) {
      this.visT = 0.25;
      const hgt = Math.max(0, cam.y - Math.max(0, this.col.terrain(cam.x, cam.z)) - 30);
      this.terrain.update(cam, 1600 + hgt * 9);
      this.arch.update(cam, Math.min(2600, 700 + hgt * 5));
      this.city?.update(cam, Math.min(1200, 420 + hgt * 1.5));
      this.veg.update(cam, Math.min(1400, 450 + hgt * 3));
      const fog = this.scene.fog as THREE.Fog;
      fog.near = 300 + hgt * 2;
      fog.far = 1500 + hgt * 9;
      this.camera.far = Math.max(30000, cam.y * 4);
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
    } else if (this.loot) {
      // keep pickups spinning
    }
    this.clutter.update(this.camTarget, this.phase === "live" && cam.y - this.me.pos.y < 160);
    this.water.update(cam);
    this.sky.update(cam, dt);
    this.planet.update(cam);
    this.effects.camPos.copy(cam);
    this.features.update(dt);
    this.effects.update(dt);
    this.updateHud(dt);
    this.composer.render(dt);
  }

  /** positions travel the network in a shared space (the planet overrides these: its frames differ per client) */
  toNet(p: THREE.Vector3): number[] {
    return [r2(p.x), r2(p.y), r2(p.z)];
  }
  fromNet(a: number[], out = new THREE.Vector3()) {
    return out.set(a[0], a[1], a[2]);
  }
  dirToNet(v: THREE.Vector3): number[] {
    return [r2(v.x), r2(v.y), r2(v.z)];
  }
  dirFromNet(a: number[], out = new THREE.Vector3()) {
    return out.set(a[0], a[1], a[2]);
  }
  dirsToNet(a: number[]) {
    const out: number[] = [];
    for (let i = 0; i + 2 < a.length; i += 3) out.push(...this.dirToNet(_tmpV.set(a[i], a[i + 1], a[i + 2])));
    return out;
  }
  itemToNet(it: GroundItem): GroundItem {
    const n = this.toNet(_tmpV.set(it.x, it.y, it.z));
    return { ...it, x: n[0], y: n[1], z: n[2] };
  }
  /**
   * Buffered interpolation: render remotes ~110 ms in the past between two received snapshots
   * (extrapolating up to 200 ms when packets are late). Writes a.target / a.targetYaw / a.vel.
   */
  interpSnaps(a: Actor) {
    const S = a.snaps;
    if (S.length === 0 || Number.isNaN(a.clockOff)) return false;
    const rt = performance.now() - a.clockOff - 110;
    let i = S.length - 1;
    while (i > 0 && S[i - 1].t > rt) i--;
    // S[i] is the first snapshot at/after rt (or the newest)
    let p0 = S[Math.max(0, i - 1)], p1 = S[i];
    if (rt > S[S.length - 1].t) {
      p0 = S[Math.max(0, S.length - 2)];
      p1 = S[S.length - 1];
    }
    const span = Math.max(1, p1.t - p0.t);
    let k = p0 === p1 ? 1 : (rt - p0.t) / span;
    k = Math.max(0, Math.min(1 + 200 / span, k));
    if (p0 === p1 || span > 600) k = 1;
    _tmpV.set(p0.p[0] + (p1.p[0] - p0.p[0]) * k, p0.p[1] + (p1.p[1] - p0.p[1]) * k, p0.p[2] + (p1.p[2] - p0.p[2]) * k);
    this.fromNet([_tmpV.x, _tmpV.y, _tmpV.z], a.target);
    let dy = p1.y - p0.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    a.targetYaw = this.yawFromNet(p0.y + dy * Math.min(1, k), a.target);
    if (p0 !== p1 && span < 600) {
      const q0 = this.fromNet(p0.p, _tmpV2);
      const q1 = this.fromNet(p1.p, _tmpV);
      a.vel.subVectors(q1, q0).multiplyScalar(1000 / span);
      a.vel.y = 0;
    } else a.vel.set(0, 0, 0);
    // drop snapshots that are well behind the render time
    while (S.length > 3 && S[1].t < rt - 300) S.shift();
    return true;
  }
  /** headings travel as world-space yaw on the planet */
  yawToNet(yaw: number, _at: THREE.Vector3) {
    return yaw;
  }
  yawFromNet(yaw: number, _at: THREE.Vector3) {
    return yaw;
  }

  /** a weapon item (used by the test harness and the practice range) */
  makeItem(id: string, rarity = 3) {
    const w = makeWeapon(id, Math.max(0, Math.min(5, rarity)) as 0 | 1 | 2 | 3 | 4 | 5, rng(id.length * 7 + rarity));
    w.ammoIn = w.mag;
    return w;
  }

  /** one tick of storm damage per second while the player is outside the ring, on foot or in any vehicle */
  stormDamage(dt: number) {
    const me = this.me;
    if (!me.alive || !this.zone || me.sky || me.inPlane || !this.zone.outside(me.pos.x, me.pos.z)) return;
    this.stormT += dt;
    if (this.stormT < 1) return;
    this.stormT = 0;
    me.hp -= this.zone.dps;
    this.hud.hurt();
    if (me.hp <= 0) {
      me.hp = 0;
      me.alive = false;
      this.net.send("kill", { t: me.id, by: "", w: "", n: me.name, bn: "the storm", boss: false }, "all");
      this.dropInventory(me);
    }
  }

  updatePlayer(dt: number) {
    const me = this.me;
    if (!me.alive) return;
    const k = this.keys;
    const crouching = this.crouchOn;
    this.ads = this.mouse.r && !me.vehicle && !me.sky && !!this.slots[this.slot];
    me.ads = this.ads;
    me.sprint = inpSprint(k);
    {
      const w = this.slots[this.slot];
      me.reload = this.reloadT > 0 && w ? Math.min(1, 1 - this.reloadT / w.reload) : 0;
    }
    // ---- vehicle ----
    if (me.vehicle) {
      const v = this.vehicles.get(me.vehicle);
      if (!v || v.destroyed) {
        this.exitVehicle();
        return;
      }
      const tx = this.aimPoint.x - v.pos.x, tz = this.aimPoint.z - v.pos.z;
      const tl = Math.hypot(tx, tz);
      const aimYaw = Math.atan2(-tx, -tz);
      const fwdK = k.has("KeyW") ? 1 : 0, back = k.has("KeyS") ? 1 : 0;
      const manual = (k.has("KeyD") ? 1 : 0) - (k.has("KeyA") ? 1 : 0);
      let diff = aimYaw - v.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      // steer toward the cursor while driving forward; A/D still steer by hand
      const auto = fwdK && tl > 4 ? Math.max(-1, Math.min(1, -diff * 2.2)) : 0;
      const inp = {
        throttle: fwdK - back,
        steer: manual || auto,
        up: (k.has("Space") ? 1 : 0) - (k.has("KeyC") || k.has("ControlLeft") ? 1 : 0),
        brake: k.has("Space") && v.cfg.kind !== "air",
        aimYaw,
        aimPitch: 0.04,
        wx: fwdK && tl > 6 ? tx / tl : back && tl > 6 ? -tx / tl * 0.5 : 0,
        wz: fwdK && tl > 6 ? tz / tl : back && tl > 6 ? -tz / tl * 0.5 : 0,
      };
      v.drive(this.col, inp, dt);
      this.vehicleCollisions(v);
      // armed vehicles
      v.fireCd -= dt;
      v.altCd -= dt;
      if (v.cfg.armed && this.locked) {
        const aim = this.aimDir(v.pos.clone().add(new THREE.Vector3(0, 1.5, 0)));
        if (v.type === "tank" && this.mouse.l && v.fireCd <= 0) {
          v.fireCd = 2.4;
          const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(v.barrelPitch, v.turretYaw, 0, "YXZ"));
          const o = v.pos.clone().add(new THREE.Vector3(0, 2.1, 0)).addScaledVector(dir, 6);
          this.spawnProjectile({ pos: o, vel: dir.clone().multiplyScalar(140), gravity: 5, radius: 8, damage: 200, owner: me.id, weapon: "rocket", homing: null, authority: true, kind: "cannon" });
          this.net.send("proj", { o: this.toNet(o), v: this.dirToNet(dir.multiplyScalar(140)), g: 5, r: 8, d: 0, by: me.id, w: "rocket", k: "cannon" }, "others");
          this.audio.explosion(5);
        }
        if (v.type === "tank" && this.mouse.r && v.altCd <= 0) {
          v.altCd = 0.1;
          const o = v.pos.clone().add(new THREE.Vector3(0, 2.6, 0));
          this.shoot(me, { ...makeWeapon("saw", 2, rng(3)), damage: 20 }, o, aim, 1.2);
        }
        if (v.type === "apache") {
          const o = v.pos.clone().add(new THREE.Vector3(0, 0.8, 0)).addScaledVector(v.forward(), 3);
          if (this.mouse.l && v.fireCd <= 0) {
            v.fireCd = 0.09;
            this.shoot(me, { ...makeWeapon("brawler", 3, rng(4)), damage: 30, range: 160 }, o, aim, 1.0);
          }
          if (this.mouse.r && v.altCd <= 0) {
            v.altCd = 0.7;
            this.spawnProjectile({ pos: o.clone(), vel: aim.clone().multiplyScalar(110), gravity: 0, radius: 7, damage: 130, owner: me.id, weapon: "rocket", homing: null, authority: true, kind: "rocket" });
            this.net.send("proj", { o: this.toNet(o), v: this.dirToNet(aim.clone().multiplyScalar(110)), g: 0, r: 7, d: 0, by: me.id, w: "rocket", k: "rocket" }, "others");
          }
        }
      }
      if (v.hp <= 0 && !v.destroyed) {
        this.net.send("veh", { a: "boom", v: v.id }, "all");
        this.exitVehicle();
        this.dealDamage(me, 60, false, null, "rocket");
        return;
      }
      v.seatWorld(me.pos);
      // the storm reaches into every vehicle: a car is a way out of it, not a shelter from it
      this.stormDamage(dt);
      if (!me.alive) {
        this.exitVehicle();
        return;
      }
      me.yaw = v.yaw;
      me.vel.set(0, 0, 0);
      me.onGround = true;
      me.pitch = 0;
      this.runOverCheck(v);
      return;
    }
    // ---- movement: W walks toward the cursor (S backs off, A/D strafe around it) ----
    let fx = this.aimPoint.x - me.pos.x, fz = this.aimPoint.z - me.pos.z;
    let fl = Math.hypot(fx, fz);
    if (this.fp) {
      // first person: W walks where you look
      fx = -Math.sin(this.fpYaw) * 50;
      fz = -Math.cos(this.fpYaw) * 50;
      fl = 50;
    }
    let mx = 0, mz = 0;
    if (fl > 0.9 || me.sky) {
      const ux = fl > 0.01 ? fx / fl : 0, uz = fl > 0.01 ? fz / fl : 0;
      const fw = (k.has("KeyW") ? 1 : 0) - (k.has("KeyS") ? 0.65 : 0);
      const st = (k.has("KeyD") ? 1 : 0) - (k.has("KeyA") ? 1 : 0);
      mx = ux * fw - uz * st * 0.85;
      mz = uz * fw + ux * st * 0.85;
      const ml = Math.hypot(mx, mz);
      if (ml > 1) { mx /= ml; mz /= ml; }
      // ease off right at the cursor so the droid doesn't jitter around it
      if (!me.sky && fl < 2.2) { mx *= fl / 2.2; mz *= fl / 2.2; }
    }
    const slow = this.heal ? 0.45 : this.ads ? 0.7 : 1;
    const wasPod = me.sky && !me.glide;
    const inp: MoveInput = { x: mx * slow, z: mz * slow, jump: k.has("Space") && !me.sky, sprint: k.has("ShiftLeft") && !this.ads && !this.heal, crouch: crouching, deploy: false };
    moveActor(this.col, me, inp, dt);
    if (wasPod && me.glide) this.detachPod(me);
    if (me.podCrash) {
      me.podCrash = false;
      this.podImpact(me.pos.clone(), me.id);
      this.dealDamage(me, 45, false, null, "");
      this.hud.toast("Hard landing - deploy the parachute next time (SPACE)", 4);
    }
    if (me.sky) return;
    // face the cursor
    const ax = this.aimPoint.x - me.pos.x, az = this.aimPoint.z - me.pos.z;
    if (this.fp) {
      me.yaw = this.fpYaw;
      me.pitch = Math.max(-0.6, Math.min(0.6, this.fpPitch));
    } else {
      if (Math.hypot(ax, az) > 0.5) me.yaw = approach(me.yaw, Math.atan2(-ax, -az), dt * 20);
      me.pitch = Math.max(-0.6, Math.min(0.6, Math.atan2(this.aimPoint.y - (me.pos.y + 1.3), Math.hypot(ax, az))));
    }
    const rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
    // heal
    if (this.heal) {
      this.heal.t += dt;
      if (this.heal.t >= this.heal.max) {
        this.finishHeal(this.heal.c);
        this.heal = null;
      }
    }
    // weapon
    const w = this.slots[this.slot];
    this.fireCd -= dt;
    this.recoil = Math.max(0, this.recoil - dt * 6);
    if (this.reloadT > 0 && w) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        const at = def(w.def).ammo;
        const need = w.mag - w.ammoIn;
        const got = Math.min(need, this.ammo[at]);
        this.ammo[at] -= got;
        w.ammoIn += got;
      }
    }
    me.firing = false;
    const wantFire = this.mouse.l && !me.sky && !me.swim && !this.hud.bigOpen;
    if (w && (wantFire || this.burstLeft > 0) && this.fireCd <= 0 && this.reloadT <= 0 && !this.heal) {
      if (w.ammoIn <= 0) this.startReload();
      else {
        const d = def(w.def);
        const origin = new THREE.Vector3(me.pos.x, me.pos.y + (me.crouch ? 1.0 : 1.3), me.pos.z).addScaledVector(new THREE.Vector3(rx, 0, rz), 0.25);
        const tgt = this.aimPoint.clone();
        let sdir: THREE.Vector3;
        if (this.fpEye()) {
          // from the weapon in view, toward what the crosshair is on
          const look = this.fpForward(new THREE.Vector3());
          origin.copy(this.camera.position).addScaledVector(new THREE.Vector3(rx, 0, rz), this.ads ? 0.02 : 0.16).addScaledVector(look, -0.35);
          origin.y -= this.ads ? 0.06 : 0.14;
          sdir = tgt.distanceTo(origin) > 4 ? tgt.sub(origin).normalize() : look;
        } else {
          if (!this.aimActor && Math.hypot(tgt.x - origin.x, tgt.z - origin.z) < 2.5) tgt.addScaledVector(new THREE.Vector3(-Math.sin(me.yaw), 0, -Math.cos(me.yaw)), 3);
          sdir = tgt.sub(origin).normalize();
        }
        const move = Math.hypot(me.vel.x, me.vel.z);
        const pen = (me.onGround ? 0 : 3) + (move > 3 ? 0.8 : 0) + this.recoil * 0.6 - (me.crouch ? 0.4 : 0);
        this.shoot(me, w, origin, sdir, Math.max(0, pen));
        w.ammoIn--;
        me.firing = true;
        this.recoil = Math.min(4, this.recoil + d.recoil * 0.4);
        if (this.fp) {
          // the muzzle climbs: a kick that settles back plus a little that stays
          const kk = (this.ads ? 0.6 : 1) * (me.crouch ? 0.75 : 1);
          this.fpKick = Math.min(0.14, this.fpKick + d.recoil * 0.011 * kk);
          this.fpPitch = Math.min(1.45, this.fpPitch + d.recoil * 0.0022 * kk);
          this.fpYaw += (Math.random() - 0.5) * d.recoil * 0.004 * kk;
          this.viewModel?.fire(d.recoil);
        }
        const rate = 60 / w.rpm;
        if (d.burst) {
          if (this.burstLeft <= 0) this.burstLeft = d.burst;
          this.burstLeft--;
          this.fireCd = this.burstLeft > 0 ? rate * 0.5 : rate * 3;
        } else this.fireCd = rate;
        if (!d.auto && !d.burst) this.mouse.l = false;
        if (w.ammoIn <= 0) this.startReload();
      }
    }
    this.stormDamage(dt);
    // lava
    if (me.pos.y < this.world.lava + 1 && Math.hypot(me.pos.x - 120, me.pos.z + 5000) < 1800) {
      const lava = this.world.features.find((f) => f.type === "lava");
      if (lava && lava.type === "lava" && Math.hypot(me.pos.x - lava.x, me.pos.z - lava.z) < lava.r) {
        this.stormT += dt * 6;
        if (this.stormT >= 1) {
          this.stormT = 0;
          this.dealDamage(me, 10, false, null, "");
        }
      }
    }
    this.surviveT += dt;
    if (this.surviveT >= 60) {
      this.surviveT = 0;
      this.gainXp(XP.survivePerMin, false);
    }
    this.autoPickup();
    // victory
    if (!this.ended && !this.teamMode && this.countAlive() <= 1 && me.alive && this.t > 5 && (this.bots.size > 0 || this.net.peers().length > 0 || !this.net.isHost())) {
      if (this.net.isHost() || this.countAlive() <= 1) this.finish(true, "Last droid standing");
    }
  }

  runOverCheck(v: Vehicle) {
    if (Math.abs(v.speed) < 8 || v.cfg.kind === "air") return;
    for (const a of this.actors.values()) {
      if (a === this.me || !a.alive || a.vehicle) continue;
      if (a.pos.distanceTo(v.pos) < v.cfg.radius + 0.6) {
        this.dealDamage(a, Math.abs(v.speed) * 3, false, this.me, "");
        a.vel.addScaledVector(v.forward(), Math.abs(v.speed) * 0.4);
      }
    }
  }

  updateAi(dt: number) {
    const api = this.aiApi();
    for (const b of this.bots.values()) {
      if (b.a.sky && !b.a.glide && !b.far) {
        const agl = b.a.pos.y - this.col.terrain(b.a.pos.x, b.a.pos.z);
        if (agl < (this.chuteAt.get(b.a.id) ?? 800)) b.a.glide = true;
      }
      b.update(api, dt);
      b.a.podCrash = false;
      if (b.a.alive && this.zone?.outside(b.a.pos.x, b.a.pos.z) && !b.a.sky) {
        (b as any)._st = ((b as any)._st ?? 0) + dt;
        if ((b as any)._st >= 1) {
          (b as any)._st = 0;
          b.a.hp -= this.zone.dps;
          if (b.a.hp <= 0) this.applyDamage(b.a, 1, false, "", "");
        }
      }
    }
    for (const b of this.bosses.values()) b.update(api, dt);
    // far-away bot skirmishes (abstract simulation keeps the match moving)
    const far = [...this.bots.values()].filter((b) => b.far && b.a.alive && !b.a.sky && b.a.weapon);
    for (let i = 0; i < far.length; i++)
      for (let j = i + 1; j < far.length; j++) {
        const A = far[i].a, B = far[j].a;
        if (A.pos.distanceToSquared(B.pos) < 45 * 45) {
          const dpsA = (A.weapon!.damage * def(A.weapon!.def).pellets * A.weapon!.rpm) / 60;
          const dpsB = (B.weapon!.damage * def(B.weapon!.def).pellets * B.weapon!.rpm) / 60;
          if (Math.random() < 0.5) this.applyDamage(B, dpsA * dt * 0.25 * (0.5 + far[i].skill), false, A.id, A.weapon!.def);
          else this.applyDamage(A, dpsB * dt * 0.25 * (0.5 + far[j].skill), false, B.id, B.weapon!.def);
        }
      }
    // count humans + bots for placement
    this.totalPlayers = Math.max(this.totalPlayers, this.countAlive());
  }

  updateActors(dt: number) {
    ApeRig.camPos.copy(this.camera.position);
    for (const a of this.actors.values()) {
      if (a.kind === "remote" || ((a.kind === "bot" || a.kind === "boss") && !this.net.isHost())) {
        if (a.reload > 0) {
          const wid = a.weapon?.def ?? a.rig.weaponId.slice(0, -1);
          if (wid) a.reload = Math.min(0.999, a.reload + dt / Math.max(0.5, def(wid).reload));
        }
        const buffered = this.interpSnaps(a);
        const d = a.pos.distanceTo(a.target);
        if (d > 30) a.pos.copy(a.target);
        else if (buffered) a.pos.lerp(a.target, Math.min(1, dt * 30));
        else a.pos.lerp(a.target, Math.min(1, dt * 12));
        if (!buffered) a.vel.set((a.target.x - a.pos.x) * 4, 0, (a.target.z - a.pos.z) * 4);
        a.yaw = approach(a.yaw, a.targetYaw, dt * (buffered ? 30 : 12));
        if (a.firing && a.alive && a.kind !== "remote") {
          this.remoteFxT -= dt;
          if (this.remoteFxT <= 0) {
            this.remoteFxT = 0.12;
            const o = new THREE.Vector3(a.pos.x, a.eyeY, a.pos.z);
            const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(a.pitch, a.yaw, 0, "YXZ"));
            const cls = a.weapon ? def(a.weapon.def).cls : "ar";
            const mz = o.clone().addScaledVector(dir, 0.9);
            this.spawnBullet(mz.clone(), dir.clone().multiplyScalar(BULLET_SPEED[cls] ?? 500), 0, null, null, false, true, cls);
            this.effects.muzzle(mz, dir, cls);
            if (a.weapon) this.audio.shot(cls, o.distanceTo(this.camera.position));
          }
        }
      }
      // hide far actors, cheap
      const dist = a.pos.distanceTo(this.camera.position);
      a.rig.root.visible = (a.alive || performance.now() - a.lastSeen < 6000) && dist < 700 && !a.inPlane && !(a.vehicle && this.vehicles.get(a.vehicle)?.cfg.closed);
      if (a.rig.root.visible) {
        if (a.weapon && a.kind !== "local") a.setWeaponVisual(a.weapon.def, a.weapon.rarity);
        if (a === this.me) {
          const w = this.slots[this.slot];
          a.setWeaponVisual(w?.def ?? "", w?.rarity ?? 0);
        }
        a.syncVisual(dt);
      }
      if (a.nameTag) a.nameTag.visible = a.alive && dist < 120;
    }
  }

  streamVehicles() {
    const c = this.camera.position;
    for (const v of this.vehicles.values()) {
      const d = v.pos.distanceTo(c);
      if (d < 700 || v.driver) v.ensureModel(this.vehicleGroup);
      else if (d > 800) v.dropModel(this.vehicleGroup);
    }
  }

  /** the car I drive against every other vehicle: push apart, bounce, share the damage, shove parked ones */
  vehicleCollisions(me: Vehicle) {
    if (me.cfg.kind === "boat") return;
    const fwd = me.forward(_tmpV2);
    for (const o of this.vehicles.values()) {
      if (o === me || o.destroyed || o.cfg.kind === "boat") continue;
      const hit = overlap(me, o);
      if (!hit) continue;
      const nx = hit.x / hit.depth, nz = hit.z / hit.depth;
      // my velocity along the contact normal (negative = driving into it)
      const vn = (fwd.x * nx + fwd.z * nz) * me.speed;
      const parked = !o.driver;
      // a parked car takes part of the push; heavier vehicles barely move
      const share = parked ? Math.min(0.6, VCFG[me.type].hp / (VCFG[me.type].hp + o.cfg.hp)) : 0;
      me.pos.x += hit.x * (1 - share);
      me.pos.z += hit.z * (1 - share);
      if (parked && share > 0) {
        o.pos.x -= hit.x * share;
        o.pos.z -= hit.z * share;
        o.push.x -= nx * Math.max(0, -vn) * 0.55;
        o.push.z -= nz * Math.max(0, -vn) * 0.55;
        o.rested = false;
        this.netVehiclePos(o);
      }
      if (vn < -1) {
        const impact = -vn;
        me.speed *= impact > 8 ? -0.25 : 0.35;
        if (impact > 9) {
          const dmg = (impact - 9) * 9;
          me.hp -= dmg;
          this.damageVehicle(o, dmg);
          this.effects.shake = Math.max(this.effects.shake, Math.min(1.2, impact / 30));
          this.audio.explosion(Math.max(30, 140 - impact * 2));
        }
      }
    }
  }

  /** tell everyone where a shoved car ended up */
  netVehiclePos(v: Vehicle) {
    this.vposT ??= new Map();
    const t = performance.now();
    if (t - (this.vposT.get(v.id) ?? 0) < 120) return;
    this.vposT.set(v.id, t);
    this.net.send("vpos", { v: v.id, s: [...this.toNet(v.pos), r3(this.yawToNet(v.yaw, v.pos))] }, "others");
  }
  private vposT?: Map<string, number>;

  updateVehicles(dt: number) {
    for (const v of this.vehicles.values()) {
      // shoved parked cars slide to a stop
      if (!v.driver && (v.push.x || v.push.z)) {
        v.pos.x += v.push.x * dt;
        v.pos.z += v.push.z * dt;
        const k = Math.exp(-dt * 3);
        v.push.multiplyScalar(k);
        if (v.push.lengthSq() < 0.01) v.push.set(0, 0, 0);
        v.rest(this.col);
        for (const o of this.vehicles.values()) {
          if (o === v || o.destroyed) continue;
          const hit = overlap(v, o);
          if (hit) {
            v.pos.x += hit.x;
            v.pos.z += hit.z;
            v.push.multiplyScalar(0.3);
          }
        }
      }
      if (!v.model) continue;
      if (v.driver && v.driver !== this.me.id && !this.actors.has(v.driver)) v.driver = null;
      v.syncModel(dt);
    }
  }

  updateCamera(dt: number) {
    const me = this.me;
    const cam = this.camera;
    if (this.fp && this.phase !== "select") {
      this.updateFpCamera(dt);
      return;
    }
    if (this.viewModel) this.viewModel.group.visible = false;
    cam.fov = 40;
    if (this.phase === "select") {
      const t = this.t * 0.04;
      cam.position.set(Math.sin(t) * 5600, 3400, Math.cos(t) * 5600);
      cam.lookAt(0, 0, 0);
      cam.updateProjectionMatrix();
      return;
    }
    const v = me.vehicle ? this.vehicles.get(me.vehicle) : null;
    const w = this.slots[this.slot];
    const cls = w ? def(w.def).cls : "pistol";
    let dist = 25;
    const agl = me.pos.y - this.col.terrain(me.pos.x, me.pos.z);
    if (me.sky && !me.glide) dist = 26 + Math.min(agl, 30000) * 0.012;
    else if (me.sky) dist = 60;
    else if (v) dist = v.cfg.kind === "air" ? 95 : v.type === "tank" || v.type === "truck" ? 58 : 48;
    else if (this.ads) dist = cls === "sniper" ? 62 : cls === "dmr" ? 48 : 38;
    if (!me.alive) dist = 30;
    if (!(me.sky && !me.glide)) dist *= this.camScale;
    this.camDist += (dist - this.camDist) * Math.min(1, dt * 3);
    // look-ahead toward the cursor (more when aiming down sights)
    const base = v ? v.pos : me.pos;
    const lx = this.aimPoint.x - base.x, lz = this.aimPoint.z - base.z;
    const ll = Math.hypot(lx, lz) || 1;
    const reach = me.inPlane || me.sky ? 0 : this.ads ? (cls === "sniper" ? 45 : 16) : 5;
    const k = Math.min(ll * (this.ads ? 0.45 : 0.18), reach) / ll;
    // follow the player exactly (no lag that changes with the frame rate, so no shimmer when running);
    // only the look-ahead toward the cursor and the height over steps are smoothed
    const e = 1 - Math.exp(-dt * 6);
    if (me.sky && !me.glide) this.lookOff.set(0, 0, 0);
    else this.lookOff.lerp(_tmpV.set(lx * k, 0, lz * k), e);
    const by = base.y + 1;
    if (!Number.isFinite(this.camPivotY) || Math.abs(by - this.camPivotY) > 4 || (me.sky && !me.glide)) this.camPivotY = by;
    else this.camPivotY += (by - this.camPivotY) * (1 - Math.exp(-dt * 10));
    this.camTarget.set(base.x + this.lookOff.x, this.camPivotY, base.z + this.lookOff.z);
    if (me.sky && !me.glide) this.camDist = dist;
    const pitch = 1.1; // ~63 degrees down, north-up
    const tq = this.tiltQ.setFromUnitVectors(_Yup, this.upLocal);
    const off = _tmpV.set(0, Math.sin(pitch) * this.camDist, Math.cos(pitch) * this.camDist).applyQuaternion(tq);
    cam.position.copy(this.camTarget).add(off);
    cam.up.copy(this.upLocal);
    cam.lookAt(this.camTarget);
    // camera shake from nearby explosions
    const sh = this.effects.shake;
    if (sh > 0.001) {
      cam.position.x += (Math.random() - 0.5) * sh * 0.9;
      cam.position.y += (Math.random() - 0.5) * sh * 0.6;
      cam.position.z += (Math.random() - 0.5) * sh * 0.9;
    }
    cam.near = Math.max(0.5, this.camDist * 0.2);
    cam.updateProjectionMatrix();
  }

  /** first person on foot; a chase camera behind the look direction in vehicles, in the air and when down */
  updateFpCamera(dt: number) {
    const me = this.me;
    const cam = this.camera;
    const w = this.slots[this.slot];
    this.fpKick += (0 - this.fpKick) * Math.min(1, dt * 9);
    const eye = this.fpEye();
    const vm = (this.viewModel ??= new ViewModel(this.viewCamera(), me.ape));
    if (eye) {
      const d = w ? def(w.def) : null;
      const want = 78 * (this.ads && d ? Math.max(0.2, d.zoom) : 1) * (inpSprint(this.keys) && !this.ads ? 1.06 : 1);
      this.fpFov += (want - this.fpFov) * Math.min(1, dt * 12);
      cam.fov = this.fpFov;
      const speed = Math.hypot(me.vel.x, me.vel.z);
      // head bob: the phase keeps running (switching walk/run rate never jumps), the amplitude eases
      this.bobPhase += dt * (speed > 6 ? 13 : 9);
      this.bobAmp += ((me.onGround ? Math.min(1, speed / 6) * 0.035 : 0) - this.bobAmp) * (1 - Math.exp(-dt * 8));
      const bob = Math.sin(this.bobPhase) * this.bobAmp;
      const ey = me.pos.y + (me.crouch ? 1.12 : 1.62);
      // steps and stairs: ease the eye up and down instead of popping (falls and jumps stay exact)
      if (!Number.isFinite(this.eyeY) || Math.abs(ey - this.eyeY) > 1.2 || !me.onGround) this.eyeY = ey;
      else this.eyeY += (ey - this.eyeY) * (1 - Math.exp(-dt * 18));
      cam.position.set(me.pos.x, this.eyeY + bob, me.pos.z);
      cam.up.copy(this.upLocal);
      cam.quaternion.setFromEuler(_eul.set(this.fpPitch + this.fpKick, this.fpYaw, 0, "YXZ")).premultiply(this.tiltQ.setFromUnitVectors(_Yup, this.upLocal));
      cam.near = 0.15;
      me.rig.root.visible = false;
      vm.set(w ? w.def : "", w ? w.rarity : 0);
      vm.update(dt, {
        show: true, ads: this.ads, speed, sprint: inpSprint(this.keys) && speed > 5, onGround: me.onGround,
        reload: this.reloadT > 0 && w ? 1 - this.reloadT / w.reload : 0, dYaw: -this.fpLook.x, dPitch: -this.fpLook.y, scoped: this.scoped(),
      });
    } else {
      vm.group.visible = false;
      me.rig.root.visible = true;
      const v = me.vehicle ? this.vehicles.get(me.vehicle) : null;
      const base = v ? v.pos : me.pos;
      const agl = me.pos.y - this.col.terrain(me.pos.x, me.pos.z);
      let dist = this.third && !v && !me.sky && me.alive ? 5.2 : 9;
      if (me.sky && !me.glide) dist = 22 + Math.min(agl, 30000) * 0.006;
      else if (me.sky) dist = 22;
      else if (v) dist = v.cfg.kind === "air" ? 34 : v.type === "tank" || v.type === "truck" ? 20 : 13;
      this.camDist += (dist - this.camDist) * Math.min(1, dt * 4);
      const p = Math.max(-1.25, Math.min(0.35, this.fpPitch - 0.22));
      const d = this.fpForward(_fd, p);
      const ty0 = base.y + (v ? 2.2 : 1.7);
      if (!Number.isFinite(this.camPivotY) || Math.abs(ty0 - this.camPivotY) > 3 || me.sky || !me.onGround) this.camPivotY = ty0;
      else this.camPivotY += (ty0 - this.camPivotY) * (1 - Math.exp(-dt * 14));
      const ty = this.camPivotY;
      // over the right shoulder in third person, so the crosshair is not blocked by your own ape
      const sideK = this.third && !v && !me.sky ? 0.55 : 0;
      const rx = -d.z, rz = d.x;
      const rl = Math.hypot(rx, rz) || 1;
      cam.position.set(base.x - d.x * this.camDist + (rx / rl) * sideK, ty - d.y * this.camDist, base.z - d.z * this.camDist + (rz / rl) * sideK);
      const floor0 = this.col.terrain(cam.position.x, cam.position.z) + 0.8;
      if (!Number.isFinite(this.camFloor) || Math.abs(floor0 - this.camFloor) > 6) this.camFloor = floor0;
      else this.camFloor += (floor0 - this.camFloor) * (1 - Math.exp(-dt * 8));
      if (cam.position.y < this.camFloor) cam.position.y = this.camFloor;
      cam.up.copy(this.upLocal);
      cam.lookAt(base.x + (rx / rl) * sideK, ty, base.z + (rz / rl) * sideK);
      this.fpFov += (62 - this.fpFov) * Math.min(1, dt * 8);
      cam.fov = this.fpFov;
      cam.near = 0.4;
    }
    this.fpLook.x = this.fpLook.y = 0;
    const sh = this.effects.shake;
    if (sh > 0.001) {
      cam.position.x += (Math.random() - 0.5) * sh * 0.25;
      cam.position.y += (Math.random() - 0.5) * sh * 0.2;
      cam.position.z += (Math.random() - 0.5) * sh * 0.25;
    }
    cam.updateProjectionMatrix();
  }

  tryDeploy() {
    const me = this.me;
    if (!me.sky || me.glide) return;
    const agl = me.pos.y - this.col.terrain(me.pos.x, me.pos.z);
    if (agl > CHUTE_MAX) {
      this.hud.toast(`Too high to open the parachute - wait until ${CHUTE_MAX.toLocaleString()} m`, 2);
      return;
    }
    me.glide = true;
    me.vel.y = Math.max(me.vel.y, -60);
    this.detachPod(me);
    this.audio.explosion(30);
  }

  /** the empty pod keeps falling after the chute opens and slams into the ground */
  detachPod(a: Actor) {
    if (a.pos.distanceTo(this.camera.position) > 4000) return;
    const { pod } = podModel(a === this.me ? "#fbf000" : "#ff6a1a");
    pod.scale.setScalar(1.3);
    pod.position.copy(a.pos);
    this.effects.group.add(pod);
    this.fallingPods.push({ obj: pod, vel: new THREE.Vector3(a.vel.x, Math.min(-60, a.vel.y), a.vel.z), owner: a.id });
  }

  podImpact(at: THREE.Vector3, owner: string) {
    void owner;
    this.explosionFx(at.clone().add(new THREE.Vector3(0, 0.5, 0)), 4.5);
  }

  updatePods(dt: number) {
    // remote players / bots opening their chutes nearby drop their pods too
    for (const a of this.actors.values()) {
      if (a === this.me) continue;
      const st = a.sky ? (a.glide ? 2 : 1) : 0;
      const prev = this.podState.get(a.id) ?? 0;
      if (prev === 1 && st === 2) this.detachPod(a);
      this.podState.set(a.id, st);
    }
    for (let i = this.fallingPods.length - 1; i >= 0; i--) {
      const p = this.fallingPods[i];
      p.vel.y = Math.max(-140, p.vel.y - 30 * dt);
      p.obj.position.addScaledVector(p.vel, dt);
      p.obj.rotation.x += dt * 0.8;
      const g = this.col.ground(p.obj.position.x, p.obj.position.z, p.obj.position.y + 4, 1, 1.2);
      if (p.obj.position.y <= Math.max(g, 0)) {
        this.podImpact(p.obj.position.clone().setY(Math.max(g, 0)), p.owner);
        this.effects.group.remove(p.obj);
        this.fallingPods.splice(i, 1);
      }
    }
  }

  /** feed the roof/occluder cutaway shader */
  updateCut() {
    const me = this.me;
    const v = me.vehicle ? this.vehicles.get(me.vehicle) : null;
    const p = v ? v.pos : me.pos;
    cut.uPlayer.value.copy(p);
    cut.uCam.value.copy(this.camera.position);
    cut.uUp.value.set(0, 1, 0);
    cut.uIndoorR.value = 34;
    cut.uCutK.value = 1;
    const inside = !me.sky && !me.inPlane && !v && this.col.ceiling(p.x, p.z, p.y + 1.9, 0.2) < p.y + 60;
    cut.uIndoor.value = inside ? 1 : 0;
    if (me.inPlane || me.sky) cut.uPlayer.value.y = -9999;
    if (this.fp) {
      // no cutaway through walls and roofs in first person
      cut.uPlayer.value.set(1e7, 1e7, 1e7);
      cut.uIndoor.value = 0;
      cut.uCutK.value = 0; // no see-through tube toward the camera either: roofs and ceilings stay solid
    }
  }

  updateHud(dt: number) {
    const w = this.renderer.domElement.clientWidth, h = this.renderer.domElement.clientHeight;
    this.hud.tick(dt, this.camera, w, h);
    if (!this.zone) return;
    const me = this.me;
    this.aliveCount = this.countAlive();
    const lv = levelFromXp(this.profile.xp);
    const wpn = this.slots[this.slot];
    const v = me.vehicle ? this.vehicles.get(me.vehicle) : null;
    const live = this.phase === "live";
    let place = "Wilderness";
    let pd = Infinity;
    for (const p of this.world.pois) {
      const d = Math.hypot(p.x - me.pos.x, p.z - me.pos.z);
      if (d < p.r * 1.3 && d < pd) { pd = d; place = p.name; }
    }
    const agl = me.pos.y - this.col.terrain(me.pos.x, me.pos.z);
    const st: HudState = {
      hp: me.hp, shield: me.shield, slots: this.slots, slot: this.slot, ammo: this.ammo, cons: this.cons,
      alive: this.aliveCount, kills: me.kills, damage: this.damageDealt, level: lv.level, xpInto: lv.into, xpNeed: lv.need,
      zoneLabel: !live || this.teamMode ? "" : this.zone.shrinking ? "Storm closing" : "Storm closes",
      zoneTime: this.zone.timeLeft,
      inStorm: live && this.zone.outside(me.pos.x, me.pos.z) && !me.sky && !me.inPlane,
      reloading: this.reloadT, spread: wpn ? (this.ads ? wpn.adsSpread : wpn.spread) + this.recoil * 0.6 + (me.onGround ? 0 : 2) : 1,
      scoped: this.scoped() && me.alive,
      vehicle: v ? { name: v.cfg.name, hp: v.hp, max: v.cfg.hp, speed: Math.abs(v.speed), weapon: v.type === "tank" ? "LMB CANNON · RMB MG" : v.type === "apache" ? "LMB CHAIN GUN · RMB ROCKETS" : v.cfg.kind === "air" ? "SPACE UP · C DOWN" : undefined } : null,
      heal: this.heal ? { name: CONSUMABLES[this.heal.c].name, t: this.heal.t, max: this.heal.max } : null,
      mode: this.teamMode ? "Total Annihilation" : this.net.mode === "online" ? "Squad lobby" : "Solo", place, yaw: me.yaw, fps: this.fps, ping: this.net.mode === "online" ? 60 : 0,
    };
    this.hud.update(st);
    // centre banners
    if (live && me.sky && !me.glide) {
      const alt = Math.max(0, Math.round(agl));
      const altTxt = alt > 9999 ? `${(alt / 1000).toFixed(1)} km` : `${alt.toLocaleString()} m`;
      const ready = agl < CHUTE_MAX;
      const danger = agl < 700;
      this.hud.banner(
        danger ? "Open the parachute!" : ready ? "Parachute ready" : "Re-entry",
        `<span style="font-variant-numeric:tabular-nums">${altTxt}</span> · ${Math.round(-me.vel.y)} m/s${ready ? "" : ` · chute below ${CHUTE_MAX.toLocaleString()} m`}`,
        ready ? [["SPACE", "Parachute"], ["W", "Steer to cursor"]] : [["W", "Steer to cursor"]],
      );
    } else if (live && me.glide) {
      this.hud.banner(null, "", [["W", "Glide to cursor"]]);
    } else this.hud.banner(null);
    const markers: { x: number; z: number; c: string; r?: number }[] = [];
    for (const b of this.world.bosses) {
      const a = this.actors.get("boss_" + b.id);
      if (!a || a.alive) markers.push({ x: b.x, z: b.z, c: "#ff3b3b", r: 5 });
    }
    markers.push({ x: this.world.bunker.x, z: this.world.bunker.z, c: "#f2c230", r: 5 });
    for (const v2 of this.vehicles.values()) if ((v2.type === "apache" || v2.type === "tank" || v2.type === "heli") && !v2.destroyed) markers.push({ x: v2.pos.x, z: v2.pos.z, c: v2.locked ? "#ff8a1f" : "#7ad0ff", r: 3.5 });
    if (this.hud.dropPick) markers.push({ x: this.hud.dropPick.x, z: this.hud.dropPick.z, c: "#fbf000", r: 4 });
    this.hud.minimap({ x: me.pos.x, z: me.pos.z, yaw: me.yaw }, this.zone, markers, me.sky ? 3200 : me.vehicle ? 2000 : 1300);
    // interaction prompt + loot card
    let prompt: string | null = null;
    let card: Item | null = null;
    const key = (k: string) => `<span class="rr-key">${k}</span>`;
    if (live && me.alive && !me.inPlane) {
      if (me.vehicle) prompt = `${key("F")} Exit vehicle`;
      else {
        const it = this.interactable();
        if (it?.kind === "item") {
          card = it.g.item;
          prompt = `${key("E")} Pick up <b style="color:${it.g.item.t === "w" ? RARITY[it.g.item.w.rarity].color : "#fff"}">${itemName(it.g.item)}</b>`;
        } else if (it?.kind === "chest") prompt = `${key("E")} Open ${this.loot.chests[it.i].ammo ? "ammo box" : "chest"}`;
        else if (it?.kind === "vehicle") prompt = it.v.locked ? `${key("F")} ${it.v.cfg.name} · <b style="color:#ffb21c">${this.cons.keycard > 0 ? "use keycard" : "keycard required"}</b>` : `${key("F")} Drive ${it.v.cfg.name}`;
        else if (it?.kind === "door") prompt = `${key("E")} ${this.cons.keycard > 0 ? "Swipe keycard" : "Keycard required"} · Command Bunker`;
        if (!it) {
          const x = this.extraInteract();
          if (x) prompt = `${key("E")} ${x.prompt}`;
        }
      }
    }
    this.hud.prompt(prompt);
    this.hud.card(card, wpn);
    // boss bar
    let boss: Actor | null = null;
    for (const a of this.actors.values()) if (a.kind === "boss" && a.alive && a.pos.distanceTo(me.pos) < 110) boss = a;
    if (boss) {
      this.bossBar.style.display = "block";
      this.bossBar.innerHTML = `${boss.name}<div style="height:14px;margin-top:6px;background:#163331;border:3px solid #0e2120;border-radius:999px;overflow:hidden"><div style="height:100%;width:${(boss.hp / boss.maxHp) * 100}%;background:linear-gradient(90deg,#ff3b3b,#ff8a1f)"></div></div>`;
    } else this.bossBar.style.display = "none";
  }

  dispose() {
    this.disposed = true;
    LIVE.delete(this);
    cancelAnimationFrame(this.raf);
    for (const c of this.cleanup) c();
    document.exitPointerLock?.();
    this.hud?.dispose();
    this.net?.dispose();
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
    saveProfile(this.profile);
  }
}

// ------------------------------------------------------------------------------------------------
function flags(a: Actor) {
  return (a.crouch ? 1 : 0) | (a.swim ? 2 : 0) | (a.sky ? 4 : 0) | (a.glide ? 8 : 0) | (a.firing ? 16 : 0) | (a.alive ? 0 : 32) | (a.onGround ? 64 : 0) | (a.inPlane ? 128 : 0) |
    (a.reload > 0 ? 256 : 0) | (a.ads ? 512 : 0) | (a.sprint ? 1024 : 0);
}
const r2 = (n: number) => Math.round(n * 100) / 100;
const _Yup = new THREE.Vector3(0, 1, 0);
const _tmpV2 = new THREE.Vector3();
const _tmpV = new THREE.Vector3();
const _eul = new THREE.Euler();
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const tick = () => new Promise((r) => setTimeout(r, 0));

function approach(cur: number, want: number, max: number) {
  let d = want - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + Math.max(-max, Math.min(max, d));
}

const _u = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const BULLET_SPEED: Record<string, number> = { pistol: 340, smg: 380, ar: 560, shotgun: 300, dmr: 760, sniper: 650, lmg: 520, launcher: 120 };
const _v = new THREE.Vector3();
function jitter(dir: THREE.Vector3, deg: number) {
  if (deg <= 0) return dir.clone();
  const r = THREE.MathUtils.degToRad(deg) * Math.sqrt(Math.random());
  const a = Math.random() * Math.PI * 2;
  _u.set(0, 1, 0);
  if (Math.abs(dir.y) > 0.95) _u.set(1, 0, 0);
  _v.crossVectors(dir, _u).normalize();
  _u.crossVectors(_v, dir).normalize();
  return dir.clone().addScaledVector(_v, Math.cos(a) * Math.tan(r)).addScaledVector(_u, Math.sin(a) * Math.tan(r)).normalize();
}

function raySphere(o: THREE.Vector3, d: THREE.Vector3, c: THREE.Vector3, r: number) {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t > 0 ? t : -1;
}

export { weaponLabel, VCFG };
const _Zf = new THREE.Vector3(0, 0, 1);
