// The Abyss 3D view: arena, posed convicts, weapons, ball, crowd junk, particles, lightning, explosions,
// gas, weather, broadcast camera with cinematics, and a post-processing stack (bloom, aberration, glitch, grade).
import * as THREE from "three";
import { EffectComposer } from "./vendor/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "./vendor/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "./vendor/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "./vendor/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "./vendor/addons/postprocessing/OutputPass.js";
import { RoomEnvironment } from "./vendor/addons/environments/RoomEnvironment.js";
import { makeConvict, makeWeapon, makePickup, makeBall, makeJunk, makeArena, FL, FW } from "./models.js";
import { glowSprite, smokeSprite, reticleTexture, crackTexture, drawBoard, hex } from "./textures.js";
import { ARENAS, WEAPONS } from "./data.js";

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (k) => k * k * (3 - 2 * k);

class Particles {
  constructor(scene, max, additive = true) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.base = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aColor", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: additive ? glowSprite() : smokeSprite() }, scale: { value: 600 } },
      vertexShader: `attribute float aSize; attribute vec4 aColor; varying vec4 vColor; uniform float scale;
        void main(){ vColor=aColor; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=aSize*scale/max(0.1,-mv.z); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: additive
        ? `uniform sampler2D map; varying vec4 vColor; void main(){ vec4 t=texture2D(map,gl_PointCoord); gl_FragColor=vec4(vColor.rgb*t.rgb*1.7, vColor.a*t.a); }`
        : `uniform sampler2D map; varying vec4 vColor; void main(){ vec4 t=texture2D(map,gl_PointCoord); gl_FragColor=vec4(vColor.rgb, vColor.a*t.a); }`,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 5 : 4;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, c, size, life, grav = -9, drag = 0, grow = 0, alpha = 1) {
    const i = this.cursor;
    this.cursor = (i + 1) % this.max;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.col[i * 4] = c.r;
    this.col[i * 4 + 1] = c.g;
    this.col[i * 4 + 2] = c.b;
    this.col[i * 4 + 3] = alpha;
    this.size[i] = this.base[i] = size;
    this.life[i] = this.maxLife[i] = life;
    this.grav[i] = grav;
    this.drag[i] = drag;
    this.grow[i] = grow;
  }
  burst(x, y, z, color, n, speed = 5, life = 0.7, size = 0.25, o = {}) {
    const c0 = new THREE.Color(color);
    const white = new THREE.Color(0xffffff);
    for (let k = 0; k < n; k++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(1 - Math.random() * (o.hemi ? 1 : 2));
      const sp = speed * (0.25 + Math.random() * 0.75);
      const c = o.mix ? c0.clone().lerp(white, Math.random() * o.mix) : c0;
      this.emit(x, y, z, Math.sin(ph) * Math.cos(th) * sp + (o.vx || 0), Math.cos(ph) * sp + (o.up || 0), Math.sin(ph) * Math.sin(th) * sp + (o.vz || 0), c, size * (0.5 + Math.random()), life * (0.5 + Math.random() * 0.7), o.grav ?? -9, o.drag || 0, o.grow || 0, o.alpha ?? 1);
    }
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = i * 3;
      const d = 1 - this.drag[i] * dt;
      this.vel[k] *= d;
      this.vel[k + 1] = this.vel[k + 1] * d + this.grav[i] * dt;
      this.vel[k + 2] *= d;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.pos[k + 1] < 0.04) {
        this.pos[k + 1] = 0.04;
        this.vel[k + 1] *= -0.25;
        this.vel[k] *= 0.6;
        this.vel[k + 2] *= 0.6;
      }
      const a = Math.max(0, this.life[i] / this.maxLife[i]);
      if (this.col[i * 4 + 3] > 0) this.col[i * 4 + 3] = Math.min(this.col[i * 4 + 3], a * 1.2);
      this.size[i] = this.life[i] > 0 ? this.base[i] * (this.grow[i] ? 1 + (1 - a) * this.grow[i] : 0.35 + 0.65 * a) : 0;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = g.attributes.aColor.needsUpdate = g.attributes.aSize.needsUpdate = true;
  }
}

const FX_SHADER = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAberr: { value: 0.0015 }, uGlitch: { value: 0 }, uSat: { value: 1 }, uRed: { value: 0 }, uVig: { value: 0.9 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform float uAberr; uniform float uGlitch; uniform float uSat; uniform float uRed; uniform float uVig; varying vec2 vUv;
    float h(float n){ return fract(sin(n)*43758.5453); }
    void main(){
      vec2 uv=vUv;
      float band=floor(uv.y*28.0+floor(uTime*24.0)*3.0);
      float g=step(1.0-uGlitch*0.55, h(band))*uGlitch;
      uv.x+=(h(band+1.7)-0.5)*0.08*g;
      vec2 d=uv-0.5; float r=dot(d,d);
      float ab=uAberr+g*0.012+uGlitch*0.004;
      vec3 c; c.r=texture2D(tDiffuse,uv+d*ab*4.0).r; c.g=texture2D(tDiffuse,uv).g; c.b=texture2D(tDiffuse,uv-d*ab*4.0).b;
      float l=dot(c,vec3(0.299,0.587,0.114));
      vec3 grey=vec3(l);
      float redKeep=smoothstep(0.15,0.4,c.r-max(c.g,c.b));
      c=mix(mix(grey,c,uSat), c, redKeep*(1.0-uSat));
      c=mix(c, c*vec3(1.25,0.55,0.55)+vec3(0.12,0.,0.), uRed*clamp(r*3.0,0.15,1.0));
      c*=1.0-0.03*sin(vUv.y*900.0+uTime*30.0)*(0.4+uGlitch);
      c*=mix(1.0, smoothstep(0.85,0.18,r), uVig*0.55);
      gl_FragColor=vec4(c,1.0);
    }`,
};

function skullTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#ff2f3a";
  g.shadowColor = "#ff2f3a";
  g.shadowBlur = 16;
  g.beginPath();
  g.ellipse(64, 54, 36, 34, 0, 0, 7);
  g.fill();
  g.fillRect(44, 76, 40, 22);
  g.globalCompositeOperation = "destination-out";
  g.beginPath();
  g.ellipse(50, 56, 11, 12, 0, 0, 7);
  g.ellipse(78, 56, 11, 12, 0, 0, 7);
  g.fill();
  g.beginPath();
  g.moveTo(64, 66);
  g.lineTo(58, 78);
  g.lineTo(70, 78);
  g.fill();
  for (let x = 48; x < 82; x += 8) g.fillRect(x, 86, 3, 12);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class AbyssView {
  constructor(container, { onFallback } = {}) {
    this.container = container;
    this.effects = true;
    this.time = 0;
    this.shake = 0;
    this.glitch = 0;
    this.red = 0;
    this.sat = 1;
    this.cine = null;
    this.attract = false;
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: !!window.__abyssCapture });
    } catch {
      this.fallback = true;
      onFallback?.("3D graphics are not available in this browser.");
      return;
    }
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(r.domElement);
    r.domElement.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      onFallback?.("The 3D view was interrupted. Reload the game to continue.");
    });
    const scene = (this.scene = new THREE.Scene());
    const pm = new THREE.PMREMGenerator(r);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.22;
    scene.fog = new THREE.Fog(0x07080b, 55, 150);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 500);
    this.camPos = new THREE.Vector3(0, 18, 30);
    this.camLook = new THREE.Vector3(0, 0, 0);
    this.camera.position.copy(this.camPos);
    this.hemi = new THREE.HemisphereLight(0xb8c8ff, 0x141010, 0.5);
    scene.add(this.hemi);
    const key = (this.key = new THREE.DirectionalLight(0xf0f4ff, 2.2));
    key.position.set(-8, 30, 12);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -36, right: 36, top: 24, bottom: -24, near: 1, far: 80 });
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.03;
    scene.add(key);
    scene.add(key.target);
    this.accents = [];
    for (const [x, z] of [[-18, -10], [18, 10], [-18, 10], [18, -10]]) {
      const l = new THREE.PointLight(0xffffff, 30, 28, 1.6);
      l.position.set(x, 7, z);
      scene.add(l);
      this.accents.push(l);
    }
    this.flashLight = new THREE.PointLight(0xffaa55, 0, 22, 1.6);
    scene.add(this.flashLight);
    this.particles = new Particles(scene, 4000, true);
    this.smoke = new Particles(scene, 1600, false);
    this.bolts = [];
    this.beams = [];
    this.rings = [];
    this.holos = [];
    this.decals = [];
    this.skull = skullTexture();
    // composer
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.55, 0.45, 0.82);
    this.composer.addPass(this.bloom);
    this.fx = new ShaderPass(FX_SHADER);
    this.composer.addPass(this.fx);
    this.composer.addPass(new OutputPass());
    this.resize();
    window.addEventListener("resize", () => this.resize());
    new ResizeObserver(() => this.resize()).observe(container);
  }

  setEffects(on) {
    this.effects = on;
    if (!this.renderer) return;
    this.renderer.shadowMap.enabled = on;
    this.renderer.setPixelRatio(on ? Math.min(window.devicePixelRatio || 1, 1.75) : 1);
    this.resize();
  }
  resize() {
    if (!this.renderer) return;
    const w = this.container.clientWidth || 800;
    const h = this.container.clientHeight || 500;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.portrait = w / h < 0.85;
  }

  // ------------------------------------------------------------ scene setup
  load(match, teams) {
    if (this.fallback) return;
    this.match = match;
    if (this.arena) {
      this.scene.remove(this.arena);
      this.arena.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
    }
    for (const a of this.actors?.values() || []) this.scene.remove(a.root);
    for (const m of [...(this.dyn || [])]) this.scene.remove(m);
    this.dyn = [];
    const th = ARENAS[match.arena] || ARENAS.abyss;
    this.theme = th;
    const [tl, tr] = [match.teams[0].def, match.teams[1].def];
    this.arena = makeArena(th, tl, tr);
    this.arena.traverse((o) => {
      if (o.isMesh) o.castShadow = false; // the key light is overhead: only athletes need to cast
    });
    this.scene.add(this.arena);
    this.U = this.arena.userData;
    this.scene.fog.color.set(th.fog);
    this.scene.fog.near = th.weather === "smog" ? 35 : 55;
    this.scene.fog.far = th.weather === "smog" ? 110 : 150;
    this.accents.forEach((l, i) => l.color.set(i % 2 ? th.neon2 : th.neon));
    this.actors = new Map();
    this.ball = makeBall();
    this.add(this.ball);
    this.trail = [];
    for (let i = 0; i < 14; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: 0xf3ff45, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.add(s);
      this.trail.push(s);
    }
    this.trailPos = [];
    // markers
    this.marker = new THREE.Group();
    const chev = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.4, 4), new THREE.MeshBasicMaterial({ color: 0xf3ff45 }));
    chev.rotation.x = Math.PI;
    this.marker.add(chev);
    const mring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.78, 32), new THREE.MeshBasicMaterial({ color: 0xf3ff45, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    mring.rotation.x = -Math.PI / 2;
    this.markerRing = mring;
    this.add(this.marker, mring);
    this.chargeRing = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.0, 40, 1, 0, 0.01), new THREE.MeshBasicMaterial({ color: 0xff2f6d, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }));
    this.chargeRing.rotation.x = -Math.PI / 2;
    this.add(this.chargeRing);
    // pools
    this.projMeshes = [];
    this.junk = new Map();
    this.pickMeshes = new Map();
    this.throwMeshes = new Map();
    this.mineMeshes = new Map();
    this.cloudMeshes = new Map();
    this.hpBars = new Map();
    // weather
    this.weather = null;
    if (th.weather === "rain" || th.weather === "snow") {
      const n = th.weather === "rain" ? 2200 : 1400;
      const pos = new Float32Array(n * 6);
      for (let i = 0; i < n; i++) {
        const x = (Math.random() - 0.5) * 90;
        const y = Math.random() * 30;
        const z = (Math.random() - 0.5) * 70;
        pos.set([x, y, z, x + 0.05, y + (th.weather === "rain" ? 0.7 : 0.08), z], i * 6);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.LineBasicMaterial({ color: th.weather === "rain" ? 0x9fb8d8 : 0xffffff, transparent: true, opacity: th.weather === "rain" ? 0.35 : 0.8 });
      this.weather = new THREE.LineSegments(geo, mat);
      this.weather.frustumCulled = false;
      this.weather.userData = { kind: th.weather, n };
      this.add(this.weather);
    }
    this.cine = null;
    this.shake = this.glitch = this.red = 0;
    this.sat = 1;
    this.lastHype = 0;
    this.boardState = "";
    this.snap();
  }
  add(...o) {
    for (const x of o) {
      this.scene.add(x);
      this.dyn.push(x);
    }
  }
  actorFor(p) {
    let a = this.actors.get(p);
    if (!a) {
      a = makeConvict(this.match.teams[p.team].def, p.rec);
      a.p = p;
      a.phase = Math.random() * 6;
      a.weaponId = null;
      a.weaponMesh = null;
      a.fade = 1;
      const cloned = new Map(); // one private copy of each material, so hit flashes stay per athlete
      a.root.traverse((o) => {
        if (!o.isMesh || !o.material?.isMeshStandardMaterial) return;
        if (!cloned.has(o.material)) cloned.set(o.material, o.material.clone());
        o.material = cloned.get(o.material);
      });
      a.root.traverse((o) => {
        if (!o.isMesh) return;
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        o.castShadow = o.geometry.boundingSphere.radius > 0.13;
      });
      a.flashMats = [];
      a.root.traverse((o) => {
        if (o.isMesh && o.material?.isMeshStandardMaterial && !o.material.emissiveIntensity) a.flashMats.push(o.material);
      });
      this.scene.add(a.root);
      this.actors.set(p, a);
    }
    return a;
  }

  // ------------------------------------------------------------ frame
  update(dt) {
    if (this.fallback || !this.match) return;
    const m = this.match;
    this.time += dt;
    const t = this.time;
    // actors: new subs appear, replaced bodies are carried off
    const live = new Set(m.players);
    for (const [p, a] of this.actors) {
      if (!live.has(p)) {
        a.fade -= dt * 0.8;
        a.root.position.y -= dt * 0.6;
        if (a.fade <= 0) {
          this.scene.remove(a.root);
          this.actors.delete(p);
        }
      }
    }
    for (const p of m.players) this.pose(p, this.actorFor(p), dt);
    this.updateBall(dt);
    this.updateObjects(dt);
    this.updateArena(dt);
    this.particles.update(dt);
    this.smoke.update(dt);
    this.updateFx(dt);
    this.updateCamera(dt);
  }

  pose(p, a, dt) {
    const R = a.rig;
    const m = this.match;
    const t = this.time;
    a.root.position.set(p.x, p.y, p.z);
    a.root.rotation.set(0, p.face, 0);
    a.body.position.set(0, 0, 0);
    a.body.rotation.set(0, 0, 0);
    R.hips.position.set(0, 0.98, 0);
    R.hips.rotation.set(0, 0, 0);
    R.torso.rotation.set(0, 0, 0);
    R.neck.rotation.set(0, 0, 0);
    R.head.rotation.set(0, 0, 0);
    for (const arm of R.arms) {
      arm.shoulder.rotation.set(0, 0, arm.s * 0.12);
      arm.elbow.rotation.set(-0.25, 0, 0);
    }
    for (const leg of R.legs) {
      leg.hip.rotation.set(0, 0, 0);
      leg.knee.rotation.set(0, 0, 0);
    }
    const [L, Rr] = R.arms; // left (s=-1), right (s=1)
    const [LL, RL] = R.legs;
    const speed = Math.hypot(p.vx, p.vz);
    const injured = p.hp < p.maxHp * 0.8;
    const st = p.state;
    a.ring.visible = st !== "dead";
    // run cycle
    const runCycle = () => {
      const k = clamp(speed / 7, 0, 1.4);
      a.phase += dt * (3 + speed * 1.25);
      const s = Math.sin(a.phase);
      const c = Math.cos(a.phase);
      const limp = injured ? 0.5 : 1;
      LL.hip.rotation.x = -s * 0.85 * k;
      RL.hip.rotation.x = s * 0.85 * k * limp;
      LL.knee.rotation.x = Math.max(0, c) * 1.2 * k;
      RL.knee.rotation.x = Math.max(0, -c) * 1.2 * k * limp;
      L.shoulder.rotation.x = s * 0.8 * k;
      Rr.shoulder.rotation.x = -s * 0.8 * k;
      L.elbow.rotation.x = -0.6 - 0.5 * k;
      Rr.elbow.rotation.x = -0.6 - 0.5 * k;
      R.torso.rotation.x = 0.12 * k + (p.sprint ? 0.18 : 0);
      R.hips.position.y = 0.98 - Math.abs(c) * 0.06 * k;
      if (injured) {
        R.torso.rotation.z = Math.sin(a.phase) * 0.12;
        R.hips.position.y -= Math.max(0, s) * 0.05;
      }
      if (k < 0.1) {
        // idle: breathing, guard up when an enemy is close
        const br = Math.sin(t * 2 + a.phase) * 0.03;
        R.torso.rotation.x = 0.05 + br;
        L.shoulder.rotation.x = -0.6;
        Rr.shoulder.rotation.x = -0.5;
        L.elbow.rotation.x = -1.7;
        Rr.elbow.rotation.x = -1.8;
        LL.hip.rotation.x = -0.15;
        RL.hip.rotation.x = 0.15;
        LL.knee.rotation.x = 0.2;
        RL.knee.rotation.x = 0.2;
        R.hips.position.y = 0.95;
        if (injured) R.torso.rotation.x = 0.35;
      }
    };
    if (st === "ok" || st === "cele") {
      runCycle();
      if (m.ball.holder === p) {
        Rr.shoulder.rotation.x = -0.9;
        Rr.elbow.rotation.x = -0.9;
        Rr.shoulder.rotation.z = 0.25;
      }
      if (p.charge >= 0) {
        const c = p.charge;
        R.torso.rotation.x = -0.25 * c;
        R.torso.rotation.y = 0.5 * c;
        Rr.shoulder.rotation.x = 0.2 + c * 1.2;
        Rr.shoulder.rotation.z = 0.6;
        Rr.elbow.rotation.x = -1.2;
        L.shoulder.rotation.x = -1.2;
        a.root.position.x += Math.sin(t * 60) * 0.02 * c;
      }
      if (p.y > 0.05) {
        LL.hip.rotation.x = -0.9;
        RL.hip.rotation.x = -0.3;
        LL.knee.rotation.x = 1.6;
        RL.knee.rotation.x = 1.0;
        if (m.ball.holder === p) {
          Rr.shoulder.rotation.x = -2.8;
          L.shoulder.rotation.x = -2.6;
        }
      }
      if (st === "cele") {
        const k = Math.sin(t * 9 + a.phase);
        L.shoulder.rotation.z = -2.6 - k * 0.2;
        Rr.shoulder.rotation.z = 2.6 + k * 0.2;
        L.elbow.rotation.x = Rr.elbow.rotation.x = -0.4;
        R.head.rotation.x = -0.4;
      }
    } else if (st === "act") this.poseAct(p, a, R);
    else if (st === "stun") {
      const w = Math.sin(t * 7 + a.phase);
      R.torso.rotation.z = w * 0.25;
      R.torso.rotation.x = 0.25;
      R.head.rotation.z = -w * 0.3;
      L.shoulder.rotation.x = Rr.shoulder.rotation.x = -2.2;
      L.elbow.rotation.x = Rr.elbow.rotation.x = -2.0;
      LL.knee.rotation.x = RL.knee.rotation.x = 0.4;
      R.hips.position.y = 0.88;
      if (Math.random() < dt * 8) this.particles.emit(p.x + (Math.random() - 0.5) * 0.4, 2.1, p.z + (Math.random() - 0.5) * 0.4, 0, 0.6, 0, new THREE.Color(0xfff27a), 0.18, 0.4, 0);
    } else if (st === "vomit") {
      R.torso.rotation.x = 1.0;
      R.neck.rotation.x = 0.3;
      L.shoulder.rotation.x = Rr.shoulder.rotation.x = -0.9;
      LL.knee.rotation.x = RL.knee.rotation.x = 0.5;
      LL.hip.rotation.x = RL.hip.rotation.x = -0.4;
      R.hips.position.y = 0.86;
      const [fx, fz] = [Math.sin(p.face), Math.cos(p.face)];
      if (p.t > 0.25 && p.t < 1.2) {
        for (let k = 0; k < 3; k++) this.smoke.emit(p.x + fx * 0.6, 1.3, p.z + fz * 0.6, fx * 2 + (Math.random() - 0.5), -0.5, fz * 2 + (Math.random() - 0.5), new THREE.Color(0x9fb82a).offsetHSL(0, 0, (Math.random() - 0.5) * 0.2), 0.35, 0.7, -12, 0, 0.5, 0.9);
      }
    } else if (st === "down" || st === "ko" || st === "dead" || st === "held") {
      if (st === "held") this.poseHeld(p, a, R);
      else {
        const up = st === "down" && p.t < 0.45 ? 1 - p.t / 0.45 : 0; // getting up
        const flat = 1 - ease(up);
        a.body.rotation.x = (st === "dead" ? Math.PI / 2 : -Math.PI / 2) * flat;
        a.body.position.y = 0.18 * flat;
        a.body.position.z = st === "dead" ? 0 : 0;
        L.shoulder.rotation.z = -1.2 * flat;
        Rr.shoulder.rotation.z = 1.0 * flat;
        LL.hip.rotation.z = -0.2 * flat;
        RL.hip.rotation.z = 0.25 * flat;
        RL.knee.rotation.x = 0.6 * flat;
        if (st === "down") R.head.rotation.y = Math.sin(t * 3) * 0.4 * flat;
        if (st === "ko" || st === "dead") R.head.rotation.y = 0.6;
      }
    }
    // hit flash
    const fl = p.hitFlash > 0 ? p.hitFlash / 0.25 : 0;
    for (const mt of a.flashMats) {
      mt.emissive.setRGB(fl * 1.4, fl * 0.15, fl * 0.1);
      mt.emissiveIntensity = fl > 0 ? 1 : 0;
    }
    if (st === "dead") {
      for (const mt of a.flashMats) {
        mt.emissive.set(0x220000);
        mt.emissiveIntensity = 0.6;
      }
    }
    // weapon in hand
    const wid = p.weapon?.id || null;
    if (wid !== a.weaponId) {
      if (a.weaponMesh) a.weaponSlot.remove(a.weaponMesh);
      a.weaponMesh = wid ? makeWeapon(wid) : null;
      if (a.weaponMesh) {
        a.weaponMesh.rotation.x = wid === "shield" ? 0 : -Math.PI / 2;
        a.weaponSlot.add(a.weaponMesh);
      }
      a.weaponId = wid;
    }
    if (a.weaponMesh?.userData.saw) a.weaponMesh.userData.saw.position.y = -0.42 + Math.sin(t * 80) * 0.01;
    // health bar
    this.hpBar(p, a);
  }

  poseAct(p, a, R) {
    const act = p.act;
    const k = clamp(act.t / act.dur, 0, 1);
    const h = act.hit / act.dur;
    const pre = clamp(k / Math.max(0.01, h), 0, 1); // wind-up 0..1
    const post = clamp((k - h) / Math.max(0.01, 1 - h), 0, 1); // recovery 0..1
    const strike = k < h ? ease(pre) : 1 - ease(post);
    const [L, Rr] = R.arms;
    const [LL, RL] = R.legs;
    L.shoulder.rotation.x = -0.6;
    L.elbow.rotation.x = -1.6;
    Rr.shoulder.rotation.x = -0.5;
    Rr.elbow.rotation.x = -1.7;
    LL.hip.rotation.x = -0.25;
    RL.hip.rotation.x = 0.25;
    LL.knee.rotation.x = RL.knee.rotation.x = 0.25;
    R.hips.position.y = 0.94;
    const id = act.id;
    if (act.kind === "pass") {
      R.torso.rotation.y = -0.5 * (1 - k);
      Rr.shoulder.rotation.x = id === "slamshot" ? -2.9 + k * 2.2 : -0.4 - 1.6 * Math.sin(k * Math.PI);
      Rr.elbow.rotation.x = -0.2;
      if (id === "shot") {
        R.torso.rotation.x = 0.3;
        RL.hip.rotation.x = -1.2 * Math.sin(k * Math.PI);
      }
      return;
    }
    if (act.kind === "weapon") {
      const w = WEAPONS[id];
      if (w.kind === "gun" || w.kind === "rail") {
        Rr.shoulder.rotation.x = -1.55;
        Rr.elbow.rotation.x = 0;
        L.shoulder.rotation.x = -1.4;
        L.shoulder.rotation.z = 0.5;
        R.torso.rotation.y = 0.15;
        R.torso.rotation.x = -0.08 * (1 - k);
        return;
      }
      if (w.kind === "bomb" || w.kind === "gas") {
        Rr.shoulder.rotation.x = -3 + k * 3.2;
        R.torso.rotation.x = -0.2 + k * 0.4;
        return;
      }
      if (w.kind === "mine") {
        R.hips.position.y = 0.6;
        R.torso.rotation.x = 0.9;
        Rr.shoulder.rotation.x = -0.8;
        LL.knee.rotation.x = RL.knee.rotation.x = 1.3;
        LL.hip.rotation.x = RL.hip.rotation.x = -1;
        return;
      }
      if (w.saw) {
        Rr.shoulder.rotation.x = L.shoulder.rotation.x = -1.3 + Math.sin(this.time * 40) * 0.05;
        L.shoulder.rotation.z = 0.5;
        R.torso.rotation.x = 0.25;
        R.torso.rotation.y = Math.sin(this.time * 14) * 0.15;
        return;
      }
      if (w.id === "shield") {
        R.torso.rotation.x = 0.2 + strike * 0.3;
        Rr.shoulder.rotation.x = -1.3 - strike * 0.3;
        Rr.elbow.rotation.x = -0.6;
        a.body.position.z = strike * 0.4;
        return;
      }
      // overhead / horizontal swing
      const over = w.id === "hammer" || w.id === "pipe";
      if (over) {
        Rr.shoulder.rotation.x = k < h ? -3.0 * ease(pre) : -3.0 + 2.6 * ease(post * 1.4 > 1 ? 1 : post * 1.4);
        Rr.elbow.rotation.x = -0.3;
        R.torso.rotation.x = k < h ? -0.25 * pre : 0.45 * (1 - post);
      } else {
        Rr.shoulder.rotation.x = -1.4;
        Rr.shoulder.rotation.z = k < h ? 1.3 * pre : 1.3 - 2.4 * ease(Math.min(1, post * 2));
        R.torso.rotation.y = k < h ? 0.6 * pre : 0.6 - 1.2 * Math.min(1, post * 2);
        Rr.elbow.rotation.x = -0.4;
      }
      return;
    }
    switch (id) {
      case "jab":
      case "cross": {
        const arm = id === "jab" ? L : Rr;
        arm.shoulder.rotation.x = -0.6 - 0.95 * strike;
        arm.elbow.rotation.x = -1.6 + 1.55 * strike;
        R.torso.rotation.y = (id === "jab" ? 0.35 : -0.45) * strike;
        a.body.position.z = 0.12 * strike;
        break;
      }
      case "uppercut":
        Rr.shoulder.rotation.x = k < h ? 0.4 * pre : 0.4 - 3.0 * ease(Math.min(1, post * 2));
        Rr.elbow.rotation.x = -1.4;
        R.hips.position.y = k < h ? 0.94 - 0.2 * pre : 0.74 + 0.3 * Math.min(1, post * 2);
        R.torso.rotation.x = k < h ? 0.3 * pre : 0.3 - 0.5 * Math.min(1, post * 2);
        break;
      case "haymaker":
        Rr.shoulder.rotation.x = -1.4;
        Rr.shoulder.rotation.z = k < h ? 1.6 * pre : 1.6 - 2.6 * ease(Math.min(1, post * 2.5));
        Rr.elbow.rotation.x = -0.5;
        R.torso.rotation.y = k < h ? 0.9 * pre : 0.9 - 1.8 * Math.min(1, post * 2.5);
        break;
      case "tackle":
      case "charge":
      case "clothesline": {
        const dive = id === "tackle" ? clamp(k / h, 0, 1) : 0;
        if (id === "tackle") {
          const down = k > h ? Math.min(1, (k - h) / 0.25) : 0;
          const rise = k > 0.75 ? (k - 0.75) / 0.25 : 0;
          a.body.rotation.x = (dive * 1.1 + down * 0.4) * (1 - rise);
          a.body.position.y = 0.3 * dive * (1 - rise);
          L.shoulder.rotation.x = Rr.shoulder.rotation.x = -2.6 * (1 - rise);
          LL.hip.rotation.x = RL.hip.rotation.x = 0.4 * (1 - rise);
        } else if (id === "charge") {
          R.torso.rotation.x = 0.55;
          R.torso.rotation.y = -0.6;
          L.shoulder.rotation.x = -0.3;
          L.shoulder.rotation.z = -0.4;
          Rr.shoulder.rotation.x = 0.4;
        } else {
          Rr.shoulder.rotation.z = 1.55;
          Rr.shoulder.rotation.x = -0.2;
          Rr.elbow.rotation.x = 0;
          R.torso.rotation.y = -0.3 * strike;
        }
        break;
      }
      case "slide":
        a.body.rotation.x = -0.9 * (k < 0.8 ? 1 : 1 - (k - 0.8) / 0.2);
        a.body.position.y = 0.25;
        RL.hip.rotation.x = -1.4;
        RL.knee.rotation.x = 0.1;
        LL.hip.rotation.x = -0.4;
        LL.knee.rotation.x = 1.6;
        L.shoulder.rotation.x = 0.6;
        Rr.shoulder.rotation.z = 1.0;
        if (this.effects && Math.random() < 0.6) this.smoke.emit(p.x, 0.2, p.z, (Math.random() - 0.5), 0.5, (Math.random() - 0.5), new THREE.Color(0x6a6e74), 0.6, 0.6, 0, 1, 1.2, 0.5);
        break;
      case "headbutt":
        R.torso.rotation.x = k < h ? -0.3 * pre : 0.55 * (1 - post);
        R.neck.rotation.x = k < h ? -0.3 * pre : 0.4 * (1 - post);
        L.shoulder.rotation.x = Rr.shoulder.rotation.x = -1.4;
        L.elbow.rotation.x = Rr.elbow.rotation.x = -0.5;
        a.body.position.z = 0.25 * strike;
        break;
      case "crotch":
      case "knee": {
        if (id === "crotch") {
          RL.hip.rotation.x = -1.6 * strike;
          RL.knee.rotation.x = 1.6 * (1 - strike) * pre;
        } else {
          RL.hip.rotation.x = -1.7 * strike;
          RL.knee.rotation.x = 2.0 * strike;
          L.shoulder.rotation.x = Rr.shoulder.rotation.x = -1.5;
        }
        R.torso.rotation.x = -0.15 * strike;
        break;
      }
      case "stomp":
        RL.hip.rotation.x = k < h ? -1.5 * pre : -1.5 * (1 - ease(Math.min(1, post * 3)));
        RL.knee.rotation.x = k < h ? 1.6 * pre : 0.2;
        R.torso.rotation.x = 0.3;
        break;
      case "elbowdrop": {
        const air = Math.sin(clamp(k / h, 0, 1) * Math.PI * 0.5);
        a.body.position.y = k < h ? air * 1.4 : Math.max(0, 1.4 - (k - h) * 30) * 0;
        a.body.rotation.x = k < h ? 0.5 * pre : 1.4;
        Rr.shoulder.rotation.x = -1.8;
        Rr.elbow.rotation.x = -2.4;
        break;
      }
      case "dropkick":
        a.body.rotation.x = -1.3 * strike;
        a.body.position.y = 0.4 * strike;
        LL.hip.rotation.x = RL.hip.rotation.x = -1.3;
        LL.knee.rotation.x = RL.knee.rotation.x = 0.1;
        L.shoulder.rotation.z = -1.4;
        Rr.shoulder.rotation.z = 1.4;
        break;
      case "flyknee":
        RL.hip.rotation.x = -1.8;
        RL.knee.rotation.x = 2.2;
        LL.hip.rotation.x = 0.4;
        LL.knee.rotation.x = 0.9;
        L.shoulder.rotation.x = Rr.shoulder.rotation.x = -2.4 * strike;
        break;
      case "backfist":
        R.torso.rotation.y = -k * Math.PI * 2;
        a.body.rotation.y = -k * Math.PI * 2 * 0.0;
        Rr.shoulder.rotation.z = 1.5;
        Rr.shoulder.rotation.x = -0.3;
        Rr.elbow.rotation.x = -0.1;
        break;
      case "shove":
        L.shoulder.rotation.x = Rr.shoulder.rotation.x = -1.5;
        L.elbow.rotation.x = Rr.elbow.rotation.x = -1.4 + 1.3 * strike;
        R.torso.rotation.x = 0.3 * strike;
        break;
      case "suplex":
      case "piledriver":
      case "cageslam": {
        L.shoulder.rotation.x = Rr.shoulder.rotation.x = k < h ? -1.4 - 1.5 * pre : -2.9 + 1.6 * post;
        L.elbow.rotation.x = Rr.elbow.rotation.x = -0.6;
        if (id === "suplex") {
          a.body.rotation.x = k < h ? -1.4 * ease(pre) : -1.4 * (1 - post);
          a.body.position.y = k < h ? 0.2 * pre : 0.2;
        }
        if (id === "piledriver") {
          R.hips.position.y = k > h ? 0.55 : 0.94;
          LL.knee.rotation.x = RL.knee.rotation.x = k > h ? 1.5 : 0.25;
        }
        if (id === "cageslam") R.torso.rotation.x = k < h ? 0.3 * pre : 0.6;
        break;
      }
      default:
        break;
    }
  }
  /** Grabbed: carried, flipped and slammed by the grabber's move. */
  poseHeld(p, a, R) {
    const g = p.grabbedBy;
    if (!g?.act) return;
    const act = g.act;
    const k = clamp(act.t / act.hit, 0, 1);
    const [fx, fz] = [Math.sin(g.face), Math.cos(g.face)];
    const [L, Rr] = R.arms;
    L.shoulder.rotation.z = -1.0;
    Rr.shoulder.rotation.z = 1.0;
    R.legs[0].hip.rotation.x = Math.sin(this.time * 18) * 0.5;
    R.legs[1].hip.rotation.x = -Math.sin(this.time * 18) * 0.5;
    if (act.id === "suplex") {
      // lifted and thrown back over the grabber's head
      const ang = ease(k) * Math.PI;
      const rr = 0.85;
      a.root.position.set(g.x + fx * Math.cos(ang) * rr, 0.6 + Math.sin(ang) * 1.6, g.z + fz * Math.cos(ang) * rr);
      a.body.rotation.x = -ang;
    } else if (act.id === "piledriver") {
      const up = clamp(k / 0.55, 0, 1);
      const drop = clamp((k - 0.75) / 0.25, 0, 1);
      a.root.position.set(g.x + fx * 0.55, 1.9 * ease(up) - 1.5 * drop * drop + 0.1, g.z + fz * 0.55);
      a.body.rotation.x = Math.PI * ease(up);
      a.body.position.y = -1.8 * ease(up);
    } else {
      // cage slam: hoisted and rammed forward
      a.root.position.set(g.x + fx * (0.7 + k * 0.9), 0.4 + Math.sin(k * Math.PI) * 1.2, g.z + fz * (0.7 + k * 0.9));
      a.body.rotation.x = -1.2 * k;
    }
  }

  hpBar(p, a) {
    let b = this.hpBars.get(p);
    if (!b) {
      const g = new THREE.Group();
      const bg = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.11), new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: 0.75, depthTest: false }));
      const fill = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.07), new THREE.MeshBasicMaterial({ color: 0x2bd67b, depthTest: false }));
      fill.position.z = 0.001;
      fill.geometry.translate(0.43, 0, 0);
      fill.position.x = -0.43;
      g.add(bg, fill);
      g.renderOrder = 10;
      bg.renderOrder = fill.renderOrder = 10;
      this.add(g);
      b = { g, fill, seen: 0 };
      this.hpBars.set(p, b);
    }
    const m = this.match;
    if (p.hitFlash > 0) b.seen = 2.2;
    b.seen -= 1 / 60;
    const show = (p === m.ctrl || b.seen > 0 || p.hp < p.maxHp * 0.35) && p.state !== "dead" && p.state !== "ko" && !this.attract && m.players.includes(p);
    b.g.visible = show;
    if (!show) return;
    const f = clamp(p.hp / p.maxHp, 0, 1);
    b.fill.scale.x = Math.max(0.001, f);
    b.fill.material.color.set(f > 0.8 ? 0x2bd67b : f > 0.4 ? 0xf3c13a : 0xff3b3b);
    b.g.position.set(a.root.position.x, a.root.position.y + 2.45, a.root.position.z);
    b.g.quaternion.copy(this.camera.quaternion);
  }

  updateBall(dt) {
    const b = this.match.ball;
    const vis = b.kind !== "hidden";
    this.ball.visible = vis;
    if (!vis) {
      for (const s of this.trail) s.material.opacity = 0;
      return;
    }
    this.ball.position.set(b.x, b.y, b.z);
    const core = this.ball.userData.core;
    core.rotation.x += dt * (b.holder ? 2 : Math.hypot(b.vx, b.vz) * 1.5);
    core.rotation.y += dt * 3;
    const team = b.holder ? this.match.teams[b.holder.team].def : null;
    const col = b.kind === "shot" ? (b.zone === "eye" ? 0xff2f3a : b.zone === "ring" ? 0xff9a2a : 0xffffff) : team ? team.glow : 0xf3ff45;
    this.ball.userData.halo.material.color.set(col);
    this.ball.userData.light.color.set(col);
    this.ball.userData.light.intensity = b.kind === "shot" ? 9 : 4;
    this.ball.userData.halo.scale.setScalar(b.kind === "shot" ? 2.4 : 1.5 + Math.sin(this.time * 6) * 0.1);
    this.trailPos.unshift([b.x, b.y, b.z]);
    if (this.trailPos.length > this.trail.length) this.trailPos.length = this.trail.length;
    const flying = (b.kind === "shot" || b.kind === "pass") && !b.holder;
    this.trail.forEach((s, i) => {
      const q = this.trailPos[i];
      if (!q) return;
      s.position.set(q[0], q[1], q[2]);
      s.material.color.set(col);
      s.material.opacity = flying ? (1 - i / this.trail.length) * (b.kind === "shot" ? 0.7 : 0.35) : Math.max(0, s.material.opacity - dt * 3);
      s.scale.setScalar((b.kind === "shot" ? 1.1 : 0.7) * (1 - i / this.trail.length * 0.7));
    });
    if (b.kind === "shot" && this.effects && Math.random() < 0.8) this.particles.emit(b.x, b.y, b.z, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, new THREE.Color(col), 0.3, 0.35, 0);
  }

  updateObjects(dt) {
    const m = this.match;
    // bullets
    while (this.projMeshes.length < m.projectiles.length) {
      const s = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.7, 2, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      s.geometry.rotateX(Math.PI / 2);
      this.add(s);
      this.projMeshes.push(s);
    }
    this.projMeshes.forEach((s, i) => {
      const q = m.projectiles[i];
      s.visible = !!q;
      if (!q) return;
      s.position.set(q.x, q.y, q.z);
      s.rotation.y = Math.atan2(q.vx, q.vz);
      s.material.color.set(q.w.color);
      s.scale.set(q.w.id === "nailgun" ? 0.6 : 1, q.w.id === "nailgun" ? 0.6 : 1, q.w.id === "scatter" ? 0.5 : 1);
    });
    // thrown bombs / gas canisters
    this.sync(this.throwMeshes, m.throwables, (t) => {
      const w = makeWeapon(t.kind === "bomb" ? "frag" : "gas");
      return w;
    }, (mesh, t) => {
      mesh.position.set(t.x, t.y, t.z);
      mesh.rotation.x += dt * 9;
      mesh.rotation.z += dt * 6;
      if (t.kind === "bomb" && Math.random() < 0.5) this.particles.emit(t.x, t.y + 0.15, t.z, 0, 0.5, 0, new THREE.Color(0xff8a2a), 0.25, 0.25, 0);
    });
    // mines
    this.sync(this.mineMeshes, m.mines, () => makeWeapon("emp"), (mesh, mi) => {
      mesh.position.set(mi.x, 0.06, mi.z);
      mesh.scale.setScalar(mi.arm > 0 ? 0.8 : 1 + Math.sin(this.time * 10) * 0.08);
    });
    // gas clouds
    this.sync(this.cloudMeshes, m.clouds, (c) => {
      const g = new THREE.Group();
      for (let i = 0; i < 9; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeSprite(), color: 0x8dff3a, transparent: true, opacity: 0.42, depthWrite: false }));
        s.userData.o = [Math.random() * 6.28, Math.random() * c.r * 0.8, 0.6 + Math.random() * 1.2];
        g.add(s);
      }
      return g;
    }, (g, c) => {
      g.position.set(c.x, 0, c.z);
      const life = clamp(c.life / c.max, 0, 1);
      g.children.forEach((s, i) => {
        const [a0, rr, y] = s.userData.o;
        const a = a0 + this.time * 0.3 * (i % 2 ? 1 : -1);
        s.position.set(Math.cos(a) * rr, y, Math.sin(a) * rr);
        s.scale.setScalar(c.r * 1.3 * (0.8 + Math.sin(this.time + i) * 0.1));
        s.material.opacity = 0.4 * Math.min(1, life * 3);
      });
    });
    // pickups (chute drops)
    this.sync(this.pickMeshes, m.pickups, (w) => makePickup(w.id, WEAPONS[w.id].color), (g, w) => {
      g.position.set(w.x, w.drop > 0 ? w.drop * 14 : 0, w.z);
      g.userData.w.rotation.y += dt * 2;
      g.userData.w.position.y = 0.9 + Math.sin(this.time * 3 + w.x) * 0.1;
      g.userData.beacon.material.opacity = 0.06 + Math.sin(this.time * 5) * 0.03;
      g.visible = w.life > 4 || Math.sin(this.time * 18) > 0;
    });
    // inmate junk with landing reticles
    this.sync(this.junk, m.crowd, (o) => {
      const g = new THREE.Group();
      const j = o.kind === "weapon" ? makeWeapon(["pipe", "shiv", "chain", "baton"][Math.floor(Math.random() * 4)]) : makeJunk(o.kind);
      g.add(j);
      const ret = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), new THREE.MeshBasicMaterial({ map: reticleTexture(), transparent: true, depthWrite: false, opacity: 0.9 }));
      ret.rotation.x = -Math.PI / 2;
      this.add(ret);
      g.userData = { j, ret, start: o.start || [o.fx, o.fy, o.fz] };
      return g;
    }, (g, o) => {
      const k = clamp(o.t / o.T, 0, 1);
      const [sx, sy, sz] = g.userData.start;
      const x = lerp(sx, o.tx, k);
      const z = lerp(sz, o.tz, k);
      const y = lerp(sy, 0.25, k) + Math.sin(k * Math.PI) * (o.peak - Math.max(sy, 0.25)) * 0.9;
      g.userData.j.position.set(x, y, z);
      g.userData.j.rotation.set(this.time * o.spin, this.time * o.spin * 0.7, 0);
      const ret = g.userData.ret;
      ret.position.set(o.tx, 0.05, o.tz);
      ret.scale.setScalar(1.4 - k * 0.8);
      ret.rotation.z = this.time * 3;
      ret.material.opacity = 0.35 + k * 0.6;
      if (o.kind === "tire" && Math.random() < 0.7) this.particles.emit(x, y, z, 0, 1, 0, new THREE.Color(0xff6a1a), 0.45, 0.4, 2);
    }, (g) => this.scene.remove(g.userData.ret));
    // electric bolts
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.scene.remove(b.line);
        b.line.geometry.dispose();
        this.bolts.splice(i, 1);
        continue;
      }
      this.jag(b);
      b.line.material.opacity = Math.min(1, b.life / b.max * 1.6);
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      b.mesh.material.opacity = Math.max(0, b.life / b.max);
      b.mesh.scale.x = b.mesh.scale.z = 1 + (1 - b.life / b.max) * 2;
      if (b.life <= 0) {
        this.scene.remove(b.mesh);
        this.beams.splice(i, 1);
      }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      const k = 1 - r.life / r.max;
      r.mesh.scale.setScalar(0.2 + k * r.size);
      r.mesh.material.opacity = (1 - k) * r.alpha;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        this.rings.splice(i, 1);
      }
    }
    for (let i = this.holos.length - 1; i >= 0; i--) {
      const h = this.holos[i];
      h.life -= dt;
      h.sprite.position.y += dt * 0.6;
      h.sprite.material.opacity = Math.min(1, h.life) * (0.75 + Math.sin(this.time * 30) * 0.25);
      if (h.life <= 0) {
        this.scene.remove(h.sprite);
        this.holos.splice(i, 1);
      }
    }
    for (const d of this.decals) {
      d.life -= dt;
      d.mesh.material.opacity = Math.min(0.85, d.life / 6);
      d.mesh.visible = d.life > 0;
    }
  }
  /** keep a Map of engine objects -> meshes in step with the engine's list. */
  sync(map, list, make, upd, remove) {
    const set = new Set(list);
    for (const [o, mesh] of map) {
      if (!set.has(o)) {
        this.scene.remove(mesh);
        remove?.(mesh);
        map.delete(o);
      }
    }
    for (const o of list) {
      let mesh = map.get(o);
      if (!mesh) {
        mesh = make(o);
        this.add(mesh);
        map.set(o, mesh);
      }
      upd(mesh, o);
    }
  }

  updateArena(dt) {
    const U = this.U;
    const m = this.match;
    const t = this.time;
    const cu = U.crowd.uniforms;
    cu.uTime.value = t;
    cu.uHype.value = lerp(cu.uHype.value, clamp(m.hype, 0, 1.2), dt * 2);
    cu.uRiot.value = lerp(cu.uRiot.value, m.riot > 0 ? 0.6 : 0, dt * 3);
    // the crowd starts a wave now and then when bored
    if (t - (this.lastWave || 0) > 28 && m.hype < 0.45 && Math.random() < dt * 0.1) {
      this.lastWave = t;
      cu.uWave.value = t;
    }
    // goal maws pulse
    for (const g of U.goals) {
      const pulse = 1 + Math.sin(t * 4) * 0.25;
      g.eyeMat.emissiveIntensity = 2.2 * pulse + (g.flash || 0) * 8;
      g.frameMat.emissiveIntensity = 1.4 + (g.flash || 0) * 6;
      g.iris.scale.setScalar(0.8 + Math.sin(t * 2.3) * 0.25 + (g.flash || 0));
      g.light.intensity = 12 + (g.flash || 0) * 60;
      g.flash = Math.max(0, (g.flash || 0) - dt * 1.2);
    }
    // searchlights follow the ball (and sweep the crowd in a riot)
    const b = m.ball;
    U.towers.forEach((tw, i) => {
      const tx = m.riot > 0 ? Math.sin(t * 1.5 + i) * 30 : b.x + Math.sin(t * 0.7 + i * 2) * 3;
      const tz = m.riot > 0 ? (i < 2 ? -FW - 6 : FW + 6) : b.z + Math.cos(t * 0.6 + i) * 3;
      tw.head.lookAt(tx, m.riot > 0 ? 6 : 0, tz);
      tw.cone.material.color.set(m.riot > 0 && Math.sin(t * 8) > 0 ? 0xff3030 : 0xe8f2ff);
    });
    // floodlight flicker
    U.floods.forEach((f, i) => {
      const fl = Math.sin(t * 13 + i * 7) > 0.995 || (m.riot > 0 && Math.random() < 0.05);
      f.material.color.setScalar(fl ? 0.2 : 1);
    });
    // key light dims in riots
    this.key.intensity = lerp(this.key.intensity, m.riot > 0 ? 1.2 : 2.2, dt * 2);
    // jumbotron
    const T = m.teams;
    const clock = m.sudden ? "SUDDEN" : `${Math.floor(m.clock / 60)}:${String(Math.floor(m.clock % 60)).padStart(2, "0")}`;
    const mid = m.riot > 0 ? "RIOT!" : m.sudden ? "DEATH" : `Q${m.quarter}`;
    const state = `${m.goals[0]}|${m.goals[1]}|${clock}|${mid}`;
    if (state !== U.board.last) {
      U.board.last = state;
      drawBoard(U.board.ctx, { a: T[0].def.short, b: T[1].def.short, c0: hex(T[0].def.glow), c1: hex(T[1].def.glow), g0: m.goals[0], g1: m.goals[1], clock, mid, alert: m.riot > 0 || m.sudden });
      U.board.tex.needsUpdate = true;
    }
    // weather + steam
    if (this.weather) {
      const p = this.weather.geometry.attributes.position;
      const a = p.array;
      const rain = this.weather.userData.kind === "rain";
      const v = rain ? 26 * dt : 2 * dt;
      for (let i = 0; i < a.length; i += 6) {
        a[i + 1] -= v;
        a[i + 4] -= v;
        if (!rain) {
          const s = Math.sin(t + i) * dt * 0.6;
          a[i] += s;
          a[i + 3] += s;
        }
        if (a[i + 1] < 0) {
          a[i + 1] += 30;
          a[i + 4] += 30;
          if (rain && this.effects && Math.random() < 0.02) this.particles.emit(a[i], 0.05, a[i + 2], 0, 1, 0, new THREE.Color(0x9fb8d8), 0.12, 0.2, -6);
        }
      }
      p.needsUpdate = true;
    }
    if (this.effects) {
      for (const v of U.vents) {
        if (Math.random() < dt * (this.theme.weather === "steam" ? 9 : 4)) this.smoke.emit(v.x + (Math.random() - 0.5), 0.2, v.z, (Math.random() - 0.5) * 0.3, 1.6 + Math.random(), (Math.random() - 0.5) * 0.3, new THREE.Color(0x8a9098), 1.2, 3.5, 0.3, 0.2, 2.5, 0.22);
      }
      if (this.theme.weather === "smog" && Math.random() < dt * 3) this.smoke.emit((Math.random() - 0.5) * 70, 6 + Math.random() * 6, (Math.random() - 0.5) * 50, 0.4, 0, 0, new THREE.Color(0xa0603a), 6, 6, 0, 0, 1, 0.08);
    }
    // marker on the controlled player, shot charge ring
    const c = m.ctrl;
    const show = c && !this.attract && m.human != null && m.players.includes(c) && c.state !== "dead";
    this.marker.visible = this.markerRing.visible = !!show;
    if (show) {
      const a = this.actors.get(c);
      const y = (a?.root.position.y || 0) + 2.75 + Math.sin(t * 5) * 0.08;
      this.marker.position.set(c.x, y, c.z);
      this.marker.rotation.y = t * 3;
      this.markerRing.position.set(c.x, 0.04, c.z);
      this.markerRing.scale.setScalar(1 + Math.sin(t * 6) * 0.06);
    }
    this.chargeRing.visible = !!show && c.charge >= 0;
    if (this.chargeRing.visible) {
      const k = c.charge;
      this.chargeRing.geometry.dispose();
      this.chargeRing.geometry = new THREE.RingGeometry(0.85, 1.02, 40, 1, Math.PI / 2, Math.max(0.01, k * Math.PI * 2));
      this.chargeRing.position.set(c.x, 0.06, c.z);
      this.chargeRing.material.color.set(k < 0.34 ? 0xffffff : k < 0.78 ? 0xff9a2a : 0xff2f3a);
    }
  }

  // ------------------------------------------------------------ effects
  bolt(a, b, color = 0x8fe9ff, life = 0.35, segs = 12, amp = 0.5) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array((segs + 1) * 3), 3));
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    line.frustumCulled = false;
    this.scene.add(line);
    const bo = { line, a: a.clone(), b: b.clone(), segs, amp, life, max: life };
    this.jag(bo);
    this.bolts.push(bo);
    this.particles.burst(b.x, b.y, b.z, color, 6, 3, 0.3, 0.3, { mix: 0.6, grav: 0 });
  }
  jag(bo) {
    const p = bo.line.geometry.attributes.position.array;
    for (let i = 0; i <= bo.segs; i++) {
      const k = i / bo.segs;
      const off = i === 0 || i === bo.segs ? 0 : bo.amp * Math.sin(k * Math.PI);
      p[i * 3] = lerp(bo.a.x, bo.b.x, k) + (Math.random() - 0.5) * off;
      p[i * 3 + 1] = lerp(bo.a.y, bo.b.y, k) + (Math.random() - 0.5) * off;
      p[i * 3 + 2] = lerp(bo.a.z, bo.b.z, k) + (Math.random() - 0.5) * off;
    }
    bo.line.geometry.attributes.position.needsUpdate = true;
  }
  ring(x, z, color, size = 8, life = 0.6, alpha = 0.9, y = 0.06) {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 48), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.rings.push({ mesh, life, max: life, size, alpha });
  }
  decal(x, z, size = 3, color = 0xffffff, map = crackTexture()) {
    let d = this.decals.find((q) => q.life <= 0);
    if (!d) {
      if (this.decals.length > 24) d = this.decals.shift();
      else d = { mesh: new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })) };
      d.mesh.rotation.x = -Math.PI / 2;
      this.add(d.mesh);
      this.decals.push(d);
    }
    d.mesh.material.map = map;
    d.mesh.material.color.set(color);
    d.mesh.position.set(x, 0.03, z);
    d.mesh.rotation.z = Math.random() * 6.28;
    d.mesh.scale.setScalar(size);
    d.life = 14;
  }
  flash(x, y, z, color, power = 40) {
    this.flashLight.position.set(x, y + 1, z);
    this.flashLight.color.set(color);
    this.flashLight.intensity = power;
  }
  kick(shake = 0.3, glitch = 0) {
    this.shake = Math.max(this.shake, shake);
    this.glitch = Math.max(this.glitch, glitch);
  }

  /** Visual reaction to every engine event. */
  handle(ev) {
    if (this.fallback || !this.match) return;
    const m = this.match;
    const P = this.particles;
    switch (ev.type) {
      case "hit": {
        const big = ev.big;
        const c = ev.shock ? 0x8fe9ff : ev.weapon ? WEAPONS[ev.weapon]?.color || 0xffb050 : 0xfff2b0;
        P.burst(ev.x, ev.y, ev.z, c, big ? 26 : 12, big ? 7 : 4.5, 0.45, big ? 0.35 : 0.24, { mix: 0.6 });
        P.burst(ev.x, ev.y, ev.z, 0xff3030, big ? 8 : 3, 3, 0.5, 0.12, { grav: -14 });
        if (ev.shock) {
          const a = new THREE.Vector3(ev.x, ev.y + 0.6, ev.z);
          for (let k = 0; k < 3; k++) this.bolt(a, a.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2)), 0x8fe9ff, 0.3, 8, 0.4);
        }
        if (big) this.kick(0.25, 0.25);
        if (ev.move === "piledriver" || ev.move === "cageslam" || ev.move === "suplex") {
          this.decal(ev.x, ev.z, 2.6);
          this.ring(ev.x, ev.z, 0xffffff, 5, 0.4, 0.6);
          this.kick(0.6, 0.4);
          P.burst(ev.x, 0.3, ev.z, 0x9aa0a6, 20, 5, 0.6, 0.3, { hemi: true, up: 2 });
        }
        break;
      }
      case "ko":
        this.kick(0.35, 0.35);
        this.holo(ev.x, ev.z, "KO", 0xf3ff45);
        break;
      case "fatality": {
        this.kick(0.8, 1);
        this.red = 1;
        this.sat = 0.15;
        this.cine = { kind: "fatal", x: ev.x, z: ev.z, t: 0, dur: 2.2 };
        this.holo(ev.x, ev.z, null, 0xff2f3a);
        P.burst(ev.x, 1, ev.z, 0xff2f3a, 50, 6, 1.2, 0.35, { mix: 0.3 });
        this.ring(ev.x, ev.z, 0xff2f3a, 9, 1, 0.9);
        this.decal(ev.x, ev.z, 3, 0x500000);
        break;
      }
      case "goal": {
        const s = ev.team === 0 ? 1 : -1;
        const g = this.U.goals.find((q) => q.side === s);
        if (g) g.flash = 1;
        const team = m.teams[ev.team].def;
        for (let k = 0; k < 6; k++) {
          const z = (Math.random() - 0.5) * 30;
          P.burst(s * (FL - 1), 9 + Math.random() * 3, z, k % 2 ? team.glow : 0xffffff, 40, 9, 1.4, 0.3, { mix: 0.5, grav: -6 });
        }
        P.burst(ev.x, ev.y, ev.z, ev.pts === 5 ? 0xff2f3a : team.glow, 90, 12, 1.2, 0.4, { mix: 0.5 });
        this.flash(ev.x - s * 2, ev.y, ev.z, team.glow, 120);
        this.U.crowd.uniforms.uGoal.value = this.time;
        this.kick(0.5, ev.pts === 5 ? 0.6 : 0.2);
        this.cine = { kind: "goal", x: s * (FL - 6), z: ev.z * 0.5, t: 0, dur: 2.4, s };
        break;
      }
      case "save": {
        const k = ev.p;
        P.burst(k.x, 1.4 + k.y, k.z, 0xffffff, 20, 6, 0.4, 0.3, { mix: 1 });
        this.ring(k.x, k.z, 0xffffff, 4, 0.4);
        break;
      }
      case "shot":
        if (ev.aerial) {
          P.burst(ev.p.x, ev.p.y + 1.5, ev.p.z, 0xff2f3a, 30, 6, 0.5, 0.3, { mix: 0.4 });
          this.kick(0.2, 0.15);
        }
        break;
      case "explode": {
        P.burst(ev.x, 0.8, ev.z, 0xffb050, 90, 13, 0.8, 0.55, { mix: 0.5, up: 3 });
        P.burst(ev.x, 0.6, ev.z, 0xff4a1a, 50, 8, 1.0, 0.7, { up: 4 });
        this.smoke.burst(ev.x, 1, ev.z, 0x2a2a2a, 26, 4, 2.6, 1.4, { up: 3, grav: 0.5, drag: 1.5, grow: 2.2, alpha: 0.7 });
        this.ring(ev.x, ev.z, 0xffa040, ev.r * 1.6, 0.55, 1);
        this.flash(ev.x, 1, ev.z, 0xff8a2a, 160);
        this.decal(ev.x, ev.z, ev.r * 1.1, 0x222222);
        this.kick(0.9, 0.6);
        break;
      }
      case "emp": {
        const c = new THREE.Vector3(ev.x, 0.4, ev.z);
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2;
          this.bolt(c, new THREE.Vector3(ev.x + Math.cos(a) * ev.r, 0.3 + Math.random(), ev.z + Math.sin(a) * ev.r), 0x6ff6ff, 0.5, 10, 0.7);
        }
        this.ring(ev.x, ev.z, 0x6ff6ff, ev.r * 2, 0.6, 1);
        this.flash(ev.x, 1, ev.z, 0x6ff6ff, 90);
        this.kick(0.4, 0.8);
        break;
      }
      case "gas":
        this.smoke.burst(ev.x, 0.5, ev.z, 0x8dff3a, 30, 4, 1.4, 1.2, { grav: 0.5, drag: 2, grow: 2, alpha: 0.5 });
        break;
      case "rail": {
        const a = new THREE.Vector3(ev.x1, 1.25, ev.z1);
        const b = new THREE.Vector3(ev.x2, 1.25, ev.z2);
        const len = a.distanceTo(b);
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, len, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xc9a6ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        mesh.position.copy(a).lerp(b, 0.5);
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
        this.scene.add(mesh);
        this.beams.push({ mesh, life: 0.45, max: 0.45 });
        for (let k = 0; k < 30; k++) {
          const q = a.clone().lerp(b, Math.random());
          P.emit(q.x, q.y, q.z, (Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2, new THREE.Color(0xa66bff), 0.3, 0.6, 0);
        }
        this.bolt(a, b, 0xe0ccff, 0.3, 24, 0.5);
        this.kick(0.3, 0.3);
        break;
      }
      case "fire": {
        const w = WEAPONS[ev.weapon];
        const [fx, fz] = [Math.sin(ev.p.face), Math.cos(ev.p.face)];
        P.burst(ev.p.x + fx * 0.9, 1.25, ev.p.z + fz * 0.9, w.color, ev.weapon === "scatter" ? 18 : 6, 3, 0.15, 0.4, { mix: 0.8, grav: 0 });
        if (ev.weapon === "scatter") this.kick(0.15);
        break;
      }
      case "saw":
        if (ev.hit) P.burst(ev.p.x + Math.sin(ev.p.face) * 1.3, 1.1, ev.p.z + Math.cos(ev.p.face) * 1.3, 0xffb050, 10, 6, 0.3, 0.18, { mix: 0.5 });
        break;
      case "shock":
        this.bolt(new THREE.Vector3(ev.p.x, 1.4, ev.p.z), new THREE.Vector3(ev.x, 1.1, ev.z), 0x8fe9ff, 0.25, 8, 0.3);
        break;
      case "wallSlam": {
        const x = clamp(ev.x, -FL, FL);
        const z = Math.abs(ev.z) > FW - 1.5 ? Math.sign(ev.z) * (FW + 0.3) : ev.z;
        const xx = Math.abs(ev.x) > FL - 1.5 ? Math.sign(ev.x) * FL : x;
        // the cage is live: arcs crawl along the mesh
        for (let k = 0; k < 4; k++) {
          const a = new THREE.Vector3(xx, 1 + Math.random() * 2, z);
          this.bolt(a, a.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 4, 0)), 0x9ff3ff, 0.4, 10, 0.6);
        }
        P.burst(xx, 1.2, z, 0x9ff3ff, 30, 6, 0.5, 0.25, { mix: 0.6 });
        this.flash(xx, 1, z, 0x6ff6ff, 50);
        this.kick(ev.big ? 0.7 : 0.35, 0.4);
        break;
      }
      case "vomit":
        this.decal(ev.p.x + Math.sin(ev.p.face) * 0.9, ev.p.z + Math.cos(ev.p.face) * 0.9, 1.2, 0x7c8a2a, smokeSprite());
        break;
      case "crowdThrow": {
        // the nearest inmate on the galleries does the throw
        const sp = this.U.crowd.spots;
        let best = 0;
        let bd = 1e9;
        for (let i = 0; i < sp.length; i += 3) {
          const d = (sp[i].x - ev.fx) ** 2 + (sp[i].z - ev.fz) ** 2;
          if (d < bd) {
            bd = d;
            best = i;
          }
        }
        const s = sp[best];
        const attr = this.U.crowd.throwAttr;
        attr.array[best] = this.time;
        attr.needsUpdate = true;
        const o = m.crowd[m.crowd.length - 1];
        if (o) {
          o.start = [s.x, s.y + 2, s.z];
          o.peak = Math.max(o.peak, s.y + 4);
        }
        break;
      }
      case "crowdLand":
        if (ev.kind === "bottle") P.burst(ev.x, 0.3, ev.z, 0x7fe0a0, 24, 5, 0.5, 0.15, { hemi: true, mix: 0.7, grav: -14 });
        else if (ev.kind === "battery") {
          const a = new THREE.Vector3(ev.x, 0.3, ev.z);
          for (let k = 0; k < 4; k++) this.bolt(a, a.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3)), 0x6ff6ff, 0.35, 8, 0.4);
        } else if (ev.kind === "tire") {
          P.burst(ev.x, 0.4, ev.z, 0xff6a1a, 30, 4, 0.8, 0.4, { up: 2 });
          this.smoke.burst(ev.x, 0.6, ev.z, 0x222222, 10, 2, 2, 1, { up: 2, grav: 0.5, grow: 2, alpha: 0.5 });
        } else if (ev.kind === "slop") {
          this.smoke.burst(ev.x, 0.3, ev.z, 0x9fb82a, 16, 3, 0.6, 0.35, { hemi: true, alpha: 0.9, grav: -10 });
          this.decal(ev.x, ev.z, 1.6, 0x7c8a2a, smokeSprite());
        } else P.burst(ev.x, 0.3, ev.z, 0xc8b8a0, 14, 4, 0.5, 0.18, { hemi: true, grav: -12 });
        this.smoke.burst(ev.x, 0.2, ev.z, 0x6a6e74, 6, 1.5, 0.8, 0.6, { hemi: true, grav: 0, grow: 1.5, alpha: 0.4 });
        break;
      case "weaponDrop":
        if (ev.chute) {
          const c = this.U.chutes[Math.floor(Math.random() * this.U.chutes.length)];
          void c;
          this.ring(ev.x, ev.z, WEAPONS[ev.id].color, 3, 1.1, 0.8);
        }
        break;
      case "pickup":
        P.burst(ev.p.x, 1.2, ev.p.z, WEAPONS[ev.weapon].color, 16, 3, 0.5, 0.25, { mix: 0.5, grav: 0 });
        break;
      case "launch":
        P.burst(0, 0.3, 0, 0xf3ff45, 40, 6, 0.8, 0.3, { hemi: true, mix: 0.5 });
        this.ring(0, 0, 0xf3ff45, 7, 0.7, 1);
        this.flash(0, 1, 0, 0xf3ff45, 60);
        break;
      case "riot":
        this.kick(0.5, 0.6);
        break;
      case "block":
        if (ev.p) P.burst(ev.p.x, 1.3, ev.p.z, 0x3a8cff, 14, 4, 0.3, 0.3, { mix: 0.7, grav: 0 });
        break;
      case "sub":
        P.burst(ev.p.x, 1, ev.p.z, 0xffffff, 20, 3, 0.6, 0.3, { grav: 0, mix: 1 });
        break;
      case "bounce":
        if (ev.v > 4) this.smoke.emit(ev.x, 0.1, ev.z, 0, 0.3, 0, new THREE.Color(0x777777), 0.6, 0.6, 0, 1, 2, 0.4);
        break;
      case "end":
        this.cine = { kind: "end", t: 0, dur: 9 };
        this.U.crowd.uniforms.uGoal.value = this.time;
        break;
      default:
        break;
    }
  }
  holo(x, z, text, color) {
    let map = this.skull;
    if (text) {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 128;
      const g = c.getContext("2d");
      g.font = "900 96px Arial Black, Arial";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = hex(color);
      g.shadowColor = hex(color);
      g.shadowBlur = 20;
      g.fillText(text, 128, 70);
      map = new THREE.CanvasTexture(c);
      map.colorSpace = THREE.SRGBColorSpace;
    }
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    sprite.position.set(x, 2.6, z);
    sprite.scale.set(text ? 2.4 : 1.8, text ? 1.2 : 1.8, 1);
    this.scene.add(sprite);
    this.holos.push({ sprite, life: text ? 1.3 : 2.4 });
  }

  updateFx(dt) {
    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - dt * 200);
    this.shake = Math.max(0, this.shake - dt * 1.8);
    this.glitch = Math.max(0, this.glitch - dt * 1.6);
    this.red = Math.max(0, this.red - dt * 0.7);
    this.sat = lerp(this.sat, 1, dt * 1.1);
    const u = this.fx.uniforms;
    u.uTime.value = this.time;
    u.uGlitch.value = this.effects ? this.glitch : 0;
    u.uAberr.value = this.effects ? 0.0005 + this.shake * 0.004 : 0;
    u.uSat.value = this.sat;
    u.uRed.value = this.red;
    this.bloom.strength = 0.5 + (this.match.riot > 0 ? 0.15 : 0);
  }

  updateCamera(dt) {
    const m = this.match;
    const b = m.ball;
    let fx = b.holder ? b.holder.x : b.kind === "hidden" ? 0 : b.x;
    let fz = b.holder ? b.holder.z : b.kind === "hidden" ? 0 : b.z;
    if (m.ctrl && m.human != null && !b.holder) {
      fx = lerp(fx, m.ctrl.x, 0.25);
      fz = lerp(fz, m.ctrl.z, 0.25);
    }
    let pos;
    let look;
    let fov = this.portrait ? 58 : 44;
    if (this.attract) {
      const a = this.time * 0.08;
      pos = new THREE.Vector3(Math.sin(a) * 22, 9 + Math.sin(this.time * 0.2) * 2.5, Math.cos(a) * 13);
      look = new THREE.Vector3(fx * 0.5, 2, fz * 0.3);
    } else if (this.portrait) {
      const cx = clamp(fx, -FL + 10, FL - 10);
      pos = new THREE.Vector3(cx, 30, fz * 0.4 + 27);
      look = new THREE.Vector3(cx, 0, fz * 0.75 - 2);
    } else {
      const cx = clamp(fx, -FL + 9, FL - 9);
      pos = new THREE.Vector3(cx * 0.92, 14, fz * 0.3 + 21.5);
      look = new THREE.Vector3(cx, 0.5, fz * 0.65 - 1);
    }
    const c = this.cine;
    if (c) {
      c.t += dt;
      const k = Math.sin(clamp(c.t / c.dur, 0, 1) * Math.PI);
      if (c.kind === "fatal") {
        const a = c.t * 0.5;
        const close = new THREE.Vector3(c.x + Math.sin(a) * 6, 3.2, c.z + Math.cos(a) * 6 + 2);
        pos.lerp(close, Math.min(1, k * 1.6));
        look.lerp(new THREE.Vector3(c.x, 0.6, c.z), Math.min(1, k * 1.6));
        fov = lerp(fov, 38, k);
      } else if (c.kind === "goal") {
        const close = new THREE.Vector3(c.s * (FL - 16), 7, c.z + 13);
        pos.lerp(close, k * 0.8);
        look.lerp(new THREE.Vector3(c.s * FL, 4.5, c.z * 0.5), k * 0.8);
      } else if (c.kind === "end") {
        const a = c.t * 0.25;
        pos.lerp(new THREE.Vector3(Math.sin(a) * 20, 9, Math.cos(a) * 20), Math.min(1, c.t));
        look.lerp(new THREE.Vector3(0, 1.5, 0), Math.min(1, c.t));
      }
      if (c.t >= c.dur && c.kind !== "end") this.cine = null;
    }
    const f = this.snapNext ? 1 : 1 - Math.pow(0.03, dt);
    this.snapNext = false;
    this.camPos.lerp(pos, f);
    this.camLook.lerp(look, f);
    this.camera.position.copy(this.camPos);
    if (this.shake > 0 && this.effects) {
      const s = this.shake * 0.5;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
    }
    this.camera.lookAt(this.camLook);
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov = lerp(this.camera.fov, fov, Math.min(1, dt * 4));
      this.camera.updateProjectionMatrix();
    }
    this.key.position.set(this.camLook.x - 8, 30, this.camLook.z + 12);
    this.key.target.position.set(this.camLook.x, 0, this.camLook.z);
  }
  snap() {
    this.snapNext = true;
  }
  render() {
    if (this.fallback || !this.match) return;
    if (this.effects) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
  toScreen(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: (v.x * 0.5 + 0.5) * r.width, y: (-v.y * 0.5 + 0.5) * r.height, behind: v.z > 1 };
  }
}
