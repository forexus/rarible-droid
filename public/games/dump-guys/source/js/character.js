import * as THREE from 'three';
import { G, clamp, damp, angDiff } from './util.js';
import { skinTex } from './fx.js';

// ---------- Shared geometry ----------
const PROFILE = [[0, 0], [0.34, 0.0], [0.47, 0.05], [0.54, 0.18], [0.56, 0.36], [0.54, 0.56], [0.48, 0.76], [0.38, 0.93], [0.24, 1.05], [0.1, 1.12], [0, 1.14]];
const bodyGeo = new THREE.LatheGeometry(PROFILE.map((p) => new THREE.Vector2(p[0], p[1])), 40);
bodyGeo.computeVertexNormals();
const sphereGeo = new THREE.SphereGeometry(1, 20, 14);
const lowSphere = new THREE.SphereGeometry(1, 12, 8);
const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.15 });
const pupilMat = new THREE.MeshStandardMaterial({ color: '#111111', roughness: 0.1 });
const shineMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
const cheekMat = new THREE.MeshBasicMaterial({ color: '#ff7aa8', transparent: true, opacity: 0.55 });
const mouthMat = new THREE.MeshBasicMaterial({ color: '#2a1020' });
const mouthGeo = new THREE.TorusGeometry(0.07, 0.022, 6, 12, Math.PI);
export function radiusAt(y) {
  for (let i = 1; i < PROFILE.length; i++) {
    if (PROFILE[i][1] >= y) {
      const a = PROFILE[i - 1], b = PROFILE[i];
      const t = (y - a[1]) / Math.max(1e-5, b[1] - a[1]);
      return a[0] + (b[0] - a[0]) * t;
    }
  }
  return 0;
}

export const HATS = ['none', 'disc', 'fin', 'halo', 'antenna', 'horns', 'crest', 'ears'];
export const PATTERNS = ['plain', 'stripes', 'dots', 'zigzag', 'half', 'checker', 'stars'];

const darkMetal = new THREE.MeshStandardMaterial({ color: '#0d121c', roughness: 0.25, metalness: 0.8 });
const glowMat = (c, k = 2.4) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false });
function makeHat(type, color) {
  const g = new THREE.Group();
  if (type === 'disc') {
    // identity disc mounted on the back
    const d = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.05, 32), darkMetal); body.rotation.x = Math.PI / 2; d.add(body);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 8, 40), glowMat(color)); d.add(ring);
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.07, 20), glowMat(color, 1.6)); core.position.z = -0.03; core.rotation.y = Math.PI; d.add(core);
    d.position.set(0, -0.42, -0.5); g.add(d); g.userData.disc = ring;
  } else if (type === 'fin') {
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.5), darkMetal); f.position.set(0, 0.06, -0.05); g.add(f);
    const e = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.52), glowMat(color)); e.position.set(0, 0.18, -0.05); g.add(e);
  } else if (type === 'halo') {
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 8, 40), glowMat(color, 2.8));
    t.rotation.x = Math.PI / 2; t.position.y = 0.26; g.add(t); g.userData.halo = t;
  } else if (type === 'antenna') {
    for (const s of [-1, 1]) {
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.36), darkMetal);
      st.position.set(s * 0.1, 0.16, 0); st.rotation.z = -s * 0.25; g.add(st);
      const ball = new THREE.Mesh(lowSphere, glowMat(color, 3)); ball.scale.setScalar(0.045); ball.position.set(s * 0.145, 0.34, 0); g.add(ball);
    }
  } else if (type === 'horns') {
    for (const s of [-1, 1]) {
      const h = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.3, 4), darkMetal);
      h.position.set(s * 0.17, 0.05, 0.02); h.rotation.z = -s * 0.55; g.add(h);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.1, 4), glowMat(color, 3)); tip.position.set(s * 0.25, 0.17, 0.02); tip.rotation.z = -s * 0.55; g.add(tip);
    }
  } else if (type === 'crest') {
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16 - i * 0.025, 0.1), glowMat(color, 2));
      b.position.set(0, 0.05, 0.12 - i * 0.12); b.rotation.x = -0.35; g.add(b);
    }
  } else if (type === 'ears') {
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.14), darkMetal); e.position.set(s * 0.3, -0.25, 0); g.add(e);
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.16, 0.03), glowMat(color)); l.position.set(s * 0.31, -0.25, 0.05); g.add(l);
    }
  }
  return g;
}

export function makeCrown() {
  const g = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: '#ffcc00', metalness: 0.9, roughness: 0.2, emissive: '#5a3b00', emissiveIntensity: 0.6 });
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.14, 24, 1, true), gold);
  band.material.side = THREE.DoubleSide; g.add(band);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 8), gold);
    sp.position.set(Math.cos(a) * 0.22, 0.15, Math.sin(a) * 0.22); g.add(sp);
    const gem = new THREE.Mesh(lowSphere, new THREE.MeshBasicMaterial({ color: new THREE.Color(['#ff3b3b', '#41c7ff', '#7cf05a'][i % 3]).multiplyScalar(1.6), toneMapped: false }));
    gem.scale.setScalar(0.035); gem.position.set(Math.cos(a) * 0.235, 0, Math.sin(a) * 0.235); g.add(gem);
  }
  return g;
}

