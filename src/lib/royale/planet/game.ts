// Rarible Planet (preview): drop from orbit onto the 1.7 km walk-around planet and explore it.
// Gravity points to the planet centre; movement and collision run in a flat patch around the player
// (see patch.ts) that is re-anchored as you walk, so you can go all the way around.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { uninstallCurvature } from "../world/curve";
import { shared } from "../world/materials";
import { Sky, SKY, SUN_DIR } from "../world/environment";
import { Actor, CHUTE_MAX, moveActor, type MoveInput } from "../game/actor";
import { loadPlanet, type Planet } from "./data";
import { Patch, REANCHOR } from "./patch";
import { CityMeshes } from "./citymesh";
import { atmosphere, cityDecals, PlanetParts, PlanetTerrain, PlanetTrees, roadsMesh, waterSphere } from "./render";

export type PlanetOptions = { container: HTMLElement; name: string; onProgress?: (p: number, label: string) => void; onExit?: () => void };
export type PlanetHandle = { dispose(): void };

const POD_ALT = 7000;

export async function mountPlanet(opts: PlanetOptions): Promise<PlanetHandle> {
  const g = new PlanetGame(opts);
  if (import.meta.env.DEV) {
    // dev hook for QA scripts: always the live (not disposed) planet
    LIVE.add(g);
    if (!Object.getOwnPropertyDescriptor(window, "__planet")?.get)
      Object.defineProperty(window, "__planet", { configurable: true, get: () => [...LIVE].filter((x) => !x.disposed).pop() });
  }
  await g.init();
  return { dispose: () => g.dispose() };
}

const LIVE = new Set<PlanetGame>();
const tick = () => new Promise((r) => setTimeout(r, 0));

