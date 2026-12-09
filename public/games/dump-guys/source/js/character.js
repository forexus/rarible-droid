import * as THREE from 'three';
import { G, clamp, damp, angDiff } from './util.js';
import { skinTex } from './fx.js';
import { model, kitMat, hasModel } from './assets.js';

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

export const HATS = ['none', 'disc', 'fin', 'halo', 'antenna', 'horns', 'crest', 'ears', 'cap', 'tophat', 'prop'];
export const SPECIALS = { slam: 'Dump Slam', dash: 'Comet Dash', vortex: 'Gravity Well' };
export const PATTERNS = ['plain', 'stripes', 'dots', 'zigzag', 'half', 'checker', 'stars'];

const darkMetal = new THREE.MeshStandardMaterial({ color: '#0d121c', roughness: 0.25, metalness: 0.8 });
const glowMat = (c, k = 2.4) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false });
function makeHat(type, material) {
  const g = new THREE.Group();
  if (type !== 'none' && hasModel('Hat_' + type)) g.add(model('Hat_' + type, { material }));
  if (type === 'prop') { const bl = model('Hat_prop_blades', { material }); bl.position.y = 0.28; g.add(bl); g.userData.spin = bl; }
  return g;
}

export function makeCrown() {
  const g = new THREE.Group();
  g.add(model('Crown', { rim: 0.7 }));
  return g;
}

function nameSprite(name, isPlayer) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = '700 26px "Sora", "Arial Black", sans-serif';
  const w = Math.min(248, g.measureText(name).width + 28);
  const x = (256 - w) / 2;
  g.fillStyle = 'rgba(8,12,30,0.72)'; g.beginPath(); g.roundRect ? g.roundRect(x, 12, w, 40, 12) : g.rect(x, 12, w, 40); g.fill();
  g.strokeStyle = isPlayer ? '#fbf000' : 'rgba(122,216,255,0.6)'; g.lineWidth = 3; g.beginPath(); g.roundRect ? g.roundRect(x + 1.5, 13.5, w - 3, 37, 11) : g.rect(x + 1.5, 13.5, w - 3, 37); g.stroke();
  g.fillStyle = isPlayer ? '#fbf000' : '#eaf6ff';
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
  uniforms: { time: { value: 0 }, col: { value: new THREE.Color('#38e8ff') } },
  vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `uniform float time; uniform vec3 col; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.2); float s = 0.5+0.5*sin(time*6.0 + vN.y*12.0); gl_FragColor = vec4(col*(0.5+f*1.4), f*0.6 + 0.04 + s*0.03); }`,
});

