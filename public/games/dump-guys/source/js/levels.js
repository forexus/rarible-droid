import * as THREE from 'three';
import { G, RNG, clamp, lerp } from './util.js';
import { World, Ball } from './physics.js';
import { tileTex, stripeTex, hazardTex, conveyorTex, padTex, makeSlime, makeDecor, animateDecor, canvasTex, star, glowLine } from './fx.js';

// ---------- material / mesh helpers ----------
const matCache = {};
const DARKBASE = new THREE.Color('#070700');
function mat(color, o = {}) {
  const k = color + JSON.stringify(o);
  if (!matCache[k]) {
    const c = new THREE.Color(color);
    matCache[k] = new THREE.MeshStandardMaterial({ color: c.clone().lerp(DARKBASE, 0.96), emissive: c, emissiveIntensity: 0.03, roughness: 0.7, metalness: 0.2, ...o });
  }
  return matCache[k];
}
function texMat(tex, rx, ry, o = {}) {
  const t = tex.clone(); t.needsUpdate = true; t.repeat.set(rx, ry);
  const { emissive, emissiveIntensity, ...rest } = o;
  return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.85, roughness: 0.85, metalness: 0.1, ...rest });
}
const geoCache = {};
function rbox(w, h, d) {
  const k = `${w.toFixed(2)},${h.toFixed(2)},${d.toFixed(2)}`;
  if (!geoCache[k]) geoCache[k] = new THREE.BoxGeometry(w, h, d);
  return geoCache[k];
}
const edgeCache = {};
const edgeMats = {};
function edgeMat(color, k = 2.2) {
  const key = color + k;
  if (!edgeMats[key]) edgeMats[key] = new THREE.LineBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), toneMapped: false });
  return edgeMats[key];
}
function edgesFor(geo, key) {
  if (!edgeCache[key]) edgeCache[key] = new THREE.EdgesGeometry(geo, 25);
  return edgeCache[key];
}

const THEMES = [
  { floor: '#fbf000', line: '#fbf000', alt: '#fbf000', wall: '#fbf000', slime: '#fbf000', sky: ['#000000', '#0c0b00'], fog: '#000000', glow: '#fbf000' },
  { floor: '#fbf000', line: '#fbf000', alt: '#fbf000', wall: '#fbf000', slime: '#fbf000', sky: ['#000000', '#121000'], fog: '#000000', glow: '#ffe600' },
];

export const ROUND_INFO = {
  race: { title: 'GAUNTLET GALLOP', kind: 'RACE', desc: 'Reach the finish line before the spots run out!', music: 'race' },
  survival: { title: 'SPIN CYCLE', kind: 'SURVIVAL', desc: 'Jump the low arm, dive under the high one. Don\'t fall in the goo!', music: 'survival' },
  hunt: { title: 'TAIL CHASE', kind: 'HUNT', desc: 'Grab a glowing tail and keep it until the timer runs out.', music: 'hunt' },
  logic: { title: 'PATTERN PANIC', kind: 'LOGIC', desc: 'Memorize the tiles. Stand on the symbol shown on the big screen.', music: 'logic' },
  team: { title: 'BALL BRAWL', kind: 'TEAM', desc: 'Push the giant ball into the other team\'s goal. Most goals wins!', music: 'team' },
  final: { title: 'TILE TUMBLE', kind: 'FINAL', desc: 'Tiles crumble under your feet. Be the last Dump Guy standing!', music: 'final' },
};

// ---------- Base level ----------
class Level {
  constructor(type, seed, chars) {
    this.type = type;
    this.info = ROUND_INFO[type];
    this.rng = new RNG(seed);
    this.theme = this.rng.pick(THEMES);
    this.group = new THREE.Group();
    this.world = new World();
    this.chars = chars;
    this.anims = [];
    this.pickups = [];
    this.balls = [];
    this.spawns = [];
    this.killY = -9;
    this.elapsed = 0;
    this.timeLimit = 120;
    this.done = false;
    this.qualified = new Set();
    this.eliminated = new Set();
    this.speedMul = 1;
    this.flyPath = [];
    G.scene.add(this.group);
    const slime = makeSlime(1400, this.theme.slime);
    slime.position.y = -11;
    this.slime = slime;
    this.group.add(slime);
    this.decor = new THREE.Group(); this.group.add(this.decor);
  }
  box(w, h, d, x, y, z, material, opts = {}) {
    const m = new THREE.Mesh(rbox(w, h, d), typeof material === 'string' ? mat(material) : material);
    m.position.set(x, y, z);
    m.castShadow = opts.cast !== false; m.receiveShadow = true;
    (opts.parent || this.group).add(m);
    if (opts.rot) m.rotation.set(opts.rot[0], opts.rot[1], opts.rot[2]);
    if (opts.edges !== false) m.add(new THREE.LineSegments(edgesFor(m.geometry, 'b' + w.toFixed(2) + h.toFixed(2) + d.toFixed(2)), edgeMat(opts.edge || this.theme.line)));
    let col = null;
    if (opts.collide !== false) col = this.world.addBox(m, w, h, d, opts);
    return { mesh: m, col };
  }
  floor(w, d, x, topY, z, color, opts = {}) {
    const h = opts.h || 2;
    const m = texMat(tileTex(color || this.theme.floor, this.theme.line), Math.max(1, w / 4), Math.max(1, d / 4));
    return this.box(w, h, d, x, topY - h / 2, z, m, opts);
  }
  cyl(r, h, x, y, z, material, opts = {}) {
    const seg = opts.seg || 40;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), typeof material === 'string' ? mat(material) : material);
    m.position.set(x, y, z);
    m.castShadow = opts.cast !== false; m.receiveShadow = true;
    (opts.parent || this.group).add(m);
    if (opts.edges !== false) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 25), edgeMat(opts.edge || this.theme.line)));
    let col = null;
    if (opts.collide !== false) col = this.world.addCyl(m, r, h, opts);
    return { mesh: m, col };
  }
  pivot(x, y, z, parent) {
    const p = new THREE.Group(); p.position.set(x, y, z);
    (parent || this.group).add(p);
    return p;
  }
  addPickup(x, y, z, fixedType) {
    const g = new THREE.Group();
    const cube = new THREE.Mesh(rbox(0.9, 0.9, 0.9), texMat(pickupTex(), 1, 1, { transparent: true, opacity: 0.92 }));
    cube.add(new THREE.LineSegments(edgesFor(cube.geometry, 'pk'), edgeMat('#fbf000', 3)));
    cube.castShadow = true;
    g.add(cube);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.05, 6, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fbf000').multiplyScalar(2.6), toneMapped: false }));
    g.add(halo);
    g.position.set(x, y + 1.1, z);
    this.group.add(g);
    this.pickups.push({ g, cube, halo, base: y + 1.1, cd: 0, fixedType, phase: this.rng.range(0, 6) });
  }
  updatePickups(dt, t) {
    for (const p of this.pickups) {
      if (p.cd > 0) { p.cd -= dt; p.g.visible = p.cd <= 0; if (p.cd <= 0) G.fx.sparkle(p.g.position.clone(), '#fbf000'); continue; }
      p.cube.rotation.y += dt * 2; p.cube.rotation.x = Math.sin(t * 2 + p.phase) * 0.3;
      p.halo.rotation.x = Math.PI / 2 + Math.sin(t * 3 + p.phase) * 0.3; p.halo.rotation.y += dt;
      p.g.position.y = p.base + Math.sin(t * 2.5 + p.phase) * 0.2;
      for (const c of this.chars) {
        if (c.out || c.finished) continue;
        if (c.pos.distanceToSquared(p.g.position) < 1.9) {
          const types = ['turbo', 'turbo', 'spring', 'spring', 'shield', 'shield', 'zap', 'slam'];
          c.pickup(p.fixedType || this.rng.pick(types));
          p.cd = 9; p.g.visible = false;
          break;
        }
      }
    }
  }
  update(dt, t) {
    this.elapsed += dt;
    for (const a of this.anims) a(dt, t);
    this.updatePickups(dt, t);
    this.slime.material.uniforms.time.value = t;
    animateDecor(this.decor, t);
  }
  stepBalls(dt) {
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.step(this.world, dt);
      if (b.pos.y < this.killY - 4) this.onBallFall && this.onBallFall(b);
      if (!b.alive) { this.group.remove(b.mesh); b.mesh.geometry.dispose(); this.balls.splice(i, 1); }
    }
  }
  onFall(c) {
    G.fx.splash(new THREE.Vector3(c.pos.x, this.slime.position.y + 0.2, c.pos.z), this.theme.slime);
    G.audio.play('splash', c.audibility() + 0.2);
    this.eliminate(c);
  }
  eliminate(c) {
    if (c.out) return;
    c.out = true; c.release(); if (c.heldBy) c.heldBy.release();
    this.eliminated.add(c);
    G.onEliminated && G.onEliminated(c);
  }
  respawn(c, p) {
    c.release(); if (c.heldBy) c.heldBy.release();
    c.place3(p.clone().add(new THREE.Vector3(this.rng.range(-2, 2), 0.5, this.rng.range(-1, 1))), p.yaw || 0);
    c.invuln = 1.2;
    G.fx.sparkle(c.pos.clone().add(new THREE.Vector3(0, 1, 0)), '#ffffff');
  }
  start() {}
  aliveChars() { return this.chars.filter((c) => !c.out); }
  placeSpawns() {
    const order = this.rng.shuffle(this.chars.slice());
    order.forEach((c, i) => {
      const s = this.spawns[i % this.spawns.length];
      c.place3(s.p.clone(), s.yaw || 0);
    });
  }
  timeLeft() { return Math.max(0, this.timeLimit - this.elapsed); }
  dispose() {
    G.scene.remove(this.group);
    const keep = new Set([...Object.values(geoCache), ...Object.values(edgeCache)]);
    this.group.traverse((o) => { if (o.geometry && !keep.has(o.geometry)) o.geometry.dispose(); });
  }
}