export class PlanetGame {
  renderer!: THREE.WebGLRenderer;
  composer!: EffectComposer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42, 1, 0.5, 40000);
  P!: Planet;
  terrain!: PlanetTerrain;
  parts!: PlanetParts;
  trees!: PlanetTrees;
  city: CityMeshes | null = null;
  sky!: Sky;
  water!: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial };
  atmo!: THREE.Mesh;
  patch!: Patch;
  me!: Actor;
  phase: "pick" | "live" = "pick";
  keys = new Set<string>();
  mouseNdc = new THREE.Vector2();
  camN = new THREE.Vector3(0, 0, -1);
  camDist = 25;
  camTarget = new THREE.Vector3();
  aimW = new THREE.Vector3();
  meW = new THREE.Vector3();
  up = new THREE.Vector3(0, 1, 0);
  walked = 0;
  lastW = new THREE.Vector3();
  t = 0;
  lodT = 0;
  raf = 0;
  disposed = false;
  ui!: HTMLDivElement;
  private ray = new THREE.Raycaster();
  private cleanup: (() => void)[] = [];

  constructor(private opts: PlanetOptions) {}

  async init() {
    uninstallCurvature();
    const prog = this.opts.onProgress ?? (() => {});
    prog(0.05, "Downloading the planet");
    this.P = await loadPlanet((p) => prog(0.05 + p * 0.35, "Downloading the planet"));
    const P = this.P;
    prog(0.45, "Shaping the globe");
    await tick();
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
    this.opts.container.appendChild(r.domElement);
    this.scene.background = SKY.fog;
    this.terrain = new PlanetTerrain(P);
    this.terrain.prebuild();
    prog(0.6, "Laying roads and bridges");
    await tick();
    this.scene.add(this.terrain.group, cityDecals(P));
    this.water = waterSphere(P);
    this.atmo = atmosphere(P);
    this.scene.add(this.water.mesh, this.atmo);
    prog(0.7, "Raising buildings");
    await tick();
    if (CityMeshes.has(P)) {
      this.city = new CityMeshes(P, r.capabilities.getMaxAnisotropy());
      await this.city.load((p) => prog(0.7 + p * 0.12, "Raising buildings"));
      this.scene.add(this.city.group);
    }
    this.scene.add(roadsMesh(P, !!this.city?.streetsOk, !!this.city?.roadsOk));
    this.parts = new PlanetParts(P, this.city?.modelled);
    this.scene.add(this.parts.group);
    prog(0.82, "Planting trees");
    await tick();
    this.trees = new PlanetTrees(P);
    this.scene.add(this.trees.group);
    this.sky = new Sky(this.scene, r, [], { clouds: false });
    this.scene.add(this.sky.group);
    this.scene.fog = new THREE.Fog(SKY.fog, 400, 3000);
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(512, 512), 0.3, 0.6, 0.86));
    this.composer.addPass(new OutputPass());
    this.me = new Actor("me", this.opts.name, "local", "#f5f5f5");
    this.scene.add(this.me.rig.root);
    this.buildUi();
    this.bindInput();
    this.onResize();
    prog(1, "Ready");
    this.showPicker();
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

  // ----------------------------------------------------------------------------------------------
  buildUi() {
    const ui = (this.ui = document.createElement("div"));
    ui.style.cssText = "position:absolute;inset:0;pointer-events:none;font-family:Nunito,system-ui,sans-serif;color:#f3f7f5";
    ui.innerHTML = `
      <div style="position:absolute;left:max(18px,env(safe-area-inset-left));top:calc(16px + env(safe-area-inset-top));display:grid;gap:6px">
        <div style="font:800 13px/1 Nunito,sans-serif;letter-spacing:.2em;text-transform:uppercase;color:#fbf000">Rarible Planet · preview</div>
        <div data-k="place" style="font:800 28px/1 'Barlow Condensed',Impact,sans-serif;text-transform:uppercase;text-shadow:0 2px 0 #000"></div>
        <div data-k="lap" style="font-weight:700;font-size:13px;opacity:.85"></div>
      </div>
      <div data-k="banner" style="position:absolute;left:50%;top:18%;transform:translateX(-50%);text-align:center;display:none">
        <div data-k="bt" style="display:inline-block;padding:8px 26px;border:4px solid #fbf000;border-radius:999px;background:#0e2120;font:800 38px/1 'Barlow Condensed',Impact,sans-serif;text-transform:uppercase"></div>
        <div data-k="bs" style="margin-top:10px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;font-size:13px;text-shadow:0 2px 0 #000"></div>
      </div>
      <div style="position:absolute;left:50%;bottom:calc(18px + env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;gap:14px;flex-wrap:wrap;justify-content:center;font-weight:700;font-size:13px;text-shadow:0 1px 0 #000">
        <span><b style="background:#f3f7f5;color:#111;border-radius:6px;padding:1px 7px">W</b> walk to the cursor</span>
        <span><b style="background:#f3f7f5;color:#111;border-radius:6px;padding:1px 7px">A/D</b> strafe</span>
        <span><b style="background:#f3f7f5;color:#111;border-radius:6px;padding:1px 7px">Shift</b> sprint</span>
        <span><b style="background:#f3f7f5;color:#111;border-radius:6px;padding:1px 7px">Space</b> jump · parachute</span>
        <span><b style="background:#f3f7f5;color:#111;border-radius:6px;padding:1px 7px">Wheel</b> zoom</span>
      </div>
      <div data-k="pick" style="position:absolute;inset:0;display:none;place-items:center;background:rgba(6,10,20,.45);pointer-events:auto">
        <div style="max-width:min(760px,92vw);padding:20px;border-radius:16px;background:rgba(14,32,32,.92);border:1px solid rgba(255,255,255,.1)">
          <div style="font:800 40px/1 'Barlow Condensed',Impact,sans-serif;text-transform:uppercase;margin-bottom:6px">Pick your landing zone</div>
          <div style="font-weight:600;opacity:.8;margin-bottom:14px">The whole planet is open. Walk, climb and swim all the way around it (10.7 km).</div>
          <div data-k="pois" style="display:flex;flex-wrap:wrap;gap:8px"></div>
        </div>
      </div>`;
    this.opts.container.appendChild(ui);
    const list = ui.querySelector<HTMLDivElement>("[data-k=pois]")!;
    for (const p of this.P.data.pois) {
      if (p.id === "carrier") continue;
      const b = document.createElement("button");
      b.textContent = p.name;
      b.style.cssText = "border:0;cursor:pointer;padding:8px 12px;border-radius:10px;background:#fbf000;color:#111;font:800 15px Nunito,sans-serif";
      b.onclick = () => this.drop(p.d);
      list.appendChild(b);
    }
  }

  el(k: string) {
    return this.ui.querySelector<HTMLElement>(`[data-k=${k}]`)!;
  }

  showPicker() {
    this.phase = "pick";
    this.el("pick").style.display = "grid";
  }

  drop(d: [number, number, number]) {
    this.el("pick").style.display = "none";
    const dir = new THREE.Vector3(d[0], d[1], d[2]).normalize();
    this.patch = new Patch(this.P, dir);
    const me = this.me;
    me.alive = true;
    me.sky = true;
    me.glide = false;
    me.podCrash = false;
    me.pos.set((Math.random() - 0.5) * 60, POD_ALT, (Math.random() - 0.5) * 60);
    me.vel.set(0, -300, 0);
    this.camN.copy(this.patch.frame.s).negate();
    this.phase = "live";
    this.walked = 0;
    this.patch.frame.toWorld(me.pos.x, me.pos.y, me.pos.z, this.lastW);
  }

  bindInput() {
    const on = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void, target: Window | HTMLElement = window) => {
      target.addEventListener(t, f as EventListener);
      this.cleanup.push(() => target.removeEventListener(t, f as EventListener));
    };
    on("keydown", (e) => {
      this.keys.add(e.code);
      if (e.code === "Space") {
        e.preventDefault();
        const me = this.me;
        if (me.sky && !me.glide) {
          const agl = me.pos.y - this.patch.col.terrain(me.pos.x, me.pos.z);
          if (agl < CHUTE_MAX) {
            me.glide = true;
            me.vel.y = Math.max(me.vel.y, -60);
          }
        }
      }
      if (e.code === "Escape") this.opts.onExit?.();
    });
    on("keyup", (e) => this.keys.delete(e.code));
    on("mousemove", (e) => {
      const b = this.renderer.domElement.getBoundingClientRect();
      this.mouseNdc.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
    });
    on("wheel", (e) => {
      this.zoom = Math.max(0.6, Math.min(3, this.zoom * (e.deltaY > 0 ? 1.1 : 0.9)));
    });
    on("resize", () => this.onResize());
    on("blur", () => this.keys.clear());
  }
  zoom = 1;

  onResize() {
    const w = this.opts.container.clientWidth || window.innerWidth, h = this.opts.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ----------------------------------------------------------------------------------------------
  frame(dt: number) {
    this.t += dt;
    shared.time.value = this.t;
    const P = this.P;
    if (this.phase === "pick") {
      // slow orbit around the globe while picking
      const a = this.t * 0.08;
      this.camera.position.set(Math.sin(a) * P.R * 3.4, P.R * 1.2, Math.cos(a) * P.R * 3.4);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(0, 0, 0);
      this.camera.far = 40000;
      this.camera.updateProjectionMatrix();
      this.envFor(this.camera.position.clone().normalize(), this.camera.position.length() - P.R);
      this.composer.render(dt);
      return;
    }
    const me = this.me;
    const F = this.patch.frame;
    // --- aim: cursor ray onto the plane through the player's chest ---
    F.toWorld(me.pos.x, me.pos.y, me.pos.z, this.meW);
    this.up.copy(this.meW).normalize();
    this.ray.setFromCamera(this.mouseNdc, this.camera);
    const n = this.up;
    const chest = this.meW.clone().addScaledVector(n, 1.2);
    const denom = this.ray.ray.direction.dot(n);
    if (Math.abs(denom) > 1e-4) {
      const tt = chest.clone().sub(this.ray.ray.origin).dot(n) / denom;
      if (tt > 0) this.aimW.copy(this.ray.ray.origin).addScaledVector(this.ray.ray.direction, tt);
    }
    const aimL = F.toLocal(this.aimW, new THREE.Vector3());
    // --- move (W toward the cursor) ---
    const k = this.keys;
    const fx = aimL.x - me.pos.x, fz = aimL.z - me.pos.z;
    const fl = Math.hypot(fx, fz);
    let mx = 0, mz = 0;
    if (fl > 0.9 || me.sky) {
      const ux = fl > 0.01 ? fx / fl : 0, uz = fl > 0.01 ? fz / fl : 0;
      const fw = (k.has("KeyW") ? 1 : 0) - (k.has("KeyS") ? 0.65 : 0);
      const st = (k.has("KeyD") ? 1 : 0) - (k.has("KeyA") ? 1 : 0);
      mx = ux * fw - uz * st * 0.85;
      mz = uz * fw + ux * st * 0.85;
      const ml = Math.hypot(mx, mz);
      if (ml > 1) { mx /= ml; mz /= ml; }
      if (!me.sky && fl < 2.2) { mx *= fl / 2.2; mz *= fl / 2.2; }
    }
    const inp: MoveInput = { x: mx, z: mz, jump: k.has("Space") && !me.sky, sprint: k.has("ShiftLeft"), crouch: k.has("KeyC"), deploy: false };
    moveActor(this.patch.col, me, inp, dt);
    if (me.podCrash) {
      me.podCrash = false;
      this.toast("Hard landing! Open the parachute with SPACE next time");
    }
    if (fl > 0.5 && !me.sky) me.yaw = approach(me.yaw, Math.atan2(-fx, -fz), dt * 18);
    // --- re-anchor the patch as we walk around the planet ---
    if (Math.hypot(me.pos.x, me.pos.z) > REANCHOR) this.reanchor();
    const Fn = this.patch.frame;
    Fn.toWorld(me.pos.x, me.pos.y, me.pos.z, this.meW);
    this.up.copy(this.meW).normalize();
    if (!me.sky) this.walked += this.meW.distanceTo(this.lastW);
    this.lastW.copy(this.meW);
    // --- visuals: the rig stands on the sphere ---
    me.syncVisual(dt);
    const root = me.rig.root;
    root.position.copy(this.meW);
    root.quaternion.copy(Fn.q).multiply(_q.setFromAxisAngle(_Y, me.yaw));
    this.updateCamera(dt);
    // --- streaming ---
    this.lodT -= dt;
    const alt = this.camera.position.length() - P.R;
    if (this.lodT <= 0) {
      this.lodT = 0.3;
      this.terrain.update(this.camera.position, this.meW);
      this.parts.update(this.meW, Math.min(2200, 900 + alt * 2));
      this.city?.update(this.camera.position, Math.min(2600, 1100 + alt * 2));
      this.trees.update(this.meW, Math.min(1600, 500 + alt * 2));
    }
    this.envFor(this.up, alt);
    this.updateUi();
    this.composer.render(dt);
  }

  reanchor() {
    const me = this.me;
    const old = this.patch.frame;
    const w = old.toWorld(me.pos.x, me.pos.y, me.pos.z, new THREE.Vector3());
    const vel = old.dirToWorld(me.vel.x, me.vel.y, me.vel.z, new THREE.Vector3());
    const head = old.dirToWorld(-Math.sin(me.yaw), 0, -Math.cos(me.yaw), new THREE.Vector3());
    this.patch = new Patch(this.P, w.clone().normalize());
    const F = this.patch.frame;
    F.toLocal(w, me.pos);
    F.dirToLocal(vel, me.vel);
    const hl = F.dirToLocal(head, new THREE.Vector3());
    me.yaw = Math.atan2(-hl.x, -hl.z);
  }

  updateCamera(dt: number) {
    const me = this.me;
    const P = this.P;
    const up = this.up;
    // camera heading is parallel-transported over the sphere (no spinning near the poles)
    this.camN.addScaledVector(up, -this.camN.dot(up)).normalize();
    const agl = me.pos.y - this.patch.col.terrain(me.pos.x, me.pos.z);
    let dist = 25;
    if (me.sky && !me.glide) dist = 30 + Math.min(agl, POD_ALT) * 0.75;
    else if (me.sky) dist = 60;
    dist *= this.zoom;
    this.camDist += (dist - this.camDist) * Math.min(1, dt * (me.sky && !me.glide ? 8 : 3));
    this.camTarget.copy(this.meW).addScaledVector(up, 1);
    const pitch = me.sky && !me.glide ? 0.95 : 1.1;
    const cam = this.camera;
    cam.position.copy(this.camTarget).addScaledVector(up, Math.sin(pitch) * this.camDist).addScaledVector(this.camN, -Math.cos(pitch) * this.camDist);
    cam.up.copy(up);
    cam.lookAt(this.camTarget);
    const alt = cam.position.length() - P.R;
    cam.near = Math.max(0.3, this.camDist * 0.15);
    cam.far = Math.max(8000, alt * 3 + P.R * 2);
    cam.updateProjectionMatrix();
  }

  /** sky, sun, fog and water follow the local "up" so it is golden hour wherever you stand */
  envFor(up: THREE.Vector3, alt: number) {
    const cam = this.camera.position;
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
    this.water.mat.uniforms.uSun.value.copy(sunW);
    (this.atmo.material as THREE.ShaderMaterial).uniforms.uFade.value = THREE.MathUtils.smoothstep(alt, 800, 4000);
    const fog = this.scene.fog as THREE.Fog;
    fog.near = 400 + alt * 2;
    fog.far = 2600 + alt * 6;
  }

  toastT = 0;
  toast(msg: string) {
    this.el("bs").textContent = msg;
    this.toastT = 4;
  }

  updateUi() {
    const me = this.me;
    const poi = this.P.poiAt(this.meW);
    this.el("place").textContent = poi ? poi.name : me.swim ? "Open sea" : "Wilderness";
    this.el("lap").textContent = `${(this.walked / 1000).toFixed(2)} km walked · ${((2 * Math.PI * this.P.R) / 1000).toFixed(1)} km around the planet`;
    const banner = this.el("banner");
    if (me.sky && !me.glide) {
      const agl = Math.max(0, Math.round(me.pos.y - this.patch.col.terrain(me.pos.x, me.pos.z)));
      banner.style.display = "block";
      this.el("bt").textContent = agl < 600 ? "Open the parachute!" : agl < CHUTE_MAX ? "Parachute ready" : "Re-entry";
      this.el("bs").textContent = `${agl.toLocaleString()} m · ${Math.round(-me.vel.y)} m/s${agl < CHUTE_MAX ? " · SPACE" : ""}`;
    } else if (this.toastT > 0) {
      this.toastT -= 0.016;
      banner.style.display = "block";
      this.el("bt").textContent = "Rarible Planet";
    } else banner.style.display = "none";
  }

  dispose() {
    this.disposed = true;
    LIVE.delete(this);
    cancelAnimationFrame(this.raf);
    for (const c of this.cleanup) c();
    this.ui?.remove();
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
  }
}

const _q = new THREE.Quaternion();
const _Y = new THREE.Vector3(0, 1, 0);
const _s = new THREE.Vector3();
const _o = new THREE.Vector3();
function approach(cur: number, want: number, max: number) {
  let d = want - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + Math.max(-max, Math.min(max, d));
}
