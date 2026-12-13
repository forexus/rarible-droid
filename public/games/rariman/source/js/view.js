// What you see in Rariman: the maze from above and a little to the front, in 3D. It builds on the
// Bust-A-Bot picture code (galaxy, glass, shards, sparks, picture effects) and adds the maze, the
// droids and the lightning. Rariman, the bots, the wall block and the pieces were modelled in Blender.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { View as Base, ZONE_LOOK } from '../../../bust-a-bot/source/js/view.js';
import { DIRS } from './engine.js';

export { ZONE_LOOK };
export const BOT_COLORS = [0xff2a14, 0x22d3ff, 0xff9a1f, 0xa56bff, 0x3dff8a, 0xf2f4ff];
export const PICK_COLORS = { bolt: 0xfbf000, freeze: 0x7fe9ff, magnet: 0xb76bff, turbo: 0xff8a1f, shield: 0x38e8ff, bonus: 0x3dff8a };
export const PICK_NAMES = { bolt: 'LIGHTNING', freeze: 'FREEZE', magnet: 'MAGNET', turbo: 'TURBO', shield: 'SHIELD', bonus: 'BONUS' };
const FACE = [0, -Math.PI / 2, Math.PI, Math.PI / 2];      // which way a model turns for right, down, left, up
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const QUADS = 1200, WHITE = new THREE.Color(1, 1, 1), FRIGHT = new THREE.Color(0x3f6bff);