let _pickupTex = null;
function pickupTex() {
  if (_pickupTex) return _pickupTex;
  _pickupTex = canvasTex('pickup', 128, 128, (g, w, h) => {
    g.fillStyle = '#0b0d06'; g.fillRect(0, 0, w, h);
    glowLine(g, '#fbf000', 5, () => { g.beginPath(); g.rect(8, 8, w - 16, h - 16); });
    g.fillStyle = '#fbf000'; g.shadowColor = '#fbf000'; g.shadowBlur = 16; g.font = '900 78px "Orbitron", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('?', w / 2, h / 2 + 4);
  });
  return _pickupTex;
}

// ============================================================
// RACE: procedural obstacle course
// ============================================================
class RaceLevel extends Level {
  constructor(seed, chars, qualifyCount) {
    super('race', seed, chars);
    this.qualifyCount = qualifyCount;
    this.timeLimit = 120;
    this.waypoints = [];
    this.checkpoints = [];
    this.avoid = [];
    this.doorRows = [];
    const T = this.theme;
    let z = 0, y = 0;
    // start pad
    this.floor(22, 26, 0, 0, 0, T.alt);
    this.box(1, 4, 26, -11.5, 1, 0, T.wall);
    this.box(1, 4, 26, 11.5, 1, 0, T.wall);
    for (let i = 0; i < chars.length; i++) {
      const row = Math.floor(i / 6), col = i % 6;
      this.spawns.push({ p: new THREE.Vector3(-8 + col * 3.2, 0.1, -8 + row * 2.6), yaw: 0 });
    }
    this.startGate = this.box(22, 3, 0.6, 0, 1.5, 6, mat('#111111', { transparent: true, opacity: 0.6 }));
    this.addWaypoint(0, 10, 9, y);
    z = 13;
    const segs = ['sweeper', 'pendulums', 'gaps', 'bumpers', 'doors', 'slope', 'conveyor', 'punchers', 'hexhop'];
    const pick = G.forceSegs || this.rng.shuffle(segs.slice()).slice(0, 6);
    // doors early is more fun; slope must not be last before finish ramp clash - fine any order
    for (const s of pick) {
      this.checkpoints.push({ z, p: new THREE.Vector3(0, y + 0.5, z + 2) });
      const r = this['seg_' + s](z, y);
      (this.segs = this.segs || []).push(`${s}:${z.toFixed(0)}-${r.z.toFixed(0)}`);
      (this.segRanges = this.segRanges || []).push({ name: s, z0: z, z1: r.z + 6 });
      z = r.z; y = r.y;
      // connector bridge with a pickup
      this.floor(10, 6, 0, y, z + 3, T.alt);
      if (this.rng.chance(0.75)) this.addPickup(this.rng.range(-3, 3), y, z + 3);
      this.addWaypoint(0, z + 3, 4, y);
      z += 6;
    }
    // finish
    this.checkpoints.push({ z, p: new THREE.Vector3(0, y + 0.5, z + 2) });
    this.floor(24, 30, 0, y, z + 15, T.floor);
    this.finishZ = z + 12;
    this.finishY = y;
    const arch = new THREE.Group(); arch.position.set(0, y, this.finishZ); this.group.add(arch);
    const archMat = texMat(stripeTex('#fbf000', '#111111', 6, true), 1, 3);
    this.box(1.6, 9, 1.6, -11, y + 4.5, this.finishZ, archMat);
    this.box(1.6, 9, 1.6, 11, y + 4.5, this.finishZ, archMat);
    this.box(23.6, 2.2, 1.6, 0, y + 9.6, this.finishZ, mat('#111111'), { collide: false });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(20, 1.8), new THREE.MeshBasicMaterial({ map: finishTex(), toneMapped: false }));
    sign.position.set(0, y + 9.6, this.finishZ - 0.82); sign.rotation.y = Math.PI; this.group.add(sign);
    const sign2 = sign.clone(); sign2.position.z = this.finishZ + 0.82; sign2.rotation.y = 0; this.group.add(sign2);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(22, 1.2), new THREE.MeshBasicMaterial({ map: checkerTex() }));
    line.rotation.x = -Math.PI / 2; line.position.set(0, y + 0.02, this.finishZ); this.group.add(line);
    this.box(1, 4, 30, -12.5, y + 1, z + 15, T.wall);
    this.box(1, 4, 30, 12.5, y + 1, z + 15, T.wall);
    this.addWaypoint(0, this.finishZ + 4, 8, y);
    this.celebrateZ = this.finishZ + 7;
    this.length = this.finishZ;
    makeDecor(this.decor, this.rng, new THREE.Vector3(0, 0, this.finishZ / 2), 140);
    this.flyPath = [new THREE.Vector3(0, y + 14, this.finishZ + 18), new THREE.Vector3(18, y + 22, this.finishZ * 0.6), new THREE.Vector3(-14, 18, this.finishZ * 0.3), new THREE.Vector3(0, 9, -16)];
    this.flyLook = [new THREE.Vector3(0, y, this.finishZ), new THREE.Vector3(0, y * 0.6, this.finishZ * 0.45), new THREE.Vector3(0, 0, this.finishZ * 0.15), new THREE.Vector3(0, 1, 6)];
  }
  addWaypoint(x, z, w, y) { this.waypoints.push({ x, z, w, y }); }
  hazard(col, kind) { col.kind = 'hazard'; return col; }

  seg_sweeper(z, y) {
    const len = 34, T = this.theme;
    this.floor(18, len, 0, y, z + len / 2, T.floor);
    this.box(1, 3, len, -9.5, y + 0.5, z + len / 2, T.wall);
    this.box(1, 3, len, 9.5, y + 0.5, z + len / 2, T.wall);
    const n = 2;
    for (let i = 0; i < n; i++) {
      const cz = z + 9 + i * 15;
      const high = i === 1 && this.rng.chance(0.6);
      const p = this.pivot(0, y, cz);
      this.cyl(1, high ? 2.6 : 1.4, 0, (high ? 1.3 : 0.7), 0, texMat(stripeTex('#111', '#fbf000', 4), 2, 1), { parent: p, dynamic: true, kind: 'bumper', force: 10 });
      const armY = high ? 1.25 : 0.55;
      const arm = this.box(17, 0.55, 0.55, 0, armY, 0, texMat(hazardTex(), 6, 1, { emissive: '#331a00' }), { parent: p, dynamic: true, kind: 'hazard', force: 14 });
      arm.col.data = { avoid: high ? 'high' : 'low' };
      this.avoid.push(arm.col);
      const sp = this.rng.range(1.3, 2.1) * (this.rng.chance(0.5) ? 1 : -1);
      this.anims.push((dt, t) => { p.rotation.y = t * sp; });
    }
    this.addWaypoint(0, z + len - 2, 7, y);
    return { z: z + len, y };
  }

  seg_pendulums(z, y) {
    const len = 36, T = this.theme;
    this.floor(16, len, 0, y, z + len / 2, T.floor);
    const n = 3;
    for (let i = 0; i < n; i++) {
      const cz = z + 7 + i * 11;
      const postMat = mat('#ffffff');
      this.box(0.9, 12, 0.9, -8.5, y + 6, cz, postMat);
      this.box(0.9, 12, 0.9, 8.5, y + 6, cz, postMat);
      this.box(18, 0.9, 0.9, 0, y + 12, cz, mat('#111111'));
      const p = this.pivot(0, y + 11.6, cz);
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 8.5), mat('#555555'));
      rope.position.y = -4.25; p.add(rope);
      const ballR = 1.7;
      const ball = new THREE.Mesh(new THREE.SphereGeometry(ballR, 28, 18), texMat(stripeTex('#fbf000', '#ffffff', 3), 2, 1, { roughness: 0.3 }));
      ball.position.y = -9.2; ball.castShadow = true; p.add(ball);
      const col = this.world.addCyl(ball, ballR * 0.95, ballR * 1.8, { dynamic: true, kind: 'hazard', force: 16 });
      col.data = { avoid: 'swing' };
      this.avoid.push(col);
      const amp = this.rng.range(0.75, 0.95), w = this.rng.range(1.4, 2), ph = this.rng.range(0, 6);
      this.anims.push((dt, t) => { p.rotation.z = Math.sin(t * w + ph) * amp; });
    }
    this.addPickup(5, y, z + 18);
    this.addWaypoint(0, z + len - 2, 6, y);
    return { z: z + len, y };
  }

  seg_gaps(z, y) {
    const T = this.theme;
    let cz = z;
    const n = this.rng.int(5, 7);
    let cy = y;
    for (let i = 0; i < n; i++) {
      const gap = this.rng.range(2.4, 3.6);
      const w = this.rng.range(5, 8), d = this.rng.range(4, 6);
      const kind = i === 0 ? 'static' : this.rng.pick(['static', 'move', 'move', 'spin', 'bounce']);
      const ny = clamp(cy + this.rng.range(-1, 1.2), y - 1, y + 2);
      cz += gap + d / 2;
      const x = this.rng.range(-3, 3);
      if (kind === 'move') {
        const p = this.pivot(0, 0, 0);
        const pl = this.floor(w, d, 0, ny, cz, T.alt, { parent: p, dynamic: true });
        const amp = this.rng.range(3, 5), sp = this.rng.range(0.7, 1.2), ph = this.rng.range(0, 6);
        this.anims.push((dt, t) => { p.position.x = Math.sin(t * sp + ph) * amp; p.userData.vx = Math.cos(t * sp + ph) * amp * sp; });
        this.addWaypoint(0, cz, 0.5, ny);
        this.waypoints[this.waypoints.length - 1].track = p;
      } else if (kind === 'spin') {
        const p = this.pivot(x, ny - 1, cz);
        this.cyl(d / 2 + 1, 2, 0, 0, 0, texMat(stripeTex(T.alt, '#ffffff', 6), 3, 1), { parent: p, dynamic: true });
        const sp = this.rng.range(0.8, 1.4) * (this.rng.chance(0.5) ? 1 : -1);
        this.anims.push((dt, t) => { p.rotation.y = t * sp; });
        this.addWaypoint(x, cz, 2, ny);
      } else if (kind === 'bounce') {
        this.floor(w, d, x, ny, cz, T.floor);
        const pad = this.cyl(1.3, 0.3, x, ny + 0.15, cz, texMat(padTex(), 1, 1), { kind: 'bounce', force: 17 });
        this.addWaypoint(x, cz, 1, ny);
      } else {
        this.floor(w, d, x, ny, cz, T.floor);
        this.addWaypoint(x, cz, w / 3, ny);
        if (this.rng.chance(0.3)) this.addPickup(x, ny, cz);
      }
      cz += d / 2;
      cy = ny;
    }
    // landing pad back to baseline
    cz += 3;
    this.floor(14, 8, 0, cy, cz + 4, T.floor);
    this.addWaypoint(0, cz + 4, 5, cy);
    return { z: cz + 8, y: cy };
  }

  seg_bumpers(z, y) {
    const T = this.theme;
    const len = 36;
    this.floor(20, 4, 0, y, z + 2, T.floor);
    const discs = 2;
    let cz = z + 4;
    for (let i = 0; i < discs; i++) {
      const R = 8.5;
      cz += R;
      const p = this.pivot(0, y - 1, cz);
      this.cyl(R, 2, 0, 0, 0, texMat(stripeTex('#ffffff', T.alt, 8), 4, 1), { parent: p, dynamic: true });
      const sp = (0.35 + this.rng.range(0, 0.3)) * (i % 2 ? 1 : -1);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2, r = k % 2 ? 5.5 : 3;
        const b = this.cyl(0.9, 2.2, Math.cos(a) * r, 2.1, Math.sin(a) * r, new THREE.MeshStandardMaterial({ color: '#141300', emissive: '#fbf000', emissiveIntensity: 0.5, roughness: 0.3, metalness: 0.4 }), { parent: p, dynamic: true, kind: 'bumper', force: 11, seg: 24 });
      }
      this.anims.push((dt, t) => { p.rotation.y = t * sp; });
      this.addWaypoint(this.rng.range(-2, 2), cz, 5, y);
      cz += R + 0.5;
    }
    this.floor(20, 4, 0, y, cz + 2, T.floor);
    return { z: cz + 4, y };
  }

  seg_doors(z, y) {
    const T = this.theme;
    const len = 40;
    this.floor(20, len, 0, y, z + len / 2, T.floor);
    this.box(1, 6, len, -10.5, y + 2, z + len / 2, T.wall);
    this.box(1, 6, len, 10.5, y + 2, z + len / 2, T.wall);
    const rows = 3;
    const doorW = 3.4, n = 5;
    for (let r = 0; r < rows; r++) {
      const cz = z + 8 + r * 11;
      const open = this.rng.shuffle([0, 1, 2, 3, 4]).slice(0, r === rows - 1 ? 2 : 3);
      const row = { z: cz, doors: [] };
      const total = n * doorW + (n + 1) * 0.6;
      // pillars
      for (let i = 0; i <= n; i++) {
        const x = -total / 2 + 0.3 + i * (doorW + 0.6);
        this.box(0.6, 5.5, 1.2, x, y + 2.75, cz, mat('#ffffff'));
      }
      this.box(total, 1.5, 1.2, 0, y + 4.75, cz, mat(T.wall));
      // fill walls beside doors to outer walls
      this.box(1.5, 5.5, 1.2, -total / 2 - 0.75, y + 2.75, cz, mat('#ffffff'));
      this.box(1.5, 5.5, 1.2, total / 2 + 0.75, y + 2.75, cz, mat('#ffffff'));
      for (let i = 0; i < n; i++) {
        const x = -total / 2 + 0.6 + doorW / 2 + i * (doorW + 0.6);
        const hinge = this.pivot(x, y, cz + 0.4);
        const dm = texMat(doorTex(), 1, 1);
        const d = this.box(doorW, 4, 0.5, 0, 2, 0, dm, { parent: hinge, dynamic: true });
        const door = { x, col: d.col, hinge, breakable: open.includes(i), broken: false, fall: 0 };
        d.col.climbable = false;
        d.col.data = { door };
        d.col.onTouch = (c, nrm) => {
          if (door.broken || !door.breakable) return;
          if (Math.abs(nrm.z) < 0.5) return;
          door.broken = true; d.col.enabled = false;
          door.dir = c.pos.z < cz ? 1 : -1;
          G.audio.play('break', c.audibility() + 0.2);
          G.fx.parts.emit(new THREE.Vector3(x, y + 2, cz), 22, { color: ['#ffffff', '#fbf000', '#111111'], speed: 7, life: 0.8, size: 0.35, grav: -14 });
          G.fx.shake = Math.max(G.fx.shake, c.isPlayer ? 0.4 : 0.1);
        };
        this.anims.push((dt) => {
          if (door.broken && door.fall < 1) { door.fall = Math.min(1, door.fall + dt * 3); hinge.rotation.x = door.dir * door.fall * Math.PI / 2 * (1 - 0.06 * Math.sin(door.fall * 12) * (1 - door.fall)); }
        });
        row.doors.push(door);
      }
      this.doorRows.push(row);
      this.addWaypoint(0, cz, 0, y);
      this.waypoints[this.waypoints.length - 1].doorRow = row;
    }
    this.addWaypoint(0, z + len - 2, 6, y);
    return { z: z + len, y };
  }

  seg_slope(z, y) {
    const T = this.theme;
    const len = 34, rise = 7;
    const ang = Math.atan2(rise, len);
    const L = Math.hypot(len, rise);
    this.floor(18, 6, 0, y, z + 3, T.floor);
    const ramp = this.box(18, 2, L + 0.4, 0, y + rise / 2 - Math.cos(ang), z + 6 + len / 2, texMat(stripeTex(T.alt, '#ffffff', 5), 1, 4), { rot: [-ang, 0, 0] });
    this.box(1, 3, L, -9.5, y + rise / 2 + 0.6, z + 6 + len / 2, T.wall, { rot: [-ang, 0, 0] });
    this.box(1, 3, L, 9.5, y + rise / 2 + 0.6, z + 6 + len / 2, T.wall, { rot: [-ang, 0, 0] });
    const top = y + rise;
    this.floor(18, 8, 0, top, z + 6 + len + 4, T.floor);
    // ball dispenser at the top
    const spawnZ = z + 6 + len + 5;
    const dispenser = this.box(18, 1.5, 3, 0, top + 6, spawnZ + 2, mat('#111111'), { collide: false });
    let timer = 0;
    const balls = [];
    const bmats = ['#fbf000', '#fbf000', '#fbf000', '#fbf000'].map((c) => texMat(stripeTex(c, '#ffffff', 2), 2, 1, { roughness: 0.25 }));
    this.anims.push((dt) => {
      timer -= dt;
      if (timer <= 0 && this.elapsed > 1) {
        timer = this.rng.range(0.7, 1.3);
        const r = this.rng.range(1.1, 1.6);
        const m = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), this.rng.pick(bmats));
        m.castShadow = true;
        m.position.set(this.rng.range(-7, 7), top + 4, spawnZ);
        this.group.add(m);
        const b = new Ball(m, r, { kind: 'hazard', bounce: 0.2, drag: 0.02 });
        b.vel.set(this.rng.range(-1.5, 1.5), 0, -6);
        b.life = 0;
        this.balls.push(b);
      }
    });
    this.onBallFall = (b) => { b.alive = false; };
    // kill balls that leave the ramp bottom
    this.anims.push((dt) => {
      for (const b of this.balls) { if (b.pos.z < z + 1 && b.alive) { b.alive = false; G.fx.dust(b.pos.clone(), 10); } }
    });
    this.addPickup(-5, y, z + 3);
    this.addWaypoint(0, z + 6 + len / 2, 7, y + rise / 2);
    this.addWaypoint(0, z + 6 + len + 4, 6, top);
    return { z: z + 6 + len + 8, y: top };
  }

  seg_conveyor(z, y) {
    const T = this.theme;
    const len = 36;
    const lanes = [-6, 0, 6];
    const ctex = conveyorTex();
    for (const x of lanes) {
      const m = texMat(ctex, 1, len / 4, { roughness: 0.8 });
      m.map.rotation = Math.PI;
      const sp = this.rng.range(2.5, 4.5);
      const b = this.box(5.6, 2, len, x, y - 1, z + len / 2, m, { conveyor: new THREE.Vector3(0, 0, -sp) });
      this.anims.push((dt) => { m.map.offset.y -= dt * sp / 4; });
    }
    this.box(1, 3, len, -9.3, y + 0.5, z + len / 2, T.wall);
    this.box(1, 3, len, 9.3, y + 0.5, z + len / 2, T.wall);
    // hurdles: some static, some rising
    for (let i = 0; i < 4; i++) {
      const cz = z + 7 + i * 8;
      const rising = this.rng.chance(0.5);
      const p = this.pivot(0, y, cz);
      const h = this.box(17.6, 0.6, 0.6, 0, 0.45, 0, texMat(hazardTex(), 6, 1), { parent: p, dynamic: rising, kind: 'solid', climbable: false });
      h.col.data = { avoid: 'low' };
      this.avoid.push(h.col);
      if (rising) { const ph = this.rng.range(0, 6); this.anims.push((dt, t) => { p.position.y = y + Math.max(0, Math.sin(t * 1.6 + ph)) * 1.3; }); }
    }
    this.addPickup(0, y, z + len / 2);
    this.addWaypoint(0, z + len - 2, 7, y);
    return { z: z + len, y };
  }

  seg_punchers(z, y) {
    const T = this.theme;
    const len = 32;
    this.floor(6, len, 0, y, z + len / 2, T.floor);
    const n = 5;
    for (let i = 0; i < n; i++) {
      const cz = z + 4 + i * 6;
      const side = i % 2 ? 1 : -1;
      this.box(2, 4, 3, side * 9, y + 1, cz, mat('#111111'));
      const p = this.pivot(side * 6.5, y + 0.9, cz);
      const fist = this.box(3, 1.8, 2.4, 0, 0, 0, new THREE.MeshStandardMaterial({ color: '#141300', emissive: '#fbf000', emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.4 }), { parent: p, dynamic: true, kind: 'hazard', force: 18 });
      fist.col.data = { avoid: 'punch' };
      this.avoid.push(fist.col);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 5), mat('#cccccc'));
      rod.rotation.z = Math.PI / 2; rod.position.x = side * 3; p.add(rod);
      const period = this.rng.range(1.8, 2.6), ph = this.rng.range(0, period);
      (this.punchers = this.punchers || []).push({ z: cz, side, period, ph });
      this.anims.push((dt, t) => {
        const k = ((G.time + ph) % period) / period;
        let e = 0;
        if (k < 0.12) e = k / 0.12; else if (k < 0.35) e = 1; else if (k < 0.65) e = 1 - (k - 0.35) / 0.3;
        e = e * e * (3 - 2 * e);
        p.position.x = side * (6.5 - e * 6.0);
      });
    }
    this.addWaypoint(0, z + len - 2, 1.5, y);
    return { z: z + len, y };
  }

  seg_hexhop(z, y) {
    // stepping stones of varying heights with a few bounce pads
    const T = this.theme;
    let cz = z + 2;
    this.floor(14, 4, 0, y, cz, T.floor);
    cz += 2;
    const rows = 5;
    let last = y;
    for (let r = 0; r < rows; r++) {
      cz += 3.9;
      const ny = clamp(last + this.rng.range(-0.6, 0.7), y - 0.5, y + 0.9);
      const xs = [];
      for (let c = -2; c <= 2; c++) {
        if (this.rng.chance(0.18) && !(c === 0 && xs.length === 0)) continue;
        xs.push(c * 4 + (r % 2 ? 2 : 0) - 1);
        const hh = this.rng.range(0, 0.6);
        const col = this.rng.pick([T.alt, T.floor, '#ffffff']);
        this.cyl(2.05, 3, c * 4 + (r % 2 ? 2 : 0) - 1, ny - 1.5 + hh * 0.3, cz, texMat(tileTex(col, T.line), 1, 1), { seg: 6 });
      }
      this.addWaypoint(0, cz, 6, ny);
      this.waypoints[this.waypoints.length - 1].options = xs;
      last = ny;
    }
    cz += 4;
    this.floor(14, 6, 0, y, cz + 2, T.floor);
    return { z: cz + 5, y };
  }

  start() { this.startGate.col.enabled = false; this.startGate.mesh.visible = false; }
  // ---- race logic ----
  update(dt, t) {
    super.update(dt, t);
    this.stepBalls(dt);
    for (const c of this.chars) {
      if (c.out || c.finished) continue;
      // checkpoints
      for (const cp of this.checkpoints) if (c.pos.z > cp.z && c.grounded && (!c.checkpoint || cp.z > c.checkpoint.z)) c.checkpoint = cp;
      c.progress = c.pos.z;
      if (c.pos.z > this.finishZ && c.pos.y > this.finishY - 2) this.finish(c);
    }
    if (this.qualified.size >= this.qualifyCount || this.elapsed >= this.timeLimit) this.done = true;
  }
  finish(c) {
    if (this.qualified.has(c) || this.qualified.size >= this.qualifyCount) return;
    this.qualified.add(c);
    c.finished = true; c.qualified = true; c.release(); if (c.heldBy) c.heldBy.release();
    const i = this.qualified.size - 1;
    c.place3(new THREE.Vector3(-9 + (i % 7) * 3, this.finishY + 0.1, this.celebrateZ + Math.floor(i / 7) * 2.5), Math.PI);
    c.celebrate = true; c.grounded = true;
    G.fx.parts.confetti(new THREE.Vector3(0, this.finishY + 9, this.finishZ), 60, 18, 6);
    G.onQualified && G.onQualified(c, i + 1);
  }
  onFall(c) {
    if (G.falls) G.falls.push(`${c.name.slice(0, 5)} ${c.pos.x.toFixed(1)},${c.pos.z.toFixed(1)} ${c.state} wp${c.brain && c.brain.wp}`);
    if (this.segRanges) { const sg = this.segRanges.find((r) => c.pos.z >= r.z0 && c.pos.z < r.z1); if (sg) sg.falls = (sg.falls || 0) + 1; }
    G.fx.splash(new THREE.Vector3(c.pos.x, this.slime.position.y + 0.2, c.pos.z), this.theme.slime);
    G.audio.play('splash', c.audibility() + 0.2);
    c.respawnT = 0.8; c.hiddenForRespawn = true;
    const cp = c.checkpoint || { p: this.spawns[0].p };
    this.respawn(c, cp.p);
  }
  standings() {
    const arr = this.chars.filter((c) => !c.out);
    arr.sort((a, b) => (b.finished - a.finished) || (b.progress - a.progress));
    return arr;
  }
  results() {
    // qualified already set; everyone else eliminated
    return this.qualified;
  }
  hud() { return { a: `${this.qualified.size} / ${this.qualifyCount}`, aLabel: 'QUALIFIED' }; }
}

