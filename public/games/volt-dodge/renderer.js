// Volt Dodge 3D view: arena, posed athletes, ball, super-shot effects, particles and camera cinematics.
import * as THREE from "three";
import { EffectComposer } from "./vendor/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "./vendor/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "./vendor/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "./vendor/addons/postprocessing/OutputPass.js";
import { RoomEnvironment } from "./vendor/addons/environments/RoomEnvironment.js";
import { makeAthlete, makeBall, makeShard, makeArena, ARENAS } from "./models.js";
import { glowSprite } from "./textures.js";

const SUPER_COLOR = { lance: 0xf3ff45, split: 0xff4fd8, crusher: 0xff8a1f, comet: 0x9ff3ff, phase: 0xa66bff, nova: 0xff5a1f };
const lerp = (a, b, t) => a + (b - a) * t;
function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

class Particles {
  constructor(scene, max = 3000) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.base = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aColor", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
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
  emit(x, y, z, vx, vy, vz, c, size, life, grav = -6) {
    const i = this.cursor;
    this.cursor = (i + 1) % this.max;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.col.set([c.r, c.g, c.b, 1], i * 4);
    this.size[i] = this.base[i] = size;
    this.life[i] = this.maxLife[i] = life;
    this.grav[i] = grav;
  }
  burst(x, y, z, color, n, speed = 5, life = 0.8, size = 0.3, opt = {}) {
    const c0 = new THREE.Color(color);
    for (let k = 0; k < n; k++) {
      const th = Math.random() * Math.PI * 2, ph = Math.acos(1 - Math.random() * (opt.hemi ? 1 : 2));
      const sp = speed * (0.3 + Math.random() * 0.7);
      const c = opt.mix ? c0.clone().lerp(new THREE.Color(0xffffff), Math.random() * opt.mix) : c0;
      this.emit(x, y, z, Math.sin(ph) * Math.cos(th) * sp, Math.cos(ph) * sp + (opt.up || 0), Math.sin(ph) * Math.sin(th) * sp, c, size * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.6), opt.grav ?? -6);
    }
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = i * 3;
      this.vel[k + 1] += this.grav[i] * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.pos[k + 1] < 0.03) {
        this.pos[k + 1] = 0.03;
        this.vel[k + 1] *= -0.3;
      }
      const a = Math.max(0, this.life[i] / this.maxLife[i]);
      this.col[i * 4 + 3] = a;
      this.size[i] = this.life[i] > 0 ? this.base[i] * (0.4 + 0.6 * a) : 0;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = g.attributes.aColor.needsUpdate = g.attributes.aSize.needsUpdate = true;
  }
}

