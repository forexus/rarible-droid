// What you see in R-Ari. It builds on the Bust-A-Bot picture code (galaxy, glass balls, shards,
// sparks, picture effects) and adds the track, the turret, the gate and core, and the five bosses.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { View as Base, BALL_COLORS, ZONE_LOOK } from '../../../bust-a-bot/source/js/view.js';

export { BALL_COLORS, ZONE_LOOK };
const STONE = new THREE.Color(0x3a4252);
const POWER_HEX = { bomb: 0xffe9a0, slow: 0x8fe9ff, reverse: 0xb76bff };
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));

export class View extends Base {
  constructor(canvas, glb) {
    super(canvas, glb);
    this.bounds = { w: 14.9, low: -2.3, lowTall: -3.9, high: 19.3 }; this.w = 0; this.resize();
    this.seen = new Map();     // ball id -> where it is drawn (it glides to where the rules put it)
    this.dying = [];           // balls waiting their turn to shatter
    this.aim = Math.PI / 2; this.bossHit = 0; this.frost = 0;
  }

  buildModels() {
    const metal = new THREE.MeshStandardMaterial({ color: 0x10141f, metalness: .92, roughness: .34, envMapIntensity: 1.3 });
    const light = new THREE.MeshStandardMaterial({ color: 0x59657d, metalness: .95, roughness: .22, envMapIntensity: 1.4 });
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0x22d3ff, toneMapped: false });
    this.warmMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfbf000).multiplyScalar(1.6), toneMapped: false });
    this.coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3355).multiplyScalar(1.6), toneMapped: false });
    const mats = { Metal: metal, MetalLight: light, Glow: this.glowMat, GlowWarm: this.warmMat };
    this.parts = {}; this.geo = {};
    const glb = this.glb;
    this.ready = new Promise((resolve, reject) => new GLTFLoader().parse(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '', (gltf) => {
      gltf.scene.traverse((o) => { if (o.isMesh && mats[o.material.name]) o.material = mats[o.material.name]; });
      const get = (name) => gltf.scene.getObjectByName(name), mesh = (o) => (o.isMesh ? o : o.children.find((c) => c.isMesh));
      this.geo.gem = mesh(get('Gem')).geometry; this.geo.shard = mesh(get('Shard')).geometry;
      const group = (...names) => { const g = new THREE.Group(); for (const n of names) g.add(get(n)); this.scene.add(g); return g; };
      this.arena = group('Arena', 'ArenaGlow'); this.turret = group('Turret', 'TurretGlow'); this.head = group('TurretHead', 'TurretHeadGlow');
      this.gate = group('Gate', 'GateGlow'); this.core = group('Core', 'CoreGlow');
      this.core.traverse((o) => { if (o.isMesh && o.material === this.warmMat) o.material = this.coreMat; });
      this.bosses = [1, 2, 3, 4, 5].map((n) => { const g = group('Boss' + n, 'Boss' + n + 'Glow'); g.visible = false; return g; });
      // the boss shield, the frost beam and the track are made here; the track is rebuilt for every stage
      this.shield = new THREE.Mesh(new THREE.TorusGeometry(2.25, .09, 8, 40, 1.9), new THREE.MeshBasicMaterial({ color: 0x8fe9ff, toneMapped: false, transparent: true, opacity: .9 })); this.shield.visible = false; this.scene.add(this.shield);
      this.beam = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x8fe9ff, toneMapped: false, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); this.beam.visible = false; this.scene.add(this.beam);
      this.trackMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uColor: { value: new THREE.Color(0x22d3ff) }, uTime: { value: 0 }, uLen: { value: 1 }, uHot: { value: 0 } },
        vertexShader: 'attribute vec2 lane;varying vec2 vL;void main(){vL=lane;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `varying vec2 vL;uniform vec3 uColor;uniform float uTime,uLen,uHot;
        void main(){float e=abs(vL.x),rail=smoothstep(.78,.86,e)*smoothstep(1.,.93,e),flow=smoothstep(.55,.0,abs(fract(vL.y*.5-uTime*.6)-.5)*2.+e*.9-.35);
         float near=smoothstep(uLen-14.,uLen,vL.y);vec3 glow=mix(uColor,vec3(1.,.14,.22),near*(.5+uHot*.5));
         vec3 col=vec3(.01,.014,.03)+glow*(rail*1.3+flow*.16*(1.-e));gl_FragColor=vec4(col,.72+rail*.28);}` });
      this.track = new THREE.Mesh(new THREE.BufferGeometry(), this.trackMat); this.track.position.z = -.42; this.track.frustumCulled = false; this.scene.add(this.track);
      this.makeWall(13, 19.2, 8.5); this.wallMat.uniforms.uLine.value = -99;
      this.finishBalls(); resolve();
    }, reject));
  }

  /* ---------- a new stage ---------- */
  load(game) {
    this.game = game; this.setZone(game.cfg.zone);
    this.seen.clear(); this.dying = []; this.loose = []; this.shotLook = null; this.frost = 0;
    // the track: a ribbon along the path, with a glowing rail on each side
    const pts = game.path.pts, n = Math.floor((pts.length - 1) / 2) + 1, pos = new Float32Array(n * 6), lane = new Float32Array(n * 4), index = [];
    for (let k = 0; k < n; k++) {
      const i = Math.min(pts.length - 1, k * 2), a = pts[Math.max(0, i - 2)], b = pts[Math.min(pts.length - 1, i + 2)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * .66, ny = dx / l * .66;
      pos.set([pts[i][0] + nx, pts[i][1] + ny, 0, pts[i][0] - nx, pts[i][1] - ny, 0], k * 6); lane.set([-1, i / 10, 1, i / 10], k * 4);
      if (k) index.push(k * 2 - 2, k * 2 - 1, k * 2, k * 2 - 1, k * 2 + 1, k * 2);
    }
    const g = this.track.geometry; g.dispose(); const fresh = new THREE.BufferGeometry();
    fresh.setAttribute('position', new THREE.BufferAttribute(pos, 3)); fresh.setAttribute('lane', new THREE.BufferAttribute(lane, 2)); fresh.setIndex(index); this.track.geometry = fresh;
    this.trackMat.uniforms.uLen.value = game.path.len; this.trackMat.uniforms.uColor.value.copy(this.accent);
    const start = game.path.at(0.2), end = game.path.at(game.path.len);
    this.gate.position.set(start[0], start[1], 0); this.core.position.set(end[0], end[1], -.1);
    this.turret.position.set(game.shooter.x, game.shooter.y, -.2); this.head.position.set(game.shooter.x, game.shooter.y, 0);
    this.bosses.forEach((b, i) => { b.visible = !!game.boss && i === game.cfg.zone; b.scale.setScalar(1); });
    this.shield.visible = false; this.beam.visible = false;
  }

  /* ---------- what just happened in the game ---------- */
  handle(e) {
    const g = this.game, hex = (c) => (c >= 0 ? BALL_COLORS[c] : 0x9aa4b8);
    if (e.type === 'fire') { this.recoil = 1; this.shotLook = { spin: 0 }; this.burst(g.shooter.x + Math.cos(e.angle) * 2, g.shooter.y + Math.sin(e.angle) * 2, hex(e.color), 10, 4, .35); }
    else if (e.type === 'stick') { this.seen.set(e.id, { x: e.x, y: e.y, born: 1, spin: rnd(6.28) }); this.burst(e.x, e.y, hex(e.color), 6, 3, .3); }
    else if (e.type === 'pop') {
      const big = e.cells.length >= 6 || e.chain > 0;
      e.cells.forEach((c, i) => { const look = this.seen.get(c.id); this.seen.delete(c.id); this.dying.push({ ...c, x: look ? look.x : c.x, y: look ? look.y : c.y, at: this.time + i * .035, order: i }); });
      this.popups.push({ text: '+' + e.gain.toLocaleString('en-US'), x: e.x, y: e.y, kind: e.streak > 1 || e.chain ? 'combo' : '' });
      if (e.chain) this.popups.push({ text: 'CHAIN ×' + (e.chain + 1), x: e.x, y: e.y + 1, kind: 'chain' }); else if (e.streak > 1) this.popups.push({ text: 'STREAK ×' + e.streak, x: e.x, y: e.y + 1, kind: 'chain' });
      this.shake = Math.max(this.shake, big ? .5 : .16); this.ab = Math.max(this.ab, big ? 1 : .35); this.flash.intensity = big ? 26 : 11; this.flash.position.set(e.x, e.y, 3);
      if (big) this.shock(e.x, e.y);
    } else if (e.type === 'bomb') { this.ring(e.x, e.y, 0xffffff, 5.4, .45); this.burst(e.x, e.y, 0xffe9a0, 40, 9, .7); this.shake = Math.max(this.shake, .7); }
    else if (e.type === 'slow') this.tint.set(.05, .16, .2);
    else if (e.type === 'reverse') this.tint.set(.12, .05, .2);
    else if (e.type === 'boss-hit') { this.bossHit = 1; this.shock(e.x, e.y); this.burst(e.x, e.y, 0xffffff, 40, 9, .7); this.shatter(e.x, e.y, e.color, 'n', true); this.shake = .7; this.ab = 1.2; }
    else if (e.type === 'boss-block') { this.ring(e.x, e.y, 0x8fe9ff, 2, .3); this.burst(e.x, e.y, 0x8fe9ff, 14, 5, .4); }
    else if (e.type === 'boss-attack') { this.tint.set(.3, .04, .06); this.shake = Math.max(this.shake, .5); this.ring(g.boss.x, g.boss.y, 0xff3355, 7, .6); }
    else if (e.type === 'boss-berserk') { this.tint.set(.45, .03, .05); this.shake = .9; this.shock(g.boss.x, g.boss.y); }
    else if (e.type === 'boss-move') { this.ring(e.x, e.y, 0x8fe9ff, 4, .4); this.burst(e.x, e.y, 0x8fe9ff, 24, 6, .5); }
    else if (e.type === 'freeze') { this.frost = 1; this.tint.set(.08, .2, .28); this.burst(g.shooter.x, g.shooter.y, 0x8fe9ff, 40, 6, .8); this.ring(g.shooter.x, g.shooter.y, 0x8fe9ff, 4, .5); }
    else if (e.type === 'boss-dead') { this.slow = .3; this.shake = 1; this.ab = 1.6; this.shock(e.x, e.y); for (let i = 0; i < 14; i++) this.shatter(e.x + rnd(-1.4, 1.4), e.y + rnd(-1.4, 1.4), i % 6, 'n', true); this.burst(e.x, e.y, 0xffffff, 90, 12, 1.2); }
    else if (e.type === 'won') { this.shock(0, 8.5); if (!e.boss) this.slow = .4; this.ab = 1.2; for (let i = 0; i < 6; i++) this.burst(rnd(-5, 5), rnd(3, 15), BALL_COLORS[i % 6], 14, 9, 1.1); }
    else if (e.type === 'lost') { this.tint.set(.5, .02, .05); this.shake = 1; this.ab = 1.5; const end = g.path.at(g.path.len); this.shock(end[0], end[1]); }
  }

  /* ---------- every frame ---------- */
  update(dtReal, state) {
    if (!this.arena) return;
    const dt = this.beginFrame(dtReal, state), g = this.game, D = this.dummy, col = this.color; let n = 0, rings = 0;
    const put = (x, y, z, scale, color, kind, spin, glow = 1) => {
      if (n >= this.MAX) return;
      D.position.set(x, y, z); D.rotation.set(0, 0, 0); D.scale.setScalar(scale); D.updateMatrix(); this.shells.setMatrixAt(n, D.matrix);
      if (kind === 'stone' || color < 0) col.copy(STONE); else col.set(BALL_COLORS[color]);
      this.shells.instanceColor.setXYZ(n, col.r, col.g, col.b);
      const power = POWER_HEX[kind];
      D.rotation.set(spin * .7, spin, spin * .4); D.scale.setScalar(scale * (kind === 'stone' ? 1.5 : power ? 1.05 + .14 * Math.sin(this.time * 8) : 1.18)); D.updateMatrix(); this.gems.setMatrixAt(n, D.matrix);
      if (kind === 'stone' || color < 0) col.multiplyScalar(.25); else col.multiplyScalar(glow * (power ? 1.5 : 1));
      this.gems.instanceColor.setXYZ(n, col.r, col.g, col.b); n++;
      if (power && rings < 12) { D.rotation.set(Math.PI / 2 + Math.sin(this.time * 2 + x) * .5, this.time * 2.6 + x, 0); D.scale.setScalar(scale * 1.05); D.updateMatrix(); this.rings.setMatrixAt(rings++, D.matrix); }
    };
    let danger = 0;
    if (g) {
      // the chain: every ball glides to its place, so a ball pushed in or a part pulled back moves smoothly
      const live = new Set();
      for (const b of g.balls) {
        if (b.s < -0.3) continue; live.add(b.id);
        const p = g.pos(b); let look = this.seen.get(b.id);
        if (!look) { look = { x: p[0], y: p[1], born: 1, spin: rnd(6.28) }; this.seen.set(b.id, look); }
        const k = Math.min(1, dt * 16); look.x += (p[0] - look.x) * k; look.y += (p[1] - look.y) * k; look.spin += dt * (1.2 + g.speed);
        put(look.x, look.y, 0, Math.min(1, (b.s + .3) * 1.6), b.color, b.kind, look.spin, 1);
      }
      for (const id of this.seen.keys()) if (!live.has(id)) this.seen.delete(id);
      this.dying = this.dying.filter((d) => { if (this.time < d.at) { put(d.x, d.y, 0, 1.12, d.color, d.kind, 0, 1.35); return true; } this.shatter(d.x, d.y, Math.max(0, d.color), d.color < 0 ? 'stone' : 'n', false); this.onPop && this.onPop(d.order); return false; });
      // turret, loaded ball, spare ball, the shot, the aim line
      const sx = g.shooter.x, sy = g.shooter.y, ax = Math.cos(this.aim), ay = Math.sin(this.aim);
      this.recoil = Math.max(0, this.recoil - dt * 5); const back = -Math.sin(this.recoil * Math.PI) * .3;
      this.turret.position.set(sx, sy, -.2); this.head.position.set(sx + ax * back, sy + ay * back, 0); this.head.rotation.z = this.aim - Math.PI / 2;
      this.frost = Math.max(0, g.freezeT > 0 ? 1 : this.frost - dt * 3);
      const playing = state !== 'dead';
      if (g.shot && this.shotLook) { this.shotLook.spin += dt * 9; put(g.shot.x, g.shot.y, 0, 1, g.shot.color, 'n', this.shotLook.spin, 2); if (this.fx && Math.random() < .7) this.burst(g.shot.x, g.shot.y, BALL_COLORS[g.shot.color], 1, 1.2, .35); }
      if (playing && !g.shot && this.recoil < .25) put(sx + ax * 1.78, sy + ay * 1.78, 0, .92 + .04 * Math.sin(this.time * 5), g.freezeT > 0 ? -1 : g.current, 'n', this.time * 1.5, 1.5);
      if (playing) put(sx - ax * .15, sy - ay * .15, .55, .6, g.next, 'n', this.time * .8, 1);
      let dots = 0; this.ghost.visible = false;
      if (this.guide && state === 'playing' && !g.shot && g.freezeT <= 0) {
        const hit = g.trace(this.aim), flow = (this.time * 2.2) % 1, len = Math.hypot(hit.x - sx, hit.y - sy); col.set(BALL_COLORS[g.current]);
        for (let d = 2.4 - flow * .6; d < len - .5 && dots < 48; d += .6) { D.position.set(sx + ax * d, sy + ay * d, .1); D.rotation.set(0, 0, 0); D.scale.setScalar(1 - dots * .012); D.updateMatrix(); this.dots.setMatrixAt(dots, D.matrix); this.dots.instanceColor.setXYZ(dots, col.r, col.g, col.b); dots++; }
        if (hit.what !== 'none') { this.ghost.position.set(hit.x, hit.y, .12); this.ghost.material.color.copy(col); this.ghost.scale.setScalar(.7 + .06 * Math.sin(this.time * 8)); this.ghost.visible = true; }
      }
      this.dots.count = dots; this.dots.instanceMatrix.needsUpdate = true; this.dots.instanceColor.needsUpdate = true;
      // the gate and the core; the core burns hotter as the chain closes in
      const head = g.balls[0]; danger = head ? THREE.MathUtils.clamp((head.s - (g.path.len - 14)) / 12, 0, 1) : 0;
      this.gate.rotation.z = this.time * .5; this.core.rotation.z = -this.time * (1 + danger * 3); this.core.scale.setScalar(1 + danger * .12 * Math.sin(this.time * 10));
      this.coreMat.color.setHex(0xff3355).multiplyScalar(1.1 + danger * 1.6 * (.6 + .4 * Math.sin(this.time * 10)));
      this.trackMat.uniforms.uHot.value += (danger - this.trackMat.uniforms.uHot.value) * Math.min(1, dt * 4); this.trackMat.uniforms.uTime.value = this.time * (g.reverseT > 0 ? -2 : g.slowT > 0 ? .3 : 1);
      // the boss
      const k = g.boss;
      if (k) {
        const m = this.bosses[g.cfg.zone]; this.bossHit = Math.max(0, this.bossHit - dt * 4);
        m.visible = k.hp > 0; m.position.set(k.x + (this.bossHit ? rnd(-.12, .12) : 0), k.y + Math.sin(this.time * 2) * .15, .2); m.rotation.z = Math.sin(this.time * 1.3) * .06 + (k.kind === 'warden' ? this.time * .4 : 0); m.scale.setScalar(1 + this.bossHit * .18 + (k.berserk ? .05 * Math.sin(this.time * 12) : 0));
        const shielded = k.hp > 0 && (k.kind === 'shield' || k.kind === 'void');
        this.shield.visible = shielded; if (shielded) { this.shield.position.set(k.x, k.y, .3); this.shield.rotation.z = k.shield - .95; }
        const charging = k.charge > 0 && k.hp > 0; this.beam.visible = charging;
        if (charging) { const dx = sx - k.x, dy = sy - k.y, len = Math.hypot(dx, dy); this.beam.position.set((sx + k.x) / 2, (sy + k.y) / 2, .3); this.beam.rotation.z = Math.atan2(dy, dx); this.beam.scale.set(len, .12 + (1.2 - k.charge) * .3, 1); this.beam.material.opacity = .35 + .5 * Math.abs(Math.sin(this.time * 18)); }
        this.warmMat.userData.boost = k.berserk ? 1 : 0;
      }
    }
    this.danger = danger;
    this.shells.count = n; this.gems.count = n; this.rings.count = rings;
    for (const m of [this.shells, this.gems, this.rings]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    this.muzzle.visible = false;
    this.finishFrame(dt, dtReal);
  }
}
