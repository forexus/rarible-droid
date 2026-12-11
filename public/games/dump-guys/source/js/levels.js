import * as THREE from 'three';
import { G, RNG, clamp, lerp } from './util.js';
import { World, Ball } from './physics.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { tileTex, discTex, hexTex, stripeTex, hazardTex, conveyorTex, padTex, makeSlime, makeDecor, animateDecor, canvasTex, star, glowLine, neonMat } from './fx.js';
import { model, kitMat, geo } from './assets.js';

// ---------- material / mesh helpers ----------
const matCache = {};
const SWAP = { '#111111': '#0c1126', '#111': '#0c1126', '#ffffff': '#dfe6f2', '#555555': '#56608a', '#cccccc': '#b9c2d6' };
function mat(color, o = {}) {
  const k = color + JSON.stringify(o);
  if (!matCache[k]) matCache[k] = new THREE.MeshStandardMaterial({ color: SWAP[color] || color, roughness: 0.42, metalness: 0.25, ...o });
  return matCache[k];
}
function texMat(tex, rx, ry, o = {}) {
  const { emissive, emissiveIntensity, ...rest } = o;
  return neonMat(tex, rx, ry, rest);
}
const hazMat = () => mat('#ff3a5a', { emissive: '#ff3a5a', emissiveIntensity: 0.35, roughness: 0.35 });
const geoCache = {};
const B = 2;   // edge of the standard building block
let _blockGeo = null;
const blockGeo = () => _blockGeo || (_blockGeo = Object.assign(new RoundedBoxGeometry(B, B, B, 1, 0.13), { userData: { shared: true } }));
// Rounded blocks, like Solvable's. Thin or tiny pieces stay plain boxes.
function rbox(w, h, d) {
  const k = `${w.toFixed(2)},${h.toFixed(2)},${d.toFixed(2)}`;
  if (!geoCache[k]) {
    const m = Math.min(w, h, d);
    geoCache[k] = m >= 0.5 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(0.22, m * 0.22)) : new THREE.BoxGeometry(w, h, d);
  }
  return geoCache[k];
}

const THEMES = [
  { floor: '#38e8ff', line: '#38e8ff', alt: '#b48cff', wall: '#2b3a6e', slime: '#38e8ff', sky: ['#040716', '#16224f'], fog: '#0a1030', glow: '#38e8ff' },
  { floor: '#b48cff', line: '#b48cff', alt: '#38e8ff', wall: '#3a3478', slime: '#b48cff', sky: ['#07051a', '#2a1a55'], fog: '#100a30', glow: '#b48cff' },
  { floor: '#3affc0', line: '#3affc0', alt: '#fbf000', wall: '#1f4a5c', slime: '#3affc0', sky: ['#03101a', '#0f3a4a'], fog: '#06202a', glow: '#3affc0' },
  { floor: '#ffc930', line: '#ffc930', alt: '#38e8ff', wall: '#4a3a52', slime: '#ff8a1e', sky: ['#0c0612', '#3a1a3a'], fog: '#1a0c22', glow: '#ff9a40' },
];

