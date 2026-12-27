// Golf ball physics: flight with drag, lift and wind, bounces with spin, roll on real slopes, the cup and the stick.
// Metres, seconds, y up. The hole is played towards -z; +x is to the right.
export const G = 9.81, R = 0.02135, M = 0.04593, AREA = Math.PI * R * R, RHO = 1.2;
export const CUP_R = 0.054, PIN_R = 0.0095, PIN_H = 2.13;
export const YD = 0.9144, MPH = 0.44704, RPM = Math.PI / 30;
const K = 0.5 * RHO * AREA / M;
// Fitted to tour launch-monitor averages (see tools/calibrate.mjs): drag and lift against the spin ratio S = w r / v.
export const AERO = { cd0: 0.24, cd1: 0.2425, cl1: 0.6, clp: 0.494, clMax: 0.332, decay: 24 };

// speed m/s, launch deg, backspin rpm at a full swing; loft for the display. Tour-average delivery.
const c = (id, name, short, mph, deg, rpm, loft, extra = {}) => ({ id, name, short, v: mph * MPH, deg, rpm, loft, ...extra });
export const CLUBS = [
  c('dr', 'DRIVER', 'DR', 167, 10.9, 2686, 9.5, { wood: 1, teeOnly: 1 }),
  c('3w', '3 WOOD', '3W', 158, 9.4, 3655, 15, { wood: 1 }),
  c('5w', '5 WOOD', '5W', 152, 9.7, 4350, 18, { wood: 1 }),
  c('4h', '4 HYBRID', '4H', 144, 10.6, 4600, 22, { hybrid: 1 }),
  c('5i', '5 IRON', '5I', 132, 12.1, 5361, 27),
  c('6i', '6 IRON', '6I', 127, 14.1, 6231, 31),
  c('7i', '7 IRON', '7I', 120, 16.3, 7097, 34),
  c('8i', '8 IRON', '8I', 115, 18.1, 7998, 38),
  c('9i', '9 IRON', '9I', 109, 20.4, 8647, 42),
  c('pw', 'PITCHING WEDGE', 'PW', 102, 24.2, 9304, 46, { wedge: 1 }),
  c('gw', 'GAP WEDGE', 'GW', 95, 26.5, 9700, 52, { wedge: 1 }),
  c('sw', 'SAND WEDGE', 'SW', 86, 30.5, 9900, 56, { wedge: 1 }),
  c('lw', 'LOB WEDGE', 'LW', 76, 34.5, 9700, 60, { wedge: 1 }),
  c('pt', 'PUTTER', 'PT', 0, 0, 0, 3, { putter: 1 }),
];
export const PUTTER = CLUBS.length - 1;

export function aeroCoef(v, w) {
  const S = Math.min(1.2, w * R / Math.max(v, 1));
  const cl = Math.min(AERO.clMax, AERO.cl1 * Math.pow(S, AERO.clp));
  let cd = AERO.cd0 + AERO.cd1 * S;
  if (v < 32) cd += 0.12 * (1 - v / 32) * (1 - v / 32);      // below the drag crisis the dimples stop helping
  return [cd, cl];
}

// acceleration of a ball in the air. s: spin vector (rad/s). wind: vector at the ball.
function accel(vx, vy, vz, sx, sy, sz, wx, wy, wz, out) {
  const rx = vx - wx, ry = vy - wy, rz = vz - wz, v = Math.hypot(rx, ry, rz) || 1e-6, w = Math.hypot(sx, sy, sz);
  const [cd, cl] = aeroCoef(v, w), d = K * cd * v;
  out[0] = -d * rx; out[1] = -d * ry - G; out[2] = -d * rz;
  if (w > 1) {
    const l = K * cl * v / w;                                // lift along spin x velocity
    out[0] += l * (sy * rz - sz * ry); out[1] += l * (sz * rx - sx * rz); out[2] += l * (sx * ry - sy * rx);
  }
  return out;
}
const A = [0, 0, 0];
/** One step of flight (midpoint method). b: {x,y,z,vx,vy,vz,sx,sy,sz}; wind(y, out) fills the wind at a height above ground. */
export function flyStep(b, dt, wx, wy, wz) {
  accel(b.vx, b.vy, b.vz, b.sx, b.sy, b.sz, wx, wy, wz, A);
  const h = dt / 2, mx = b.vx + A[0] * h, my = b.vy + A[1] * h, mz = b.vz + A[2] * h;
  accel(mx, my, mz, b.sx, b.sy, b.sz, wx, wy, wz, A);
  b.x += mx * dt; b.y += my * dt; b.z += mz * dt;
  b.vx += A[0] * dt; b.vy += A[1] * dt; b.vz += A[2] * dt;
  const k = Math.exp(-dt / AERO.decay); b.sx *= k; b.sy *= k; b.sz *= k;
}
/** Wind grows with height: calm at the ground, full strength from about 30 m up. */
export const windAt = (h) => h <= 0.2 ? 0.25 : Math.min(1.12, 0.45 + 0.55 * Math.pow(Math.min(h, 40) / 25, 0.32) - 0.05);

