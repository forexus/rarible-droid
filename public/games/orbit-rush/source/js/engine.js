// Orbit Rush rules: a ship in a field that wraps round at every edge, rocks that split, saucers,
// hunters, mines, five bosses, eight weapons. Thirty waves in five zones.
// No drawing and no clocks in here: the same code runs in the page and in the tests.

export const WAVES = 30;
export const ZONES = ['ASTEROID BELT', 'CRYSTAL NEBULA', 'SOLAR STORM', 'FROZEN RIM', 'THE VOID'];
export const BOSSES = ['THE WARDEN', 'PRISM', 'INFERNO', 'GLACIER', 'VOID KING'];
export const WEAPONS = {
  bolt: { name: 'BOLT', rate: .2 }, twin: { name: 'TWIN', rate: .1 }, spread: { name: 'SPREAD', rate: .26 }, lance: { name: 'LANCE', rate: .3 },
  burst: { name: 'BURST', rate: .46 }, seeker: { name: 'SEEKER', rate: .36 }, arc: { name: 'ARC', rate: .2 }, nova: { name: 'NOVA', rate: .6 },
};
export const PICKUPS = ['twin', 'spread', 'lance', 'burst', 'seeker', 'arc', 'nova'];
const ROCK_R = [0, .72, 1.25, 2], ROCK_HP = [0, 1, 2, 4], ROCK_PAY = [0, 100, 50, 20];
const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const turnTo = (a) => { a %= TAU; return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a; };

