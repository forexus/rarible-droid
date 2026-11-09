// Visual effects: real bullets with tracers, muzzle flashes with light + smoke + shell casings,
// impact sparks and dust, and layered explosions (flash, fireball, smoke column, embers, debris,
// shockwave, scorch mark, camera shake). Everything is pooled or uses shared geometry/materials.
import * as THREE from "three";
import { toon } from "./models";

// ------------------------------------------------------------------------------------------------
// procedural textures
function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void) {
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  draw(cv.getContext("2d")!, size);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const flashTex = () =>
  canvasTex(128, (g, s) => {
    const c = s / 2;
    const grd = g.createRadialGradient(c, c, 0, c, c, c);
    grd.addColorStop(0, "rgba(255,255,240,1)");
    grd.addColorStop(0.18, "rgba(255,226,140,0.95)");
    grd.addColorStop(0.45, "rgba(255,150,40,0.45)");
    grd.addColorStop(1, "rgba(255,90,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
    // star spikes
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Math.random() * 0.3;
      const L = c * (0.6 + Math.random() * 0.4);
      g.strokeStyle = "rgba(255,230,160,0.55)";
      g.lineWidth = 3 + Math.random() * 4;
      g.beginPath();
      g.moveTo(c, c);
      g.lineTo(c + Math.cos(a) * L, c + Math.sin(a) * L);
      g.stroke();
    }
  });

const smokeTex = () =>
  canvasTex(128, (g, s) => {
    const c = s / 2;
    for (let i = 0; i < 26; i++) {
      const x = c + (Math.random() - 0.5) * s * 0.42, y = c + (Math.random() - 0.5) * s * 0.42, r = s * (0.12 + Math.random() * 0.22);
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      const v = 200 + Math.floor(Math.random() * 55);
      grd.addColorStop(0, `rgba(${v},${v},${v},0.32)`);
      grd.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = grd;
      g.fillRect(0, 0, s, s);
    }
  });

const sparkTex = () =>
  canvasTex(32, (g, s) => {
    const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.3, "rgba(255,220,140,0.9)");
    grd.addColorStop(1, "rgba(255,120,20,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
  });

const scorchTex = () =>
  canvasTex(128, (g, s) => {
    const c = s / 2;
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * c * 0.4;
      const x = c + Math.cos(a) * d, y = c + Math.sin(a) * d, r = c * (0.4 + Math.random() * 0.5);
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, "rgba(14,10,8,0.5)");
      grd.addColorStop(1, "rgba(14,10,8,0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, s, s);
    }
  });