/** Start of a shot: dir = angle of the start line (0 = -z, + = right), side = tilt of the spin axis in degrees (+ curves right). */
export function launchState(x, y, z, speed, deg, rpm, dir, tilt) {
  const e = deg * Math.PI / 180, ch = Math.cos(e), fx = Math.sin(dir), fz = -Math.cos(dir), rx = Math.cos(dir), rz = Math.sin(dir);
  const t = tilt * Math.PI / 180, w = rpm * RPM;
  // backspin: axis = right vector (spin x velocity points up); tilting it down on the right makes the ball bend right
  const ax = rx * Math.cos(t), ay = -Math.sin(t), az = rz * Math.cos(t);
  return { x, y, z, vx: fx * ch * speed, vy: Math.sin(e) * speed, vz: fz * ch * speed, sx: ax * w, sy: ay * w, sz: az * w };
}

/** Carry of a shot over flat ground without wind. Returns {carry, apex, land (deg), time, side}. */
export function flatShot(speed, deg, rpm, tilt = 0, wx = 0, wz = 0) {
  const b = launchState(0, 0.02, 0, speed, deg, rpm, 0, tilt); let t = 0, apex = 0;
  while (t < 15) { const k = windAt(b.y); flyStep(b, 1 / 120, wx * k, 0, wz * k); t += 1 / 120; apex = Math.max(apex, b.y); if (b.y <= 0 && b.vy < 0) break; }
  return { carry: -b.z, apex, land: Math.atan2(-b.vy, Math.hypot(b.vx, b.vz)) * 180 / Math.PI, time: t, side: b.x, v: Math.hypot(b.vx, b.vy, b.vz) };
}

// ---- The ground ----
// e: bounce, mu: grip on landing, roll: rolling slow-down (m/s2), soft: how much a landing ball digs in,
// v / spin: what a shot from this lie keeps of its speed and spin [worst, best], spread: extra dispersion.
export const SURF = {
  tee:     { id: 0, name: 'TEE',        e: 1.0, mu: 0.40, roll: 1.6, soft: 1.0, v: [1, 1],       spin: 1,    spread: 0 },
  fairway: { id: 1, name: 'FAIRWAY',    e: 1.0, mu: 0.42, roll: 1.7, soft: 1.0, v: [0.985, 1],   spin: 1,    spread: 0.1 },
  semi:    { id: 2, name: 'FIRST CUT',  e: 0.82, mu: 0.46, roll: 2.4, soft: 1.1, v: [0.95, 0.99], spin: 0.88, spread: 0.3 },
  rough:   { id: 3, name: 'ROUGH',      e: 0.55, mu: 0.55, roll: 5.2, soft: 1.5, v: [0.82, 0.94], spin: 0.62, spread: 0.7 },
  deep:    { id: 4, name: 'DEEP ROUGH', e: 0.4, mu: 0.62, roll: 8.5, soft: 1.8, v: [0.62, 0.82],  spin: 0.45, spread: 1.2 },
  fringe:  { id: 5, name: 'FRINGE',     e: 0.95, mu: 0.42, roll: 0.95, soft: 0.95, v: [0.98, 1],  spin: 1,    spread: 0.05 },
  green:   { id: 6, name: 'GREEN',      e: 0.9, mu: 0.5, roll: 0.5, soft: 0.95, v: [0.98, 1],  spin: 1,    spread: 0.05 },
  sand:    { id: 7, name: 'BUNKER',     e: 0.12, mu: 0.8, roll: 14, soft: 2.6, v: [0.72, 0.84],   spin: 0.7,  spread: 0.9 },
  path:    { id: 8, name: 'CART PATH',  e: 1.75, mu: 0.3, roll: 0.75, soft: 0.1, v: [0.95, 0.98], spin: 0.8,  spread: 0.4 },
  woods:   { id: 9, name: 'PINE STRAW', e: 0.6, mu: 0.5, roll: 3.6, soft: 1.3, v: [0.78, 0.92],   spin: 0.6,  spread: 0.9 },
  rock:    { id: 10, name: 'ROCKS',     e: 1.6, mu: 0.35, roll: 1.4, soft: 0.1, v: [0.6, 0.8],    spin: 0.5,  spread: 1.5 },
  water:   { id: 11, name: 'WATER',     e: 0, mu: 1, roll: 50, soft: 1, v: [0, 0],                spin: 0,    spread: 0 },
};
export const SURF_BY_ID = Object.values(SURF).sort((a, b) => a.id - b.id);