const RING_GEO = new THREE.TorusGeometry(0.62, 0.05, 6, 32);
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
    this.special = SPECIALS[o.special] ? o.special : 'slam';
    this.remote = !!o.remote; this.netId = o.netId || null;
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
    this.keys = 0; this.vortexT = 0; this.flashT = 0; this.fxT = 0; this.lastFallT = undefined;
  }
  build() {
    const root = this.root;
    this.tilt = new THREE.Group(); this.tilt.position.y = 0.55; root.add(this.tilt);
    this.inner = new THREE.Group(); this.inner.position.y = -0.55; this.tilt.add(this.inner);
    this.squasher = new THREE.Group(); this.inner.add(this.squasher);
    const tex = skinTex(this.color, this.pattern, this.accent);
    const glow = this.accent === this.color ? '#ffffff' : this.accent;
    this.glow = glow;
    // own material instances, so one character can flash white when hit without touching the others
    this.bodyMat = kitMat({ map: tex, suit: '#ffffff', rim: 0.45, key: false });
    this.kit = kitMat({ suit: this.color, glow, rim: 0.3, key: false });
    const body = model('Body', { material: this.bodyMat }); body.receiveShadow = true;
    this.squasher.add(body);
    this.squasher.add(model('BodyTrim', { material: this.kit, cast: false }));
    const eyes = model('Eyes', { material: this.kit, cast: false });
    const ep = new THREE.Group(); ep.position.y = 0.745; eyes.position.y = -0.745; ep.add(eyes); this.squasher.add(ep);
    this.eyes = [ep];
    this.mouth = new THREE.Object3D();
    this.arms = [];
    for (const s of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(s * 0.56, 0.5, 0);
      sh.add(model('Arm', { material: this.kit, cast: false })); sh.rotation.z = s * 0.35;
      this.squasher.add(sh); this.arms.push(sh);
    }
    this.feet = [];
    for (const s of [-1, 1]) {
      const f = new THREE.Group(); const fm = model('Foot', { material: this.kit, cast: false }); fm.position.y = -0.05; f.add(fm);
      f.position.set(s * 0.22, 0.06, 0.04);
      this.inner.add(f); this.feet.push(f);
    }
    this.hat = makeHat(this.hatType, this.kit);
    this.hat.position.y = 1.1;
    this.squasher.add(this.hat);
    this.tail = new THREE.Group(); this.tail.add(model('Tail', { rim: 0.6 }));
    this.tail.position.set(0, 0.3, -0.5); this.tail.visible = false;
    this.squasher.add(this.tail);
    this.crown = makeCrown(); this.crown.position.y = 1.24; this.crown.visible = false; this.squasher.add(this.crown);
    // shield bubble
    this.bubble = new THREE.Mesh(sphereGeo, shieldMat); this.bubble.scale.setScalar(1.0); this.bubble.position.y = 0.6; this.bubble.visible = false;
    this.root.add(this.bubble);
    // name
    this.tag = nameSprite(this.name, this.isPlayer);
    this.tag.position.y = 1.95;
    this.root.add(this.tag);
    // team ring
    this.ring = new THREE.Mesh(RING_GEO, new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }));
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
  /**
   * Online: I hit someone else's character. Their own machine decides what really happens, but waiting for
   * its answer makes hits feel late, so show the knock-back at once and let the real state take over after.
   */
  predictKnock(dir, force, up) {
    if (this.pred && this.pred.t > 0.25) return;
    if (this.shield > 0) { G.fx.shieldHit(this.pos.clone().add(_v.set(0, 0.6, 0))); return; }
    this.pred = { t: 0.55, v: new THREE.Vector3().copy(dir).multiplyScalar(force), floor: this.pos.y };
    this.pred.v.y = Math.max(this.pred.v.y, up);
    this.state = 'stun'; this.stateT = 0; this.stunDur = 1.2; this.flashT = 0.16;
    this.spin.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 14);
    G.fx.stars(this.pos.clone().add(_v.set(0, 1, 0)));
    G.audio.play('bonk', this.audibility());
  }
  knock(dir, force, up = 6, time = 1.2) {
    if (this.state === 'out' || this.finished) return false;
    if (this.remote) { if (G.net) { G.net.knock(this, dir, force, up, time); this.predictKnock(dir, force, up); } return true; }
    if (this.shield > 0) {
      this.vel.addScaledVector(dir, force * 0.25); this.vel.y = Math.max(this.vel.y, 2);
      G.fx.shieldHit(this.pos.clone().add(_v.set(0, 0.6, 0)));
      return false;
    }
    if (this.invuln > 0) return false;
    this.release();
    if (this.heldBy) this.heldBy.release();
    this.state = 'stun'; this.stateT = 0; this.stunDur = time; this.flashT = 0.16; this.vortexT = 0;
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
  startSpecial() {
    if (this.special === 'dash') this.startDash();
    else if (this.special === 'vortex') this.startVortex();
    else this.startSlam();
    if (G.net && !this.remote) G.net.event('sp', [this.netId, this.special]);
  }
  // Dump Slam: leap, then crash down in a shockwave.
  startSlam() {
    this.meter = 0;
    this.state = 'slam'; this.stateT = 0;
    this.vel.set(0, this.grounded ? 11 : 4, 0);
    this.grounded = false;
    G.fx.ring(this.pos.clone(), '#fbf000', 2.6, 0.3);
    G.audio.play('charge', this.audibility());
  }
  doSlamImpact() {
    const big = this.isPlayer ? 1 : 0.5 * this.audibility();
    G.audio.play('slam', Math.max(0.4, this.audibility()));
    G.fx.slamImpact(this.pos.clone(), big);
    if (G.net && !this.remote) G.net.event('fx', ['slam', this.pos.x, this.pos.y, this.pos.z]);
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
  // Comet Dash: a burst straight ahead that bowls rivals over. Also a handy gap-crosser.
  startDash() {
    this.meter = 0; this.release();
    this.state = 'dash'; this.stateT = 0; this.dashHit = new Set();
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.vel.set(fx * 24, Math.max(this.vel.y * 0.2, 1.2), fz * 24);
    this.grounded = false; this.invuln = 0.6;
    G.fx.dashStart(this, this.glow);
    G.audio.play('dash', this.audibility());
  }
  // Gravity Well: drags nearby rivals in for a moment, then blasts them away.
  startVortex() {
    this.meter = 0; this.vortexT = 1.3; this.invuln = 1.5;
    G.fx.vortex(this, 1.3, 8, '#b48cff');
    G.audio.play('vortex', this.audibility());
  }
  /** Runs for the caster on every client, but only ever moves characters that client owns. */
  tickVortex(dt) {
    if (this.vortexT <= 0) return;
    this.vortexT -= dt;
    const end = this.vortexT <= 0;
    for (const o of G.chars) {
      if (o === this || o.out || o.finished || o.remote || (this.team >= 0 && o.team === this.team)) continue;
      _v.subVectors(this.pos, o.pos); const d = _v.length();
      if (d > 8 || Math.abs(_v.y) > 3) continue;
      _v.y = 0; _v.normalize();
      if (!end) { if (d > 0.9) o.vel.addScaledVector(_v, dt * 36 * (1 - d / 11)); }
      else if (d < 6.5) o.knock(_v.multiplyScalar(-1), 9, 11, 1.5);
    }
    if (end) { G.fx.vortexBurst(this.pos.clone(), 8, '#b48cff'); G.audio.play('slam', Math.max(0.3, this.audibility())); }
  }
  pickup(type) {
    G.audio.play('power', this.isPlayer ? 1 : this.audibility());
    const pc = { turbo: '#ff8a1e', spring: '#3aff8a', shield: '#38e8ff', zap: '#fbf000', slam: '#ff5a8a' }[type];
    G.fx.ring(this.pos.clone(), pc, 3, 0.4, 0.3); G.fx.sparkle(this.pos.clone().add(_v.set(0, 1, 0)), pc);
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
    if (this.out || this.finished || this.remote) return;
    const W = G.world;
    const I = this.ctl;
    this.stateT += dt;
    this.turbo = Math.max(0, this.turbo - dt); this.spring = Math.max(0, this.spring - dt);
    this.shield = Math.max(0, this.shield - dt); this.invuln = Math.max(0, this.invuln - dt);
    this.grabCD = Math.max(0, this.grabCD - dt); this.tailCD = Math.max(0, this.tailCD - dt);
    this.meter = Math.min(1, this.meter + dt * 0.022);
    let mul = (this.turbo > 0 ? 1.42 : 1) * (this.heldBy ? 0.32 : 1) * (this.holding ? 0.55 : 1) * (G.level && G.level.speedMul ? G.level.speedMul : 1) * (this.vortexT > 0 ? 0.6 : 1) * (this.slowT > 0 ? 0.45 : 1);
    this.slowT = Math.max(0, (this.slowT || 0) - dt);
    this.tickVortex(dt);
    const st = this.state;
    const grav = st === 'slam' ? 70 : st === 'dash' ? 4 : PHYS.grav;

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
        if (this.spring > 0) G.fx.springJump(this.pos.clone());
      } else if (I.jumpP && this.heldBy && Math.random() < 0.35) {
        this.heldBy.release();
      }
      if (I.diveP && !this.heldBy) this.startDive();
      else if (I.specialP && this.meter >= 1 && this.vortexT <= 0) this.startSpecial();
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
    } else if (st === 'dash') {
      for (const o of G.chars) {
        if (o === this || o.out || o.finished || this.dashHit.has(o) || (this.team >= 0 && o.team === this.team)) continue;
        _v.subVectors(o.pos, this.pos);
        if (Math.abs(_v.y) > 1.3) continue;
        _v.y = 0; const d = _v.length();
        if (d > 1.5) continue;
        this.dashHit.add(o);
        _v.set(Math.sin(this.yaw), 0.25, Math.cos(this.yaw)).normalize();
        o.knock(_v, 13, 7, 1.3);
        G.fx.dashHit(o.pos.clone().add(_v2.set(0, 0.6, 0)), this.glow);
      }
      if (this.stateT > 0.42) { this.state = 'normal'; this.stateT = 0; this.vel.x *= 0.45; this.vel.z *= 0.45; }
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
            G.fx.ring(this.pos.clone(), '#fbf000', 3, 0.35);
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
      if (o.remote && !(G.net && G.net.canGrab)) continue;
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
      if (best.remote) {
        G.net.grab(this, best); this.grabCD = 0.6; G.audio.play('grab', 1);
        G.fx.sparkle(best.pos.clone().add(_v.set(0, 0.8, 0)), '#ffffff');
        // the host rules on tail steals; show mine straight away (the host's reply corrects it if it disagrees)
        if (G.level && G.level.onGrab) G.level.onGrab(this, best);
        return;
      }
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
    else if (st === 'dash') { tx = 1.35; ty = this.stateT * 34; }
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
    this.tilt.rotation.y = st === 'slam' || st === 'dash' ? ty : 0;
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
      if (st === 'dive' || st === 'dash') { rx = -2.8; rz = s * 0.3; }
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
    if (this.hat.userData.spin) this.hat.userData.spin.rotation.y += dt * (6 + sp * 3);
    // hit flash + move effects (also drawn for other players' characters from their synced state)
    this.flashT = Math.max(0, this.flashT - dt);
    const fl = this.flashT > 0 ? 0.55 : 0;
    this.kit.userData.u.uFlash.value = fl; this.bodyMat.userData.u.uFlash.value = fl;
    this.fxT -= dt;
    if (this.fxT <= 0) {
      this.fxT = 0.045;
      if (st === 'dash') G.fx.dashTrail(this, this.glow);
      else if (st === 'slam' && this.stateT > 0.2) G.fx.slamCharge(this);
      else if (this.turbo > 0 && sp > 4) { this.fxT = 0.09; G.fx.ghost(this, '#ff8a1e'); }
    }
    if (this.remote) this.tickVortex(dt);
    this.mouth.scale.set(1, st === 'stun' || !this.grounded ? 1.8 : 1, 1);
    this.mouth.rotation.z = st === 'stun' ? 0 : Math.PI;
    // extras
    this.bubble.visible = this.shield > 0;
    if (this.bubble.visible) { this.bubble.scale.setScalar(1.05 + Math.sin(t * 8) * 0.03); shieldMat.uniforms.time.value = t; if (this.shield < 1.5) this.bubble.visible = Math.sin(t * 30) > 0; }
    if (this.hasTail) this.tail.rotation.y = Math.sin(t * 9) * 0.5;
    if (this.crown.visible) this.crown.rotation.y += dt;
    if (this.turbo > 0 && Math.random() < 0.6) G.fx.parts.emit(this.pos.clone().add(_v.set(0, 0.4, 0)), 1, { color: ['#ff8a1e', '#fbf000'], speed: 1, life: 0.35, size: 0.3, glow: 2.2, grav: 0, streak: 3, vel: new THREE.Vector3(-this.vel.x * 0.3, 0.5, -this.vel.z * 0.3) });
    if (st === 'dive' && !this.grounded && Math.random() < 0.5) G.fx.parts.emit(this.pos.clone().add(_v.set(0, 0.5, 0)), 1, { color: '#ffffff', speed: 0.5, life: 0.3, size: 0.25, grav: 0 });
    // name tag visibility
    if (G.camera) {
      const d = G.camera.position.distanceTo(this.pos);
      this.tag.visible = this.isPlayer ? !G.hidePlayerTag : d < 30 && d > 2.5;
      this.tag.material.opacity = clamp((30 - d) / 8, 0, 1);
    }
  }
}