export function seeded(seed) {
  let s = seed >>> 0;
  return () => { s += 0x6D2B79F5; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/* What a wave holds. Every sixth wave is a boss; a new zone starts after it. */
export function waveSpec(n) {
  const zone = Math.min(4, Math.floor((n - 1) / 6)), boss = n % 6 === 0;
  return {
    zone, boss: boss ? zone : -1, name: boss ? BOSSES[zone] : `WAVE ${n}`,
    rocks: boss ? 2 + zone : Math.min(10, 3 + Math.floor(n * .38)), speed: 1.5 + n * .075, crystals: boss ? 1 : n > 12 ? 2 : 1,
    cometEvery: n >= 4 && !boss ? Math.max(4, 11 - n * .25) : 0, mines: n >= 8 && !boss ? Math.min(5, Math.floor((n - 4) / 4)) : 0,
    saucerEvery: n >= 2 && !boss ? Math.max(6, 16 - n * .35) : 0, saucers: n > 15 ? 2 : 1, hunters: n >= 13 && !boss ? Math.min(4, Math.floor((n - 9) / 4)) : 0,
  };
}

export class Game {
  constructor(options = {}) {
    this.random = seeded(options.seed == null ? Date.now() : options.seed);
    this.w = options.w || 32; this.h = options.h || 18;
    this.score = 0; this.lives = 3; this.wave = 0; this.zone = 0; this.kills = 0;
    this.chain = 0; this.chainT = 0; this.mult = 1; this.best = 1;
    this.weapon = 'bolt'; this.level = 1; this.weaponT = 0; this.cool = 0; this.bombs = 1; this.god = false;
    this.ship = { x: 0, y: 0, vx: 0, vy: 0, a: Math.PI / 2, alive: true, inv: 2.5, dead: 0, shield: 0, r: .55 };
    this.input = { turn: 0, thrust: false, brake: false, fire: false };
    this.rocks = []; this.shots = []; this.foes = []; this.eshots = []; this.drops = []; this.boss = null; this.blasts = [];
    this.events = []; this.ids = 1; this.status = 'ready'; this.time = 0; this.rest = 0; this.spec = null;
    this.startWave = clamp(options.wave || 1, 1, WAVES); this.nextLife = 40000;
  }
  start() { if (this.status === 'ready' || this.status === 'paused') { this.status = 'playing'; if (!this.wave) this.beginWave(this.startWave); } }
  pause() { if (this.status === 'playing') this.status = 'paused'; }
  emit(type, data) { this.events.push({ type, ...data }); }
  rnd(a = 1, b) { return b === undefined ? this.random() * a : a + this.random() * (b - a); }
  /* The short way from one spot to another, across an edge if that is nearer. */
  dx(d) { const w = this.w; return d > w / 2 ? d - w : d < -w / 2 ? d + w : d; }
  dy(d) { const h = this.h; return d > h / 2 ? d - h : d < -h / 2 ? d + h : d; }
  wrap(o) { const w = this.w / 2, h = this.h / 2; if (o.x > w) o.x -= this.w; else if (o.x < -w) o.x += this.w; if (o.y > h) o.y -= this.h; else if (o.y < -h) o.y += this.h; }
  dist(a, b) { return Math.hypot(this.dx(a.x - b.x), this.dy(a.y - b.y)); }
  /* A spot on the edge of the field, away from the ship. */
  edge(min = 6) {
    for (let i = 0; i < 30; i++) {
      const side = Math.floor(this.rnd(4)), p = side < 2 ? { x: (side ? 1 : -1) * this.w / 2, y: this.rnd(-this.h / 2, this.h / 2) } : { x: this.rnd(-this.w / 2, this.w / 2), y: (side === 2 ? 1 : -1) * this.h / 2 };
      if (this.dist(p, this.ship) > min || i === 29) return p;
    }
  }

  /* ---------- waves ---------- */
  beginWave(n) {
    const spec = this.spec = waveSpec(n), was = this.zone; this.wave = n; this.zone = spec.zone; this.rest = 0;
    for (let i = 0; i < spec.rocks; i++) this.addRock(3, null, i < spec.crystals && n > 1 ? 'crystal' : 'rock');
    for (let i = 0; i < spec.mines; i++) { const p = this.edge(8); this.foes.push({ id: this.ids++, type: 'mine', x: p.x, y: p.y, vx: 0, vy: 0, r: .8, hp: 2, t: 0, arm: -1, a: 0 }); }
    for (let i = 0; i < spec.hunters; i++) this.addFoe('hunter');
    this.saucerT = spec.saucerEvery ? spec.saucerEvery * .6 : 0; this.cometT = spec.cometEvery ? spec.cometEvery * .7 : 0;
    if (spec.boss >= 0) { const k = spec.boss; this.boss = { id: this.ids++, kind: k, x: 0, y: this.h / 2 + 3, vx: 0, vy: 0, tx: 0, ty: this.h * .22, r: 2.3 + k * .15, hp: 70 + k * 45, max: 70 + k * 45, t: 0, a: 0, c1: 2.5, c2: 4, c3: 6, c4: 8, c5: 7, spiral: 0, beam: null, wild: false, move: 0 }; this.emit('boss', { kind: k }); }
    this.emit('wave', { wave: n, zone: spec.zone, newZone: spec.zone !== was || n === this.startWave, boss: spec.boss, name: spec.name });
  }
  addRock(size, from, kind = 'rock') {
    const p = from || this.edge(7), speed = this.spec.speed * (size === 3 ? .7 : size === 2 ? 1 : 1.35) * this.rnd(.7, 1.25), a = this.rnd(TAU);
    const rock = { id: this.ids++, kind, size, r: ROCK_R[size], hp: ROCK_HP[size] + (kind === 'crystal' ? 2 : 0) + (size === 3 ? Math.floor(this.zone / 2) : 0), x: p.x, y: p.y, vx: Math.cos(a) * speed + (from ? from.vx * .4 : 0), vy: Math.sin(a) * speed + (from ? from.vy * .4 : 0), variant: Math.floor(this.rnd(4)), born: this.time };
    this.rocks.push(rock); return rock;
  }
  addFoe(type) {
    const z = this.zone, p = this.edge(9);
    if (type === 'saucer') { const dir = this.rnd() < .5 ? 1 : -1; this.foes.push({ id: this.ids++, type, x: -dir * this.w / 2, y: this.rnd(-this.h * .35, this.h * .35), vx: dir * (3 + z * .4), vy: 0, r: .95, hp: 3 + Math.floor(z / 2), t: this.rnd(6), cool: 1.4, way: 0, a: 0 }); this.emit('saucer', {}); }
    else if (type === 'hunter') this.foes.push({ id: this.ids++, type, x: p.x, y: p.y, vx: 0, vy: 0, r: .75, hp: 2 + Math.floor(z / 2), t: 0, cool: 2.5, a: 0 });
  }

  /* ---------- the ship ---------- */
  fire() {
    const s = this.ship, W = WEAPONS[this.weapon], L = this.level, ca = Math.cos(s.a), sa = Math.sin(s.a), x = s.x + ca * .9, y = s.y + sa * .9;
    this.cool = W.rate;
    const shot = (kind, angle, speed, o = {}) => this.shots.push({ id: this.ids++, kind, x: x + (o.side || 0) * -sa, y: y + (o.side || 0) * ca, vx: Math.cos(angle) * speed + s.vx * .3, vy: Math.sin(angle) * speed + s.vy * .3, a: angle, life: o.life || .85, dmg: o.dmg || 1, r: o.r || .22, hit: o.pierce ? new Set() : null });
    switch (this.weapon) {
      case 'bolt': shot('bolt', s.a, 23); break;
      case 'twin': shot('twin', s.a, 27, { side: .32 }); shot('twin', s.a, 27, { side: -.32 }); if (L > 1) shot('twin', s.a, 27); if (L > 2) { shot('twin', s.a + .12, 27, { side: .5 }); shot('twin', s.a - .12, 27, { side: -.5 }); } break;
      case 'spread': { const n = 1 + L; for (let i = -n; i <= n; i++) shot('spread', s.a + i * .13, 21, { life: .6 }); break; }
      case 'lance': shot('lance', s.a, 36, { dmg: 1 + L, r: .4, pierce: true, life: .6 }); break;
      case 'burst': shot('burst', s.a, 15, { dmg: 2, r: .34, life: 1.1 }); if (L > 2) { shot('burst', s.a + .22, 15, { dmg: 2, r: .34, life: 1.1 }); shot('burst', s.a - .22, 15, { dmg: 2, r: .34, life: 1.1 }); } break;
      case 'seeker': for (let i = 0; i <= L; i++) shot('seeker', s.a + (i - L / 2) * .5, 12, { dmg: 2, r: .3, life: 2.4 }); break;
      case 'arc': this.arc(s.x, s.y, s.a, 2 + L * 2); break;
      case 'nova': { const r = 3.4 + L * .9; this.emit('nova', { x: s.x, y: s.y, r }); this.blast(s.x, s.y, r, 2, true); break; }
    }
    this.emit('fire', { weapon: this.weapon, level: L });
  }
  /* Chain lightning: the nearest thing ahead, then on to whatever is near that. */
  arc(x, y, a, jumps) {
    const hit = new Set(), pts = [[x + Math.cos(a) * .9, y + Math.sin(a) * .9]]; let from = { x, y }, range = 9.5, cone = 1;
    for (let j = 0; j < jumps; j++) {
      let best = null, bd = 1e9;
      for (const o of this.targets()) {
        if (hit.has(o)) continue; const dx = this.dx(o.x - from.x), dy = this.dy(o.y - from.y), d = Math.hypot(dx, dy) - o.r;
        if (d > range) continue; if (cone < 3 && Math.abs(turnTo(Math.atan2(dy, dx) - a)) > cone) continue;
        if (d < bd) { bd = d; best = o; }
      }
      if (!best) break;
      hit.add(best); pts.push([from.x + this.dx(best.x - from.x), from.y + this.dy(best.y - from.y)]); from = { x: pts[pts.length - 1][0], y: pts[pts.length - 1][1] }; range = 5.5; cone = 9;
      this.damage(best, 1);
    }
    if (pts.length === 1) pts.push([x + Math.cos(a) * 4.5 + this.rnd(-.6, .6), y + Math.sin(a) * 4.5 + this.rnd(-.6, .6)]);
    this.emit('arc', { pts });
  }
  targets() { return this.boss ? [...this.rocks, ...this.foes, this.boss] : [...this.rocks, ...this.foes]; }
  bomb() {
    if (this.status !== 'playing' || !this.ship.alive || this.bombs < 1) return false;
    this.bombs--; const hits = [];
    for (const o of this.targets()) { hits.push([o.x, o.y]); this.damage(o, o === this.boss ? 14 : 6); }
    this.eshots.length = 0; this.ship.inv = Math.max(this.ship.inv, 1.2);
    this.emit('bomb', { x: this.ship.x, y: this.ship.y, hits }); return true;
  }
  /* Everything within r of a spot takes damage. friendly: set off by the player, so it spares the ship. */
  blast(x, y, r, dmg, friendly) {
    for (const o of this.targets()) if (Math.hypot(this.dx(o.x - x), this.dy(o.y - y)) < r + o.r) this.damage(o, dmg);
    if (!friendly && this.ship.alive && Math.hypot(this.dx(this.ship.x - x), this.dy(this.ship.y - y)) < r + .3) this.hurt();
  }
  score_(points, x, y, big) { const gain = points * this.mult; this.score += gain; if (big) this.emit('points', { x, y, gain }); while (this.score >= this.nextLife) { this.nextLife += 60000; if (this.lives < 5) { this.lives++; this.emit('life', {}); } } }
  kill(x, y) { this.kills++; this.chain++; this.chainT = 3; const m = Math.min(8, 1 + Math.floor(this.chain / 6)); if (m !== this.mult) { this.mult = m; this.best = Math.max(this.best, m); this.emit('combo', { mult: m, x, y }); } }
  drop(x, y, kind) {
    if (!kind) { const q = this.rnd(); kind = q < .7 ? PICKUPS[Math.floor(this.rnd(PICKUPS.length))] : q < .85 ? 'shield' : q < .97 ? 'bomb' : 'life'; }
    this.drops.push({ id: this.ids++, kind, x, y, vx: this.rnd(-1, 1), vy: this.rnd(-1, 1), life: 11 });
  }
  damage(o, dmg) {
    if (o.hp <= 0) return; o.hp -= dmg; o.flash = 1;
    if (o === this.boss) { if (o.hp <= 0) this.bossDead(); else { this.emit('boss-hit', { x: o.x, y: o.y }); if (!o.wild && o.hp < o.max * .35) { o.wild = true; this.emit('berserk', {}); } } return; }
    if (o.hp > 0) { this.emit('hit', { x: o.x, y: o.y, rock: !o.type }); return; }
    if (o.type) {   // a saucer, a hunter or a mine
      this.foes.splice(this.foes.indexOf(o), 1); this.kill(o.x, o.y); this.score_(o.type === 'saucer' ? 300 : o.type === 'hunter' ? 500 : 150, o.x, o.y, true);
      this.emit('foe', { x: o.x, y: o.y, kind: o.type });
      if (o.type === 'mine') { this.emit('explode', { x: o.x, y: o.y, r: 2.6 }); this.blast(o.x, o.y, 2.6, 2, false); }
      else if (this.rnd() < (o.type === 'saucer' ? .5 : .3)) this.drop(o.x, o.y);
      return;
    }
    const i = this.rocks.indexOf(o); if (i < 0) return; this.rocks.splice(i, 1); this.kill(o.x, o.y);
    this.score_(o.kind === 'comet' ? 200 : ROCK_PAY[o.size] + (o.kind === 'crystal' ? 150 : 0), o.x, o.y, o.kind !== 'rock');
    this.emit('rock', { x: o.x, y: o.y, size: o.size, kind: o.kind, r: o.r, vx: o.vx, vy: o.vy });
    if (o.kind === 'crystal') this.drop(o.x, o.y); else if (o.kind === 'rock' && this.rnd() < .035) this.drop(o.x, o.y);
    if (o.kind !== 'comet' && o.size > 1) for (let k = 0; k < 2; k++) this.addRock(o.size - 1, o);
  }
  bossDead() {
    const b = this.boss; this.boss = null; this.eshots.length = 0; this.kill(b.x, b.y); this.score_(5000 + b.kind * 2500, b.x, b.y, true);
    this.drop(b.x - 1, b.y, 'life'); this.drop(b.x + 1, b.y); this.drop(b.x, b.y + 1, 'bomb');
    for (const f of this.foes.slice()) this.damage(f, 99);
    this.emit('boss-dead', { x: b.x, y: b.y, kind: b.kind });
  }
  /* The ship is hit. A shield takes one hit; otherwise a life goes. */
  hurt() {
    const s = this.ship; if (!s.alive || s.inv > 0 || this.god) return;
    if (s.shield > 0) { s.shield--; s.inv = 1.2; this.emit('shield-hit', { x: s.x, y: s.y }); return; }
    s.alive = false; this.lives--; this.chain = 0; this.mult = 1; this.level = 1;
    this.emit('died', { x: s.x, y: s.y });
    if (this.lives <= 0) { this.status = 'lost'; this.emit('lost', {}); } else s.dead = 1.7;
  }
  take(d) {
    if (d.kind === 'shield') this.ship.shield = Math.min(2, this.ship.shield + 1);
    else if (d.kind === 'bomb') this.bombs = Math.min(3, this.bombs + 1);
    else if (d.kind === 'life') { if (this.lives < 5) this.lives++; else this.score_(2000, d.x, d.y, true); }
    else { if (this.weapon === d.kind) this.level = Math.min(3, this.level + 1); else { this.weapon = d.kind; this.level = Math.max(1, this.level - 1); } this.weaponT = 16; }
    this.score_(50, d.x, d.y, false); this.emit('pickup', { kind: d.kind, level: this.level, x: d.x, y: d.y });
  }

  /* ---------- time ---------- */
  update(dt) {
    if (this.status !== 'playing') return;
    const n = Math.max(1, Math.ceil(dt / .017)); for (let i = 0; i < n && this.status === 'playing'; i++) this.step(dt / n);
  }
  step(dt) {
    const s = this.ship, I = this.input, W2 = this.w / 2, H2 = this.h / 2; this.time += dt;
    // the ship
    if (s.alive) {
      s.a = turnTo(s.a + clamp(I.turn, -1, 1) * 4.4 * dt); s.inv = Math.max(0, s.inv - dt);
      if (I.thrust) { s.vx += Math.cos(s.a) * 17 * dt; s.vy += Math.sin(s.a) * 17 * dt; }
      const drag = Math.exp(-(I.brake ? 3.2 : .42) * dt); s.vx *= drag; s.vy *= drag;
      const v = Math.hypot(s.vx, s.vy); if (v > 13) { s.vx *= 13 / v; s.vy *= 13 / v; }
      s.x += s.vx * dt; s.y += s.vy * dt; this.wrap(s);
      this.cool -= dt; if (I.fire && this.cool <= 0) this.fire();
      if (this.weaponT > 0) { this.weaponT -= dt; if (this.weaponT <= 0) { this.weapon = 'bolt'; this.level = 1; this.emit('weapon-end', {}); } }
    } else if (s.dead > 0) { s.dead -= dt; if (s.dead <= 0) { Object.assign(s, { x: 0, y: 0, vx: 0, vy: 0, a: Math.PI / 2, alive: true, inv: 3 }); this.emit('respawn', {}); } }
    if (this.chainT > 0) { this.chainT -= dt; if (this.chainT <= 0) { this.chain = 0; if (this.mult !== 1) { this.mult = 1; this.emit('combo', { mult: 1 }); } } }
    // rocks
    for (let i = this.rocks.length - 1; i >= 0; i--) {
      const r = this.rocks[i]; r.x += r.vx * dt; r.y += r.vy * dt; if (r.flash) r.flash = Math.max(0, r.flash - dt * 6);
      if (r.kind === 'comet') { if (Math.abs(r.x) > W2 + 3 || Math.abs(r.y) > H2 + 3) { this.rocks.splice(i, 1); continue; } } else this.wrap(r);
      if (s.alive && Math.hypot(this.dx(r.x - s.x), this.dy(r.y - s.y)) < r.r * .88 + s.r) { this.hurt(); if (!s.alive || s.inv > 1) this.damage(r, 2); }
    }
    // the player's shots
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const b = this.shots[i]; b.life -= dt;
      if (b.kind === 'seeker') {   // steer at the nearest target
        let best = null, bd = 14; for (const o of this.targets()) { const d = this.dist(o, b) - o.r; if (d < bd) { bd = d; best = o; } }
        if (best) { const want = Math.atan2(this.dy(best.y - b.y), this.dx(best.x - b.x)); b.a += clamp(turnTo(want - b.a), -6.5 * dt, 6.5 * dt); }
        const sp = Math.min(19, Math.hypot(b.vx, b.vy) + 14 * dt); b.vx = Math.cos(b.a) * sp; b.vy = Math.sin(b.a) * sp;
      }
      b.x += b.vx * dt; b.y += b.vy * dt; this.wrap(b);
      let gone = b.life <= 0;
      if (!gone) for (const o of this.targets()) {
        if (b.hit && b.hit.has(o)) continue;
        if (Math.hypot(this.dx(o.x - b.x), this.dy(o.y - b.y)) < o.r + b.r) {
          if (b.kind === 'burst') { this.emit('explode', { x: b.x, y: b.y, r: 1.9 + this.level * .45, own: true }); this.blast(b.x, b.y, 1.9 + this.level * .45, b.dmg, true); }
          else { this.emit('spark', { x: b.x, y: b.y, kind: b.kind }); this.damage(o, b.dmg); }
          if (b.hit) b.hit.add(o); else { gone = true; break; }
        }
      }
      if (gone) this.shots.splice(i, 1);
    }
    // saucers, hunters and mines
    const z = this.zone, espeed = 7 + z * .7;
    for (let i = this.foes.length - 1; i >= 0; i--) {
      const f = this.foes[i]; f.t += dt; if (f.flash) f.flash = Math.max(0, f.flash - dt * 6);
      const dx = this.dx(s.x - f.x), dy = this.dy(s.y - f.y), d = Math.hypot(dx, dy) || 1;
      if (f.type === 'saucer') {
        f.vy = Math.sin(f.t * 1.3) * 2.6; f.x += f.vx * dt; f.y += f.vy * dt; f.way += Math.abs(f.vx) * dt; f.a += dt * 3;
        if (f.way > this.w + 1) { this.foes.splice(i, 1); continue; }
        if (f.y > H2) f.y -= this.h; else if (f.y < -H2) f.y += this.h;
        f.cool -= dt; if (f.cool <= 0 && s.alive && Math.abs(f.x) < W2 - 1) { f.cool = Math.max(.9, 2.1 - this.wave * .035); const a = Math.atan2(dy, dx) + this.rnd(-1, 1) * Math.max(.06, .3 - this.wave * .008); this.eshots.push({ id: this.ids++, x: f.x, y: f.y, vx: Math.cos(a) * espeed, vy: Math.sin(a) * espeed, life: 3.2, r: .24 }); this.emit('eshot', { x: f.x, y: f.y }); }
      } else if (f.type === 'hunter') {
        const acc = 7.5 + z; if (s.alive) { f.vx += dx / d * acc * dt; f.vy += dy / d * acc * dt; }
        const v = Math.hypot(f.vx, f.vy), top = 6 + z * .45; if (v > top) { f.vx *= top / v; f.vy *= top / v; }
        f.x += f.vx * dt; f.y += f.vy * dt; this.wrap(f); if (v > .3) f.a = Math.atan2(f.vy, f.vx);
        f.cool -= dt; if (f.cool <= 0 && s.alive && d < 12) { f.cool = 2.6; this.eshots.push({ id: this.ids++, x: f.x, y: f.y, vx: dx / d * espeed, vy: dy / d * espeed, life: 2.6, r: .24 }); this.emit('eshot', { x: f.x, y: f.y }); }
      } else {   // a mine creeps up, arms itself when close, and goes off
        const sp = 1.3 + z * .25; if (s.alive) { f.vx += (dx / d * sp - f.vx) * dt * 2; f.vy += (dy / d * sp - f.vy) * dt * 2; }
        f.x += f.vx * dt; f.y += f.vy * dt; this.wrap(f); f.a += dt;
        if (f.arm < 0 && s.alive && d < 2.6) { f.arm = .75; this.emit('mine-arm', { x: f.x, y: f.y }); }
        if (f.arm >= 0) { f.arm -= dt; if (f.arm <= 0) { this.damage(f, 99); continue; } }
      }
      if (s.alive && d < f.r + s.r) { this.hurt(); if (f.type !== 'mine' && this.foes.includes(f)) this.damage(f, 99); }
    }
    // their shots
    for (let i = this.eshots.length - 1; i >= 0; i--) {
      const b = this.eshots[i]; b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt; this.wrap(b);
      if (b.life <= 0) { this.eshots.splice(i, 1); continue; }
      if (s.alive && Math.hypot(this.dx(b.x - s.x), this.dy(b.y - s.y)) < b.r + s.r * .8) { this.eshots.splice(i, 1); this.hurt(); }
    }
    if (this.boss) this.bossStep(dt, espeed);
    // things to pick up drift to the ship when it is near
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]; d.life -= dt; const dx = this.dx(s.x - d.x), dy = this.dy(s.y - d.y), dist = Math.hypot(dx, dy) || 1;
      if (s.alive && dist < 3.6) { d.vx += dx / dist * 26 * dt; d.vy += dy / dist * 26 * dt; }
      const drag = Math.exp(-1.2 * dt); d.vx *= drag; d.vy *= drag; d.x += d.vx * dt; d.y += d.vy * dt; this.wrap(d);
      if (s.alive && dist < 1.15) { this.drops.splice(i, 1); this.take(d); } else if (d.life <= 0) this.drops.splice(i, 1);
    }
    // new arrivals during a wave
    const spec = this.spec, rocksLeft = this.rocks.some((r) => r.kind !== 'comet');
    if (spec && !this.rest) {
      if (spec.saucerEvery && rocksLeft) { this.saucerT -= dt; if (this.saucerT <= 0) { this.saucerT = spec.saucerEvery * this.rnd(.8, 1.2); if (this.foes.filter((f) => f.type === 'saucer').length < spec.saucers) this.addFoe('saucer'); } }
      if (spec.cometEvery && rocksLeft) { this.cometT -= dt; if (this.cometT <= 0) { this.cometT = spec.cometEvery * this.rnd(.7, 1.3); const p = this.edge(9), a = Math.atan2(s.y - p.y, s.x - p.x) + this.rnd(-.35, .35), v = 8 + z * .9; this.rocks.push({ id: this.ids++, kind: 'comet', size: 1, r: .62, hp: 2, x: p.x - Math.cos(a) * 2, y: p.y - Math.sin(a) * 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, variant: Math.floor(this.rnd(4)), born: this.time }); this.emit('comet', {}); } }
      // the wave is over when the rocks, the ships and the boss are gone
      if (!rocksLeft && !this.boss && !this.foes.some((f) => f.type !== 'saucer')) {
        const bonus = 250 * this.wave; this.score += bonus; this.rest = 2.8;
        for (const f of this.foes.slice()) this.damage(f, 99); this.rocks.length = 0; this.eshots.length = 0;
        this.emit('waveclear', { wave: this.wave, bonus, score: this.score });
        if (this.wave >= WAVES) { this.status = 'won'; this.score += 25000; this.emit('won', { bonus: 25000 }); }
      }
    } else if (this.rest) { this.rest -= dt; if (this.rest <= 0) { this.rest = 0; this.beginWave(this.wave + 1); } }
  }
  /* The boss drifts about the field and runs through its attacks; more of them, and faster, in later zones. */
  bossStep(dt, espeed) {
    const b = this.boss, s = this.ship, k = b.kind, fast = b.wild ? 1.6 : 1; b.t += dt; b.a += dt * (.5 + k * .12) * fast; if (b.flash) b.flash = Math.max(0, b.flash - dt * 6);
    b.move -= dt; if (b.move <= 0) { b.move = 3.2 / fast; b.tx = this.rnd(-this.w * .32, this.w * .32); b.ty = this.rnd(-this.h * .25, this.h * .32); }
    b.vx += ((b.tx - b.x) * .9 - b.vx) * dt * 1.5; b.vy += ((b.ty - b.y) * .9 - b.vy) * dt * 1.5; b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.t < 1.5) return;
    const dx = this.dx(s.x - b.x), dy = this.dy(s.y - b.y), aim = Math.atan2(dy, dx), add = (a, v = espeed, life = 3.6) => this.eshots.push({ id: this.ids++, x: b.x + Math.cos(a) * b.r * .8, y: b.y + Math.sin(a) * b.r * .8, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, r: .26 });
    b.c1 -= dt * fast; if (b.c1 <= 0 && s.alive) { b.c1 = 1.7; for (const o of [-.16, 0, .16]) add(aim + o); this.emit('eshot', { x: b.x, y: b.y }); }
    b.c2 -= dt * fast; if (b.c2 <= 0) { b.c2 = 4.6; const n = 10 + k * 2; for (let i = 0; i < n; i++) add(b.a + i / n * TAU, espeed * .75); this.emit('boss-attack', { x: b.x, y: b.y }); }
    if (k >= 1) { b.c3 -= dt * fast; if (b.c3 <= 0) { b.c3 = 7.5; b.spiral = 1.8; } if (b.spiral > 0) { const was = b.spiral; b.spiral -= dt; if (Math.floor(was / .09) !== Math.floor(b.spiral / .09)) { add(b.t * 4.2, espeed * .8); if (k >= 4) add(b.t * 4.2 + Math.PI, espeed * .8); } } }
    if (k >= 2) { b.c4 -= dt * fast; if (b.c4 <= 0) { b.c4 = 9.5; for (let i = 0; i < (k >= 4 ? 2 : 1); i++) { if (k >= 3) this.foes.push({ id: this.ids++, type: 'hunter', x: b.x, y: b.y, vx: this.rnd(-3, 3), vy: this.rnd(-3, 3), r: .75, hp: 2, t: 0, cool: 2.5, a: 0 }); else this.foes.push({ id: this.ids++, type: 'mine', x: b.x, y: b.y, vx: this.rnd(-3, 3), vy: this.rnd(-3, 3), r: .8, hp: 2, t: 0, arm: -1, a: 0 }); } this.emit('boss-launch', { x: b.x, y: b.y }); } }
    if (k >= 3) {   // the lightning beam: a second of warning along a line, then the line burns
      b.c5 -= dt * fast;
      if (b.c5 <= 0 && !b.beam && s.alive) { b.c5 = 8; b.beam = { a: aim, t: -1 }; this.emit('charge', { x: b.x, y: b.y, a: aim }); }
      if (b.beam) { const m = b.beam, was = m.t; m.t += dt; if (was < 0 && m.t >= 0) this.emit('beam', { x: b.x, y: b.y, a: m.a }); if (m.t >= 0) { const ca = Math.cos(m.a), sa = Math.sin(m.a), along = dx * ca + dy * sa, off = Math.abs(-dx * sa + dy * ca); if (along > 0 && off < .75 + s.r) this.hurt(); } if (m.t > .55) b.beam = null; }
    }
    if (s.alive && Math.hypot(dx, dy) < b.r + s.r) this.hurt();
  }
}