function finishTex() {
  return canvasTex('finish', 1024, 96, (g, w, h) => {
    g.fillStyle = '#05070d'; g.fillRect(0, 0, w, h);
    glowLine(g, '#fbf000', 4, () => { g.beginPath(); g.moveTo(0, 6); g.lineTo(w, 6); g.moveTo(0, h - 6); g.lineTo(w, h - 6); });
    g.fillStyle = '#e8fbff'; g.shadowColor = '#fbf000'; g.shadowBlur = 24; g.font = '900 64px "Orbitron", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('F I N I S H', w / 2, h / 2 + 3);
  });
}
function checkerTex() {
  const t = canvasTex('checker', 256, 32, (g, w, h) => {
    for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? '#05070d' : '#bff6ff'; g.fillRect(x * 16, y * 16, 16, 16); }
  });
  t.magFilter = THREE.NearestFilter;
  return t;
}
function doorTex() {
  return canvasTex('door', 128, 160, (g, w, h) => {
    g.fillStyle = '#060a12'; g.fillRect(0, 0, w, h);
    glowLine(g, '#fbf000', 4, () => { g.beginPath(); g.rect(10, 10, w - 20, h - 20); });
    g.fillStyle = '#fbf000'; g.shadowColor = '#fbf000'; g.shadowBlur = 14; g.font = '900 58px "Orbitron", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('?', w / 2, h / 2 + 4);
  });
}

