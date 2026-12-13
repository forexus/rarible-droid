// What you see in Orbit Rush: the field from above, in 3D. It builds on the Bust-A-Bot picture code
// (galaxy, glass, shards, sparks, picture effects) and adds rocks, ships, shots and lightning.
// The ship, the rocks, the saucer, the hunter, the mine, the missile and the boss were modelled in Blender.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { View as Base, ZONE_LOOK } from '../../../bust-a-bot/source/js/view.js';
import { WEAPONS } from './engine.js';

export { ZONE_LOOK };
export const COLORS = { bolt: 0xfbf000, twin: 0x22d3ff, spread: 0xfbf000, lance: 0xb76bff, burst: 0xff8a1f, seeker: 0x3dff8a, arc: 0x8fc4ff, nova: 0xffe9a8, shield: 0x38e8ff, bomb: 0xff3355, life: 0x3dff8a };
export const BOSS_COLORS = [0xff3355, 0xb76bff, 0xff8a1f, 0x38e8ff, 0x3dff8a];
const SHOT_SIZE = { bolt: [.9, 1, 1], twin: [1.1, .8, .8], spread: [.7, 1, 1], lance: [2.8, 2.4, 2.4], burst: [.42, 2.8, 2.8] };
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const QUADS = 1400;

export class View extends Base {
  static MAX = 48;
  constructor(canvas, glb) {
    super(canvas, glb);
    this.fxZ = .6; this.heat = 0; this.bolts = []; this.later = []; this.bank = 0; this.kick = 0; this.bossFlash = 0; this.charge = null; this.beam = null;
    this.wallMat = { uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color() }, uHot: { value: 0 }, uLine: { value: 0 } } };   // this game has no wall
  }
  /* The field is w by h; the camera looks straight down on exactly that. */
  setField(w, h) { this.field = { w, h }; this.refit = true; }
  resize() {
    const key = (this.canvas.clientWidth || 1) + 'x' + (this.canvas.clientHeight || 1) + '@' + Math.min(devicePixelRatio || 1, [1, 1.5, 2][this.quality]);
    super.resize(); if (!this.field || (key === this.fitKey && !this.refit)) return;
    this.fitKey = key; this.refit = false;
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), dist = Math.max(this.field.h / 2 / t, this.field.w / 2 / (t * this.camera.aspect));
    this.camera.position.set(0, 0, dist); this.camera.lookAt(0, 0, 0); this.camera.updateProjectionMatrix(); this.home = this.camera.position.clone(); this.lookY = 0;
  }

  buildModels() {
    const metal = new THREE.MeshStandardMaterial({ color: 0x1a2030, metalness: .92, roughness: .32, envMapIntensity: 1.4, flatShading: true });
    const light = new THREE.MeshStandardMaterial({ color: 0x6c7890, metalness: .95, roughness: .2, envMapIntensity: 1.5, flatShading: true });
    const rock = new THREE.MeshStandardMaterial({ color: 0x8f98ad, metalness: .45, roughness: .55, envMapIntensity: 1.3, flatShading: true });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x9fd8ff, metalness: 0, roughness: .05, transparent: true, opacity: .5, envMapIntensity: 2.2 });
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0x22d3ff, toneMapped: false });
    this.warmMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfbf000).multiplyScalar(1.6), toneMapped: false });
    this.redMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, .28, .16), toneMapped: false });
    this.bossMat = new THREE.MeshBasicMaterial({ color: 0xff3355, toneMapped: false });
    const table = { Metal: metal, MetalLight: light, Rock: rock, Glass: glass, Glow: this.glowMat, GlowWarm: this.warmMat, GlowRed: this.redMat, Crystal: this.glowMat };
    this.geo = {}; const glb = this.glb;
    this.ready = new Promise((resolve, reject) => new GLTFLoader().parse(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '', (gltf) => {
      // every model becomes one piece of geometry with a material per part, turned to lie flat on the field
      const model = (name, swap = {}) => {
        const node = gltf.scene.getObjectByName(name), meshes = []; node.traverse((o) => { if (o.isMesh) meshes.push(o); });
        const g = meshes.length > 1 ? mergeGeometries(meshes.map((m) => m.geometry), true) : meshes[0].geometry.clone(); g.rotateX(Math.PI / 2);
        return { g, mats: meshes.map((m) => swap[m.material.name] || table[m.material.name]) };
      };
      const many = (name, count, swap) => { const m = model(name, swap), mesh = new THREE.InstancedMesh(m.g, m.mats.length > 1 ? m.mats : m.mats[0], count); mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3); mesh.frustumCulled = false; mesh.count = 0; this.scene.add(mesh); return mesh; };
      this.geo.gem = model('Gem').g; this.geo.shard = model('Shard').g;
      this.rockMeshes = ['Rock1', 'Rock2', 'Rock3', 'Rock4'].map((n) => many(n, 110)); this.crystalMesh = many('RockC', 30, { Crystal: this.warmMat });
      this.foeMesh = { saucer: many('Saucer', 10), hunter: many('Hunter', 20), mine: many('Mine', 20) }; this.missiles = many('Missile', 30);
      // the ship: the model inside a holder that banks when it turns, and two flames
      const paint = new THREE.MeshStandardMaterial({ color: 0xf2df00, metalness: .35, roughness: .3, envMapIntensity: 1.3, flatShading: true, emissive: 0x4a4300 });       // the yellow ship
      const s = model('Ship', { MetalLight: paint, Metal: light }); this.ship = new THREE.Group(); this.hull = new THREE.Mesh(s.g, s.mats); this.ship.add(this.hull);
      this.halo = new THREE.Mesh(new THREE.CircleGeometry(1.9, 24), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uColor: { value: new THREE.Color(0x22d3ff) } }, vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 vU;uniform vec3 uColor;void main(){float d=length(vU-.5)*2.;gl_FragColor=vec4(uColor*pow(max(0.,1.-d),2.2)*.5,1.);}' })); this.halo.position.z = -.4; this.ship.add(this.halo);
      const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 2.2, 3), transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      this.flames = [.3, -.3].map((y) => { const f = new THREE.Mesh(new THREE.ConeGeometry(.13, 1, 10, 1, true), flameMat); f.geometry.rotateZ(Math.PI / 2); f.geometry.translate(-.5, 0, 0); f.position.set(-.9, y, 0); this.hull.add(f); return f; });
      this.scene.add(this.ship);
      this.bossParts = { core: model('BossCore', { GlowRed: this.bossMat, GlowWarm: this.bossMat }), ring: model('BossRing', { GlowRed: this.bossMat }), arm: model('BossArm', { GlowRed: this.bossMat }) };
      this.boss = new THREE.Group(); this.boss.visible = false; this.scene.add(this.boss);
      this.finishBalls(); this.shards.material.color.set(0xb9c2d6);
      // shots: little rods of light, turned the way they fly
      const rod = new THREE.CylinderGeometry(.075, .075, 1, 6); rod.rotateZ(Math.PI / 2);
      this.shotMesh = new THREE.InstancedMesh(rod, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 240); this.shotMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(240 * 3).fill(1), 3); this.shotMesh.frustumCulled = false; this.scene.add(this.shotMesh);
      this.eshotMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(.27, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, .42, .2), toneMapped: false }), 420); this.eshotMesh.frustumCulled = false; this.scene.add(this.eshotMesh);
      // lightning: flat ribbons of light, redrawn all the time so they flicker
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(QUADS * 12), 3)); lg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(QUADS * 12), 3));
      const idx = new Uint16Array(QUADS * 6); for (let i = 0; i < QUADS; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6); lg.setIndex(new THREE.BufferAttribute(idx, 1));
      this.light = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); this.light.frustumCulled = false; this.light.renderOrder = 5; this.scene.add(this.light);
      // dust that streams past as the ship moves
      const N = 260, dp = new Float32Array(N * 3); for (let i = 0; i < N; i++) { dp[i * 3] = rnd(-30, 30); dp[i * 3 + 1] = rnd(-30, 30); dp[i * 3 + 2] = rnd(-9, -1.5); }
      const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
      this.dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xa9c4ff, size: .09, transparent: true, opacity: .75, depthWrite: false })); this.dust.frustumCulled = false; this.scene.add(this.dust);
      this.dots.visible = false; this.ghost.visible = false; this.muzzle.visible = false; this.rings.visible = false;
      this.zoneLight.intensity = 30; this.zoneLight.distance = 22;
      resolve();
    }, reject));
  }
  /* The boss is put together from its parts; later bosses carry more rings and guns. */
  buildBoss(kind, r) {
    this.boss.clear(); const P = this.bossParts, k = r / .92;
    const core = new THREE.Mesh(P.core.g, P.core.mats); core.scale.setScalar(k); this.boss.add(core);
    this.bossRings = []; for (let i = 0; i < (kind >= 2 ? 2 : 1); i++) { const m = new THREE.Mesh(P.ring.g, P.ring.mats); m.scale.setScalar(k * (.78 + i * .3)); m.position.z = -.2 - i * .25; this.boss.add(m); this.bossRings.push(m); }
    const arms = 2 + kind; this.bossArms = new THREE.Group(); for (let i = 0; i < arms; i++) { const m = new THREE.Mesh(P.arm.g, P.arm.mats); m.scale.setScalar(k * .62); m.rotation.z = i / arms * Math.PI * 2; this.bossArms.add(m); } this.boss.add(this.bossArms);
    this.bossColor = new THREE.Color(BOSS_COLORS[kind]); this.boss.visible = true; this.bossGrow = 0;
  }

  load(game) {
    this.game = game; this.setField(game.w, game.h); this.setZone(game.zone); this.bolts.length = 0; this.later.length = 0; this.charge = this.beam = null;
    this.boss.visible = !!game.boss; if (game.boss) this.buildBoss(game.boss.kind, game.boss.r);
  }

  /* ---------- lightning ---------- */
  zap(x1, y1, x2, y2, hex, width = .13, life = .22, forks = 1) { if (this.bolts.length > 90) this.bolts.shift(); this.bolts.push({ x1, y1, x2, y2, c: new THREE.Color(hex), width, life, max: life, forks, redo: 0, paths: [] }); }
  jag(x1, y1, x2, y2, amp) {
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, n = Math.max(2, Math.min(26, Math.ceil(len / .55))), nx = -dy / len, ny = dx / len, pts = [];
    for (let i = 0; i <= n; i++) { const q = i / n, off = i && i < n ? rnd(-1, 1) * amp * Math.sin(q * Math.PI) ** .6 : 0; pts.push([x1 + dx * q + nx * off, y1 + dy * q + ny * off]); }
    return pts;
  }
  drawLightning(dt) {
    const pos = this.light.geometry.attributes.position, col = this.light.geometry.attributes.color; let q = 0;
    const strip = (pts, w, c, f) => {
      for (let i = 0; i < pts.length - 1 && q < QUADS; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, nx = -dy / l * w, ny = dx / l * w, o = q * 4;
        pos.setXYZ(o, ax + nx, ay + ny, .7); pos.setXYZ(o + 1, ax - nx, ay - ny, .7); pos.setXYZ(o + 2, bx + nx, by + ny, .7); pos.setXYZ(o + 3, bx - nx, by - ny, .7);
        for (let k = 0; k < 4; k++) col.setXYZ(o + k, c.r * f, c.g * f, c.b * f); q++;
      }
    };
    this.bolts = this.bolts.filter((b) => {
      b.life -= dt; if (b.life <= 0) return false; b.redo -= dt;
      if (b.redo <= 0) {   // a new shape every few hundredths of a second
        b.redo = .035; const len = Math.hypot(b.x2 - b.x1, b.y2 - b.y1), main = this.jag(b.x1, b.y1, b.x2, b.y2, Math.min(.85, .18 + len * .09)); b.paths = [main];
        for (let k = 0; k < b.forks && main.length > 3; k++) { const from = main[1 + Math.floor(rnd(main.length - 2))], a = Math.atan2(b.y2 - b.y1, b.x2 - b.x1) + rnd(-1.1, 1.1), l = rnd(.6, Math.min(2.4, len * .45)); b.paths.push(this.jag(from[0], from[1], from[0] + Math.cos(a) * l, from[1] + Math.sin(a) * l, .25)); }
      }
      const f = Math.min(1, b.life / b.max * 1.5);
      b.paths.forEach((p, i) => { strip(p, b.width * (i ? .5 : 1) * (.6 + f * .6), b.c, f * (i ? 1.3 : 2.3)); if (!i) strip(p, b.width * .32, WHITE, f * 2.6); });
      return true;
    });
    this.light.geometry.setDrawRange(0, q * 6); pos.needsUpdate = true; col.needsUpdate = true;
  }

  /* ---------- what happens on the field ---------- */
  /* When a lot goes off at once, each blast throws fewer sparks, so the picture does not wash out. */
  calm() { const k = 1 / (1 + this.heat * .7); this.heat += 1; return k; }
  boom(x, y, r, hex, hard) {
    const k = this.calm(); this.burst(x, y, hex, Math.ceil((hard ? 26 : 14) * k), 5 + r * 2.4, .55); this.burst(x, y, 0xffffff, Math.ceil((hard ? 6 : 4) * k), 3 + r, .3); if (k > .3) this.ring(x, y, hex, r * 2.3, .38);
    this.flash.intensity = hard ? 18 : 11; this.flash.position.set(x, y, 4); this.shake = Math.max(this.shake, hard ? .7 : .32);
  }
  debris(x, y, n, hex, speed = 6, vx = 0, vy = 0) {
    if (!this.fx) n = Math.ceil(n / 3); this.color.set(hex);
    for (let i = 0; i < n; i++) { if (this.shardList.length >= this.SHARDS) this.shardList.shift(); const a = rnd(6.283), v = rnd(.3, 1) * speed; this.shardList.push({ x, y, z: rnd(-.3, .6), vx: Math.cos(a) * v + vx * .5, vy: Math.sin(a) * v + vy * .5, vz: rnd(-1, 2.5), rx: rnd(6), ry: rnd(6), sx: rnd(-9, 9), sy: rnd(-9, 9), life: rnd(.5, 1.1), max: 1, s: rnd(1.6, 4.2), r: this.color.r, g: this.color.g, b: this.color.b }); }
  }
  handle(e) {
    const g = this.game, s = g.ship, accent = this.accent ? this.accent.getHex() : 0x22d3ff;
    switch (e.type) {
      case 'fire': this.kick = 1; if (e.weapon !== 'arc' && e.weapon !== 'nova') this.burst(s.x + Math.cos(s.a) * 1.1, s.y + Math.sin(s.a) * 1.1, COLORS[e.weapon], 2, 3, .14); break;
      case 'spark': this.burst(e.x, e.y, COLORS[e.kind] || 0xffffff, 5, 5, .25); break;
      case 'hit': this.burst(e.x, e.y, e.rock ? 0xc9d4ee : 0xff8a5a, 4, 4, .25); break;
      case 'rock': {
        const hex = e.kind === 'crystal' ? 0xfbf000 : e.kind === 'comet' ? 0xff8a1f : accent;
        const k = this.calm(); this.debris(e.x, e.y, Math.ceil([0, 5, 9, 14][e.size] * k), 0x9aa4bc, 3 + e.size * 2, e.vx, e.vy); this.burst(e.x, e.y, hex, Math.ceil((5 + e.size * 5) * k), 4 + e.size * 2, .5); if (k > .3) this.ring(e.x, e.y, hex, e.r * 2.4, .32);
        if (e.size === 3) { this.flash.intensity = 16; this.flash.position.set(e.x, e.y, 4); this.shake = Math.max(this.shake, .3); for (let i = 0; i < 3; i++) { const a = rnd(6.283); this.zap(e.x, e.y, e.x + Math.cos(a) * 3, e.y + Math.sin(a) * 3, hex, .08, .2, 1); } }
        break;
      }
      case 'foe': this.boom(e.x, e.y, 1.4, 0xff6a2a, e.kind !== 'mine'); this.debris(e.x, e.y, 10, 0x59657d, 8); for (let i = 0; i < 4; i++) { const a = rnd(6.283); this.zap(e.x, e.y, e.x + Math.cos(a) * 2.6, e.y + Math.sin(a) * 2.6, 0xff6a2a, .09, .25, 1); } break;
      case 'explode': this.boom(e.x, e.y, e.r, e.own ? 0xff8a1f : 0xff3a2a, e.r > 2.4); if (e.r > 2.4 && this.heat < 3) this.shock(e.x, e.y); break;
      case 'arc': for (let i = 0; i < e.pts.length - 1; i++) { this.zap(e.pts[i][0], e.pts[i][1], e.pts[i + 1][0], e.pts[i + 1][1], COLORS.arc, .13, .2, 2); this.burst(e.pts[i + 1][0], e.pts[i + 1][1], 0xbfe0ff, 5, 5, .25); } this.flash.intensity = 9; this.flash.position.set(e.pts[0][0], e.pts[0][1], 3); break;
      case 'nova': this.ring(e.x, e.y, COLORS.nova, e.r * 2.1, .3); for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + rnd(.5); this.zap(e.x, e.y, e.x + Math.cos(a) * e.r, e.y + Math.sin(a) * e.r, COLORS.nova, .1, .2, 0); } this.shake = Math.max(this.shake, .2); break;
      case 'bomb': this.shock(e.x, e.y); this.tint.set(.12, .12, .16); this.slow = .3; this.shake = 1.2; this.ab = 1; this.heat = 6; this.ring(e.x, e.y, 0xfff3b0, 16, .6); this.burst(e.x, e.y, 0xffffff, 24, 16, .7); for (const h of e.hits.slice(0, 16)) this.zap(e.x, e.y, e.x + g.dx(h[0] - e.x), e.y + g.dy(h[1] - e.y), 0xfff3b0, .11, .5, 1); break;
      case 'pickup': { const hex = COLORS[e.kind]; this.ring(e.x, e.y, hex, 3.4, .4); this.burst(e.x, e.y, hex, 16, 7, .5); this.popups.push({ text: WEAPONS[e.kind] ? WEAPONS[e.kind].name + (e.level > 1 ? ' ×' + e.level : '') : e.kind === 'life' ? '1UP' : e.kind.toUpperCase(), x: e.x, y: e.y + 1.2, kind: 'chain' }); break; }
      case 'points': this.popups.push({ text: '+' + e.gain.toLocaleString('en-US'), x: e.x, y: e.y + .6, kind: 'combo' }); break;
      case 'combo': if (e.mult > 1) this.popups.push({ text: '×' + e.mult, x: s.x, y: s.y + 1.6, kind: 'chain' }); break;
      case 'shield-hit': this.ring(e.x, e.y, COLORS.shield, 4, .4); for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283; this.zap(e.x + Math.cos(a) * 1.3, e.y + Math.sin(a) * 1.3, e.x + Math.cos(a + .9) * 1.3, e.y + Math.sin(a + .9) * 1.3, COLORS.shield, .09, .3, 0); } this.shake = .5; this.ab = .8; break;
      case 'died': this.boom(e.x, e.y, 2.6, 0xfbf000, true); this.debris(e.x, e.y, 16, 0x6c7890, 9); this.shock(e.x, e.y); this.slow = .35; this.shake = 1; this.ab = 1.4; this.tint.set(.5, .06, .03); for (let i = 0; i < 7; i++) { const a = rnd(6.283); this.zap(e.x, e.y, e.x + Math.cos(a) * 4, e.y + Math.sin(a) * 4, 0xfbf000, .1, .4, 2); } break;
      case 'respawn': this.ring(s.x, s.y, accent, 5, .5); this.burst(s.x, s.y, accent, 20, 6, .6); break;
      case 'eshot': this.burst(e.x, e.y, 0xff5a2a, 3, 3, .2); break;
      case 'mine-arm': this.ring(e.x, e.y, 0xff3a2a, 5, .7); break;
      case 'boss': this.buildBoss(e.kind, g.boss.r); break;
      case 'boss-hit': this.bossFlash = 1; this.burst(e.x + rnd(-1.5, 1.5), e.y + rnd(-1.5, 1.5), this.bossColor.getHex(), 5, 6, .3); break;
      case 'boss-attack': this.ring(e.x, e.y, this.bossColor.getHex(), 7, .45); break;
      case 'boss-launch': this.ring(e.x, e.y, 0xff3a2a, 4, .4); break;
      case 'berserk': this.shock(g.boss.x, g.boss.y); this.tint.set(.4, .03, .03); this.shake = .8; break;
      case 'charge': this.charge = { x: e.x, y: e.y, a: e.a, t: 1 }; break;
      case 'beam': this.charge = null; this.beam = { x: e.x, y: e.y, a: e.a, t: .55 }; this.shake = .8; this.ab = 1.2; break;
      case 'boss-dead': {
        const hex = this.bossColor.getHex(); this.boss.visible = false; this.charge = this.beam = null;
        this.boom(e.x, e.y, 4, hex, true); this.shock(e.x, e.y); this.debris(e.x, e.y, 40, 0x59657d, 12); this.slow = .22; this.shake = 1.5; this.ab = 1.8; this.tint.set(.14, .14, .16);
        for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283, l = rnd(5, 10); this.zap(e.x, e.y, e.x + Math.cos(a) * l, e.y + Math.sin(a) * l, hex, .13, .6, 1); }
        for (let i = 1; i <= 5; i++) this.later.push({ t: i * .22, fn: () => { const x = e.x + rnd(-3, 3), y = e.y + rnd(-3, 3); this.boom(x, y, 2, i % 2 ? 0xfbf000 : hex, true); if (i === 3) this.shock(x, y); } });
        break;
      }
      case 'waveclear': for (let i = 0; i < 6; i++) this.later.push({ t: i * .12, fn: () => this.burst(rnd(-g.w * .4, g.w * .4), rnd(-g.h * .4, g.h * .4), [0xfbf000, 0x22d3ff, 0x3dff8a, 0xb76bff][i % 4], 14, 7, .9) }); break;
      case 'wave': this.setZone(e.zone); if (e.newZone) { this.shock(0, 0); this.ab = 1.2; } break;
      case 'life': this.ring(s.x, s.y, COLORS.life, 6, .6); this.popups.push({ text: '1UP', x: s.x, y: s.y + 1.4, kind: 'chain' }); break;
      case 'won': this.shock(0, 0); this.slow = .35; break;
    }
  }

  update(dtReal, state) {
    if (!this.rockMeshes) return;
    const dt = this.beginFrame(dtReal, state), g = this.game, D = this.dummy, col = this.color, t = this.time;
    this.heat = Math.max(0, this.heat - dt * 7);
    for (let i = this.later.length - 1; i >= 0; i--) { const l = this.later[i]; l.t -= dt; if (l.t <= 0) { this.later.splice(i, 1); l.fn(); } }
    const counts = [0, 0, 0, 0]; let crystals = 0, shots = 0, missiles = 0, eshots = 0, n = 0; const foes = { saucer: 0, hunter: 0, mine: 0 };
    if (g) {
      const W = g.w, H = g.h, s = g.ship;
      // a thing near an edge is drawn again on the far side, so nothing pops in or out
      const each = (o, r, fn) => { fn(o.x, o.y); const ox = o.x > W / 2 - r ? -W : o.x < -W / 2 + r ? W : 0, oy = o.y > H / 2 - r ? -H : o.y < -H / 2 + r ? H : 0; if (ox) fn(o.x + ox, o.y); if (oy) fn(o.x, o.y + oy); if (ox && oy) fn(o.x + ox, o.y + oy); };
      for (const r of g.rocks) {
        const crystal = r.kind === 'crystal', mesh = crystal ? this.crystalMesh : this.rockMeshes[r.variant], grow = Math.min(1, (g.time - r.born) * 2.2 + .15), fl = r.flash || 0, spin = .25 + (r.id % 7) * .09;
        if (r.kind === 'comet') { col.setRGB(2.2 + fl * 2, .9 + fl * 2, .4 + fl * 2); if (this.fx && state !== 'paused') this.sparkList.push({ x: r.x + rnd(-.3, .3), y: r.y + rnd(-.3, .3), z: .2, vx: -r.vx * .2 + rnd(-1, 1), vy: -r.vy * .2 + rnd(-1, 1), vz: 0, life: .5, max: .5, r: 1, g: .5, b: .12, size: rnd(.8, 1.6) }); }
        else col.setRGB(1 + fl * 2.5, 1 + fl * 2.5, 1 + fl * 2.5);
        each(r, r.r, (x, y) => {
          const i = crystal ? crystals : counts[r.variant]; if (i >= mesh.instanceMatrix.count) return;
          D.position.set(x, y, 0); D.rotation.set(r.id * 1.3 + t * spin, r.id * .7 + t * spin * .6, r.id * 2.1); D.scale.setScalar(r.r * grow); D.updateMatrix(); mesh.setMatrixAt(i, D.matrix); mesh.instanceColor.setXYZ(i, col.r, col.g, col.b);
          if (crystal) crystals++; else counts[r.variant]++;
        });
      }
      for (const f of g.foes) {
        const mesh = this.foeMesh[f.type], fl = f.flash || 0, armed = f.type === 'mine' && f.arm >= 0 ? .5 + .5 * Math.sin(t * 40) : 0; col.setRGB(1 + fl * 2 + armed * 3, 1 + fl * 2, 1 + fl * 2);
        each(f, f.r, (x, y) => {
          const i = foes[f.type]; if (i >= mesh.instanceMatrix.count) return; D.position.set(x, y, 0);
          if (f.type === 'saucer') { D.rotation.set(Math.sin(t * 2 + f.id) * .25, Math.cos(t * 1.7 + f.id) * .25, f.a); D.scale.setScalar(1); }
          else if (f.type === 'hunter') { D.rotation.set(Math.sin(t * 5 + f.id) * .3, 0, f.a); D.scale.setScalar(.95); }
          else { D.rotation.set(t * .9 + f.id, t * .6, f.a); D.scale.setScalar(.72 * (1 + armed * .15)); }
          D.updateMatrix(); mesh.setMatrixAt(i, D.matrix); mesh.instanceColor.setXYZ(i, col.r, col.g, col.b); foes[f.type]++;
        });
      }
      // the boss
      const b = g.boss;
      if (b && this.boss.visible) {
        this.bossGrow = Math.min(1, this.bossGrow + dt * .8); this.bossFlash = Math.max(0, this.bossFlash - dt * 5);
        this.boss.position.set(b.x, b.y, 0); this.boss.scale.setScalar((.3 + .7 * this.bossGrow) * (1 + this.bossFlash * .05)); this.boss.rotation.z = b.a * .4;
        this.bossRings.forEach((m, i) => { m.rotation.z = (i ? 1 : -1) * t * (b.wild ? 2.4 : 1.1); m.rotation.x = Math.sin(t * .9 + i) * .25; }); this.bossArms.rotation.z = b.a;
        this.bossMat.color.copy(this.bossColor).multiplyScalar(.95 + this.bossFlash * 1.6 + (b.wild ? .6 * (.5 + .5 * Math.sin(t * 14)) : .2 * Math.sin(t * 3)));
        if (b.wild && this.fx && Math.random() < dt * 9) { const a = rnd(6.283); this.zap(b.x, b.y, b.x + Math.cos(a) * (b.r + 1.5), b.y + Math.sin(a) * (b.r + 1.5), this.bossColor.getHex(), .08, .18, 1); }
      } else if (!b) this.boss.visible = false;
      // the warning line, then the beam itself: lightning from the boss to the edge of the field
      if (this.charge) { const c = this.charge; c.t -= dt; if (b) { c.x = b.x; c.y = b.y; } if (c.t <= 0 || !b) this.charge = null; else if (Math.random() < dt * 30) { this.zap(c.x, c.y, c.x + Math.cos(c.a) * 46, c.y + Math.sin(c.a) * 46, 0xff3a2a, .03 + (1 - c.t) * .05, .06, 0); this.burst(c.x + Math.cos(c.a) * b.r, c.y + Math.sin(c.a) * b.r, 0xff5a2a, 2, 4, .3); } }
      if (this.beam) { const m = this.beam; m.t -= dt; if (b) { m.x = b.x; m.y = b.y; } if (m.t <= 0) this.beam = null; else { for (let i = 0; i < 2; i++) this.zap(m.x, m.y, m.x + Math.cos(m.a) * 46, m.y + Math.sin(m.a) * 46, i ? 0xffffff : this.bossColor.getHex(), i ? .22 : .5, .07, 2); this.shake = Math.max(this.shake, .35); } }
      // the ship
      const alive = s.alive && g.status !== 'lost', blink = s.inv > 0 && Math.sin(t * 30) > .2;
      this.ship.visible = alive && !(blink && state !== 'menu');
      this.bank += (-g.input.turn * .75 - this.bank) * Math.min(1, dt * 9); this.kick = Math.max(0, this.kick - dt * 9);
      this.ship.position.set(s.x - Math.cos(s.a) * this.kick * .12, s.y - Math.sin(s.a) * this.kick * .12, .2); this.ship.rotation.z = s.a; this.hull.rotation.x = this.bank;
      const burn = alive && g.input.thrust ? 1 : .12; for (const f of this.flames) f.scale.set(burn * rnd(.8, 1.5), .6 + burn * .5, .6 + burn * .5);
      if (alive && g.input.thrust && this.fx && state !== 'paused') for (let i = 0; i < 2; i++) { const side = i ? .3 : -.3, bx = s.x - Math.cos(s.a) * 1 - Math.sin(s.a) * side, by = s.y - Math.sin(s.a) * 1 + Math.cos(s.a) * side; if (this.sparkList.length < this.SPARKS) this.sparkList.push({ x: bx, y: by, z: .2, vx: s.vx - Math.cos(s.a) * rnd(5, 9) + rnd(-1, 1), vy: s.vy - Math.sin(s.a) * rnd(5, 9) + rnd(-1, 1), vz: 0, life: rnd(.25, .5), max: .5, r: .35, g: .75, b: 1, size: rnd(.7, 1.3) }); }
      this.zoneLight.position.set(s.x, s.y, 3.5); if (this.accent) this.halo.material.uniforms.uColor.value.copy(this.accent);
      // glass: the shield round the ship, and the things to pick up
      const glassAt = (x, y, scale, hex, k, gem) => { if (n >= this.MAX) return; D.position.set(x, y, .1); D.rotation.set(t * 1.3, t * .9, 0); D.scale.setScalar(scale); D.updateMatrix(); this.shells.setMatrixAt(n, D.matrix); col.set(hex).multiplyScalar(k); this.shells.instanceColor.setXYZ(n, col.r, col.g, col.b); D.scale.setScalar(gem); D.updateMatrix(); this.gems.setMatrixAt(n, D.matrix); col.set(hex).multiplyScalar(2.2); this.gems.instanceColor.setXYZ(n, col.r, col.g, col.b); n++; };
      if (alive && s.shield > 0) glassAt(s.x, s.y, 2.9 + Math.sin(t * 5) * .08, COLORS.shield, s.shield > 1 ? 2.4 : 1.4, 0);
      for (const d of g.drops) { if (d.life < 3 && Math.sin(t * 22) > .3) continue; each(d, 1, (x, y) => glassAt(x, y, 1.75 + Math.sin(t * 4 + d.id) * .12, COLORS[d.kind], 1.6, 1.25)); }
      // shots
      for (const o of g.shots) {
        if (o.kind === 'seeker') { if (missiles < 30) { D.position.set(o.x, o.y, .1); D.rotation.set(t * 9, 0, o.a); D.scale.setScalar(1.5); D.updateMatrix(); this.missiles.setMatrixAt(missiles++, D.matrix); } if (this.fx && state !== 'paused' && this.sparkList.length < this.SPARKS) this.sparkList.push({ x: o.x, y: o.y, z: .1, vx: -o.vx * .15 + rnd(-.6, .6), vy: -o.vy * .15 + rnd(-.6, .6), vz: 0, life: .3, max: .3, r: .25, g: 1, b: .5, size: rnd(.6, 1) }); continue; }
        if (shots >= 240) break; const size = SHOT_SIZE[o.kind] || SHOT_SIZE.bolt;
        D.position.set(o.x, o.y, .1); D.rotation.set(0, 0, o.a); D.scale.set(size[0], size[1], size[2]); D.updateMatrix(); this.shotMesh.setMatrixAt(shots, D.matrix); col.set(COLORS[o.kind]).multiplyScalar(2.1); this.shotMesh.instanceColor.setXYZ(shots, col.r, col.g, col.b); shots++;
      }
      for (const o of g.eshots) { if (eshots >= 420) break; D.position.set(o.x, o.y, .1); D.rotation.set(0, 0, 0); D.scale.setScalar(1 + Math.sin(t * 18 + o.id) * .16); D.updateMatrix(); this.eshotMesh.setMatrixAt(eshots++, D.matrix); }
      // dust streams the other way
      const dp = this.dust.geometry.attributes.position; for (let i = 0; i < dp.count; i++) { const k = .12 + (i % 5) * .05; let x = dp.getX(i) - s.vx * dt * k, y = dp.getY(i) - s.vy * dt * k - dt * .15; if (x > 30) x -= 60; else if (x < -30) x += 60; if (y > 30) y -= 60; else if (y < -30) y += 60; dp.setXY(i, x, y); } dp.needsUpdate = true;
    }
    this.rockMeshes.forEach((m, i) => { m.count = counts[i]; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; });
    this.crystalMesh.count = crystals; this.crystalMesh.instanceMatrix.needsUpdate = true; this.crystalMesh.instanceColor.needsUpdate = true;
    for (const k of ['saucer', 'hunter', 'mine']) { const m = this.foeMesh[k]; m.count = foes[k]; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
    this.shotMesh.count = shots; this.shotMesh.instanceMatrix.needsUpdate = true; this.shotMesh.instanceColor.needsUpdate = true;
    this.missiles.count = missiles; this.missiles.instanceMatrix.needsUpdate = true; this.eshotMesh.count = eshots; this.eshotMesh.instanceMatrix.needsUpdate = true;
    this.shells.count = n; this.gems.count = n; for (const m of [this.shells, this.gems]) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
    this.drawLightning(dt);
    // nothing falls in space: take back the pull that the shared code gives to sparks and shards
    for (const p of this.sparkList) p.vy += 7 * dt; for (const p of this.shardList) p.vy += 18 * dt;
    this.finishFrame(dt, dtReal);
  }
}
const WHITE = new THREE.Color(1, 1, 1);