export class DodgeView {
  constructor(container, { onFallback } = {}) {
    this.container = container;
    this.effects = true;
    this.time = 0;
    this.shake = 0;
    this.flash = 0;
    this.cine = null;
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: !!window.__voltCapture });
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
    const pm = new THREE.PMREMGenerator(r);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.18;
    scene.fog = new THREE.Fog(0x05080c, 40, 110);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
    this.camPos = new THREE.Vector3(0, 11, 21);
    this.camLook = new THREE.Vector3(0, 0.8, 0);
    this.hemi = new THREE.HemisphereLight(0xbfd2ff, 0x101010, 0.55);
    scene.add(this.hemi);
    const key = (this.key = new THREE.DirectionalLight(0xffffff, 2.2));
    key.position.set(-6, 18, 10);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -18, right: 18, top: 12, bottom: -12, near: 1, far: 60 });
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    scene.add(key);
    this.rims = [new THREE.PointLight(0xffffff, 30, 30, 1.8), new THREE.PointLight(0xffffff, 30, 30, 1.8)];
    this.rims[0].position.set(-12, 6, -6);
    this.rims[1].position.set(12, 6, -6);
    scene.add(...this.rims);
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.45, 0.4, 0.9);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.particles = new Particles(scene);
    this.ball = makeBall();
    scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.32, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2;
    scene.add(this.ballShadow);
    this.shards = [];
    this.fx = [];
    this.ice = new Map();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(container);
  }

  resize() {
    if (this.fallback) return;
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.particles.mat.uniforms.scale.value = h * this.renderer.getPixelRatio() * 0.5;
    this.aspect = w / h;
  }

  setEffects(on) {
    this.effects = on;
    if (this.fallback) return;
    this.renderer.shadowMap.enabled = on;
    this.key.castShadow = on;
    this.renderer.setPixelRatio(on ? Math.min(window.devicePixelRatio || 1, 2) : 1);
    this.resize();
  }

  /** Build the arena and both teams for a match. */
  load(match) {
    if (this.fallback) return;
    this.match = match;
    if (this.arena) this.scene.remove(this.arena);
    if (this.actors) for (const a of this.actors) this.scene.remove(a.root);
    for (const s of this.shards) this.scene.remove(s);
    this.shards = [];
    for (const f of this.fx) this.scene.remove(f.obj);
    this.fx = [];
    for (const m of this.ice.values()) this.scene.remove(m);
    this.ice.clear();
    const [tl, tr] = match.teams.map((t) => t.def);
    const arenaKey = tr.id; // you play in the opponent's house
    this.arena = makeArena(arenaKey, tl, tr);
    this.scene.add(this.arena);
    const th = ARENAS[arenaKey];
    this.scene.fog.color.set(th.fog);
    this.rims[0].color.set(tl.glow);
    this.rims[1].color.set(tr.glow);
    this.actors = match.players.map((p) => {
      const team = match.teams[p.side].def;
      const a = makeAthlete(team, p.def);
      this.scene.add(a.root);
      a.yaw = p.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      a.dissolve = 0;
      return a;
    });
    this.snap();
  }

  // ---------------------------------------------------------------- events
  handle(ev) {
    if (this.fallback || !this.match) return;
    const m = this.match;
    const P = this.particles;
    const teamOf = (id) => m.teams[m.players[id].side].def;
    switch (ev.type) {
      case "throw": {
        const p = m.players[ev.id];
        const c = ev.superId ? SUPER_COLOR[ev.superId] : teamOf(ev.id).glow;
        P.burst(p.x + p.face * 0.6, p.y + 1.5, p.z, c, ev.superId ? 80 : 18, ev.superId ? 7 : 3, 0.5, 0.25, { mix: 0.5, grav: 0 });
        if (ev.superId) {
          this.shake = 0.35;
          this.flash = 0.9;
          this.flashColor = c;
          this.ring(p.x, p.y + 1.4, p.z, c, 5, 0.5, true);
        }
        break;
      }
      case "superStart": {
        const p = m.players[ev.id];
        this.cine = { kind: "super", id: ev.id, t: 0, dur: 0.7, color: SUPER_COLOR[ev.superId] };
        P.burst(p.x, 0.2, p.z, SUPER_COLOR[ev.superId], 60, 4, 0.8, 0.3, { up: 3, grav: 0 });
        break;
      }
      case "hit": {
        const sup = ev.kind === "super";
        const c = ev.superId ? SUPER_COLOR[ev.superId] : 0xffffff;
        P.burst(ev.x, ev.y, ev.z, c, sup ? 120 : 40, sup ? 9 : 5, 0.7, sup ? 0.35 : 0.24, { mix: 0.6 });
        P.burst(ev.x, ev.y, ev.z, 0xffffff, 16, 10, 0.25, 0.2, { grav: 0 });
        this.ring(ev.x, ev.y, ev.z, c, sup ? 5 : 2.4, sup ? 0.6 : 0.35, true);
        this.shake = Math.max(this.shake, sup ? 0.6 : 0.22);
        if (sup) {
          this.flash = 0.7;
          this.flashColor = c;
        }
        if (ev.superId === "lance") this.bolt(ev.x, ev.y + 4, ev.z, ev.x, ev.y, ev.z, 0xf3ff45, 0.35);
        if (ev.superId === "comet") this.freeze(ev.id, 1.4);
        break;
      }
      case "blast":
        P.burst(ev.x, 0.6, ev.z, SUPER_COLOR[ev.superId] || 0xff7a2a, 160, 11, 0.9, 0.42, { mix: 0.5, up: 2 });
        this.ring(ev.x, 0.06, ev.z, SUPER_COLOR[ev.superId] || 0xff7a2a, 7, 0.6, false);
        this.shake = 0.7;
        this.flash = 0.6;
        this.flashColor = 0xff7a2a;
        break;
      case "catch": {
        const p = m.players[ev.id];
        P.burst(p.x + p.face * 0.4, p.y + 1.3, p.z, ev.perfect ? 0xffffff : teamOf(ev.id).glow, ev.perfect ? 60 : 24, ev.perfect ? 6 : 3, 0.5, 0.25, { mix: 0.4 });
        if (ev.perfect) this.ring(p.x + p.face * 0.4, p.y + 1.3, p.z, 0xffffff, 2.5, 0.35, true);
        break;
      }
      case "dodged":
        P.burst(m.players[ev.id].x, 1, m.players[ev.id].z, 0x9fe8ff, 14, 3, 0.4, 0.18, { grav: 0 });
        break;
      case "ko": {
        const p = m.players[ev.id];
        P.burst(p.x, 1.1, p.z, teamOf(ev.id).glow, 140, 7, 1.2, 0.32, { mix: 0.5, up: 2 });
        this.cine = { kind: "ko", id: ev.id, t: 0, dur: 0.9 };
        this.shake = 0.5;
        break;
      }
      case "phaseHop":
        this.ring(ev.from.x, ev.from.y, ev.from.z, 0xa66bff, 1.6, 0.35, true);
        this.ring(ev.to.x, ev.to.y, ev.to.z, 0xc9a6ff, 1.6, 0.35, true);
        P.burst(ev.to.x, ev.to.y, ev.to.z, 0xa66bff, 30, 4, 0.4, 0.22, { grav: 0 });
        break;
      case "cometGo":
        P.burst(ev.x, ev.y, ev.z, 0xdff8ff, 50, 6, 0.5, 0.25, { grav: 0 });
        this.ring(ev.x, ev.y, ev.z, 0x9ff3ff, 3, 0.4, true);
        break;
      case "crusherDive":
        this.ring(ev.x, ev.y, ev.z, 0xff8a1f, 2.5, 0.3, true);
        break;
      case "bounce":
        if (ev.v > 4) P.burst(ev.x, 0.1, ev.z, 0xffffff, 8, 2, 0.3, 0.15, { hemi: true });
        break;
      case "land":
        P.burst(m.players[ev.id].x, 0.05, m.players[ev.id].z, 0xbfc8d0, 8, 1.5, 0.35, 0.18, { hemi: true, grav: 0 });
        break;
      default:
        break;
    }
  }

  ring(x, y, z, color, max, life, face) {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    mesh.position.set(x, y, z);
    if (face) mesh.lookAt(this.camera.position);
    else mesh.rotation.x = -Math.PI / 2;
    this.scene.add(mesh);
    this.fx.push({ obj: mesh, life, total: life, kind: "ring", max });
  }

  bolt(x0, y0, z0, x1, y1, z1, color, life = 0.12, w = 0.05) {
    const pts = [new THREE.Vector3(x0, y0, z0)];
    const n = 9;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      pts.push(new THREE.Vector3(lerp(x0, x1, t) + (Math.random() - 0.5) * 0.7, lerp(y0, y1, t) + (Math.random() - 0.5) * 0.7, lerp(z0, z1, t) + (Math.random() - 0.5) * 0.7));
    }
    pts.push(new THREE.Vector3(x1, y1, z1));
    const path = new THREE.CurvePath();
    for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(path, 20, w, 4, false), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.scene.add(mesh);
    this.fx.push({ obj: mesh, life, total: life, kind: "bolt" });
  }

  freeze(id, dur) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 1), new THREE.MeshPhysicalMaterial({ color: 0xbff4ff, transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0, emissive: 0x3fbfff, emissiveIntensity: 0.4, flatShading: true }));
    m.scale.set(0.9, 1.25, 0.9);
    this.scene.add(m);
    this.ice.set(id, m);
    m.userData.life = dur;
  }

  // ---------------------------------------------------------------- frame
  update(dt) {
    if (this.fallback || !this.match) return;
    dt = Math.max(0, dt);
    this.time += dt;
    const m = this.match;
    const t = this.time;
    this.match.players.forEach((p, i) => this.pose(p, this.actors[i], dt));
    this.updateBall(dt);
    for (const [id, ice] of this.ice) {
      const p = m.players[id];
      ice.userData.life -= dt;
      ice.position.set(p.x, p.y + 1.05, p.z);
      ice.rotation.y += dt * 0.5;
      ice.material.opacity = Math.max(0, Math.min(0.45, ice.userData.life));
      if (ice.userData.life <= 0) {
        this.particles.burst(p.x, 1, p.z, 0xdff8ff, 40, 4, 0.6, 0.2);
        this.scene.remove(ice);
        this.ice.delete(id);
      }
    }
    // fx lifetimes
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.life -= dt;
      const k = 1 - f.life / f.total;
      if (f.kind === "ring") {
        f.obj.scale.setScalar(0.2 + k * f.max);
        f.obj.material.opacity = Math.max(0, 1 - k) * 0.9;
      } else f.obj.material.opacity = Math.max(0, f.life / f.total) * (Math.random() < 0.3 ? 0.4 : 1);
      if (f.life <= 0) {
        this.scene.remove(f.obj);
        f.obj.geometry.dispose();
        this.fx.splice(i, 1);
      }
    }
    // arena life: crowd wave, laser shimmer, spotlights
    const A = this.arena.userData;
    const m4 = new THREE.Matrix4();
    const hype = Math.min(1, (this.hype || 0) + 0.15);
    A.seats.forEach((s, i) => {
      const jump = Math.max(0, Math.sin(t * 6 + s.ph + s.x * 0.15)) * 0.25 * hype;
      m4.makeTranslation(s.x, s.y + jump, s.z);
      A.crowd.setMatrixAt(i, m4);
    });
    A.crowd.instanceMatrix.needsUpdate = true;
    this.hype = Math.max(0, (this.hype || 0) - dt * 0.4);
    A.laser.material.opacity = 0.06 + Math.sin(t * 8) * 0.02;
    A.beams.forEach((b, i) => {
      b.rotation.z = Math.sin(t * 0.6 + i) * 0.35;
      b.material.opacity = 0.04 + (this.flash || 0) * 0.06;
    });
    this.particles.update(dt);
    this.updateCamera(dt);
    this.flash = Math.max(0, this.flash - dt * 1.8);
    this.bloom.strength = (this.effects ? 0.45 : 0.35) + this.flash * 0.7;
  }

  pose(p, a, dt) {
    const R = a.rig;
    const t = p.anim;
    a.root.position.set(p.x, p.y, p.z);
    // Face the way they're heading. Side-on poses tilt a little toward the camera so the face still reads.
    let want = Number.isFinite(p.heading) ? p.heading : p.face > 0 ? Math.PI / 2 : -Math.PI / 2;
    if (Math.abs(Math.cos(want)) < 0.4) want = (want >= 0 ? 1 : -1) * (Math.PI / 2) * 0.78;
    a.yaw = lerpAngle(a.yaw, want, Math.min(1, dt * 10));
    a.body.rotation.set(0, a.yaw, 0);
    const reset = () => {
      R.hips.position.y = 0.98;
      R.hips.rotation.set(0, 0, 0);
      R.torso.rotation.set(0, 0, 0);
      R.head.rotation.set(0, 0, 0);
      for (const arm of R.arms) {
        arm.shoulder.rotation.set(0, 0, arm.s * 0.18);
        arm.elbow.rotation.set(-0.35, 0, 0);
      }
      for (const l of R.legs) {
        l.hip.rotation.set(0, 0, 0);
        l.knee.rotation.set(0, 0, 0);
      }
      a.root.rotation.set(0, 0, 0);
    };
    reset();
    const throwArm = R.arms[1], offArm = R.arms[0];
    switch (p.ko ? "ko" : p.state) {
      case "run": {
        const sp = p.dashing ? 15 : 11, sw = p.dashing ? 1.0 : 0.75;
        for (const l of R.legs) {
          const ph = Math.sin(t * sp + (l.s > 0 ? 0 : Math.PI));
          l.hip.rotation.x = ph * sw;
          l.knee.rotation.x = Math.max(0, -ph) * 1.3 + 0.2;
        }
        for (const arm of R.arms) arm.shoulder.rotation.x = -Math.sin(t * sp + (arm.s > 0 ? 0 : Math.PI)) * sw * 0.9;
        R.torso.rotation.x = p.dashing ? 0.45 : 0.2;
        R.hips.position.y = 0.98 + Math.abs(Math.sin(t * sp)) * 0.05;
        if (p.dashing && Math.random() < 0.6) this.particles.emit(p.x, 0.1, p.z, -p.face * 2, 0.4, 0, new THREE.Color(this.match.teams[p.side].def.glow), 0.2, 0.35, 0);
        break;
      }
      case "throw":
      case "super": {
        const sup = p.state === "super";
        const wind = p.windup >= 0 ? Math.min(1, p.t / Math.max(0.05, p.windup)) : 0;
        const rel = p.windup < 0 ? Math.min(1, p.t / 0.2) : 0;
        if (p.windup >= 0) {
          throwArm.shoulder.rotation.set(-2.6 * wind, 0, -0.4 * wind);
          throwArm.elbow.rotation.x = -1.4 * wind;
          R.torso.rotation.y = -0.7 * wind;
          R.torso.rotation.x = -0.15 * wind;
          offArm.shoulder.rotation.x = -1.0 * wind;
          if (sup) {
            R.hips.position.y = 0.98 - 0.15 * wind;
            R.torso.rotation.y = -1.2 * wind - Math.sin(t * 30) * 0.05;
          }
        } else {
          throwArm.shoulder.rotation.set(-1.2 + rel * 0.8, 0, 0.2);
          throwArm.elbow.rotation.x = -0.1;
          R.torso.rotation.y = 0.55 * (1 - rel * 0.5);
          R.torso.rotation.x = 0.35 * (1 - rel);
          R.legs[1].hip.rotation.x = -0.6 * (1 - rel);
          R.legs[0].hip.rotation.x = 0.4 * (1 - rel);
        }
        break;
      }
      case "catch":
      case "catchHold":
        for (const arm of R.arms) {
          arm.shoulder.rotation.set(-1.35, 0, -arm.s * 0.35);
          arm.elbow.rotation.x = p.state === "catchHold" ? -1.2 : -0.4;
        }
        R.torso.rotation.x = p.state === "catchHold" ? 0.3 : 0.1;
        R.hips.position.y = 0.92;
        for (const l of R.legs) l.knee.rotation.x = 0.4;
        break;
      case "dodge": {
        const k = Math.sin(Math.min(1, p.dodgeT / 0.42) * Math.PI);
        R.hips.position.y = 0.98 - 0.45 * k;
        R.torso.rotation.x = 0.7 * k;
        R.torso.rotation.z = 0.5 * k * p.face;
        for (const l of R.legs) {
          l.hip.rotation.x = -0.9 * k;
          l.knee.rotation.x = 1.6 * k;
        }
        for (const arm of R.arms) arm.shoulder.rotation.x = -0.6 * k;
        break;
      }
      case "hit":
        R.torso.rotation.x = -0.6;
        R.head.rotation.x = -0.4;
        for (const arm of R.arms) arm.shoulder.rotation.set(-0.5, 0, arm.s * 1.2);
        a.root.rotation.z = p.face * 0.25;
        break;
      case "down": {
        const k = Math.min(1, p.t / 0.25), up = p.stun < 0.3 ? 1 - p.stun / 0.3 : 0;
        a.root.rotation.z = p.face * (Math.PI / 2) * k * (1 - up);
        R.hips.position.y = 0.98 - 0.6 * k * (1 - up);
        for (const arm of R.arms) arm.shoulder.rotation.set(-0.3, 0, arm.s * 1.6);
        break;
      }
      case "ko": {
        const k = Math.min(1, p.t / 0.6);
        a.root.rotation.z = p.face * (Math.PI / 2) * k;
        R.hips.position.y = 0.98 - 0.6 * k;
        for (const arm of R.arms) arm.shoulder.rotation.set(-0.3, 0, arm.s * 2);
        // dissolve into particles
        if (p.t > 0.9) {
          a.dissolve = Math.min(1, (p.t - 0.9) / 1.1);
          if (Math.random() < 0.8) this.particles.emit(p.x + (Math.random() - 0.5), 0.3 + Math.random() * 0.6, p.z + (Math.random() - 0.5) * 0.6, 0, 1.5 + Math.random(), 0, new THREE.Color(this.match.teams[p.side].def.glow), 0.18, 0.8, 0);
        }
        break;
      }
      case "win": {
        const j = Math.abs(Math.sin(t * 5));
        R.hips.position.y = 0.98 + j * 0.2;
        for (const arm of R.arms) arm.shoulder.rotation.set(-2.9, 0, arm.s * 0.3);
        break;
      }
      default: {
        // idle: ready stance with breathing
        const b = Math.sin(t * 3) * 0.02;
        R.hips.position.y = 0.94 + b;
        for (const l of R.legs) {
          l.hip.rotation.x = -0.25;
          l.knee.rotation.x = 0.45;
        }
        R.torso.rotation.x = 0.18;
        for (const arm of R.arms) arm.shoulder.rotation.x = p.holding ? -0.9 : -0.5;
      }
    }
    if (p.air && !p.ko && p.state !== "throw" && p.state !== "super") {
      for (const l of R.legs) {
        l.hip.rotation.x = -0.9;
        l.knee.rotation.x = 1.5;
      }
    }
    if (p.holding && !["throw", "super"].includes(p.state)) {
      throwArm.shoulder.rotation.x = -0.9;
      throwArm.elbow.rotation.x = -1.1;
    }
    // super aura
    const sup = p.state === "super" && p.windup >= 0;
    a.aura.material.opacity += ((sup ? 0.45 : this.match.teams[p.side].meter >= 100 && p.holding ? 0.12 : 0) - a.aura.material.opacity) * Math.min(1, dt * 10);
    a.aura.rotation.y += dt * 4;
    if (sup && Math.random() < 0.9) this.particles.emit(p.x + (Math.random() - 0.5) * 1.2, 0.1, p.z + (Math.random() - 0.5) * 1.2, 0, 3 + Math.random() * 2, 0, new THREE.Color(SUPER_COLOR[this.match.teams[p.side].def.super.id]), 0.25, 0.6, 0);
    if (R.head.userData.halo) R.head.userData.halo.rotation.z += dt * 2;
    // controlled marker + invulnerability blink
    const controlled = this.match.human === p.side && this.match.controlled === p.id;
    a.ring.material.opacity = p.ko ? 0 : controlled ? 0.95 : 0.35;
    a.ring.scale.setScalar(controlled ? 1.25 + Math.sin(this.time * 8) * 0.08 : 1);
    a.root.visible = !p.gone && !(p.invuln > 0 && !p.ko && Math.floor(this.time * 20) % 2 === 0);
    const fade = 1 - (a.dissolve || 0);
    if (a.dissolve > 0) a.root.scale.setScalar(Math.max(0.01, fade));
  }

  updateBall(dt) {
    const m = this.match, b = m.ball, B = this.ball, U = B.userData;
    B.visible = true;
    B.position.set(b.x, b.y, b.z);
    const flying = b.state === "flight";
    const sup = flying && b.kind === "super";
    const col = new THREE.Color(sup ? SUPER_COLOR[b.superId] : b.team >= 0 && (flying || b.state === "held") ? m.teams[b.team].def.glow : 0xffffff);
    U.core.material.emissive.copy(col);
    U.halo.material.color.copy(col);
    U.light.color.copy(col);
    U.halo.scale.setScalar(sup ? 2.6 + Math.sin(this.time * 30) * 0.3 : flying ? 1.7 : 1.3);
    U.light.intensity = sup ? 10 : flying ? 5 : 2.5;
    U.core.rotation.x += dt * (flying ? 25 : 3);
    U.core.rotation.z += dt * (flying ? 12 : 1);
    // phase shot flicker
    if (b.superId === "phase" && flying) B.visible = Math.random() < 0.55;
    this.ballShadow.position.set(b.x, 0.02, b.z);
    this.ballShadow.scale.setScalar(Math.max(0.3, 1 - b.y * 0.1));
    // trails
    if (flying) {
      const n = sup ? 6 : 2;
      for (let i = 0; i < n; i++) this.particles.emit(b.x + (Math.random() - 0.5) * 0.2, b.y + (Math.random() - 0.5) * 0.2, b.z + (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, col, sup ? 0.5 : 0.28, sup ? 0.45 : 0.25, 0);
      if (b.superId === "lance" && this.effects) {
        for (let k = 0; k < 2; k++) this.bolt(b.x, b.y, b.z, b.x - b.vx * 0.06 + (Math.random() - 0.5) * 1.5, b.y + (Math.random() - 0.5) * 1.5, b.z + (Math.random() - 0.5) * 1.5, 0xf3ff45, 0.06, 0.03);
        if (Math.random() < 0.25) this.bolt(b.x, b.y, b.z, b.x + (Math.random() - 0.5) * 2, 0.02, b.z + (Math.random() - 0.5) * 2, 0xffffff, 0.08, 0.025);
      }
      if (b.superId === "nova") this.particles.burst(b.x, b.y, b.z, Math.random() < 0.5 ? 0xff5a1f : 0xffc531, 4, 2, 0.4, 0.45, { grav: 2 });
      if (b.superId === "comet") this.particles.burst(b.x, b.y, b.z, 0xdff8ff, b.cometHold > 0 ? 6 : 3, b.cometHold > 0 ? 3 : 1.5, 0.5, 0.3, { grav: 0 });
      if (b.superId === "crusher") {
        const a = this.time * 20;
        this.particles.emit(b.x + Math.cos(a) * 0.7, b.y + Math.sin(a) * 0.7, b.z, 0, 0, 0, new THREE.Color(0xff8a1f), 0.3, 0.3, 0);
      }
    }
    // prism shards
    while (this.shards.length < b.decoys.length) {
      const s = makeShard(this.shards.length % 2 ? 0x4ff3ff : 0xff4fd8);
      this.scene.add(s);
      this.shards.push(s);
    }
    this.shards.forEach((s, i) => {
      const d = b.decoys[i];
      s.visible = !!(d && d.alive && flying);
      if (!s.visible) return;
      s.position.set(d.x, d.y, d.z);
      s.rotation.y += dt * 12;
      this.particles.emit(d.x, d.y, d.z, 0, 0, 0, new THREE.Color(i % 2 ? 0x4ff3ff : 0xff4fd8), 0.35, 0.3, 0);
    });
    if (!b.decoys.length) for (const s of this.shards) s.visible = false;
  }

  updateCamera(dt) {
    const m = this.match, b = m.ball, cam = this.camera;
    const portrait = (this.aspect || 1.6) < 1;
    const des = new THREE.Vector3(), look = new THREE.Vector3();
    const follow = portrait ? 0.75 : 0.55;
    const fx = THREE.MathUtils.clamp(b.x * follow, -8, 8);
    if (this.cine && this.cine.t < this.cine.dur) {
      this.cine.t += dt;
      const p = m.players[this.cine.id];
      const k = Math.sin(Math.min(1, this.cine.t / this.cine.dur) * Math.PI);
      des.set(lerp(fx, p.x * 0.8, k), lerp(11, 4.2, k), lerp(21, 9.5, k));
      look.set(lerp(fx * 0.9, p.x, k), lerp(0.8, 1.3, k), lerp(0, p.z, k));
      cam.fov = lerp(38, 42, k);
    } else {
      this.cine = null;
      if (this.attract) {
        const a = this.time * 0.12;
        des.set(Math.sin(a) * 6, 9, 21 + Math.cos(a) * 1.5);
        look.set(Math.sin(a) * 2, 0.8, 0);
      } else if (portrait) {
        des.set(fx, 20, 22);
        look.set(fx, 0, 0.5);
      } else {
        des.set(fx, 8.2, 16.5);
        look.set(fx * 0.95, 0.9, 0.4);
      }
      cam.fov = portrait ? 52 : 42;
    }
    const k = Math.min(1, dt * (this.cine ? 8 : 4));
    this.camPos.lerp(des, k);
    this.camLook.lerp(look, k);
    cam.position.copy(this.camPos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 1.8);
      const s = this.shake * this.shake * 0.8;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
    }
    cam.lookAt(this.camLook);
    cam.updateProjectionMatrix();
  }

  snap() {
    this.updateCamera(10);
  }

  toScreen(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    const el = this.renderer.domElement;
    return { x: ((v.x + 1) / 2) * el.clientWidth, y: ((1 - v.y) / 2) * el.clientHeight, visible: v.z < 1 };
  }

  render() {
    if (this.fallback || !this.match) return;
    if (this.effects) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