// ============================================================
// SURVIVAL: Spin Cycle
// ============================================================
class SurvivalLevel extends Level {
  constructor(seed, chars, elimTarget) {
    super('survival', seed, chars);
    this.elimTarget = elimTarget;
    this.timeLimit = 75;
    this.avoid = [];
    const T = this.theme;
    const R = 17;
    this.R = R;
    this.cyl(R, 2, 0, -1, 0, texMat(tileTex(T.floor, T.line), 8, 1), { seg: 64 });
    // rim ring decoration
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.25, 8, 80), mat('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.3 }));
    rim.rotation.x = Math.PI / 2; rim.position.y = -0.1; this.group.add(rim);
    this.cyl(1.8, 4.5, 0, 2.25, 0, texMat(stripeTex('#111', '#fbf000', 6), 3, 1), { kind: 'bumper', force: 12 });
    this.low = this.pivot(0, 0, 0);
    const la = this.box(R + 1, 0.6, 0.7, (R + 1) / 2, 0.5, 0, texMat(hazardTex(), 6, 1, { emissive: '#331a00' }), { parent: this.low, dynamic: true, kind: 'hazard', force: 15 });
    la.col.data = { avoid: 'low' }; this.avoid.push(la.col);
    const la2 = this.box(R + 1, 0.6, 0.7, -(R + 1) / 2, 0.5, 0, texMat(hazardTex(), 6, 1, { emissive: '#331a00' }), { parent: this.low, dynamic: true, kind: 'hazard', force: 15 });
    la2.col.data = { avoid: 'low' }; this.avoid.push(la2.col);
    this.high = this.pivot(0, 0, 0);
    const ha = this.box(R + 1, 0.6, 0.8, (R + 1) / 2, 1.25, 0, new THREE.MeshStandardMaterial({ color: '#141300', emissive: '#fbf000', emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.4 }), { parent: this.high, dynamic: true, kind: 'hazard', force: 15 });
    ha.col.data = { avoid: 'high' }; this.avoid.push(ha.col);
    this.high.visible = false; ha.col.enabled = false; this.highCol = ha.col;
    this.lowAng = 0; this.highAng = Math.PI / 2;
    this.dir = this.rng.chance(0.5) ? 1 : -1;
    for (let i = 0; i < chars.length; i++) {
      const a = (i / chars.length) * Math.PI * 2;
      const r = 9 + (i % 2) * 4;
      this.spawns.push({ p: new THREE.Vector3(Math.cos(a) * r, 0.1, Math.sin(a) * r), yaw: Math.atan2(-Math.cos(a), -Math.sin(a)) });
    }
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; this.addPickup(Math.cos(a) * 11, 0, Math.sin(a) * 11, i % 2 ? 'shield' : 'spring'); }
    makeDecor(this.decor, this.rng, new THREE.Vector3(), 90);
    this.flyPath = [new THREE.Vector3(30, 22, 30), new THREE.Vector3(-25, 16, 20), new THREE.Vector3(0, 12, -26)];
    this.flyLook = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  }
  update(dt, t) {
    super.update(dt, t);
    if (!G.roundActive) return;
    const e = this.elapsed;
    const lowSp = (0.9 + e * 0.02) * this.dir;
    this.lowAng += lowSp * dt;
    this.low.rotation.y = this.lowAng;
    if (e > 12 && !this.high.visible) { this.high.visible = true; this.highCol.enabled = true; G.audio.play('reveal'); G.toast && G.toast('HIGH ARM INCOMING! DIVE UNDER IT!'); }
    if (this.high.visible) { this.highAng -= (0.7 + e * 0.012) * this.dir * dt; this.high.rotation.y = this.highAng; }
    for (const c of this.chars) if (!c.out) c.progress = this.elapsed;
    if (this.eliminated.size >= this.elimTarget || this.elapsed >= this.timeLimit || this.aliveChars().length <= 1) this.done = true;
  }
  results() { return new Set(this.aliveChars()); }
  hud() { return { a: `${this.aliveChars().length}`, aLabel: 'REMAINING' }; }
}

