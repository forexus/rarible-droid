// Rariman 3D view: maze, actors, lighting, bloom, particles, lightning and cameras.
import * as THREE from "three";
import { EffectComposer } from "./vendor/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "./vendor/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "./vendor/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "./vendor/addons/postprocessing/OutputPass.js";
import { RoomEnvironment } from "./vendor/addons/environments/RoomEnvironment.js";
import { MAZE, W, H, T, tileAt, BOTS, TUNNEL_ROW, GATE } from "./engine.js";
import { floorTextures, wallTextures, capTexture, skyTexture, glowSprite, blobTexture, gateTexture } from "./textures.js";
import { makeDroid, makeBot, makeBonus, bitAssets, makeCore } from "./models.js";

export const THEMES = [
  { name: "VOLT GRID", edge: 0xf3ff45, fog: 0x050809, top: 0x03060a, horizon: 0x1a2a0c, key: 0xdfe8ff, storm: 0.05 },
  { name: "HALLOW NIGHT", edge: 0xff7a1a, fog: 0x0a0512, top: 0x05030b, horizon: 0x3b1546, key: 0xc9b8ff, storm: 0.3 },
  { name: "ULTRAVIOLET", edge: 0xc77dff, fog: 0x08050f, top: 0x04030a, horizon: 0x2b0e52, key: 0xe0d0ff, storm: 0.1 },
  { name: "GLACIER", edge: 0x7fe9ff, fog: 0x040a0e, top: 0x02060a, horizon: 0x0b3245, key: 0xd8f6ff, storm: 0.08 },
];

const WALL_H = 0.78;
const ROT = [Math.PI, -Math.PI / 2, 0, Math.PI / 2]; // yaw facing up/left/down/right (models face +z)
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const UPV = new THREE.Vector3(0, 1, 0);

export const wx = (x) => x - (W - 1) / 2;
export const wz = (y) => y - (H - 1) / 2;