/** A seeded random stream: the same seed always gives the same round. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const N = [0, 1, 0];
/**
 * A ball on a hole. `hole` answers: h(x,z), normal(x,z,out), surf(x,z), waterLevel(x,z) or null, trees near a point, pin {x,z}.
 * step() advances by dt and pushes what happened to `events`: bounce, tree, water, pin, lip, cup, rest, out.
 */
export class Ball {
  constructor(hole, x, z) { this.hole = hole; this.events = []; this.rand = rng(1); this.place(x, z); }
  place(x, z, up = 0) {
    Object.assign(this, { x, z, y: this.hole.h(x, z) + R + up, vx: 0, vy: 0, vz: 0, sx: 0, sy: 0, sz: 0, mode: 'rest', t: 0, still: 0, bounces: 0, maxH: 0, carry: null, dist: 0 });
    this.x0 = x; this.z0 = z; this.treeHit = null; this.lastDry = [x, z]; this.crossed = null; return this;
  }
  hit(launch, wind, seed = 1) {
    Object.assign(this, launch); this.mode = 'air'; this.t = 0; this.still = 0; this.bounces = 0; this.maxH = 0; this.carry = null;
    this.x0 = this.x; this.z0 = this.z; this.y0 = this.y; this.wind = wind || [0, 0]; this.rand = rng(seed); this.treeHit = null; this.lastDry = [this.x, this.z]; this.crossed = null;
  }
  putt(speed, dir, seed = 1) {
    this.hit({ x: this.x, y: this.y, z: this.z, vx: Math.sin(dir) * speed, vy: 0, vz: -Math.cos(dir) * speed, sx: 0, sy: 0, sz: 0 }, [0, 0], seed);
    this.mode = 'roll'; this.carry = 0;
  }
  get speed() { return Math.hypot(this.vx, this.vy, this.vz); }
  emit(type, data) { this.events.push({ type, x: this.x, y: this.y, z: this.z, t: this.t, ...data }); }

  step(dt) {
    if (this.mode === 'rest' || this.mode === 'done') return;
    this.t += dt;
    if (this.mode === 'air') this.air(dt); else if (this.mode === 'roll') this.roll(dt); else if (this.mode === 'cup') this.cupFall(dt);
    this.dist = Math.hypot(this.x - this.x0, this.z - this.z0);
  }

  air(dt) {
    const px = this.x, py = this.y, pz = this.z, hole = this.hole, k = windAt(this.y - this.y0);
    flyStep(this, dt, this.wind[0] * k, 0, this.wind[1] * k);
    this.maxH = Math.max(this.maxH, this.y - this.y0);
    const gy = hole.h(this.x, this.z);
    if (this.y - gy < 26 || this.y - this.y0 < 30) this.trees(px, py, pz);
    this.stick(px, pz);
    if (hole.outside(this.x, this.z)) { this.mode = 'done'; this.emit('out'); return; }
    const wl = hole.waterLevel(this.x, this.z);
    if (wl !== null && gy < wl) {
      if (!this.crossed) this.crossed = [px, pz];
      if (this.y <= wl) return this.splash(wl);
    } else { this.crossed = null; this.lastDry[0] = this.x; this.lastDry[1] = this.z; }
    if (this.y - R <= gy) this.land(gy);
  }