function nameSprite(name, isPlayer) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = '700 26px "Orbitron", "Arial Black", sans-serif';
  const w = Math.min(248, g.measureText(name).width + 28);
  const x = (256 - w) / 2;
  g.fillStyle = 'rgba(4,8,16,0.7)'; g.fillRect(x, 12, w, 40);
  g.strokeStyle = isPlayer ? '#fbf000' : 'rgba(255,253,230,0.45)'; g.lineWidth = 3; g.strokeRect(x + 1.5, 13.5, w - 3, 37);
  g.fillStyle = isPlayer ? '#fbf000' : '#fffde6';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(name, 128, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(2.2, 0.55, 1);
  s.renderOrder = 10;
  return s;
}

const shieldMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.FrontSide, toneMapped: false,
  uniforms: { time: { value: 0 }, col: { value: new THREE.Color('#41c7ff') } },
  vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `uniform float time; uniform vec3 col; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.2); float s = 0.5+0.5*sin(time*6.0 + vN.y*12.0); gl_FragColor = vec4(col*(0.5+f*1.4), f*0.6 + 0.04 + s*0.03); }`,
});

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _c = new THREE.Vector3();
const _gv = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

export const PHYS = { run: 8.4, accel: 60, airAccel: 17, jump: 9.4, grav: 27, dive: 10.5, r: 0.42 };

