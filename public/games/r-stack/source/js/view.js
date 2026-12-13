// What you see in R-Stack: a drum of glass blocks that turns under the falling piece. It builds on
// the Bust-A-Bot picture code (galaxy, glass, shards, sparks, picture effects); the block, the drum,
// its base and its crown were modelled in Blender.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { View as Base, ZONE_LOOK } from '../../../bust-a-bot/source/js/view.js';
import { COLS, ROWS, TOP, SHAPES, fallTime } from './engine.js';

export { ZONE_LOOK };
export const PIECE_COLORS = [0x000000, 0x22d3ff, 0xfbf000, 0xb76bff, 0x3dff8a, 0xff3355, 0x4f7dff, 0xff8a1f];   // I O T S Z J L
const STEP = Math.PI * 2 / COLS, MID = 3.83;       // angle of one column; distance of a block's middle from the axis
const BOX = [0, 4, 2, 3, 3, 3, 3, 3];
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));

export class View extends Base {
  static MAX = 400;
  constructor(canvas, glb) {
    super(canvas, glb);
    this.bounds = { w: 13.2, low: -1.9, lowTall: -3.4, high: 19.4 }; this.w = 0; this.resize();
    this.fxZ = 4.5;                 // effects happen on the near side of the drum
    this.angle = 0; this.turnTo = 0; this.lastX = null;
    this.rowLift = new Float32Array(ROWS); this.rowSpeed = new Float32Array(ROWS); this.flashRow = new Float32Array(ROWS);
    this.bump = 0; this.wreck = null;
    this.wallMat = { uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color() }, uHot: { value: 0 }, uLine: { value: 0 } } };   // this game has no back wall
  }

  buildModels() {
    const metal = new THREE.MeshStandardMaterial({ color: 0x10141f, metalness: .92, roughness: .34, envMapIntensity: 1.3 });
    const light = new THREE.MeshStandardMaterial({ color: 0x59657d, metalness: .95, roughness: .22, envMapIntensity: 1.4 });
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0x22d3ff, toneMapped: false });
    this.warmMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfbf000).multiplyScalar(1.6), toneMapped: false });
    const mats = { Metal: metal, MetalLight: light, Glow: this.glowMat, GlowWarm: this.warmMat };
    this.geo = {}; const glb = this.glb;
    this.ready = new Promise((resolve, reject) => new GLTFLoader().parse(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '', (gltf) => {
      gltf.scene.traverse((o) => { if (o.isMesh && mats[o.material.name]) o.material = mats[o.material.name]; });
      const get = (name) => gltf.scene.getObjectByName(name), mesh = (o) => (o.isMesh ? o : o.children.find((c) => c.isMesh));
      this.geo.gem = mesh(get('Gem')).geometry; this.geo.shard = mesh(get('Shard')).geometry; this.geo.block = mesh(get('Block')).geometry;
      const part = {}; for (const name of ['Base', 'BaseGlow', 'Crown', 'CrownGlow', 'Drum', 'DrumGlow']) part[name] = get(name);
      this.arena = new THREE.Group(); this.arena.add(part.Base, part.BaseGlow, part.Crown, part.CrownGlow); this.scene.add(this.arena);
      // the column was modelled 20 rows tall; the drum shows 16, so it and the crown come down to fit
      const dim = new THREE.MeshBasicMaterial({ color: 0x22d3ff, toneMapped: false }); this.dimMat = dim; part.DrumGlow.traverse((o) => { if (o.isMesh) o.material = dim; });
      for (const name of ['Drum', 'DrumGlow']) part[name].scale.y = (TOP + 1.2) / 20.6;
      for (const name of ['Crown', 'CrownGlow']) { part[name].position.y -= 20 - TOP - .4; part[name].scale.x = part[name].scale.z = .9; }
      this.zoneLight.intensity = 22; this.zoneLight.position.set(0, 9, 8);
      this.spin = new THREE.Group(); this.spin.add(part.Drum, part.DrumGlow); this.scene.add(this.spin);     // everything that turns with the drum
      this.finishBalls();
      // the glass shells take the shape of a drum block, and everything rides on the drum
      this.shells.geometry.dispose(); this.shells.geometry = this.geo.block; this.shells.material.depthWrite = true;
      this.spin.add(this.shells, this.gems);
      this.shadow = new THREE.InstancedMesh(this.geo.block, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .16, depthWrite: false, toneMapped: false }), 4);
      this.shadow.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(12).fill(1), 3); this.shadow.frustumCulled = false; this.spin.add(this.shadow);
      // the ring of light that sweeps out when a ring of blocks goes
      this.hoops = []; for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.TorusGeometry(4.4, .07, 8, 96), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); m.rotation.x = Math.PI / 2; m.visible = false; this.scene.add(m); this.hoops.push({ m, t: 9 }); }
      // the red line the stack must stay under
      this.limit = new THREE.Mesh(new THREE.TorusGeometry(4.46, .035, 8, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3355).multiplyScalar(1.4), toneMapped: false, transparent: true, opacity: .8 })); this.limit.rotation.x = Math.PI / 2; this.limit.position.y = TOP; this.scene.add(this.limit);
      this.dots.visible = false; this.ghost.visible = false; this.muzzle.visible = false; this.rings.visible = false;
      resolve();
    }, reject));
  }

  load(game) {
    this.game = game; this.setZone(game.zone); this.lastX = null; this.wreck = null; this.rowLift.fill(0); this.rowSpeed.fill(0); this.flashRow.fill(0);
    this.angle = this.turnTo = -this.centre(game.piece) * STEP;
  }
  centre(p) { return p.x + (BOX[p.id] - 1) / 2; }
  /* Where a cell of the drum is on screen right now: [x, y] for the effects. */
  spot(col, row) { const a = (col + .0) * STEP + this.angle; return [Math.sin(a) * MID * 1.05, row + .5, Math.cos(a)]; }

  handle(e) {
    const g = this.game;
    if (e.type === 'lock') { this.bump = 1; let low = 99; for (const [x, y] of e.cells) { low = Math.min(low, y); const p = this.spot(x, y); if (p[2] > -.2) this.burst(p[0], p[1] - .4, PIECE_COLORS[e.id], 4, 2.5, .3); } if (this.dropped > 1) this.ring(0, low + .3, 0xffffff, 4.9, .25); this.dropped = 0; }
    else if (e.type === 'drop') { this.dropped = e.rows; if (e.rows > 1) this.shake = Math.max(this.shake, Math.min(.5, .12 + e.rows * .02)); }
    else if (e.type === 'clear') {
      const big = e.count >= 4, every = Math.min(4, e.count + 1);     // a ring is 24 blocks: only some of them throw sparks and shards, or the picture washes out
      e.rows.forEach((row, k) => {
        row.cells.forEach((id, c) => { if ((c + k) % every) return; const p = this.spot(c, row.y); if (p[2] > -.35) this.shatterAt(p[0], p[1], id, big); });
        const hoop = this.hoops.find((h) => h.t > .7) || this.hoops[0]; hoop.t = -k * .05; hoop.m.position.y = row.y + .5; hoop.m.visible = true;
      });
      // everything above the lowest ring that went comes down by the number of rings
      const low = e.rows[0].y; for (let y = low; y < ROWS; y++) { this.rowLift[y] += e.count; this.rowSpeed[y] = 0; }
      this.popups.push({ text: '+' + e.gain.toLocaleString('en-US'), x: 0, y: e.rows[e.rows.length - 1].y + 1.4, kind: 'combo' });
      const label = e.backToBack ? 'BACK TO BACK' : ['', '', 'DOUBLE', 'TRIPLE', 'QUAD'][e.count] || (e.combo > 0 ? `COMBO ×${e.combo + 1}` : ''); if (label) this.popups.push({ text: label, x: 0, y: e.rows[e.rows.length - 1].y + 2.5, kind: 'chain' });
      this.shake = Math.max(this.shake, big ? .9 : .25 + e.count * .1); this.ab = Math.max(this.ab, big ? 1.5 : .5); this.flash.intensity = big ? 13 : 8; this.flash.position.set(0, low + 2, 10);
      if (big) { this.shock(0, low + 2); this.slow = .45; }
    } else if (e.type === 'level') { this.setZone(e.zone); if (e.newZone) { this.shock(0, 9); this.ab = 1.4; } for (let i = 0; i < 5; i++) this.burst(rnd(-4.5, 4.5), rnd(2, 15), PIECE_COLORS[1 + (i % 7)], 12, 8, 1); }
    else if (e.type === 'hold') this.ring(0, g.piece.y + 1, this.accent.getHex(), 4.4, .3);
    else if (e.type === 'won') { this.shock(0, 9); this.slow = .35; this.ab = 1.6; for (let i = 0; i < 8; i++) this.burst(rnd(-5, 5), rnd(2, 16), PIECE_COLORS[1 + (i % 7)], 20, 10, 1.3); }
    else if (e.type === 'lost') { this.tint.set(.5, .02, .05); this.shake = 1; this.ab = 1.5; this.wreck = { row: ROWS - 1, t: 0 }; }
  }
  shatterAt(x, y, id, hard) {
    const hex = PIECE_COLORS[id], n = this.fx ? 4 : 2; this.color.set(hex);
    for (let i = 0; i < n; i++) { if (this.shardList.length >= this.SHARDS) this.shardList.shift(); const a = rnd(6.283), v = rnd(2, 7); this.shardList.push({ x, y, z: this.fxZ + rnd(-.2, .3), vx: Math.cos(a) * v, vy: Math.sin(a) * v + 2, vz: rnd(0, 5), rx: rnd(6), ry: rnd(6), sx: rnd(-12, 12), sy: rnd(-12, 12), life: rnd(.5, 1), max: 1, s: rnd(1.2, 2.6), r: this.color.r, g: this.color.g, b: this.color.b }); }
    this.burst(x, y, hex, 3, 6, .45);        // a whole ring is a lot of blocks: few sparks each
  }

  update(dtReal, state) {
    if (!this.arena) return;
    const dt = this.beginFrame(dtReal, state), g = this.game, D = this.dummy, col = this.color; let n = 0;
    this.home.y = this.lookY + this.home.z * .15;                    // look a little down on the drum, so the rings read as rings
    if (this.accent) this.dimMat.color.copy(this.accent).multiplyScalar(.5);
    const put = (c, y, id, glow, squash = 1) => {
      if (n >= this.MAX) return;
      D.position.set(0, y, 0); D.rotation.set(0, c * STEP, 0); D.scale.set(1, squash, 1); D.updateMatrix();
      this.shells.setMatrixAt(n, D.matrix); this.gems.setMatrixAt(n, D.matrix);
      col.set(PIECE_COLORS[id] || 0x596070); this.shells.instanceColor.setXYZ(n, col.r, col.g, col.b);
      col.multiplyScalar(glow); this.gems.instanceColor.setXYZ(n, col.r, col.g, col.b); n++;
    };
    let danger = 0;
    if (g) {
      // the drum turns so the falling piece stays in front of you
      const p = g.piece, here = this.centre(p);
      if (this.lastX === null) this.lastX = here;
      let d = here - this.lastX; d -= Math.round(d / COLS) * COLS; this.turnTo -= d * STEP; this.lastX = here;
      this.angle += (this.turnTo - this.angle) * Math.min(1, dt * 16); this.spin.rotation.y = this.angle;
      // rows above a cleared ring fall into place
      for (let y = 0; y < ROWS; y++) { if (this.rowLift[y] > 0) { this.rowSpeed[y] += 60 * dt; this.rowLift[y] = Math.max(0, this.rowLift[y] - this.rowSpeed[y] * dt); if (this.rowLift[y] === 0 && y < 3) this.bump = Math.max(this.bump, .6); } this.flashRow[y] = Math.max(0, this.flashRow[y] - dt * 3); }
      this.bump = Math.max(0, this.bump - dt * 6); const squash = 1 - Math.sin(this.bump * Math.PI) * .05;
      if (this.wreck) { this.wreck.t += dt; while (this.wreck.t > .045 && this.wreck.row >= 0) { this.wreck.t -= .045; const y = this.wreck.row--; for (let c = 0; c < COLS; c++) if (g.grid[y] && g.grid[y][c]) { const s = this.spot(c, y); if (s[2] > -.3) this.shatterAt(s[0], s[1], g.grid[y][c], false); } } }
      const gone = this.wreck ? this.wreck.row : ROWS;
      for (let y = 0; y < Math.min(ROWS, gone + 1); y++) for (let c = 0; c < COLS; c++) if (g.grid[y][c]) put(c, y * squash + this.rowLift[y], g.grid[y][c], .62 + this.flashRow[y] * 2, squash);
      const live = state !== 'over' && g.status !== 'lost' && g.status !== 'won';
      let ghosts = 0;
      if (live && p) {
        const step = g.soft ? Math.min(.045, fallTime(g.level)) : fallTime(g.level), slide = g.grounded() ? 0 : Math.min(1, g.fall / step);
        for (const [x, y] of SHAPES[p.id][p.rot]) put(p.x + x, p.y + y - slide, p.id, 1.7 + .25 * Math.sin(this.time * 6));
        if (this.guide) { const gh = g.ghost(); if (gh.y < p.y - 1) { col.set(PIECE_COLORS[p.id]); for (const [x, y] of SHAPES[p.id][p.rot]) { D.position.set(0, gh.y + y, 0); D.rotation.set(0, (p.x + x) * STEP, 0); D.scale.set(1, 1, 1); D.updateMatrix(); this.shadow.setMatrixAt(ghosts, D.matrix); this.shadow.instanceColor.setXYZ(ghosts, col.r, col.g, col.b); ghosts++; } } }
      }
      this.shadow.count = ghosts; this.shadow.instanceMatrix.needsUpdate = true; this.shadow.instanceColor.needsUpdate = true;
      danger = THREE.MathUtils.clamp((g.height() - 11) / 6, 0, 1);
      this.limit.material.opacity = .35 + danger * .6 * (.6 + .4 * Math.sin(this.time * 9)); this.limit.rotation.z = this.time * .3;
    }
    for (const h of this.hoops) { if (h.t > .7) { h.m.visible = false; continue; } h.t += dt; const q = Math.max(0, h.t) / .7; h.m.scale.setScalar(1 + q * 1.6); h.m.material.opacity = h.t < 0 ? 0 : (1 - q) * .55; }
    this.danger = danger;
    this.shells.count = n; this.gems.count = n;
    for (const m of [this.shells, this.gems]) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
    this.finishFrame(dt, dtReal);
  }
}