  splash(wl) {
    this.y = wl;
    const vh = Math.hypot(this.vx, this.vz), a = Math.atan2(-this.vy, vh) * 180 / Math.PI;
    if (a < 13 && vh > 22 && this.bounces < 3) {               // a skimming ball can skip off the water
      this.emit('skip', { v: this.speed }); this.vy = -this.vy * 0.5; this.vx *= 0.62; this.vz *= 0.62; this.y = wl + 0.02; this.bounces++; return;
    }
    if (this.carry === null) this.carry = Math.hypot(this.x - this.x0, this.z - this.z0);
    this.emit('water', { v: this.speed }); this.mode = 'done';
  }

  /** Bounce of a spinning ball on turf (after Penner): the crater tilts the ground, spin grips and checks. */
  land(gy) {
    const hole = this.hole, S = hole.surf(this.x, this.z), sp = this.speed; hole.normal(this.x, this.z, N);
    if (this.carry === null) this.carry = Math.hypot(this.x - this.x0, this.z - this.z0);
    let nx = N[0], ny = N[1], nz = N[2];
    let vn = this.vx * nx + this.vy * ny + this.vz * nz;
    if (vn >= 0) { this.y = gy + R; return; }
    // tilt the surface against the direction of travel, more for faster and steeper landings on soft ground
    const tx = this.vx - vn * nx, ty = this.vy - vn * ny, tz = this.vz - vn * nz, tl = Math.hypot(tx, ty, tz);
    if (tl > 0.5) {
      const phi = Math.atan2(-vn, tl) * 180 / Math.PI, th = Math.min(0.3, 0.2688 * Math.min(1.4, sp / 18.6) * (phi / 44.4) * Math.min(1.15, S.soft * 0.8)), c = Math.cos(th), s = Math.sin(th);
      nx = nx * c - (tx / tl) * s; ny = ny * c - (ty / tl) * s; nz = nz * c - (tz / tl) * s;
      vn = this.vx * nx + this.vy * ny + this.vz * nz;
    }
    const iv = -vn, e = Math.max(0, (iv < 20 ? 0.510 - 0.0375 * iv + 0.000903 * iv * iv : 0.12) * S.e);
    // slip at the contact point: tangential velocity + spin x (-R n)
    let ux = this.vx - vn * nx, uy = this.vy - vn * ny, uz = this.vz - vn * nz;
    ux += -R * (this.sy * nz - this.sz * ny); uy += -R * (this.sz * nx - this.sx * nz); uz += -R * (this.sx * ny - this.sy * nx);
    const ul = Math.hypot(ux, uy, uz) || 1e-9, slide = S.mu * iv * (1 + e), grip = (2 / 7) * ul, j = Math.min(slide, grip);
    const jx = -ux / ul * j, jy = -uy / ul * j, jz = -uz / ul * j;
    this.vx += jx - vn * (1 + e) * nx; this.vy += jy - vn * (1 + e) * ny; this.vz += jz - vn * (1 + e) * nz;
    const q = 5 / (2 * R);                                   // spin change = (r x J) / I with r = -R n
    this.sx += -q * (ny * jz - nz * jy); this.sy += -q * (nz * jx - nx * jz); this.sz += -q * (nx * jy - ny * jx);
    if (S.id === 7) { this.vx *= 0.35; this.vz *= 0.35; this.vy *= 0.6; this.sx *= 0.2; this.sz *= 0.2; }
    else if (S.id === 3 || S.id === 4 || S.id === 9) { const k = S.id === 4 ? 0.55 : 0.75; this.vx *= k; this.vz *= k; }
    this.y = gy + R + 0.0005; this.bounces++;
    this.emit('bounce', { v: sp, n: this.bounces, surf: S.id, vn: iv });
    const up = this.vx * N[0] + this.vy * N[1] + this.vz * N[2];
    if (up < 0.42) { this.mode = 'roll'; this.vx -= up * N[0]; this.vz -= up * N[2]; this.vy = 0; }
  }