export const ROUND_INFO = {
  race: { title: 'GAUNTLET GALLOP', kind: 'RACE', desc: 'Reach the finish line before the spots run out!', music: 'race' },
  dizzy: { title: 'DIZZY HEIGHTS', kind: 'RACE', desc: 'Spinning discs, crumbling bridges and howling fans. Keep your feet!', music: 'race' },
  skyway: { title: 'SKY CLIMB', kind: 'RACE', desc: 'Climb the steps, dodge the meteors and reach the summit.', music: 'race' },
  survival: { title: 'SPIN CYCLE', kind: 'SURVIVAL', desc: 'Jump the low arm, dive under the high one. Don\'t fall off!', music: 'survival' },
  storm: { title: 'METEOR STORM', kind: 'SURVIVAL', desc: 'Watch the warning rings. Meteors smash the floor away.', music: 'survival' },
  hunt: { title: 'TAIL CHASE', kind: 'HUNT', desc: 'Grab a golden tail and keep it until the timer runs out.', music: 'hunt' },
  keys: { title: 'KEY RUSH', kind: 'COLLECT', desc: 'Collect 5 golden keys before the spots run out.', music: 'hunt' },
  logic: { title: 'PATTERN PANIC', kind: 'LOGIC', desc: 'Memorize the tiles. Stand on the symbol shown on the big screen.', music: 'logic' },
  team: { title: 'BALL BRAWL', kind: 'TEAM', desc: 'Push the giant ball into the other team\'s goal. Most goals wins!', music: 'team' },
  final: { title: 'TILE TUMBLE', kind: 'FINAL', desc: 'Tiles crumble under your feet. Be the last Dump Guy standing!', music: 'final' },
  climb: { title: 'CROWN CLIMB', kind: 'FINAL', desc: 'One crown at the top. First to reach it wins the show!', music: 'final' },
};
export const RACE_POOLS = {
  race: ['sweeper', 'pendulums', 'gaps', 'bumpers', 'doors', 'slope', 'conveyor', 'punchers', 'hexhop', 'fans', 'carousel', 'crumble', 'steps', 'meteors'],
  dizzy: ['carousel', 'bumpers', 'gaps', 'hexhop', 'crumble', 'fans', 'sweeper'],
  skyway: ['slope', 'steps', 'conveyor', 'punchers', 'meteors', 'pendulums', 'doors'],
  climb: ['steps', 'slope', 'gaps', 'crumble', 'punchers', 'carousel'],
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
    let col = null;
    if (opts.collide !== false) col = this.world.addBox(m, w, h, d, opts);
    return { mesh: m, col };
  }
  /**
   * A platform. Like Solvable's, it is assembled from identical 2 x 2 x 2 rounded blocks, each wearing the
   * whole tile texture once per face, so nothing is ever stretched. All blocks of one platform are a single
   * instanced draw call; the collider is one box around them.
   */
  floor(w, d, x, topY, z, color, opts = {}) {
    const h = opts.h || 2, c = color || this.theme.floor;
    if (opts.parent || opts.dynamic || opts.rot || h < 1.6) {
      // moving or thin pieces stay one slab, with the texture repeated once per 2 units
      const m = texMat(tileTex(c, this.theme.line), Math.max(1, Math.round(w / B)), Math.max(1, Math.round(d / B)));
      return this.box(w, h, d, x, topY - h / 2, z, m, opts);
    }
    const nx = Math.max(1, Math.round(w / B)), nz = Math.max(1, Math.round(d / B)), ny = Math.max(1, Math.round(h / B));
    const key = 'block' + c + this.theme.line;
    if (!matCache[key]) matCache[key] = neonMat(tileTex(c, this.theme.line), 1, 1);
    const inst = new THREE.InstancedMesh(blockGeo(), matCache[key], nx * nz * ny);
    const M = new THREE.Matrix4();
    let i = 0;
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) for (let k = 0; k < ny; k++) {
      M.makeTranslation((a - (nx - 1) / 2) * B, -(k + 0.5) * B, (b - (nz - 1) / 2) * B);
      inst.setMatrixAt(i++, M);
    }
    inst.position.set(x, topY, z);
    inst.castShadow = false; inst.receiveShadow = true;   // platforms only receive shadows: halves their cost
    inst.computeBoundingSphere(); inst.computeBoundingBox();
    this.group.add(inst);
    // collider: an unscaled holder at the centre of the slab
    const holder = new THREE.Object3D(); holder.position.set(x, topY - h / 2, z); this.group.add(holder);
    const col = opts.collide !== false ? this.world.addBox(holder, nx * B, h, nz * B, opts) : null;
    return { mesh: inst, col };
  }
  cyl(r, h, x, y, z, material, opts = {}) {
    const seg = opts.seg || 40;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), typeof material === 'string' ? mat(material) : material);
    m.position.set(x, y, z);
    m.castShadow = opts.cast !== false; m.receiveShadow = true;
    (opts.parent || this.group).add(m);
    let col = null;
    if (opts.collide !== false) col = this.world.addCyl(m, r, h, opts);
    return { mesh: m, col };
  }
  /** A Blender model with an (unscaled) holder that carries its collider. */
  prop(name, x, y, z, o = {}) {
    const holder = new THREE.Group(); holder.position.set(x, y, z);
    (o.parent || this.group).add(holder);
    const m = model(name, { glow: o.glow || this.theme.line, suit: o.suit, scale: o.scale, receive: true, key: o.own ? false : undefined });
    if (o.rot) m.rotation.set(o.rot[0], o.rot[1], o.rot[2]);
    if (o.off) m.position.set(o.off[0], o.off[1], o.off[2]);
    holder.add(m);
    let col = null;
    if (o.cyl) col = this.world.addCyl(holder, o.cyl[0], o.cyl[1], o);
    else if (o.box) col = this.world.addBox(holder, o.box[0], o.box[1], o.box[2], o);
    return { mesh: holder, model: m, col };
  }
  /** Material for the top of a round object: rings and spokes drawn to fit the circle (never square tiles). */
  roundTop(color, R = 2) {
    const c = color || this.theme.floor, big = R >= 8, k = 'round' + c + this.theme.line + big;
    return matCache[k] || (matCache[k] = neonMat(discTex(c, this.theme.line, big), 1, 1));
  }
  /** Material for the top of a six-sided object. */
  hexTop(color) {
    const c = color || this.theme.floor, k = 'hextop' + c + this.theme.line;
    return matCache[k] || (matCache[k] = neonMat(hexTex(c, this.theme.line), 1, 1));
  }
  /** Round floor. */
  disc(R, h, x, y, z, color, opts = {}) {
    const T = this.theme, c = color || T.floor;
    const side = texMat(stripeTex(c, '#ffffff', 12), Math.max(2, Math.round(R / 1.5)), 1), top = this.roundTop(c, R);
    return this.cyl(R, h, x, y, z, [side, top, top], { seg: 64, ...opts });
  }
  /** A meteor that drops on (x, z) after a warning ring. onHit(pos) runs when it lands. */
  meteor(x, y, z, r = 1.1, onHit) {
    const m = new THREE.Group(); m.add(model('Meteor', { scale: r })); m.position.set(x, y + 27, z); this.group.add(m);
    const b = new Ball(m, r, { kind: 'hazard', bounce: 0, drag: 0 });
    b.meteor = true; b.floorY = y; b.onHit = onHit; b.vel.set(0, -4, 0);
    this.balls.push(b);
    (this.warns = this.warns || []).push({ x, z, until: this.elapsed + 1.6 });
    G.fx.warn(new THREE.Vector3(x, y, z), r * 2.8, 1.38);
  }
  meteorHit(b) {
    b.alive = false;
    const p = new THREE.Vector3(b.pos.x, b.floorY, b.pos.z);
    G.fx.ring(p, '#ff8a1e', 6, 0.45); G.fx.dome(p, '#ff8a1e', 3.4, 0.4); G.fx.decal(p, '#ff8a1e', 2.6, 2.2);
    G.fx.parts.emit(new THREE.Vector3(p.x, p.y + 0.3, p.z), 26, { color: ['#ff8a1e', '#fbf000', '#2a2f52'], speed: 11, up: 1.2, life: 0.7, size: 0.34, glow: 2, grav: -14 });
    const near = G.camera ? Math.max(0, Math.min(1, 1.4 - G.camera.position.distanceTo(p) / 30)) : 0.3;
    G.audio.play('meteor', near); G.fx.shake = Math.max(G.fx.shake, near * 0.5); G.fx.light(new THREE.Vector3(p.x, p.y + 1.5, p.z), '#ff9a40', 200 * near);
    for (const c of this.chars) {
      if (c.out || c.finished || c.remote) continue;
      const dx = c.pos.x - p.x, dz = c.pos.z - p.z, d = Math.hypot(dx, dz);
      if (d < 3.4 && Math.abs(c.pos.y - p.y) < 3) c.knock(new THREE.Vector3(dx / (d || 1), 0.3, dz / (d || 1)).normalize(), 10 * (1 - d / 5), 8, 1.2);
    }
    if (b.onHit) b.onHit(p);
  }
  pivot(x, y, z, parent) {
    const p = new THREE.Group(); p.position.set(x, y, z);
    (parent || this.group).add(p);
    return p;
  }
  addPickup(x, y, z, fixedType) {
    const g = new THREE.Group();
    const cube = model('Pickup', { glow: '#fbf000', rim: 0.5 });
    g.add(cube);
    const halo = new THREE.Mesh(HALO_GEO, HALO_MAT);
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
          if (c.remote) continue;
          c.pickup(p.fixedType || types[(Math.random() * types.length) | 0]);
          G.fx.pickupBurst(new THREE.Vector3(p.g.position.x, p.base - 1.1, p.g.position.z), '#fbf000');
          p.cd = 9; p.g.visible = false;
          if (G.net) G.net.event('pk', this.pickups.indexOf(p));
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
      if (b.meteor) { if (b.grounded) this.meteorHit(b); else if (b.pos.y < b.floorY - 4) b.alive = false; }
      if (b.pos.y < this.killY - 4) this.onBallFall && this.onBallFall(b);
      if (!b.alive) { this.group.remove(b.mesh); this.balls.splice(i, 1); }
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
    if (G.net && !c.remote) G.net.event('out', c.netId);
    G.onEliminated && G.onEliminated(c);
  }
  /** Is there solid, standable ground under this point? */
  solidAt(x, y, z) {
    const hit = this.world.groundBelow(x, y + 1.5, z, 5, (k) => k.enabled && k.kind !== 'hazard');
    return !!hit && hit.n.y > 0.55 && !(hit.c.data && hit.c.data.tile && hit.c.data.tile.state !== 'idle');
  }
  /** Put a character back on its feet at p. Never drops it into a gap: tries a few spots, then the fallbacks. */
  respawn(c, p, fallbacks = []) {
    c.release(); if (c.heldBy) c.heldBy.release();
    this.world.refreshDynamic();
    let spot = null;
    for (const base of [p, ...fallbacks]) {
      for (let i = 0; i < 6 && !spot; i++) {
        const jx = i === 5 ? 0 : (Math.random() - 0.5) * 4, jz = i === 5 ? 0 : (Math.random() - 0.5) * 2;
        if (this.solidAt(base.x + jx, base.y, base.z + jz)) spot = new THREE.Vector3(base.x + jx, base.y + 0.5, base.z + jz);
      }
      if (spot) break;
    }
    if (!spot) { spot = p.clone(); spot.y += 0.5; }
    c.place3(spot, p.yaw || 0);
    c.invuln = 1.2;
    G.fx.beam(c.pos.clone(), '#ffffff', 10, 0.8, 0.5);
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
    const keep = new Set([...Object.values(geoCache), HALO_GEO]);
    this.group.traverse((o) => { if (o.geometry && !keep.has(o.geometry) && !o.geometry.userData.shared) o.geometry.dispose(); });
  }
}