// ============================================================
// HUNT: Tail Chase
// ============================================================
class HuntLevel extends Level {
  constructor(seed, chars, tails) {
    super('hunt', seed, chars);
    this.timeLimit = 80;
    this.tails = tails;
    this.avoid = [];
    const T = this.theme;
    const S = 44;
    this.floor(S, S, 0, 0, 0, T.floor);
    // low walls with gaps
    for (const s of [-1, 1]) {
      this.box(S * 0.36, 1.4, 1, s * S * 0.32, 0.7, S / 2 + 0.5, T.wall);
      this.box(S * 0.36, 1.4, 1, s * S * 0.32, 0.7, -S / 2 - 0.5, T.wall);
      this.box(1, 1.4, S * 0.36, S / 2 + 0.5, 0.7, s * S * 0.32, T.wall);
      this.box(1, 1.4, S * 0.36, -S / 2 - 0.5, 0.7, s * S * 0.32, T.wall);
    }
    // raised platforms + ramps
    const plats = [[-11, -11], [11, 11], [-11, 11], [11, -11]];
    for (const [x, z] of plats) {
      const h = this.rng.range(1.8, 2.6);
      this.floor(8, 8, x, h, z, T.alt, { h });
      const pad = this.cyl(1.1, 0.3, x - Math.sign(x) * 5.2, 0.15, z, texMat(padTex(), 1, 1), { kind: 'bounce', force: 13 });
      const rot = Math.atan2(h, 7);
      this.box(4, 0.6, 7.6, x, h / 2 - 0.25, z - Math.sign(z) * 7.4, texMat(stripeTex(T.alt, '#ffffff', 4), 1, 2), { rot: [-Math.sign(z) * rot, 0, 0] });
      this.addPickup(x, h, z);
    }
    // center spinner
    const p = this.pivot(0, 0, 0);
    this.cyl(1.4, 1.2, 0, 0.6, 0, texMat(stripeTex('#111', '#fbf000', 4), 2, 1), { kind: 'bumper', force: 10 });
    const arm = this.box(16, 0.5, 0.5, 0, 0.5, 0, texMat(hazardTex(), 6, 1), { parent: p, dynamic: true, kind: 'hazard', force: 12 });
    arm.col.data = { avoid: 'low' }; this.avoid.push(arm.col);
    this.anims.push((dt, t) => { p.rotation.y = t * 0.9; });
    // bumpers
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; this.cyl(0.9, 2, Math.cos(a) * 15, 1, Math.sin(a) * 15, new THREE.MeshStandardMaterial({ color: '#141300', emissive: '#fbf000', emissiveIntensity: 0.5, roughness: 0.3, metalness: 0.4 }), { kind: 'bumper', force: 10, seg: 20 }); }
    for (let i = 0; i < chars.length; i++) {
      const a = (i / chars.length) * Math.PI * 2;
      this.spawns.push({ p: new THREE.Vector3(Math.cos(a) * 17, 0.1, Math.sin(a) * 17), yaw: Math.atan2(-Math.cos(a), -Math.sin(a)) });
    }
    makeDecor(this.decor, this.rng, new THREE.Vector3(), 100);
    this.flyPath = [new THREE.Vector3(34, 26, 34), new THREE.Vector3(-30, 18, 24), new THREE.Vector3(0, 14, -30)];
    this.flyLook = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  }
  start() {
    if (this.started) return; this.started = true;
    const order = this.rng.shuffle(this.chars.slice());
    order.forEach((c, i) => c.setTail(i < this.tails));
  }
  onGrab(a, b) {
    if (b.hasTail && !a.hasTail && b.tailCD <= 0) {
      b.setTail(false); a.setTail(true); a.tailCD = 1.6;
      a.release();
      G.audio.play('steal', Math.max(a.audibility(), b.audibility()));
      G.fx.sparkle(a.pos.clone().add(new THREE.Vector3(0, 1, 0)), '#fbf000');
      if (a.isPlayer) G.toast && G.toast('TAIL GRABBED!');
      if (b.isPlayer) G.toast && G.toast('TAIL STOLEN! GET IT BACK!');
    }
  }
  onFall(c) {
    G.fx.splash(new THREE.Vector3(c.pos.x, this.slime.position.y + 0.2, c.pos.z), this.theme.slime);
    G.audio.play('splash', c.audibility() + 0.2);
    this.respawn(c, this.rng.pick(this.spawns).p);
  }
  update(dt, t) {
    super.update(dt, t);
    for (const c of this.chars) c.progress = c.hasTail ? 1 : 0;
    if (this.elapsed >= this.timeLimit) this.done = true;
  }
  results() { return new Set(this.chars.filter((c) => !c.out && c.hasTail)); }
  hud() { const n = this.chars.filter((c) => c.hasTail).length; return { a: `${n}`, aLabel: 'TAILS' }; }
  dispose() { for (const c of this.chars) c.setTail(false); super.dispose(); }
}