  trees(px, py, pz) {
    const T = this.hole.treesNear(this.x, this.z); if (!T) return;
    for (const t of T) {
      const dx = this.x - t.x, dz = this.z - t.z, d2 = dx * dx + dz * dz; if (d2 > t.cr * t.cr) continue;
      const hh = this.y - t.y;
      if (hh < t.trunkH && d2 < (t.tr + R) * (t.tr + R)) {       // the trunk
        const d = Math.sqrt(d2) || 1e-6, nx = dx / d, nz = dz / d, vn = this.vx * nx + this.vz * nz; if (vn >= 0) continue;
        this.emit('tree', { v: this.speed, trunk: true, tree: t }); this.treeHit = t;
        this.vx -= 1.45 * vn * nx; this.vz -= 1.45 * vn * nz; this.vx *= 0.6; this.vz *= 0.6; this.vy *= 0.7; this.sx *= 0.2; this.sy *= 0.2; this.sz *= 0.2;
        this.x = t.x + nx * (t.tr + R + 0.01); this.z = t.z + nz * (t.tr + R + 0.01); return;
      }
      // the crown: every metre through it is a chance to meet a branch
      const ey = (hh - t.cy) / t.ch, e2 = d2 / (t.cr * t.cr) + ey * ey; if (e2 > 1) continue;
      const len = Math.hypot(this.x - px, this.y - py, this.z - pz), p = 1 - Math.exp(-len * t.dens);
      if (this.rand() < p) {
        const v = this.speed, k = 0.12 + this.rand() * 0.42, a = (this.rand() - 0.5) * 1.6, ca = Math.cos(a), sa = Math.sin(a), vx = this.vx, vz = this.vz;
        this.emit('tree', { v, trunk: false, tree: t }); this.treeHit = t;
        this.vx = (vx * ca - vz * sa) * k; this.vz = (vx * sa + vz * ca) * k; this.vy = this.vy * k * 0.6 - 0.8; this.sx *= 0.15; this.sy *= 0.15; this.sz *= 0.15;
        return;
      }
    }
  }

  /** The flagstick stays in: a ball can hit it, in the air or rolling. */
  stick(px, pz) {
    const p = this.hole.pin; if (!p) return false;
    const dx = this.x - p.x, dz = this.z - p.z; if (dx * dx + dz * dz > 4 && (px - p.x) ** 2 + (pz - p.z) ** 2 > 4) return false;
    if (this.y - p.y > PIN_H) return false;
    // closest approach of this step to the stick
    const ex = this.x - px, ez = this.z - pz, l2 = ex * ex + ez * ez; if (l2 < 1e-12) return false;
    const u = Math.max(0, Math.min(1, ((p.x - px) * ex + (p.z - pz) * ez) / l2)), cx = px + ex * u - p.x, cz = pz + ez * u - p.z, d = Math.hypot(cx, cz);
    if (d > PIN_R + R) return false;
    let nx = cx / (d || 1), nz = cz / (d || 1); if (d < 1e-5) { const v = Math.hypot(this.vx, this.vz) || 1; nx = -this.vx / v; nz = -this.vz / v; }
    const vn = this.vx * nx + this.vz * nz; if (vn >= 0) return false;
    this.emit('pin', { v: this.speed });
    this.vx -= 1.42 * vn * nx; this.vz -= 1.42 * vn * nz; this.vx *= 0.7; this.vz *= 0.7; this.vy *= 0.6;
    this.x = p.x + nx * (PIN_R + R + 0.001); this.z = p.z + nz * (PIN_R + R + 0.001); this.sx *= 0.4; this.sy *= 0.4; this.sz *= 0.4;
    return true;
  }