const HALO_GEO = new THREE.TorusGeometry(0.85, 0.045, 6, 32);
const HALO_MAT = new THREE.MeshStandardMaterial({ color: '#ffc930', metalness: 1, roughness: 0.25, emissive: '#7a5200', emissiveIntensity: 0.8 });
let _pickupTex = null;
function pickupTex() {
  if (_pickupTex) return _pickupTex;
  _pickupTex = canvasTex('pickup', 128, 128, (g, w, h) => {
    g.fillStyle = '#0f1632'; g.fillRect(0, 0, w, h);
    glowLine(g, '#fbf000', 5, () => { g.beginPath(); g.rect(8, 8, w - 16, h - 16); });
    g.fillStyle = '#fbf000'; g.shadowColor = '#fbf000'; g.shadowBlur = 16; g.font = '900 78px "Sora", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('?', w / 2, h / 2 + 4);
  });
  return _pickupTex;
}

// ============================================================
// RACE: procedural obstacle course
// ============================================================
class RaceLevel extends Level {
  constructor(seed, chars, qualifyCount, variant = 'race') {
    super('race', seed, chars);
    this.variant = variant; this.info = ROUND_INFO[variant] || ROUND_INFO.race;
    this.winds = [];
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
    const segs = [...new Set(RACE_POOLS[variant] || RACE_POOLS.race)];
    const pick = G.forceSegs || this.rng.shuffle(segs.slice()).slice(0, variant === 'climb' ? 5 : 6);
    // doors early is more fun; slope must not be last before finish ramp clash - fine any order
    for (const s of pick) {
      this.addCheckpoint(z, y);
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
    this.addCheckpoint(z, y);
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
    if (variant === 'climb') {
      const cr = model('Crown', { scale: 5, rim: 0.6 }); cr.position.set(0, y + 5, this.finishZ + 8); this.group.add(cr);
      this.anims.push((dt, t) => { cr.rotation.y = t * 0.8; cr.position.y = y + 5 + Math.sin(t * 2) * 0.3; });
    }
    this.length = this.finishZ;
    makeDecor(this.decor, this.rng, new THREE.Vector3(0, 0, this.finishZ / 2), 140);
    this.flyPath = [new THREE.Vector3(0, y + 14, this.finishZ + 18), new THREE.Vector3(18, y + 22, this.finishZ * 0.6), new THREE.Vector3(-14, 18, this.finishZ * 0.3), new THREE.Vector3(0, 9, -16)];
    this.flyLook = [new THREE.Vector3(0, y, this.finishZ), new THREE.Vector3(0, y * 0.6, this.finishZ * 0.45), new THREE.Vector3(0, 0, this.finishZ * 0.15), new THREE.Vector3(0, 1, 6)];
  }
  addWaypoint(x, z, w, y) { this.waypoints.push({ x, z, w, y }); }
  // A checkpoint sits on the solid bridge *before* a section (z - 3), never inside the section itself,
  // so respawning can't put anyone over a gap.
  addCheckpoint(z, y) {
    const cp = { z: z - 4, p: new THREE.Vector3(0, y, z - 3), flags: [] };
    for (const sx of [-1, 1]) {
      const f = this.prop('Flag', sx * 4.2, y, z - 3, { rot: [0, sx > 0 ? Math.PI : 0, 0] });
      const rings = model('FlagRings', { glow: '#56608a', key: false }); f.mesh.add(rings); cp.flags.push(rings);
    }
    this.checkpoints.push(cp);
  }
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
      this.cyl(1, high ? 2.6 : 1.4, 0, (high ? 1.3 : 0.7), 0, [texMat(stripeTex('#111', '#fbf000', 4), 2, 1), this.roundTop('#fbf000'), this.roundTop('#fbf000')], { parent: p, dynamic: true, kind: 'bumper', force: 10 });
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
      const ball = new THREE.Group(); ball.add(model('Hammer', { scale: ballR }));
      ball.position.y = -9.2; p.add(ball);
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
        this.cyl(d / 2 + 1, 2, 0, 0, 0, [texMat(stripeTex(T.alt, '#ffffff', 6), 3, 1), this.roundTop(T.alt), this.roundTop(T.alt)], { parent: p, dynamic: true });
        const sp = this.rng.range(0.8, 1.4) * (this.rng.chance(0.5) ? 1 : -1);
        this.anims.push((dt, t) => { p.rotation.y = t * sp; });
        this.addWaypoint(x, cz, 2, ny);
      } else if (kind === 'bounce') {
        this.floor(w, d, x, ny, cz, T.floor);
        this.prop('Pad', x, ny + 0.15, cz, { kind: 'bounce', force: 17, cyl: [1.3, 0.3] });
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
      this.cyl(R, 2, 0, 0, 0, [texMat(stripeTex('#ffffff', T.alt, 8), 4, 1), this.roundTop(T.alt, R), this.roundTop(T.alt, R)], { parent: p, dynamic: true });
      const sp = (0.35 + this.rng.range(0, 0.3)) * (i % 2 ? 1 : -1);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2, r = k % 2 ? 5.5 : 3;
        this.prop('Bumper', Math.cos(a) * r, 2.1, Math.sin(a) * r, { parent: p, dynamic: true, kind: 'bumper', force: 11, cyl: [0.9, 2.2] });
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
        const d = this.prop('Door', 0, 2, 0, { parent: hinge, dynamic: true, box: [doorW, 4, 0.5], off: [0, -2, 0] });
        const door = { x, z: cz, col: d.col, hinge, breakable: open.includes(i), broken: false, fall: 0 };
        d.col.climbable = false;
        d.col.data = { door };
        d.col.onTouch = (c, nrm) => {
          if (door.broken || !door.breakable) return;
          if (Math.abs(nrm.z) < 0.5) return;
          door.broken = true; d.col.enabled = false;
          if (G.net && !door.net) G.net.event('door', this.doorRows.indexOf(row) * 8 + row.doors.indexOf(door));
          door.dir = c.pos.z < cz ? 1 : -1;
          G.audio.play('break', c.audibility() + 0.2);
          G.fx.parts.emit(new THREE.Vector3(x, y + 2, cz), 22, { color: ['#ffffff', '#38e8ff', '#1a2446'], speed: 7, life: 0.8, size: 0.35, grav: -14 });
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
    const ramp = this.box(18, 2, L + 0.4, 0, y + rise / 2 - Math.cos(ang), z + 6 + len / 2, texMat(stripeTex(T.alt, '#ffffff', 5), 1, 4, { roughness: 0.95, metalness: 0 }), { rot: [-ang, 0, 0] });
    this.box(1, 3, L, -9.5, y + rise / 2 + 0.6, z + 6 + len / 2, T.wall, { rot: [-ang, 0, 0] });
    this.box(1, 3, L, 9.5, y + rise / 2 + 0.6, z + 6 + len / 2, T.wall, { rot: [-ang, 0, 0] });
    const top = y + rise;
    this.floor(18, 8, 0, top, z + 6 + len + 4, T.floor);
    // ball dispenser at the top
    const spawnZ = z + 6 + len + 5;
    const dispenser = this.box(18, 1.5, 3, 0, top + 6, spawnZ + 2, mat('#111111'), { collide: false });
    let timer = 0;
    const balls = [];
    this.anims.push((dt) => {
      timer -= dt;
      if (timer <= 0 && this.elapsed > 1) {
        timer = this.rng.range(0.7, 1.3);
        const r = this.rng.range(1.1, 1.6);
        const m = new THREE.Group(); m.add(model('Meteor', { scale: r }));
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
      for (const b of this.balls) { if (!b.meteor && b.pos.z < z + 1 && b.pos.z > z - 6 && b.alive) { b.alive = false; G.fx.dust(b.pos.clone(), 10); } }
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
      const fist = this.prop('Fist', 0, 0, 0, { parent: p, dynamic: true, kind: 'hazard', force: 18, box: [3, 1.8, 2.4], rot: [0, side > 0 ? Math.PI : 0, 0] });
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
        this.cyl(2.05, 3, c * 4 + (r % 2 ? 2 : 0) - 1, ny - 1.5 + hh * 0.3, cz, [texMat(stripeTex(col, '#ffffff', 6), 1, 1), this.hexTop(col), this.hexTop(col)], { seg: 6 });
      }
      this.addWaypoint(0, cz, 6, ny);
      this.waypoints[this.waypoints.length - 1].options = xs;
      last = ny;
    }
    cz += 4;
    this.floor(14, 6, 0, y, cz + 2, T.floor);
    return { z: cz + 5, y };
  }

  // ---- new sections ----
  seg_fans(z, y) {
    const len = 36, T = this.theme;
    this.floor(8, len, 0, y, z + len / 2, T.floor);
    for (let i = 0; i < 4; i++) {
      const cz = z + 6 + i * 8, side = i % 2 ? 1 : -1;
      const f = this.prop('Fan', side * 7.4, y + 2.0, cz, { rot: [0, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0] });
      const blades = model('FanBlades'); f.model.add(blades);
      const period = 3.2, ph = this.rng.range(0, period);
      const w = { x0: -5, x1: 5, z0: cz - 2.2, z1: cz + 2.2, y0: y - 0.5, y1: y + 4, fx: -side * 30, on: 0 };
      this.winds.push(w);
      this.anims.push((dt, t) => {
        w.on = ((t + ph) % period) / period < 0.6 ? 1 : 0;
        blades.rotation.z += dt * (w.on ? 26 : 5);
        if (w.on && Math.random() < 0.5) G.fx.parts.emit(new THREE.Vector3(side * 6.5, y + 0.6 + Math.random() * 2.2, cz + (Math.random() - 0.5) * 3), 1, { color: ['#ffffff', '#cfe4ff'], speed: 0.2, life: 0.45, size: 0.22, glow: 1.2, grav: 0, drag: 0, streak: 6, vel: new THREE.Vector3(-side * 26, 0, 0), spread: 0 });
      });
    }
    this.addPickup(0, y, z + len / 2);
    this.addWaypoint(0, z + len / 2, 1.5, y);
    this.addWaypoint(0, z + len - 2, 2, y);
    return { z: z + len, y };
  }
  seg_carousel(z, y) {
    const T = this.theme; let cz = z;
    this.floor(14, 4, 0, y, cz + 2, T.floor); cz += 4;
    for (let i = 0; i < 3; i++) {
      const R = 5.2; cz += R + 1.6;
      const p = this.pivot(0, y - 1, cz);
      const c = i % 2 ? T.alt : T.floor;
      this.cyl(R, 2, 0, 0, 0, [texMat(stripeTex(c, '#ffffff', 8), 4, 1), this.roundTop(c, R), this.roundTop(c, R)], { parent: p, dynamic: true, seg: 40 });
      const arm = this.box(R * 2 - 0.6, 0.5, 0.5, 0, 1.55, 0, texMat(hazardTex(), 5, 1), { parent: p, dynamic: true, kind: 'hazard', force: 12 });
      arm.col.data = { avoid: 'low' }; this.avoid.push(arm.col);
      const sp = this.rng.range(0.7, 1.1) * (i % 2 ? 1 : -1);
      this.anims.push((dt, t) => { p.rotation.y = t * sp; });
      this.addWaypoint(this.rng.range(-1.5, 1.5), cz, 2.5, y);
      cz += R;
    }
    cz += 1.6;
    this.floor(14, 5, 0, y, cz + 2.5, T.floor); this.addWaypoint(0, cz + 2.5, 5, y);
    return { z: cz + 5, y };
  }
  seg_crumble(z, y) {
    const T = this.theme; let cz = z;
    this.floor(14, 4, 0, y, cz + 2, T.floor); cz += 4.3;
    const R = 1.9, rows = 8; this.crumble = this.crumble || [];
    for (let r = 0; r < rows; r++) {
      const xs = [], zz = cz + 1.7 + r * 3.5;
      for (let c = -2; c <= 2; c++) {
        const x = c * 4 + (r % 2 ? 2 : 0); if (Math.abs(x) > 8.5) continue;
        const m = new THREE.Group(); m.position.set(x, y - 0.45, zz);
        const tm = kitMat({ glow: T.alt, key: false, rim: 0.2 });
        m.add(model('HexTile', { material: tm, scale: [R * 0.98, 1, R * 0.98], receive: true })); this.group.add(m);
        const tile = { m, x, z: zz, y: y - 0.45, state: 'idle', t: 0, flash: tm.userData.u.uFlash, col: null };
        tile.col = this.world.addCyl(m, R * 0.98, 0.9, { dynamic: true, onStand: () => { if (tile.state === 'idle' && G.roundActive) { tile.state = 'shake'; tile.t = 0; } } });
        tile.col.data = { tile };
        this.crumble.push(tile); xs.push(x);
      }
      this.addWaypoint(0, zz, 6, y); this.waypoints[this.waypoints.length - 1].options = xs;
    }
    cz += 1.7 + rows * 3.5 - 1.2;
    this.floor(14, 5, 0, y, cz + 2.5, T.floor); this.addWaypoint(0, cz + 2.5, 5, y);
    return { z: cz + 5, y };
  }
  seg_steps(z, y) {
    const T = this.theme; let cz = z, cy = y;
    this.floor(16, 5, 0, cy, cz + 2.5, T.floor); cz += 5;
    for (let i = 0; i < 3; i++) {
      const rise = 1.6, px = (i % 2 ? 1 : -1) * 5;
      this.prop('Pad', px, cy + 0.15, cz - 1.7, { kind: 'bounce', force: 11, cyl: [1.3, 0.3] });
      this.addWaypoint(px, cz - 1.7, 0.6, cy);
      cy += rise;
      this.floor(16, 8, 0, cy, cz + 4, i % 2 ? T.alt : T.floor, { h: 3 });
      this.addWaypoint(px * 0.6, cz + 3.5, 3, cy);
      if (i === 1) this.addPickup(-px, cy, cz + 4);
      cz += 8;
    }
    return { z: cz, y: cy };
  }
  seg_meteors(z, y) {
    const len = 34, T = this.theme;
    this.floor(18, len, 0, y, z + len / 2, T.floor);
    this.box(1, 2, len, -9.5, y + 0.2, z + len / 2, T.wall);
    this.box(1, 2, len, 9.5, y + 0.2, z + len / 2, T.wall);
    let timer = 1;
    this.anims.push((dt) => {
      timer -= dt; if (timer > 0 || this.elapsed < 0.5) return;
      timer = this.rng.range(0.5, 0.95);
      this.meteor(this.rng.range(-7.5, 7.5), y, z + this.rng.range(3, len - 3), this.rng.range(0.9, 1.3));
    });
    this.addPickup(0, y, z + len / 2);
    this.addWaypoint(0, z + len - 2, 7, y);
    return { z: z + len, y };
  }

  start() { this.startGate.col.enabled = false; this.startGate.mesh.visible = false; }
  // ---- race logic ----
  update(dt, t) {
    super.update(dt, t);
    this.stepBalls(dt);
    if (this.crumble) for (const tl of this.crumble) {
      if (tl.state === 'shake') {
        tl.t += dt; tl.flash.value = 0.4 * (0.5 + 0.5 * Math.sin(tl.t * 50)); tl.m.position.x = tl.x + Math.sin(tl.t * 60) * 0.05;
        if (tl.t > 0.7) { tl.state = 'fall'; tl.t = 0; tl.col.enabled = false; }
      } else if (tl.state === 'fall') {
        tl.t += dt; tl.m.position.y -= dt * (4 + tl.t * 25);
        if (tl.t > 4.5) { tl.state = 'idle'; tl.t = 0; tl.m.position.set(tl.x, tl.y, tl.z); tl.flash.value = 0; tl.col.enabled = true; }
      }
    }
    for (const w of this.winds) {
      if (!w.on) continue;
      for (const c of this.chars) {
        if (c.out || c.finished || c.remote) continue;
        const q = c.pos;
        if (q.x > w.x0 && q.x < w.x1 && q.z > w.z0 && q.z < w.z1 && q.y > w.y0 && q.y < w.y1) c.vel.x += w.fx * dt * (c.grounded ? 1 : 1.25);
      }
    }
    for (const c of this.chars) {
      if (c.out || c.finished) continue;
      // checkpoints
      for (const cp of this.checkpoints) if (c.pos.z > cp.z && c.grounded && Math.abs(c.pos.y - cp.p.y) < 2.5 && (!c.checkpoint || cp.z > c.checkpoint.z)) {
        c.checkpoint = cp;
        if (c.isPlayer && !cp.lit) { cp.lit = true; for (const r of cp.flags) r.material.userData.u.uGlow.value.set('#3aff8a'); if (this.checkpoints.indexOf(cp) > 0) { G.fx.beam(cp.p.clone(), '#3aff8a', 12, 1.2, 0.9); G.audio.play('checkpoint'); } }
      }
      c.progress = c.pos.z;
      if (c.pos.z > this.finishZ && c.pos.y > this.finishY - 2 && !c.remote) this.finish(c);
    }
    if (this.qualified.size >= this.qualifyCount || this.elapsed >= this.timeLimit) this.done = true;
  }
  // Online, only the host hands out finishing places; everyone else asks, then applies the host's ruling.
  finish(c, ruled) {
    if (G.net && !G.net.host && !ruled) { if (!c.finAsk || this.elapsed - c.finAsk > 1.5) { c.finAsk = this.elapsed; G.net.toHost('fin', c.netId); } return; }
    if (this.qualified.has(c) || this.qualified.size >= this.qualifyCount) return;
    this.qualified.add(c);
    c.finished = true; c.qualified = true; c.release(); if (c.heldBy) c.heldBy.release();
    const i = this.qualified.size - 1;
    c.place3(new THREE.Vector3(-9 + (i % 7) * 3, this.finishY + 0.1, this.celebrateZ + Math.floor(i / 7) * 2.5), Math.PI);
    c.celebrate = true; c.grounded = true;
    G.fx.parts.confetti(new THREE.Vector3(0, this.finishY + 9, this.finishZ), 60, 18, 6);
    G.fx.beam(c.pos.clone(), '#fbf000', 16, 1.1, 1.0);
    G.onQualified && G.onQualified(c, i + 1);
    if (G.net && G.net.host) G.net.event('q', c.netId);
  }
  onFall(c) {
    if (G.falls) G.falls.push(`${c.name.slice(0, 5)} ${c.pos.x.toFixed(1)},${c.pos.z.toFixed(1)} ${c.state} wp${c.brain && c.brain.wp}`);
    if (this.segRanges) { const sg = this.segRanges.find((r) => c.pos.z >= r.z0 && c.pos.z < r.z1); if (sg) sg.falls = (sg.falls || 0) + 1; }
    G.fx.splash(new THREE.Vector3(c.pos.x, this.slime.position.y + 0.2, c.pos.z), this.theme.slime);
    G.audio.play('splash', c.audibility() + 0.2);
    c.respawnT = 0.8; c.hiddenForRespawn = true;
    // Fell again the instant it respawned (the spot itself is bad): go back one checkpoint instead of looping.
    let i = this.checkpoints.indexOf(c.checkpoint);
    if (c.lastFallT !== undefined && this.elapsed - c.lastFallT < 1.2 && i > 0) { i--; c.checkpoint = this.checkpoints[i]; }
    c.lastFallT = this.elapsed;
    const back = [];
    for (let k = i - 1; k >= 0; k--) back.push(this.checkpoints[k].p);
    back.push(this.spawns[0].p);
    if (i >= 0) this.respawn(c, this.checkpoints[i].p, back); else this.respawn(c, this.spawns[0].p);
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
    g.fillStyle = '#0c1126'; g.fillRect(0, 0, w, h);
    glowLine(g, '#fbf000', 4, () => { g.beginPath(); g.moveTo(0, 6); g.lineTo(w, 6); g.moveTo(0, h - 6); g.lineTo(w, h - 6); });
    g.fillStyle = '#e8fbff'; g.shadowColor = '#fbf000'; g.shadowBlur = 24; g.font = '900 64px "Sora", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('F I N I S H', w / 2, h / 2 + 3);
  });
}
function checkerTex() {
  const t = canvasTex('checker', 256, 32, (g, w, h) => {
    for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? '#0c1126' : '#bff6ff'; g.fillRect(x * 16, y * 16, 16, 16); }
  });
  t.magFilter = THREE.NearestFilter;
  return t;
}
function doorTex() {
  return canvasTex('door', 128, 160, (g, w, h) => {
    g.fillStyle = '#0f1632'; g.fillRect(0, 0, w, h);
    glowLine(g, '#fbf000', 4, () => { g.beginPath(); g.rect(10, 10, w - 20, h - 20); });
    g.fillStyle = '#fbf000'; g.shadowColor = '#fbf000'; g.shadowBlur = 14; g.font = '900 58px "Sora", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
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
    this.disc(R, 2, 0, -1, 0);
    // rim ring decoration
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.25, 8, 80), mat('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.3 }));
    rim.rotation.x = Math.PI / 2; rim.position.y = -0.1; this.group.add(rim);
    this.prop('Bumper', 0, 2.25, 0, { kind: 'bumper', force: 12, cyl: [1.8, 4.5], scale: [2, 2.05, 2] });
    this.low = this.pivot(0, 0, 0);
    const la = this.box(R + 1, 0.6, 0.7, (R + 1) / 2, 0.5, 0, texMat(hazardTex(), 6, 1, { emissive: '#331a00' }), { parent: this.low, dynamic: true, kind: 'hazard', force: 15 });
    la.col.data = { avoid: 'low' }; this.avoid.push(la.col);
    const la2 = this.box(R + 1, 0.6, 0.7, -(R + 1) / 2, 0.5, 0, texMat(hazardTex(), 6, 1, { emissive: '#331a00' }), { parent: this.low, dynamic: true, kind: 'hazard', force: 15 });
    la2.col.data = { avoid: 'low' }; this.avoid.push(la2.col);
    this.high = this.pivot(0, 0, 0);
    const ha = this.box(R + 1, 0.6, 0.8, (R + 1) / 2, 1.25, 0, hazMat(), { parent: this.high, dynamic: true, kind: 'hazard', force: 15 });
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
    this.lowAng = (0.9 * e + 0.01 * e * e) * this.dir;
    this.low.rotation.y = this.lowAng;
    if (e > 12 && !this.high.visible) { this.high.visible = true; this.highCol.enabled = true; G.audio.play('reveal'); G.toast && G.toast('HIGH ARM INCOMING! DIVE UNDER IT!'); }
    if (this.high.visible) { const h = e - 12; this.highAng = Math.PI / 2 - (0.7 * h + 0.012 * (12 * h + h * h / 2)) * this.dir; this.high.rotation.y = this.highAng; }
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
      this.prop('Pad', x - Math.sign(x) * 5.2, 0.15, z, { kind: 'bounce', force: 13, cyl: [1.1, 0.3], scale: 0.85 });
      const rot = Math.atan2(h, 7);
      this.box(4, 0.6, 7.6, x, h / 2 - 0.25, z - Math.sign(z) * 7.4, texMat(stripeTex(T.alt, '#ffffff', 4), 1, 2), { rot: [-Math.sign(z) * rot, 0, 0] });
      this.addPickup(x, h, z);
    }
    // center spinner
    const p = this.pivot(0, 0, 0);
    this.cyl(1.4, 1.2, 0, 0.6, 0, [texMat(stripeTex('#111', '#fbf000', 4), 2, 1), this.roundTop('#fbf000'), this.roundTop('#fbf000')], { kind: 'bumper', force: 10 });
    const arm = this.box(16, 0.5, 0.5, 0, 0.5, 0, texMat(hazardTex(), 6, 1), { parent: p, dynamic: true, kind: 'hazard', force: 12 });
    arm.col.data = { avoid: 'low' }; this.avoid.push(arm.col);
    this.anims.push((dt, t) => { p.rotation.y = t * 0.9; });
    // bumpers
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; this.prop('Bumper', Math.cos(a) * 15, 1, Math.sin(a) * 15, { kind: 'bumper', force: 10, cyl: [0.9, 2], scale: [1, 0.91, 1] }); }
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
      if (G.net && G.net.host) G.net.event('tail', [b.netId, a.netId]);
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
    g.fillStyle = '#0f1632'; g.fillRect(0, 0, w, h);
    glowLine(g, '#38e8ff', 4, () => { g.beginPath(); g.rect(8, 8, w - 16, h - 16); });
    g.shadowColor = SYMCOL[s]; g.shadowBlur = 22;
    drawSymbol(g, s, w / 2, h / 2, 82);
  });
}
function blankTileTex(c) {
  return canvasTex('blank' + c, 128, 128, (g, w, h) => {
    g.fillStyle = '#0f1632'; g.fillRect(0, 0, w, h);
    glowLine(g, c, 4, () => { g.beginPath(); g.rect(5, 5, w - 10, h - 10); });
    g.fillStyle = c; g.globalAlpha = 0.35; g.font = '900 60px "Sora", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', w / 2, h / 2 + 4);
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
    g.fillStyle = '#0c1126'; g.fillRect(0, 0, w, h);
    glowLine(g, '#fbf000', 3, () => { g.beginPath(); g.rect(4, 4, w - 8, h - 8); g.moveTo(4, 56); g.lineTo(w - 4, 56); });
    g.fillStyle = '#fbf000'; g.font = '900 30px "Sora", "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(`PATTERN PANIC  ${Math.min(this.cycle + 1, this.maxCycles)}/${this.maxCycles}`, w / 2, 30);
    if (sym) {
      g.save(); g.shadowColor = SYMCOL[sym]; g.shadowBlur = 30; drawSymbol(g, sym, w / 2, 210, 105); g.restore();
    } else {
      g.fillStyle = '#e8fbff'; g.shadowColor = '#fbf000'; g.shadowBlur = 20; g.font = '900 50px "Sora", "Arial Black", sans-serif'; g.fillText(text, w / 2, 210); g.shadowBlur = 0;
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
    if (!G.roundActive) { this._le = undefined; return; }
    // phase time follows the round clock, so every player sees the same phase online
    const step = this._le === undefined ? dt : Math.max(0, this.elapsed - this._le); this._le = this.elapsed;
    dt = step; this.phaseT += dt;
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
export const TEAM_COLORS = ['#fbf000', '#38e8ff'];
export const TEAM_NAMES = ['YELLOW', 'CYAN'];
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
    const bm = new THREE.Group(); bm.add(model('Ball', { scale: 2.2 }));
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
    L(() => g.rect(6, h / 2 - 80, 60, 160), '#fbf000'); L(() => g.rect(w - 66, h / 2 - 80, 60, 160), '#38e8ff');
  });
}
function ballTex() {
  return canvasTex('ball', 512, 256, (g, w, h) => {
    g.fillStyle = '#0f1632'; g.fillRect(0, 0, w, h);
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
    this.hitTile = (i) => { const t = this.tiles[i]; if (t && t.state === 'idle') { t.state = 'shake'; t.t = 0; } };
    this.tiles = [];
    for (let L = 0; L < layers; L++) {
      const y = -L * 9;
      for (let q = -ringN; q <= ringN; q++) for (let r = -ringN; r <= ringN; r++) {
        const s = -q - r; if (Math.abs(s) > ringN) continue;
        const x = R * 1.5 * q * 1.04, z = R * Math.sqrt(3) * (r + q / 2) * 1.04;
        const m = new THREE.Group(); m.position.set(x, y - 0.45, z);
        const tm = kitMat({ glow: layerCols[L], key: false, rim: 0.2 });
        m.add(model('HexTile', { material: tm, scale: [R * 0.98, 1, R * 0.98], receive: true }));
        this.group.add(m);
        const tile = { m, x, z, y, layer: L, state: 'idle', t: 0, flash: tm.userData.u.uFlash, col: null, idx: this.tiles.length };
        tile.col = this.world.addCyl(m, R * 0.98, 0.9, { dynamic: true, onStand: (c) => { if (tile.state === 'idle' && G.roundActive && !(c && c.remote)) { tile.state = 'shake'; tile.t = 0; if (G.net) G.net.event('tile', tile.idx); } } });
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
  /** Start a tile's collapse (and tell the other players online). */
  breakTile(tile) {
    if (tile.state !== 'idle') return;
    tile.state = 'shake'; tile.t = 0;
    if (G.net) G.net.event('tile', tile.idx);
  }
  update(dt, t) {
    super.update(dt, t);
    // Standing still is no hiding place: a tile you have stood on for a second starts to break,
    // even if you never moved (landing on a tile already breaks it straight away).
    if (G.roundActive) {
      for (const c of this.chars) {
        const tile = !c.out && !c.remote && c.grounded && c.groundCol && c.groundCol.data && c.groundCol.data.tile;
        if (!tile || tile.state !== 'idle') { c.tileStand = 0; c.tileOn = null; continue; }
        if (c.tileOn !== tile) { c.tileOn = tile; c.tileStand = 0; }
        c.tileStand += dt;
        if (c.tileStand >= 1) { this.breakTile(tile); c.tileStand = 0; }
      }
    }
    for (const tl of this.tiles) {
      if (tl.state === 'shake') {
        tl.t += dt;
        const k = tl.t / 0.55;
        tl.flash.value = Math.min(1, k) * 0.5 * (0.5 + 0.5 * Math.sin(tl.t * 50));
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

// ============================================================
// COLLECT: Key Rush
// ============================================================
class KeysLevel extends Level {
  constructor(seed, chars, qualifyCount) {
    super('keys', seed, chars);
    this.qualifyCount = qualifyCount; this.timeLimit = 100; this.need = 5; this.avoid = []; this.seedN = seed % 997;
    const T = this.theme, R = 24; this.R = R;
    this.disc(R, 2, 0, -1, 0);
    this.spots = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3, r = 13, h = 2.2 + (i % 3) * 0.5, x = Math.cos(a) * r, z = Math.sin(a) * r;
      const top = this.hexTop(T.alt);
      this.cyl(2.7, h, x, h / 2, z, [texMat(stripeTex(T.alt, '#ffffff', 6), 3, 1), top, top], { seg: 6 });
      this.prop('Pad', x - Math.cos(a) * 4.2, 0.15, z - Math.sin(a) * 4.2, { kind: 'bounce', force: 12 + (i % 3), cyl: [1.3, 0.3] });
      this.spots.push(new THREE.Vector3(x, h, z));
    }
    this.prop('Bumper', 0, 1.1, 0, { kind: 'bumper', force: 11, cyl: [0.9, 2.2] });
    const p = this.pivot(0, 0, 0);
    const arm = this.box(18, 0.5, 0.5, 0, 0.5, 0, texMat(hazardTex(), 6, 1), { parent: p, dynamic: true, kind: 'hazard', force: 12 });
    arm.col.data = { avoid: 'low' }; this.avoid.push(arm.col);
    this.anims.push((dt, t) => { p.rotation.y = t * 0.8; });
    for (let i = 0; i < 18; i++) {
      const a = this.rng.range(0, Math.PI * 2), r = i % 2 ? this.rng.range(4, 9) : this.rng.range(17, 22);
      this.spots.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    this.keys = [];
    const n = clamp(Math.round(chars.length * 0.7), 5, 14);
    for (let k = 0; k < n; k++) {
      const g = new THREE.Group(); g.add(model('Key', { scale: 1.35, rim: 0.7 })); this.group.add(g);
      const key = { g, gen: 0, hide: 0, spot: null, phase: k * 1.7 };
      this.keys.push(key); this.placeKey(k);
    }
    // winners wait on a deck above the arena
    this.floor(30, 6, 0, 4, -(R + 6), T.alt, { h: 1 });
    for (let i = 0; i < chars.length; i++) {
      const a = (i / chars.length) * Math.PI * 2;
      this.spawns.push({ p: new THREE.Vector3(Math.cos(a) * 19, 0.1, Math.sin(a) * 19), yaw: Math.atan2(-Math.cos(a), -Math.sin(a)) });
    }
    makeDecor(this.decor, this.rng, new THREE.Vector3(), 110);
    this.flyPath = [new THREE.Vector3(36, 26, 36), new THREE.Vector3(-30, 16, 24), new THREE.Vector3(0, 14, -30)];
    this.flyLook = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  }
  placeKey(k) {
    const key = this.keys[k];
    key.spot = this.spots[(k * 7 + key.gen * 13 + this.seedN) % this.spots.length];
    key.g.position.set(key.spot.x, key.spot.y + 0.7, key.spot.z);
  }
  /** Give key k to character c (called locally in solo play, or by the host's ruling online). */
  grantKey(k, c) {
    const key = this.keys[k]; if (!key) return;
    const at = key.g.position.clone();
    key.gen++; key.hide = 0.7; this.placeKey(k);
    G.fx.sparkle(at, '#ffc930'); G.fx.ring(at, '#ffc930', 2.4, 0.35, 0);
    if (!c || c.out) return;
    c.keys = (c.keys || 0) + 1;
    G.audio.play('key', c.audibility());
    if (c.isPlayer) G.toast && G.toast(`KEY ${Math.min(c.keys, this.need)} / ${this.need}`, '#ffc930');
    if (c.keys >= this.need) this.qualify(c);
  }
  qualify(c) {
    if (this.qualified.has(c) || this.qualified.size >= this.qualifyCount) return;
    this.qualified.add(c);
    c.finished = true; c.qualified = true; c.release(); if (c.heldBy) c.heldBy.release();
    const i = this.qualified.size - 1;
    c.place3(new THREE.Vector3(-12 + (i % 9) * 3, 4.1, -(this.R + 7) + Math.floor(i / 9) * 2.2), 0);
    c.celebrate = true; c.grounded = true;
    G.fx.parts.confetti(c.pos.clone().add(new THREE.Vector3(0, 4, 0)), 40, 6, 5); G.fx.beam(c.pos.clone(), '#fbf000', 16, 1.1, 1.0);
    G.onQualified && G.onQualified(c, i + 1);
  }
  onFall(c) {
    G.fx.splash(new THREE.Vector3(c.pos.x, this.slime.position.y + 0.2, c.pos.z), this.theme.slime);
    G.audio.play('splash', c.audibility() + 0.2);
    this.respawn(c, this.rng.pick(this.spawns).p, this.spawns.map((s) => s.p));
  }
  update(dt, t) {
    super.update(dt, t);
    for (let k = 0; k < this.keys.length; k++) {
      const key = this.keys[k];
      key.hide = Math.max(0, key.hide - dt);
      key.g.visible = key.hide <= 0;
      key.g.rotation.y = t * 2.2 + key.phase; key.g.position.y = key.spot.y + 0.7 + Math.sin(t * 2.6 + key.phase) * 0.18;
      if (key.hide > 0 || !G.roundActive) continue;
      for (const c of this.chars) {
        if (c.out || c.finished || c.remote) continue;
        const dx = c.pos.x - key.g.position.x, dz = c.pos.z - key.g.position.z, dy = c.pos.y + 0.6 - key.g.position.y;
        if (dx * dx + dz * dz + dy * dy < 1.7) { if (G.net) { key.hide = 0.5; G.net.claimKey(k, key.gen, c); } else this.grantKey(k, c); break; }
      }
    }
    for (const c of this.chars) c.progress = (c.keys || 0) + (c.finished ? 100 : 0);
    if (this.qualified.size >= this.qualifyCount || this.elapsed >= this.timeLimit) this.done = true;
  }
  results() {
    const q = new Set(this.qualified);
    const rest = this.chars.filter((c) => !c.out && !q.has(c)).sort((a, b) => (b.keys || 0) - (a.keys || 0));
    while (q.size < this.qualifyCount && rest.length) q.add(rest.shift());
    return q;
  }
  hud() { const p = G.player; return { a: `${Math.min((p && p.keys) || 0, this.need)} / ${this.need}`, aLabel: `KEYS · ${this.qualified.size}/${this.qualifyCount} IN` }; }
}

// ============================================================
// SURVIVAL: Meteor Storm
// ============================================================
class StormLevel extends Level {
  constructor(seed, chars, elimTarget) {
    super('storm', seed, chars);
    this.elimTarget = elimTarget; this.timeLimit = 80; this.warns = [];
    const T = this.theme, N = 5, S = 6.2, gap = 0.3;
    const total = N * S + (N - 1) * gap;
    this.tiles = [];
    this.crackMat = mat('#3a2030', { emissive: '#ff5a2a', emissiveIntensity: 0.5 });
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x = -total / 2 + S / 2 + i * (S + gap), z = -total / 2 + S / 2 + j * (S + gap);
      const b = this.box(S, 1.6, S, x, -0.8, z, texMat(tileTex((i + j) % 2 ? T.alt : T.floor, T.line), 1, 1), { dynamic: true });
      this.tiles.push({ m: b.mesh, col: b.col, x, z, hp: 2, state: 'idle', t: 0 });
    }
    // The whole storm is fixed when the level is built, so every player sees the same one.
    this.strikes = [];
    for (let t = 2.5, k = 0; t < this.timeLimit; k++) {
      const big = k % 6 === 5;
      this.strikes.push({ t, tile: Math.min(N * N - 1, this.rng.int(0, N * N - 1)), ox: this.rng.range(-2, 2), oz: this.rng.range(-2, 2), r: big ? 1.9 : 1.2, big });
      t += Math.max(0.35, 1.25 - t * 0.012) * this.rng.range(0.7, 1.3);
    }
    this.next = 0;
    for (let i = 0; i < chars.length; i++) {
      const tl = this.tiles[(i * 7) % this.tiles.length];
      this.spawns.push({ p: new THREE.Vector3(tl.x + this.rng.range(-1.8, 1.8), 0.1, tl.z + this.rng.range(-1.8, 1.8)), yaw: Math.PI });
    }
    makeDecor(this.decor, this.rng, new THREE.Vector3(), 100);
    this.flyPath = [new THREE.Vector3(30, 24, 30), new THREE.Vector3(-26, 16, 20), new THREE.Vector3(0, 13, -28)];
    this.flyLook = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  }
  damage(i, big) {
    const tl = this.tiles[i]; if (tl.state !== 'idle') return;
    tl.hp -= big ? 2 : 1;
    if (tl.hp <= 0) { tl.state = 'fall'; tl.t = 0; tl.col.enabled = false; G.audio.play('crack', 0.7); }
    else tl.m.material = this.crackMat;
  }
  update(dt, t) {
    super.update(dt, t);
    if (!G.roundActive) return;
    this.stepBalls(dt);
    while (this.next < this.strikes.length && this.strikes[this.next].t <= this.elapsed) {
      const s = this.strikes[this.next++], tl = this.tiles[s.tile];
      this.meteor(tl.x + s.ox, 0, tl.z + s.oz, s.r, () => this.damage(s.tile, s.big));
    }
    for (const tl of this.tiles) if (tl.state === 'fall') {
      tl.t += dt; tl.m.position.y -= dt * (3 + tl.t * 22); tl.m.rotation.z += dt * 0.6;
      if (tl.t > 1.6) { tl.state = 'gone'; tl.m.visible = false; }
    }
    for (const c of this.chars) if (!c.out) c.progress = this.elapsed;
    if (this.eliminated.size >= this.elimTarget || this.elapsed >= this.timeLimit || this.aliveChars().length <= 1) this.done = true;
  }
  results() { return new Set(this.aliveChars()); }
  hud() { return { a: `${this.aliveChars().length}`, aLabel: 'REMAINING' }; }
}

export function buildLevel(type, seed, chars, param) {
  if (type === 'race' || type === 'dizzy' || type === 'skyway') return new RaceLevel(seed, chars, param, type);
  if (type === 'climb') return new RaceLevel(seed, chars, 1, 'climb');
  if (type === 'keys') return new KeysLevel(seed, chars, param);
  if (type === 'storm') return new StormLevel(seed, chars, param);
  if (type === 'survival') return new SurvivalLevel(seed, chars, param);
  if (type === 'hunt') return new HuntLevel(seed, chars, param);
  if (type === 'logic') return new LogicLevel(seed, chars, param);
  if (type === 'team') return new TeamLevel(seed, chars);
  return new FinalLevel(seed, chars);
}