export class View extends Base {
  static MAX = 24;
  constructor(canvas, glb) {
    super(canvas, glb);
    this.fxZ = 1; this.bolts = []; this.later = []; this.warns = []; this.build = 9; this.sink = 0; this.dirty = true; this.heat = 0; this.turn = 0; this.dying = 0;
    this.wallMat = { uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color() }, uHot: { value: 0 }, uLine: { value: 0 } } };   // the shared code expects one
  }
  /* The camera looks down on the whole maze, tipped a little so the walls show their sides. */
  resize() {
    const key = (this.canvas.clientWidth || 1) + 'x' + (this.canvas.clientHeight || 1) + '@' + Math.min(devicePixelRatio || 1, [1, 1.5, 2][this.quality]);
    super.resize(); if (!this.size || (key === this.fitKey && !this.refit)) return;
    this.fitKey = key; this.refit = false;
    const tall = this.camera.aspect < .8, t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), top = this.size.h / 2 + (tall ? 3 : 1.3), bottom = this.size.h / 2 + (tall ? 2.6 : 1.3);
    const dist = Math.max((top + bottom) / 2 / t, (this.size.w / 2 + .8) / (t * this.camera.aspect)) * 1.03, tip = .2, cy = (top - bottom) / 2;
    this.camera.position.set(0, cy - Math.sin(tip) * dist, Math.cos(tip) * dist); this.camera.lookAt(0, cy, 0); this.camera.updateProjectionMatrix(); this.home = this.camera.position.clone(); this.lookY = cy;
  }
  /* Where a maze cell is in the scene. */
  wx(x) { return x - (this.size.w - 1) / 2; }
  wy(y) { return (this.size.h - 1) / 2 - y; }

  buildModels() {
    const metal = new THREE.MeshStandardMaterial({ color: 0x1a2030, metalness: .92, roughness: .32, envMapIntensity: 1.4, flatShading: true });
    const light = new THREE.MeshStandardMaterial({ color: 0x6c7890, metalness: .95, roughness: .2, envMapIntensity: 1.5, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0b0e16, metalness: .6, roughness: .3, envMapIntensity: 1.2 });
    const paint = new THREE.MeshStandardMaterial({ color: 0xf7e400, metalness: .25, roughness: .32, envMapIntensity: 1.2, emissive: 0x6e6400 });
    this.wallBody = new THREE.MeshStandardMaterial({ color: 0x39435e, metalness: .7, roughness: .38, envMapIntensity: 1.2, flatShading: true });
    this.wallTop = new THREE.MeshStandardMaterial({ color: 0x55627f, metalness: .8, roughness: .3, envMapIntensity: 1.4, flatShading: true });
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0x22d3ff, toneMapped: false });
    this.warmMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfbf000).multiplyScalar(1.6), toneMapped: false });
    this.dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const table = { Paint: paint, Dark: dark, Metal: metal, MetalLight: light, Glow: this.glowMat, GlowWarm: this.warmMat, Wall: this.wallBody, WallTop: this.wallTop, Crystal: this.dotMat };
    this.geo = {}; const glb = this.glb;
    this.ready = new Promise((resolve, reject) => new GLTFLoader().parse(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '', (gltf) => {
      // every model becomes one piece of geometry with a material per part, turned so that up is towards the camera
      const model = (name, swap = {}) => {
        const node = gltf.scene.getObjectByName(name), meshes = []; node.traverse((o) => { if (o.isMesh) meshes.push(o); });
        const g = meshes.length > 1 ? mergeGeometries(meshes.map((m) => m.geometry), true) : meshes[0].geometry.clone(); g.rotateX(Math.PI / 2);
        const mats = meshes.map((m) => swap[m.material.name] || table[m.material.name]); return { g, mats: mats.length > 1 ? mats : mats[0] };
      };
      // a soft pool of light under every droid, so they stand out in the maze
      const halo = (hex) => { const m = new THREE.Mesh(new THREE.CircleGeometry(1.25, 24), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uColor: { value: new THREE.Color(hex) } }, vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 vU;uniform vec3 uColor;void main(){float d=length(vU-.5)*2.;gl_FragColor=vec4(uColor*pow(max(0.,1.-d),1.8)*.75,1.);}' })); m.position.z = .04; return m; };
      const many = (m, count, color) => { const mesh = new THREE.InstancedMesh(m.g, m.mats, count); if (color) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3); mesh.frustumCulled = false; mesh.count = 0; this.scene.add(mesh); return mesh; };
      this.geo.gem = model('Gem').g; this.geo.shard = model('Shard').g;
      this.walls = many(model('Wall'), 640, true); this.rims = many(model('Rim'), 1500); this.dotMesh = many(model('Dot'), 340);
      const pad = model('Pad'); this.pad = new THREE.Mesh(pad.g, pad.mats); this.scene.add(this.pad);
      // Rariman: the model in a holder that turns and hops
      const r = model('Rariman'); this.hero = new THREE.Group(); this.heroBody = new THREE.Mesh(r.g, r.mats); this.hero.add(this.heroBody); this.heroHalo = halo(0xfbf000); this.hero.add(this.heroHalo); this.scene.add(this.hero);
      // the bots: each has its own colour of light, a body that takes that colour a little, and a core that flies home alone
      this.botMeshes = BOT_COLORS.map((hex) => {
        const glow = new THREE.MeshBasicMaterial({ color: hex, toneMapped: false }), body = new THREE.MeshStandardMaterial({ color: new THREE.Color(hex).lerp(new THREE.Color(0xc9d0e0), .3), metalness: .5, roughness: .32, envMapIntensity: 1.2, flatShading: true, emissive: new THREE.Color(hex).multiplyScalar(.18) });
        const swap = { Body: body, BotGlow: glow }, bm = model('Bot', swap), cm = model('BotCore', swap), g = new THREE.Group(), b = new THREE.Mesh(bm.g, bm.mats), c = new THREE.Mesh(cm.g, cm.mats);
        const h = halo(hex); g.add(b, c, h); g.visible = false; this.scene.add(g); return { g, b, c, h, glow, body, color: new THREE.Color(hex), angle: 0 };
      });
      this.finishBalls(); this.shards.material.color.set(0xc9d0e0);
      // the floor: dark metal with faint lines, made again for every maze
      this.floorMat = new THREE.MeshStandardMaterial({ color: 0x070a13, metalness: .86, roughness: .36, envMapIntensity: .9 });
      this.floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.floorMat); this.floor.position.z = -.01; this.scene.add(this.floor);
      // lightning: flat ribbons of light, redrawn all the time so they flicker
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(QUADS * 12), 3)); lg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(QUADS * 12), 3));
      const idx = new Uint16Array(QUADS * 6); for (let i = 0; i < QUADS; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6); lg.setIndex(new THREE.BufferAttribute(idx, 1));
      this.light = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide })); this.light.frustumCulled = false; this.light.renderOrder = 6; this.scene.add(this.light);
      this.dots.visible = false; this.ghost.visible = false; this.muzzle.visible = false; this.rings.visible = false;
      this.zoneLight.intensity = 18; this.zoneLight.distance = 14;
      resolve();
    }, reject));
  }

  /* A new maze: the walls, the strips of light on their open edges, the floor. */
  load(game) {
    this.game = game; const m = game.maze; this.size = { w: m.w, h: m.h }; this.refit = true; this.setZone(game.zone);
    this.bolts.length = 0; this.later.length = 0; this.warns.length = 0; this.build = 0; this.sink = 0; this.dirty = true; this.dying = 0;
    const cx = (m.w - 1) / 2, cy = (m.h - 1) / 2; this.wallList = []; this.rimList = [];
    const wall = (x, y) => x < 0 || y < 0 || x >= m.w || y >= m.h ? false : m.cells[y * m.w + x] === 1, inside = (x, y) => x >= 0 && y >= 0 && x < m.w && y < m.h;
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      if (!wall(x, y)) continue; const delay = Math.hypot(x - cx, y - cy) * .045;
      this.wallList.push({ x: this.wx(x), y: this.wy(y), delay, tone: .82 + ((x * 7 + y * 13) % 5) * .05 });
      DIRS.forEach(([dx, dy], i) => { if (inside(x + dx, y + dy) && !wall(x + dx, y + dy)) this.rimList.push({ x: this.wx(x) + dx * .47, y: this.wy(y) - dy * .47, rot: i % 2 ? 0 : Math.PI / 2, delay }); });
    }
    this.floor.scale.set(m.w, m.h, 1); this.pad.position.set(this.wx(m.pad.x), this.wy(m.pad.y), 0);
    this.walls.count = Math.min(640, this.wallList.length); this.rims.count = Math.min(1500, this.rimList.length);
  }
  setZone(z) { super.setZone(z); if (this.accent) { this.dotMat.color.copy(this.accent).lerp(WHITE, .45).multiplyScalar(1.5); this.wallBody.color.set(0x39435e).lerp(this.accent, .16); this.wallTop.color.set(0x55627f).lerp(this.accent, .22); } }

  /* ---------- lightning ---------- */
  zap(x1, y1, x2, y2, hex, width = .1, life = .22, forks = 1) { if (this.bolts.length > 70) this.bolts.shift(); this.bolts.push({ x1, y1, x2, y2, c: new THREE.Color(hex), width, life, max: life, forks, redo: 0, paths: [] }); }
  jag(x1, y1, x2, y2, amp) {
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, n = Math.max(2, Math.min(26, Math.ceil(len / .5))), nx = -dy / len, ny = dx / len, pts = [];
    for (let i = 0; i <= n; i++) { const q = i / n, off = i && i < n ? rnd(-1, 1) * amp * Math.sin(q * Math.PI) ** .6 : 0; pts.push([x1 + dx * q + nx * off, y1 + dy * q + ny * off]); }
    return pts;
  }
  drawLightning(dt) {
    const pos = this.light.geometry.attributes.position, col = this.light.geometry.attributes.color; let q = 0;
    const strip = (pts, w, c, f) => {
      for (let i = 0; i < pts.length - 1 && q < QUADS; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, nx = -dy / l * w, ny = dx / l * w, o = q * 4;
        pos.setXYZ(o, ax + nx, ay + ny, 1.1); pos.setXYZ(o + 1, ax - nx, ay - ny, 1.1); pos.setXYZ(o + 2, bx + nx, by + ny, 1.1); pos.setXYZ(o + 3, bx - nx, by - ny, 1.1);
        for (let k = 0; k < 4; k++) col.setXYZ(o + k, c.r * f, c.g * f, c.b * f); q++;
      }
    };
    this.bolts = this.bolts.filter((b) => {
      b.life -= dt; if (b.life <= 0) return false; b.redo -= dt;
      if (b.redo <= 0) {   // a new shape every few hundredths of a second
        b.redo = .035; const len = Math.hypot(b.x2 - b.x1, b.y2 - b.y1), main = this.jag(b.x1, b.y1, b.x2, b.y2, Math.min(.7, .12 + len * .08)); b.paths = [main];
        for (let k = 0; k < b.forks && main.length > 3; k++) { const from = main[1 + Math.floor(rnd(main.length - 2))], a = Math.atan2(b.y2 - b.y1, b.x2 - b.x1) + rnd(-1.1, 1.1), l = rnd(.5, Math.min(2, len * .4)); b.paths.push(this.jag(from[0], from[1], from[0] + Math.cos(a) * l, from[1] + Math.sin(a) * l, .2)); }
      }
      const f = Math.min(1, b.life / b.max * 1.5);
      b.paths.forEach((p, i) => { strip(p, b.width * (i ? .5 : 1) * (.6 + f * .6), b.c, f * (i ? 1.3 : 2.2)); if (!i) strip(p, b.width * .32, WHITE, f * 2.4); });
      return true;
    });
    this.light.geometry.setDrawRange(0, q * 6); pos.needsUpdate = true; col.needsUpdate = true;
  }
  /* When a lot goes off at once, each burst throws fewer sparks, so the picture does not wash out. */
  calm() { const k = 1 / (1 + this.heat * .6); this.heat += 1; return k; }
  debris(x, y, n, hex, speed = 5) {
    if (!this.fx) n = Math.ceil(n / 3); this.color.set(hex);
    for (let i = 0; i < n; i++) { if (this.shardList.length >= this.SHARDS) this.shardList.shift(); const a = rnd(6.283), v = rnd(.3, 1) * speed; this.shardList.push({ x, y, z: rnd(.3, 1), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rnd(0, 3), rx: rnd(6), ry: rnd(6), sx: rnd(-9, 9), sy: rnd(-9, 9), life: rnd(.4, .9), max: 1, s: rnd(1.2, 2.6), r: this.color.r, g: this.color.g, b: this.color.b }); }
  }

  /* ---------- what happens in the maze ---------- */
  handle(e) {
    const g = this.game, accent = this.accent ? this.accent.getHex() : 0x22d3ff, X = (x) => this.wx(x), Y = (y) => this.wy(y);
    const [hx, hy] = g.pos(g.player), px = X(hx), py = Y(hy);
    switch (e.type) {
      case 'dot': this.dirty = true; if (this.fx) this.burst(X(e.x), Y(e.y), accent, 3, 2.5, .25); break;
      case 'core': this.dirty = true; this.shock(px, py); this.tint.set(.02, .05, .22); this.ab = 1; this.shake = .5; this.ring(px, py, 0x3f6bff, 14, .6); this.burst(px, py, 0x9fc0ff, 30, 9, .7);
        for (const b of g.bots) if (b.state === 'fright') { const [bx, by] = g.pos(b); this.zap(px, py, X(bx), Y(by), 0x7fa8ff, .09, .4, 1); } break;
      case 'knock': { const hex = BOT_COLORS[e.id], k = this.calm(); this.burst(X(e.x), Y(e.y), hex, Math.ceil(22 * k), 7, .6); this.debris(X(e.x), Y(e.y), Math.ceil(10 * k), hex, 7); this.ring(X(e.x), Y(e.y), hex, 3.4, .4); this.flash.intensity = 14; this.flash.position.set(X(e.x), Y(e.y), 3); this.shake = Math.max(this.shake, .4); for (let i = 0; i < 3; i++) { const a = rnd(6.283); this.zap(X(e.x), Y(e.y), X(e.x) + Math.cos(a) * 1.8, Y(e.y) + Math.sin(a) * 1.8, hex, .07, .25, 1); } break; }
      case 'points': this.popups.push({ text: '+' + e.gain.toLocaleString('en-US'), x: X(e.x), y: Y(e.y) + .7, kind: 'combo' }); break;
      case 'over': this.ring(px, py, 0xfbf000, 2.4, .3); break;
      case 'hop': this.burst(px, py, 0xfbf000, 8, 4, .3); this.ring(px, py, 0xfbf000, 1.8, .25); break;
      case 'shield': this.ring(px, py, PICK_COLORS.shield, 5, .45); this.shake = .5; this.ab = .8; for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; this.zap(px + Math.cos(a) * .9, py + Math.sin(a) * .9, px + Math.cos(a + 1) * .9, py + Math.sin(a + 1) * .9, PICK_COLORS.shield, .07, .3, 0); } break;
      case 'appear': this.ring(X(e.x), Y(e.y), PICK_COLORS[e.kind], 3, .5); this.burst(X(e.x), Y(e.y), PICK_COLORS[e.kind], 10, 4, .5); break;
      case 'pickup': { const hex = PICK_COLORS[e.kind]; this.ring(px, py, hex, 4, .4); this.burst(px, py, hex, 18, 7, .5); this.popups.push({ text: PICK_NAMES[e.kind], x: px, y: py + 1.3, kind: 'chain' }); break; }
      case 'bolt': this.shock(X(e.x), Y(e.y)); this.tint.set(.05, .05, .02); this.shake = 1; this.ab = .9; this.slow = .4; this.heat = 5; this.flash.intensity = 12; this.flash.position.set(X(e.x), Y(e.y), 5);
        for (const h of e.hits) this.zap(X(e.x), Y(e.y), X(h[0]), Y(h[1]), 0xfff3a0, .1, .55, 1); for (let i = 0; i < 6; i++) { const a = rnd(6.283), l = rnd(2, 4); this.zap(X(e.x), Y(e.y), X(e.x) + Math.cos(a) * l, Y(e.y) + Math.sin(a) * l, 0xfbf000, .07, .3, 1); } break;
      case 'freeze': this.tint.set(.04, .16, .2); this.ring(px, py, PICK_COLORS.freeze, 22, .7); this.shock(px, py); break;
      case 'warn': this.warns.push({ x: X(e.x), y: Y(e.y), t: 1.25 }); break;
      case 'strike': {   // lightning out of the sky: drawn from above the maze down to the spot
        const x = X(e.x), y = Y(e.y); this.warns = this.warns.filter((w) => !(w.x === x && w.y === y));
        this.zap(x + rnd(-2.5, 2.5), this.size.h / 2 + 6, x, y, 0xcfe0ff, .14, .32, 2);
        this.burst(x, y, 0xcfe0ff, 16, 8, .5); this.ring(x, y, 0xcfe0ff, 3.4, .4); this.flash.intensity = 14; this.flash.position.set(x, y, 4); this.shake = Math.max(this.shake, .55); this.ab = Math.max(this.ab, .5); this.tint.set(.02, .025, .04);
        for (let i = 0; i < 4; i++) { const a = rnd(6.283); this.zap(x, y, x + Math.cos(a) * 1.6, y + Math.sin(a) * 1.6, 0x9fc0ff, .06, .3, 0); } break;
      }
      case 'stunned': { const b = g.bots[e.id], [bx, by] = g.pos(b); this.burst(X(bx), Y(by), 0x9fc0ff, 10, 4, .5); break; }
      case 'release': { const m = g.maze; this.ring(X(m.pad.x), Y(m.pad.y), BOT_COLORS[e.id], 2.6, .4); break; }
      case 'home': { const m = g.maze; this.burst(X(m.pad.x), Y(m.pad.y), BOT_COLORS[e.id], 10, 4, .4); break; }
      case 'died': { const x = X(e.x), y = Y(e.y); this.dying = 1.7; this.shock(x, y); this.slow = .35; this.shake = 1; this.ab = 1.4; this.tint.set(.4, .05, .03); this.burst(x, y, 0xfbf000, 40, 9, .9); this.debris(x, y, 14, 0xf2df00, 8); for (let i = 0; i < 6; i++) { const a = rnd(6.283); this.zap(x, y, x + Math.cos(a) * 3, y + Math.sin(a) * 3, 0xfbf000, .09, .4, 1); } break; }
      case 'again': this.dying = 0; this.ring(px, py, accent, 4, .5); break;
      case 'life': this.ring(px, py, 0x3dff8a, 6, .6); this.popups.push({ text: '1UP', x: px, y: py + 1.3, kind: 'chain' }); break;
      case 'clear': this.sink = .001; this.shock(0, 0); this.ab = 1; for (let i = 0; i < 8; i++) this.later.push({ t: i * .14, fn: () => this.burst(rnd(-this.size.w * .45, this.size.w * .45), rnd(-this.size.h * .45, this.size.h * .45), [0xfbf000, 0x22d3ff, 0x3dff8a, 0xb76bff][i % 4], 16, 7, .9) }); break;
      case 'level': this.load(g); if (e.newZone) { this.shock(0, 0); this.ab = 1.2; } break;
      case 'won': this.shock(0, 0); this.slow = .35; break;
    }
  }

  update(dtReal, state) {
    if (!this.walls || !this.game || !this.size) return;
    const dt = this.beginFrame(dtReal, state), g = this.game, m = g.maze, D = this.dummy, col = this.color, t = this.time, accent = this.accent || WHITE;
    this.heat = Math.max(0, this.heat - dt * 7);
    for (let i = this.later.length - 1; i >= 0; i--) { const l = this.later[i]; l.t -= dt; if (l.t <= 0) { this.later.splice(i, 1); l.fn(); } }
    // walls rise when a maze begins and sink when it is cleared
    this.build = Math.min(9, this.build + dt); if (this.sink > 0) this.sink += dt;
    const moving = this.build < 2.4 || this.sink > 0, beat = g.fright > 0 ? .5 + .5 * Math.sin(t * 9) : 0;
    if (moving || !this.wallsDone) {
      this.wallsDone = !moving;
      for (let i = 0; i < this.walls.count; i++) {
        const w = this.wallList[i]; let k = THREE.MathUtils.clamp((this.build - w.delay) / .45, 0, 1); k = 1 - (1 - k) ** 3; if (k < 1 && k > 0) k += Math.sin(k * Math.PI) * .25;
        if (this.sink > 0) { const q = THREE.MathUtils.clamp((this.sink - .5 - w.delay) / .5, 0, 1); k *= 1 - q * q; if (this.sink < .5) k *= 1 + Math.sin(this.sink * Math.PI * 4 + w.delay * 9) * .18; }
        D.position.set(w.x, w.y, 0); D.rotation.set(0, 0, 0); D.scale.set(1, 1, Math.max(.001, k)); D.updateMatrix(); this.walls.setMatrixAt(i, D.matrix); this.walls.instanceColor.setXYZ(i, w.tone, w.tone, w.tone);
      }
      for (let i = 0; i < this.rims.count; i++) {
        const r = this.rimList[i]; let k = THREE.MathUtils.clamp((this.build - r.delay) / .45, 0, 1); k = 1 - (1 - k) ** 3; if (this.sink > 0) { const q = THREE.MathUtils.clamp((this.sink - .5 - r.delay) / .5, 0, 1); k *= 1 - q * q; }
        D.position.set(r.x, r.y, 0); D.rotation.set(0, 0, r.rot); D.scale.set(k > .02 ? 1 : .001, 1, Math.max(.001, k)); D.updateMatrix(); this.rims.setMatrixAt(i, D.matrix);
      }
      this.walls.instanceMatrix.needsUpdate = true; this.walls.instanceColor.needsUpdate = true; this.rims.instanceMatrix.needsUpdate = true;
    }
    // the strips of light on the walls take the zone's colour, and turn cold blue while the bots are turned
    this.glowMat.color.copy(accent).multiplyScalar(1.05 / Math.max(.45, accent.r * .3 + accent.g * .6 + accent.b * .1)).lerp(FRIGHT, g.fright > 0 ? .75 : 0).multiplyScalar(1 + beat * .5 + (this.sink > 0 && this.sink < .5 ? 1.2 : 0));
    // the bits
    if (this.dirty) { this.dirty = false; let n = 0; for (let y = 1; y < m.h - 1; y++) for (let x = 1; x < m.w - 1; x++) if (g.dots[y * m.w + x] === 1 && n < 340) { D.position.set(this.wx(x), this.wy(y), 0); D.rotation.set(0, 0, (x * 3 + y) * .7); D.scale.setScalar(1); D.updateMatrix(); this.dotMesh.setMatrixAt(n++, D.matrix); } this.dotMesh.count = n; this.dotMesh.instanceMatrix.needsUpdate = true; }
    this.dotMesh.visible = this.build > .8 && !(this.sink > .5);
    // glass: the cores, the thing to pick up, the shield
    let n = 0;
    const glass = (x, y, z, scale, hex, k, gem) => { if (n >= this.MAX) return; D.position.set(x, y, z); D.rotation.set(t * 1.3, t * .9, 0); D.scale.setScalar(scale); D.updateMatrix(); this.shells.setMatrixAt(n, D.matrix); col.set(hex).multiplyScalar(k); this.shells.instanceColor.setXYZ(n, col.r, col.g, col.b); D.scale.setScalar(gem); D.updateMatrix(); this.gems.setMatrixAt(n, D.matrix); col.set(hex).multiplyScalar(2.2); this.gems.instanceColor.setXYZ(n, col.r, col.g, col.b); n++; };
    const shown = this.build > 1 && !(this.sink > .5);
    if (shown) for (const c of m.cores) if (g.dots[c.y * m.w + c.x] === 2) glass(this.wx(c.x), this.wy(c.y), .45, .95 + Math.sin(t * 5 + c.x) * .1, 0xfbf000, 1.6, .9);
    if (shown && g.pick && !(g.pick.t < 2.5 && Math.sin(t * 22) > .3)) glass(this.wx(g.pick.x), this.wy(g.pick.y), .5 + Math.sin(t * 3) * .08, 1.1, PICK_COLORS[g.pick.kind], 1.7, 1);
    // Rariman
    const p = g.player, [hx, hy] = g.pos(p), px = this.wx(hx), py = this.wy(hy), air = p.hop > 0 ? Math.sin((1 - p.hop / .62) * Math.PI) : 0;
    let want = FACE[p.face], diff = want - this.turn; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); this.turn += diff * Math.min(1, dt * 16);
    this.dying = Math.max(0, this.dying - dt); const gone = !p.alive && this.dying <= 0, fall = !p.alive ? 1 - this.dying / 1.7 : 0;
    this.hero.visible = this.build > .9 && !gone && !(this.sink > 1.2) && g.status !== 'lost';
    this.hero.position.set(px, py, air * 1.25 + (p.dx || p.dy ? Math.abs(Math.sin(t * 14)) * .05 : 0)); this.hero.rotation.z = this.turn + fall * 14;
    const sq = 1.3 * (1 - fall); this.heroBody.scale.set(sq * (1 - air * .08), sq * (1 - air * .08), sq * (1 + air * .16)); this.heroHalo.position.z = .04 - this.hero.position.z;
    if (p.shield > 0 && this.hero.visible) glass(px, py, .45 + air * 1.25, 2.3 + Math.sin(t * 5) * .06, PICK_COLORS.shield, 1.5, 0);
    if (this.fx && state !== 'paused' && p.alive && (p.dx || p.dy)) { if (p.turbo > 0) for (let i = 0; i < 2; i++) this.sparkList.push({ x: px + rnd(-.2, .2), y: py + rnd(-.2, .2), z: .3, vx: -p.dx * 3 + rnd(-1, 1), vy: p.dy * 3 + rnd(-1, 1), vz: 0, life: .4, max: .4, r: 1, g: .55, b: .1, size: rnd(.8, 1.5) }); if (p.magnet > 0 && Math.random() < dt * 14) this.ring(px, py, PICK_COLORS.magnet, 4.6, .45); }
    this.zoneLight.position.set(px, py, 2.4);
    // the bots
    this.botMeshes.forEach((v, i) => {
      const b = g.bots[i]; if (!b || this.build < 1.2 || this.sink > .6) { v.g.visible = false; return; }
      const [bx, by] = g.pos(b), x = this.wx(bx), y = this.wy(by); v.g.visible = true;
      const eyes = b.state === 'eyes', pen = b.state === 'pen', fr = b.state === 'fright', stun = b.state === 'stun'; v.b.visible = !eyes; v.c.visible = eyes;
      let d = FACE[b.face] - v.angle; d = Math.atan2(Math.sin(d), Math.cos(d)); v.angle += d * Math.min(1, dt * 14);
      const grow = pen ? THREE.MathUtils.clamp(1 - b.t / 1.2, .25, 1) : 1, shakeX = fr ? Math.sin(t * 40 + i) * .04 : stun ? Math.sin(t * 60 + i) * .03 : 0;
      v.g.position.set(x + shakeX, y, (eyes ? .5 : .12 + Math.sin(t * 3.4 + i * 1.7) * .07)); v.g.rotation.z = v.angle + (stun ? Math.sin(t * 25) * .2 : 0) + (eyes ? t * 9 : 0); v.g.scale.setScalar(grow * (eyes ? 1.1 : 1.28)); v.h.position.z = .04 - v.g.position.z; v.h.material.uniforms.uColor.value.copy(fr ? FRIGHT : v.color).multiplyScalar(stun ? .3 : eyes ? .5 : 1);
      const ending = fr && g.fright < 1.6 && Math.sin(t * 22) > 0;
      v.glow.color.copy(fr ? (ending ? WHITE : FRIGHT) : v.color).multiplyScalar(stun ? .35 + .3 * Math.random() : fr ? 1.5 : 1.25 + .25 * Math.sin(t * 5 + i));
      v.body.color.copy(fr ? FRIGHT : v.color).lerp(col.set(0xc9d0e0), .3); v.body.emissive.copy(fr ? FRIGHT : v.color).multiplyScalar(.18);
      if (stun && this.fx && Math.random() < dt * 8) { const a = rnd(6.283); this.zap(x, y, x + Math.cos(a) * .9, y + Math.sin(a) * .9, 0x9fc0ff, .05, .15, 0); }
      if (eyes && this.fx && state !== 'paused' && this.sparkList.length < this.SPARKS) this.sparkList.push({ x, y, z: .5, vx: rnd(-.5, .5), vy: rnd(-.5, .5), vz: 0, life: .3, max: .3, r: v.color.r, g: v.color.g, b: v.color.b, size: rnd(.6, 1) });
    });
    // the marks where lightning is about to strike
    for (let i = this.warns.length - 1; i >= 0; i--) { const w = this.warns[i]; w.t -= dt; if (w.t <= -.3) { this.warns.splice(i, 1); continue; } if (Math.random() < dt * (10 + (1.25 - w.t) * 18)) { this.ring(w.x, w.y, 0xff5a3c, 1.5 + (1.25 - w.t) * .8, .28); if (this.fx) this.zap(w.x + rnd(-.5, .5), w.y + rnd(-.5, .5), w.x, w.y, 0xcfe0ff, .035, .1, 0); } }
    this.shells.count = n; this.gems.count = n; for (const mesh of [this.shells, this.gems]) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; }
    this.pad.visible = this.build > .6; this.pad.rotation.z = t * .8;
    this.drawLightning(dt);
    // sparks and shards fly out flat: take back the pull that the shared code gives them
    for (const s of this.sparkList) s.vy += 7 * dt; for (const s of this.shardList) s.vy += 18 * dt;
    this.finishFrame(dt, dtReal);
  }
}