function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// ---------------------------------------------------------------- particles
class Particles {
  constructor(scene, max = 2400) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.base = new Float32Array(max);
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aColor", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: glowSprite() }, scale: { value: 600 } },
      vertexShader: `attribute float aSize; attribute vec4 aColor; varying vec4 vColor; uniform float scale;
        void main(){ vColor=aColor; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=aSize*scale/max(0.1,-mv.z); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vColor; void main(){ vec4 t=texture2D(map,gl_PointCoord); gl_FragColor=vec4(vColor.rgb*t.rgb*1.6, vColor.a*t.a); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, color, size, life, grav = -4, drag = 1.5) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.col.set([color.r, color.g, color.b, 1], i * 4);
    this.size[i] = this.base[i] = size;
    this.life[i] = this.maxLife[i] = life;
    this.grav[i] = grav;
    this.drag[i] = drag;
  }
  burst(x, y, z, color, n, speed = 3, life = 0.8, size = 0.25, opt = {}) {
    const c = color instanceof THREE.Color ? color : new THREE.Color(color);
    for (let k = 0; k < n; k++) {
      const th = Math.random() * Math.PI * 2;
      const ph = opt.flat ? Math.PI / 2 + (Math.random() - 0.5) * 0.3 : Math.acos(1 - Math.random() * (opt.hemi ? 1 : 2));
      const sp = speed * (0.35 + Math.random() * 0.65);
      const cc = opt.mix ? c.clone().lerp(new THREE.Color(0xffffff), Math.random() * opt.mix) : c;
      this.emit(x, y, z, Math.sin(ph) * Math.cos(th) * sp, Math.cos(ph) * sp + (opt.up || 0), Math.sin(ph) * Math.sin(th) * sp, cc, size * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.6), opt.grav ?? -4, opt.drag ?? 1.6);
    }
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = i * 3;
      const f = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[k] *= f;
      this.vel[k + 1] = this.vel[k + 1] * f + this.grav[i] * dt;
      this.vel[k + 2] *= f;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.pos[k + 1] < 0.02) {
        this.pos[k + 1] = 0.02;
        this.vel[k + 1] *= -0.4;
      }
      const a = Math.max(0, this.life[i] / this.maxLife[i]);
      this.col[i * 4 + 3] = a;
      this.size[i] = this.base[i] * (0.4 + 0.6 * a);
      if (this.life[i] <= 0) this.size[i] = 0;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- lightning
class Lightning {
  constructor(scene) {
    this.scene = scene;
    this.bolts = [];
    this.mat = new THREE.MeshBasicMaterial({ color: 0xdfe9ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  }
  strike(color = 0xdfe9ff, near = false) {
    const ang = Math.random() * Math.PI * 2;
    const dist = near ? 15 + Math.random() * 6 : 26 + Math.random() * 18;
    const end = new THREE.Vector3(Math.cos(ang) * dist, near ? 0 : -1, Math.sin(ang) * dist);
    const start = end.clone().add(new THREE.Vector3((Math.random() - 0.5) * 8, 22 + Math.random() * 8, (Math.random() - 0.5) * 8));
    const group = new THREE.Group();
    const mat = this.mat.clone();
    mat.color.set(color);
    const build = (a, b, depth, radius) => {
      const pts = [a.clone()];
      const steps = 10;
      for (let i = 1; i < steps; i++) {
        const p = a.clone().lerp(b, i / steps);
        const j = (1 - Math.abs(i / steps - 0.5) * 1.2) * 1.6;
        p.x += (Math.random() - 0.5) * j;
        p.z += (Math.random() - 0.5) * j;
        p.y += (Math.random() - 0.5) * 0.6;
        pts.push(p);
      }
      pts.push(b.clone());
      const path = new THREE.CurvePath();
      for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
      group.add(new THREE.Mesh(new THREE.TubeGeometry(path, pts.length * 2, radius, 5, false), mat));
      if (depth < 2)
        for (let i = 3; i < pts.length - 2; i += 3)
          if (Math.random() < 0.55) {
            const off = pts[i].clone().add(new THREE.Vector3((Math.random() - 0.5) * 5, -3 - Math.random() * 4, (Math.random() - 0.5) * 5));
            build(pts[i], off, depth + 1, radius * 0.5);
          }
    };
    build(start, end, 0, near ? 0.09 : 0.14);
    this.scene.add(group);
    this.bolts.push({ group, mat, life: 0.42, flick: 0 });
    return { position: end, near };
  }
  update(dt) {
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      b.mat.opacity = Math.max(0, b.life / 0.42) * (Math.random() < 0.3 ? 0.35 : 1);
      if (b.life <= 0) {
        this.scene.remove(b.group);
        b.group.traverse((o) => o.geometry && o.geometry.dispose());
        b.mat.dispose();
        this.bolts.splice(i, 1);
      }
    }
  }
}

// ---------------------------------------------------------------- view
export class RarimanView {
  constructor(container, { onFallback, onLightning } = {}) {
    this.container = container;
    this.onLightning = onLightning || (() => {});
    this.fallback = false;
    this.effects = true;
    this.cameraMode = "arcade";
    this.themeIndex = 0;
    this.shake = 0;
    this.flash = 0;
    this.stormTimer = 4;
    this.time = 0;
    this.hero = { yaw: Math.PI, lastX: 0, lastZ: 0, dead: false, deadT: 0 };
    this.camYaw = Math.PI;
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: !!window.__rarimanCapture });
    } catch {
      this.fallback = true;
      onFallback?.("3D graphics are not available in this browser.");
      return;
    }
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(r.domElement);
    r.domElement.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      onFallback?.("The 3D view was interrupted. Reload the game to continue.");
    });

    const scene = (this.scene = new THREE.Scene());
    const pmrem = new THREE.PMREMGenerator(r);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.1;

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);
    this.camPos = new THREE.Vector3(0, 24, 18);
    this.camLook = new THREE.Vector3();

    // lights
    this.hemi = new THREE.HemisphereLight(0x8fa4c8, 0x0b0d08, 0.55);
    scene.add(this.hemi);
    this.ambient = new THREE.AmbientLight(0xffffff, 0.12);
    scene.add(this.ambient);
    const key = (this.key = new THREE.DirectionalLight(0xdfe8ff, 1.6));
    key.position.set(-10, 22, 8);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    sc.left = -16; sc.right = 16; sc.top = 16; sc.bottom = -16; sc.near = 1; sc.far = 60;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    scene.add(key);
    scene.add(key.target);
    this.flashLight = new THREE.DirectionalLight(0xdfe9ff, 0);
    this.flashLight.position.set(5, 30, -10);
    scene.add(this.flashLight);

    // sky
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(140, 48, 24), new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false }));
    scene.add(this.sky);
    scene.fog = new THREE.FogExp2(0x050809, 0.016);

    // post
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.3, 0.4, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.particles = new Particles(scene);
    this.lightning = new Lightning(scene);

    this.buildMaze();
    this.buildActors();
    this.setTheme(0);
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
  }

  // ---------- maze ----------
  buildMaze() {
    const scene = this.scene;
    const maze = (this.mazeGroup = new THREE.Group());
    scene.add(maze);

    // floor deck
    const fw = W + 10, fh = H + 10;
    const ft = floorTextures(0xf3ff45);
    this.floorMat = new THREE.MeshStandardMaterial({ map: ft.map, emissiveMap: ft.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.18, bumpMap: ft.bumpMap, bumpScale: 1.6, roughness: 0.42, metalness: 0.55 });
    for (const t of [ft.map, ft.emissiveMap, ft.bumpMap]) t.repeat.set(fw / 2, fh / 2);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, 0);
    floor.receiveShadow = true;
    maze.add(floor);
    // outer apron fading into darkness
    const apron = new THREE.Mesh(new THREE.RingGeometry(Math.max(fw, fh) * 0.62, 120, 64), new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.9 }));
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -0.01;
    maze.add(apron);

    // walls
    const walls = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (tileAt(x, y) === T.WALL) walls.push([x, y]);
    const wt = wallTextures(0xf3ff45);
    this.wallSide = new THREE.MeshStandardMaterial({ map: wt.map, bumpMap: wt.bumpMap, bumpScale: 1.2, roughness: 0.5, metalness: 0.75 });
    this.wallCap = new THREE.MeshPhysicalMaterial({ map: capTexture(0xf3ff45), roughness: 0.12, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 });
    const box = new THREE.BoxGeometry(1, WALL_H, 1);
    // scale side UVs so the hazard band sits at the bottom of every block
    const wallMesh = (this.wallMesh = new THREE.InstancedMesh(box, [this.wallSide, this.wallSide, this.wallCap, this.wallSide, this.wallSide, this.wallSide], walls.length));
    walls.forEach(([x, y], i) => {
      tmpM.makeTranslation(wx(x), WALL_H / 2, wz(y));
      wallMesh.setMatrixAt(i, tmpM);
    });
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    maze.add(wallMesh);

    // neon outlines along every wall edge that faces open floor
    const edges = [];
    const open = (x, y) => {
      const t = tileAt(x, y);
      return t === T.FLOOR || t === T.HOUSE || t === T.GATE;
    };
    for (const [x, y] of walls) {
      if (open(x, y - 1)) edges.push([wx(x), wz(y) - 0.5, 0]);
      if (open(x, y + 1)) edges.push([wx(x), wz(y) + 0.5, 0]);
      if (open(x - 1, y)) edges.push([wx(x) - 0.5, wz(y), 1]);
      if (open(x + 1, y)) edges.push([wx(x) + 0.5, wz(y), 1]);
    }
    const stripGeo = new THREE.BoxGeometry(1.04, 0.05, 0.05);
    this.edgeMat = new THREE.MeshBasicMaterial({ color: 0xf3ff45 });
    this.baseMat = new THREE.MeshBasicMaterial({ color: 0xf3ff45, transparent: true, opacity: 0.11 });
    const top = new THREE.InstancedMesh(stripGeo, this.edgeMat, edges.length);
    const base = new THREE.InstancedMesh(stripGeo, this.baseMat, edges.length);
    edges.forEach(([x, z, rot], i) => {
      tmpQ.setFromAxisAngle(UPV, rot ? Math.PI / 2 : 0);
      tmpM.compose(tmpV.set(x, WALL_H + 0.005, z), tmpQ, tmpS.set(1, 1, 1));
      top.setMatrixAt(i, tmpM);
      tmpM.compose(tmpV.set(x, 0.03, z), tmpQ, tmpS.set(1, 0.6, 0.6));
      base.setMatrixAt(i, tmpM);
    });
    maze.add(top, base);

    // light pools under the outline (soft floor glow)
    const glowGeo = new THREE.PlaneGeometry(1.2, 0.7);
    this.poolMat = new THREE.MeshBasicMaterial({ map: blobTexture(), color: 0xf3ff45, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false });
    const pools = new THREE.InstancedMesh(glowGeo, this.poolMat, edges.length);
    edges.forEach(([x, z, rot], i) => {
      tmpQ.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, rot ? Math.PI / 2 : 0));
      tmpM.compose(tmpV.set(x, 0.012, z), tmpQ, tmpS.set(1, 1, 1));
      pools.setMatrixAt(i, tmpM);
    });
    maze.add(pools);

    // bot house floor + energy gate
    const house = new THREE.Mesh(new THREE.PlaneGeometry(9, 2), new THREE.MeshStandardMaterial({ color: 0x14070c, emissive: 0x3a0a18, emissiveIntensity: 0.6, roughness: 0.6 }));
    house.rotation.x = -Math.PI / 2;
    house.position.set(wx(12), 0.006, wz(10.5));
    maze.add(house);
    const gt = gateTexture();
    this.gateMat = new THREE.MeshBasicMaterial({ color: 0xff5ad1, alphaMap: gt, transparent: true, opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const gate = new THREE.Mesh(new THREE.PlaneGeometry(1, WALL_H * 0.9), this.gateMat);
    gate.position.set(wx(GATE.x), WALL_H * 0.45, wz(GATE.y));
    maze.add(gate);
    this.gateTex = gt;

    // warp portals on both ends of the tunnel row
    this.portals = [];
    for (const side of [-1, 1]) {
      const g = new THREE.Group();
      const x = side < 0 ? wx(-0.5) : wx(W - 0.5);
      g.position.set(x, 0.5, wz(TUNNEL_ROW));
      g.rotation.y = Math.PI / 2;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 10, 48), new THREE.MeshBasicMaterial({ color: 0x7fe9ff }));
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(0.6, 48),
        new THREE.MeshBasicMaterial({ map: glowSprite(), color: 0x6fd0ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      g.add(ring, disc);
      maze.add(g);
      this.portals.push({ g, ring, disc });
    }

    // data bits
    const { geo, mat } = bitAssets();
    this.bitIndex = new Int16Array(W * H).fill(-1);
    const bits = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (MAZE[y][x] === ".") bits.push([x, y]);
    this.bitMesh = new THREE.InstancedMesh(geo, mat, bits.length);
    this.bitMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bitTiles = bits;
    bits.forEach(([x, y], i) => (this.bitIndex[y * W + x] = i));
    this.bitMesh.frustumCulled = false;
    maze.add(this.bitMesh);

    // volt cores
    this.cores = [];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (MAZE[y][x] === "o") {
          const c = makeCore();
          c.position.set(wx(x), 0.42, wz(y));
          const pl = new THREE.PointLight(0xf3ff45, 1.1, 2.4, 2);
          pl.position.y = 0.2;
          c.add(pl);
          c.userData.light = pl;
          c.userData.k = y * W + x;
          maze.add(c);
          this.cores.push(c);
        }
  }

  buildActors() {
    this.droid = makeDroid();
    this.scene.add(this.droid);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: blobTexture(), color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.015;
    this.scene.add(shadow);
    this.droidShadow = shadow;
    this.bots = BOTS.map((def) => {
      const b = makeBot(def);
      this.scene.add(b.root);
      b.yaw = 0;
      b.def = def;
      return b;
    });
    this.bonus = null;
    this.bonusId = null;
    this.rings = [];
  }

  // ---------- theme ----------
  setTheme(index) {
    const th = (this.theme = THEMES[((index % THEMES.length) + THEMES.length) % THEMES.length]);
    this.themeIndex = index;
    if (this.fallback) return;
    const ft = floorTextures(th.edge);
    for (const t of [ft.map, ft.emissiveMap, ft.bumpMap]) t.repeat.set((W + 10) / 2, (H + 10) / 2);
    this.floorMat.map = ft.map;
    this.floorMat.emissiveMap = ft.emissiveMap;
    this.floorMat.bumpMap = ft.bumpMap;
    this.floorMat.needsUpdate = true;
    const wt = wallTextures(th.edge);
    this.wallSide.map = wt.map;
    this.wallSide.bumpMap = wt.bumpMap;
    this.wallSide.needsUpdate = true;
    this.wallCap.map = capTexture(th.edge);
    this.wallCap.needsUpdate = true;
    this.edgeMat.color.set(th.edge);
    this.baseMat.color.set(th.edge);
    this.poolMat.color.set(th.edge);
    this.sky.material.map = skyTexture(th.top, th.horizon, index + 3);
    this.sky.material.needsUpdate = true;
    this.scene.fog.color.set(th.fog);
    this.key.color.set(th.key);
    this.hemi.color.set(th.key).multiplyScalar(0.6);
  }

  setEffects(on) {
    this.effects = on;
    if (this.fallback) return;
    this.renderer.shadowMap.enabled = on;
    this.key.castShadow = on;
    this.renderer.setPixelRatio(on ? Math.min(window.devicePixelRatio || 1, 2) : 1);
    for (const b of this.bots) b.light.visible = on;
    for (const c of this.cores) c.userData.light.visible = on;
    this.resize();
  }

  setCamera(mode) {
    this.cameraMode = mode;
  }

  resize() {
    if (this.fallback) return;
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w / 2, h / 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.particles.mat.uniforms.scale.value = h * this.renderer.getPixelRatio() * 0.5;
    this.aspect = w / h;
  }

  // ---------- helpers ----------
  dotsChanged(engine) {
    const m = this.bitMesh;
    this.bitTiles.forEach(([x, y], i) => {
      const on = engine.dots[y * W + x] === 1;
      tmpM.makeScale(on ? 1 : 0, on ? 1 : 0, on ? 1 : 0);
      m.setMatrixAt(i, tmpM);
    });
    m.instanceMatrix.needsUpdate = true;
  }

  toScreen(x, y, h = 0.6) {
    tmpV.set(wx(x), h, wz(y)).project(this.camera);
    const el = this.renderer.domElement;
    return { x: ((tmpV.x + 1) / 2) * el.clientWidth, y: ((1 - tmpV.y) / 2) * el.clientHeight, visible: tmpV.z < 1 };
  }

  ring(x, y, color, max = 3, life = 0.6, height = 0.05) {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1, 64),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(wx(x), height, wz(y));
    this.scene.add(mesh);
    this.rings.push({ mesh, life, max, total: life });
  }

  // ---------- events from the engine ----------
  handle(ev, engine) {
    if (this.fallback) return;
    const P = this.particles;
    switch (ev.type) {
      case "dot": {
        this.dotsChanged(engine);
        P.burst(wx(ev.x), 0.45, wz(ev.y), this.theme.edge, 5, 1.6, 0.35, 0.12, { grav: 0, mix: 0.6 });
        this.droid.userData.gulp = 1;
        break;
      }
      case "core":
        P.burst(wx(ev.x), 0.45, wz(ev.y), 0xf3ff45, 14, 2.4, 0.35, 0.16, { mix: 0.3, grav: -1 });
        this.ring(ev.x, ev.y, 0xf3ff45, 2.4, 0.35);
        this.flash = 0.12;
        this.flashColor = 0xf3ff45;
        break;
      case "botEaten":
        P.burst(wx(ev.x), 0.5, wz(ev.y), ev.color, 90, 7, 1.0, 0.32, { mix: 0.4, up: 1.5 });
        P.burst(wx(ev.x), 0.5, wz(ev.y), 0xffffff, 30, 10, 0.4, 0.2, { grav: 0 });
        this.ring(ev.x, ev.y, ev.color, 4, 0.55);
        this.shake = Math.max(this.shake, 0.32);
        break;
      case "death": {
        this.hero.dead = true;
        this.hero.deadT = 0;
        const x = wx(ev.x), z = wz(ev.y);
        P.burst(x, 0.5, z, 0xf3ff45, 160, 8, 1.4, 0.35, { mix: 0.6, up: 2 });
        P.burst(x, 0.5, z, 0xffffff, 60, 12, 0.5, 0.25, { grav: 0 });
        this.ring(ev.x, ev.y, 0xffffff, 7, 0.9);
        this.ring(ev.x, ev.y, 0xf3ff45, 4, 0.7);
        this.shake = 0.7;
        this.flash = 0.8;
        this.flashColor = 0xff2d55;
        if (this.effects && Math.random() < 0.7) this.strikeLightning(true);
        break;
      }
      case "bonusEat":
        P.burst(wx(ev.x), 0.6, wz(ev.y), 0xffffff, 80, 6, 1.0, 0.28, { mix: 0, up: 2 });
        this.ring(ev.x, ev.y, 0xffffff, 3.5, 0.6);
        break;
      case "vault":
        P.burst(wx(ev.x), 0.9, wz(ev.y), 0xffffff, 20, 3, 0.5, 0.18, { grav: -1 });
        break;
      case "hop":
        P.burst(this.droid.position.x, 0.1, this.droid.position.z, this.theme.edge, 26, 3.5, 0.5, 0.2, { flat: true, grav: 0 });
        this.ring(this.lastPlayer.x, this.lastPlayer.y, this.theme.edge, 1.6, 0.45, 0.03);
        break;
      case "warp":
        for (const p of this.portals) P.burst(p.g.position.x, 0.5, p.g.position.z, 0x7fe9ff, 40, 3, 0.6, 0.22, { grav: 0 });
        break;
      case "clear":
        this.celebrate = 2.6;
        break;
      case "level":
        this.setTheme(engine.level - 1);
        this.dotsChanged(engine);
        this.hero.dead = false;
        break;
      case "phase":
        if (ev.phase === "intro") {
          this.hero.dead = false;
          this.dotsChanged(engine);
        }
        break;
      case "fright":
        this.flash = Math.max(this.flash, 0.08);
        break;
      default:
        break;
    }
  }

  strikeLightning(near = false) {
    const th = this.theme;
    const color = th.name === "HALLOW NIGHT" ? 0xd9b8ff : 0xdfe9ff;
    const s = this.lightning.strike(color, near);
    this.stormFlash = 1;
    this.onLightning({ near: s.near, delay: near ? 0.05 : 0.4 + Math.random() * 0.9 });
  }

  // ---------- frame ----------
  update(engine, dt) {
    if (this.fallback) return;
    dt = Math.max(0, dt);
    this.time += dt;
    const t = this.time;
    const th = this.theme;

    // ambient pulses
    this.gateTex.offset.y = (this.gateTex.offset.y + dt * 0.8) % 1;
    for (const p of this.portals) {
      p.ring.rotation.z += dt * 2;
      p.disc.material.opacity = 0.4 + Math.sin(t * 5) * 0.15;
    }
    this.edgeMat.color.set(th.edge).multiplyScalar(0.72 + Math.sin(t * 2) * 0.04);

    // bits bob and spin
    const m = this.bitMesh;
    const spin = t * 2.2;
    this.bitTiles.forEach(([x, y], i) => {
      if (engine.dots[y * W + x] !== 1) return;
      const bob = Math.sin(t * 3 + x * 0.7 + y * 0.5) * 0.04;
      tmpQ.setFromAxisAngle(UPV, spin + x);
      tmpM.compose(tmpV.set(wx(x), 0.42 + bob, wz(y)), tmpQ, tmpS.set(1, 1.4, 1));
      m.setMatrixAt(i, tmpM);
    });
    m.instanceMatrix.needsUpdate = true;

    for (const c of this.cores) {
      const on = engine.dots[c.userData.k] === 2;
      // Keep the light in the scene at intensity 0. Hiding it would change the
      // light count and force every material to recompile, which freezes the run.
      c.userData.gem.visible = on;
      c.userData.halo.visible = on;
      for (const ring of c.userData.rings) ring.visible = on;
      c.userData.light.intensity = on ? 1.1 : 0;
      if (!on) continue;
      const pulse = 0.5 + 0.5 * Math.sin(t * 6);
      c.userData.gem.rotation.y += dt * 2;
      c.userData.gem.rotation.x += dt * 1.3;
      c.userData.rings[0].rotation.z += dt * 1.6;
      c.userData.rings[1].rotation.y += dt * 2.1;
      c.userData.halo.scale.setScalar(1.1 + pulse * 0.4);
      c.userData.mat.emissiveIntensity = 2 + pulse * 1.5;
      c.position.y = 0.42 + Math.sin(t * 2.4) * 0.05;
    }

    this.updateHero(engine, dt);
    this.updateBots(engine, dt);
    this.updateBonus(engine, dt);

    // rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      const k = 1 - r.life / r.total;
      r.mesh.scale.setScalar(0.2 + k * r.max);
      r.mesh.material.opacity = Math.max(0, 1 - k) * 0.9;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
      }
    }

    // level-clear fireworks
    if (this.celebrate > 0) {
      this.celebrate -= dt;
      if (Math.random() < dt * 9) {
        const x = (Math.random() - 0.5) * W, z = (Math.random() - 0.5) * H;
        const col = new THREE.Color().setHSL(Math.random(), 0.9, 0.6);
        this.particles.burst(x, 3 + Math.random() * 3, z, col, 60, 5, 1.2, 0.3, { grav: -3, mix: 0.3 });
      }
      this.edgeMat.color.setHSL((t * 1.5) % 1, 1, 0.6);
    }

    // storm
    this.stormTimer -= dt;
    if (this.stormTimer <= 0) {
      if (this.effects) this.strikeLightning(false);
      this.stormTimer = (3 + Math.random() * 7) / Math.max(0.05, th.storm * 6);
    }
    this.stormFlash = Math.max(0, (this.stormFlash || 0) - dt * 3.2);
    const flicker = this.stormFlash > 0 ? this.stormFlash * (Math.random() < 0.4 ? 0.3 : 1) : 0;
    this.flashLight.intensity = flicker * 4;
    this.sky.material.color.setScalar(1 + flicker * 1.4);
    this.lightning.update(dt);

    this.particles.update(dt);
    this.updateCamera(engine, dt);
    this.flash = Math.max(0, this.flash - dt * 1.6);
    this.bloom.strength = (this.effects ? 0.31 : 0.22) + this.flash * 0.2 + flicker * 0.1;
  }

  updateHero(engine, dt) {
    const d = this.droid;
    const p = engine.player;
    const pos = engine.pos(p);
    this.lastPlayer = pos;
    let x = wx(pos.x), z = wz(pos.y);
    // tunnel: shrink while crossing the edge
    const over = pos.x < 0 ? -pos.x : pos.x > W - 1 ? pos.x - (W - 1) : 0;
    const fade = Math.max(0, 1 - over * 2.2);
    const moving = p.moving && engine.phase === "play";
    const target = ROT[p.face];
    this.hero.yaw = lerpAngle(this.hero.yaw, target, Math.min(1, dt * 14));
    const body = d.userData.body;
    const hopK = p.hop > 0 ? 1 - p.hop / 0.62 : 0;
    const hopY = p.hop > 0 ? Math.sin(Math.PI * hopK) * 1.15 : 0;
    const hover = 0.5 + Math.sin(this.time * 4) * 0.05;
    d.position.set(x, hover + hopY, z);
    d.rotation.y = this.hero.yaw;
    body.rotation.x = moving ? 0.22 : 0.05;
    body.rotation.z = p.hop > 0 ? hopK * Math.PI * 2 : 0;
    const gulp = (d.userData.gulp = Math.max(0, (d.userData.gulp || 0) - dt * 7));
    d.userData.intake.scale.setScalar(1 + gulp * 0.6);
    d.userData.eye.scale.set(1, 1, 1 + Math.sin(this.time * 7) * 0.08);
    d.userData.ring.scale.setScalar(1 + Math.sin(this.time * 9) * 0.08);
    d.userData.thrust.scale.set(1, 0.85 + Math.random() * 0.3 + (p.hop > 0 ? 0.8 : 0), 1);
    const fright = engine.frightTime > 0;
    d.userData.light.intensity = (fright ? 9 : 6) * fade;
    d.userData.eyeMat.color.set(fright ? 0xffffff : 0xf3ff45);
    if (this.hero.dead) {
      this.hero.deadT += dt;
      const k = Math.min(1, this.hero.deadT / 0.5);
      d.scale.setScalar(Math.max(0.001, (1 - k) * fade));
      d.rotation.y += this.hero.deadT * 20;
      if (Math.random() < 0.5 && k < 1) this.particles.burst(x, 0.5, z, 0xf3ff45, 3, 2, 0.6, 0.15);
    } else {
      d.scale.setScalar(Math.max(0.001, fade));
    }
    d.visible = engine.phase !== "ready" || this.attract;
    this.droidShadow.position.set(x, 0.015, z);
    this.droidShadow.scale.setScalar((1 - hopY * 0.35) * fade * (this.hero.dead ? 0 : 1));
    this.droidShadow.visible = d.visible;
    // thruster trail
    if (moving && Math.random() < (this.effects ? 0.9 : 0.35)) {
      this.particles.emit(x + (Math.random() - 0.5) * 0.1, 0.12 + hopY, z + (Math.random() - 0.5) * 0.1, (Math.random() - 0.5) * 0.4, -0.3, (Math.random() - 0.5) * 0.4, this.theme.edgeColor || new THREE.Color(this.theme.edge), 0.16, 0.45, 0, 2);
    }
    this.heroPos = { x, z, face: p.face };
  }

  updateBots(engine, dt) {
    const t = this.time;
    const frightLeft = engine.frightTime;
    engine.bots.forEach((b, i) => {
      const v = this.bots[i];
      const r = v.root;
      let px = b.px, py = b.py;
      const over = px < 0 ? -px : px > W - 1 ? px - (W - 1) : 0;
      const fade = Math.max(0, 1 - over * 2.2);
      const bob = Math.sin(t * 3.2 + i * 1.7) * 0.06 + (b.state === "house" ? Math.sin(b.bob * 2) * 0.12 : 0);
      r.position.set(wx(px), 0.52 + bob, wz(py));
      v.yaw = lerpAngle(v.yaw, ROT[b.d], Math.min(1, dt * 10));
      r.rotation.y = v.yaw;
      r.scale.setScalar(Math.max(0.001, fade));
      r.visible = engine.phase !== "ready" || this.attract;
      const eaten = b.state === "eaten" || b.state === "entering";
      const fright = b.fright && !eaten;
      v.body.children.forEach((c) => {
        if (!v.eyes.some((e) => e.group === c)) c.visible = !eaten;
      });
      v.skirt.visible = !eaten;
      v.light.visible = this.effects && !eaten;
      // material state
      const h = v.mats.hull;
      if (fright) {
        const flashOn = b.flash && Math.floor(t * 8) % 2 === 0;
        const glitch = Math.random() < 0.08;
        h.emissive.set(flashOn ? 0xffffff : 0x2b3a55);
        h.emissiveIntensity = flashOn ? 1.6 : glitch ? 2.2 : 0.7;
        h.color.set(0x3a4250);
        v.mats.glow.color.set(flashOn ? 0xffffff : 0x5a6a88);
        v.skirt.material.color.set(0x5a6a88);
        v.light.color.set(flashOn ? 0xffffff : 0x6f84ff);
        r.position.x += (Math.random() - 0.5) * 0.03;
        for (const e of v.eyes) {
          e.white.color.set(0xff4d6a);
          e.pupil.visible = false;
          e.ball.scale.set(1.1, 0.45, 0.7);
        }
      } else {
        h.emissive.copy(v.color);
        h.emissiveIntensity = 1.1 + Math.sin(t * 4 + i) * 0.15;
        h.color.set(0xffffff);
        v.mats.glow.color.copy(v.color);
        v.skirt.material.color.copy(v.color);
        v.light.color.copy(v.color);
        for (const e of v.eyes) {
          e.white.color.set(0xffffff);
          e.pupil.visible = true;
          e.ball.scale.set(1, 1.25, 0.7);
        }
      }
      // pupils look along travel
      for (const e of v.eyes) {
        e.pupil.position.x = 0;
        e.pupil.position.y = b.d === 0 ? 0.03 : b.d === 2 ? -0.03 : 0;
      }
      if (eaten) {
        r.position.y = 0.6;
        if (Math.random() < 0.6) this.particles.emit(r.position.x, 0.6, r.position.z, 0, 0.2, 0, v.color, 0.18, 0.4, 0, 1);
      }
      // per-bot animation
      const P = v.parts;
      if (P.spikes) P.spikes.rotation.y += dt * (fright ? 1 : 3);
      if (P.top) {
        const pump = Math.abs(Math.sin(t * 5 + i)) * 0.06;
        P.top.position.y = 0.17 + pump;
        P.bottom.position.y = -0.17 - pump;
        P.core.scale.setScalar(1 + pump * 2);
      }
      if (P.hands) for (const hnd of P.hands) hnd.mesh.rotation.y = hnd.side * (0.4 + Math.sin(t * (fright ? 22 : 9) + i) * 0.5);
      if (P.wingTilt) v.body.rotation.z = Math.sin(t * 2 + i) * 0.15;
    });
    this.frightLeft = frightLeft;
  }

  updateBonus(engine, dt) {
    const b = engine.bonus;
    if (b && this.bonusId !== b.id + b.x) {
      if (this.bonus) this.scene.remove(this.bonus);
      this.bonus = makeBonus(b);
      this.bonus.position.set(wx(b.x), 0.65, wz(b.y));
      this.scene.add(this.bonus);
      this.bonusId = b.id + b.x;
      this.particles.burst(wx(b.x), 0.6, wz(b.y), 0xffffff, 40, 3, 0.8, 0.22, { grav: 0 });
    }
    if (!b && this.bonus) {
      this.scene.remove(this.bonus);
      this.bonus = null;
      this.bonusId = null;
    }
    if (this.bonus) {
      const u = this.bonus.userData;
      u.card.rotation.y += dt * 2.2;
      u.card.position.y = Math.sin(this.time * 2.5) * 0.08;
      u.pad.scale.setScalar(1 + Math.sin(this.time * 6) * 0.08);
      this.bonus.visible = b.time > 2 || Math.floor(this.time * 8) % 2 === 0;
    }
  }

  updateCamera(engine, dt) {
    const cam = this.camera;
    const hp = this.heroPos || { x: 0, z: 0, face: 3 };
    const aspect = this.aspect || 1;
    const desiredPos = tmpV;
    const look = new THREE.Vector3();
    const attract = this.attract || engine.phase === "ready";
    if (this.cameraMode === "chase" && !attract) {
      const yaw = lerpAngle(this.camYaw, ROT[hp.face], Math.min(1, dt * 4.5));
      this.camYaw = yaw;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      desiredPos.set(hp.x - fx * 3.6, 3.1, hp.z - fz * 3.6);
      look.set(hp.x + fx * 2.4, 0.3, hp.z + fz * 2.4);
      cam.fov = 62;
    } else if (this.cameraMode === "top" && !attract) {
      const portrait = aspect < 0.9;
      const fit = Math.max((W + 1) / aspect, H + 1);
      const height = portrait ? Math.min(fit, 24) * 1.25 : fit * 1.3;
      const follow = portrait ? 0.85 : 0.15;
      desiredPos.set(hp.x * follow, height, hp.z * follow + height * 0.14);
      look.set(hp.x * follow, 0, hp.z * follow);
      cam.fov = 42;
    } else if (attract) {
      // menu: the whole grid, slowly orbiting
      const span = Math.max((W + 2) / Math.max(aspect, 0.45), (H + 2) * 1.05);
      const dist = aspect < 0.9 ? span * 0.8 : span * 0.95;
      const orbit = Math.sin(this.time * 0.15) * 0.3;
      const ox = aspect < 0.9 ? 0 : -4;
      desiredPos.set(ox + Math.sin(orbit) * dist * 0.62, dist * 0.82, Math.cos(orbit) * dist * 0.62 + 2);
      look.set(ox, 0, aspect < 0.9 ? -7 : 0);
      cam.fov = 42;
    } else {
      // arcade: three-quarter chase from above, framed around the droid
      const portrait = aspect < 0.9;
      const dist = portrait ? 16.5 : 15.5;
      const follow = portrait ? 0.95 : 0.7;
      const lim = (v, m) => Math.max(-m, Math.min(m, v));
      const cx = lim(hp.x * follow, portrait ? W / 2 - 3 : W / 2 - 7), cz = lim(hp.z * follow, H / 2 - 5);
      desiredPos.set(cx, dist * 0.9, cz + dist * 0.6);
      look.set(cx, 0, cz - 0.4);
      cam.fov = portrait ? 50 : 44;
    }
    const k = Math.min(1, dt * (this.cameraMode === "chase" ? 6 : 3.2));
    this.camPos.lerp(desiredPos, k);
    this.camLook.lerp(look, k);
    cam.position.copy(this.camPos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 1.8);
      const s = this.shake * this.shake;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
    }
    cam.lookAt(this.camLook);
    cam.updateProjectionMatrix();
    // keep the shadow camera on the action
    this.key.target.position.set(this.camLook.x, 0, this.camLook.z);
    this.key.position.set(this.camLook.x - 10, 22, this.camLook.z + 8);
  }

  snapCamera(engine) {
    this.updateCamera(engine, 10);
  }

  render() {
    if (this.fallback) return;
    if (this.effects) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