// fireball: noisy emissive sphere whose colour runs white -> yellow -> orange -> soot over its life
const FIRE_VERT = `
  uniform float uLife; uniform float uSeed;
  varying vec3 vN; varying vec3 vP; varying vec3 vV;
  float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164)) + uSeed) * 43758.5453); }
  float n3(vec3 p){ vec3 i=floor(p); vec3 f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
  void main(){
    vec3 p = position;
    float d = n3(p*2.2 + uLife*3.0) * 0.55 + n3(p*5.0 - uLife*2.0) * 0.25;
    p += normal * d * (0.35 + uLife * 0.4);
    vN = normalize(normalMatrix * normal); vP = position;
    vec4 mv = modelViewMatrix * vec4(p, 1.0); vV = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const FIRE_FRAG = `
  uniform float uLife; uniform float uSeed;
  varying vec3 vN; varying vec3 vP; varying vec3 vV;
  float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164)) + uSeed) * 43758.5453); }
  float n3(vec3 p){ vec3 i=floor(p); vec3 f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
  void main(){
    float fr = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
    float n = n3(vP*3.0 + vec3(0.0, -uLife*4.0, 0.0)) * 0.6 + n3(vP*7.0) * 0.4;
    float heat = clamp(0.95 - uLife*2.3 + fr*0.25 + (n-0.5)*0.7, 0.0, 1.0);
    vec3 soot = vec3(0.07, 0.06, 0.055);
    vec3 c = mix(soot, vec3(0.9, 0.22, 0.03), smoothstep(0.15, 0.45, heat));
    c = mix(c, vec3(1.0, 0.62, 0.12), smoothstep(0.45, 0.75, heat));
    c = mix(c, vec3(1.0, 0.95, 0.75), smoothstep(0.78, 1.0, heat));
    float glow = smoothstep(0.35, 0.95, heat) * 1.3;
    float a = clamp((1.0 - uLife) * 1.5, 0.0, 1.0) * (0.45 + 0.45 * fr);
    gl_FragColor = vec4(c * (1.0 + glow), a);
  }`;

type Sprite = { s: THREE.Sprite; life: number; max: number; vel: THREE.Vector3; grow: number; fade: number; spin: number; drag: number };
type Body = { m: THREE.Object3D; vel: THREE.Vector3; spin: THREE.Vector3; life: number; max: number; bounce: number; mat?: THREE.Material & { opacity: number } };
type Fire = { m: THREE.Mesh; mat: THREE.ShaderMaterial; life: number; max: number; vel: THREE.Vector3; grow: number };
type Ring = { m: THREE.Mesh; life: number; max: number; to: number };
type Light = { l: THREE.PointLight; life: number; max: number; peak: number };
type Embers = { pts: THREE.Points; vel: Float32Array; life: number; max: number };

export class Effects {
  readonly group = new THREE.Group();
  /** terrain/roof height under a point, set by the game (casings and debris bounce on it) */
  ground: (x: number, z: number, y: number) => number = () => 0;
  /** accumulated camera shake, read and decayed by the game */
  shake = 0;
  camPos = new THREE.Vector3();

  private tFlash = flashTex();
  private tSmoke = smokeTex();
  private tSpark = sparkTex();
  private tScorch = scorchTex();
  private bulletGeo = new THREE.BoxGeometry(0.07, 0.07, 1);
  private bulletMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.2, 1.6), transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  private bulletMatRed = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.1, 0.6), transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  private casingGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.11, 6);
  private casingMat = new THREE.MeshStandardMaterial({ color: "#c9a246", metalness: 0.9, roughness: 0.3 });
  private shellMat = new THREE.MeshStandardMaterial({ color: "#b8322b", metalness: 0.3, roughness: 0.5 });
  private debrisGeo = new THREE.BoxGeometry(1, 1, 1);
  private debrisMat = toon("#2b2622");
  private sphereGeo = new THREE.IcosahedronGeometry(1, 3);
  private ringGeo = new THREE.RingGeometry(0.85, 1, 48);
  private flashGeo = (() => {
    // two crossed quads + a cone-ish forward quad, pivot at the muzzle, pointing +z
    const g = new THREE.BufferGeometry();
    const p = [-0.5, 0, 0, 0.5, 0, 0, 0.5, 0, 1.6, -0.5, 0, 1.6, 0, -0.5, 0, 0, 0.5, 0, 0, 0.5, 1.6, 0, -0.5, 1.6];
    const uv = [0, 0.5, 1, 0.5, 1, 1, 0, 1, 0, 0.5, 1, 0.5, 1, 1, 0, 1].map((v, i) => (i % 2 ? (v - 0.5) * 2 * 0.5 + 0.5 : v));
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    return g;
  })();
  private flashMat: THREE.MeshBasicMaterial;
  private starMat: THREE.SpriteMaterial;

  private sprites: Sprite[] = [];
  private bodies: Body[] = [];
  private fires: Fire[] = [];
  private rings: Ring[] = [];
  private lights: Light[] = [];
  private embers: Embers[] = [];
  private flashes: { m: THREE.Object3D; life: number }[] = [];
  private decals: { m: THREE.Mesh; life: number }[] = [];
  private warns: { m: THREE.Mesh; fill: THREE.Mesh; life: number; max: number }[] = [];
  private tracers: { line: THREE.Line; life: number }[] = [];
  private tracerMat = new THREE.LineBasicMaterial({ color: "#fff6b0", transparent: true, opacity: 0.9 });

  constructor() {
    this.flashMat = new THREE.MeshBasicMaterial({ map: this.tFlash, color: new THREE.Color(3, 2.4, 1.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.starMat = new THREE.SpriteMaterial({ map: this.tFlash, color: new THREE.Color(3, 2.5, 1.6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    // fixed pool of lights: adding/removing lights at runtime would recompile every shader
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight("#ffb35c", 0, 30, 1.6);
      l.position.set(0, -1000, 0);
      this.group.add(l);
      this.lights.push({ l, life: 0, max: 1, peak: 0 });
    }
  }

  // ----------------------------------------------------------------------------------------------
  bulletMesh(red = false): THREE.Mesh {
    const m = new THREE.Mesh(this.bulletGeo, red ? this.bulletMatRed : this.bulletMat);
    m.frustumCulled = false;
    return m;
  }

  /** stretch a bullet streak along its velocity (looks like a motion-blurred tracer) */
  orientBullet(b: { mesh: THREE.Object3D }, pos: THREE.Vector3, vel: THREE.Vector3) {
    const sp = vel.length();
    b.mesh.position.copy(pos);
    // orient in the parent's space (lookAt works in world space, which breaks once the group is moved,
    // as on the planet where everything lives in a re-centring bubble)
    if (sp > 1e-6) b.mesh.quaternion.setFromUnitVectors(_Z, _v.copy(vel).divideScalar(sp));
    b.mesh.scale.set(1, 1, Math.min(9, Math.max(1.2, sp * 0.018)));
  }

  tracer(a: THREE.Vector3, b: THREE.Vector3, color?: string) {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const m = color ? new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }) : this.tracerMat;
    const line = new THREE.Line(g, m);
    line.frustumCulled = false;
    this.group.add(line);
    this.tracers.push({ line, life: 0.06 });
  }

  private flashLight(p: THREE.Vector3, peak: number, dist: number, life: number, color = "#ffb35c") {
    let best = this.lights[0];
    for (const L of this.lights) if (L.life <= 0 || L.peak * (L.life / L.max) < best.peak * (best.life / best.max)) best = L;
    best.l.position.copy(p);
    best.l.distance = dist;
    best.l.color.set(color);
    best.peak = peak;
    best.life = best.max = life;
    best.l.intensity = peak;
  }

  private sprite(mat: THREE.SpriteMaterial, p: THREE.Vector3, size: number, life: number, vel: THREE.Vector3, grow: number, fade = 1, spin = 0, drag = 0.6) {
    const s = new THREE.Sprite(mat);
    s.position.copy(p);
    s.scale.setScalar(size);
    s.material.rotation = Math.random() * Math.PI * 2;
    this.group.add(s);
    this.sprites.push({ s, life, max: life, vel, grow, fade, spin, drag });
    return s;
  }

  private smokeMat(color: string, opacity: number) {
    return new THREE.SpriteMaterial({ map: this.tSmoke, color, transparent: true, opacity, depthWrite: false, fog: true });
  }

  /** muzzle flash: forward flash cone + star sprite + light, a puff of smoke and an ejected casing */
  muzzle(p: THREE.Vector3, dir?: THREE.Vector3, cls = "ar") {
    const big = cls === "shotgun" || cls === "sniper" || cls === "lmg" || cls === "minigun";
    const s = big ? 1.5 : cls === "pistol" ? 0.75 : 1.1;
    const d = dir ? _v.copy(dir).normalize() : _v.set(0, 0, 1);
    const f = new THREE.Mesh(this.flashGeo, this.flashMat);
    f.position.copy(p);
    f.quaternion.setFromUnitVectors(_Z, d);
    f.rotateZ(Math.random() * Math.PI);
    f.scale.set(s * (0.8 + Math.random() * 0.4), s * (0.8 + Math.random() * 0.4), s * (0.7 + Math.random() * 0.6));
    this.group.add(f);
    this.flashes.push({ m: f, life: 0.05 });
    const st = new THREE.Sprite(this.starMat);
    st.position.copy(p);
    st.scale.setScalar(s * (0.9 + Math.random() * 0.5));
    st.material.rotation = Math.random() * 6.28;
    this.group.add(st);
    this.flashes.push({ m: st, life: 0.04 });
    this.flashLight(_w.copy(p).addScaledVector(d, 0.4), big ? 9 : 5, big ? 16 : 11, 0.07);
    // smoke wisp drifting up
    const sm = this.smokeMat("#d8d4cc", big ? 0.32 : 0.22);
    this.sprite(sm, _w.copy(p).addScaledVector(d, 0.3), s * 0.5, 0.9 + Math.random() * 0.4, new THREE.Vector3(d.x * 1.5, 0.8, d.z * 1.5), s * 1.4, 1, 0.4);
    // shell casing to the right of the barrel
    if (cls !== "rocket" && cls !== "launcher") {
      const c = new THREE.Mesh(this.casingGeo, cls === "shotgun" ? this.shellMat : this.casingMat);
      c.scale.setScalar(cls === "shotgun" ? 1.8 : cls === "sniper" ? 1.5 : 1);
      c.position.copy(p).addScaledVector(d, -0.5);
      const right = _w.set(d.z, 0, -d.x).normalize();
      const vel = new THREE.Vector3(right.x * (2.5 + Math.random()), 2.2 + Math.random() * 1.2, right.z * (2.5 + Math.random()));
      this.group.add(c);
      this.bodies.push({ m: c, vel, spin: new THREE.Vector3(Math.random() * 20, Math.random() * 20, Math.random() * 20), life: 1.8, max: 1.8, bounce: 0.35 });
    }
    if (this.sprites.length > 260) this.killSprite(0);
    if (this.bodies.length > 140) this.killBody(0);
  }

  /** bullet impact: sparks, dust/water puff, a small light pop */
  impact(p: THREE.Vector3, kind: "ground" | "metal" | "water" | "flesh" | "head" | string = "ground", size = 1) {
    const water = kind === "water" || kind === "#bff3ff";
    const metal = kind === "metal" || kind === "flesh" || kind === "head" || kind.startsWith("#");
    const n = water ? 0 : metal ? 9 : 5;
    const pos = new Float32Array(n * 3);
    const vel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
      const a = Math.random() * Math.PI * 2, u = Math.random();
      vel[i * 3] = Math.cos(a) * (2 + u * 6);
      vel[i * 3 + 1] = 2 + Math.random() * 6;
      vel[i * 3 + 2] = Math.sin(a) * (2 + u * 6);
    }
    if (n) this.spawnEmbers(pos, vel, metal ? 0.35 : 0.22, kind === "head" ? "#fff2a0" : "#ffcf7a", 0.28);
    if (water) {
      const sm = this.smokeMat("#f2fbff", 0.7);
      this.sprite(sm, p, 0.6 * size, 0.6, new THREE.Vector3(0, 3.5, 0), 2.6, 1, 0, 2.5);
    } else {
      const sm = this.smokeMat(metal ? "#9a948a" : "#b49c7c", metal ? 0.3 : 0.45);
      this.sprite(sm, p, 0.4 * size, 0.7, new THREE.Vector3(0, 0.6, 0), 1.6, 1, 0.3);
    }
    if (kind === "head") this.flashLight(p, 3, 6, 0.06, "#fff0a0");
  }

  private spawnEmbers(pos: Float32Array, vel: Float32Array, life: number, color: string, size: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ map: this.tSpark, color, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    this.group.add(pts);
    this.embers.push({ pts, vel, life, max: life });
  }

  /** boss telegraph: pulsing red ring + fill on the ground where an attack will land */
  warn(p: THREE.Vector3, r: number, life: number) {
    const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.25, 0.15), transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(p.x, p.y + 0.15, p.z);
    m.scale.setScalar(r);
    const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ color: "#ff2a1a", transparent: true, opacity: 0.18, depthWrite: false }));
    fill.scale.setScalar(0.01);
    m.add(fill);
    this.group.add(m);
    this.warns.push({ m, fill, life, max: life });
  }

  /** rocket / lava smoke trail puff */
  trail(p: THREE.Vector3, color = "#cfc8bd") {
    const sm = this.smokeMat(color, 0.4);
    this.sprite(sm, p, 0.5, 1.2 + Math.random() * 0.6, new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.7, (Math.random() - 0.5) * 0.6), 1.8, 1, 0.5);
    if (this.sprites.length > 260) this.killSprite(0);
  }

  /** layered explosion */
  explosion(p: THREE.Vector3, r: number) {
    const R = Math.max(1.5, r);
    const gy = this.ground(p.x, p.z, p.y + 1);
    const nearGround = p.y - gy < R * 0.8;
    // 1. flash
    this.flashLight(_w.copy(p).setY(p.y + R * 0.4), 40 + R * 6, R * 9, 0.55, "#ffa040");
    const st = new THREE.Sprite(this.starMat);
    st.position.copy(p);
    st.scale.setScalar(R * 1.8);
    this.group.add(st);
    this.flashes.push({ m: st, life: 0.09 });
    // 2. fireball cluster
    const balls = Math.min(9, 4 + Math.round(R / 2));
    for (let i = 0; i < balls; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uLife: { value: 0 }, uSeed: { value: Math.random() * 100 } },
        vertexShader: FIRE_VERT,
        fragmentShader: FIRE_FRAG,
        transparent: true,
        depthWrite: false,
      });
      const m = new THREE.Mesh(this.sphereGeo, mat);
      const off = new THREE.Vector3((Math.random() - 0.5) * R * 0.7, Math.random() * R * 0.5, (Math.random() - 0.5) * R * 0.7);
      m.position.copy(p).add(off);
      m.scale.setScalar(R * (0.16 + Math.random() * 0.12));
      m.frustumCulled = false;
      this.group.add(m);
      const life = 0.9 + Math.random() * 0.8;
      this.fires.push({ m, mat, life, max: life, vel: off.multiplyScalar(1.6).add(new THREE.Vector3(0, R * 0.9, 0)), grow: R * (0.4 + Math.random() * 0.35) });
    }
    // 3. smoke column (dark, billowing, slow)
    const puffs = Math.min(18, 7 + Math.round(R));
    for (let i = 0; i < puffs; i++) {
      const sm = this.smokeMat(i % 3 === 0 ? "#5a534b" : i % 3 === 1 ? "#7a7066" : "#3e3934", 0.0);
      const a = Math.random() * Math.PI * 2;
      const q = new THREE.Vector3(p.x + Math.cos(a) * R * 0.4, p.y + Math.random() * R * 0.6, p.z + Math.sin(a) * R * 0.4);
      const v = new THREE.Vector3(Math.cos(a) * R * 0.25, R * (0.6 + Math.random() * 0.8), Math.sin(a) * R * 0.25);
      const s = this.sprite(sm, q, R * 0.6, 4 + Math.random() * 3, v, R * 0.6, -0.75, (Math.random() - 0.5) * 0.4, 0.45);
      s.userData.fadeIn = 0.25 + Math.random() * 0.3;
    }
    // 4. embers / sparks
    const n = Math.min(140, 40 + R * 10);
    const pos = new Float32Array(n * 3), vel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y + 0.3; pos[i * 3 + 2] = p.z;
      const a = Math.random() * Math.PI * 2, el = Math.random() * 1.2 + 0.15, sp = R * (2.5 + Math.random() * 5);
      vel[i * 3] = Math.cos(a) * Math.cos(el) * sp;
      vel[i * 3 + 1] = Math.sin(el) * sp;
      vel[i * 3 + 2] = Math.sin(a) * Math.cos(el) * sp;
    }
    this.spawnEmbers(pos, vel, 1.4, "#ffb347", 0.5 + R * 0.04);
    // 5. debris chunks
    const chunks = Math.min(14, 5 + Math.round(R));
    for (let i = 0; i < chunks; i++) {
      const m = new THREE.Mesh(this.debrisGeo, this.debrisMat);
      m.scale.set(0.15 + Math.random() * 0.4, 0.1 + Math.random() * 0.3, 0.15 + Math.random() * 0.4).multiplyScalar(Math.max(1, R / 5));
      m.position.copy(p).add(new THREE.Vector3(0, 0.4, 0));
      const a = Math.random() * Math.PI * 2, sp = R * (1.5 + Math.random() * 2.5);
      this.group.add(m);
      this.bodies.push({ m, vel: new THREE.Vector3(Math.cos(a) * sp, R * (1.5 + Math.random() * 2.5), Math.sin(a) * sp), spin: new THREE.Vector3(Math.random() * 12, Math.random() * 12, Math.random() * 12), life: 3.5, max: 3.5, bounce: 0.25 });
    }
    // 6. shockwave ring along the ground + a fast dust skirt
    if (nearGround) {
      const ring = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: "#d9cbb0", transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(p.x, gy + 0.25, p.z);
      ring.scale.setScalar(R * 0.3);
      this.group.add(ring);
      this.rings.push({ m: ring, life: 0.45, max: 0.45, to: R * 3.2 });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const sm = this.smokeMat("#a8977e", 0.5);
        this.sprite(sm, new THREE.Vector3(p.x, gy + 0.6, p.z), R * 0.5, 1.6, new THREE.Vector3(Math.cos(a) * R * 2.4, 0.6, Math.sin(a) * R * 2.4), R * 0.9, 1, 0.2, 1.8);
      }
      // 7. scorch mark
      const dm = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.tScorch, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      dm.rotation.x = -Math.PI / 2;
      dm.rotation.z = Math.random() * 6.28;
      dm.position.set(p.x, gy + 0.08, p.z);
      dm.scale.setScalar(R * 2.4);
      this.group.add(dm);
      this.decals.push({ m: dm, life: 25 });
      if (this.decals.length > 30) {
        const d = this.decals.shift()!;
        this.group.remove(d.m);
        (d.m.material as THREE.Material).dispose();
        d.m.geometry.dispose();
      }
    }
    // 8. camera shake by distance
    const dist = this.camPos.distanceTo(p);
    this.shake = Math.min(1.6, this.shake + Math.max(0, (R * 0.5) / Math.max(8, dist * 0.35)));
  }

  private killSprite(i: number) {
    const s = this.sprites[i];
    this.group.remove(s.s);
    if (s.s.material !== this.starMat) s.s.material.dispose();
    this.sprites.splice(i, 1);
  }
  private killBody(i: number) {
    this.group.remove(this.bodies[i].m);
    this.bodies.splice(i, 1);
  }

  update(dt: number) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.group.remove(t.line);
        t.line.geometry.dispose();
        this.tracers.splice(i, 1);
      }
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.group.remove(f.m);
        this.flashes.splice(i, 1);
      }
    }
    for (const L of this.lights) {
      if (L.life <= 0) continue;
      L.life -= dt;
      const k = Math.max(0, L.life / L.max);
      L.l.intensity = L.peak * k * k;
      if (L.life <= 0) {
        L.l.intensity = 0;
        L.l.position.y = -1000;
      }
    }
    for (let i = this.sprites.length - 1; i >= 0; i--) {
      const s = this.sprites[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.killSprite(i);
        continue;
      }
      const a = 1 - s.life / s.max;
      s.s.position.addScaledVector(s.vel, dt);
      s.vel.multiplyScalar(Math.max(0, 1 - s.drag * dt));
      s.s.scale.addScalar(s.grow * dt * (1 - a * 0.6));
      s.s.material.rotation += s.spin * dt;
      const base = (s.s.material.userData.base ??= s.s.material.opacity || 0.6);
      const fi = s.s.userData.fadeIn as number | undefined;
      const inK = fi ? Math.min(1, a / fi) : 1;
      s.s.material.opacity = (fi ? 0.52 : base) * inK * (1 - Math.pow(a, s.fade > 0 ? 1.4 : 2.2));
    }
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.killBody(i);
        continue;
      }
      b.vel.y -= 22 * dt;
      b.m.position.addScaledVector(b.vel, dt);
      b.m.rotation.x += b.spin.x * dt;
      b.m.rotation.y += b.spin.y * dt;
      b.m.rotation.z += b.spin.z * dt;
      const g = this.ground(b.m.position.x, b.m.position.z, b.m.position.y + 0.5);
      if (b.m.position.y < g + 0.03) {
        b.m.position.y = g + 0.03;
        if (b.vel.y < -1.2) {
          b.vel.y *= -b.bounce;
          b.vel.x *= 0.5;
          b.vel.z *= 0.5;
          b.spin.multiplyScalar(0.5);
        } else {
          b.vel.set(0, 0, 0);
          b.spin.set(0, 0, 0);
        }
      }
      if (b.life < 0.5) b.m.scale.multiplyScalar(1 - dt * 2);
    }
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.group.remove(f.m);
        f.mat.dispose();
        this.fires.splice(i, 1);
        continue;
      }
      const a = 1 - f.life / f.max;
      f.mat.uniforms.uLife.value = a;
      f.m.position.addScaledVector(f.vel, dt);
      f.vel.multiplyScalar(Math.max(0, 1 - 2.2 * dt));
      f.vel.y += 1.5 * dt;
      f.m.scale.addScalar(f.grow * dt * (1 - a) * 1.6);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      const a = 1 - r.life / r.max;
      r.m.scale.setScalar(r.to * (0.1 + 0.9 * Math.sqrt(a)));
      (r.m.material as THREE.MeshBasicMaterial).opacity = 0.35 * (1 - a);
      if (r.life <= 0) {
        this.group.remove(r.m);
        (r.m.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
      }
    }
    for (let i = this.embers.length - 1; i >= 0; i--) {
      const e = this.embers[i];
      e.life -= dt;
      const attr = e.pts.geometry.getAttribute("position") as THREE.BufferAttribute;
      const p = attr.array as Float32Array;
      for (let k = 0; k < p.length; k += 3) {
        e.vel[k + 1] -= 14 * dt;
        e.vel[k] *= 1 - 0.8 * dt;
        e.vel[k + 2] *= 1 - 0.8 * dt;
        p[k] += e.vel[k] * dt;
        p[k + 1] += e.vel[k + 1] * dt;
        p[k + 2] += e.vel[k + 2] * dt;
      }
      attr.needsUpdate = true;
      (e.pts.material as THREE.PointsMaterial).opacity = Math.max(0, e.life / e.max);
      if (e.life <= 0) {
        this.group.remove(e.pts);
        e.pts.geometry.dispose();
        (e.pts.material as THREE.Material).dispose();
        this.embers.splice(i, 1);
      }
    }
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.life -= dt;
      if (d.life < 4) (d.m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, d.life / 4);
      if (d.life <= 0) {
        this.group.remove(d.m);
        (d.m.material as THREE.Material).dispose();
        d.m.geometry.dispose();
        this.decals.splice(i, 1);
      }
    }
    for (let i = this.warns.length - 1; i >= 0; i--) {
      const w = this.warns[i];
      w.life -= dt;
      const a = 1 - w.life / w.max;
      w.fill.scale.setScalar(Math.min(1, a));
      (w.m.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.4 * Math.sin(a * 30);
      if (w.life <= 0) {
        this.group.remove(w.m);
        (w.m.material as THREE.Material).dispose();
        (w.fill.material as THREE.Material).dispose();
        w.fill.geometry.dispose();
        this.warns.splice(i, 1);
      }
    }
    this.shake = Math.max(0, this.shake - dt * 2.2);
  }
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

export type Projectile = {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  gravity: number;
  radius: number;
  damage: number;
  owner: string;
  weapon: string;
  life: number;
  homing: string | null;
  mesh: THREE.Object3D;
  /** true when this client is responsible for applying damage */
  authority: boolean;
  bullet: boolean;
  head: number;
  /** bullets: distance flown (damage falloff) and the weapon's effective range */
  flown: number;
  range: number;
  trail: number;
};

export function projectileMesh(kind: "rocket" | "lava" | "cannon") {
  const g = new THREE.Group();
  if (kind === "rocket") {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.9, 8), toon("#4d5a3a"));
    b.rotation.x = Math.PI / 2;
    g.add(b);
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.8, 0.6) }));
    f.position.z = -0.55;
    g.add(f);
  } else {
    const c = kind === "lava" ? new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.8, 0.15) }) : toon("#222428");
    g.add(new THREE.Mesh(new THREE.SphereGeometry(kind === "lava" ? 0.9 : 0.45, 10, 8), c));
  }
  return g;
}
const _Z = new THREE.Vector3(0, 0, 1);