// ============================================================
// LOGIC: Pattern Panic
// ============================================================
const SYMBOLS = ['star', 'heart', 'moon', 'bolt', 'drop', 'diamond', 'circle', 'triangle', 'cross'];
const SYMCOL = { star: '#fbf000', heart: '#fbf000', moon: '#fbf000', bolt: '#fbf000', drop: '#fbf000', diamond: '#fbf000', circle: '#fbf000', triangle: '#fbf000', cross: '#ffffff' };
function drawSymbol(g, s, cx, cy, R) {
  g.fillStyle = SYMCOL[s]; g.strokeStyle = '#ffffff'; g.lineWidth = R * 0.06; g.lineJoin = 'round';
  g.beginPath();
  if (s === 'star') { for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? R * 0.45 : R; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } g.closePath(); }
  else if (s === 'heart') { g.moveTo(cx, cy + R * 0.8); g.bezierCurveTo(cx - R * 1.4, cy - R * 0.1, cx - R * 0.6, cy - R * 1.1, cx, cy - R * 0.4); g.bezierCurveTo(cx + R * 0.6, cy - R * 1.1, cx + R * 1.4, cy - R * 0.1, cx, cy + R * 0.8); }
  else if (s === 'moon') { g.arc(cx, cy, R, Math.PI * 0.3, Math.PI * 1.7); g.arc(cx + R * 0.45, cy - R * 0.1, R * 0.75, Math.PI * 1.6, Math.PI * 0.4, true); g.closePath(); }
  else if (s === 'bolt') { const p = [[0.2, -1], [-0.6, 0.1], [-0.05, 0.1], [-0.25, 1], [0.6, -0.15], [0.05, -0.15]]; p.forEach(([x, y]) => g.lineTo(cx + x * R, cy + y * R)); g.closePath(); }
  else if (s === 'drop') { g.moveTo(cx, cy - R); g.bezierCurveTo(cx + R * 0.2, cy - R * 0.5, cx + R * 0.85, cy, cx + R * 0.75, cy + R * 0.35); g.arc(cx, cy + R * 0.3, R * 0.75, 0, Math.PI); g.bezierCurveTo(cx - R * 0.85, cy, cx - R * 0.2, cy - R * 0.5, cx, cy - R); }
  else if (s === 'diamond') { g.moveTo(cx, cy - R); g.lineTo(cx + R * 0.75, cy); g.lineTo(cx, cy + R); g.lineTo(cx - R * 0.75, cy); g.closePath(); }
  else if (s === 'circle') { g.arc(cx, cy, R * 0.85, 0, Math.PI * 2); }
  else if (s === 'triangle') { g.moveTo(cx, cy - R); g.lineTo(cx + R, cy + R * 0.75); g.lineTo(cx - R, cy + R * 0.75); g.closePath(); }
  else if (s === 'cross') { const w = R * 0.35; g.moveTo(cx - w, cy - R); g.lineTo(cx + w, cy - R); g.lineTo(cx + w, cy - w); g.lineTo(cx + R, cy - w); g.lineTo(cx + R, cy + w); g.lineTo(cx + w, cy + w); g.lineTo(cx + w, cy + R); g.lineTo(cx - w, cy + R); g.lineTo(cx - w, cy + w); g.lineTo(cx - R, cy + w); g.lineTo(cx - R, cy - w); g.lineTo(cx - w, cy - w); g.closePath(); }
  g.fill(); g.stroke();
}
function symTex(s) {
  return canvasTex('sym_' + s, 256, 256, (g, w, h) => {
    g.fillStyle = '#060a12'; g.fillRect(0, 0, w, h);
    glowLine(g, '#7fdcff', 5, () => { g.beginPath(); g.rect(8, 8, w - 16, h - 16); });
    g.shadowColor = SYMCOL[s]; g.shadowBlur = 22;
    drawSymbol(g, s, w / 2, h / 2, 82);
  });
}
function blankTileTex(c) {
  return canvasTex('blank' + c, 128, 128, (g, w, h) => {
    g.fillStyle = '#060a12'; g.fillRect(0, 0, w, h);
    glowLine(g, c, 4, () => { g.beginPath(); g.rect(5, 5, w - 10, h - 10); });
    g.fillStyle = c; g.globalAlpha = 0.35; g.font = '900 60px "Orbitron", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', w / 2, h / 2 + 4);
  });
}