export class Char {
  constructor(o) {
    this.name = o.name;
    this.isPlayer = !!o.isPlayer;
    this.color = o.color; this.pattern = o.pattern || 'plain'; this.accent = o.accent || '#ffffff'; this.hatType = o.hat || 'none';
    this.skill = o.skill ?? 0.7;
    this.team = -1;
    this.root = new THREE.Group();
    this.pos = this.root.position;
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.ctl = { mx: 0, mz: 0, jumpP: false, jump: false, diveP: false, grab: false, specialP: false };
    this.reset();
    this.build();
  }
  reset() {
    this.state = 'normal'; this.stateT = 0;
    this.grounded = false; this.wasGrounded = false; this.coyote = 0;
    this.groundCol = null; this.groundVel = new THREE.Vector3(); this.groundN = new THREE.Vector3(0, 1, 0);
    this.wall = null; this.wallN = new THREE.Vector3(); this.wallQ = new THREE.Vector3();
    this.vel.set(0, 0, 0);
    this.holding = null; this.heldBy = null; this.holdT = 0; this.grabCD = 0;
    this.turbo = 0; this.spring = 0; this.shield = 0; this.invuln = 0;
    this.meter = 0.2;
    this.out = false; this.finished = false; this.qualified = false;
    this.hasTail = false; this.tailCD = 0;
    this.squash = 0; this.squashV = 0; this.phase = 0; this.spin = new THREE.Vector3();
    this.fallVy = 0; this.airT = 0; this.mantleFrom = new THREE.Vector3(); this.mantleTo = new THREE.Vector3();
    this.blinkT = Math.random() * 3;
    this.checkpoint = null;
    this.progress = 0; this.place = 0;
    this.respawnT = 0;
  }
  build() {
    const root = this.root;
    this.tilt = new THREE.Group(); this.tilt.position.y = 0.55; root.add(this.tilt);
    this.inner = new THREE.Group(); this.inner.position.y = -0.55; this.tilt.add(this.inner);
    this.squasher = new THREE.Group(); this.inner.add(this.squasher);
    const tex = skinTex(this.color, this.pattern, this.accent);
    this.skinMat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 1.2, roughness: 0.45, metalness: 0.3 });
    const rimCol = new THREE.Color(this.color);
    this.skinMat.onBeforeCompile = (sh) => {
      sh.uniforms.rimCol = { value: rimCol };
      sh.fragmentShader = 'uniform vec3 rimCol;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
        float rim = pow(1.0 - max(dot(normalize(vNormal), normalize(vViewPosition)), 0.0), 3.0);
        gl_FragColor.rgb += rim * rimCol * 0.6;`);
    };
    const body = new THREE.Mesh(bodyGeo, this.skinMat);
    body.castShadow = true; body.receiveShadow = true;
    this.squasher.add(body);
    const neon = glowMat(this.color, 2.4);
    this.neonMat = neon;
    // waist light ring + crown cap
    const belt = new THREE.Mesh(new THREE.TorusGeometry(radiusAt(0.3) + 0.005, 0.022, 6, 48), neon);
    belt.rotation.x = Math.PI / 2; belt.position.y = 0.3; this.squasher.add(belt);
    const cap = new THREE.Mesh(new THREE.TorusGeometry(radiusAt(1.03) + 0.004, 0.018, 6, 32), neon);
    cap.rotation.x = Math.PI / 2; cap.position.y = 1.03; this.squasher.add(cap);
    // visor: a glowing wraparound band
    const vy = 0.72, vr = radiusAt(vy) + 0.012;
    const visor = new THREE.Mesh(new THREE.CylinderGeometry(vr, radiusAt(vy - 0.13) + 0.012, 0.13, 32, 1, true, -1.0, 2.0), new THREE.MeshBasicMaterial({ color: new THREE.Color('#e8fbff').lerp(new THREE.Color(this.color), 0.35).multiplyScalar(2.6), toneMapped: false, side: THREE.DoubleSide }));
    visor.position.y = vy - 0.065;
    visor.rotation.y = Math.PI / 2 - Math.PI / 2;
    const visorWrap = new THREE.Group(); visorWrap.add(visor); visorWrap.position.y = vy - 0.065; visor.position.y = 0;
    this.squasher.add(visorWrap);
    this.eyes = [visorWrap];
    this.mouth = new THREE.Object3D();
    // arms
    this.arms = [];
    for (const s of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(s * 0.56, 0.48, 0);
      const a = new THREE.Mesh(sphereGeo, darkMetal); a.scale.set(0.1, 0.21, 0.1); a.position.y = -0.14; a.castShadow = true;
      const hand = new THREE.Mesh(lowSphere, neon); hand.scale.setScalar(0.075); hand.position.y = -0.33;
      sh.add(a); sh.add(hand); sh.rotation.z = s * 0.35;
      this.squasher.add(sh); this.arms.push(sh);
    }
    // feet
    this.feet = [];
    const footMat = new THREE.MeshStandardMaterial({ color: '#0d121c', emissive: this.color, emissiveIntensity: 0.6, roughness: 0.3, metalness: 0.7 });
    for (const s of [-1, 1]) {
      const f = new THREE.Mesh(sphereGeo, footMat); f.scale.set(0.15, 0.09, 0.21); f.position.set(s * 0.22, 0.06, 0.04); f.castShadow = true;
      this.inner.add(f); this.feet.push(f);
    }
    // hat
    this.hat = makeHat(this.hatType, this.accent === this.color ? '#ffffff' : this.accent);
    this.hat.position.y = 1.1;
    this.squasher.add(this.hat);
    // tail (hunt)
    this.tail = new THREE.Group();
    const tailMat = glowMat('#fbf000', 2.6);
    for (let i = 0; i < 4; i++) {
      const p = new THREE.Mesh(lowSphere, tailMat); p.scale.setScalar(0.16 - i * 0.025); p.position.set(0, i * 0.12, -i * 0.12); this.tail.add(p);
    }
    this.tail.position.set(0, 0.35, -0.6); this.tail.visible = false;
    this.squasher.add(this.tail);
    // crown (winner)
    this.crown = makeCrown(); this.crown.position.y = 1.22; this.crown.visible = false; this.squasher.add(this.crown);
    // shield bubble
    this.bubble = new THREE.Mesh(sphereGeo, shieldMat); this.bubble.scale.setScalar(1.0); this.bubble.position.y = 0.6; this.bubble.visible = false;
    this.root.add(this.bubble);
    // name
    this.tag = nameSprite(this.name, this.isPlayer);
    this.tag.position.y = 1.95;
    this.root.add(this.tag);
    // team ring
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 6, 32), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }));
    this.ring.rotation.x = Math.PI / 2; this.ring.position.y = 0.05; this.ring.visible = false;
    this.root.add(this.ring);
  }
  setTeam(t, color) {
    this.team = t;
    if (t < 0) { this.ring.visible = false; return; }
    this.ring.visible = true; this.ring.material.color.set(color).multiplyScalar(1.6);
  }
  setTail(v) { this.hasTail = v; this.tail.visible = v; }
  // ---------- light trail ----------
  initTrail() {
    const N = this.isPlayer ? 40 : 26;
    this.trailN = N; this.trailPts = [];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
    const idx = [];
    for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx);
    this.trail = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.trail.frustumCulled = false;
    this.trailCol = new THREE.Color(this.color);
  }
  clearTrail() { if (this.trailPts) this.trailPts.length = 0; }
  removeTrail() { if (this.trail && this.trail.parent) this.trail.parent.remove(this.trail); }
  updateTrail(dt, sp) {
    if (!this.trail) this.initTrail();
    if (this.trail.parent !== G.scene) G.scene.add(this.trail);
    const P = this.trailPts;
    const moving = sp > 3 && !this.finished && this.state !== 'stun';
    const last = P[0];
    if (moving && (!last || last.distanceToSquared(this.pos) > 0.09)) {
      P.unshift(this.pos.clone());
      if (P.length > this.trailN) P.pop();
    } else if (!moving && P.length) {
      this.trailFade = (this.trailFade || 0) + dt;
      if (this.trailFade > 0.03) { P.pop(); this.trailFade = 0; }
    }
    if (last && last.distanceToSquared(this.pos) > 9) P.length = 0;
    const pos = this.trail.geometry.attributes.position, col = this.trail.geometry.attributes.color;
    const n = P.length;
    for (let i = 0; i < this.trailN; i++) {
      const p = P[Math.min(i, n - 1)] || this.pos;
      const k = n > 1 ? Math.max(0, 1 - i / (n - 1)) : 0;
      const hgt = 0.08 + 0.35 * k;
      pos.setXYZ(i * 2, p.x, p.y + 0.06, p.z); pos.setXYZ(i * 2 + 1, p.x, p.y + 0.06 + hgt, p.z);
      const b = i < n ? k * k * 1.6 : 0;
      col.setXYZ(i * 2, this.trailCol.r * b, this.trailCol.g * b, this.trailCol.b * b);
      col.setXYZ(i * 2 + 1, this.trailCol.r * b * 0.3, this.trailCol.g * b * 0.3, this.trailCol.b * b * 0.3);
    }
    pos.needsUpdate = true; col.needsUpdate = true;
  }
  place3(p, yaw = 0) {
    this.clearTrail();
    this.pos.copy(p); this.vel.set(0, 0, 0); this.yaw = yaw; this.root.rotation.y = yaw;
    this.state = 'normal'; this.grounded = false; this.tilt.rotation.set(0, 0, 0);
  }

  // ---------- Simulation ----------
  knock(dir, force, up = 6, time = 1.2) {
    if (this.state === 'out' || this.finished) return false;
    if (this.shield > 0) {
      this.vel.addScaledVector(dir, force * 0.25); this.vel.y = Math.max(this.vel.y, 2);
      G.fx.ring(this.pos.clone().add(_v.set(0, 0.6, 0)), '#41c7ff', 2.5, 0.3);
      return false;
    }
    if (this.invuln > 0) return false;
    this.release();
    if (this.heldBy) this.heldBy.release();
    this.state = 'stun'; this.stateT = 0; this.stunDur = time;
    this.vel.copy(dir).multiplyScalar(force); this.vel.y = Math.max(this.vel.y, up);
    this.grounded = false;
    this.spin.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 14);
    G.fx.stars(this.pos.clone().add(_v.set(0, 1, 0)));
    G.audio.play('bonk', this.audibility());
    this.meter = Math.min(1, this.meter + 0.08);
    if (this.isPlayer) G.fx.shake = Math.max(G.fx.shake, 0.35);
    return true;
  }
  audibility() {
    if (this.isPlayer) return 1;
    if (!G.camera) return 0.3;
    const d = G.camera.position.distanceTo(this.pos);
    return clamp(1.4 - d / 22, 0, 0.8);
  }
  release() {
    if (this.holding) { this.holding.heldBy = null; this.holding = null; this.grabCD = 0.4; }
  }
  startDive() {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const along = this.vel.x * fx + this.vel.z * fz;
    const sp = Math.max(along, PHYS.dive) + (this.turbo > 0 ? 3 : 0);
    if (this.grounded) {
      this.vel.x = fx * sp + this.groundVel.x; this.vel.z = fz * sp + this.groundVel.z; this.vel.y = 2.2;
    } else {
      this.vel.x = fx * sp; this.vel.z = fz * sp; this.vel.y = Math.max(this.vel.y * 0.4 + 2.2, 2.2);
    }
    this.grounded = false;
    this.state = 'dive'; this.stateT = 0;
    this.release();
    this.meter = Math.min(1, this.meter + 0.05);
    G.audio.play('dive', this.audibility());
  }
  startSlam() {
    this.meter = 0;
    this.state = 'slam'; this.stateT = 0;
    this.vel.set(0, this.grounded ? 11 : 4, 0);
    this.grounded = false;
    G.audio.play('jump', this.audibility());
  }
  doSlamImpact() {
    G.audio.play('slam', Math.max(0.4, this.audibility()));
    G.fx.ring(this.pos.clone(), '#ffd400', 9, 0.6);
    G.fx.ring(this.pos.clone(), '#ffffff', 6, 0.45);
    G.fx.parts.emit(this.pos.clone().add(_v.set(0, 0.3, 0)), 40, { color: ['#ffd400', '#ffffff', '#ff8a1f'], speed: 12, up: 0.5, life: 0.6, size: 0.35, glow: 2, grav: -10 });
    G.fx.shake = Math.max(G.fx.shake, this.isPlayer ? 0.8 : 0.3 * this.audibility());
    for (const o of G.chars) {
      if (o === this || o.out || o.finished) continue;
      _v.subVectors(o.pos, this.pos); const d = _v.length();
      if (d < 5.5 && Math.abs(_v.y) < 2.5) {
        _v.y = 0; _v.normalize();
        o.knock(_v, 12 * (1 - d / 7), 8, 1.4);
      }
    }
    if (G.level && G.level.onSlam) G.level.onSlam(this);
  }
  pickup(type) {
    G.audio.play('power', this.isPlayer ? 1 : this.audibility());
    G.fx.sparkle(this.pos.clone().add(_v.set(0, 1, 0)), { turbo: '#ff8a1f', spring: '#7cf05a', shield: '#41c7ff', zap: '#ffd400', slam: '#ff4f9a' }[type]);
    if (type === 'turbo') { this.turbo = 4.5; G.audio.play('turbo', this.audibility()); }
    else if (type === 'spring') this.spring = 7;
    else if (type === 'shield') { this.shield = 7; G.audio.play('shield', this.audibility()); }
    else if (type === 'slam') this.meter = 1;
    else if (type === 'zap') this.zap();
    if (this.isPlayer && G.onPlayerPower) G.onPlayerPower(type);
  }
  zap() {
    // strike the 3 closest opponents within 26m
    const targets = G.chars.filter((o) => o !== this && !o.out && !o.finished && o.state !== 'stun' && (this.team < 0 || o.team !== this.team))
      .map((o) => ({ o, d: o.pos.distanceTo(this.pos) })).filter((x) => x.d < 26).sort((a, b) => a.d - b.d).slice(0, 3);
    G.audio.play('zap', 1);
    targets.forEach((t, i) => {
      setTimeout(() => {
        if (t.o.out) return;
        const top = t.o.pos.clone().add(_v.set((Math.random() - 0.5) * 6, 26, (Math.random() - 0.5) * 6));
        G.fx.lightning(top, t.o.pos.clone().add(_v2.set(0, 0.8, 0)));
        _v.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
        t.o.knock(_v, 4, 9, 1.8);
      }, i * 130);
    });
    if (!targets.length) G.fx.lightning(this.pos.clone().add(_v.set(0, 26, 0)), this.pos.clone().add(_v2.set(3, 0, 3)));
  }

  step(dt) {
    if (this.out || this.finished) return;
    const W = G.world;
    const I = this.ctl;
    this.stateT += dt;
    this.turbo = Math.max(0, this.turbo - dt); this.spring = Math.max(0, this.spring - dt);
    this.shield = Math.max(0, this.shield - dt); this.invuln = Math.max(0, this.invuln - dt);
    this.grabCD = Math.max(0, this.grabCD - dt); this.tailCD = Math.max(0, this.tailCD - dt);
    this.meter = Math.min(1, this.meter + dt * 0.022);
    let mul = (this.turbo > 0 ? 1.42 : 1) * (this.heldBy ? 0.32 : 1) * (this.holding ? 0.55 : 1) * (G.level && G.level.speedMul ? G.level.speedMul : 1);
    const st = this.state;
    const grav = st === 'slam' ? 70 : PHYS.grav;

    if (st === 'normal') {
      const tx = I.mx * PHYS.run * mul, tz = I.mz * PHYS.run * mul;
      const len = Math.hypot(I.mx, I.mz);
      let vx = this.vel.x, vz = this.vel.z;
      if (this.grounded) { vx -= this.groundVel.x; vz -= this.groundVel.z; }
      const acc = (this.grounded ? PHYS.accel : PHYS.airAccel) * dt;
      let dx = tx - vx, dz = tz - vz;
      const dl = Math.hypot(dx, dz);
      // don't kill boosted air momentum unless steering against it
      if (!this.grounded && len < 0.1) { dx *= 0.15; dz *= 0.15; }
      if (dl > acc) { dx *= acc / dl; dz *= acc / dl; }
      vx += dx; vz += dz;
      if (this.grounded) { vx += this.groundVel.x; vz += this.groundVel.z; }
      this.vel.x = vx; this.vel.z = vz;
      if (len > 0.1) this.yaw += angDiff(this.yaw, Math.atan2(I.mx, I.mz)) * Math.min(1, dt * 14);
      if (I.jumpP && (this.grounded || this.coyote > 0) && !this.heldBy) {
        this.vel.y = PHYS.jump * (this.spring > 0 ? 1.55 : 1) + Math.max(0, this.groundVel.y * 0.5);
        this.grounded = false; this.coyote = 0;
        this.squashV = 4;
        G.audio.play('jump', this.audibility());
        if (this.spring > 0) G.fx.parts.emit(this.pos.clone(), 10, { color: '#7cf05a', speed: 3, life: 0.4, glow: 2, size: 0.25 });
      } else if (I.jumpP && this.heldBy && Math.random() < 0.35) {
        this.heldBy.release();
      }
      if (I.diveP && !this.heldBy) this.startDive();
      else if (I.specialP && this.meter >= 1) this.startSlam();
    } else if (st === 'dive') {
      // tiny air steering
      if (!this.grounded) {
        const tx = I.mx, tz = I.mz;
        this.vel.x += tx * dt * 3; this.vel.z += tz * dt * 3;
      } else {
        const f = Math.exp(-5 * dt);
        this.vel.x = (this.vel.x - this.groundVel.x) * f + this.groundVel.x;
        this.vel.z = (this.vel.z - this.groundVel.z) * f + this.groundVel.z;
        if (!this.diveLandT) this.diveLandT = this.stateT;
        if (this.stateT - this.diveLandT > 0.32 || I.jumpP) { this.state = 'getup'; this.stateT = 0; this.diveLandT = 0; }
      }
      if (this.stateT > 2.5) { this.state = 'normal'; this.diveLandT = 0; }
    } else if (st === 'getup') {
      if (this.grounded) {
        const f = Math.exp(-8 * dt);
        this.vel.x = (this.vel.x - this.groundVel.x) * f + this.groundVel.x;
        this.vel.z = (this.vel.z - this.groundVel.z) * f + this.groundVel.z;
      }
      if (this.stateT > 0.22) { this.state = 'normal'; this.stateT = 0; }
    } else if (st === 'stun') {
      if (this.grounded) {
        const f = Math.exp(-4 * dt);
        this.vel.x = (this.vel.x - this.groundVel.x) * f + this.groundVel.x;
        this.vel.z = (this.vel.z - this.groundVel.z) * f + this.groundVel.z;
      }
      if (this.stateT > this.stunDur && (this.grounded || this.stateT > 3)) { this.state = 'getup'; this.stateT = 0; this.invuln = 0.6; }
    } else if (st === 'mantle') {
      const t = Math.min(1, this.stateT / 0.3);
      this.pos.lerpVectors(this.mantleFrom, this.mantleTo, t);
      this.pos.y = this.mantleFrom.y + (this.mantleTo.y - this.mantleFrom.y) * Math.min(1, t * 1.6);
      this.vel.set(0, 0, 0);
      if (t >= 1) { this.state = 'normal'; this.stateT = 0; this.vel.set(Math.sin(this.yaw) * 3, 1, Math.cos(this.yaw) * 3); }
      this.root.rotation.y = this.yaw;
      return;
    } else if (st === 'slam') {
      this.vel.x *= Math.exp(-6 * dt); this.vel.z *= Math.exp(-6 * dt);
      if (this.stateT > 0.25 && this.vel.y > -30) this.vel.y = -30;
    }

    // gravity
    if (!this.grounded || this.vel.y > 0) this.vel.y -= grav * dt;
    if (this.vel.y < -38) this.vel.y = -38;

    // holding: keep partner close
    if (this.holding) {
      const h = this.holding;
      this.holdT += dt;
      _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(1.05).add(this.pos);
      const d = h.pos.distanceTo(this.pos);
      if (!I.grab || this.holdT > 2.4 || d > 2.6 || h.out || h.state === 'stun' || this.state !== 'normal') this.release();
      else { _v.sub(h.pos); _v.y = 0; h.vel.addScaledVector(_v, dt * 25); }
    } else if (I.grab && this.state === 'normal' && this.grabCD <= 0) {
      this.tryGrab();
    }

    // integrate
    const wasGrounded = this.grounded;
    const prevGroundVel = _gv.copy(this.groundVel);
    this.pos.addScaledVector(this.vel, dt);
    this.grounded = false; this.wall = null;
    let newGroundVel = null;
    const radius = PHYS.r;
    const lowProfile = st === 'dive' || st === 'stun' || st === 'slam';
    const offsets = lowProfile ? [0.42] : [0.42, 0.74];
    for (const oy of offsets) {
      _c.set(this.pos.x, this.pos.y + oy, this.pos.z);
      W.sphere(_c, radius, (c, n, pen, q) => {
        if (c.kind === 'hazard') {
          const pv = c.dynamic ? c.pointVel(q, dt, _v2) : _v2.set(0, 0, 0);
          _v.copy(n); _v.y = Math.max(0, _v.y);
          const hv = _v.clone().multiplyScalar(c.force).add(pv.multiplyScalar(0.9));
          const hs = hv.length();
          if (this.knock(hv.normalize(), Math.min(26, hs), 7, 1.1 + Math.random() * 0.4)) {
            c.onTouch && c.onTouch(this, n);
          }
        }
        this.pos.addScaledVector(n, pen);
        _c.addScaledVector(n, pen);
        const vn = this.vel.dot(n);
        if (n.y > 0.55) {
          if (vn < 0) this.vel.addScaledVector(n, -vn);
          this.grounded = true;
          this.groundCol = c;
          this.groundN.copy(n);
          const pv = c.dynamic ? c.pointVel(q, dt, _v2) : _v2.set(0, 0, 0);
          if (c.conveyor) pv.add(c.conveyor);
          newGroundVel = (newGroundVel || new THREE.Vector3()).copy(pv);
          if (c.kind === 'bounce' && this.state !== 'mantle') {
            this.vel.y = c.force; this.grounded = false; this.squashV = 6;
            G.audio.play('boing', this.audibility());
            G.fx.ring(this.pos.clone(), '#7cf05a', 3, 0.35);
            if (this.state === 'dive' || this.state === 'stun') { /* keep */ } else this.state = 'normal';
          }
          if (c.onStand) c.onStand(this, c);
        } else {
          if (vn < 0) this.vel.addScaledVector(n, -vn * (c.kind === 'bumper' ? 0 : 1));
          if (n.y < -0.5) { if (this.vel.y > 0) this.vel.y = 0; }
          else if (!this.wall) { this.wall = c; this.wallN.copy(n); this.wallQ.copy(q); }
          if (c.kind === 'bumper') {
            this.vel.x = n.x * c.force; this.vel.z = n.z * c.force; this.vel.y = Math.max(this.vel.y, 4);
            if (this.state === 'normal') { this.state = 'getup'; this.stateT = -0.2; }
            G.audio.play('boing', this.audibility());
            c.onTouch && c.onTouch(this, n);
          } else if (c.onTouch) c.onTouch(this, n);
        }
      });
    }
    if (this.grounded) {
      if (!wasGrounded) {
        // landing
        const impact = -this.fallVy;
        if (impact > 6) {
          this.squashV = -Math.min(7, impact * 0.35);
          G.audio.play('land', this.audibility() * Math.min(1, impact / 18));
          G.fx.dust(this.pos.clone(), Math.min(10, impact * 0.5) | 0);
        }
        if (impact > 30 && this.state === 'normal') this.knock(_v.set(0, 0, 0), 0, 2, 0.8);
        if (this.state === 'slam') { this.doSlamImpact(); this.state = 'getup'; this.stateT = -0.1; }
      }
      this.groundVel.copy(newGroundVel);
      if (!wasGrounded) {
        // momentum is now relative to ground; nothing to do (vel is world)
      }
      this.coyote = 0.12;
      this.airT = 0;
    } else {
      // ground snap to follow slopes / descending platforms
      if (wasGrounded && this.vel.y <= 0.5 && st !== 'stun') {
        _v.set(this.pos.x, this.pos.y + 0.3, this.pos.z);
        const hit = W.ray(_v, DOWN, 0.75);
        if (hit && hit.n.y > 0.55 && hit.c.kind !== 'hazard' && hit.c.kind !== 'bounce') {
          this.pos.y = hit.p.y; this.grounded = true; this.vel.y = Math.min(this.vel.y, 0);
          this.groundCol = hit.c;
        }
      }
      if (!this.grounded) {
        this.coyote -= dt; this.airT += dt;
        if (wasGrounded) {
          this.groundVel.set(0, 0, 0);
        }
      }
    }
    this.fallVy = this.vel.y;

    // ledge grab / mantle
    if (this.wall && I.grab && (st === 'normal' || (st === 'dive' && !this.grounded)) && this.wall.type === 'box' && this.wall.climbable && this.wall.isUpright() && this.wall.kind === 'solid' && !this.holding) {
      const top = this.wall.topY(this.wallQ);
      const h = top - this.pos.y;
      if (h > 0.35 && h < 2.2 && this.vel.y < 4) {
        _v.copy(this.wallN).multiplyScalar(-0.75); _v.y = 0;
        this.mantleFrom.copy(this.pos);
        this.mantleTo.set(this.pos.x + _v.x, top + 0.02, this.pos.z + _v.z);
        // make sure there's room
        const hit = W.ray(_v2.set(this.mantleTo.x, top + 1.5, this.mantleTo.z), DOWN, 1.6);
        if (hit && hit.c === this.wall) {
          this.state = 'mantle'; this.stateT = 0;
          this.yaw = Math.atan2(-this.wallN.x, -this.wallN.z);
          G.audio.play('grab', this.audibility());
        }
      }
    }
    this.root.rotation.y = this.yaw;
  }

  tryGrab() {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    let best = null, bd = 1.6;
    for (const o of G.chars) {
      if (o === this || o.out || o.finished || o.heldBy || o.state === 'mantle') continue;
      if (this.team >= 0 && o.team === this.team) continue;
      _v.subVectors(o.pos, this.pos);
      if (Math.abs(_v.y) > 1.2) continue;
      _v.y = 0;
      const d = _v.length();
      if (d > bd || d < 0.01) continue;
      if ((_v.x * fx + _v.z * fz) / d < 0.35) continue;
      best = o; bd = d;
    }
    if (best) {
      this.holding = best; best.heldBy = this; this.holdT = 0;
      G.audio.play('grab', Math.max(this.audibility(), best.audibility()));
      this.meter = Math.min(1, this.meter + 0.06);
      if (G.level && G.level.onGrab) G.level.onGrab(this, best);
    }
    this.grabCD = 0.15;
  }

  // ---------- Animation ----------
  animate(dt, t) {
    if (this.out) { this.root.visible = false; if (this.trail) this.trail.visible = false; return; }
    if (this.trail) this.trail.visible = true;
    this.root.visible = true;
    const sp = Math.hypot(this.vel.x - this.groundVel.x, this.vel.z - this.groundVel.z);
    const run = this.grounded && this.state === 'normal' ? clamp(sp / PHYS.run, 0, 1.4) : 0;
    this.phase += dt * (4 + sp * 1.55);
    const s1 = Math.sin(this.phase), c1 = Math.cos(this.phase);
    // spring squash
    const nsub = Math.ceil(dt / (1 / 120));
    for (let k = 0; k < nsub; k++) {
      const h = dt / nsub;
      this.squashV += (-this.squash * 180 - this.squashV * 14) * h;
      this.squash += this.squashV * h;
    }
    const sq = clamp(this.squash, -0.4, 0.4);
    this.squasher.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
    // footsteps
    if (run > 0.3 && Math.sign(s1) !== Math.sign(this.lastS1 || 0)) {
      if (this.isPlayer) G.audio.play('step', 0.6);
      if (Math.random() < 0.3) G.fx.parts.emit(this.pos.clone(), 1, { color: '#ffffff', speed: 1, up: 0.3, life: 0.35, size: 0.2, grav: 1 });
    }
    this.lastS1 = s1;
    let tx = 0, tz = 0, ty = 0, bob = 0;
    const st = this.state;
    if (st === 'dive') { tx = 1.35; }
    else if (st === 'slam') { tx = 0; ty = this.stateT * 25; }
    else if (st === 'stun') {
      if (this.grounded) { tx = -1.45; }
      else { this.tilt.rotation.x += this.spin.x * dt; this.tilt.rotation.z += this.spin.z * dt; }
    } else if (st === 'getup') { tx = 0; }
    else if (st === 'mantle') { tx = 0.5; }
    else {
      tx = run * 0.22 + (this.grounded ? 0 : -clamp(this.vel.y * 0.02, -0.25, 0.2));
      bob = Math.abs(s1) * 0.09 * run;
      tz = -angDiff(this.yaw, this.prevYaw ?? this.yaw) * 3;
    }
    this.prevYaw = this.yaw;
    const k = st === 'stun' && !this.grounded ? 0 : 12;
    if (k) {
      this.tilt.rotation.x = damp(this.tilt.rotation.x % (Math.PI * 2), tx, k, dt);
      this.tilt.rotation.z = damp(this.tilt.rotation.z % (Math.PI * 2), clamp(tz, -0.3, 0.3), k, dt);
    }
    this.tilt.rotation.y = st === 'slam' ? ty : 0;
    this.inner.position.y = -0.55 + bob;
    // feet
    const airTuck = this.grounded ? 0 : 1;
    this.feet[0].position.z = 0.04 + s1 * 0.28 * run; this.feet[1].position.z = 0.04 - s1 * 0.28 * run;
    this.feet[0].position.y = 0.06 + Math.max(0, c1) * 0.16 * run + airTuck * 0.08;
    this.feet[1].position.y = 0.06 + Math.max(0, -c1) * 0.16 * run + airTuck * 0.08;
    // arms
    const grabbing = this.ctl.grab && (st === 'normal');
    for (let i = 0; i < 2; i++) {
      const a = this.arms[i], s = i ? 1 : -1;
      let rx = (i ? -1 : 1) * s1 * 0.9 * run, rz = s * 0.35;
      if (!this.grounded && st === 'normal') { rz = s * (1.6 + Math.sin(t * 20) * 0.3); rx = 0; }
      if (st === 'dive') { rx = -2.8; rz = s * 0.3; }
      if (st === 'stun') { rz = s * (1.2 + Math.sin(t * 25 + i) * 0.6); }
      if (grabbing || this.holding) { rx = -1.5; rz = s * 0.15; }
      if (st === 'mantle') { rx = -2.6; }
      if (this.celebrate) { rx = -2.8 + Math.sin(t * 12 + i * 3) * 0.4; rz = s * 0.4; }
      a.rotation.x = damp(a.rotation.x, rx, 18, dt);
      a.rotation.z = damp(a.rotation.z, rz, 18, dt);
    }
    // blink & face
    this.blinkT -= dt;
    const blink = this.blinkT < 0.1 && this.blinkT > 0;
    if (this.blinkT < 0) this.blinkT = 2 + Math.random() * 4;
    const eyeY = st === 'stun' ? (Math.sin(t * 40) > 0 ? 0.25 : 1) : blink ? 0.15 : 1;
    for (const e of this.eyes) e.scale.y = damp(e.scale.y, eyeY, 40, dt);
    if (this.hat.userData.disc) this.hat.userData.disc.rotation.z += dt * 3;
    this.updateTrail(dt, sp);
    this.mouth.scale.set(1, st === 'stun' || !this.grounded ? 1.8 : 1, 1);
    this.mouth.rotation.z = st === 'stun' ? 0 : Math.PI;
    // extras
    if (this.hat.userData.halo) this.hat.userData.halo.position.y = 0.32 + Math.sin(t * 3) * 0.03;
    this.bubble.visible = this.shield > 0;
    if (this.bubble.visible) { this.bubble.scale.setScalar(1.05 + Math.sin(t * 8) * 0.03); shieldMat.uniforms.time.value = t; if (this.shield < 1.5) this.bubble.visible = Math.sin(t * 30) > 0; }
    if (this.hasTail) this.tail.rotation.y = Math.sin(t * 9) * 0.5;
    if (this.crown.visible) this.crown.rotation.y += dt;
    if (this.turbo > 0 && Math.random() < 0.6) G.fx.parts.emit(this.pos.clone().add(_v.set(0, 0.4, 0)), 1, { color: ['#ff8a1f', '#ffd400'], speed: 1, life: 0.35, size: 0.3, glow: 2.2, grav: 0 });
    if (st === 'dive' && !this.grounded && Math.random() < 0.5) G.fx.parts.emit(this.pos.clone().add(_v.set(0, 0.5, 0)), 1, { color: '#ffffff', speed: 0.5, life: 0.3, size: 0.25, grav: 0 });
    // name tag visibility
    if (G.camera) {
      const d = G.camera.position.distanceTo(this.pos);
      this.tag.visible = this.isPlayer ? !G.hidePlayerTag : d < 30 && d > 2.5;
      this.tag.material.opacity = clamp((30 - d) / 8, 0, 1);
    }
  }
}