/* A simple pilot for the tests, the menu and the promo: shoots what is nearest, steps out of the way. */
export function botInput(g) {
  const s = g.ship, out = { turn: 0, thrust: false, brake: false, fire: false, bomb: false }; if (!s.alive) return out;
  let danger = null, dangerT = 9, esc = 0, target = null, best = 1e9, close = 0;
  const look = (o, r, canShoot) => {
    const dx = g.dx(o.x - s.x), dy = g.dy(o.y - s.y), rvx = o.vx - s.vx, rvy = o.vy - s.vy, vv = rvx * rvx + rvy * rvy, t = vv > .01 ? clamp(-(dx * rvx + dy * rvy) / vv, 0, 2.2) : 0;
    const cx = dx + rvx * t, cy = dy + rvy * t, miss = Math.hypot(cx, cy), d = Math.hypot(dx, dy);
    if (miss < r + 1.1) { if (t < 1) close++; if (t < dangerT) { dangerT = t; danger = canShoot ? o : null; esc = miss > .05 ? Math.atan2(-cy, -cx) : Math.atan2(rvx, -rvy); } }
    if (canShoot) { const cost = d - o.r - (o.type ? 4 : 0) - (o === g.boss ? 3 : 0) - (o.kind === 'crystal' ? 2 : 0); if (cost < best) { best = cost; target = o; } }
  };
  for (const o of g.rocks) look(o, o.r, true); for (const o of g.foes) look(o, o.r + (o.type === 'mine' ? 1.6 : 0), true); if (g.boss) look(g.boss, g.boss.r, true);
  for (const o of g.eshots) look(o, .3, false);
  if (g.boss && g.boss.beam && g.boss.beam.t < 0) { const m = g.boss.beam, dx = g.dx(s.x - g.boss.x), dy = g.dy(s.y - g.boss.y), off = -dx * Math.sin(m.a) + dy * Math.cos(m.a); if (Math.abs(off) < 2) { dangerT = .2; danger = null; esc = m.a + (off >= 0 ? 1 : -1) * Math.PI / 2; } }
  const aimAt = danger && dangerT < 1.4 ? danger : target; let want = s.a;
  if (aimAt) { const dx = g.dx(aimAt.x - s.x), dy = g.dy(aimAt.y - s.y), d = Math.hypot(dx, dy), t = d / 24; want = Math.atan2(dy + (aimAt.vy - s.vy * .7) * t, dx + (aimAt.vx - s.vx * .7) * t); const diff = turnTo(want - s.a); out.fire = Math.abs(diff) < Math.max(.07, Math.atan2(aimAt.r * .8, d)) || g.weapon === 'nova' && d < 5 || g.weapon === 'arc' && Math.abs(diff) < .8 || g.weapon === 'seeker' && Math.abs(diff) < .6; }
  const speed = Math.hypot(s.vx, s.vy);
  if (dangerT < (danger ? .55 : 1.1)) { want = esc; if (Math.abs(turnTo(esc - s.a)) < 1.1) out.thrust = true; }   // step aside
  else if (!aimAt || best > 9) { const d = g.drops[0]; if (d && dangerT > 1.6) { want = Math.atan2(g.dy(d.y - s.y), g.dx(d.x - s.x)); out.thrust = speed < 5 && Math.abs(turnTo(want - s.a)) < .5; out.fire = false; } }
  out.turn = clamp(turnTo(want - s.a) * 7, -1, 1); out.brake = speed > 7 && !out.thrust;
  out.bomb = g.bombs > 0 && (close >= 3 || dangerT < .25 && s.inv <= 0 && !s.shield);
  return out;
}