class LogicLevel extends Level {
  constructor(seed, chars, elimTarget) {
    super('logic', seed, chars);
    this.elimTarget = elimTarget;
    this.timeLimit = 999;
    const T = this.theme;
    const N = 4, S = 4.4, gap = 0.7;
    this.tiles = [];
    const total = N * S + (N - 1) * gap;
    this.blankMat = texMat(blankTileTex(T.floor), 1, 1);
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x = -total / 2 + S / 2 + i * (S + gap), z = -total / 2 + S / 2 + j * (S + gap);
      const topMat = this.blankMat;
      const sideMat = mat(this.theme.line);
      const m = new THREE.Mesh(rbox(S, 1.2, S), [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
      m.position.set(x, -0.6, z); m.castShadow = true; m.receiveShadow = true;
      this.group.add(m);
      const col = this.world.addBox(m, S, 1.2, S, { dynamic: true });
      this.tiles.push({ m, col, x, z, sym: null, baseY: -0.6, drop: 0 });
    }
    this.total = total;
    // big screen
    const scr = new THREE.Group(); scr.position.set(0, 11, -total / 2 - 9); this.group.add(scr);
    const frame = new THREE.Mesh(rbox(12, 9, 0.8), mat('#111111')); scr.add(frame);
    this.screenCanvas = document.createElement('canvas'); this.screenCanvas.width = 512; this.screenCanvas.height = 384;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas); this.screenTex.colorSpace = THREE.SRGBColorSpace;
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(11, 8.2), new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false }));
    sm.position.z = 0.42; scr.add(sm);
    this.box(1, 11, 1, -4, 5.5 - 11, 0, mat('#111111'), { parent: scr, collide: false });
    this.box(1, 11, 1, 4, 5.5 - 11, 0, mat('#111111'), { parent: scr, collide: false });
    this.screen = scr;
    this.cycle = 0; this.maxCycles = 5;
    this.phase = 'wait'; this.phaseT = 0; this.target = null;
    for (let i = 0; i < chars.length; i++) {
      const t = this.tiles[i % this.tiles.length];
      this.spawns.push({ p: new THREE.Vector3(t.x + this.rng.range(-1.2, 1.2), 0.1, t.z + this.rng.range(-1.2, 1.2)), yaw: Math.PI });
    }
    this.drawScreen('GET READY', null, 0);
    makeDecor(this.decor, this.rng, new THREE.Vector3(), 90);
    this.flyPath = [new THREE.Vector3(0, 20, 26), new THREE.Vector3(24, 14, 10), new THREE.Vector3(0, 10, 18)];
    this.flyLook = [new THREE.Vector3(0, 4, -8), new THREE.Vector3(), new THREE.Vector3(0, 4, -8)];
  }
  drawScreen(text, sym, frac) {
    const g = this.screenCanvas.getContext('2d'), w = 512, h = 384;
    g.fillStyle = '#04070d'; g.fillRect(0, 0, w, h);
    glowLine(g, '#fbf000', 3, () => { g.beginPath(); g.rect(4, 4, w - 8, h - 8); g.moveTo(4, 56); g.lineTo(w - 4, 56); });
    g.fillStyle = '#fbf000'; g.font = '900 30px "Orbitron", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(`PATTERN PANIC  ${Math.min(this.cycle + 1, this.maxCycles)}/${this.maxCycles}`, w / 2, 30);
    if (sym) {
      g.save(); g.shadowColor = SYMCOL[sym]; g.shadowBlur = 30; drawSymbol(g, sym, w / 2, 210, 105); g.restore();
    } else {
      g.fillStyle = '#e8fbff'; g.shadowColor = '#fbf000'; g.shadowBlur = 20; g.font = '900 50px "Orbitron", "Arial Black", sans-serif'; g.fillText(text, w / 2, 210); g.shadowBlur = 0;
    }
    if (frac > 0) { g.fillStyle = '#fbf000'; g.fillRect(20, h - 30, (w - 40) * frac, 14); }
    this.screenTex.needsUpdate = true;
  }
  shuffleSymbols() {
    const kinds = Math.min(SYMBOLS.length, 4 + this.cycle);
    const pool = this.rng.shuffle(SYMBOLS.slice()).slice(0, kinds);
    const n = this.tiles.length;
    const targetCount = Math.max(1, 4 - this.cycle);
    this.target = pool[0];
    const arr = [];
    for (let i = 0; i < targetCount; i++) arr.push(pool[0]);
    while (arr.length < n) arr.push(pool[1 + (arr.length % (pool.length - 1))]);
    this.rng.shuffle(arr);
    this.tiles.forEach((t, i) => { t.sym = arr[i]; });
  }
  setTileFaces(show) {
    for (const t of this.tiles) {
      const top = show ? (t.symMat = t.symMat || {}, t.symMat[t.sym] || (t.symMat[t.sym] = texMat(symTex(t.sym), 1, 1))) : this.blankMat;
      t.m.material[2] = top;
    }
  }
  update(dt, t) {
    super.update(dt, t);
    if (!G.roundActive) return;
    this.phaseT += dt;
    const c = this.cycle;
    const showDur = Math.max(2.5, 5 - c * 0.6), targetDur = Math.max(2.2, 4 - c * 0.4);
    if (this.phase === 'wait' && this.phaseT > 1) { this.phase = 'show'; this.phaseT = 0; this.shuffleSymbols(); this.setTileFaces(true); G.audio.play('reveal'); this.memorize && this.memorize(); }
    else if (this.phase === 'show') { this.drawScreen('MEMORIZE!', null, 1 - this.phaseT / showDur); if (this.phaseT > showDur) { this.phase = 'hide'; this.phaseT = 0; this.setTileFaces(false); G.audio.play('tick'); } }
    else if (this.phase === 'hide') { this.drawScreen('...', null, 0); if (this.phaseT > 1.2) { this.phase = 'target'; this.phaseT = 0; G.audio.play('reveal'); } }
    else if (this.phase === 'target') {
      this.drawScreen('', this.target, 1 - this.phaseT / targetDur);
      if (Math.floor(this.phaseT * 2) !== Math.floor((this.phaseT - dt) * 2)) G.audio.play('tick');
      if (this.phaseT > targetDur) {
        this.phase = 'drop'; this.phaseT = 0; this.setTileFaces(true); G.audio.play('rumble');
        for (const tl of this.tiles) if (tl.sym !== this.target) { tl.col.enabled = false; tl.dropping = true; }
      }
    } else if (this.phase === 'drop') {
      for (const tl of this.tiles) if (tl.dropping) { tl.drop += dt * (4 + tl.drop * 3); tl.m.position.y = tl.baseY - tl.drop; }
      if (this.phaseT > 2.6) { this.phase = 'restore'; this.phaseT = 0; this.cycle++; }
    } else if (this.phase === 'restore') {
      for (const tl of this.tiles) if (tl.dropping) { tl.drop = Math.max(0, tl.drop - dt * 12); tl.m.position.y = tl.baseY - tl.drop; if (tl.drop <= 0) { tl.dropping = false; tl.col.enabled = true; } }
      this.setTileFaces(false);
      if (this.phaseT > 1.6) {
        if (this.cycle >= this.maxCycles || this.eliminated.size >= this.elimTarget || this.aliveChars().length <= 1) this.done = true;
        else { this.phase = 'wait'; this.phaseT = 0; }
      }
    }
    for (const ch of this.chars) if (!ch.out) ch.progress = 1;
  }
  results() { return new Set(this.aliveChars()); }
  hud() { return { a: `${this.aliveChars().length}`, aLabel: 'REMAINING' }; }
}