  roll(dt) {
    const hole = this.hole, S = hole.surf(this.x, this.z); hole.normal(this.x, this.z, N);
    const p = hole.pin, px = this.x, pz = this.z; let v = Math.hypot(this.vx, this.vz);
    const ax = N[0] * N[1] * G * 5 / 7, az = N[2] * N[1] * G * 5 / 7;      // pull of the slope on a rolling ball
    let res = S.roll * hole.speedFactor(S.id);
    if (S.id === 6 || S.id === 5) res *= 1 + 0.10 * Math.exp(-v * 1.4);    // the last roll of a putt dies a little quicker
    if (v < 1e-3) {
      if (Math.hypot(ax, az) <= res) { this.still += dt; if (this.still > 0.12) { this.mode = 'rest'; this.vx = this.vz = 0; this.y = hole.h(this.x, this.z) + R; this.emit('rest', { surf: S.id }); } return; }
      v = 1e-3; const s = Math.hypot(ax, az); this.vx = ax / s * v; this.vz = az / s * v;
    }
    const dec = Math.min(res, v / dt), nvx = this.vx + (ax - this.vx / v * dec) * dt, nvz = this.vz + (az - this.vz / v * dec) * dt;
    const nv = Math.hypot(nvx, nvz);
    if (nv < 0.03 && Math.hypot(ax, az) <= res) { this.vx = this.vz = 0; this.still += dt; if (this.still > 0.1) { this.mode = 'rest'; this.y = hole.h(this.x, this.z) + R; this.emit('rest', { surf: S.id }); } return; }
    this.still = 0; this.vx = nvx; this.vz = nvz; this.x += nvx * dt; this.z += nvz * dt;
    const gy = hole.h(this.x, this.z);
    // running fast over an edge: the ball leaves the ground
    const drop = this.y - R - gy; if (nv > 2.2 && drop > nv * dt * 0.25 + 0.004) { this.mode = 'air'; this.vy = Math.min(0, -N[0] * nvx - N[2] * nvz) / Math.max(N[1], 0.3) * 0.9; return; }
    this.y = gy + R;
    if (hole.outside(this.x, this.z)) { this.mode = 'done'; this.emit('out'); return; }
    const wl = hole.waterLevel(this.x, this.z);
    if (wl !== null && gy < wl) { if (!this.crossed) this.crossed = [px, pz]; if (this.y <= wl) { this.emit('water', { v: nv }); this.mode = 'done'; return; } }
    else { this.lastDry[0] = this.x; this.lastDry[1] = this.z; }
    // the hole
    const cx = this.x - p.x, cz = this.z - p.z;
    if (cx * cx + cz * cz < 0.09) {
      if (hole.pinIn !== false && this.stick(px, pz)) { if (nv < 3.1) { this.drop(); return; } }
      this.cup(px, pz, nv);
    }
  }

  /** Does the ball fall in? It must drop more than its radius below the rim before it reaches the far side. */
  cup(px, pz, v) {
    const p = this.hole.pin, d1 = Math.hypot(this.x - p.x, this.z - p.z), d0 = Math.hypot(px - p.x, pz - p.z);
    if (d1 >= CUP_R || d0 < CUP_R && this.lipped) { if (d1 >= CUP_R) this.lipped = false; return; }
    if (d0 < CUP_R && !this.lipped && v > 0.02 && d0 > d1) return;
    // chord the centre travels over the hole
    const ux = this.vx / (v || 1), uz = this.vz / (v || 1), cx = this.x - p.x, cz = this.z - p.z, off = Math.abs(cx * uz - cz * ux);
    const chord = 2 * Math.sqrt(Math.max(0, CUP_R * CUP_R - off * off)), run = Math.max(0, chord - R * 0.55), t = run / Math.max(v, 0.01), fall = 0.5 * G * t * t;
    if (fall > R || v < 0.25) { this.drop(); return; }
    // lip out: the rim turns the ball towards the hole's centre side and takes speed off
    this.lipped = true; const side = Math.sign(cx * uz - cz * ux) || 1, depth = Math.min(1, fall / R), turn = side * depth * 1.25 * (off / CUP_R), c = Math.cos(turn), s = Math.sin(turn), k = 1 - 0.45 * depth;
    const vx = this.vx, vz = this.vz; this.vx = (vx * c - vz * s) * k; this.vz = (vx * s + vz * c) * k;
    this.emit('lip', { v });
  }
  drop() { this.mode = 'cup'; this.cupT = 0; this.vy = -0.2; const k = 0.25; this.vx *= k; this.vz *= k; this.emit('cup', { v: this.speed }); }
  cupFall(dt) {
    const p = this.hole.pin; this.cupT += dt; this.vy -= G * dt; this.y += this.vy * dt; this.x += this.vx * dt; this.z += this.vz * dt;
    const dx = this.x - p.x, dz = this.z - p.z, d = Math.hypot(dx, dz), m = CUP_R - R; if (d > m) { this.x = p.x + dx / d * m; this.z = p.z + dz / d * m; this.vx *= -0.3; this.vz *= -0.3; }
    const floor = p.y - 0.1 + R; if (this.y < floor) { this.y = floor; this.vy = this.vy < -0.3 ? -this.vy * 0.3 : 0; }
    if (this.cupT > 0.6) { this.mode = 'done'; this.y = floor; this.emit('holed'); }
  }

  /** Run to the end without drawing (used for aim previews, the Droid and the tests). */
  finish(maxT = 40, dt = 1 / 120) { while (this.mode !== 'rest' && this.mode !== 'done' && this.t < maxT) this.step(this.mode === 'air' ? dt : Math.min(dt, 1 / 120)); if (this.t >= maxT) this.mode = 'rest'; return this; }
}