// ============================================================
// TEAM: Ball Brawl
// ============================================================
export const TEAM_COLORS = ['#fbf000', '#ffffff'];
export const TEAM_NAMES = ['YELLOW', 'WHITE'];
class TeamLevel extends Level {
  constructor(seed, chars) {
    super('team', seed, chars);
    this.timeLimit = 90;
    const T = this.theme;
    const W = 46, D = 30;
    this.W = W; this.D = D;
    this.floor(W, D, 0, 0, 0, '#fbf000');
    // field lines
    const lines = new THREE.Mesh(new THREE.PlaneGeometry(W - 1, D - 1), new THREE.MeshBasicMaterial({ map: fieldTex(), transparent: true }));
    lines.rotation.x = -Math.PI / 2; lines.position.y = 0.02; this.group.add(lines);
    // walls with goal openings
    const goalW = 10;
    this.goalW = goalW;
    this.box(W + 2, 2.4, 1, 0, 1.2, D / 2 + 0.5, mat('#ffffff', { transparent: true, opacity: 0.85 }));
    this.box(W + 2, 2.4, 1, 0, 1.2, -D / 2 - 0.5, mat('#ffffff', { transparent: true, opacity: 0.85 }));
    for (const s of [-1, 1]) {
      const segL = (D - goalW) / 2;
      this.box(1, 2.4, segL, s * (W / 2 + 0.5), 1.2, goalW / 2 + segL / 2, mat(TEAM_COLORS[s > 0 ? 1 : 0]));
      this.box(1, 2.4, segL, s * (W / 2 + 0.5), 1.2, -goalW / 2 - segL / 2, mat(TEAM_COLORS[s > 0 ? 1 : 0]));
      // goal box
      const gx = s * (W / 2 + 3.5);
      this.floor(6, goalW + 2, gx, 0, 0, TEAM_COLORS[s > 0 ? 1 : 0]);
      this.box(1, 6, goalW + 2, s * (W / 2 + 7), 3, 0, mat('#ffffff', { transparent: true, opacity: 0.5 }));
      this.box(6, 6, 1, gx, 3, goalW / 2 + 1.5, mat('#ffffff', { transparent: true, opacity: 0.5 }));
      this.box(6, 6, 1, gx, 3, -goalW / 2 - 1.5, mat('#ffffff', { transparent: true, opacity: 0.5 }));
      this.box(1, 1, goalW + 3, s * (W / 2 + 0.5), 5.5, 0, mat('#111111'), { collide: false });
      this.box(1, 5, 1, s * (W / 2 + 0.5), 2.5, goalW / 2 + 1, mat('#111111'));
      this.box(1, 5, 1, s * (W / 2 + 0.5), 2.5, -goalW / 2 - 1, mat('#111111'));
    }
    // ball
    const bm = new THREE.Mesh(new THREE.SphereGeometry(2.2, 32, 20), texMat(ballTex(), 1, 1));
    bm.castShadow = true;
    bm.position.set(0, 3, 0);
    this.group.add(bm);
    this.ball = new Ball(bm, 2.2, { kind: 'push', bounce: 0.45, drag: 0.35, gravity: 22 });
    this.balls.push(this.ball);
    this.score = [0, 0];
    this.resetT = 0;
    // teams
    const order = this.rng.shuffle(chars.slice());
    order.forEach((c, i) => c.setTeam(i % 2, TEAM_COLORS[i % 2]));
    this.teamSizes = [0, 0];
    const counters = [0, 0];
    for (const c of chars) this.teamSizes[c.team]++;
    for (const c of chars) {
      const k = counters[c.team]++;
      const x = (c.team === 0 ? -1 : 1) * (8 + (k % 3) * 3.5);
      const z = -8 + Math.floor(k / 3) * 0 + (k % 5) * 4;
      c.spawn = { p: new THREE.Vector3(x, 0.1, clamp(z, -12, 12)), yaw: c.team === 0 ? Math.PI / 2 : -Math.PI / 2 };
      c.role = k === 0 ? 'defend' : 'attack';
    }
    // team 0 attacks +x goal (team 1's goal at +x)
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) this.addPickup(s * 12, 0, (i ? 1 : -1) * 10, 'turbo');
    makeDecor(this.decor, this.rng, new THREE.Vector3(), 100);
    this.flyPath = [new THREE.Vector3(0, 30, 34), new THREE.Vector3(34, 18, 0), new THREE.Vector3(0, 16, 26)];
    this.flyLook = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  }
  placeSpawns() { for (const c of this.chars) c.place3(c.spawn.p.clone(), c.spawn.yaw); }
  update(dt, t) {
    super.update(dt, t);
    if (!G.roundActive) { this.ball.vel.set(0, 0, 0); this.ball.pos.set(0, 2.2, 0); return; }
    this.stepBalls(dt);
    const b = this.ball;
    if (this.resetT > 0) {
      this.resetT -= dt;
      if (this.resetT <= 0) { b.pos.set(0, 6, 0); b.vel.set(0, 0, 0); G.fx.sparkle(b.pos.clone(), '#ffffff'); }
    } else {
      if (b.pos.x > this.W / 2 + 1.5 && Math.abs(b.pos.z) < this.goalW / 2) this.goal(0);
      else if (b.pos.x < -this.W / 2 - 1.5 && Math.abs(b.pos.z) < this.goalW / 2) this.goal(1);
    }
    for (const c of this.chars) c.progress = this.score[c.team];
    if (this.elapsed >= this.timeLimit) {
      if (this.score[0] === this.score[1] && !this.overtime) { this.overtime = true; this.timeLimit += 20; G.toast && G.toast('OVERTIME! NEXT GOAL WINS'); }
      else this.done = true;
    }
    if (this.overtime && this.score[0] !== this.score[1]) this.done = true;
  }
  goal(team) {
    this.score[team]++;
    this.resetT = 2;
    const p = this.ball.pos.clone();
    G.fx.parts.confetti(p, 120, 8, 12);
    G.fx.firework(p.clone().add(new THREE.Vector3(0, 6, 0)));
    G.audio.play('goal');
    G.toast && G.toast(`${TEAM_NAMES[team]} SCORES!`, TEAM_COLORS[team]);
  }
  onBallFall(b) { b.pos.set(0, 6, 0); b.vel.set(0, 0, 0); }
  onFall(c) {
    G.fx.splash(new THREE.Vector3(c.pos.x, this.slime.position.y + 0.2, c.pos.z), this.theme.slime);
    G.audio.play('splash', c.audibility() + 0.2);
    this.respawn(c, c.spawn.p);
  }
  results() {
    const [a, b] = this.score;
    if (a === b) return new Set(this.chars.filter((c) => !c.out));
    const win = a > b ? 0 : 1;
    return new Set(this.chars.filter((c) => !c.out && c.team === win));
  }
  hud() { return { a: `${this.score[0]} : ${this.score[1]}`, aLabel: 'SCORE', team: true }; }
  dispose() { for (const c of this.chars) c.setTeam(-1); super.dispose(); }
}
function fieldTex() {
  return canvasTex('field', 512, 340, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const L = (fn, c = '#ffffff') => glowLine(g, c, 3, () => { g.beginPath(); fn(); });
    L(() => g.rect(6, 6, w - 12, h - 12));
    L(() => { g.moveTo(w / 2, 6); g.lineTo(w / 2, h - 6); });
    L(() => g.arc(w / 2, h / 2, 50, 0, Math.PI * 2));
    L(() => g.rect(6, h / 2 - 80, 60, 160), '#fbf000'); L(() => g.rect(w - 66, h / 2 - 80, 60, 160), '#ffffff');
  });
}
function ballTex() {
  return canvasTex('ball', 512, 256, (g, w, h) => {
    g.fillStyle = '#0a0e18'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) glowLine(g, '#ffffff', 5, () => { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64 + 64, h); });
    glowLine(g, '#fbf000', 8, () => { g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); });
  });
}

// ============================================================
// FINAL: Tile Tumble (hex layers)
// ============================================================
class FinalLevel extends Level {
  constructor(seed, chars) {
    super('final', seed, chars);
    this.timeLimit = 300;
    this.killY = -26;
    this.slime.position.y = -29;
    const T = this.theme;
    const layers = chars.length > 6 ? 3 : 2;
    const R = 1.9, ringN = 4;
    const layerCols = [T.floor, T.alt, '#fbf000'];
    this.tiles = [];
    const hexGeo = new THREE.CylinderGeometry(R * 0.98, R * 0.98, 0.9, 6);
    const hexEdges = new THREE.EdgesGeometry(hexGeo);
    for (let L = 0; L < layers; L++) {
      const y = -L * 9;
      const baseCol = new THREE.Color(layerCols[L]);
      for (let q = -ringN; q <= ringN; q++) for (let r = -ringN; r <= ringN; r++) {
        const s = -q - r; if (Math.abs(s) > ringN) continue;
        const x = R * 1.5 * q * 1.04, z = R * Math.sqrt(3) * (r + q / 2) * 1.04;
        const m = new THREE.Mesh(hexGeo, new THREE.MeshStandardMaterial({ color: '#0b1220', roughness: 0.7, metalness: 0.2, emissive: baseCol, emissiveIntensity: 0.05 + ((q + r) % 2) * 0.04 }));
        m.add(new THREE.LineSegments(hexEdges, edgeMat(layerCols[L], 2.6)));
        m.rotation.y = Math.PI / 6; m.position.set(x, y - 0.45, z);
        m.castShadow = true; m.receiveShadow = true;
        this.group.add(m);
        const tile = { m, x, z, y, layer: L, state: 'idle', t: 0, base: m.material.emissiveIntensity, col: null };
        tile.col = this.world.addCyl(m, R * 0.98, 0.9, { dynamic: true, onStand: () => { if (tile.state === 'idle' && G.roundActive) { tile.state = 'shake'; tile.t = 0; } } });
        tile.col.data = { tile };
        this.tiles.push(tile);
      }
    }
    this.layers = layers;
    // spawn on top layer ring 3
    const top = this.tiles.filter((t) => t.layer === 0);
    const order = this.rng.shuffle(top.slice()).sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z));
    for (let i = 0; i < chars.length; i++) {
      const t = order[i % order.length];
      this.spawns.push({ p: new THREE.Vector3(t.x, 0.1, t.z), yaw: Math.atan2(-t.x, -t.z) });
    }
    makeDecor(this.decor, this.rng, new THREE.Vector3(), 90);
    this.flyPath = [new THREE.Vector3(26, 12, 26), new THREE.Vector3(-22, -10, 18), new THREE.Vector3(0, 14, -22)];
    this.flyLook = [new THREE.Vector3(0, -6, 0), new THREE.Vector3(0, -9, 0), new THREE.Vector3(0, -4, 0)];
  }
  update(dt, t) {
    super.update(dt, t);
    for (const tl of this.tiles) {
      if (tl.state === 'shake') {
        tl.t += dt;
        const k = tl.t / 0.55;
        tl.m.material.emissiveIntensity = tl.base + Math.min(1, k) * 1.2 * (0.5 + 0.5 * Math.sin(tl.t * 50));
        tl.m.position.x = tl.x + Math.sin(tl.t * 60) * 0.05;
        if (tl.t > 0.55) { tl.state = 'fall'; tl.t = 0; tl.col.enabled = false; if (Math.random() < 0.15) G.audio.play('crack', 0.3); }
      } else if (tl.state === 'fall') {
        tl.t += dt;
        tl.m.position.y -= dt * (4 + tl.t * 25);
        tl.m.scale.setScalar(Math.max(0.01, 1 - tl.t * 0.7));
        if (tl.t > 1.4) { tl.state = 'gone'; tl.m.visible = false; }
      }
    }
    for (const c of this.chars) if (!c.out) c.progress = -c.pos.y * 0 + this.elapsed;
    if (this.aliveChars().length <= 1 && G.roundActive) this.done = true;
    if (this.elapsed > this.timeLimit) this.done = true;
  }
  results() { return new Set(this.aliveChars()); }
  hud() { return { a: `${this.aliveChars().length}`, aLabel: 'REMAINING' }; }
}

export function buildLevel(type, seed, chars, param) {
  if (type === 'race') return new RaceLevel(seed, chars, param);
  if (type === 'survival') return new SurvivalLevel(seed, chars, param);
  if (type === 'hunt') return new HuntLevel(seed, chars, param);
  if (type === 'logic') return new LogicLevel(seed, chars, param);
  if (type === 'team') return new TeamLevel(seed, chars);
  return new FinalLevel(seed, chars);
}
